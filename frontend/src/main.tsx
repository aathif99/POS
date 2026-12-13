import { createRoot } from "react-dom/client";
import { useEffect, useState, useRef } from "react";
import { HashRouter, Link, useLocation, useNavigate } from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  LayoutDashboard,
  ShoppingCart,
  History,
  Undo2,
  Boxes,
  Tags,
  PackageCheck,
  Truck,
  RotateCcw,
  Building2,
  Users,
  CreditCard,
  Wallet,
  BookOpen,
  HandCoins,
  ReceiptText,
  Landmark,
  Calculator,
  ChartColumn,
  Settings,
  UsersRound,
  Cloud,
  DatabaseBackup,
  LogOut,
  PanelLeft,
  Moon,
  Sun,
  Bell,
  Search,
  ChevronDown,
  Lock,
} from "lucide-react";
import type { Row } from "../../packages/business";
import { api, Login, useShop, show, toast, set, Logo, stamp } from "./ui";
import { Forms } from "./forms";
import { Pages } from "./pages";
import { emptyCart } from "./billing";
import "@fontsource-variable/inter";
import "./style.css";
const groups: Row = {
  Workspace: {
    Dashboard: LayoutDashboard,
    "Point of Sale": ShoppingCart,
    "Sales History": History,
    "Sales Returns": Undo2,
  },
  Inventory: {
    Products: Boxes,
    Categories: Tags,
    "Stock Management": PackageCheck,
    Purchases: Truck,
    "Purchase Returns": RotateCcw,
    Suppliers: Building2,
  },
  Customers: {
    Customers: Users,
    "Credit Sales": CreditCard,
    "Receive Payments": HandCoins,
    "Outstanding Balances": Wallet,
    "Customer Ledger": BookOpen,
  },
  Finance: {
    Expenses: ReceiptText,
    "Supplier Payments": Landmark,
    "Cash Register": Calculator,
    Reports: ChartColumn,
  },
  System: {
    "Users and Roles": UsersRound,
    Synchronization: Cloud,
    "Backup and Restore": DatabaseBackup,
    Settings,
  },
};
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchInterval: 15000 } },
});
function App() {
  const logged = !!sessionStorage.token;
  const last = useRef(Date.now()),
    [now, time] = useState(Date.now());
  useEffect(() => {
    const active = () => {
      last.current = Date.now();
    };
    window.addEventListener("pointerdown", active);
    window.addEventListener("keydown", active);
    const clock = setInterval(() => {
      time(Date.now());
      if (logged && Date.now() - last.current > 900000) {
        sessionStorage.clear();
        location.reload();
      }
    }, 5000);
    return () => {
      clearInterval(clock);
      window.removeEventListener("pointerdown", active);
      window.removeEventListener("keydown", active);
    };
  }, [logged]);
  const result = useQuery({
    queryKey: ["shop"],
    queryFn: () =>
      api(
        logged
          ? "state?active=" + (Date.now() - last.current < 20000 ? 1 : 0)
          : "status",
      ),
  });
  const data = result.data;
  const { modal, toast: message, busy, search } = useShop();
  const path =
      decodeURIComponent(useLocation().pathname.slice(1)) || "Dashboard",
    navigate = useNavigate();
  const [collapsed, collapse] = useState(innerWidth < 950),
    [dark, theme] = useState(localStorage.theme === "dark");
  useEffect(() => {
    collapse(path === "Point of Sale" || innerWidth < 950);
    set({
      search: "",
      modal: "",
      ...(path === "Purchases" || useShop.getState().wasPurchase
        ? emptyCart
        : {}),
      wasPurchase: path === "Purchases",
    });
  }, [path]);
  if (!data && !result.isError)
    return <div className="skeleton">Connecting to your shop…</div>;
  if (!logged) return <Login status={data || {}} online={!result.isError} />;
  if (!data)
    return <div className="empty">Server unavailable. Reconnecting…</div>;
  const { user, cloud, sync } = data;
  const shop =
    data.entities.find((e: Row) => e.kind === "Settings")?.name || "Mint";
  document.title = shop + " · " + path;
  const policy = data.entities.find((e: Row) => e.kind === "Settings")?.info;
  const allowed = (k: string) =>
    user.role === "Cashier" &&
    k === "Receive Payments" &&
    policy?.blockCollections
      ? false
      : cloud
        ? [
            "Dashboard",
            "Sales History",
            "Products",
            "Customers",
            "Suppliers",
            "Credit Sales",
            "Outstanding Balances",
            "Reports",
          ].includes(k)
        : user.role === "Owner" ||
          (!["Users and Roles", "Backup and Restore", "Settings"].includes(k) &&
            (user.role === "Manager" ||
              [
                "Dashboard",
                "Point of Sale",
                "Sales History",
                "Products",
                "Customers",
                "Credit Sales",
                "Receive Payments",
                "Outstanding Balances",
                "Customer Ledger",
                "Cash Register",
                "Synchronization",
              ].includes(k)));
  const names = Object.values(groups)
    .flatMap((g) => Object.keys(g))
    .filter(allowed);
  const page = names.includes(path) ? path : "Dashboard";
  async function submit(body: Row, print = false, endpoint = "post") {
    if (useShop.getState().busy || result.isError) {
      toast("Check the server connection before saving");
      return;
    }
    set({ busy: true });
    try {
      const dataString = JSON.stringify(body);
      const retry = endpoint === "post" && sessionStorage.last === dataString;
      const key = retry
        ? sessionStorage.request
        : globalThis.crypto.randomUUID?.() ||
          Array.from(
            crypto.getRandomValues(new Uint8Array(16)),
            (v, i) =>
              ([4, 6, 8, 10].includes(i) ? "-" : "") +
              (i === 6 ? 64 + (v % 16) : i === 8 ? 128 + (v % 64) : v)
                .toString(16)
                .padStart(2, "0"),
          ).join("");
      if (endpoint === "post") {
        sessionStorage.last = dataString;
        sessionStorage.request = key;
      }
      const saved = await api(endpoint, body, key);
      const fresh = await result.refetch();
      if (!fresh.data || fresh.isError)
        throw Error(
          "Saved, but refresh failed. Retry the same request to retrieve it.",
        );
      delete sessionStorage.last;
      delete sessionStorage.request;
      const doc = fresh.data.docs.find((d: Row) => d.id === saved.document);
      show();
      toast(
        doc
          ? "Saved · " + doc.number
          : endpoint === "sync"
            ? "Sync requested"
            : "Saved locally",
      );
      if (print && doc) {
        show("Receipt", doc);
        setTimeout(() => window.print(), 300);
      }
      return saved;
    } catch (e) {
      toast(
        e instanceof TypeError
          ? "Save unconfirmed. Check connection and retry unchanged."
          : (e as Error).message,
      );
    } finally {
      set({ busy: false });
    }
  }
  const low = data.entities.filter(
    (p: Row) => p.active && p.kind === "Product" && p.stock <= p.info.low,
  );
  return (
    <div
      className={
        "shell " + (collapsed ? "collapsed " : "") + (dark ? "dark" : "")
      }
    >
      <aside>
        <Logo name={shop} />
        <nav>
          {Object.entries(groups).map(
            ([group, links]) =>
              Object.keys(links).some(allowed) && (
                <details key={group} open>
                  <summary>
                    {group}
                    <ChevronDown />
                  </summary>
                  {Object.keys(links)
                    .filter(allowed)
                    .map((k) => {
                      const Icon = links[k];
                      return (
                        <Link
                          className={page === k ? "active" : ""}
                          to={"/" + k}
                          key={k}
                          title={k}
                        >
                          <Icon />
                          {k}
                        </Link>
                      );
                    })}
                </details>
              ),
          )}
        </nav>
        <button
          onClick={async () => {
            try {
              await api("logout", {});
            } finally {
              sessionStorage.clear();
              location.reload();
            }
          }}
        >
          <LogOut />
          Sign out
        </button>
      </aside>
      <main>
        <header>
          <button aria-label="Menu" onClick={() => collapse(!collapsed)}>
            <PanelLeft />
          </button>
          <h3>{page}</h3>
          <div className="field global">
            <Search />
            <input
              placeholder="Search pages or records"
              value={search}
              onChange={(e) => set({ search: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const page = names.find((k) =>
                    k.toLowerCase().includes(search.toLowerCase()),
                  );
                  if (page) navigate("/" + page);
                }
              }}
            />
            {search && (
              <div className="matches">
                {names
                  .filter((k) => k.toLowerCase().includes(search.toLowerCase()))
                  .map((k) => (
                    <Link key={k} to={"/" + k}>
                      {k}
                    </Link>
                  ))}
                {data.entities
                  .filter(
                    (e: Row) =>
                      ["Customer", "Supplier", "Product"].includes(e.kind) &&
                      [e.name, e.sku, e.barcode, e.info.phone].some((t) =>
                        t?.toLowerCase().includes(search.toLowerCase()),
                      ),
                  )
                  .slice(0, 6)
                  .map((e: Row) => (
                    <button
                      key={e.id}
                      onClick={() => {
                        set({ search: "" });
                        show(e.kind === "Product" ? "Barcode" : "Statement", e);
                      }}
                    >
                      {e.name}
                    </button>
                  ))}
              </div>
            )}
          </div>
          <small className="clock">{stamp(new Date(now).toISOString())}</small>
          {!cloud && (
            <button
              className={
                "sync " +
                (result.isError || sync.problem
                  ? "red"
                  : !sync.configured
                    ? "warn"
                    : sync.pending
                      ? "blue"
                      : "good")
              }
              onClick={() => navigate("/Synchronization")}
            >
              <Cloud />
              {result.isError
                ? "Server offline"
                : !sync.configured
                  ? "Local only"
                  : sync.problem
                    ? "Sync error"
                    : sync.pending
                      ? sync.pending + " pending"
                      : "All synced"}
            </button>
          )}
          <button title="Low stock" onClick={() => navigate("/Products")}>
            <Bell />
            {low.length || ""}
          </button>
          <button
            title="Theme"
            onClick={() => {
              theme(!dark);
              localStorage.theme = dark ? "light" : "dark";
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          <button
            className="avatar"
            disabled={cloud}
            title="Change password"
            onClick={() => show("Change password")}
          >
            {user.name[0].toUpperCase()}
          </button>
          <div className="profile">
            <b>{user.name}</b>
            <small>{user.role}</small>
          </div>
        </header>
        <div className="content">
          {result.isError && (
            <div className="alert red">
              Server unreachable · Data may be stale. Saving disabled.
            </div>
          )}
          {cloud && (
            <div className={"alert " + (sync.stale ? "warn" : "good")}>
              <Lock /> Read only ·{" "}
              {sync.stale ? "Possibly outdated" : "Connected"} · Synced{" "}
              {stamp(sync.last)} · Heartbeat {stamp(sync.seen)} · Pending{" "}
              {sync.pending ?? "unknown"}
            </div>
          )}
          <Pages key={page} {...{ page, data, submit }} />
          <Forms key={modal} data={data} submit={submit} />
        </div>
      </main>
      {(message || busy) && (
        <div className="toast" role="status">
          {busy ? "Saving…" : message}
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <HashRouter>
      <App />
    </HashRouter>
  </QueryClientProvider>,
);
