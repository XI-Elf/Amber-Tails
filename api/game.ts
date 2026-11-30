// Vercel Function: POST /api/game  { action: "state" | "create" | "bless" | "choose" | "card" | "learn", ... }
// Verifies the Supabase session, simulates elapsed time and saves through
// secret-gated RPCs (game_load / game_create / game_save).
import { createClient } from "@supabase/supabase-js";
import { flushWorldActions, loadWorld } from "./_lib/worlddb.js";
import { advance, bless, learnAbility, migrate, newHero, TICK_SEC, useCard, vote, type Gender, type HeroState } from "./_lib/engine.js";

const URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL!;
const ANON = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY!;
const SECRET = process.env.GAME_SERVER_SECRET!;
const db = createClient(URL, ANON, { auth: { persistSession: false } });

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!SECRET) return res.status(500).json({ error: "Server is not configured" });
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await db.auth.getUser(token);
  const user = auth?.user;
  if (!user) return res.status(401).json({ error: "Нужно войти" });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const action: string = body.action || "state";

  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: rows, error } = await db.rpc("game_load", { p_user: user.id, p_secret: SECRET });
    if (error) return res.status(500).json({ error: error.message });
    const row = rows?.[0];
    const now = Date.now();

    if (!row) {
      if (action !== "create") return res.json({ hero: null });
      const name = String(body.name || "").trim().replace(/\s+/g, " ");
      const gender: Gender = body.gender === "f" ? "f" : "m";
      if (name.length < 2 || name.length > 24) return res.status(400).json({ error: "Имя: от 2 до 24 символов" });
      const state = newHero(name, gender, now, String(body.race || "HUMAN"), String(body.archetype || "NEUTRAL"));
      const { error: e } = await db.rpc("game_create", { p_user: user.id, p_name: name, p_state: state, p_secret: SECRET });
      if (e) return res.status(400).json({ error: e.message });
      return res.json({ hero: state, lastTick: now, serverTime: now, tickSec: TICK_SEC });
    }

    await loadWorld(db, SECRET, now); // world: shared cities state for the simulation
    const state = migrate(row.state) as HeroState;
    const lastTick = advance(state, new Date(row.last_tick).getTime(), now);
    let actionError: string | null = null;
    if (action === "bless") actionError = bless(state, now);
    else if (action === "choose") actionError = vote(state, body.option === 1 ? 1 : 0);
    else if (action === "card") actionError = useCard(state, Number(body.index), now, body.value);
    else if (action === "learn") actionError = learnAbility(state, String(body.ability || ""), now, true);
    const outbox = state.worldOutbox; delete state.worldOutbox;
    const { data: ok, error: e } = await db.rpc("game_save", {
      p_user: user.id, p_state: state, p_level: state.level,
      p_last_tick: new Date(lastTick).toISOString(), p_version: row.version, p_secret: SECRET,
    });
    if (e) return res.status(500).json({ error: e.message });
    if (!ok) continue; // concurrent update, retry
    await flushWorldActions(db, SECRET, outbox, now);
    return res.json({ hero: state, lastTick, serverTime: now, tickSec: TICK_SEC, actionError });
  }
  return res.status(409).json({ error: "Сервер занят, попробуй ещё раз" });
}
