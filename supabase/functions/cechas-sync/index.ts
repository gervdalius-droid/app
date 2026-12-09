// ============================================================
//  cechas-sync — Cecho planas → ShopFlow jobs, without anyone's screen open.
//
//  Called by pg_cron (0015_cechas_sync.sql) only when the plan changed,
//  17:00 passed or 20 minutes went by. It reads the plan and ShopFlow,
//  starts / pauses / joins jobs exactly as ShopFlow's own Cechas link
//  does, and saves ShopFlow back only if nobody saved it in between
//  (otherwise it reads again and retries).
//
//  A job paused by hand in ShopFlow after the person was put there on the
//  plan stays paused (op.pausedByHand / op.pausedAt, written by ShopFlow),
//  and a step the parts have not reached yet is never started.
//
//  Secret: notices_cron_secret in Supabase Vault (same as notices-dispatch).
//  Deploy: supabase functions deploy cechas-sync --no-verify-jwt --project-ref niveinyzkkwtreeeaziv
//    (or Dashboard → Edge Functions → Deploy new → name "cechas-sync" → paste this file,
//     then turn "Verify JWT" off; the secret header is the check.)
// ============================================================
// deno-lint-ignore-file no-explicit-any
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// ---- core start ----
// Orders follow the floor: the same rules as ShopFlow's cechas-link.js reconcile()
// with ShopFlow's own start / pause / complete (data.js), in workshop time
// (Europe/Vilnius) whatever the server's clock zone is. Plain JS, no imports,
// so it runs in the Edge Function and in node tests alike.
const TZ = "Europe/Vilnius";
const DEFAULT_SHIFT = { days: [1, 2, 3, 4, 5], start: "08:00", end: "17:00",
  breaks: [{ from: "10:00", to: "10:15" }, { from: "12:00", to: "12:45" }, { from: "15:00", to: "15:15" }], auto: true, idleMins: 30 };
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
let _fmt = null;
function zParts(ms) {
  _fmt = _fmt || new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", second: "numeric", weekday: "short" });
  const o = {};
  for (const p of _fmt.formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second, dow: WD.indexOf(o.weekday) };
}
function zOffset(ms) { const p = zParts(ms); return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000; }
function zMidnight(y, mo, d) { const g = Date.UTC(y, mo - 1, d); let t = g - zOffset(g); t = g - zOffset(t); return t; }
function zDayStart(ms) { const p = zParts(ms); return zMidnight(p.y, p.mo, p.d); }

