// City policy of the Masters, open conflicts with the city authority, city events (cases) after a violation,
// market access for a pair "city -> trader's people" and supply disruptions. Spec of the owner, 2026-12-09
// (sections 2 and 4). Everything lives in the shared world row, so no new table is needed.
//
// Rules kept here:
// - A city is run by its Masters. Each Master acts from their own people's attitude; there is no single ruler.
// - The political map (market, stances, agreements, open conflicts) changes only by an explicit decision:
//   a Masters' decision or a quest whose result carries such an effect. Ordinary quests never change it.
// - A direct conflict can be opened only by a Master whose people has the direction towards that people
//   (DIRECT_CONFLICTS). The arrow does not open a conflict by itself.
// - Helping a side of an open conflict with the city authority is a violation only when the action is directly tied
//   to that conflict. Race, sympathy, ordinary trade and everyday help are never a violation.
// - The first consequence of a violation is a city event (case) players can influence. No sanction at detection.
//   The outcome is applied once, when the case is resolved; without players it closes by an explicit rule.
// - The conflict in force at the time of the action is fixed in the case; later policy changes do not requalify it.
//   A repeated sync of the same action does not open a second case or apply an outcome twice.
// All numbers and starting modes are test settings in race_config.ts.
import { attitude, inConflict, RACE_IDS, type RaceId } from "./race_relations.js";
import { RACE_RULES_CONFIG as RC, type CaseOutcome, type MarketMode } from "./race_config.js";
import { TEXTS } from "./race_texts.js";
import { PERSONS, PLACES } from "./world_data.js";

const HOUR = 3600 * 1000;

// ---------- attitude of a Master's people to the hero's people ----------
/** Permanent reputation modifier of people `from` towards people `to` (0 for the same people or unknown ones). */
export function attitudeModifier(from: string, to: string): number {
  const a = attitude(from, to);
  if (!a) return 0;
  return (RC.attitudeModifier[String(a.warmth)] ?? 0) + (a.aggressive ? RC.aggressiveModifier : 0)
    + (a.shade === "contempt" || a.shade === "arrogant" ? RC.contemptModifier : 0);
}
/** How readily a Master of people `master` offers a quest to a hero of people `hero` (weight of the pick). */
export function questOfferWeight(master: string, hero: string): number {
  const a = attitude(master, hero);
  return a ? RC.questOfferWeight[String(a.warmth)] ?? 1 : 1;
}

// ---------- state ----------
export interface CityPolicy {
  /** Masters' decision on the market per people; absent = default rule (home people / config default) */
  market?: Record<string, MarketMode>;
  /** sides the city supports or opposes */
  stance?: Record<string, "support" | "oppose">;
  agreements?: { race: string; text: string; since: number; caseId?: number }[];
}
export interface CityConflict { id: number; place: number; side: string; by: number; since: number; until?: number }
export interface CityCase {
  id: number; place: number; side: string; conflictId: number; conflictSince: number;
  actionId: string; hero: string; member?: string; openedAt: number; endsAt: number;
  votes: Record<string, CaseOutcome>; state: "open" | "resolved"; outcome?: CaseOutcome; byPlayers?: boolean; resolvedAt?: number;
}
export interface Restriction { place: number; member: string; hero: string; until: number; caseId: number }
export interface PolicyState {
  policy?: Record<number, CityPolicy>;
  conflicts?: CityConflict[];
  cases?: CityCase[];
  /** ids of actions already applied (policy effects and assists): a repeated sync does nothing */
  appliedKeys?: string[];
  restrictions?: Restriction[];
  /** cities whose imports are cut: until when and why */
  disruptions?: Record<number, { until: number; reason: string }>;
  /** 1 once the launch line is in the chronicle */
  policyV?: number;
  nextPolicyId?: number;
  events?: { t: number; text: string }[];
}

const chronicle = (w: PolicyState, t: number, text: string) => {
  (w.events ??= []).push({ t, text });
  if (w.events.length > 40) w.events.splice(0, w.events.length - 40);
};
const nextId = (w: PolicyState) => (w.nextPolicyId = (w.nextPolicyId ?? 0) + 1);
const KEEP_KEYS = 2000;
function remember(w: PolicyState, key: string): boolean {
  w.appliedKeys ??= [];
  if (w.appliedKeys.includes(key)) return false;
  w.appliedKeys.push(key);
  if (w.appliedKeys.length > KEEP_KEYS) w.appliedKeys.splice(0, w.appliedKeys.length - KEEP_KEYS);
  return true;
}
const isRace = (r: unknown): r is RaceId => typeof r === "string" && (RACE_IDS as string[]).includes(r);
const cityName = (id: number, f: 0 | 1 | 2 = 0) => PLACES[id]?.forms[f] ?? PLACES[id]?.name ?? "?";

