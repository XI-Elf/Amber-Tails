// City policy of the Masters, open conflicts with the city authority, city events (cases) after a violation, and
// market access for the pair "city -> trader's people". Rules of the owner, 2026-12-09 («правила для всего мира»).
// Everything lives in the shared world row, so no new table is needed.
//
// - The race table (race_relations.ts) is an axiom: nothing here changes it. Quests and events change city state only.
// - Starting markets are computed once per city from its founding peoples and its Masters (startingMarket), saved with
//   their basis, and from then on change only by an approved Masters' decision.
// - A political effect opens a proposal: every Master of the city takes a position (obligation in force -> an effect
//   set explicitly for the Master's sphere -> the Master's people's attitude -> abstain), weighed by their influence;
//   it passes with >= 60% of the total weight. A conflict can be proposed only by a Master whose people has ⚑ towards
//   that people. The snapshot of Masters, weights and reasons is kept with the proposal.
// - A case needs: a conflict with the city active at the time of the action, the action tied to it directly, and the
//   help going to the city authority's opponent. One case per action, 48 server hours, no sanction at detection, one
//   vote per account, the accused does not vote. A restriction needs a strict majority of votes and at least 3 votes;
//   otherwise closed or agreement (ties and no votes: closed). The outcome is applied once.
// Every change is written to the rule log with its source: decision, quest, vote, contract or route.
import { attitude, inConflict, RACE_IDS, type RaceId } from "./race_relations.js";
import { RACE_RULES_CONFIG as RC, type CaseOutcome, type MarketMode } from "./race_config.js";
import { TEXTS } from "./race_texts.js";
import { PERSONS, PLACES, type PlaceDef } from "./world_data.js";

const HOUR = 3600 * 1000;

// ---------- attitude of a Master's people to the hero's people ----------
/** Permanent reputation modifier of people `from` towards people `to` (0 on the diagonal or for unknown peoples). */
export function attitudeModifier(from: string, to: string): number {
  const a = attitude(from, to);
  if (!a) return 0;
  return (RC.attitudeModifier[String(a.warmth)] ?? 0) + (a.aggressive ? RC.aggressiveModifier : 0)
    + (a.shade === "contempt" || a.shade === "arrogant" ? RC.contemptModifier : 0);
}
/** How readily a Master of people `master` offers a quest to a hero of people `hero` (a weight, never a ban). */
export function questOfferWeight(master: string, hero: string): number {
  const a = attitude(master, hero);
  return a ? RC.questOfferWeight[String(a.warmth)] ?? 1 : 1;
}

// ---------- state ----------
export type MarketBasis = "saved" | "community" | "treaty" | "masters" | "decision";
export interface CityPolicy {
  /** market mode per people and why it is so; set once at the start, then only by approved decisions */
  market?: Record<string, MarketMode>;
  marketBasis?: Record<string, MarketBasis>;
  /** sides the city supports or opposes */
  stance?: Record<string, "support" | "oppose">;
  /** agreements in force; `openAccess` makes the city allied (С) for that people's traders */
  agreements?: { race: string; text: string; since: number; openAccess?: boolean; caseId?: number; proposal?: number }[];
}
export interface CityConflict { id: number; place: number; side: string; by: number; since: number; until?: number; proposal?: number }
export type Vote = "for" | "against" | "abstain";
export interface Proposal {
  id: number; place: number; effect: PolicyEffect; source: LogSource; key: string; at: number;
  votes: { person: number; race: string; weight: number; vote: Vote; reason: string }[];
  share: number; passed: boolean;
}
export interface CityCase {
  id: number; place: number; side: string; conflictId: number; conflictSince: number;
  actionId: string; hero: string; member?: string; openedAt: number; endsAt: number;
  votes: Record<string, CaseOutcome>; state: "open" | "resolved"; outcome?: CaseOutcome; byPlayers?: boolean; resolvedAt?: number;
}
export interface Restriction { place: number; member: string; hero: string; until: number; caseId: number }
export type LogSource = "decision" | "quest" | "vote" | "contract" | "route" | "start";
export interface RuleLogEntry { t: number; source: LogSource; place?: number; text: string }
export interface PolicyState {
  policy?: Record<number, CityPolicy>;
  proposals?: Proposal[];
  conflicts?: CityConflict[];
  cases?: CityCase[];
  /** keys of results already applied: a repeated sync adds nothing */
  appliedKeys?: string[];
  restrictions?: Restriction[];
  /** 1 once the launch line is in the chronicle */
  policyV?: number;
  nextPolicyId?: number;
  /** every change of city state by these rules, with its source */
  ruleLog?: RuleLogEntry[];
  events?: { t: number; text: string }[];
}

