import "dotenv/config";
import { Pool } from "pg";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import {
  openSnapshot,
  snapshot,
  restoreSnapshot,
} from "../backend/local/snapshot.ts";
import { verify } from "../backend/local/auth.ts";
import { check } from "../packages/business.ts";
import { resolve } from "node:path";
import { hidden } from "./secret.ts";
const file = resolve(process.argv[2]);
const backup = openSnapshot(file);
const owner = backup['"Account"']
  .map((s: string) => JSON.parse(s))
  .find(
    (u: { name: string; active: boolean; role: string }) =>
      u.name === process.argv[3] && u.active && u.role === "Owner",
  );
check(
  owner && verify(await hidden(), owner.password),
  "Owner authentication failed",
);
const url = new URL(process.env.DATABASE_URL!);
check(
  url.hostname === "127.0.0.1" || url.hostname === "localhost",
  "Use local server",
);
const source = new Pool({ connectionString: url.href });
const db = "recovered_" + randomUUID().replaceAll("-", "");
try {
  if (
    (await source.query("select to_regclass('public.entity') as name")).rows[0]
      .name
  )
    await snapshot(source, resolve("safety-" + db + ".shop"));
  await source.query("create database " + db);
  url.pathname = "/" + db;
  const target = new Pool({ connectionString: url.href });
  try {
    await target.query(
      readFileSync("backend/prisma/migrations/001_shop/migration.sql", "utf8"),
    );
    await restoreSnapshot(target, file);
    console.log(
      "Reconciled database:",
      db,
      ". Original database unchanged. Follow README to switch databases.",
    );
  } finally {
    await target.end();
  }
} finally {
  await source.end();
}
