export type Row = Record<string, any>;
export function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new Error("Input: " + msg);
}
export function scale(v: unknown, d = 2) {
  const s = String(v || 0);
  check(
    new RegExp("^\\d{1,11}(?:\\.\\d{1," + d + "})?$").test(s),
    "Enter a valid positive number with up to " + d + " decimal places",
  );
  const [a, b = ""] = s.split(".");
  return Number(a + b.padEnd(d, "0"));
}
export const qty = (v: unknown) => scale(v, 3);
export function ratio(n: number, m: number, d: number) {
  check([n, m, d].every(Number.isSafeInteger) && d > 0, "Invalid calculation");
  const r = Number(
    (BigInt(n) * BigInt(m) + BigInt(Math.floor(d / 2))) / BigInt(d),
  );
  check(Number.isSafeInteger(r), "Amount too large");
  return r;
}
export function sum(rows: Row[], key: string) {
  return rows.reduce((s, r) => s + Number(r[key] || 0), 0);
}
export const date = (time = Date.now()) =>
  new Date(time + 19800000).toISOString().slice(0, 10);
export function priceLines(lines: Row[], discount = 0, rate = 0, extra = 0) {
  let base = 0;
  const parts = lines.map((l) => {
    const n = ratio(l.price, l.qty, 1000) - l.discount;
    check(n >= 0 && l.qty > 0, "Check quantity and discount");
    base += n;
    return n;
  });
  check(
    base >= discount &&
      rate <= 10000 &&
      base + extra < 1e14 &&
      (!extra || base),
    "Invalid discount, tax or costs",
  );
  let seen = 0,
    net = 0,
    tax = 0;
  return parts.map((n) => {
    seen += n;
    const t = base ? ratio(seen, base - discount + extra, base) : 0,
      u = ratio(t, rate, 10000);
    const part = { net: t - net, tax: u - tax };
    net = t;
    tax = u;
    return part;
  });
}
export function project(events: Row[]) {
  const masters = new Map(),
    docs: Row[] = [],
    audit: Row[] = [];
  for (const e of events) {
    for (const m of e.entities || []) masters.set(m.id, m);
    if (e.doc) docs.push(e.doc);
    if (e.audit) audit.push(e.audit);
  }
  const entities: Row[] = [...masters.values()];
  const allocated: Row = {},
    balances: Row = {};
  for (const d of docs) {
    for (const a of d.allocations)
      allocated[a.invoice] = (allocated[a.invoice] || 0) + a.amount;
    if (d.party) balances[d.party] = (balances[d.party] || 0) + d.debt;
  }
  return {
    entities: entities.map(
      (m) => ({ ...m, balance: balances[m.id] || 0 }) as Row,
    ),
    docs: docs.map(
      (d) =>
        ({ ...d, left: Math.max(0, d.debt - (allocated[d.id] || 0)) }) as Row,
    ),
    audit,
  };
}
export function metrics(docs: Row[]) {
  const sales = docs.filter((d) => d.kind === "Sale"),
    returns = docs.filter((d) => d.kind === "Sales return");
  const revenue =
    sum(sales, "total") -
    sum(sales, "tax") -
    sum(returns, "total") +
    sum(returns, "tax");
  const gross = revenue - sum(sales, "cogs") + sum(returns, "cogs"),
    expenses = sum(
      docs.filter((d) => d.kind === "Expense"),
      "total",
    );
  const collections = docs.reduce(
    (n, d) =>
      n +
      (["Collection", "Clear"].includes(d.kind)
        ? d.total
        : d.kind === "Reverse"
          ? -d.total
          : 0),
    0,
  );
  return {
    revenue,
    gross,
    expenses,
    profit: gross - expenses,
    collections,
    credit: sum(sales, "debt"),
    cash: sum(sales, "cash"),
    received:
      sum(sales, "cash") +
      sum(
        docs.filter((d) => ["Collection", "Reverse"].includes(d.kind)),
        "cash",
      ),
    count: sales.length,
  };
}