const chronicle = (w: PolicyState, t: number, text: string) => {
  (w.events ??= []).push({ t, text });
  if (w.events.length > 40) w.events.splice(0, w.events.length - 40);
};
/** One line in the rule log (and, when `chronicle` is set, in the world chronicle too). */
export function ruleLog(w: PolicyState, t: number, source: LogSource, text: string, place?: number, toChronicle = true) {
  (w.ruleLog ??= []).push(place === undefined ? { t, source, text } : { t, source, place, text });
  if (w.ruleLog.length > RC.keepLog) w.ruleLog.splice(0, w.ruleLog.length - RC.keepLog);
  if (toChronicle) chronicle(w, t, text);
}
const nextId = (w: PolicyState) => (w.nextPolicyId = (w.nextPolicyId ?? 0) + 1);
const KEEP_KEYS = 4000;
/** true the first time a key is seen (results are applied once per quest id + side + kind of effect) */
export function remember(w: PolicyState, key: string): boolean {
  w.appliedKeys ??= [];
  if (w.appliedKeys.includes(key)) return false;
  w.appliedKeys.push(key);
  if (w.appliedKeys.length > KEEP_KEYS) w.appliedKeys.splice(0, w.appliedKeys.length - KEEP_KEYS);
  return true;
}
const isRace = (r: unknown): r is RaceId => typeof r === "string" && (RACE_IDS as string[]).includes(r);
const cityName = (id: number, f: 0 | 1 | 2 = 0) => PLACES[id]?.forms[f] ?? PLACES[id]?.name ?? "?";

// ---------- starting markets ----------
/** founding peoples of each city (the starting composition), never recomputed when shares drift */
const FOUNDING: Record<number, string[]> = Object.fromEntries(PLACES.map((p) => [p.id, Object.keys(p.races).filter((r) => (p.races[r] ?? 0) > 0)]));
/**
 * Starting market of one pair city × people, computed from the game data (owner's order of rules):
 * a permanent community in the starting composition -> home; an explicit open-access treaty -> allied;
 * otherwise black if the Masters with attitude −2 towards that people hold >= 60% of the total weight, else neutral.
 * At the start every Master weighs the same. Neutral aggression and −1 do not count as a vote for the ban.
 */
export function startingMarket(place: Pick<PlaceDef, "id" | "races">, race: string, masters: { race: string; weight?: number }[],
  treaties: string[] = RC.startingTreaties[place.id] ?? []): { mode: MarketMode; basis: MarketBasis } {
  const founding = FOUNDING[place.id] ?? Object.keys(place.races).filter((r) => (place.races[r] ?? 0) > 0);
  if (founding.includes(race)) return { mode: "home", basis: "community" };
  if (treaties.includes(race)) return { mode: "open", basis: "treaty" };
  const total = masters.reduce((s, m) => s + (m.weight ?? 1), 0);
  const hostile = masters.filter((m) => attitude(m.race, race)?.warmth === -2).reduce((s, m) => s + (m.weight ?? 1), 0);
  return { mode: total > 0 && hostile / total >= RC.startBlackShare ? "black" : "neutral", basis: "masters" };
}
/** Save the starting market of every city that has none yet (new cities too), once. Saved decisions win. */
export function initMarkets(w: PolicyState, now: number): boolean {
  let changed = false;
  for (const p of PLACES) {
    const pol = ((w.policy ??= {})[p.id] ??= {});
    if (pol.marketBasis && RACE_IDS.every((r) => pol.marketBasis![r])) continue;
    pol.market ??= {}; pol.marketBasis ??= {};
    const masters = PERSONS.filter((q) => q.place === p.id).map((q) => ({ race: q.race }));
    for (const r of RACE_IDS) {
      if (pol.marketBasis[r]) continue;
      if (pol.market[r]) { pol.marketBasis[r] = "saved"; continue; }
      const s = startingMarket(p, r, masters);
      pol.market[r] = s.mode; pol.marketBasis[r] = s.basis;
    }
    changed = true;
    ruleLog(w, now, "start", TEXTS.marketsStarted(p.name, pol.market), p.id, false);
  }
  return changed;
}
/** One line in the chronicle when the rules start working; nothing done before it opens a case. */
export function announcePolicy(w: PolicyState, now: number): boolean {
  const markets = initMarkets(w, now);
  if (w.policyV) return markets;
  w.policyV = 1;
  chronicle(w, now, TEXTS.launch());
  return true;
}