/** One line in the chronicle when the rules start working; no event is created for anything done before. */
export function announcePolicy(w: PolicyState, now: number) {
  if (w.policyV) return;
  w.policyV = 1;
  for (const [place, m] of Object.entries(RC.startingMarket)) for (const [race, mode] of Object.entries(m))
    if (PLACES[+place] && isRace(race)) (((w.policy ??= {})[+place] ??= {}).market ??= {})[race] = mode;
  chronicle(w, now, TEXTS.launch());
}

// ---------- the political map ----------
export const policyOf = (w: PolicyState, place: number): CityPolicy => w.policy?.[place] ?? {};
/** open conflict of the city authority with people `side` at time `at` (the one in force then, even if closed later) */
export function conflictAt(w: PolicyState, place: number, side: string, at: number): CityConflict | undefined {
  return (w.conflicts ?? []).find((c) => c.place === place && c.side === side && c.since <= at && (c.until === undefined || at < c.until));
}
export const openConflicts = (w: PolicyState, place: number) => (w.conflicts ?? []).filter((c) => c.place === place && c.until === undefined);

/** Explicit political effects: Masters' decisions and quest results that carry one. Nothing else changes the map. */
export type PolicyEffect =
  | { type: "market"; place: number; race: string; mode: MarketMode | null; by?: number }
  | { type: "stance"; place: number; race: string; stance: "support" | "oppose" | null; by?: number }
  | { type: "conflict_open"; place: number; side: string; by: number }
  | { type: "conflict_close"; place: number; side: string; by?: number }
  | { type: "agreement"; place: number; race: string; text: string; by?: number }
  | { type: "guild"; place: number; clanId: string; delta: number; by?: number };

const masterOf = (place: number, by: number | undefined) => (by !== undefined && PERSONS[by]?.place === place ? PERSONS[by] : undefined);
export function policyError(w: PolicyState, e: PolicyEffect): string | null {
  if (!e || !PLACES[e.place]) return "Город не найден";
  if (e.by !== undefined && !masterOf(e.place, e.by)) return "Решение может принять только Мастер этого города";
  switch (e.type) {
    case "market": return !isRace(e.race) ? "Неизвестный народ" : e.mode !== null && !["open", "neutral", "black"].includes(e.mode) ? "Неизвестный режим рынка" : null;
    case "stance": return !isRace(e.race) ? "Неизвестный народ" : null;
    case "conflict_open": {
      const m = masterOf(e.place, e.by);
      if (!m) return "Конфликт объявляет Мастер этого города";
      if (!isRace(e.side)) return "Неизвестный народ";
      // the arrow says from which side a direct conflict may come; dislike without an arrow opens nothing
      if (!inConflict(m.race, e.side)) return "У народа этого Мастера нет направления прямого конфликта к этому народу";
      if (openConflicts(w, e.place).some((c) => c.side === e.side)) return "Конфликт уже открыт";
      return null;
    }
    case "conflict_close": return openConflicts(w, e.place).some((c) => c.side === e.side) ? null : "Такого открытого конфликта нет";
    case "agreement": return !isRace(e.race) ? "Неизвестный народ" : String(e.text ?? "").trim().length < 3 ? "Пустое соглашение" : null;
    case "guild": return !e.clanId || !Number.isFinite(Number(e.delta)) ? "Неизвестная гильдия" : null;
  }
  return "Неизвестное решение";
}

