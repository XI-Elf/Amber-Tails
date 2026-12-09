// Vercel Function: POST /api/arena { op: "info" | "call" | "leave" | "accept" | "bot" | "ability" | "say", ... }
// PvP arena (The Tale game/pvp). The battle has no background worker: every request catches the shared
// arena up turn by turn (api/_lib/arena.ts syncArena) and saves it with optimistic locking.
// The hero row is only read here (a snapshot of its battle stats); results reach the hero through game.ts.
import { withMonitoring } from "./_lib/monitoring.js";
import { verifyUser } from "./_lib/jwt.js";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { arenaRequest, arenaView, syncArena } from "./_lib/arena.js";
import { loadArena, saveArena } from "./_lib/arenadb.js";
import { migrate, type HeroState } from "./_lib/engine.js";
import { loadWorld } from "./_lib/worlddb.js";

const URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL!;
const ANON = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY!;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const SECRET = process.env.GAME_SERVER_SECRET!;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const authDb = createClient(URL, ANON, opts);
const serviceDb = SERVICE ? createClient(URL, SERVICE, opts) : null;
const OPS = new Set(["info", "call", "leave", "accept", "bot", "ability", "say"]);
const MAX_BODY = 2048;

async function handler(req: any, res: any) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!SECRET || !serviceDb) return res.status(503).json({ error: "Арена ещё не открыта" });
  if (Number(req.headers["content-length"] || 0) > MAX_BODY) return res.status(413).json({ error: "Слишком большой запрос" });
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token || token === "undefined") return res.status(401).json({ error: "Нужно войти" });
  const user = await verifyUser(token, URL, authDb);
  if (!user) return res.status(401).json({ error: "Нужно войти" });

  let body: Record<string, any> = {};
  try { body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body ?? {}); } catch { body = {}; }
  if (!body || typeof body !== "object" || Array.isArray(body)) return res.status(400).json({ error: "Некорректный запрос" });
  const op = String(body.op || "info");
  if (!OPS.has(op)) return res.status(400).json({ error: "Неизвестное действие" });

  const db = serviceDb;
  const { data: allowed, error: rateErr } = await db.rpc("arena_rate", { p_user: user.id, p_secret: SECRET });
  if (rateErr) return res.status(503).json({ error: "Арена ещё не открыта" });
  if (allowed === false) return res.status(429).json({ error: "Слишком много запросов, подожди минуту" });

  // same salted key as guild membership in game.ts: account ids never get into shared state
  const key = createHash("sha256").update(SECRET + ":" + user.id).digest("hex").slice(0, 16);
  let hero: HeroState | null = null;
  if (op !== "info" && op !== "ability" && op !== "say" && op !== "leave") {
    const { data: rows } = await db.rpc("game_load", { p_user: user.id, p_secret: SECRET });
    hero = rows?.[0] ? (migrate(rows[0].state) as HeroState) : null;
    if (op === "bot") await loadWorld(db, SECRET); // the bot is a fresh hero born in a city of the world
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const now = Date.now();
    const { w, version } = await loadArena(db, SECRET, now, true);
    if (version === -2) return res.status(503).json({ error: "Арена ещё не открыта" });
    let changed = syncArena(w, now);
    const r = arenaRequest(w, key, hero, body, now);
    changed = changed || r.changed;
    if (changed && !(await saveArena(db, SECRET, w, version, now))) continue; // concurrent update, retry
    return res.json({ arena: arenaView(w, key, hero?.level ?? (Number(body.level) || 0)), actionError: r.error ?? null, serverTime: now });
  }
  return res.status(409).json({ error: "Арена занята, попробуй ещё раз" });
}

export default withMonitoring("arena", handler);