// ---------- the political map ----------
export const policyOf = (w: PolicyState, place: number): CityPolicy => w.policy?.[place] ?? {};
/** the conflict of the city authority with people `side` active at time `at` (even if closed later) */
export function conflictAt(w: PolicyState, place: number, side: string, at: number): CityConflict | undefined {
  return (w.conflicts ?? []).find((c) => c.place === place && c.side === side && c.since <= at && (c.until === undefined || at < c.until));
}
export const openConflicts = (w: PolicyState, place: number) => (w.conflicts ?? []).filter((c) => c.place === place && c.until === undefined);

/**
 * Explicit political effects. `by` is the Master who brings the proposal (needed for a conflict: ⚑ is checked for
 * them). `sphere` sets the effect explicitly for Masters of some professions: their position, before their attitude.
 */
export type PolicyEffect = (
  | { type: "market"; place: number; race: string; mode: "open" | "neutral" | "black" }
  | { type: "stance"; place: number; race: string; stance: "support" | "oppose" }
  | { type: "conflict_open"; place: number; side: string }
  | { type: "conflict_close"; place: number; side: string }
  | { type: "agreement"; place: number; race: string; text: string; openAccess?: boolean }
  | { type: "guild"; place: number; clanId: string; delta: number; race?: string }
) & { by?: number; sphere?: Record<string, "for" | "against"> };

