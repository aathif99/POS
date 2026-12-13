import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import type { Pool } from "pg";
import { check } from "../../packages/business.ts";
// Native installations without pg_dump. One transaction gives all tables the same snapshot.
const tables = [
  '"Account"',
  "entity",
  "document",
  "item",
  "allocation",
  "audit",
  "outbox",
];
const checksum = (s: string) => createHash("sha256").update(s).digest("hex");
export function openSnapshot(file: string) {
  const bytes = gunzipSync(readFileSync(file)).toString();
  const text = bytes.slice(64);
  check(bytes.slice(0, 64) === checksum(text), "Backup checksum failed");
  const data = JSON.parse(text);
  check(
    data.format === 1 && tables.every((t) => Array.isArray(data[t])),
    "Unsupported backup",
  );
  return data;
}
export async function snapshot(pool: Pool, file: string) {
  const client = await pool.connect();
  try {
    await client.query("begin isolation level repeatable read read only");
    const data: Record<string, unknown> = { format: 1 };
    for (const t of tables) {
      // Preserve decimals and microseconds by letting PostgreSQL serialize rows.
      data[t] = (
        await client.query(
          "select row_to_json(x)::text as value from " + t + " x",
        )
      ).rows.map((r) => r.value);
    }
    await client.query("commit");
    const text = JSON.stringify(data);
    writeFileSync(file, gzipSync(checksum(text) + text), { mode: 0o600 });
    openSnapshot(file);
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}
export async function restoreSnapshot(emptyMigratedPool: Pool, file: string) {
  const data = openSnapshot(file),
    client = await emptyMigratedPool.connect();
  try {
    await client.query("begin");
    for (const t of tables) {
      check(
        !(await client.query("select 1 from " + t + " limit 1")).rowCount,
        "Restore needs an empty migrated database",
      );
      await client.query(
        "insert into " +
          t +
          " select * from json_populate_recordset(null::" +
          t +
          ",$1::json)",
        ["[" + data[t].join(",") + "]"],
      );
    }
    const result = await client.query(`select
 exists(select 1 from "Account" where active and role='Owner')
 and (select count(*) from document)=(select count(*) from outbox where payload->>'doc' is not null)
 and not exists(select 1 from document d where not exists(select 1 from outbox o where o.payload->'doc'->>'id'=d.id::text and (o.payload->'doc'->>'total')::numeric=d.total))
 and not exists(select party from document group by party having sum(debt)<0)
 and not exists(select 1 from entity e where kind='Product' and stock<>coalesce((select sum(after-before) from item i where i.product=e.id),0))
 and (select count(*)=coalesce(max(seq),0) from outbox) as ok`);
    check(result.rows[0].ok, "Restored data failed reconciliation");
    await client.query(
      "insert into audit(action) values('Native backup restored')",
    );
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}
