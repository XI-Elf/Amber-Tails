// Vercel Function: POST /api/game  { action: "state" | "create" | "bless" | "choose" | "card" | "combine" | "learn", ... }
// Verifies the Supabase session, simulates elapsed time and saves through
// secret-gated RPCs (game_load / game_create / game_save).
import { withMonitoring } from "./_lib/monitoring.js";
import { verifyUser } from "./_lib/jwt.js";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { flushWorldActions, loadWorld } from "./_lib/worlddb.js";
import { deliverArenaResults } from "./_lib/arena.js";
import { loadArena } from "./_lib/arenadb.js";
import { clanHooks, giftsFor, politicsRequest, syncHeroClan } from "./_lib/politics.js";
import { getWorld } from "./_lib/world.js";
import {
  advance, bless, learnAbility, migrate, newHero, pickArchetype, pickClass, combineCards, receiveGuildGift, setClanHooks, startEmissaryQuest, TICK_SEC, useCard, vote, type Gender, type HeroState,
} from "./_lib/engine.js";

// guild services of emissaries' events (task board, escort, companions support) read the shared world
setClanHooks(clanHooks(getWorld) as any);

const URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL!;
const ANON = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY!;
// Optional: with the service role key the RPCs can be closed to every public role
// (supabase/pending_0004_service_role_only.sql). Without it they run as the player.
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const SECRET = process.env.GAME_SERVER_SECRET!;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const authDb = createClient(URL, ANON, opts);
const serviceDb = SERVICE ? createClient(URL, SERVICE, opts) : null;
const ACTIONS = new Set(["state", "create", "bless", "choose", "card", "combine", "learn", "pick", "politics"]);
const MAX_BODY = 4096;

// Cheap per-instance IP limiter in front of the auth call: 120 requests/min per IP.
const ipHits = new Map<string, { t: number; n: number }>();
function ipAllowed(ip: string, now: number) {
  const e = ipHits.get(ip);
  if (!e || now - e.t > 60_000) {
    if (ipHits.size > 5000) ipHits.clear();
    ipHits.set(ip, { t: now, n: 1 });
    return true;
  }
  return ++e.n <= 120;
}

function parseBody(raw: unknown): Record<string, any> | null {
  if (raw == null || raw === "") return {};
  if (typeof raw === "string") {
    if (raw.length > MAX_BODY) return null;
    try { const v = JSON.parse(raw); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch { return null; }
  }
  return typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, any>) : null;
}

