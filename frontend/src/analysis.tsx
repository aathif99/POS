import { useState } from "react";
import {
  ResponsiveContainer,
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { type Row, sum, date } from "../../packages/business";
import { Table, money, show } from "./ui";
export function Breakdown({
  docs,
  products,
  management,
}: {
  docs: Row[];
  products: Row[];
  management: boolean;
}) {
  const [key, choose] = useState("Payment methods");
  const groups: Record<string, Record<string, number>> = {
    "Payment methods": {},
    "Cash and credit": {},
    "Best sellers": {},
    "Sales by category": {},
  };
  if (management) groups["Monthly expenses"] = {};
  function add(group: string, label: string, n: number) {
    const record = groups[group];
    const safe = " " + label;
    record[safe] = (record[safe] || 0) + n;
  }
  for (const d of docs) {
    if (d.kind === "Sale") {
      for (const method of ["cash", "card", "bank"])
        add("Payment methods", method, d[method]);
      add("Cash and credit", "Paid at sale", d.total - d.debt);
      add("Cash and credit", "Credit", d.debt);
    }
    if (["Sale", "Sales return"].includes(d.kind))
      for (const l of d.lines) {
        const n = d.kind === "Sale" ? l.net : -l.net;
        add("Best sellers", l.name, n);
        add(
          "Sales by category",
          products.find((p) => p.id === l.product)?.info.category || "Other",
          n,
        );
      }
    if (d.kind === "Expense" && management)
      add("Monthly expenses", d.day.slice(0, 7), d.total);
  }
  const rows = Object.entries(groups[key])
    .sort(([a, v], [b, w]) =>
      key === "Monthly expenses" ? a.localeCompare(b) : w - v,
    )
    .slice(0, 10)
    .map(([name, amount]) => ({ name, amount }));
  return (
    <section className="panel">
      <div className="row between">
        <h3>Breakdown</h3>
        <select value={key} onChange={(e) => choose(e.target.value)}>
          {Object.keys(groups).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      {rows.length ? (
        <ResponsiveContainer width="100%" height={230}>
          <BarChart data={rows}>
            <CartesianGrid strokeDasharray="4 4" vertical={false} />
            <XAxis dataKey="name" />
            <YAxis tickFormatter={(v) => String(v / 100)} />
            <Tooltip formatter={(v) => money(Number(v))} />
            <Bar
              isAnimationActive={false}
              dataKey="amount"
              fill="#059669"
              maxBarSize={60}
              radius={[6, 6, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <div className="empty">No activity in this period</div>
      )}
    </section>
  );
}
export function Statement({ p, docs }: { p: Row; docs: Row[] }) {
  const [start, from] = useState(""),
    [end, to] = useState(date());
  const all = docs
    .filter((d) => d.party === p.id)
    .sort((a, b) => a.day.localeCompare(b.day));
  const opening = sum(
    all.filter((d) => d.day < start),
    "debt",
  );
  const selected = all.filter((d) => d.day >= start && d.day <= end);
  let running = opening;
  const rows = selected.map((d) => ({
    Date: d.day,
    Reference: d.number,
    Description: d.kind,
    Debit: money(Math.max(d.debt, 0)),
    Credit: money(Math.max(-d.debt, 0)),
    Balance: money((running += d.debt)),
    _: d,
  }));
  const customer = p.kind === "Customer";
  const sales = all.filter((d) => d.kind === (customer ? "Sale" : "Purchase"));
  const payments = all.filter((d) =>
    customer
      ? ["Collection", "Clear"].includes(d.kind)
      : d.kind === "Supplier payment",
  );
  return (
    <>
      <h3>
        {p.name} · {p.id.slice(0, 8)}
      </h3>
      <p>
        {p.info.phone} {p.info.address} {p.info.notes}
      </p>
      <p>
        Lifetime purchases {money(sum(sales, "total"))} · Credit{" "}
        {money(sum(sales, "debt"))} · Last purchase {sales.at(-1)?.day || "—"} ·
        Last payment {payments.at(-1)?.day || "—"}
      </p>
      <div className="row noPrint">
        <label>
          From
          <input
            type="date"
            value={start}
            onChange={(e) => from(e.target.value)}
          />
        </label>
        <label>
          Through
          <input type="date" value={end} onChange={(e) => to(e.target.value)} />
        </label>
      </div>
      <p>
        Opening {money(opening)} · Debits{" "}
        {money(
          sum(
            selected.filter((d) => d.debt > 0),
            "debt",
          ),
        )}{" "}
        · Credits{" "}
        {money(
          -sum(
            selected.filter((d) => d.debt < 0),
            "debt",
          ),
        )}
      </p>
      <h3>Closing {money(running)}</h3>
      <Table
        title={p.name + " statement " + (start || "opening") + " to " + end}
        rows={rows}
        buttons={(r) => (
          <button onClick={() => show("Receipt", r)}>View</button>
        )}
      />
    </>
  );
}
