import "dotenv/config";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { post } from "../backend/local/ledger.ts";
import { check } from "../packages/business.ts";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const u = (
    await pool.query(
      "select * from \"Account\" where active and role='Owner' limit 1",
    )
  ).rows[0];
  check(
    u &&
      process.argv.includes("--sample") &&
      !(await pool.query("select 1 from outbox")).rowCount,
    "Requires --sample, registered owner and empty training database",
  );
  for (const [name, price, cost, category] of [
    ["Ceylon tea", 420, 320, "Tea"],
    ["Red rice", 260, 200, "Rice"],
    ["Coconut milk", 310, 260, "Pantry"],
  ])
    await post(pool, u, randomUUID(), {
      kind: "Product",
      name,
      category,
      price,
      cost,
      stock: 25,
      low: 5,
      unit: "Packets",
    });
} finally {
  await pool.end();
}
