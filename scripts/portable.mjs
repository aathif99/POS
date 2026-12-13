import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
const bin = resolve("node_modules/@embedded-postgres/windows-x64/native/bin");
const root = resolve(".data"),
  data = resolve(root, "pg");
mkdirSync(root, { recursive: true });
const run = (exe, args) =>
  execFileSync(resolve(bin, exe + ".exe"), args, {
    stdio: "inherit",
    windowsHide: true,
  });
if (process.argv[2] === "stop") {
  run("pg_ctl", ["-D", data, "stop"]);
  process.exit();
}
if (!existsSync(data + "/PG_VERSION")) {
  const pw = randomBytes(24).toString("hex");
  writeFileSync(root + "/password", pw);
  run("initdb", [
    "-D",
    data,
    "-U",
    "shop",
    "--auth=scram-sha-256",
    "--pwfile=" + root + "/password",
    "-E",
    "UTF8",
    "--locale=C",
  ]);
}
if (!existsSync(data + "/postmaster.pid"))
  run("pg_ctl", [
    "-D",
    data,
    "-l",
    root + "/pg.log",
    "-o",
    "-p 55439 -h 127.0.0.1",
    "start",
    "-w",
  ]);
if (!existsSync(".env"))
  writeFileSync(
    ".env",
    "DATABASE_URL=postgresql://shop:" +
      readFileSync(root + "/password", "utf8") +
      "@127.0.0.1:55439/postgres\nBACKUP_FORMAT=native\n",
  );