/** Apply a political effect once (key = id of the decision or of the quest result). Returns true if it changed the map. */
export function applyPolicyEffect(w: PolicyState & { clans?: Record<string, any> }, e: PolicyEffect, key: string, now: number): boolean {
  if (policyError(w, e) || !remember(w, "policy:" + key)) return false;
  const p = ((w.policy ??= {})[e.place] ??= {});
  const city = cityName(e.place);
  switch (e.type) {
    case "market":
      p.market ??= {};
      if (e.mode === null) delete p.market[e.race]; else p.market[e.race] = e.mode;
      chronicle(w, now, TEXTS.marketChanged(cityName(e.place, 1), e.race, e.mode));
      return true;
    case "stance":
      p.stance ??= {};
      if (e.stance === null) delete p.stance[e.race]; else p.stance[e.race] = e.stance;
      chronicle(w, now, TEXTS.stanceChanged(city, e.race, e.stance));
      return true;
    case "conflict_open": {
      (w.conflicts ??= []).push({ id: nextId(w), place: e.place, side: e.side, by: e.by, since: now });
      chronicle(w, now, TEXTS.conflictOpened(PERSONS[e.by].name[0], cityName(e.place, 1), e.side));
      return true;
    }
    case "conflict_close":
      for (const c of openConflicts(w, e.place)) if (c.side === e.side) c.until = now;
      chronicle(w, now, TEXTS.conflictClosed(city, e.side));
      return true;
    case "agreement":
      (p.agreements ??= []).push({ race: e.race, text: String(e.text).slice(0, 200), since: now });
      chronicle(w, now, TEXTS.agreement(city, e.race, String(e.text).slice(0, 200)));
      return true;
    case "guild": {
      const c = w.clans?.[e.clanId];
      if (!c) return false;
      const rep = (c.rep ??= {});
      (rep.city ??= {})[e.place] = (rep.city[e.place] ?? 0) + Number(e.delta);
      chronicle(w, now, TEXTS.guildStanding(cityName(e.place, 1), c.name, Number(e.delta)));
      return true;
    }
  }
  return false;
}

// ---------- violations and city events ----------
/**
 * An action of a hero: help to people `side` in city `place`. `related` says whether the action is directly tied to a
 * conflict (a quest marked so). Returns the conflict that makes it a violation, or undefined.
 * Trade, everyday help and the hero's race never make a violation.
 */
export function violationOf(w: PolicyState, a: { place: number; side: string; related: boolean; at: number }): CityConflict | undefined {
  if (!a.related) return undefined;
  return conflictAt(w, a.place, a.side, a.at);
}
export interface AssistAction { kind: "assist"; id: string; place: number; side: string; related: boolean; at: number; hero: string; member?: string }
/** Open one city event for a new violation. A repeated sync of the same action does nothing. */
export function applyAssist(w: PolicyState, a: AssistAction, now: number): CityCase | undefined {
  if (!a?.id || !PLACES[a.place]) return undefined;
  const at = Number(a.at) || now;
  const conflict = violationOf(w, { place: a.place, side: a.side, related: !!a.related, at });
  if (!conflict) return undefined;
  if (!remember(w, "assist:" + a.id)) return undefined;
  const c: CityCase = {
    id: nextId(w), place: a.place, side: a.side, conflictId: conflict.id, conflictSince: conflict.since, actionId: a.id,
    hero: String(a.hero ?? "?").slice(0, 40), member: a.member, openedAt: now, endsAt: now + RC.caseHours * HOUR, votes: {}, state: "open",
  };
  (w.cases ??= []).push(c);
  const since = new Date(conflict.since).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
  chronicle(w, now, TEXTS.caseOpened(c.hero, cityName(a.place, 2), a.side, since));
  return c;
}
/** A player's say in an open case (one vote per player, can be changed until the case ends). */
export function voteCase(w: PolicyState, caseId: number, voter: string, choice: CaseOutcome, now: number): string | null {
  const c = (w.cases ?? []).find((x) => x.id === caseId);
  if (!c || c.state !== "open" || now >= c.endsAt) return "Дело уже закрыто";
  if (!["closed", "agreement", "restriction"].includes(choice)) return "Неизвестный вариант";
  if (c.member && c.member === voter) return "Нельзя голосовать по собственному делу";
  c.votes[voter] = choice;
  return null;
}
/** The outcome of a case: the players' majority, or the explicit default rule when nobody intervened. */
export function caseOutcome(c: CityCase): { outcome: CaseOutcome; byPlayers: boolean } {
  const n: Record<CaseOutcome, number> = { closed: 0, agreement: 0, restriction: 0 };
  for (const v of Object.values(c.votes)) n[v] = (n[v] ?? 0) + 1;
  const total = n.closed + n.agreement + n.restriction;
  if (!total) return { outcome: RC.caseDefaultOutcome, byPlayers: false };
  // ties go to the milder outcome: closed < agreement < restriction
  const order: CaseOutcome[] = ["closed", "agreement", "restriction"];
  const best = order.reduce((a, b) => (n[b] > n[a] ? b : a), order[0]);
  return { outcome: best, byPlayers: true };
}
/** Hourly: resolve the cases whose time is up and apply each outcome exactly once. */
export function casesHour(w: PolicyState, t: number) {
  for (const c of w.cases ?? []) {
    if (c.state !== "open" || t < c.endsAt) continue;
    const { outcome, byPlayers } = caseOutcome(c);
    c.state = "resolved"; c.outcome = outcome; c.byPlayers = byPlayers; c.resolvedAt = t;
    if (outcome === "agreement") (((w.policy ??= {})[c.place] ??= {}).agreements ??= []).push({ race: c.side, text: `мировая по делу героя ${c.hero}`, since: t, caseId: c.id });
    if (outcome === "restriction" && c.member) (w.restrictions ??= []).push({ place: c.place, member: c.member, hero: c.hero, until: t + RC.restrictionHours * HOUR, caseId: c.id });
    chronicle(w, t, TEXTS.caseResolved(c.hero, cityName(c.place, 2), outcome, byPlayers, Math.round(RC.restrictionHours / 24)));
  }
  if (w.restrictions) w.restrictions = w.restrictions.filter((r) => r.until > t);
  if (w.disruptions) for (const [k, d] of Object.entries(w.disruptions)) if (d.until <= t) { delete w.disruptions[+k]; chronicle(w, t, TEXTS.supplyRestored(cityName(+k))); }
  const resolved = (w.cases ?? []).filter((c) => c.state === "resolved");
  if (resolved.length > RC.keepClosedCases) {
    const drop = new Set(resolved.slice(0, resolved.length - RC.keepClosedCases).map((c) => c.id));
    w.cases = w.cases!.filter((c) => !drop.has(c.id));
  }
}

