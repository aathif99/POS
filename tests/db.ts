import "dotenv/config";
import { Pool } from "pg";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
export async function temporary() {
  const url = new URL(
    process.env.TEST_DATABASE_URL || process.env.DATABASE_URL!,
  );
  if (!["127.0.0.1", "localhost"].includes(url.hostname))
    throw Error("Run tests on local PostgreSQL");
  const base = new Pool({ connectionString: url.href }),
    db = "test_" + randomUUID().replaceAll("-", "");
  await base.query("create database " + db);
  url.pathname = "/" + db;
  const pool = new Pool({ connectionString: url.href });
  await pool.query(
    readFileSync("backend/prisma/migrations/001_shop/migration.sql", "utf8"),
  );
  await pool.query(readFileSync("backend/cloud.sql", "utf8"));
  return {
    pool,
    url: url.href,
    async close() {
      await pool.end();
      await base.query("drop database " + db + " with (force)");
      await base.end();
    },
  };
}
