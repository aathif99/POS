import { useEffect, useState } from "react";
import {
  ScanBarcode,
  Package,
  Plus,
  Minus,
  Trash2,
  Maximize,
  LayoutGrid,
  List,
  Pause,
  ShoppingCart,
  UserPlus,
} from "lucide-react";
import {
  type Row,
  priceLines,
  scale,
  qty,
  sum,
  date,
  ratio,
} from "../../packages/business";
import { money, stamp, Modal, useShop, set, show, toast, match } from "./ui";
export const emptyCart = {
  cart: [],
  party: "",
  hold: "",
  discount: "",
  cash: "",
  card: "",
  bank: "",
  due: "",
  override: false,
  reference: "",
};
export function Billing({ data, submit, purchase = false }: Row) {
  const { entities, docs, user } = data;
  const {
    cart,
    party,
    hold,
    discount,
    cash,
    card,
    bank,
    due,
    modal,
    busy,
    reference,
    override,
  } = useShop();
  const [search, query] = useState(""),
    [filter, select] = useState("All"),
    [list, toggle] = useState(false);
  const [extra, costs] = useState("");
  const [method, methodSet] = useState("Cash");
  const [notes, note] = useState("");
  const settings = entities.find((e: Row) => e.kind === "Settings")?.info || {};
  const products: Row[] = entities.filter(
    (e: Row) => e.active && e.kind === "Product",
  );
  const accounts: Row[] = entities.filter(
    (e: Row) => e.active && e.kind === (purchase ? "Supplier" : "Customer"),
  );
  const customer = accounts.find((e) => e.id === party);
  const isOpen =
    docs
      .filter(
        (d: Row) => d.actor === user.id && ["Open", "Close"].includes(d.kind),
      )
      .at(-1)?.kind === "Open";
  const held: Row[] = entities.filter(
    (e: Row) => e.kind === "Hold" && e.active,
  );
  const sold: Row[] = docs
    .filter((d: Row) => d.kind === "Sale")
    .flatMap((d: Row) => d.lines);
  const visible = products.filter(
    (p) =>
      (["All", "Frequent", "Recent"].includes(filter) ||
        p.info.category === filter) &&
      match([p.name, p.sku, p.barcode], search),
  );
  if (filter === "Recent")
    visible.sort(
      (a, b) =>
        sold.findLastIndex((r) => r.product === b.id) -
        sold.findLastIndex((r) => r.product === a.id),
    );
  if (filter === "Frequent")
    visible.sort(
      (a, b) =>
        sum(
          sold.filter((r) => r.product === b.id),
          "qty",
        ) -
        sum(
          sold.filter((r) => r.product === a.id),
          "qty",
        ),
    );
  const focus = () => document.getElementById("scan")?.focus();
  function edit(i: number, changes: Row) {
    set({
      cart: cart.map((l: Row, j: number) =>
        j === i ? { ...l, ...changes } : l,
      ),
    });
  }
  function add(p: Row) {
    const i = cart.findIndex((l: Row) => l.product === p.id);
    if (i === -1)
      set({
        cart: [
          ...cart,
          {
            product: p.id,
            name: p.name,
            qty: 1,
            price: purchase ? Math.round(p.cost / 10000) / 100 : p.price / 100,
            discount: 0,
          },
        ],
      });
    else edit(i, { qty: (Number(cart[i].qty) * 1000 + 1000) / 1000 });
    query("");
    focus();
  }
  let subtotal = 0,
    parts: Row[] = [],
    error = "",
    paid = 0,
    amount = 0,
    amountCard = 0,
    amountBank = 0;
  try {
    subtotal = cart.reduce(
      (s: number, l: Row) => s + ratio(scale(l.price), qty(l.qty), 1000),
      0,
    );
    parts = priceLines(
      cart.map((l: Row) => ({
        qty: qty(l.qty),
        price: scale(l.price),
        discount: scale(l.discount),
      })),
      scale(discount),
      purchase ? 0 : settings.tax || 0,
      purchase ? scale(extra) : 0,
    );
    amount = scale(cash);
    amountCard = scale(card);
    amountBank = scale(bank);
    paid = amount + amountCard + amountBank;
  } catch {
    error = "Check prices, quantities and discounts";
  }
  const total = sum(parts, "net") + sum(parts, "tax"),
    balance = Math.max(0, total - paid),
    change = Math.max(0, paid - total);
  const exceeds = !!(
    balance &&
    customer?.info.limit &&
    customer.balance + balance > customer.info.limit
  );
  const exact = () =>
    set({ cash: Math.max(0, total - amountCard - amountBank) / 100 });
  function payment(credit = false) {
    if (!cart.length || error) return toast(error || "Add a product first");
    set({
      cash: credit ? "" : total / 100,
      bank: "",
      card: "",
      override: false,
    });
    show("Payment");
  }
  async function complete(print = false) {
    if (error || busy) return;
    const result = await submit(
      {
        kind: purchase ? "Purchase" : "Sale",
        lines: cart,
        party,
        discount,
        card,
        bank,
        cash,
        due,
        hold,
        override,
        reference,
        paid: cash,
        method,
        extra,
        notes,
      },
      print || settings.autoPrint,
    );
    if (result) {
      set(emptyCart);
      costs("");
      note("");
      focus();
    }
  }
  async function pause() {
    if (!cart.length || hold) return;
    if (await submit({ kind: "Hold", cart, party })) set(emptyCart);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!["F2", "F4", "F6", "F8", "F9", "F10"].includes(e.key)) return;
      e.preventDefault();
      if (modal === "Payment" && e.key === "F10") {
        void complete();
        return;
      }
      if (modal) return;
      if (e.key === "F2") focus();
      if (e.key === "F4") document.getElementById("customer")?.focus();
      if (e.key === "F6" && !purchase) void pause();
      if (e.key === "F8" || e.key === "F9" || e.key === "F10")
        payment(e.key === "F9");
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <div className="billing">
      <div>
        <div className="row">
          <div className="field grow">
            <ScanBarcode />
            <input
              id="scan"
              autoFocus
              value={search}
              placeholder="Scan barcode or search by name, SKU…   F2"
              onChange={(e) => query(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const p =
                    products.find((p) => [p.barcode, p.sku].includes(search)) ||
                    (visible.length === 1 ? visible[0] : null);
                  if (p) add(p);
                  else toast("Select a matching product");
                }
              }}
            />
          </div>
          <button title="Switch layout" onClick={() => toggle(!list)}>
            {list ? <LayoutGrid /> : <List />}
          </button>
          <button
            title="Fullscreen"
            onClick={() =>
              document.fullscreenElement
                ? document.exitFullscreen()
                : document.documentElement.requestFullscreen()
            }
          >
            <Maximize />
          </button>
        </div>
        <div className="chips">
          {[
            "All",
            "Recent",
            "Frequent",
            ...new Set(products.map((p) => p.info.category).filter(Boolean)),
          ].map((c) => (
            <button
              className={filter === c ? "primary" : ""}
              key={c}
              onClick={() => select(c)}
            >
              {c}
            </button>
          ))}
        </div>
        <div className={list ? "listing" : "products"}>
          {visible.map((p) => (
            <button
              key={p.id}
              disabled={!purchase && !p.stock}
              onClick={() => add(p)}
            >
              <span className="tile">
                <Package />
              </span>
              <strong>{p.name}</strong>
              <b>{money(p.price)}</b>
              <small className={p.stock <= p.info.low ? "red" : ""}>
                {p.stock / 1000} {p.info.unit} available
              </small>
            </button>
          ))}
        </div>
        {!visible.length && (
          <div className="empty">
            No products found{" "}
            {user.role !== "Cashier" && (
              <button onClick={() => show("Product")}>Add product</button>
            )}
          </div>
        )}
      </div>
      <section className="panel cart">
        <div className="row between">
          <h3>{purchase ? "New purchase" : "Current sale"}</h3>
          <small>
            {user.name} · {date()}
          </small>
          {!purchase && (
            <button onClick={() => show("Held sales")}>
              Held ({held.length})
            </button>
          )}
        </div>
        <div className="row">
          <select
            id="customer"
            className="grow"
            value={party}
            onChange={(e) => set({ party: e.target.value })}
          >
            <option value="">
              {purchase ? "Select supplier" : "Walk-in customer"}
            </option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.info.phone}
              </option>
            ))}
          </select>
          <button
            disabled={user.role === "Cashier" && settings.blockRegistration}
            aria-label="Register account"
            onClick={() => show(purchase ? "Supplier" : "Customer")}
          >
            <UserPlus />
          </button>
        </div>
        {customer && (
          <small>
            Outstanding {money(customer.balance)}{" "}
            {customer.info.limit > 0 &&
              " · Available " + money(customer.info.limit - customer.balance)}
          </small>
        )}
        {!isOpen && (
          <button className="warn" onClick={() => show("Open")}>
            Open register to accept cash
          </button>
        )}
        <div className="cartLines">
          {!cart.length && (
            <div className="empty">
              <ShoppingCart size={32} />
              Select a product to start
            </div>
          )}
          {cart.map((l: Row, i: number) => (
            <div className="cartLine" key={l.product}>
              <div className="row between">
                <strong>{l.name}</strong>
                <b>{money((parts[i]?.net || 0) + (parts[i]?.tax || 0))}</b>
                <button
                  aria-label="Remove"
                  onClick={() =>
                    set({ cart: cart.filter((_: Row, j: number) => i !== j) })
                  }
                >
                  <Trash2 />
                </button>
              </div>
              <div className="row">
                <label>
                  Qty
                  <div className="row nowrap">
                    <button
                      onClick={() =>
                        edit(i, { qty: Math.max(0, Number(l.qty) - 1) })
                      }
                    >
                      <Minus />
                    </button>
                    <input
                      value={l.qty}
                      onChange={(e) => edit(i, { qty: e.target.value })}
                    />
                    <button onClick={() => edit(i, { qty: Number(l.qty) + 1 })}>
                      <Plus />
                    </button>
                  </div>
                </label>
                <label>
                  Unit {purchase ? "cost" : "price"}
                  <input
                    readOnly={user.role === "Cashier"}
                    value={l.price}
                    onChange={(e) => edit(i, { price: e.target.value })}
                  />
                </label>
                {!purchase &&
                  products.find((p) => p.id === l.product)?.info.wholesale >
                    0 && (
                    <button
                      onClick={() => {
                        const m = products.find((p) => p.id === l.product)!;
                        edit(i, {
                          price:
                            (Number(l.price) === m.price / 100
                              ? m.info.wholesale
                              : m.price) / 100,
                        });
                      }}
                    >
                      R/W
                    </button>
                  )}
                {(user.role !== "Cashier" || settings.allowDiscounts) && (
                  <label>
                    Discount
                    <input
                      value={l.discount}
                      onChange={(e) => edit(i, { discount: e.target.value })}
                    />
                  </label>
                )}
              </div>
            </div>
          ))}
        </div>
        {(user.role !== "Cashier" || settings.allowDiscounts) && (
          <div className="row">
            <label>
              Order discount
              <input
                placeholder="0"
                value={discount || ""}
                onChange={(e) => set({ discount: e.target.value })}
              />
            </label>
            {purchase && (
              <label>
                Extra cost
                <input value={extra} onChange={(e) => costs(e.target.value)} />
              </label>
            )}
          </div>
        )}
        <small>
          {cart.length} {cart.length === 1 ? "line" : "lines"} · Subtotal{" "}
          {money(subtotal)} · Tax {money(sum(parts, "tax"))}
        </small>
        <div className="row between">
          <h3>Total</h3>
          <h2 className="good">{money(total)}</h2>
        </div>
        {error && <small className="red">{error}</small>}
        <div className="row">
          <button
            onClick={() => {
              if (confirm("Clear this cart?")) set(emptyCart);
            }}
          >
            Clear
          </button>
          {!purchase && (
            <button disabled={!cart.length || !!hold} onClick={pause}>
              <Pause />
              Hold
            </button>
          )}
          <button
            disabled={!cart.length || !!error}
            className="primary grow"
            onClick={() => payment()}
          >
            Payment · F8
          </button>
        </div>
      </section>
      {modal === "Held sales" && (
        <Modal title="Held sales">
          {!held.length && <p>No held sales</p>}
          {held.map((h) => (
            <button
              key={h.id}
              disabled={!!cart.length}
              onClick={() => {
                set({
                  cart: h.info.cart,
                  party: h.info.party || "",
                  hold: h.id,
                });
                show();
              }}
            >
              {stamp(h.created)} · {h.info.cart.length} lines
            </button>
          ))}
          {!!cart.length && <p>Clear or hold the current sale first.</p>}
        </Modal>
      )}
      {modal === "Payment" && (
        <Modal title={"Payment · " + money(total)}>
          <div className="formGrid">
            {purchase && (
              <label>
                Method
                <select
                  value={method}
                  onChange={(e) => methodSet(e.target.value)}
                >
                  {["Cash", "Bank", "Card"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            )}
            <label>
              {purchase ? "Paid" : "Cash"}
              <input
                autoFocus
                onFocus={(e) => e.target.select()}
                value={cash}
                onChange={(e) => set({ cash: e.target.value })}
              />
            </label>
            {!purchase && (
              <>
                <label>
                  Card
                  <input
                    value={card}
                    onChange={(e) => set({ card: e.target.value })}
                  />
                </label>
                <label>
                  Bank transfer
                  <input
                    value={bank}
                    onChange={(e) => set({ bank: e.target.value })}
                  />
                </label>
              </>
            )}
            <label>
              {purchase ? "Supplier invoice" : "Reference"}
              <input
                value={reference || ""}
                onChange={(e) => set({ reference: e.target.value })}
              />
            </label>
            {purchase && (
              <label>
                Notes
                <input value={notes} onChange={(e) => note(e.target.value)} />
              </label>
            )}
            {balance > 0 && (
              <label>
                Due date
                <input
                  type="date"
                  value={due || ""}
                  onChange={(e) => set({ due: e.target.value })}
                />
              </label>
            )}
          </div>
          <div className="row">
            {!purchase &&
              [100, 500, 1000, 2000, 5000].map((n) => (
                <button key={n} onClick={() => set({ cash: n })}>
                  {n}
                </button>
              ))}
            <button onClick={exact}>Exact</button>
            <button onClick={() => set({ cash: "", bank: "", card: "" })}>
              Credit
            </button>
          </div>
          <p>
            Change {money(change)} · Invoice balance {money(balance)}
          </p>
          <h3>New outstanding {money((customer?.balance || 0) + balance)}</h3>
          {balance > 0 && !customer && (
            <p className="red">
              Select a registered account before giving credit.
            </p>
          )}
          {exceeds && (
            <label className="red">
              Limit exceeded{" "}
              {user.role !== "Cashier" && (
                <button onClick={() => set({ override: !override })}>
                  {override ? "Override approved" : "Approve override"}
                </button>
              )}
            </label>
          )}
          {error && <p className="red">{error}</p>}
          <div className="row">
            <button disabled={busy} onClick={() => complete()}>
              Complete · F10
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => complete(true)}
            >
              Complete & print
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
export function Receipt({ doc, shop }: Row) {
  const { info, lines } = doc;
  return (
    <div className="receipt" style={{ maxWidth: shop?.info.paper || "80mm" }}>
      <center>
        <h2>{shop?.name || "Mint POS"}</h2>
        {shop?.info.address} {shop?.info.phone}
        <h3>
          {doc.kind} · {doc.number}
        </h3>
      </center>
      {stamp(doc.created)} · {doc.cashier}
      <p>
        {info.customer} {doc.party?.slice(0, 8)}
      </p>
      {lines.map((l: Row) => (
        <div key={l.id}>
          <strong>{l.name}</strong>
          <div className="row between">
            {l.qty / 1000} × {money(l.price)}{" "}
            <span>{money(l.net + l.tax)}</span>
          </div>
          {l.discount > 0 && "Discount " + money(l.discount)}
        </div>
      ))}
      {lines.length > 0 && (
        <p>
          Order discount {money(info.discount || 0)}
          <br />
          Net {money(doc.total - doc.tax)} · Tax {money(doc.tax)}
        </p>
      )}
      <h3>Total {money(doc.total)}</h3>
      {["cash", "bank", "card"].map(
        (k) =>
          doc[k] !== 0 && (
            <div key={k}>
              {k} {money(doc[k])}
            </div>
          ),
      )}
      {doc.kind === "Sale" && (
        <div>
          Paid {money(doc.total - doc.debt)} · Cash tendered{" "}
          {money(info.tendered)}
          {doc.due && <p>Due {doc.due}</p>}
        </div>
      )}
      {info.change > 0 && <div>Change {money(info.change)}</div>}
      {doc.party && (
        <p>
          Previous {money(info.previous)}
          <br />
          Balance change {money(doc.debt)}
          <br />
          Outstanding {money(info.balance)}
        </p>
      )}
      {info.method === "Cheque" && (
        <p>Cheque · {doc.kind === "Cheque" ? "Pending clearance" : doc.kind}</p>
      )}
      {info.reference} {info.notes}
      <center>{shop?.info.footer || "Thank you!"}</center>
      <button className="primary noPrint" onClick={() => print()}>
        Print / Save PDF
      </button>
    </div>
  );
}
