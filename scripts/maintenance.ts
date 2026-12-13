import "dotenv/config";
import { Pool } from "pg";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import express from "express";
import { backups } from "../backend/backup.ts";
import { verify, password } from "../backend/local/auth.ts";
import { check } from "../packages/business.ts";
import { Secret } from "otpauth";
const terminal = createInterface({
  input: process.stdin,
  output: process.stdout,
});
import { hidden } from "./secret.ts";
const action = process.argv[2];
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  if (action === "owner") {
    terminal.close();
    const pass = await hidden();
    check(pass.length >= 12, "12 characters required");
    console.log(
      "OWNER_HASH=" + password(pass) + "\nOWNER_TOTP=" + new Secret().base32,
    );
  } else {
    const name = await terminal.question("Local owner username: ");
    terminal.close();
    const row = (
      await pool.query(
        "select * from \"Account\" where name=$1 and active and role='Owner'",
        [name],
      )
    ).rows[0];
    check(
      row && verify(await hidden(), row.password),
      "Invalid owner credentials",
    );
    const tool = backups(express(), pool);
    const filename = process.env.RESTORE_FILE || "";
    if (action === "restore")
      check(tool.list().includes(filename), "Invalid file");
    console.log("Safety copy", await tool.save(name));
    if (action === "restore") {
      const url = new URL(process.env.DATABASE_URL!);
      check(
        url.pathname === "/shop",
        "Restore script expects Docker shop database",
      );
      const opts = {
        env: {
          ...process.env,
          PGHOST: url.hostname,
          PGUSER: url.username,
          PGPASSWORD: url.password,
        },
      };
      const staging = "check_" + Date.now();
      await pool.query("create database " + staging);
      execFileSync(
        "pg_restore",
        [
          "--exit-on-error",
          "--no-owner",
          "-d",
          staging,
          join(process.env.BACKUP_DIR || "backups", filename),
        ],
        opts,
      );
      url.pathname = "/" + staging;
      const restored = new Pool({ connectionString: url.href });
      try {
        const { rows } = await restored.query(
          "select (select count(*) from document)=(select count(*) from outbox where payload->>'doc' is not null) and exists(select 1 from \"Account\" where role='Owner' and active) and not exists(select party from document group by party having sum(debt)<0) ok",
        );
        check(rows[0].ok, "Reconciliation failed");
        await restored.query('delete from "Session"');
        await restored.query("insert into audit(actor,action) values($1,$2)", [
          name,
          "Restore " + filename,
        ]);
      } finally {
        await restored.end();
      }
      await pool.end();
      url.pathname = "/postgres";
      const admin = new Pool({ connectionString: url.href });
      try {
        await admin.query("alter database shop rename to safety_" + Date.now());
        await admin.query("alter database " + staging + " rename to shop");
        console.log(
          "Restore complete. Check cloud sequence before accepting sales.",
        );
      } finally {
        await admin.end();
      }
    }
  }
} finally {
  terminal.close();
  process.stdin.pause();
  if (!pool.ended) await pool.end();
}
