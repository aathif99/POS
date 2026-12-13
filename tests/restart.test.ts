import { test, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { temporary } from "./db.ts";
import { create } from "../backend/server.ts";
import { remote } from "../backend/sync.ts";
import request from "supertest";
import { metrics } from "../packages/business.ts";
test("offline shop API restart and cloud recovery", async () => {
  const local = await temporary(),
    mirror = await temporary();
  const env = {
    STORE_ID: randomUUID(),
    SYNC_TOKEN: randomUUID(),
    OWNER_NAME: "owner",
    OWNER_HASH: "unused",
    OWNER_TOTP: "JBSWY3DPEHPK3PXP",
  };
  const receiver = create(mirror.pool, true, env).app;
  const listen = async (port: number) => {
    const server = receiver.listen(port, "127.0.0.1");
    await new Promise<void>((r) => server.once("listening", r));
    return server;
  };
  let server = await listen(0);
  const port = (server.address() as { port: number }).port;
  const config = { ...env, CLOUD_URL: "http://127.0.0.1:" + port };
  let shop = create(local.pool, false, config);
  const active = new Pool({ connectionString: local.url });
  let api = request(shop.app);
  const pass = randomUUID();
  try {
    const token = (
      await api
        .post("/api/login")
        .send({ name: "owner", password: pass, setup: true })
        .expect(200)
    ).body.token;
    const send = async (kind: string, fields = {}) =>
      (
        await api
          .post("/api/post")
          .set("authorization", token)
          .set("idempotency-key", randomUUID())
          .send({ kind, ...fields })
          .expect(200)
      ).body.record;
    const wait = async () => {
      await expect
        .poll(async () => (await shop.sync.status()).busy, { timeout: 8000 })
        .toBe(false);
    };
    await send("Open");
    const product = await send("Product", {
      name: "Tea",
      price: 10,
      cost: 6,
      stock: 30,
    });
    const party = await send("Customer", { name: "Buyer" });
    const supplier = await send("Supplier", { name: "Vendor" });
    const lines = [{ qty: 1, price: 10, product }];
    await send("Sale", { lines, cash: 10 });
    await wait();
    expect((await shop.sync.status()).pending).toBe(0);
    await new Promise<void>((r) => server.close(() => r()));
    for (let i = 0; i < 10; i++) await send("Sale", { lines, cash: 10 });
    for (let i = 0; i < 5; i++) await send("Sale", { lines, party });
    for (let i = 0; i < 3; i++) await send("Collection", { party, amount: 10 });
    await send("Purchase", { lines, party: supplier });
    await send("Expense", { amount: 3, category: "Power" });
    await wait();
    await shop.db?.$disconnect();
    shop = create(active, false, config);
    api = request(shop.app);
    const state = (
      await api.get("/api/state").set("authorization", token).expect(200)
    ).body;
    expect(state.sync.pending).toBe(20);
    expect(metrics(state.docs)).toMatchObject({
      revenue: 16000,
      collections: 3000,
      profit: 6100,
    });
    server = await listen(port);
    await shop.sync.run(true);
    const synced = await remote(mirror.pool, env.STORE_ID);
    expect(synced.docs).toEqual(state.docs);
    expect(synced.entities).toEqual(state.entities);
  } finally {
    server.close();
    await shop.db?.$disconnect();
    await active.end();
    await local.close();
    await mirror.close();
  }
}, 90000);
