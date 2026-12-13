import { test, expect } from "vitest";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { temporary } from "./db.ts";
import { create } from "../backend/server.ts";
import { password as secure } from "../backend/local/auth.ts";
import { Secret, TOTP } from "otpauth";
test("registration, local sessions and cashier redaction", async () => {
  const db = await temporary();
  const { app, db: orm } = create(db.pool, false, {});
  try {
    const api = request(app),
      password = randomUUID();
    await api.get("/api/state").expect(401);
    const login = await api
      .post("/api/login")
      .send({ name: "owner", password, setup: true })
      .expect(200);
    const token = login.body.token;
    await api
      .post("/api/account")
      .set("Authorization", token)
      .send({ name: "till", role: "Cashier", password })
      .expect(200);
    await api
      .post("/api/post")
      .set("Authorization", token)
      .set("Idempotency-Key", randomUUID())
      .send({ kind: "Product", name: "Rice", cost: 10, price: 12, stock: 1 })
      .expect(200);
    const auth = (
      await api.post("/api/login").send({ name: "till", password }).expect(200)
    ).body.token;
    const state = (
      await api.get("/api/state").set("Authorization", auth).expect(200)
    ).body;
    expect(state.entities[0].cost).toBeUndefined();
    expect(state.docs).toHaveLength(0);
    await api
      .post("/api/post")
      .set("Authorization", auth)
      .set("Idempotency-Key", randomUUID())
      .send({ kind: "Adjustment" })
      .expect(400);
    await api.post("/api/backup").set("Authorization", auth).expect(400);
    await api.post("/api/logout").set("Authorization", auth).expect(200);
    await api.get("/api/state").set("Authorization", auth).expect(401);
  } finally {
    await orm?.$disconnect();
    await db.close();
  }
}, 60000);
test("remote dashboard requires MFA and has no financial write endpoints", async () => {
  const db = await temporary();
  const secret = new Secret(),
    pass = randomUUID(),
    env = {
      STORE_ID: randomUUID(),
      SYNC_TOKEN: randomUUID(),
      OWNER_NAME: "owner",
      OWNER_HASH: secure(pass),
      OWNER_TOTP: secret.base32,
    };
  try {
    const api = request(create(db.pool, true, env).app);
    await api.get("/api/state").expect(401);
    const login = {
      name: "owner",
      password: pass,
      code: new TOTP({ secret }).generate(),
    };
    const token = (await api.post("/api/login").send(login).expect(200)).body
      .token;
    await api.post("/api/login").send(login).expect(401);
    const data = (
      await api.get("/api/state").set("authorization", token).expect(200)
    ).body;
    expect(data.sync.stale).toBe(true);
    await api
      .post("/api/post")
      .set("authorization", token)
      .send({ kind: "Sale" })
      .expect(404);
    await api.post("/replicate").send({ store: env.STORE_ID }).expect(403);
  } finally {
    await db.close();
  }
}, 60000);