const masterOf = (place: number, by: number | undefined) => (by !== undefined && PERSONS[by]?.place === place ? PERSONS[by] : undefined);
const MODE_RANK: Record<MarketMode, number> = { black: 0, neutral: 1, open: 2, home: 2 };
export function policyError(w: PolicyState, e: PolicyEffect): string | null {
  if (!e || !PLACES[e.place]) return "Город не найден";
  if (e.by !== undefined && !masterOf(e.place, e.by)) return "Предложение вносит Мастер этого города";
  switch (e.type) {
    case "market": {
      if (!isRace(e.race)) return "Неизвестный народ";
      if (!["open", "neutral", "black"].includes(e.mode)) return "Неизвестный режим рынка";
      return marketMode(w, e.place, e.race) === e.mode ? "Рынок уже такой" : null;
    }
    case "stance": return !isRace(e.race) ? "Неизвестный народ" : null;
    case "conflict_open": {
      const m = masterOf(e.place, e.by);
      if (!m) return "Конфликт предлагает Мастер этого города";
      if (!isRace(e.side)) return "Неизвестный народ";
      // ⚑: the right to start a direct conflict belongs to the initiator's people; an attitude alone gives none
      if (!inConflict(m.race, e.side)) return "У народа этого Мастера нет права начинать прямой конфликт с этим народом";
      if (openConflicts(w, e.place).some((c) => c.side === e.side)) return "Конфликт уже открыт";
      return null;
    }
    case "conflict_close": return openConflicts(w, e.place).some((c) => c.side === e.side) ? null : "Такого открытого конфликта нет";
    case "agreement": return !isRace(e.race) ? "Неизвестный народ" : String(e.text ?? "").trim().length < 3 ? "Пустое соглашение" : null;
    case "guild": return !e.clanId || !Number.isFinite(Number(e.delta)) || !Number(e.delta) ? "Неизвестная гильдия" : null;
  }
  return "Неизвестное решение";
}
/** the people an effect is about, and whether it is friendly (+1) or hostile (−1) to them */
function effectTarget(w: PolicyState, e: PolicyEffect): { race?: string; dir: 1 | -1 } {
  switch (e.type) {
    case "market": return { race: e.race, dir: MODE_RANK[e.mode] > MODE_RANK[marketMode(w, e.place, e.race)] ? 1 : -1 };
    case "stance": return { race: e.race, dir: e.stance === "support" ? 1 : -1 };
    case "conflict_open": return { race: e.side, dir: -1 };
    case "conflict_close": return { race: e.side, dir: 1 };
    case "agreement": return { race: e.race, dir: 1 };
    case "guild": return { race: e.race, dir: e.delta > 0 ? 1 : -1 };
  }
}
/** A Master's position: obligation in force -> explicit effect for the Master's sphere -> attitude of their people -> abstain. */
export function masterPosition(w: PolicyState, e: PolicyEffect, person: number): { vote: Vote; reason: string } {
  const m = PERSONS[person];
  const { race, dir } = effectTarget(w, e);
  const deals = (w.policy?.[e.place]?.agreements ?? []).filter((a) => a.race === race);
  if (race && deals.length) return dir > 0 ? { vote: "for", reason: "обязательство: соглашение в силе" } : { vote: "against", reason: "обязательство: соглашение в силе" };
  const sphere = e.sphere?.[m.type];
  if (sphere) return { vote: sphere, reason: "эффект задан для сферы Мастера" };
  if (e.by === person) return { vote: "for", reason: "вносит предложение" };
  if (!race) return { vote: "abstain", reason: "нет оснований" };
  if (race === m.race) return dir > 0 ? { vote: "for", reason: "свой народ" } : { vote: "against", reason: "свой народ" };
  const t = attitude(m.race, race);
  if (!t) return { vote: "abstain", reason: "нет оснований" };
  if (dir < 0) {
    if (t.warmth === -2) return { vote: "for", reason: `отношение к народу: ${t.label}` };
    if (t.warmth >= 1) return { vote: "against", reason: `отношение к народу: ${t.label}` };
  } else {
    if (t.warmth >= 1) return { vote: "for", reason: `отношение к народу: ${t.label}` };
    if (t.warmth === -2) return { vote: "against", reason: `отношение к народу: ${t.label}` };
  }
  return { vote: "abstain", reason: `отношение к народу: ${t.label}` };
}
/**
 * Bring a political effect to the city's Masters. Applied once per key. The proposal keeps the snapshot of Masters,
 * weights and reasons; it passes with >= decisionShare of the total weight, otherwise the old order stays.
 * `weight` gives a Master's influence now; a later change of influence only affects later proposals.
 */
