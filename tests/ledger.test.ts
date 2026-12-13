import { test, expect, beforeAll, afterAll } from "vitest";
import { randomUUID as uuid } from "node:crypto";
import { temporary } from "./db.ts";
import { post, read } from "../backend/local/ledger.ts";
import { metrics, type Row } from "../packages/business.ts";
import { worker, receiver, remote } from "../backend/sync.ts";
import express from "express";
import { Pool } from "pg";
let db: Awaited<ReturnType<typeof temporary>>;
const owner = { id: uuid(), role: "Owner", name: "Tester" };
beforeAll(async () => {
  db = await temporary();
  await db.pool.query('insert into "Account" values($1,$2,$3,$4,true)', [
    owner.id,
    owner.name,
    "unused",
    owner.role,
  ]);
}, 30000);
afterAll(async () => {
  await db?.close();
});
const send = (kind: string, b: Row = {}, key = uuid()) =>
  post(db.pool, owner, key, { kind, ...b });
test("mandatory credit lifecycle, allocations, stock and duplicate protection", async () => {
  await send("Open", { amount: 0 });
  const party = (await send("Customer", { name: "Test", opening: 0 })).record;
  const product = (
    await send("Product", { name: "Unit", stock: 4, cost: 3000, price: 5000 })
  ).record;
  const line = { product, price: 5000, qty: 1 };
  await send("Sale", { party, lines: [{ ...line, qty: 2 }] });
  await send("Sale", { party, lines: [line], cash: 2000 });
  expect(
    (await read(db.pool)).entities.find((m) => m.id === party)?.balance,
  ).toBe(1300000);
  const id = uuid(),
    pay = { party, amount: 8000 };
  await send("Collection", pay, id);
  await send("Collection", pay, id);
  const state = await read(db.pool);
  expect(state.entities.find((m) => m.id === party)?.balance).toBe(500000);
  expect(state.entities.find((m) => m.id === product)?.stock).toBe(1000);
  expect(
    state.docs.filter((d) => d.kind === "Sale").map((d) => d.left),
  ).toEqual([200000, 300000]);
  expect(
    state.docs.filter((d) => d.party === party).map((d) => d.debt),
  ).toEqual([1000000, 300000, -800000]);
  expect(metrics(state.docs)).toMatchObject({
    received: 1000000,
    revenue: 1500000,
    gross: 600000,
    collections: 800000,
  });
  await expect(send("Collection", { party, amount: 9999 })).rejects.toThrow();
  await expect(send("Sale", { lines: [line] })).rejects.toThrow();
  const concurrent = await Promise.allSettled([
    send("Sale", { lines: [line], card: 5000 }),
    send("Sale", { lines: [line], bank: 5000 }),
  ]);
  expect(concurrent.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});
test("supplier, weighted cost, returns, cheque settlement, reversal and drawer", async () => {
  const supplier = (await send("Supplier", { name: "A", opening: 50 })).record;
  const party = (await send("Customer", { name: "B", opening: 100 })).record;
  const product = (
    await send("Product", { name: "C", stock: 2, cost: 100, price: 300 })
  ).record;
  const lines = [{ product, qty: 2, price: 200 }];
  const purchase = await send("Purchase", {
    party: supplier,
    lines,
    paid: 100,
  });
  expect(
    (await read(db.pool)).entities.find((m) => m.id === product)?.cost,
  ).toBe(150000000);
  await send("Purchase return", {
    source: purchase.document,
    notes: "Damaged",
    lines: [{ product, qty: 1 }],
  });
  await send("Supplier payment", { party: supplier, amount: 150 });
  const sale = await send("Sale", {
    party,
    lines: [{ product, qty: 2, price: 300 }],
    cash: 100,
    card: 100,
    bank: 100,
  });
  await send("Sales return", {
    source: sale.document,
    notes: "Return",
    lines: [{ product, qty: 1 }],
  });
  await expect(
    send("Sales return", { source: sale.document, notes: "Return", lines }),
  ).rejects.toThrow();
  const cheque = await send("Collection", {
    party,
    amount: 100,
    method: "Cheque",
    reference: "CHK",
  });
  const clear = await send("Clear", { source: cheque.document });
  await send("Reverse", { source: clear.document, notes: "Incorrect" });
  await send("Expense", { category: "Power", amount: 50 });
  const state = await read(db.pool);
  expect(state.entities.find((m) => m.id === supplier)?.balance).toBe(0);
  expect(state.entities.find((m) => m.id === party)?.balance).toBe(10000);
  const expected = state.docs.reduce((n, d) => n + d.cash, 0);
  await send("Close", { amount: expected / 100 });
  expect((await read(db.pool)).docs.at(-1)?.info.variance).toBe(0);
});
test("offline backlog, fresh connection, lost acknowledgement and ordered mirror", async () => {
  const app = express(),
    store = uuid(),
    token = uuid();
  let cut = false,
    calls = 0;
  app.use(express.json(), (req, res, next) => {
    if (cut && ++calls === 9) {
      res.sendStatus(503);
      return;
    }
    next();
  });
  receiver(app, db.pool, store, token);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const url = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  try {
    await send("Open");
    const party = (await send("Customer", { name: "Offline" })).record;
    const product = (
      await send("Product", {
        name: "Offline product",
        price: 10,
        stock: 30,
        cost: 1,
      })
    ).record;
    const lines = [{ product, qty: 1, price: 10 }];
    await send("Sale", { lines, cash: 20 });
    await worker(db.pool, url, store, token).run();
    for (let i = 0; i < 15; i++)
      await send("Sale", { lines, party, cash: i < 10 ? 10 : 0 });
    for (let i = 0; i < 3; i++) await send("Collection", { party, amount: 5 });
    await send("Expense", { amount: 1, category: "Other" });
    await send("Purchase", {
      party: (await send("Supplier", { name: "Goods" })).record,
      lines,
    });
    const restarted = new Pool({ connectionString: db.url });
    cut = true;
    const w = worker(restarted, url, store, token);
    await w.run();
    expect((await w.status()).pending).toBeGreaterThan(0);
    cut = false;
    await restarted.query(
      "update outbox set synced=null,status='Syncing' where seq=(select max(seq) from outbox where synced is not null)",
    );
    await w.run(true);
    expect((await w.status()).pending).toBe(0);
    const cloud = await remote(restarted, store),
      local = await read(restarted);
    expect(cloud.docs).toEqual(local.docs);
    expect(cloud.entities).toEqual(local.entities);
    expect(cloud.sync.stale).toBe(false);
    await restarted.end();
  } finally {
    server.close();
  }
}, 30000);