function hhmm(s) { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || "").trim()); return m ? Math.min(1440, +m[1] * 60 + +m[2]) : 0; }
function shiftSpans(sh) {
  const from = hhmm(sh.start), to = hhmm(sh.end), spans = [];
  let cursor = from;
  const brs = [...(sh.breaks || [])].map(b => [hhmm(b.from), hhmm(b.to)]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  for (const [bf, bt] of brs) {
    if (bt <= cursor || bf >= to) continue;
    if (bf > cursor) spans.push([cursor, Math.min(bf, to)]);
    cursor = Math.max(cursor, bt);
  }
  if (cursor < to) spans.push([cursor, to]);
  return spans;
}
function workMsBetween(sh, from, to) {
  if (!from || !to || to <= from) return 0;
  const spans = shiftSpans(sh);
  if (!spans.length) return 0;
  let total = 0;
  const p = zParts(from);
  let y = p.y, mo = p.mo, d = p.d;
  for (let guard = 0; guard < 400; guard++) {
    const mid = zMidnight(y, mo, d);
    if (mid > to) break;
    if ((sh.days || []).includes(new Date(Date.UTC(y, mo - 1, d)).getUTCDay()))
      for (const [a, b] of spans) {
        const lo = Math.max(mid + a * 60000, from), hi = Math.min(mid + b * 60000, to);
        if (hi > lo) total += hi - lo;
      }
    const n = new Date(Date.UTC(y, mo - 1, d + 1));
    y = n.getUTCFullYear(); mo = n.getUTCMonth() + 1; d = n.getUTCDate();
  }
  return total;
}

/** ShopFlow's own job actions on a state object `s`, at time `now`. Log lines go to s.activity (newest first) and `added`. */
function shopflow(s, now, added) {
  const sh = () => s.shift || DEFAULT_SHIFT;
  const D = {
    station: id => (s.stations || []).find(x => x.id === id) || null,
    item: (o, itemId) => (o.items || []).find(i => i.id === itemId) || null,
    ids: op => Array.isArray(op.assigneeIds) && op.assigneeIds.length ? op.assigneeIds : (op.assigneeId ? [op.assigneeId] : []),
    has: (op, id) => D.ids(op).includes(id),
    runUntil: op => op.autoStarted && op.lastScanAt ? Math.min(now, op.lastScanAt + Math.max(1, sh().idleMins || 30) * 60000) : now,
    elapsed: op => (op.loggedMs || 0) + (op.status === "running" && op.startedAt ? workMsBetween(sh(), op.startedAt, D.runUntil(op)) : 0),
    lane: (o, itemId, g) => o.ops.filter(op => op.itemId === itemId && op.group === g),
    groups(o, itemId) { const gs = []; for (const op of o.ops) { if (op.itemId !== itemId || op.group === null) continue; if (!gs.includes(op.group)) gs.push(op.group); } return gs; },
    avail(o, op) {
      const item = D.item(o, op.itemId);
      if (!item) return 0;
      const lane = D.lane(o, op.itemId, op.group), i = lane.indexOf(op);
      if (i > 0) return lane[i - 1].status === "done" ? item.qty : lane[i - 1].qtyDone;
      if (op.group !== null) return item.qty;
      const gs = D.groups(o, op.itemId);
      if (!gs.length) return item.qty;
      let a = item.qty;
      for (const g of gs) { const l = D.lane(o, op.itemId, g), last = l[l.length - 1]; a = Math.min(a, last.status === "done" ? item.qty : last.qtyDone); }
      return a;
    },
    ready: (o, op) => op.status !== "done" && (D.avail(o, op) > 0 || op.qtyDone > 0 || ["running", "paused", "blocked"].includes(op.status)),
    active: o => o.ops.filter(op => D.ready(o, op)),
    opName(o, op) {
      const st = D.station(op.stationId), item = D.item(o, op.itemId), bits = [];
      if (op.group) bits.push(op.group);
      if ((o.items || []).length > 1 && item) bits.push(item.name);
      const suffix = bits.join(" · ");
      return `${st ? st.name : "?"}${suffix ? " · " + suffix : ""}`;
    },
  };
  const M = {
    log(who, text, meta) {
      const e = Object.assign({ ts: now, who, text }, meta || {});
      s.activity = Array.isArray(s.activity) ? s.activity : [];
      s.activity.unshift(e); if (s.activity.length > 500) s.activity.length = 500;
      added.unshift(e);
    },
    pauseOtherRunning(memberId) {
      for (const o of s.orders || []) for (const op of o.ops || [])
        if (op.status === "running" && D.has(op, memberId)) { op.loggedMs = D.elapsed(op); op.startedAt = null; op.status = "paused"; }
    },
    startOp(o, op, memberId) {
      const picked = Array.isArray(op.assigneeIds) && op.assigneeIds.length ? op.assigneeIds : null;
      const forTeam = picked && memberId && !picked.includes(memberId);
      if (!forTeam) M.pauseOtherRunning(memberId);
      if (op.status === "running" && op.startedAt) op.loggedMs = D.elapsed(op);
      if (forTeam) op.assigneeId = picked[0];
      else if (memberId) { op.assigneeId = memberId; if (picked) op.assigneeIds = picked.includes(memberId) ? picked : picked.concat([memberId]); }
      op.status = "running"; op.startedAt = now; op.blockNote = null; op.autoStarted = false;
      M.log(memberId, `started **${D.opName(o, op)}** on ${o.num}`, { orderId: o.id });
    },
    pauseOp(o, op, memberId) {
      op.loggedMs = D.elapsed(op); op.startedAt = null; op.status = "paused";
      op.pausedAt = now; op.pausedByHand = false;   // paused by the plan, not by a person
      M.log(memberId, `paused **${D.opName(o, op)}** on ${o.num}`, { orderId: o.id });
    },
    completeOp(o, op, memberId) {
      const item = D.item(o, op.itemId), avail = D.avail(o, op);
      op.loggedMs = D.elapsed(op); op.startedAt = null;
      if (item && avail < item.qty) {
        op.qtyDone = Math.max(op.qtyDone, avail); op.status = "paused";
        M.log(memberId, `reported **${op.qtyDone} of ${item.qty} pcs** at ${D.opName(o, op)} on ${o.num} — waiting for upstream`, { orderId: o.id });
        return null;
      }
      op.qtyDone = item ? item.qty : 1; op.status = "done"; op.completedAt = now; op.completedBy = memberId; op.blockNote = null;
      const act = D.active(o), next = act.find(x => x.itemId === op.itemId && x.group === op.group) || act[0] || null;
      M.log(memberId, next ? `completed **${D.opName(o, op)}** on ${o.num} → next: ${D.opName(o, next)}`
        : `completed **${D.opName(o, op)}** on ${o.num}${o.ops.every(x => x.status === "done") ? " — ready to ship 🎉" : ""}`, { orderId: o.id });
      return next;
    },
  };
  return { D, M };
}

const DEF_SF = { altendorf: "cut", felder: "cut", olimpic: "edge", startech: "cnc", volter: "cnc", vitap: "cnc", blum: "cnc", oproom: "cnc", booth: "fin", desk: "asm" };
const CAT = { cut: /pjov|piov|cut|saw|format/i, edge: /briaun|kra[sš]t|edge|band/i, cnc: /cnc|gr[eę][žz]|drill|frez|rout/i, asm: /surink|assem/i, fin: /apdail|da[žz]|paint|finish|lak/i, pack: /pakav|pack/i };
const norm = v => String(v || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[_\s]+/g, " ").trim();

/**
 * Bring ShopFlow's jobs in line with the floor plan.
 * sf   — ShopFlow state (row 'dedes-baldai' data; needs orders, members, stations, shift, activity) — changed in place
 * plan — plan row data ('dedes-cechas': {state, layout})
 * now  — epoch ms
 * Returns { did, added } — number of changes and the new activity lines (newest first).
 */
function reconcile(sf, plan, now) {
  const added = [], { D, M } = shopflow(sf, now, added);
  const st = (plan && plan.state) || {}, items = ((plan && plan.layout) || {}).items || {};
  const ppl = st.people || {}, d0 = zDayStart(now), e17 = d0 + 17 * 36e5;
  const counts = p => +p.ts >= d0 && (now < e17 || +p.ts >= e17);
  const stations = sf.stations || [], orders = sf.orders || [];
  const resolveStep = id => {
    if (!id) return null;
    if (stations.some(x => x.id === id)) return id;
    const re = CAT[id], hit = re && stations.find(x => re.test(String(x.id) + " " + String(x.name || "")));
    return hit ? hit.id : null;
  };
  const stepFor = itemId => { const it = items[itemId]; if (!it) return null; return resolveStep(it.sf !== undefined && it.sf !== null ? it.sf : DEF_SF[it.t]); };
  const orderFor = pr => { const k = norm(pr); if (!k) return null;
    return orders.find(o => !o.archived && (norm([o.num, o.product].filter(Boolean).join(" · ")) === k || norm(o.product) === k || norm(o.num) === k)) || null; };
  const memberFor = name => { const k = norm(name); return k ? (sf.members || []).find(m => norm(m.name) === k) || null : null; };
  let did = 0;

  const want = {};
  Object.keys(ppl).forEach(k => {
    const p = ppl[k], m = p && memberFor(p.n);
    if (!m || !(+p.ts >= d0)) return;
    if (!(m.id in want)) want[m.id] = null;
    if (!p.at || !items[p.at] || p.pz || !counts(p) || !p.pr) return;
    const o = orderFor(p.pr), step = stepFor(p.at);
    if (!o || !step || !Array.isArray(o.ops)) return;
    // only a step the parts have reached (or one already under way)
    const ops = o.ops.filter(x => x.stationId === step && x.status !== "done" && D.ready(o, x));
    if (!ops.length) return;
    const op = ops.find(x => x.status === "running" && D.has(x, m.id)) || ops.find(x => x.status === "running") ||
      ops.find(x => x.status === "paused" && D.has(x, m.id)) || ops.find(x => x.status !== "running") || ops[0];
    want[m.id] = { o, op, ts: +p.ts || 0 };
  });
  // 1. off jobs the plan no longer has them on; a job left with nobody is paused
  orders.forEach(o => (o.ops || []).forEach(op => {
    if (op.status !== "running") return;
    const ids = D.ids(op), keep = ids.filter(id => !(id in want) || (want[id] && want[id].op === op));
    if (keep.length === ids.length) return;
    if (!keep.length) { M.pauseOp(o, op, ids[0] || null); did++; return; }
    op.assigneeIds = keep; op.assigneeId = keep[0]; did++;
  }));
  // 2. start or join the job each person is on
  const jobs = new Map();
  Object.keys(want).forEach(id => { const j = want[id]; if (!j) return; if (!jobs.has(j.op)) jobs.set(j.op, { o: j.o, op: j.op, ids: [], ts: 0 }); const J = jobs.get(j.op); J.ids.push(id); J.ts = Math.max(J.ts, j.ts || 0); });
  jobs.forEach(({ o, op, ids, ts }) => {
    // paused by hand in ShopFlow after the person was put there on the plan: the pause stands
    if (op.status === "paused" && op.pausedByHand && +op.pausedAt > ts) return;
    const cur = D.ids(op).filter(id => !(id in want) || ids.includes(id));
    const all = ids.concat(cur.filter(id => !ids.includes(id)));
    if (op.status !== "running") {
      op.assigneeIds = all; op.assigneeId = ids[0];
      M.startOp(o, op, ids[0]); op.fromPlan = true; did++;
    } else if (all.length !== D.ids(op).length || all.some(id => !D.has(op, id))) {
      op.assigneeIds = all; op.assigneeId = all[0]; did++;
    }
  });
  // installation marked back → its installation step is done (once per mark)
  const ist = (stations.find(x => /montav|install|instal/i.test(String(x.id) + " " + String(x.name || ""))) || {}).id || null;
  const inst = st.inst || {}, week = now - 7 * 864e5;
  if (ist) Object.keys(inst).forEach(k => {
    const i = inst[k];
    if (!i || !i.done || +i.done < week || !i.p) return;
    const o = orderFor(i.p);
    if (!o) return;
    const who = Object.keys(i.w || {}).filter(x => i.w[x]).map(x => ppl[x] && memberFor(ppl[x].n)).filter(Boolean)[0];
    (o.ops || []).filter(op => op.stationId === ist && op.status !== "done" && op.fromInst !== +i.done)
      .forEach(op => { op.fromInst = +i.done; M.completeOp(o, op, who ? who.id : null); did++; });
  });
  // nothing happening on a running step: after 15 working minutes (30 at assembly / finishing)
  // ShopFlow asks on the screens; nobody answered for 15 more → paused, counted until it went quiet
  const sh = sf.shift || DEFAULT_SHIFT;
  const limitMin = op => { const s = D.station(op.stationId); return s && /surink|assem|apdail|da[žz]|paint|finish|lak/i.test(String(s.id) + " " + String(s.name || "")) ? 30 : 15; };
  orders.forEach(o => {
    if (o.archived || o.type === "eng") return;
    (o.ops || []).forEach(op => {
      if (op.status !== "running" || !op.startedAt) return;
      const last = Math.max(+op.startedAt || 0, +op.lastScanAt || 0, +op.lastActAt || 0, +op.idleOkAt || 0);
      const lim = limitMin(op) * 60000;
      if (!last || workMsBetween(sh, last, now) < lim + 15 * 60000) return;
      let lo = last, hi = now;
      for (let i = 0; i < 40 && hi - lo > 1000; i++) { const mid = Math.floor((lo + hi) / 2); if (workMsBetween(sh, last, mid) < lim) lo = mid; else hi = mid; }
      const cut = hi;
      op.loggedMs = (op.loggedMs || 0) + workMsBetween(sh, op.startedAt, Math.min(cut, D.runUntil(op)));
      op.startedAt = null; op.status = "paused"; op.pausedAt = now; op.pausedByHand = true; op.idlePausedAt = cut;
      const p = zParts(cut);
      M.log(null, `paused **${D.opName(o, op)}** on ${o.num} — nobody answered whether anyone is still on it; counted until ${String(p.h).padStart(2, "0")}:${String(p.mi).padStart(2, "0")}`, { orderId: o.id });
      did++;
    });
  });
  return { did, added };
}
// ---- core end ----

const SF_ROW = "dedes-baldai", PLAN_ROW = "dedes-cechas";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const cfg = await db.rpc("notices_config");
  const secret = cfg.data && (cfg.data as any).notices_cron_secret;
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ error: "forbidden" }, 403);

  let planSeen: string | null = null, did = 0, written = false;
  try {
    for (let attempt = 0; attempt < 3 && !written; attempt++) {
      const p = await db.from("workspaces").select("data, updated_at").eq("id", PLAN_ROW).maybeSingle();
      if (p.error) throw p.error;
      if (!p.data) return json({ ok: true, note: "no plan" });
      planSeen = p.data.updated_at;
      const s = await db.from("workspaces")
        .select("updated_at, orders:data->orders, members:data->members, stations:data->stations, shift:data->shift")
        .eq("id", SF_ROW).maybeSingle();
      if (s.error) throw s.error;
      if (!s.data || !Array.isArray(s.data.orders)) { did = 0; break; }
      const sf: any = { orders: s.data.orders, members: s.data.members || [], stations: s.data.stations || [], activity: [] };
      if (s.data.shift) sf.shift = s.data.shift;
      const r = reconcile(sf, p.data.data, Date.now());
      did = r.did;
      if (!did) break;
      const w = await db.rpc("cechas_sync_apply", { p_expect: s.data.updated_at, p_orders: sf.orders, p_added: r.added });
      if (w.error) throw w.error;
      written = w.data === true;   // false: ShopFlow was saved meanwhile — read again
    }
    if (did && !written) throw new Error("ShopFlow kept changing; will retry next minute");
    await db.rpc("cechas_sync_done", { p_plan_seen: planSeen, p_did: did, p_err: null });
    return json({ ok: true, did });
  } catch (e) {
    const msg = String((e as any)?.message || e);
    await db.rpc("cechas_sync_done", { p_plan_seen: planSeen, p_did: did, p_err: msg });
    return json({ ok: false, error: msg }, 500);
  }
});
