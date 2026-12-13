import type { Pool } from "pg";
import type { Express } from "express";
import { timingSafeEqual } from "node:crypto";
import { hash, transaction } from "./local/ledger.ts";
import { project, type Row } from "../packages/business.ts";
export function receiver(
  app: Express,
  pool: Pool,
  store: string,
  token: string,
) {
  app.post("/replicate", async (req, res) => {
    const { event, pending, tip } = req.body;
    if (
      !token ||
      !timingSafeEqual(
        Buffer.from(hash(req.headers.authorization || "")),
        Buffer.from(hash("Bearer " + token)),
      ) ||
      store !== req.body.store
    ) {
      res.sendStatus(403);
      return;
    }
    const ack = await transaction(pool, async (c) => {
      const latest = Number(
        (
          await c.query(
            "select coalesce(max(seq),0) n from shop_private.events where store=$1",
            [store],
          )
        ).rows[0].n,
      );
      if (event) {
        if (event.seq === latest + 1 && event.payload.schema === 1)
          await c.query(
            "insert into shop_private.events values($1,$2,$3,$4,now())",
            [store, event.seq, event.id, event.payload],
          );
        else if (
          !(
            await c.query(
              "select 1 from shop_private.events where store=$1 and seq=$2 and id=$3 and body=$4",
              [store, event.seq, event.id, event.payload],
            )
          ).rowCount
        )
          return false;
      } else if (tip !== latest) return false;
      await c.query(
        "insert into shop_private.heartbeat values($1,now(),$2,$3) on conflict(store) do update set seen=now(),pending=$2,tip=$3",
        [store, pending, tip],
      );
      return true;
    });
    res.status(ack ? 200 : 409).json({ ack: ack && (event?.id || "alive") });
  });
}
export async function remote(pool: Pool, store: string) {
  const rows = (
    await pool.query(
      "select body,received from shop_private.events where store=$1 order by seq",
      [store],
    )
  ).rows;
  const heart = (
    await pool.query("select * from shop_private.heartbeat where store=$1", [
      store,
    ])
  ).rows[0];
  return {
    ...project(rows.map((r) => r.body)),
    sync: {
      ...heart,
      last: rows.at(-1)?.received,
      stale:
        !heart || Date.now() - Number(heart.seen) > 90000 || !!heart.pending,
    },
  };
}
export function worker(pool: Pool, url: string, store: string, token: string) {
  let busy = false,
    problem = "",
    again = false;
  const configured = !!(url && store && token);
  async function run(force = false) {
    if (!configured) return;
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      if (token.length < 32) throw Error("Invalid cloud token configuration");
      if (
        !url.startsWith("https://") &&
        !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(url)
      )
        throw Error("HTTPS required");
      for (;;) {
        const r: Row = (
          await pool.query(
            "select * from outbox where synced is null order by seq limit 1",
          )
        ).rows[0];
        if (r && !force && (r.retry > new Date() || r.status === "Conflict")) {
          problem = r.error || "Retry pending";
          break;
        }
        const tip = Number(
          (await pool.query("select coalesce(max(seq),0) n from outbox"))
            .rows[0].n,
        );
        const event = r
          ? { id: r.id, seq: Number(r.seq), payload: r.payload }
          : null;
        if (r)
          await pool.query(
            "update outbox set status='Syncing',attempted=now() where id=$1",
            [r.id],
          );
        try {
          const resp = await fetch(url + "/replicate", {
            method: "POST",
            headers: {
              Authorization: "Bearer " + token,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              store,
              event,
              tip,
              pending: r ? tip - event!.seq : 0,
            }),
            signal: AbortSignal.timeout(10000),
            redirect: "error",
          });
          if (!resp.ok) throw Error("Cloud response " + resp.status);
          if ((await resp.json()).ack !== (r?.id || "alive"))
            throw Error("Missing confirmation");
          problem = "";
          if (!r) break;
          await pool.query(
            "update outbox set synced=now(),status='Synced',error=null where id=$1",
            [r.id],
          );
        } catch (e) {
          problem = String(e);
          if (r)
            await pool.query(
              "update outbox set status=$2,error=$3,retries=retries+1,retry=now()+make_interval(secs=>$4) where id=$1",
              [
                r.id,
                problem.includes("409") ? "Conflict" : "Failed",
                problem,
                Math.min(300, 2 ** Math.min(9, r.retries + 1)),
              ],
            );
          break;
        }
      }
    } catch {
      problem = "Worker unavailable";
    } finally {
      busy = false;
      if (again) {
        again = false;
        void run();
      }
    }
  }
  return {
    run,
    status: async () => ({
      configured,
      busy,
      problem,
      ...(
        await pool.query(
          "select count(*) filter(where synced is null)::int pending,max(synced) last from outbox",
        )
      ).rows[0],
      history: (
        await pool.query(
          "select seq,status,retries,error,attempted,synced from outbox order by synced nulls first,seq desc limit 50",
        )
      ).rows,
    }),
  };
}
