import { useState, useEffect, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useForm } from "react-hook-form";
import { create } from "zustand";
import {
  X,
  Eye,
  EyeOff,
  ArrowRight,
  UserRound,
  LockKeyhole,
  Search,
  Printer,
  Download,
  ChevronLeft,
  ChevronRight,
  Store,
} from "lucide-react";
import type { Row } from "../../packages/business";
export const money = (c: number) =>
  "Rs. " +
  (c / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export const stamp = (d: string) =>
  d
    ? new Date(d).toLocaleString("en-GB", {
        timeZone: "Asia/Colombo",
        dateStyle: "short",
        timeStyle: "short",
      })
    : "—";
export const match = (r: Row, q: string) =>
  JSON.stringify(r).toLowerCase().includes(q.toLowerCase());
export const useShop = create<Row>(() => ({
  cart: [],
  party: "",
  search: "",
  modal: "",
  payload: {},
  toast: "",
  busy: false,
}));
export const set = useShop.setState;
export const show = (modal = "", payload: Row = {}) => set({ modal, payload });
let timer: number;
export function toast(message: string) {
  set({ toast: message });
  clearTimeout(timer);
  timer = window.setTimeout(() => set({ toast: "" }), 5000);
}
export async function api(path: string, body?: Row, key = "") {
  const response = await fetch("/api/" + path, {
    method: body ? "POST" : "GET",
    body: JSON.stringify(body),
    headers: {
      "Content-Type": "application/json",
      Authorization: sessionStorage.token || "",
      "Idempotency-Key": key,
    },
  });
  if (response.status === 401 && path !== "login") {
    sessionStorage.clear();
    location.reload();
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw Error(data.error || "Check your credentials and try again");
  return data;
}
export function Logo({ name = "Mint" }: { name?: string }) {
  return (
    <div className="logo">
      <span>
        <Store size={24} />
      </span>
      {name}
      <small>POS</small>
    </div>
  );
}
export function Login({ status, online }: { status: Row; online: boolean }) {
  const { register, handleSubmit, formState } = useForm();
  const [visible, toggle] = useState(false),
    [error, fail] = useState("");
  return (
    <main className="login">
      <section>
        <Logo name={status.shop} />
        <div className="hero">
          <div className="kicker">RETAIL MANAGEMENT</div>
          <h1>
            Your shop,
            <br />
            <em>in one place.</em>
          </h1>
          <p>
            Manage sales, stock and customer accounts from one simple workspace.
          </p>
          <svg viewBox="0 0 480 235" aria-hidden="true">
            <g
              transform="translate(230 105) scale(1 .5) rotate(45)"
              stroke="#5eead4"
              strokeWidth="1"
              fill="none"
            >
              {[190, 230, 270, 310].map((n) => (
                <rect
                  key={n}
                  x={-n / 2}
                  y={-n / 2}
                  width={n}
                  height={n}
                  rx="26"
                  opacity={1 - n / 360}
                />
              ))}
            </g>
            <path d="M113 126L225 70 342 126 231 186Z" fill="#0e7667" />
            <path d="M113 126v12l118 60 111-60v-12l-111 58Z" fill="#155553" />
            <path
              d="M160 64L232 30 302 64V119L231 156 160 120Z"
              fill="#d1fae5"
            />
            <path d="M231 94L302 61V119L231 156Z" fill="#6ee7b7" />
            <path
              d="M174 89l39 20v25l-39-20ZM246 111l21-11v37l-21 11Z"
              fill="#164e53"
            />
            <path
              d="M145 68L158 42 231 9 305 43 318 68 231 111Z"
              fill="#10b981"
            />
            <path d="M158 42L231 9 305 43 231 78Z" fill="#6ee7b7" />
            {Array.from({ length: 10 }, (_, i) => (
              <path
                key={i}
                transform={
                  "translate(" +
                  (145 + i * 17.3) +
                  " " +
                  (68 + Math.min(i, 10 - i) * 8.5) +
                  ")"
                }
                d={
                  i < 5 ? "M0 0l17 8v8q-8 10-17-8Z" : "M0 0l17-8v8q-8 18-17 8Z"
                }
                fill={i % 2 ? "#ecfdf5" : "#059669"}
              />
            ))}
            <g fill="#34d399">
              {[
                [85, 78],
                [352, 53],
                [339, 177],
              ].map(([x, y]) => (
                <path
                  key={x}
                  transform={"translate(" + x + " " + y + ")"}
                  d="M0 -9L2 -2 9 0 2 2 0 9 -2 2 -9 0 -2 -2Z"
                />
              ))}
            </g>
          </svg>
        </div>
        <small>Mint POS · Sri Lanka</small>
      </section>
      <article>
        <form
          onSubmit={handleSubmit(async (values) => {
            try {
              sessionStorage.token = (
                await api("login", { ...values, setup: status.setup })
              ).token;
              location.reload();
            } catch (e) {
              fail((e as Error).message);
            }
          })}
        >
          <div className="mobile">
            <Logo name={status.shop} />
          </div>
          <h1>
            {status.setup
              ? "Set up your shop"
              : status.cloud
                ? "Owner sign in"
                : "Welcome back"}
          </h1>
          <p>
            {status.setup
              ? "Create your first administrator account."
              : "Sign in to " + (status.shop || "Mint POS") + " to continue."}
          </p>
          <label>
            Username
            <div className="field">
              <UserRound />
              <input
                required
                minLength={2}
                autoComplete="username"
                placeholder="Enter username"
                {...register("name")}
              />
            </div>
          </label>
          <label>
            Password
            <div className="field">
              <LockKeyhole />
              <input
                type={visible ? "text" : "password"}
                required
                minLength={12}
                placeholder={
                  status.setup ? "At least 12 characters" : "Enter password"
                }
                autoComplete={
                  status.setup ? "new-password" : "current-password"
                }
                {...register("password")}
              />
              <button
                type="button"
                aria-label="Show or hide password"
                onClick={() => toggle(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </label>
          {status.setup && (
            <label>
              Setup key <small>For Docker installations</small>
              <input {...register("key")} />
            </label>
          )}
          {status.cloud && (
            <label>
              Authenticator code
              <input required {...register("code")} />
            </label>
          )}
          {error && <p className="red">{error}</p>}
          <button
            className="primary"
            disabled={!online || formState.isSubmitting}
          >
            {status.setup ? "Create administrator" : "Sign in"}
            <ArrowRight />
          </button>
          <center className={online ? "good" : "red"}>
            ● &nbsp;{status.cloud ? "Cloud server" : "Local server"}{" "}
            {online ? "connected" : "unavailable"}
          </center>
        </form>
      </article>
    </main>
  );
}
export function Modal({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open onOpenChange={(v) => !v && show()}>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content
          className="modal"
          aria-describedby={undefined}
          onPointerDownOutside={(e) => e.preventDefault()}
        >
          <div className="row between noPrint">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close aria-label="Close">
              <X />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Table({
  title,
  rows,
  buttons,
  exportable = true,
}: {
  title: string;
  rows: Row[];
  buttons?: (r: Row) => ReactNode;
  exportable?: boolean;
}) {
  const [q, search] = useState(""),
    [sort, order] = useState(""),
    [page, go] = useState(0);
  const keys = Object.keys(rows[0] || {}).filter((k) => !k.startsWith("_"));
  const data = rows.filter((r) =>
    match(Object.fromEntries(keys.map((k) => [k, r[k]])), q),
  );
  if (sort) {
    const k = sort.replace(/^-/, "");
    data.sort(
      (a, b) =>
        String(a[k])
          .replaceAll(",", "")
          .localeCompare(String(b[k]).replaceAll(",", ""), "en", {
            numeric: true,
          }) * (sort.startsWith("-") ? -1 : 1),
    );
  }
  useEffect(() => go(0), [q, title]);
  async function download(csv: boolean) {
    const Excel = (await import("exceljs")).default,
      book = new Excel.Workbook(),
      sheet = book.addWorksheet("Report");
    sheet.addRows([
      [document.title, title, stamp(new Date().toISOString())],
      keys,
      ...data.map((r) =>
        keys.map((k) => String(r[k] ?? "").replace(/^[=+@-]/, "'$&")),
      ),
    ]);
    sheet.columns.forEach((c) => (c.width = 24));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([
        (await (csv ? book.csv : book.xlsx).writeBuffer()) as BlobPart,
      ]),
    );
    a.download = title.replace(/[\\/:*?"<>|]/g, "-") + (csv ? ".csv" : ".xlsx");
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <section className="panel">
      <div className="row between">
        <h3>{title}</h3>
        <div className="row noPrint">
          <div className="field compact">
            <Search />
            <input
              placeholder="Search…"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          {exportable && (
            <>
              <button onClick={() => print()}>
                <Printer />
              </button>
              <button onClick={() => download(true)}>
                <Download />
                CSV
              </button>
              <button onClick={() => download(false)}>Excel</button>
            </>
          )}
        </div>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {keys.map((k) => (
                <th key={k} onClick={() => order(sort === k ? "-" + k : k)}>
                  {k}
                  {sort === k ? " ↑" : sort === "-" + k ? " ↓" : ""}
                </th>
              ))}
              {buttons && <th className="noPrint">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {data.map((r, i) => (
              <tr
                key={i}
                className={Math.floor(i / 15) !== page ? "printOnly" : ""}
              >
                {keys.map((k) => (
                  <td key={k}>
                    {k === "Status" ? (
                      <span
                        className={
                          "badge " +
                          (r[k] === "Paid"
                            ? "good"
                            : r[k] === "Unpaid"
                              ? "red"
                              : "warn")
                        }
                      >
                        {r[k]}
                      </span>
                    ) : (
                      r[k]
                    )}
                  </td>
                ))}
                {buttons && <td className="noPrint">{buttons(r._ || r)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.length && (
        <div className="empty">
          {q ? "No matching results" : "No records yet"}
        </div>
      )}
      {data.length > 15 && (
        <div className="row noPrint">
          <button disabled={!page} onClick={() => go(page - 1)}>
            <ChevronLeft />
          </button>
          {page + 1} / {Math.ceil(data.length / 15)}
          <button
            disabled={(page + 1) * 15 >= data.length}
            onClick={() => go(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </section>
  );
}