async function handler(req: any, res: any) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!SECRET) return res.status(500).json({ error: "Server is not configured" });
  const ip = String(req.headers["x-real-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0] || "?").trim();
  if (!ipAllowed(ip, Date.now())) return res.status(429).json({ error: "Слишком много запросов, подожди минуту" });
  if (Number(req.headers["content-length"] || 0) > MAX_BODY) return res.status(413).json({ error: "Слишком большой запрос" });

  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token || token === "undefined") return res.status(401).json({ error: "Нужно войти" });
  const user = await verifyUser(token, URL, authDb);
  if (!user) return res.status(401).json({ error: "Нужно войти" });

  let body: Record<string, any> | null;
  try { body = parseBody(req.body); } catch { body = null; }
  if (!body) return res.status(400).json({ error: "Некорректный запрос" });
  const action: string = String(body.action || "state");
  if (!ACTIONS.has(action)) return res.status(400).json({ error: "Неизвестное действие" });

  const db = serviceDb ?? createClient(URL, ANON, { ...opts, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data: allowed, error: rateErr } = await db.rpc("game_rate", { p_user: user.id, p_secret: SECRET });
  if (rateErr) return res.status(500).json({ error: "Ошибка сервера" });
  if (allowed === false) return res.status(429).json({ error: "Слишком много запросов, подожди минуту" });

  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: rows, error } = await db.rpc("game_load", { p_user: user.id, p_secret: SECRET });
    if (error) { console.error("game_load", error); return res.status(500).json({ error: "Ошибка сервера" }); }
    const row = rows?.[0];
    const now = Date.now();

    if (!row) {
      if (action !== "create") return res.json({ hero: null });
      const name = String(body.name || "").trim().replace(/\s+/g, " ");
      const gender: Gender = body.gender === "f" ? "f" : "m";
      if (name.length < 2 || name.length > 24) return res.status(400).json({ error: "Имя: от 2 до 24 символов" });
      const state = newHero(name, gender, now, String(body.race || "HUMAN"), String(body.archetype || ""));
      const { error: e } = await db.rpc("game_create", { p_user: user.id, p_name: name, p_state: state, p_secret: SECRET });
      if (e) { console.error("game_create", e); return res.status(400).json({ error: "Не удалось создать героя" }); }
      return res.json({ hero: state, lastTick: now, serverTime: now, tickSec: TICK_SEC });
    }

    let { w: world } = await loadWorld(db, SECRET, now); // world: shared cities state for the simulation
    const stored = JSON.stringify(row.state); // to skip the write when nothing changed (before migrate, which may mutate)
    const state = migrate(row.state) as HeroState;
    // a guild created a moment ago may be missing from this instance's cached copy: check the fresh row before dropping it
    if (state.clanId && !world.clans?.[state.clanId]) world = (await loadWorld(db, SECRET, now, true)).w;
    // stage 3: guild membership is keyed by a salted hash of the account, so the public world never shows account ids
    const memberKey = createHash("sha256").update(SECRET + ":" + user.id).digest("hex").slice(0, 16);
    syncHeroClan(world, state, memberKey);
    const lastTick = advance(state, new Date(row.last_tick).getTime(), now);
    // arena: results of finished duels (cached copy is fine — delivery is idempotent by result id)
    if (serviceDb) { const arena = await loadArena(db, SECRET, now); if (arena.version >= 0) deliverArenaResults(state, arena.w, memberKey); }
    // gifts from guild events («Слава Хранителей», «Тёмные ритуалы») wait in the world until the member's hero comes by
    if (state.clanId) for (const g of giftsFor(world, memberKey, state.giftSeen ?? 0)) {
      receiveGuildGift(state, g.kind, g.from, now);
      state.giftSeen = Math.max(state.giftSeen ?? 0, g.id);
    }
    let actionError: string | null = null;
    if (action === "bless") actionError = bless(state, now);
    else if (action === "choose") actionError = vote(state, typeof body.option === "string" ? body.option.slice(0, 200) : undefined, now);
    else if (action === "card") actionError = useCard(state, Number(body.index), now, body.value);
    else if (action === "combine") actionError = combineCards(state, body.indices, now);
    else if (action === "learn") actionError = learnAbility(state, String(body.ability || ""), now, true);
    else if (action === "pick") actionError = body.heroClass !== undefined
      ? pickClass(state, String(body.heroClass), now, true)
      : pickArchetype(state, String(body.archetype || ""), now, true);
    else if (action === "politics") {
      const r = politicsRequest(world, state, memberKey, body, now);
      if (r.error) actionError = r.error;
      else {
        if (r.quest) actionError = startEmissaryQuest(state, now, r.quest.emissaryId, r.quest.harm);
        if (!actionError) (state.worldOutbox ??= []).push(...(r.actions as any[]));
      }
    }
    const outbox = state.worldOutbox; delete state.worldOutbox;
    for (const a of outbox ?? []) if (a.kind === "clan" && a.op === "create") (a as any).leader = memberKey; // card «Братство»
    const prevTick = new Date(row.last_tick).getTime();
    if (lastTick === prevTick && !outbox?.length && JSON.stringify(state) === stored) {
      // no tick elapsed and no action changed the hero: answer without rewriting the row
      return res.json({ hero: state, lastTick, serverTime: now, tickSec: TICK_SEC, actionError, memberKey, saved: false });
    }
    const { data: ok, error: e } = await db.rpc("game_save", {
      p_user: user.id, p_state: state, p_level: state.level,
      p_last_tick: new Date(lastTick).toISOString(), p_version: row.version, p_secret: SECRET,
    });
    if (e) { console.error("game_save", e); return res.status(500).json({ error: "Ошибка сервера" }); }
    if (!ok) continue; // concurrent update, retry
    await flushWorldActions(db, SECRET, outbox, now, { key: memberKey, name: state.name });
    // the politics page needs the world as it is right after the change (GET /api/world is cached for 30 s)
    const fresh = action === "politics" ? (await loadWorld(db, SECRET, now)).w : undefined;
    return res.json({ hero: state, lastTick, serverTime: now, tickSec: TICK_SEC, actionError, memberKey, world: fresh });
  }
  return res.status(409).json({ error: "Сервер занят, попробуй ещё раз" });
}

export default withMonitoring("game", handler);
