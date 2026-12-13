import "dotenv/config";
import express from "express";
import helmet from "helmet";
import { Pool } from "pg";
import { randomBytes } from "node:crypto";
import { TOTP } from "otpauth";
import { z } from "zod";
import { auth, limited, verify } from "./local/auth.ts";
import { post, read, hash } from "./local/ledger.ts";
import { worker, receiver, remote } from "./sync.ts";
import { check, type Row } from "../packages/business.ts";
import { backups } from "./backup.ts";
export function create(pool: Pool, cloud = false, env = process.env) {
  const app = express(),
    store = env.STORE_ID || "",
    secret = env.SYNC_TOKEN || "";
  if (cloud) app.set("trust proxy", 1);
  app.use(
    helmet({
      strictTransportSecurity: cloud,
      contentSecurityPolicy: {
        directives: { "upgrade-insecure-requests": cloud ? [] : null },
      },
    }),
    express.json({ limit: "2mb" }),
  );
  app.use("/api", (_, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  const sync = worker(pool, env.CLOUD_URL || "", store, secret);
  let db, backup: ReturnType<typeof backups> | undefined;
  if (cloud) {
    check(
      store &&
        secret.length >= 32 &&
        env.OWNER_HASH &&
        env.OWNER_TOTP &&
        env.OWNER_NAME,
      "Configure cloud secrets",
    );
    receiver(app, pool, store, secret);
    const sessions = new Map<string, number>();
    const otp = new TOTP({ secret: env.OWNER_TOTP });
    let last = -1;
    app.get("/api/status", (_, res) => res.json({ cloud: true }));
    app.post("/api/login", limited(), (req, res) => {
      const delta = otp.validate({ token: String(req.body.code), window: 1 }),
        counter = otp.counter() + (delta || 0);
      if (
        req.body.name !== env.OWNER_NAME ||
        !verify(String(req.body.password), env.OWNER_HASH!) ||
        delta === null ||
        counter <= last
      ) {
        res.sendStatus(401);
        return;
      }
      last = counter;
      const token = randomBytes(32).toString("hex");
      sessions.set(hash(token), Date.now() + 900000);
      res.json({ token });
    });
    app.post("/api/logout", (req, res) => {
      sessions.delete(hash(req.headers.authorization || ""));
      res.json({});
    });
    app.get("/api/state", async (req, res) => {
      if (
        (sessions.get(hash(req.headers.authorization || "")) || 0) <= Date.now()
      ) {
        res.sendStatus(401);
        return;
      }
      res.json({
        ...(await remote(pool, store)),
        cloud: true,
        user: { name: env.OWNER_NAME, role: "Owner" },
      });
    });
  } else {
    db = auth(app, pool);
    backup = backups(app, pool);
    app.get("/api/state", async (_, res) => {
      const u = res.locals.user,
        data = await read(pool),
        owner = u.role === "Owner";
      if (!owner) data.audit = [];
      data.entities = data.entities.filter(
        (m) => m.kind !== "Hold" || m.info.actor === u.id,
      );
      if (u.role === "Cashier") {
        data.entities = data.entities
          .filter((m) => !["Supplier"].includes(m.kind))
          .map((m) => {
            delete m.cost;
            delete m.info.supplier;
            return m;
          });
        const customers = new Set(
          data.entities.filter((m) => m.kind === "Customer").map((m) => m.id),
        );
        data.docs = data.docs.filter(
          (d) =>
            [
              "Sale",
              "Sales return",
              "Collection",
              "Cheque",
              "Clear",
              "Reject",
              "Reverse",
            ].includes(d.kind) ||
            (d.kind === "Opening" && customers.has(d.party)) ||
            (["Open", "Close", "Cash in", "Cash out"].includes(d.kind) &&
              d.actor === u.id),
        );
        for (const d of data.docs) {
          delete d.cogs;
          for (const l of d.lines) delete l.cost;
        }
      }
      res.json({
        ...data,
        user: u,
        sync: await sync.status(),
        users: owner
          ? (await pool.query('select id,name,role,active from "Account"')).rows
          : [],
        logs: owner
          ? (
              await pool.query(
                "select * from audit order by created desc limit 500",
              )
            ).rows
          : [],
        files: owner ? backup!.list() : [],
      });
    });
    app.post("/api/post", async (req, res) => {
      const result = await post(
        pool,
        res.locals.user,
        z.uuid().parse(req.headers["idempotency-key"]),
        z.record(z.string(), z.unknown()).parse(req.body),
      );
      res.json(result);
      void sync.run();
    });
    app.post("/api/sync", (_, res) => {
      check(res.locals.user.role === "Owner", "Owner required");
      void sync.run(true);
      res.json({});
    });
  }
  app.use("/api", (_, res) => res.sendStatus(404));
  app.use(express.static("dist"));
  app.use(
    (
      err: Row,
      _: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      const error = String(err.message);
      res
        .status(400)
        .json({
          error: error.startsWith("Input: ")
            ? error.slice(7)
            : err.code === "23505" || err.code === "P2002"
              ? "Duplicate entry. Check SKU, barcode, username or reference."
              : err instanceof z.ZodError
                ? "Check the fields. Use at least 2 characters for usernames and 12 for passwords."
                : "Unable to save. Check the data and server.",
        });
    },
  );
  return { app, sync, db, backup };
}
if (import.meta.main) {
  const cloud = process.env.MODE === "cloud";
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const { app, sync, backup } = create(pool, cloud);
  if (!cloud) {
    void sync.run();
    setInterval(() => void sync.run(), 30000);
    backup?.schedule();
  }
  app.listen(
    Number(process.env.PORT || 3000),
    process.env.HOST || "127.0.0.1",
    () => console.log("POS ready"),
  );
}
