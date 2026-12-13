import { snapshot } from "./local/snapshot.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  mkdirSync,
  readdirSync,
  renameSync,
  copyFileSync,
  readFileSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { createCipheriv, randomBytes } from "node:crypto";
import type { Express } from "express";
import type { Pool } from "pg";
import { check, date } from "../packages/business.ts";
const run = promisify(execFile);
export function backups(app: Express, pool: Pool) {
  const env = process.env,
    dir = env.BACKUP_DIR || "backups";
  mkdirSync(dir, { recursive: true });
  const list = () =>
    readdirSync(dir)
      .filter((n) => /^shop-[\d-]+\.(dump|shop)$/.test(n))
      .sort()
      .reverse();
  let running = false;
  async function save(user: string) {
    check(!running, "Backup in progress");
    running = true;
    try {
      const native = env.BACKUP_FORMAT === "native",
        name =
          "shop-" + date() + "-" + Date.now() + (native ? ".shop" : ".dump"),
        file = join(dir, name);
      const url = new URL(env.DATABASE_URL!);
      const options = {
        env: {
          ...env,
          PGUSER: decodeURIComponent(url.username),
          PGPASSWORD: decodeURIComponent(url.password),
          PGHOST: url.hostname,
          PGPORT: url.port || "5432",
          PGDATABASE: url.pathname.slice(1),
        },
      };
      if (native) await snapshot(pool, file + ".partial");
      else {
        await run("pg_dump", ["-Fc", "-f", file + ".partial"], options);
        await run("pg_restore", ["--list", file + ".partial"], options);
      }
      renameSync(file + ".partial", file);
      await pool.query("insert into audit(actor,action) values($1,$2)", [
        user,
        "Backup " + name,
      ]);
      if (env.USB_DIR) copyFileSync(file, join(env.USB_DIR, name));
      for (const n of list().slice(Math.max(2, Number(env.KEEP_BACKUPS) || 30)))
        if (!env.BACKUP_URL || readdirSync(dir).includes(n + ".sent"))
          unlinkSync(join(dir, n));
      return name;
    } finally {
      running = false;
    }
  }
  async function tick() {
    try {
      if (
        (await pool.query('select 1 from "Account" limit 1')).rowCount &&
        !list()[0]?.includes(date()) &&
        new Date(Date.now() + 19800000).getUTCHours() >=
          Number(env.BACKUP_HOUR || 0)
      )
        await save("System");
      if (
        env.BACKUP_URL?.startsWith("https://") &&
        env.BACKUP_KEY?.length === 64 &&
        env.BACKUP_TOKEN
      ) {
        for (const n of list().filter(
          (n) => !readdirSync(dir).includes(n + ".sent"),
        )) {
          const path = join(dir, n),
            iv = randomBytes(12),
            cipher = createCipheriv(
              "aes-256-gcm",
              Buffer.from(env.BACKUP_KEY, "hex"),
              iv,
            );
          const body = Buffer.concat([
            iv,
            cipher.update(readFileSync(path)),
            cipher.final(),
            cipher.getAuthTag(),
          ]);
          const response = await fetch(env.BACKUP_URL + "/" + n + ".aes", {
            method: "PUT",
            headers: { Authorization: "Bearer " + env.BACKUP_TOKEN },
            body,
            redirect: "error",
            signal: AbortSignal.timeout(120000),
          });
          if (!response.ok) break;
          const { writeFileSync } = await import("node:fs");
          writeFileSync(path + ".sent", "");
        }
      }
    } catch {
      console.error("Backup failed. Check PostgreSQL tools and storage.");
    }
  }
  app.post("/api/backup", async (_, res) => {
    check(res.locals.user.role === "Owner", "Owner required");
    res.json({ file: await save(res.locals.user.name) });
  });
  return {
    list,
    save,
    schedule() {
      void tick();
      setInterval(() => void tick(), 300000);
    },
  };
}