export function proposeEffect(w: PolicyState & { clans?: Record<string, any> }, e: PolicyEffect, key: string, now: number,
  weight: (person: number) => number, source: LogSource = "quest"): Proposal | null {
  if (policyError(w, e) || !remember(w, "proposal:" + key)) return null;
  if (e.type === "guild" && !e.race) {
    const c = w.clans?.[e.clanId];
    e = { ...e, race: c?.memberRace?.[c.leader] };
  }
  const masters = PERSONS.filter((q) => q.place === e.place);
  const votes = masters.map((q) => ({ person: q.id, race: q.race, weight: Math.max(0, weight(q.id) || 0), ...masterPosition(w, e, q.id) }));
  let total = votes.reduce((s, v) => s + v.weight, 0);
  if (!(total > 0)) { for (const v of votes) v.weight = 1; total = votes.length; }
  const share = votes.filter((v) => v.vote === "for").reduce((s, v) => s + v.weight, 0) / total;
  const p: Proposal = { id: nextId(w), place: e.place, effect: e, source, key, at: now, votes, share: Math.round(share * 1000) / 1000, passed: share >= RC.decisionShare - 1e-9 };
  (w.proposals ??= []).push(p);
  if (w.proposals.length > RC.keepProposals) w.proposals.splice(0, w.proposals.length - RC.keepProposals);
  if (p.passed) applyEffect(w, e, now, p.id);
  else ruleLog(w, now, "decision", TEXTS.proposalFailed(cityName(e.place, 1), Math.round(share * 100)), e.place, false);
  return p;
}
/** Apply an approved effect to the city order. */
function applyEffect(w: PolicyState & { clans?: Record<string, any> }, e: PolicyEffect, now: number, proposal: number) {
  const p = ((w.policy ??= {})[e.place] ??= {});
  const city = cityName(e.place);
  switch (e.type) {
    case "market":
      (p.market ??= {})[e.race] = e.mode; (p.marketBasis ??= {})[e.race] = "decision";
      return ruleLog(w, now, "decision", TEXTS.marketChanged(cityName(e.place, 1), e.race, e.mode), e.place);
    case "stance":
      (p.stance ??= {})[e.race] = e.stance;
      return ruleLog(w, now, "decision", TEXTS.stanceChanged(city, e.race, e.stance), e.place);
    case "conflict_open":
      (w.conflicts ??= []).push({ id: nextId(w), place: e.place, side: e.side, by: e.by!, since: now, proposal });
      return ruleLog(w, now, "decision", TEXTS.conflictOpened(PERSONS[e.by!].name[0], cityName(e.place, 1), e.side), e.place);
    case "conflict_close":
      for (const c of openConflicts(w, e.place)) if (c.side === e.side) c.until = now;
      return ruleLog(w, now, "decision", TEXTS.conflictClosed(city, e.side), e.place);
    case "agreement":
      (p.agreements ??= []).push({ race: e.race, text: String(e.text).slice(0, 200), since: now, openAccess: !!e.openAccess, proposal });
      if (e.openAccess && marketMode(w, e.place, e.race) !== "home") { (p.market ??= {})[e.race] = "open"; (p.marketBasis ??= {})[e.race] = "treaty"; }
      return ruleLog(w, now, "decision", TEXTS.agreement(city, e.race, String(e.text).slice(0, 200)), e.place);
    case "guild": {
      const c = w.clans?.[e.clanId];
      if (!c) return;
      const rep = (c.rep ??= {});
      (rep.city ??= {})[e.place] = (rep.city[e.place] ?? 0) + Number(e.delta);
      return ruleLog(w, now, "decision", TEXTS.guildStanding(cityName(e.place, 1), c.name, Number(e.delta)), e.place);
    }
  }
}

// ---------- violations and city events ----------
/**
 * A hero's action that helped people `side` in city `place`. A case needs all three: a conflict of the city with
 * `side` active at the time of the action, the action tied to that conflict directly, and the help going to the
 * city authority's opponent (that is `side`). Trade, everyday help and the hero's race never make a case.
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
  ruleLog(w, now, "quest", TEXTS.caseOpened(c.hero, cityName(a.place, 2), a.side, since), a.place);
  return c;
}
/** A player's say in an open case: one vote per account, never changed; the accused does not vote. */
export function voteCase(w: PolicyState, caseId: number, voter: string, choice: CaseOutcome, now: number): string | null {
  const c = (w.cases ?? []).find((x) => x.id === caseId);
  if (!c || c.state !== "open" || now >= c.endsAt) return "Дело уже закрыто";
  if (!["closed", "agreement", "restriction"].includes(choice)) return "Неизвестный вариант";
  if (c.member && c.member === voter) return "Нельзя голосовать по собственному делу";
  if (c.votes[voter]) return "Вы уже проголосовали по этому делу";
  c.votes[voter] = choice;
  return null;
}
/**
 * The outcome: a restriction needs a strict majority of all votes cast and at least restrictionMinVotes votes;
 * otherwise the larger of closed and agreement; a tie or no votes closes the case.
 */
