import { test, expect } from "vitest";
import { temporary } from "./db.ts";
import { snapshot, restoreSnapshot } from "../backend/local/snapshot.ts";
import { randomUUID } from "node:crypto";
import { mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { post, read } from "../backend/local/ledger.ts";
test("portable backup restores into empty migrated database, refuses overwrite", async () => {
  const a = await temporary(),
    b = await temporary();
  const dir = mkdtempSync(join(tmpdir(), "pos-")),
    file = join(dir, "test.shop");
  try {
    const owner = { id: randomUUID(), name: "owner", role: "Owner" };
    await a.pool.query('insert into "Account" values($1,$2,$3,$4,true)', [
      owner.id,
      owner.name,
      "unused",
      owner.role,
    ]);
    const product = (
      await post(a.pool, owner, randomUUID(), {
        kind: "Product",
        name: "Tea",
        stock: 2,
        cost: "40.31",
        price: 50,
      })
    ).record;
    await post(a.pool, owner, randomUUID(), {
      kind: "Sale",
      lines: [{ product, qty: 1, price: 50 }],
      card: 50,
    });
    await snapshot(a.pool, file);
    await restoreSnapshot(b.pool, file);
    expect(await read(b.pool)).toEqual(await read(a.pool));
    await expect(restoreSnapshot(b.pool, file)).rejects.toThrow();
    unlinkSync(file);
    rmdirSync(dir);
  } finally {
    await a.close();
    await b.close();
  }
}, 60000);