// ---------- markets: the pair "city -> trader's people" ----------
/** Market mode of a city for a people: the Masters' decision in force, otherwise home for a people living there, otherwise the default. */
export function marketMode(w: PolicyState, place: number, race: string): MarketMode {
  const decided = w.policy?.[place]?.market?.[race];
  if (decided) return decided;
  if ((PLACES[place]?.races?.[race] ?? 0) >= RC.homeShare) return "home";
  return RC.defaultMarketMode;
}
export const restrictedAt = (w: PolicyState, place: number, member: string | undefined, t: number) =>
  !!member && (w.restrictions ?? []).some((r) => r.place === place && r.member === member && r.until > t);
/**
 * Price factor for a trader of people `race` in city `place` (on top of the city's own BUY_PRICE / SELL_PRICE).
 * Home, allied and neutral cities: base prices. Black market (a Masters' decision or a restriction from a case):
 * buying dearer, selling cheaper; reputation with the city softens it a little through a middleman but never opens
 * the legal market. The total correction is capped both ways.
 */
export function marketFactor(w: PolicyState, place: number, race: string, side: "buy" | "sell", cityScore = 0, member?: string, t = Date.now()) {
  const restricted = restrictedAt(w, place, member, t);
  const mode = restricted ? "black" : marketMode(w, place, race);
  if (mode !== "black") return { mode, restricted, factor: 1, pct: 0 };
  const access = side === "buy" ? RC.blackMarketBuy : -RC.blackMarketSell;
  const middleman = Math.min(RC.middlemanMax, Math.max(0, cityScore) * RC.middlemanPerPoint);
  // the middleman only helps: buying a bit cheaper, selling a bit dearer
  let corr = access + (side === "buy" ? -middleman : middleman);
  if (side === "buy") corr = Math.max(0, corr); else corr = Math.min(0, corr);
  corr = Math.max(-RC.priceCap, Math.min(RC.priceCap, corr));
  return { mode, restricted, factor: 1 + corr, pct: Math.round(corr * 1000) / 10 };
}

// ---------- supply ----------
export const disrupted = (w: PolicyState, place: number, t: number) => (w.disruptions?.[place]?.until ?? 0) > t;
/** Imports into a city stop for a while (the city eats its reserve first; its size never drops at once). */
export function disruptSupply(w: PolicyState, place: number, hours: number, reason: string, now: number) {
  if (!PLACES[place] || hours <= 0) return;
  const cur = w.disruptions?.[place];
  (w.disruptions ??= {})[place] = { until: Math.max(cur?.until ?? 0, now + hours * HOUR), reason };
  if (!cur) chronicle(w, now, TEXTS.supplyCut(cityName(place, 2), reason));
}
/** A successful supply quest wins back some hours of a disruption. */
export function supplyQuest(w: PolicyState, place: number, now: number) {
  const d = w.disruptions?.[place];
  if (!d) return;
  d.until -= RC.supplyQuestHours * HOUR;
  if (d.until <= now) { delete w.disruptions![place]; chronicle(w, now, TEXTS.supplyRestored(cityName(place, 2))); }
}