export function caseOutcome(c: CityCase): { outcome: CaseOutcome; byPlayers: boolean } {
  const n: Record<CaseOutcome, number> = { closed: 0, agreement: 0, restriction: 0 };
  for (const v of Object.values(c.votes)) n[v] = (n[v] ?? 0) + 1;
  const total = n.closed + n.agreement + n.restriction;
  if (!total) return { outcome: "closed", byPlayers: false };
  if (n.restriction * 2 > total && n.restriction >= RC.restrictionMinVotes) return { outcome: "restriction", byPlayers: true };
  return { outcome: n.agreement > n.closed ? "agreement" : "closed", byPlayers: true };
}
/** Hourly: resolve the cases whose time is up and apply each outcome exactly once; drop expired restrictions. */
export function casesHour(w: PolicyState, t: number) {
  for (const c of w.cases ?? []) {
    if (c.state !== "open" || t < c.endsAt) continue;
    const { outcome, byPlayers } = caseOutcome(c);
    c.state = "resolved"; c.outcome = outcome; c.byPlayers = byPlayers; c.resolvedAt = t;
    if (outcome === "agreement") (((w.policy ??= {})[c.place] ??= {}).agreements ??= []).push({ race: c.side, text: `мировая по делу героя ${c.hero}`, since: t, caseId: c.id });
    // the restriction holds this hero in this city only; the market of the whole people does not change
    if (outcome === "restriction" && c.member) (w.restrictions ??= []).push({ place: c.place, member: c.member, hero: c.hero, until: t + RC.restrictionHours * HOUR, caseId: c.id });
    ruleLog(w, t, "vote", TEXTS.caseResolved(c.hero, cityName(c.place, 2), outcome, byPlayers, Math.round(RC.restrictionHours / 24)), c.place);
  }
  if (w.restrictions) w.restrictions = w.restrictions.filter((r) => r.until > t);
  const resolved = (w.cases ?? []).filter((c) => c.state === "resolved");
  if (resolved.length > RC.keepClosedCases) {
    const drop = new Set(resolved.slice(0, resolved.length - RC.keepClosedCases).map((c) => c.id));
    w.cases = w.cases!.filter((c) => !drop.has(c.id));
  }
}

// ---------- markets: the pair "city -> trader's people" ----------
/** Market mode in force: the saved one; before the start pass, the starting computation. */
export function marketMode(w: PolicyState, place: number, race: string): MarketMode {
  const saved = w.policy?.[place]?.market?.[race];
  if (saved) return saved;
  const p = PLACES[place];
  return p ? startingMarket(p, race, PERSONS.filter((q) => q.place === place)).mode : "neutral";
}
export const marketBasis = (w: PolicyState, place: number, race: string): MarketBasis | undefined => w.policy?.[place]?.marketBasis?.[race];
export const restrictedAt = (w: PolicyState, place: number, member: string | undefined, t: number) =>
  !!member && (w.restrictions ?? []).some((r) => r.place === place && r.member === member && r.until > t);
/**
 * Price factor of one deal (on top of the city's own fees). First the mode city × people, then the hero's own
 * restriction. Home / allied / neutral: the local base price. Black: buying +3%, selling −3%; a middleman softens it
 * with reputation but never changes the mode. The total correction is capped at 5% both ways.
 */
export function marketFactor(w: PolicyState, place: number, race: string, side: "buy" | "sell", cityScore = 0, member?: string, t = Date.now()) {
  const restricted = restrictedAt(w, place, member, t);
  const mode = marketMode(w, place, race);
  const basis = marketBasis(w, place, race);
  if (mode !== "black" && !restricted) return { mode, basis, restricted, factor: 1, pct: 0, middleman: 0 };
  const access = side === "buy" ? RC.blackMarketBuy : -RC.blackMarketSell;
  const middleman = Math.min(RC.middlemanMax, Math.max(0, cityScore) * RC.middlemanPerPoint);
  let corr = access + (side === "buy" ? -middleman : middleman);
  if (side === "buy") corr = Math.max(0, corr); else corr = Math.min(0, corr);
  corr = Math.max(-RC.priceCap, Math.min(RC.priceCap, corr));
  return { mode: "black" as MarketMode, basis, restricted, factor: 1 + corr, pct: Math.round(corr * 1000) / 10, middleman };
}
