import { useState } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import {
  Banknote,
  Wallet,
  ShoppingBag,
  Users,
  Plus,
  ArrowUpRight,
  Package,
  ReceiptText,
} from "lucide-react";
import { Link } from "react-router-dom";
import { metrics, date, ratio, sum, type Row } from "../../packages/business";
import { Table, show, money, stamp, useShop, match } from "./ui";
import { Breakdown } from "./analysis";
import { ImportProducts } from "./import";
import { Billing } from "./billing";
export function Pages({ page, data, submit }: Row) {
  const { entities, docs, user, cloud, sync } = data;
  const owner = user.role === "Owner",
    management = user.role !== "Cashier",
    write = !cloud;
  const modal = useShop((s) => s.modal);
  const search = useShop((s) => s.search);
  const all = (k: string): Row[] => entities.filter((m: Row) => m.kind === k);
  const products = all("Product"),
    customers = all("Customer"),
    suppliers = all("Supplier");
  const low = products.filter((p) => p.active && p.stock <= p.info.low);
  const today = date();
  const [range, select] = useState(page === "Dashboard" ? "Today" : "All time"),
    [start, from] = useState(today),
    [end, to] = useState(today),
    [report, choose] = useState("Daily summary");
  const yesterday = date(Date.now() - 86400000);
  const begin: Row = {
    "All time": "",
    Today: today,
    Yesterday: yesterday,
    "This week": date(
      Date.now() - ((new Date(today).getUTCDay() + 6) % 7) * 86400000,
    ),
    "This month": today.slice(0, 7) + "-01",
    "This year": today.slice(0, 4) + "-01",
    Custom: start,
  };
  const until =
    range === "Yesterday" ? yesterday : range === "Custom" ? end : today;
  const filtered: Row[] = docs.filter(
    (d: Row) => d.day >= begin[range] && d.day <= until,
  );
  const filter = (
    <div className="row">
      <select value={range} onChange={(e) => select(e.target.value)}>
        {Object.keys(begin).map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      {range === "Custom" && (
        <>
          <input
            type="date"
            value={start}
            onChange={(e) => from(e.target.value)}
          />
          <input type="date" value={end} onChange={(e) => to(e.target.value)} />
        </>
      )}
    </div>
  );
  const policy = all("Settings")[0]?.info || {};
  const permitted = (k: string) =>
    management ||
    !(
      (k === "Customer" && policy.blockRegistration) ||
      (k === "Collection" && policy.blockCollections) ||
      (["Cash in", "Cash out"].includes(k) && policy.blockDrawer)
    );
  const add = (kind: string, label = "Add " + kind, p: Row = {}) =>
    write &&
    permitted(kind) && (
      <button className="primary" onClick={() => show(kind, p)}>
        <Plus />
        {label}
      </button>
    );
  const invoice = (d: Row) => ({
    Invoice: d.number,
    Date: d.day,
    Customer: d.info.customer,
    Cashier: d.cashier,
    Total: money(d.total),
    "At checkout": money(d.total - d.debt),
    Remaining: money(d.left),
    Method: [
      d.cash && "Cash",
      d.card && "Card",
      d.bank && "Bank",
      d.debt && "Credit",
    ]
      .filter(Boolean)
      .join(" + "),
    Status: !d.left ? "Paid" : d.left === d.total ? "Unpaid" : "Partial",
    Due: d.due || "—",
    Overdue:
      d.left && d.due && d.due < today
        ? Math.round((Date.parse(today) - Date.parse(d.due)) / 86400000) +
          " days"
        : "—",
    _: d,
  });
  const view = (d: Row) => (
    <button onClick={() => show("Receipt", d)}>View</button>
  );
  const sales = filtered.filter((d) => d.kind === "Sale").reverse();
  const table = (
    title: string,
    rows: Row[],
    buttons?: (r: Row) => React.ReactNode,
  ) => (
    <Table
      title={title}
      rows={rows.filter((r) => match(r, search))}
      buttons={buttons}
      exportable={management}
    />
  );
  const m = metrics(filtered);
  const days = [...new Set(filtered.map((d) => d.day))].sort();
  const daily = days.map((day) => ({
    day,
    ...metrics(filtered.filter((d) => d.day === day)),
  }));
  const overdue: Row[] = docs.filter(
    (d: Row) =>
      d.left &&
      d.due &&
      d.due < today &&
      customers.some((c) => c.id === d.party),
  );
  const cards: [string, string, typeof Users][] = [
    ["Total sales", money(m.revenue), ShoppingBag],
    ["Cash from sales", money(m.cash), Banknote],
    ["Credit extended", money(m.credit), Wallet],
    ["Debtor collections", money(m.collections), Users],
    ["Receivables", money(sum(customers, "balance")), ReceiptText],
    ["Overdue", money(sum(overdue, "left")), Users],
    ["Transactions", String(m.count), ReceiptText],
    ["Low stock", String(low.length), Package],
  ];
  if (management)
    cards.splice(
      4,
      0,
      ["Expenses", money(m.expenses), Wallet],
      ["Gross profit", money(m.gross), Banknote],
      ["Net operating profit", money(m.profit), Banknote],
      ["Supplier payables", money(sum(suppliers, "balance")), Wallet],
      [
        "Inventory value",
        money(products.reduce((s, p) => s + ratio(p.stock, p.cost, 1e7), 0)),
        Package,
      ],
      ["Cash incl. collections", money(m.received), Banknote],
      ["Customers", String(customers.length), Users],
      ["Products", String(products.length), Package],
    );
  const grid = (items: typeof cards) => (
    <div className="stats">
      {items.map(([label, value, Icon]) => (
        <article key={label}>
          <div className="row between">
            {label}
            <span className="tile">
              <Icon />
            </span>
          </div>
          <strong>{value}</strong>
        </article>
      ))}
    </div>
  );
  const history = (rows: Row[]) =>
    table(
      page,
      rows
        .slice()
        .reverse()
        .map((d) => ({
          Date: d.day,
          Reference: d.number,
          Type: d.kind,
          Name: d.info.customer,
          Amount: money(d.total),
          Cash: money(d.cash),
          Balance: money(d.left),
          Category: d.info.category,
          Notes: d.info.notes,
          Cashier: d.cashier,
          _: d,
        })),
      (d) => (
        <>
          {view(d)}
          {write &&
            management &&
            d.kind === "Cheque" &&
            !docs.some((o: Row) => o.source === d.id) &&
            ["Clear", "Reject"].map((k) => (
              <button key={k} onClick={() => show(k, { source: d.id })}>
                {k}
              </button>
            ))}
          {write &&
            owner &&
            ["Collection", "Clear"].includes(d.kind) &&
            !docs.some((o: Row) => o.source === d.id) && (
              <button onClick={() => show("Reverse", { source: d.id })}>
                Reverse
              </button>
            )}
        </>
      ),
    );
  const movement = filtered
    .flatMap((d) =>
      d.lines.map((l: Row) => ({
        Date: d.day,
        Product: l.name,
        Type: d.kind,
        Before: l.before / 1000,
        Change: (l.after - l.before) / 1000,
        After: l.after / 1000,
        Reference: d.number,
        By: d.cashier,
        Reason: d.info.notes,
      })),
    )
    .reverse();
  const stock = (ps: Row[]) =>
    ps.map((p) => ({
      Product: p.name,
      SKU: p.sku,
      Barcode: p.barcode,
      Stock: p.stock / 1000,
      Unit: p.info.unit,
      Price: money(p.price),
      Category: p.info.category,
      Expiry: p.info.expiry,
      ...(management
        ? {
            Cost: money(Math.round(p.cost / 10000)),
            Value: money(ratio(p.stock, p.cost, 1e7)),
          }
        : {}),
      Active: p.active ? "Yes" : "No",
      _: p,
    }));
  const accountRows = (rows: Row[]) =>
    rows.map((r) => ({
      Name: r.name,
      Mobile: r.info.phone,
      Outstanding: money(r.balance),
      Overdue: money(
        sum(
          overdue.filter((d) => d.party === r.id),
          "left",
        ),
      ),
      ID: r.id.slice(0, 8),
      Active: r.active ? "Yes" : "No",
      _: r,
    }));
  const edit = (r: Row) =>
    write &&
    management && (
      <>
        <button onClick={() => show(r.kind, r)}>Edit</button>
        <button
          onClick={() => {
            if (confirm("Change active status?"))
              void submit({
                ...r,
                ...r.info,
                active: !r.active,
                price: r.price / 100,
                minimum: r.info.minimum / 100 || 0,
                wholesale: r.info.wholesale / 100 || 0,
                low: r.info.low / 1000 || 0,
                limit: r.info.limit / 100 || 0,
              });
          }}
        >
          {r.active ? "Archive" : "Activate"}
        </button>
      </>
    );
  switch (page) {
    case "Dashboard": {
      const chart =
        range === "Today" || range === "Yesterday"
          ? Array.from({ length: 12 }, (_, i) => ({
              label: String(i * 2).padStart(2, "0") + ":00",
              ...metrics(
                filtered.filter(
                  (d) =>
                    Math.floor(
                      new Date(Date.parse(d.created) + 19800000).getUTCHours() /
                        2,
                    ) === i,
                ),
              ),
            }))
          : daily.map((d) => ({ ...d, label: d.day.slice(5) }));
      return (
        <>
          <div className="row between">
            <div>
              <h2>Business overview</h2>
              <p>Welcome back, {user.name}</p>
            </div>
            <div className="row">
              {filter}
              {write && (
                <Link className="btn primary" to="/Point of Sale">
                  <Plus />
                  New sale
                </Link>
              )}
            </div>
          </div>
          {grid(cards.slice(0, 4))}
          <div className="overview">
            <section className="panel">
              <div className="row between">
                <h3>Sales overview</h3>
                <small className="good">
                  ● Sales{" "}
                  {management && <span className="blue">　● Profit</span>}
                </small>
              </div>
              <ResponsiveContainer width="100%" height={225}>
                <AreaChart data={chart} margin={{ top: 16, right: 12 }}>
                  <defs>
                    <linearGradient id="green" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10b981" stopOpacity=".24" />
                      <stop
                        offset="100%"
                        stopColor="#10b981"
                        stopOpacity=".01"
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} strokeDasharray="4 4" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} />
                  <YAxis
                    tickFormatter={(v) => String(v / 100)}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip formatter={(v) => money(Number(v))} />
                  <Area
                    isAnimationActive={false}
                    type="monotone"
                    dataKey="revenue"
                    stroke="#059669"
                    strokeWidth={3}
                    fill="url(#green)"
                  />
                  {management && (
                    <Area
                      isAnimationActive={false}
                      dataKey="profit"
                      type="monotone"
                      stroke="#5284ec"
                      fill="none"
                      strokeWidth={2}
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </section>
            <section className="panel">
              <h3>{write ? "Quick actions" : "Accounts"}</h3>
              {write ? (
                <div className="quick">
                  {[
                    ["Customer", "Add customer"],
                    ["Collection", "Receive payment"],
                    ...(management
                      ? [
                          ["Product", "Add product"],
                          ["Expense", "Add expense"],
                        ]
                      : []),
                  ]
                    .filter(([k]) => permitted(k))
                    .map(([k, t]) => (
                      <button key={k} onClick={() => show(k)}>
                        <Plus />
                        {t}
                        <ArrowUpRight />
                      </button>
                    ))}
                  {management && <Link to="/Purchases">New purchase →</Link>}
                </div>
              ) : (
                cards.slice(4, 8).map(([k, v]) => (
                  <p key={k}>
                    {k} · {v}
                  </p>
                ))
              )}
            </section>
          </div>
          {table(
            "Recent transactions",
            sales
              .slice(0, 6)
              .map((d) => ({
                Invoice: d.number,
                Customer: d.info.customer,
                Time: stamp(d.created),
                Total: money(d.total),
                Status: invoice(d).Status,
                _: d,
              })),
            view,
          )}
          {grid(cards.slice(4))}
          <Breakdown
            docs={filtered}
            products={products}
            management={management}
          />
          {table("Low stock", stock(low))}
          {table(
            "Outstanding customers",
            accountRows(customers.filter((c) => c.balance > 0)),
          )}
          {table("Overdue invoices", overdue.map(invoice), view)}
          {table(
            "Recent collections",
            filtered
              .filter((d) => d.kind === "Collection" || d.kind === "Clear")
              .reverse()
              .slice(0, 5)
              .map((d) => ({
                Date: d.day,
                Reference: d.number,
                Customer: d.info.customer,
                Amount: money(d.total),
                _: d,
              })),
            view,
          )}
        </>
      );
    }
    case "Point of Sale":
    case "Purchases":
      return (
        <>
          <Billing
            data={data}
            submit={submit}
            purchase={page === "Purchases"}
          />
          {page === "Purchases" &&
            history(filtered.filter((d) => d.kind === "Purchase"))}
        </>
      );
    case "Sales History":
    case "Credit Sales":
      return (
        <>
          {filter}
          {table(
            page,
            sales
              .filter((d) => page === "Sales History" || d.debt)
              .map(invoice),
            (d) => (
              <>
                {view(d)}
                {write && permitted("Collection") && d.left > 0 && (
                  <button
                    onClick={() => show("Collection", { party: d.party })}
                  >
                    Collect
                  </button>
                )}
                {management && write && (
                  <button
                    onClick={() => show("Sales return", { source: d.id })}
                  >
                    Return
                  </button>
                )}
              </>
            ),
          )}
        </>
      );
    case "Products":
      return (
        <>
          <div className="row">
            {management && add("Product")}
            {management && write && (
              <button onClick={() => show("Import products")}>
                Import products
              </button>
            )}
          </div>
          {modal === "Import products" && (
            <ImportProducts products={products} />
          )}
          {table(page, stock(products), (p) => (
            <>
              {edit(p)}
              <button onClick={() => show("Barcode", p)}>Label</button>
            </>
          ))}
        </>
      );
    case "Categories":
      return (
        <>
          {add("Category")}
          {table(
            page,
            all("Category").map((c) => ({
              Name: c.name,
              Active: String(c.active),
              _: c,
            })),
            edit,
          )}
        </>
      );
    case "Stock Management":
      return (
        <>
          {add("Adjustment", "Adjust stock")}
          {filter}
          {table("Stock movements", movement)}
        </>
      );
    case "Customers":
    case "Outstanding Balances":
    case "Customer Ledger":
    case "Suppliers": {
      const supplier = page === "Suppliers";
      return (
        <>
          {add(supplier ? "Supplier" : "Customer")}
          {table(
            page,
            accountRows(
              supplier
                ? suppliers
                : customers.filter(
                    (c) => page !== "Outstanding Balances" || c.balance,
                  ),
            ),
            (r) => (
              <>
                <button onClick={() => show("Statement", r)}>Statement</button>
                {write && permitted("Collection") && r.balance > 0 && (
                  <button
                    onClick={() =>
                      show(supplier ? "Supplier payment" : "Collection", {
                        party: r.id,
                      })
                    }
                  >
                    Pay
                  </button>
                )}
                {edit(r)}
              </>
            ),
          )}
        </>
      );
    }
    case "Cash Register": {
      const own: Row[] = docs.filter((d: Row) => d.actor === user.id),
        last = own.filter((d) => ["Open", "Close"].includes(d.kind)).at(-1);
      return (
        <>
          {last?.kind === "Open" ? (
            <>
              <h2>
                Expected cash {money(sum(own.slice(own.indexOf(last)), "cash"))}
              </h2>
              <div className="row">
                {["Cash in", "Cash out", "Close"].filter(permitted).map((k) => (
                  <div key={k}>{add(k, k)}</div>
                ))}
              </div>
            </>
          ) : (
            add("Open", "Open register")
          )}
          {last?.kind === "Close" && (
            <p>Last closing variance {money(last.info.variance)}</p>
          )}
          {history(
            own.filter((d) => d.cash || ["Open", "Close"].includes(d.kind)),
          )}
        </>
      );
    }
    case "Reports": {
      const balances = docs.filter(
        (d: Row) => d.left && customers.some((c) => c.id === d.party),
      );
      const aging = balances.map((d: Row) => {
        const late = d.due
          ? Math.max(0, (Date.parse(today) - Date.parse(d.due)) / 86400000)
          : 0;
        return {
          Invoice: d.number,
          Customer: d.info.customer,
          Outstanding: money(d.left),
          Due: d.due || "—",
          Days: late,
          Aging: !d.due
            ? "No due date"
            : !late
              ? "Not due"
              : late <= 30
                ? "1–30"
                : late <= 60
                  ? "31–60"
                  : late <= 90
                    ? "61–90"
                    : "Over 90",
        };
      });
      const reports: Row = {
        "Customer aging": aging,
        "Expired products": stock(
          products.filter((p) => p.info.expiry && p.info.expiry < today),
        ),
        "Out of stock": stock(products.filter((p) => !p.stock)),
        "Daily summary": daily.map((d) => ({
          Date: d.day,
          Sales: money(d.revenue),
          Gross: money(d.gross),
          Expenses: money(d.expenses),
          Profit: money(d.profit),
          Cash: money(d.received),
          Credit: money(d.credit),
          Collections: money(d.collections),
        })),
        Sales: sales.map(invoice),
        "Stock movements": movement,
        "Current inventory": stock(products),
        "Low stock": stock(low),
        "Overdue accounts": overdue.map(invoice),
        Customers: accountRows(customers),
        Suppliers: accountRows(suppliers),
        "Payment methods": filtered.map((d) => ({
          Date: d.day,
          Reference: d.number,
          Type: d.kind,
          Cash: money(d.cash),
          Bank: money(d.bank),
          Card: money(d.card),
          Debt: money(d.debt),
        })),
      };
      for (const k of ["Product", "Category", "Customer", "Cashier"]) {
        const groups: Row = Object.create(null);
        for (const d of filtered.filter((d) =>
          ["Sale", "Sales return"].includes(d.kind),
        ))
          for (const l of d.lines) {
            const key =
              k === "Product"
                ? l.name
                : k === "Category"
                  ? products.find((p) => p.id === l.product)?.info.category ||
                    "Other"
                  : k === "Customer"
                    ? d.info.customer
                    : d.cashier;
            groups[key] =
              (groups[key] || 0) + l.net * (d.kind === "Sale" ? 1 : -1);
          }
        reports["By " + k] = Object.entries(groups).map(([label, n]) => ({
          [k]: label,
          Sales: money(Number(n)),
        }));
      }
      return (
        <>
          {filter}
          {grid(cards)}
          <select value={report} onChange={(e) => choose(e.target.value)}>
            {Object.keys(reports).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          {table(
            report + " · " + (range === "Custom" ? start + " – " + end : range),
            reports[report],
          )}
          {history(filtered)}
        </>
      );
    }
    case "Settings":
      return (
        <>
          {add("Settings", "Shop & receipt settings", all("Settings")[0])}
          <button onClick={() => show("Change password")}>
            Change password
          </button>
        </>
      );
    case "Synchronization":
      return (
        <>
          <p>
            {sync.problem ||
              (!sync.configured
                ? "Cloud is not configured"
                : "Cloud connection configured")}{" "}
            · Last sync {stamp(sync.last)}
          </p>
          {owner && sync.configured && (
            <button onClick={() => submit({}, false, "sync")}>
              Sync now / Retry
            </button>
          )}
          {table("Event history", sync.history)}
        </>
      );
    case "Users and Roles":
      return (
        <>
          {add("User")}
          {table(
            "Accounts",
            data.users.map((r: Row) => ({
              Name: r.name,
              Role: r.role,
              Active: String(r.active),
              _: r,
            })),
            (r) =>
              r.id !== user.id && (
                <button
                  onClick={() =>
                    submit({ id: r.id, active: !r.active }, false, "account")
                  }
                >
                  {r.active ? "Disable" : "Enable"}
                </button>
              ),
          )}
          {table(
            "Audit history",
            data.logs.map((r: Row) => ({
              Time: stamp(r.created),
              User: r.actor,
              Action: r.action,
              Record: r.record,
              Reason: r.details?.notes,
            })),
          )}
        </>
      );
    case "Backup and Restore":
      return (
        <>
          <button
            className="primary"
            onClick={() => submit({}, false, "backup")}
          >
            Backup now
          </button>
          <p>
            For recovery, stop billing and follow the restore procedure in
            README.
          </p>
          {table(
            "Local backups",
            data.files.map((File: string) => ({ File })),
          )}
        </>
      );
    default: {
      const k: Row = {
        "Receive Payments": "Collection",
        "Supplier Payments": "Supplier payment",
        "Sales Returns": "Sales return",
        "Purchase Returns": "Purchase return",
        Expenses: "Expense",
      };
      return (
        <>
          {add(k[page], "New " + k[page])}
          {filter}
          {history(
            filtered.filter(
              (d) =>
                d.kind === k[page] ||
                (k[page] === "Collection" &&
                  ["Clear", "Reject", "Cheque", "Reverse"].includes(d.kind)),
            ),
          )}
        </>
      );
    }
  }
}
