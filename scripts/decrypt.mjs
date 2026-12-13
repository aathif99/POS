import "dotenv/config";
import { createDecipheriv } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
const file = process.argv[2];
if (!file?.endsWith(".aes")) throw Error("Pass an encrypted .aes backup");
const body = readFileSync(file);
const decipher = createDecipheriv(
  "aes-256-gcm",
  Buffer.from(process.env.BACKUP_KEY, "hex"),
  body.subarray(0, 12),
);
decipher.setAuthTag(body.subarray(-16));
writeFileSync(
  file.slice(0, -4),
  Buffer.concat([decipher.update(body.subarray(12, -16)), decipher.final()]),
  { flag: "wx", mode: 0o600 },
);
