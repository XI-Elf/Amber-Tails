// Influence journal («Влияние»), the The Tale tt_impacts port: every change of power a hero makes is written down —
// who, on whom, what kind (inner circle / outer circle / emissary), how much, in which game hour. The world row keeps the
// totals; the journal gives the history page, the Masters' inner circles and the heroes' daily limits.
// Storage: table public.impacts, RPCs impacts_add / impacts_history / impacts_ratings / impacts_spent
// (supabase/migrations/0008_impacts.sql, service_role + GAME_SERVER_SECRET only).
import { randomUUID } from "node:crypto";
import { baseQuestPower, type Impact, type WorldAction } from "./world.js";

type Rpc = { rpc: (fn: string, args?: any) => PromiseLike<{ data: any; error: any }> };
export interface Actor { key: string; name: string }
const HOUR = 3600 * 1000;

/** The Tale: PERSON_INNER_CIRCLE_SIZE = 3 heroes with the largest impact (by absolute value) form a Master's inner circle. */
export const PERSON_INNER_CIRCLE_SIZE = 3;

// ---------- anti-abuse: daily limit of one hero on one city ----------
// A hero playing normally brings a city 15–45 base quests of power a day (measured on simulated heroes, levels 7–14); the limit is set above
// that, so only boosted streams (cards of power, many accounts on one hero) run into it. Beyond the limit power still
// counts, at a quarter: the journal shows both what was brought (requested) and what reached the world (amount).
export const DAILY_CITY_LIMIT_QUESTS = 60;
export const OVER_LIMIT_FACTOR = 0.25;
export const dailyCityLimit = (level: number) => DAILY_CITY_LIMIT_QUESTS * baseQuestPower(Math.max(1, level || 1));

/** Share of a hero's power that reaches the world, given what he has already brought this city in the last 24 hours. */
export function limitScale(spent: number, requested: number, level: number): number {
  const req = Math.abs(requested);
  if (!req) return 1;
  const full = Math.min(req, Math.max(0, dailyCityLimit(level) - spent));
  return (full + (req - full) * OVER_LIMIT_FACTOR) / req;
}
/** City a power action lands on (quests for a Master land on his city too). */
export function actionCity(a: WorldAction, placeOf: (personId: number) => number | undefined): number | undefined {
  if (a.kind !== "power") return undefined;
  return a.personId !== undefined ? placeOf(a.personId) ?? a.placeId : a.placeId;
}

/** What the hero has brought each city over the last 24 hours (null: the journal is not migrated yet). */
export async function loadSpent(db: Rpc, secret: string, actor: string): Promise<Map<number, number> | null> {
  const { data, error } = await db.rpc("impacts_spent", { p_secret: secret, p_actor: actor });
  if (error) return null;
  return new Map((data ?? []).map((r: any) => [Number(r.target), Number(r.spent)]));
}

/** Rows for impacts_add: one transaction, one game hour. */
export function journalRows(impacts: Impact[], actor: Actor, now: number) {
  const transaction = randomUUID(), turn = Math.floor(now / HOUR);
  return impacts.filter((i) => i.amount || i.requested).map((i) => ({
    turn, kind: i.kind, actor: actor.key, actor_name: actor.name.slice(0, 64), target_type: i.targetType, target: i.target,
    amount: i.amount, requested: i.requested, source: i.source, transaction,
  }));
}
export async function writeJournal(db: Rpc, secret: string, impacts: Impact[], actor: Actor, now: number) {
  const rows = journalRows(impacts, actor, now);
  if (!rows.length) return;
  const { error } = await db.rpc("impacts_add", { p_rows: rows, p_secret: secret });
  if (error) console.error("impacts_add", error.message ?? error);
}

// ---------- reading: history and inner circles (for /api/influence) ----------
export interface CircleMember { name: string; amount: number; me?: boolean }
/** objects.py InnerCircle: rating sorted by |power|, top `size` heroes are the circle; ≥1 by absolute value counts */
export function innerCircle(rating: { actor: string; name: string; amount: number }[], size = PERSON_INNER_CIRCLE_SIZE, me?: string) {
  const r = rating.filter((x) => Math.abs(x.amount) >= 1)
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount) || (b.amount > 0 ? 1 : -1) - (a.amount > 0 ? 1 : -1) || (a.actor < b.actor ? 1 : -1));
  const circle = r.slice(0, size);
  const view = (x: typeof r[number]): CircleMember => ({ name: x.name, amount: Math.round(x.amount), ...(me && x.actor === me ? { me: true } : {}) });
  return {
    circle: circle.map(view),
    positive: r.filter((x) => x.amount > 0).length,
    negative: r.filter((x) => x.amount < 0).length,
    mine: me ? r.findIndex((x) => x.actor === me) + 1 || undefined : undefined,
  };
}
