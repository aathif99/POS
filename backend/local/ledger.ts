import { randomUUID as uuid, createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  check,
  scale,
  qty,
  ratio,
  priceLines,
  project,
  sum,
  date,
  type Row,
} from "../../packages/business.ts";
export const hash = (v: string) => createHash("sha256").update(v).digest("hex");
export async function transaction<T>(
  pool: Pool,
  fn: (c: PoolClient) => Promise<T>,
) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock(47319)");
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export async function read(c: Pool | PoolClient) {
  return project(
    (await c.query("SELECT payload FROM outbox ORDER BY seq")).rows.map(
      (r) => r.payload,
    ),
  );
}
const clean = (s: any) =>
  String(s ?? "")
    .trim()
    .slice(0, 500);
// Keep checkout reads bounded by cart size, independently of sales history.
async function checkoutState(c: PoolClient, b: Row, actor: string) {
  check(
    Array.isArray(b.lines) && b.lines.length > 0 && b.lines.length <= 500,
    "Add products first",
  );
  const ids = [...b.lines.map((l: Row) => l.product), b.party, b.hold].filter(
    Boolean,
  );
  const entities: Row[] = (
    await c.query(
      `select e.*, (e.cost*10000)::bigint precise_cost,coalesce((select sum(d.debt) from document d where d.party=e.id),0) balance
 from entity e where id=any($1::uuid[]) or kind='Settings'`,
      [ids],
    )
  ).rows.map((e) => ({
    ...e,
    price: Number(e.price),
    cost: Number(e.precise_cost),
    stock: Number(e.stock),
    balance: Number(e.balance),
  }));
  const docs: Row[] = (
    await c.query(
      "select kind,actor from document where actor=$1 and kind in ('Open','Close') order by created desc limit 1",
      [actor],
    )
  ).rows;
  return { entities, docs };
}
export async function post(pool: Pool, user: Row, key: string, b: Row) {
  return transaction(pool, async (c) => {
    const { id: actor, name: cashier, role } = user,
      manager = role !== "Cashier",
      owner = role === "Owner";
    const digest = hash(JSON.stringify(b));
    const prior = (
      await c.query("select * from outbox where request=$1", [key])
    ).rows[0];
    if (prior) {
      check(
        prior.actor === actor && prior.digest === digest,
        "Request key already used",
      );
      return prior.payload.result;
    }
    const action = clean(b.kind);
    check(
      manager ||
        [
          "Sale",
          "Collection",
          "Customer",
          "Hold",
          "Open",
          "Close",
          "Cash in",
          "Cash out",
        ].includes(action),
      "Access denied",
    );
    const { entities, docs } =
      action === "Sale" ? await checkoutState(c, b, actor) : await read(c);
    const find = (id: string) => entities.find((m) => m.id === id);
    const settings = entities.find((e) => e.kind === "Settings")?.info || {};
    if (!manager) {
      check(
        action !== "Collection" || !settings.blockCollections,
        "Only managers can collect payments",
      );
      check(
        action !== "Customer" || !settings.blockRegistration,
        "Only managers can register customers",
      );
      check(
        !["Cash in", "Cash out"].includes(action) || !settings.blockDrawer,
        "Only managers can make drawer adjustments",
      );
    }
    const seq = Number(
      (await c.query("select coalesce(max(seq),0)+1 n from outbox")).rows[0].n,
    );
    const id = uuid(),
      changes: Row[] = [];
    let party = b.party || null,
      kind = action,
      old: Row | undefined,
      record = id;
    const save = async (m: Row) => {
      const { id, kind, name, sku, barcode, active, price, cost, stock, info } =
        m;
      const row = (
        await c.query(
          `INSERT INTO entity(id,kind,name,sku,barcode,active,price,cost,stock,info) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
 ON CONFLICT(id) DO UPDATE SET name=$3,sku=$4,barcode=$5,active=$6,price=$7,cost=$8,stock=$9,info=$10,version=entity.version+1,updated=now() RETURNING version,created`,
          [
            id,
            kind,
            name,
            sku,
            barcode,
            active,
            price,
            (BigInt(cost) / 10000n).toString() +
              "." +
              String(cost % 10000).padStart(4, "0"),
            stock,
            info,
          ],
        )
      ).rows[0];
      changes.push({
        id,
        kind,
        name,
        sku,
        barcode,
        active,
        price,
        cost,
        stock,
        info,
        ...row,
      });
    };
    const info: Row = {
      notes: clean(b.notes),
      reference: clean(b.reference),
      method: b.method || "Cash",
      category: clean(b.category),
    };
    let total = 0,
      card = 0,
      cash = 0,
      bank = 0,
      debt = 0,
      cogs = 0,
      tax = 0,
      due = b.due || null;
    const source = [
      "Clear",
      "Reject",
      "Reverse",
      "Sales return",
      "Purchase return",
    ].includes(kind)
      ? b.source || null
      : null;
    const lines: Row[] = [],
      allocations: Row[] = [];
    const allocate = (invoice: string, amount: number) => {
      if (amount) allocations.push({ id: uuid(), invoice, amount });
    };
    if (
      [
        "Product",
        "Customer",
        "Supplier",
        "Category",
        "Settings",
        "Hold",
      ].includes(kind)
    ) {
      old =
        kind === "Settings"
          ? entities.find((e) => e.kind === "Settings")
          : find(b.id);
      check(!b.id || old?.kind === kind, "Unknown record");
      check(!old || manager, "Manager required");
      if (old && kind === "Settings")
        check(b.version === old.version, "Settings changed. Reopen the form.");
      check(kind !== "Settings" || owner, "Owner required");
      if (old && kind !== "Settings")
        check(
          old.version === b.version,
          "Record has changed. Refresh and try again",
        );
      record = old?.id || uuid();
      const name = kind === "Hold" ? cashier : clean(b.name);
      check(name, "Name is required");
      if (kind === "Product")
        check(
          /^[ -~]{0,80}$/.test(clean(b.barcode)),
          "Use a printable barcode up to 80 characters",
        );
      const data: Row = {};
      for (const k of [
        "phone",
        "email",
        "address",
        "alternate",
        "notes",
        "company",
        "category",
        "brand",
        "unit",
        "expiry",
        "supplier",
        "footer",
        "paper",
        "prefix",
        "receiptPrefix",
        "purchasePrefix",
        "registration",
      ])
        data[k] = clean(b[k]);
      if (kind === "Settings") {
        data.tax = scale(b.tax);
        check(data.tax <= 10000, "Tax too high");
        data.blockCollections = !!b.blockCollections;
        data.blockRegistration = !!b.blockRegistration;
        data.blockDrawer = !!b.blockDrawer;
        data.allowDiscounts = !!b.allowDiscounts;
        data.defaultLimit = scale(b.defaultLimit);
        data.days = qty(b.days) / 1000;
        check(
          Number.isInteger(data.days) && data.days <= 3650,
          "Invalid credit period",
        );
        data.noCredit = !!b.noCredit;
        data.autoPrint = !!b.autoPrint;
      }
      if (kind === "Customer") {
        data.limit = manager ? scale(b.limit) : settings.defaultLimit || 0;
        data.days = manager ? qty(b.days) / 1000 : settings.days || 0;
        check(
          Number.isInteger(data.days) && data.days <= 3650,
          "Invalid credit period",
        );
      }
      if (kind === "Hold") {
        data.cart = b.cart.map((l: Row) => ({
          product: l.product,
          name: clean(l.name),
          price: scale(l.price) / 100,
          qty: qty(l.qty) / 1000,
          discount: scale(l.discount) / 100,
        }));
        data.actor = actor;
        data.party = party;
        check(Array.isArray(b.cart) && b.cart.length, "Cart is empty");
      }
      const product = kind === "Product";
      if (product) {
        check(scale(b.cost) < 9e11, "Cost too large");
        data.minimum = scale(b.minimum);
        data.wholesale = scale(b.wholesale);
        data.low = qty(b.low);
        check(scale(b.price) >= data.minimum, "Price below minimum");
      }
      const stock = old?.stock || (product && !old ? qty(b.stock) : 0);
      const m = {
        id: record,
        kind,
        name,
        active: b.active !== false,
        info: data,
        barcode: product ? clean(b.barcode) || record.slice(0, 12) : null,
        sku: product ? clean(b.sku) || record.slice(0, 8) : null,
        price: product ? scale(b.price) : 0,
        cost: old?.cost ?? (product ? scale(b.cost) * 10000 : 0),
        stock,
      };
      await save(m);
      if (!old && ["Customer", "Supplier"].includes(kind) && scale(b.opening)) {
        check(manager, "Manager required");
        party = record;
        kind = "Opening";
        total = debt = scale(b.opening);
      } else if (product && !old && stock) {
        kind = "Stock opening";
        party = null;
        lines.push({
          id: uuid(),
          name,
          product: record,
          qty: stock,
          price: scale(b.cost),
          discount: 0,
          net: 0,
          tax: 0,
          cost: ratio(m.cost, stock, 1e7),
          before: 0,
          after: stock,
        });
      } else kind = "";
    }
    if (kind === "Adjustment") party = null;
    const who = changes.find((m) => m.id === party) || find(party);
    const previous = who?.balance || 0;
    const original = docs.find((d) => d.id === source);
    const shift = docs
      .filter((d) => d.actor === actor && ["Open", "Close"].includes(d.kind))
      .at(-1);
    const tender = (amount: number, sign: number) => {
      check(
        ["Cash", "Card", "Bank"].includes(info.method),
        "Invalid payment method",
      );
      if (info.method === "Cash") cash = amount * sign;
      if (info.method === "Card") card = amount * sign;
      if (info.method === "Bank") bank = amount * sign;
    };
    if (
      [
        "Sale",
        "Purchase",
        "Adjustment",
        "Sales return",
        "Purchase return",
      ].includes(kind)
    ) {
      const sale = kind === "Sale",
        purchase = kind === "Purchase",
        returning = kind.endsWith("return"),
        sr = kind === "Sales return";
      if (returning) {
        check(
          original?.kind === (sr ? "Sale" : "Purchase") && info.notes,
          "Choose original invoice and enter a reason",
        );
        party = original!.party;
      }
      if (kind === "Adjustment")
        check(
          info.notes && ["Add", "Remove"].includes(b.direction),
          "Choose direction and enter a reason",
        );
      if (purchase || (sale && party))
        check(
          who?.active && who.kind === (purchase ? "Supplier" : "Customer"),
          "Select an active account",
        );
      check(
        Array.isArray(b.lines) && b.lines.length > 0 && b.lines.length <= 500,
        "Add products first",
      );
      const seen = new Set();
      const products: Row[] = b.lines.map((l: Row) => {
        const m = find(l.product);
        check(
          m &&
            m.kind === "Product" &&
            (m.active || returning) &&
            !seen.has(m.id),
          "Invalid or duplicate product",
        );
        seen.add(m.id);
        const price = scale(l.price),
          discount = scale(l.discount);
        if (sale) {
          check(!b.day || b.day === date(), "Cannot backdate a sale");
          check(
            manager ||
              price === m.price ||
              (price === m.info.wholesale && price > 0),
            "Manager price approval required",
          );
          check(
            price >= m.info.minimum &&
              (!discount || manager || settings.allowDiscounts),
            "Check minimum price or discount permission",
          );
        }
        lines.push({
          id: uuid(),
          product: m.id,
          name: m.name,
          price,
          qty: qty(l.qty),
          discount,
        });
        return m;
      });
      info.discount = scale(b.discount);
      info.extra = purchase ? scale(b.extra) : 0;
      check(
        !info.discount || manager || settings.allowDiscounts,
        "Manager discount required",
      );
      const parts = priceLines(
        lines,
        info.discount,
        sale ? settings.tax || 0 : 0,
        info.extra,
      );
      for (const [i, l] of lines.entries()) {
        const m = products[i],
          before = m.stock;
        Object.assign(l, parts[i], { before, cost: ratio(m.cost, l.qty, 1e7) });
        if (returning) {
          const o = original!.lines.find((r: Row) => r.product === m.id);
          check(o, "Not on original invoice");
          const used = sum(
            docs
              .filter((d) => d.source === source)
              .flatMap((d) => d.lines.filter((r: Row) => r.original === o.id)),
            "qty",
          );
          check(used + l.qty <= o.qty, "Return exceeds original quantity");
          const portion = (n: number) =>
            ratio(n, used + l.qty, o.qty) - ratio(n, used, o.qty);
          Object.assign(l, {
            original: o.id,
            price: o.price,
            discount: portion(o.discount),
            net: portion(o.net),
            tax: portion(o.tax),
            cost: portion(o.cost),
          });
        }
        if (sale)
          check(
            l.net >= ratio(m.info.minimum || 0, l.qty, 1000),
            "Discount puts price below minimum",
          );
        if (purchase) l.cost = l.net;
        const delta =
          sale ||
          kind === "Purchase return" ||
          (kind === "Adjustment" && b.direction === "Remove")
            ? -l.qty
            : sr && b.damaged
              ? 0
              : l.qty;
        l.after = before + delta;
        check(l.after >= 0, "Insufficient stock for " + m.name);
        let cost = m.cost;
        if (
          (purchase || (sr && delta) || kind === "Purchase return") &&
          l.after
        ) {
          const value =
            BigInt(before) * BigInt(cost) +
            BigInt(l.cost) * 10000000n * BigInt(Math.sign(delta));
          check(value >= 0n, "Return exceeds remaining stock value");
          cost = Number(
            (value + BigInt(Math.floor(l.after / 2))) / BigInt(l.after),
          );
          check(Number.isSafeInteger(cost), "Cost too large");
        }
        await save({ ...m, cost, stock: l.after });
      }
      total = sum(lines, "net") + sum(lines, "tax");
      tax = sum(lines, "tax");
      cogs = sum(lines, "cost");
      if (sale) {
        card = scale(b.card);
        bank = scale(b.bank);
        info.tendered = scale(b.cash);
        check(card + bank <= total, "Non-cash payment exceeds total");
        cash = Math.min(info.tendered, total - card - bank);
        info.change = info.tendered - cash;
        debt = total - cash - card - bank;
        if (debt) {
          check(
            who && !settings.noCredit,
            "Credit requires a registered customer and enabled credit",
          );
          check(
            !who.info.limit ||
              previous + debt <= who.info.limit ||
              (manager && b.override),
            "Credit limit exceeded. Manager override required",
          );
          info.override = manager && !!b.override;
          if (!due && who.info.days)
            due = date(Date.now() + who.info.days * 86400000);
        }
        if (b.hold) {
          const h = find(b.hold);
          check(
            h?.kind === "Hold" && h.active && h.info.actor === actor,
            "Held sale unavailable",
          );
          await save({ ...h, active: false });
        }
      } else if (purchase) {
        const paid = scale(b.paid);
        check(paid <= total, "Overpayment");
        debt = total - paid;
        tender(paid, -1);
      } else if (returning) {
        debt = -Math.min(original!.left, total);
        allocate(source, -debt);
        tender(total + debt, sr ? -1 : 1);
        info.damaged = !!b.damaged;
      }
    } else if (
      ["Collection", "Supplier payment", "Clear", "Reject", "Reverse"].includes(
        kind,
      )
    ) {
      const supplier = kind === "Supplier payment";
      if (["Clear", "Reject", "Reverse"].includes(kind)) {
        check(
          original &&
            (kind === "Reverse"
              ? owner &&
                ["Collection", "Clear"].includes(original.kind) &&
                info.notes
              : original.kind === "Cheque"),
          "Invalid payment action or missing reason",
        );
        party = original.party;
        info.method = original.info.method;
        info.reference = original.info.reference;
        total = original.total;
      } else total = scale(b.amount);
      check(total > 0, "Enter a payment");
      if (kind === "Reverse") {
        debt = total;
        cash = -original!.cash;
        bank = -original!.bank;
        card = -original!.card;
        for (const a of original!.allocations) allocate(a.invoice, -a.amount);
      } else if (kind !== "Reject") {
        check(
          find(party)?.kind === (supplier ? "Supplier" : "Customer") &&
            total <= find(party)!.balance,
          "Check account or outstanding balance",
        );
        if (info.method === "Cheque" && kind === "Collection") {
          check(info.reference, "Cheque reference required");
          kind = "Cheque";
        } else {
          debt = -total;
          if (kind !== "Clear") tender(total, supplier ? -1 : 1);
          let remaining = total;
          for (const d of docs.filter(
            (d) =>
              d.party === party &&
              d.left > 0 &&
              (!b.invoices?.length || b.invoices.includes(d.id)),
          )) {
            const amount = Math.min(remaining, d.left);
            allocate(d.id, amount);
            remaining -= amount;
          }
          check(!remaining, "Selected balances do not cover payment");
        }
      }
    } else if (
      ["Open", "Close", "Expense", "Cash in", "Cash out"].includes(kind)
    ) {
      party = null;
      total = scale(b.amount);
      if (kind === "Open")
        check(shift?.kind !== "Open", "Register already open");
      else if (kind === "Close") {
        check(shift?.kind === "Open", "Register closed");
        info.expected = sum(
          docs.slice(docs.indexOf(shift)).filter((d) => d.actor === actor),
          "cash",
        );
        info.variance = total - info.expected;
      } else
        check(
          total > 0 && (info.notes || info.category),
          "Enter amount and description",
        );
      if (kind === "Expense") tender(total, -1);
      else if (kind !== "Close") cash = kind === "Cash out" ? -total : total;
    } else
      check(
        !kind || ["Opening", "Stock opening"].includes(kind),
        "Unknown operation",
      );
    if (cash && kind !== "Open")
      check(shift?.kind === "Open", "Open your cash register first");
    const prefix =
      kind === "Sale"
        ? settings.prefix || "INV"
        : kind === "Purchase"
          ? settings.purchasePrefix || "PO"
          : kind === "Collection"
            ? settings.receiptPrefix || "PAY"
            : kind.toUpperCase().replaceAll(" ", "-");
    const number = prefix + "-" + String(seq).padStart(6, "0");
    info.previous = find(party)?.balance || 0;
    info.balance = info.previous + debt;
    info.customer = find(party)?.name || who?.name || "Walk-in";
    const day = b.day || date();
    check(day <= date() && /^\d{4}-\d{2}-\d{2}$/.test(day), "Invalid date");
    const doc = kind
      ? {
          id,
          number,
          kind,
          party,
          source,
          actor,
          cashier,
          day,
          due,
          total,
          tax,
          cogs,
          debt,
          cash,
          card,
          bank,
          info,
          created: new Date(),
          lines,
          allocations,
        }
      : null;
    if (doc) {
      await c.query(
        "insert into document(id,number,kind,party,source,actor,cashier,day,due,total,tax,cogs,debt,cash,card,bank,info) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)",
        [
          id,
          number,
          kind,
          party,
          source,
          actor,
          cashier,
          day,
          due,
          total,
          tax,
          cogs,
          debt,
          cash,
          card,
          bank,
          info,
        ],
      );
      for (const l of lines)
        await c.query(
          "insert into item values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)",
          [
            l.id,
            id,
            l.product,
            l.original,
            l.name,
            l.qty,
            l.price,
            l.discount,
            l.net,
            l.tax,
            l.cost,
            l.before,
            l.after,
          ],
        );
      for (const a of allocations)
        await c.query("insert into allocation values($1,$2,$3,$4)", [
          a.id,
          id,
          a.invoice,
          a.amount,
        ]);
    }
    const audit = (
      await c.query(
        "insert into audit(actor,action,record,details) values($1,$2,$3,$4) returning *",
        [cashier, action, record, { before: old, notes: info.notes }],
      )
    ).rows[0];
    const result = { record, document: doc?.id };
    await c.query(
      "insert into outbox(request,actor,digest,seq,payload) values($1,$2,$3,$4,$5)",
      [
        key,
        actor,
        digest,
        seq,
        {
          schema: 1,
          transaction: key,
          operation: action,
          device: process.env.DEVICE_ID || "shop-server",
          entities: changes,
          doc,
          audit,
          result,
        },
      ],
    );
    return result;
  });
}
