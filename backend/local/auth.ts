import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/client/client.ts";
import type { Express, Request } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { Pool } from "pg";
import { hash, transaction } from "./ledger.ts";
import { check } from "../../packages/business.ts";
const credentials = z.object({
  name: z.string().trim().min(2).max(60).toLowerCase(),
  password: z.string().min(12).max(128),
});
export function password(
  value: string,
  salt = randomBytes(16).toString("hex"),
) {
  return (
    salt +
    "." +
    scryptSync(value, salt, 64, {
      N: 65536,
      maxmem: 128 * 1024 * 1024,
    }).toString("hex")
  );
}
export const verify = (p: string, h: string) =>
  timingSafeEqual(Buffer.from(password(p, h.split(".")[0])), Buffer.from(h));
export const limited = () =>
  rateLimit({
    windowMs: 60000,
    limit: 10,
    message: { error: "Too many attempts. Try again in one minute." },
  });
export function auth(app: Express, pool: Pool) {
  const db = new PrismaClient({ adapter: new PrismaPg(pool) });
  const token = (r: Request) => hash(r.headers.authorization || "");
  const audit = (name: string, action: string) =>
    pool.query("insert into audit(actor,action) values($1,$2)", [name, action]);
  app.get("/api/status", async (_, res) => {
    res.json({
      setup: !(await db.account.count()),
      shop: (await pool.query("select name from entity where kind='Settings'"))
        .rows[0]?.name,
    });
  });
  app.post("/api/login", limited(), async (req, res) => {
    const { name, password: p } = credentials.parse(req.body);
    if (req.body.setup) {
      check(
        ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
          req.socket.remoteAddress || "",
        ) ||
          (!!process.env.SETUP_KEY && req.body.key === process.env.SETUP_KEY),
        "Register on the server or supply the setup key",
      );
      await transaction(pool, async (c) => {
        check(
          !(await c.query('select 1 from "Account"')).rowCount,
          "Already registered",
        );
        await c.query(
          "insert into \"Account\" values(gen_random_uuid(),$1,$2,'Owner',true)",
          [name, password(p)],
        );
      });
    }
    const user = await db.account.findUnique({ where: { name } });
    if (!user?.active || !verify(p, user.password)) {
      await audit(name, "Login failed");
      res.status(401).json({ error: "Invalid username or password" });
      return;
    }
    const secret = randomBytes(32).toString("hex");
    await db.session.create({
      data: {
        token: hash(secret),
        userId: user.id,
        expires: new Date(Date.now() + 900000),
      },
    });
    await audit(name, "Login");
    res.json({ token: secret });
  });
  app.use("/api", async (req, res, next) => {
    const s = await db.session.findUnique({
      where: { token: token(req) },
      include: { user: true },
    });
    if (!s || !s.user.active || s.expires < new Date()) {
      res.sendStatus(401);
      return;
    }
    if (req.method === "POST" || req.query.active === "1")
      await db.session.update({
        where: { token: s.token },
        data: { expires: new Date(Date.now() + 900000) },
      });
    res.locals.user = { id: s.user.id, name: s.user.name, role: s.user.role };
    next();
  });
  app.post("/api/logout", async (req, res) => {
    await db.session.deleteMany({ where: { token: token(req) } });
    await audit(res.locals.user.name, "Logout");
    res.json({});
  });
  app.post("/api/account", limited(), async (req, res) => {
    const u = res.locals.user;
    if (req.body.current) {
      const old = await db.account.findUniqueOrThrow({ where: { id: u.id } });
      check(
        verify(String(req.body.current), old.password),
        "Incorrect password",
      );
      await db.account.update({
        where: { id: u.id },
        data: {
          password: password(
            credentials.parse({ ...req.body, name: u.name }).password,
          ),
          sessions: { deleteMany: {} },
        },
      });
    } else {
      check(u.role === "Owner", "Owner required");
      if (req.body.id) {
        check(req.body.id !== u.id, "Cannot disable yourself");
        await db.account.update({
          where: { id: req.body.id },
          data: { active: !!req.body.active, sessions: { deleteMany: {} } },
        });
      } else {
        const data = credentials
          .extend({ role: z.enum(["Cashier", "Manager", "Owner"]) })
          .parse(req.body);
        await db.account.create({
          data: { ...data, password: password(data.password) },
        });
      }
    }
    await audit(
      u.name,
      "Account change " + (req.body.name || req.body.id || u.name),
    );
    res.json({});
  });
  return db;
}
