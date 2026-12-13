import { Statement } from "./analysis";
import { useState, useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";
import { type Row, date, sum, scale } from "../../packages/business";
import { Modal, money, useShop, set, show, match } from "./ui";
import { Receipt } from "./billing";
const fields: Row = {
  Product:
    "name! sku barcode category brand supplier unit price! wholesale minimum cost stock low expiry notes",
  Customer: "name! phone alternate email address limit days opening notes",
  Supplier: "name! company phone alternate email address opening notes",
  Category: "name!",
  Settings:
    "name! phone address email registration prefix receiptPrefix purchasePrefix footer paper tax defaultLimit days noCredit autoPrint allowDiscounts blockCollections blockRegistration blockDrawer",
  Collection: "party! amount! method day reference notes",
  "Supplier payment": "party! amount! method day reference notes",
  Expense: "category! amount! method day reference notes",
  Adjustment: "product! direction qty! notes!",
  Open: "amount! notes",
  Close: "amount! notes",
  "Cash in": "amount! notes!",
  "Cash out": "amount! notes!",
  "Sales return": "source! notes! damaged",
  "Purchase return": "source! notes!",
  Reverse: "notes!",
  Clear: "notes",
  Reject: "notes!",
  User: "name! password! role",
  "Change password": "current! password!",
};
const labels: Row = {
  blockCollections: "Restrict collections to managers",
  blockRegistration: "Restrict new customers to managers",
  blockDrawer: "Restrict drawer adjustments to managers",
  allowDiscounts: "Allow cashier discounts",
  name: "Name",
  price: "Retail price",
  minimum: "Minimum price",
  cost: "Opening unit cost",
  stock: "Opening stock",
  low: "Low stock level",
  amount: "Amount (Rs.)",
  days: "Credit period (days)",
  limit: "Credit limit (0 = unlimited)",
  opening: "Opening balance",
  defaultLimit: "Default credit limit",
  sku: "SKU",
  qty: "Quantity",
  party: "Account",
  source: "Original invoice",
  autoPrint: "Automatic print dialog",
  noCredit: "Disable credit",
  tax: "Tax (%)",
  damaged: "Not resellable",
  prefix: "Invoice prefix",
  current: "Current password",
  password: "Password (12+ characters)",
  paper: "Receipt width",
  purchasePrefix: "Purchase prefix",
  receiptPrefix: "Payment prefix",
};
const numeric =
  "price defaultLimit minimum wholesale cost stock low amount days limit opening qty tax".split(
    " ",
  );
function Label({ item }: Row) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    JsBarcode(ref.current!, item.barcode, { width: 1, height: 45 });
  }, [item]);
  return (
    <center>
      <h3>{item.name}</h3>
      <svg ref={ref} />
      <p>{money(item.price)}</p>
      <button className="noPrint" onClick={() => print()}>
        Print label
      </button>
    </center>
  );
}
export function Forms({ data, submit }: Row) {
  const { entities, docs, user } = data;
  const { modal: kind, payload: p, busy } = useShop();
  const [v, update] = useState<Row>({
    ...p,
    ...p.info,
    party: p.party || "",
    source: p.source || "",
    price: (p.price || 0) / 100,
    minimum: (p.info?.minimum || 0) / 100,
    wholesale: (p.info?.wholesale || 0) / 100,
    low: (p.info?.low || 0) / 1000,
    defaultLimit: (p.info?.defaultLimit || 0) / 100,
    days:
      p.info?.days ??
      entities.find((e: Row) => e.kind === "Settings")?.info.days ??
      0,
    limit:
      (p.info?.limit ??
        entities.find((e: Row) => e.kind === "Settings")?.info.defaultLimit ??
        0) / 100,
    tax: (p.info?.tax || 0) / 100,
    day: date(),
    method: "Cash",
    unit: p.info?.unit || "Pieces",
    direction: "Add",
    role: "Cashier",
    paper: p.info?.paper || "80mm",
  });
  const [q, search] = useState("");
  const [invoices, choose] = useState<string[]>([]);
  const [returned, change] = useState<Row>({});
  const edit = (k: string, val: any) => update({ ...v, [k]: val });
  const of = (k: string): Row[] => entities.filter((e: Row) => e.kind === k);
  const supplier = kind === "Supplier payment";
  const selected = entities.find((e: Row) => e.id === v.party);
  const original = docs.find((d: Row) => d.id === v.source);
  const unpaid: Row[] = docs.filter((d: Row) => d.party === v.party && d.left);
  const options: Row = {
    party: of(supplier ? "Supplier" : "Customer").filter((r) => match(r, q)),
    product: of("Product"),
    source: docs
      .filter(
        (d: Row) => d.kind === (kind === "Sales return" ? "Sale" : "Purchase"),
      )
      .reverse()
      .map((d: Row) => ({
        id: d.id,
        name: d.number + " · " + d.info.customer,
      })),
    role: ["Cashier", "Manager", "Owner"],
    method: [
      "Cash",
      "Card",
      "Bank",
      ...(kind === "Collection" ? ["Cheque"] : []),
    ],
    unit: [
      "Pieces",
      "Kilograms",
      "Grams",
      "Litres",
      "Millilitres",
      "Boxes",
      "Packets",
      "Metres",
    ],
    direction: ["Add", "Remove"],
    paper: ["80mm", "58mm", "210mm"],
  };
  if (!kind || ["Held sales", "Payment"].includes(kind)) return null;
  if (kind === "Receipt")
    return (
      <Modal title="Print preview">
        <Receipt doc={p} shop={of("Settings")[0]} />
      </Modal>
    );
  if (kind === "Barcode")
    return (
      <Modal title="Barcode label">
        <Label item={p} />
      </Modal>
    );
  if (kind === "Statement")
    return (
      <Modal title="Account statement">
        <Statement p={p} docs={docs} />
      </Modal>
    );
  if (!fields[kind]) return null;
  let amount = 0;
  try {
    amount = scale(v.amount);
  } catch {
    amount = 0;
  }
  const visible: string[] = fields[kind]
    .split(" ")
    .filter(
      (k: string) =>
        !(p.id && ["stock", "cost", "opening"].includes(k)) &&
        !(user.role === "Cashier" && ["limit", "days", "opening"].includes(k)),
    );
  async function save(print: boolean) {
    const body: Row = {
      kind,
      id: p.id,
      version: p.version,
      active: p.active,
      invoices,
    };
    for (const f of visible) {
      const k = f.replace("!", "");
      body[k] = v[k];
    }
    if (kind.endsWith("return"))
      body.lines = Object.entries(returned)
        .filter(([, qty]) => Number(qty) > 0)
        .map(([product, qty]) => ({ product, qty }));
    if (["Clear", "Reverse", "Reject"].includes(kind)) body.source = p.source;
    if (kind === "Adjustment")
      body.lines = [{ product: v.product, qty: v.qty }];
    const result = await submit(
      body,
      print,
      ["Change password", "User"].includes(kind) ? "account" : "post",
    );
    if (result && ["Customer", "Supplier"].includes(kind) && !p.id)
      set({ party: result.record });
    if (result && kind === "Change password") {
      sessionStorage.clear();
      location.reload();
    }
  }
  return (
    <Modal title={(p.id ? "Edit " : "") + kind}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save((e.nativeEvent as SubmitEvent).submitter?.id === "print");
        }}
      >
        {["Collection", "Supplier payment"].includes(kind) && (
          <label>
            Find account
            <input
              placeholder="Name, phone or ID"
              value={q}
              onChange={(e) => {
                search(e.target.value);
                edit("party", "");
                choose([]);
              }}
            />
          </label>
        )}
        <div className="formGrid">
          {visible.map((f) => {
            const k = f.replace("!", ""),
              label = labels[k] || k[0].toUpperCase() + k.slice(1),
              required = f.endsWith("!");
            const list =
              k === "category"
                ? kind === "Expense"
                  ? [
                      "Electricity",
                      "Water",
                      "Rent",
                      "Transport",
                      "Salaries",
                      "Maintenance",
                      "Internet",
                      "Stationery",
                      "Other",
                    ]
                  : of("Category").map((m) => m.name)
                : k === "supplier"
                  ? of("Supplier").map((m) => m.name)
                  : [];
            if (
              [
                "damaged",
                "noCredit",
                "autoPrint",
                "blockCollections",
                "blockRegistration",
                "blockDrawer",
                "allowDiscounts",
              ].includes(k)
            )
              return (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={!!v[k]}
                    onChange={(e) => edit(k, e.target.checked)}
                  />{" "}
                  {label}
                </label>
              );
            return (
              <label key={k}>
                {label}
                {required ? " *" : ""}
                {options[k] ? (
                  <select
                    required={required}
                    value={v[k] || ""}
                    onChange={(e) => {
                      edit(k, e.target.value);
                      choose([]);
                      change({});
                    }}
                  >
                    {required && <option value="">Choose…</option>}
                    {options[k].map((a: any) => (
                      <option key={a.id || a} value={a.id || a}>
                        {a.name || a} {a.info?.phone}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    required={required}
                    min={0}
                    step={["stock", "qty", "low"].includes(k) ? ".001" : ".01"}
                    type={
                      numeric.includes(k)
                        ? "number"
                        : ["day", "expiry"].includes(k)
                          ? "date"
                          : ["current", "password"].includes(k)
                            ? "password"
                            : k === "email"
                              ? "email"
                              : "text"
                    }
                    value={v[k] ?? ""}
                    list={list.length ? k : undefined}
                    onChange={(e) => edit(k, e.target.value)}
                  />
                )}
                {!!list.length && (
                  <datalist id={k}>
                    {list.map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </datalist>
                )}
              </label>
            );
          })}
        </div>
        {selected && (
          <>
            <p>
              Outstanding {money(selected.balance)} · Overdue{" "}
              {money(
                sum(
                  unpaid.filter((d) => d.due && d.due < date()),
                  "left",
                ),
              )}
            </p>
            <button
              type="button"
              onClick={() => edit("amount", selected.balance / 100)}
            >
              Pay full balance
            </button>
            <p>Oldest first, or select invoices</p>
            {unpaid.map((d) => (
              <label key={d.id}>
                <input
                  type="checkbox"
                  checked={invoices.includes(d.id)}
                  onChange={(e) =>
                    choose(
                      e.target.checked
                        ? [...invoices, d.id]
                        : invoices.filter((i) => i !== d.id),
                    )
                  }
                />{" "}
                {d.number} · {money(d.left)} · {d.due || "No due date"}
              </label>
            ))}
            <h3>
              {v.method === "Cheque"
                ? "Pending until cleared"
                : "Remaining " + money(selected.balance - amount)}
            </h3>
          </>
        )}
        {original &&
          kind.endsWith("return") &&
          original.lines.map((l: Row) => (
            <label key={l.id}>
              {l.name} · sold / received {l.qty / 1000}
              <input
                type="number"
                min="0"
                step=".001"
                max={l.qty / 1000}
                placeholder="Return quantity"
                value={returned[l.product] || ""}
                onChange={(e) =>
                  change({ ...returned, [l.product]: e.target.value })
                }
              />
            </label>
          ))}
        {kind === "Close" && (
          <p>Enter the actual cash counted in your drawer.</p>
        )}
        <div className="row end">
          <button type="button" onClick={() => show()}>
            Cancel
          </button>
          {(selected || kind.endsWith("return")) && (
            <button disabled={busy} id="print">
              Save & print
            </button>
          )}
          <button className="primary" disabled={busy}>
            Save {kind.toLowerCase()}
          </button>
        </div>
      </form>
    </Modal>
  );
}
