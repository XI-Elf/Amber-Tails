// Vercel Function: GET /api/influence — the influence journal («Влияние», The Tale: game/politic_power/views.py history).
//   ?place=ID | ?person=ID | ?emissary=ID   records about one city / Master / emissary (only one of them, as in The Tale)
//   ?kind=inner|outer|emissary              one kind of records
//   ?mine=1                                 only the signed-in player's hero (needs the Authorization header)
//   ?circles=1                              inner circles of all Masters instead of the history
// Account keys never leave the server: the player's own records are marked with `me`.
import { withMonitoring } from "./_lib/monitoring.js";
import { verifyUser } from "./_lib/jwt.js";
import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { innerCircle, PERSON_INNER_CIRCLE_SIZE } from "./_lib/impacts.js";

const URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL!;
const ANON = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY!;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const SECRET = process.env.GAME_SERVER_SECRET || "";
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const authDb = createClient(URL, ANON, opts);
const db = SERVICE ? createClient(URL, SERVICE, opts) : null;
const KINDS: Record<string, number> = { inner: 0, outer: 1, emissary: 5 };
export const HISTORY_LIMIT = 500;

const intParam = (v: unknown) => (v === undefined || v === "" || Array.isArray(v) || !/^\d{1,9}$/.test(String(v)) ? null : Number(v));

async function memberKeyOf(req: any): Promise<string | null> {
  const token = String(req.headers?.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token || token === "undefined") return null;
  const user = await verifyUser(token, URL, authDb);
  return user ? createHash("sha256").update(SECRET + ":" + user.id).digest("hex").slice(0, 16) : null;
}

async function handler(req: any, res: any) {
  if (req.method !== "GET") return res.status(405).json({ error: "GET only" });
  if (!db || !SECRET) return res.json({ available: false, impacts: [] });
  const q = req.query ?? {};
  const me = await memberKeyOf(req);
  res.setHeader("Cache-Control", me ? "private, no-store" : "public, max-age=30, s-maxage=30");

  if (q.circles) {
    const { data, error } = await db.rpc("impacts_ratings", { p_secret: SECRET, p_target_type: 2, p_kind: 0 });
    if (error) return res.json({ available: false, circles: {} });
    const by = new Map<number, { actor: string; name: string; amount: number }[]>();
    for (const r of data ?? []) {
      const list = by.get(r.target) ?? [];
      list.push({ actor: r.actor, name: r.actor_name, amount: Number(r.amount) });
      by.set(r.target, list);
    }
    const circles = Object.fromEntries([...by].map(([id, rating]) => [id, innerCircle(rating, PERSON_INNER_CIRCLE_SIZE, me ?? undefined)]));
    return res.json({ available: true, size: PERSON_INNER_CIRCLE_SIZE, circles });
  }

  const place = intParam(q.place), person = intParam(q.person), emissary = intParam(q.emissary);
  if ([place, person, emissary].filter((v) => v !== null).length > 1)
    return res.status(400).json({ error: "Можно выбрать что-то одно: город, Мастера или эмиссара" });
  if (q.mine && !me) return res.status(401).json({ error: "Нужно войти, чтобы увидеть влияние своего героя" });
  const kind = typeof q.kind === "string" && q.kind in KINDS ? KINDS[q.kind] : null;
  const [targetType, target] = place !== null ? [1, place] : person !== null ? [2, person] : emissary !== null ? [3, emissary] : [null, null];
  const { data, error } = await db.rpc("impacts_history", {
    p_secret: SECRET, p_target_type: targetType, p_target: target, p_actor: q.mine ? me : null, p_kind: kind, p_limit: HISTORY_LIMIT,
  });
  if (error) return res.json({ available: false, impacts: [] });
  const impacts = (data ?? []).map((r: any) => ({
    id: r.id, t: new Date(r.created_at).getTime(), turn: r.turn, kind: r.kind, hero: r.actor_name,
    targetType: r.target_type, target: r.target, amount: r.amount, requested: r.requested, source: r.source,
    ...(me && r.actor === me ? { me: true } : {}),
  }));
  return res.json({ available: true, limit: HISTORY_LIMIT, impacts });
}

export default withMonitoring("influence", handler);
