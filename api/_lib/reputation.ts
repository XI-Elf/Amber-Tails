// Personal and guild reputation, by each Master and each people (spec of the owner, 2026-12-09, section 3).
// Personal: merits with a Master (quest results), the permanent modifier of the Master's people towards the hero's
// people (computed, never stored, so merits can outweigh it but never erase it), and race merits. A city score is
// derived from its Masters' scores and never replaces them. Guild: the contribution-weighted mean of the members'
// own personal scores, plus guild quest results from emissaries and Masters, plus the city's attitude to the guild
// (from Masters' decisions and the guild's actions there, never from a derived city score).
// Reputations touch each other only through new joint actions: the guild coefficient adds a separate "guild" part
// to a member's personal result, and that part is never sent back to the guild. Membership alone changes nothing:
// a new member weighs 0 until they contribute. The leader's people only shapes guild quests when they are issued.
// Weights are test settings (race_config.ts).
import { attitude } from "./race_relations.js";
import { attitudeModifier } from "./city_policy.js";
import { RACE_RULES_CONFIG as RC } from "./race_config.js";
import { PERSONS, PLACES } from "./world_data.js";

export interface RepBucket { own: number; guild: number }
export interface PersonalRep { masters: Record<number, RepBucket>; races: Record<string, RepBucket> }
export const emptyRep = (): PersonalRep => ({ masters: {}, races: {} });
const r2 = (v: number) => Math.round(v * 100) / 100;
const total = (b: RepBucket | undefined) => (b ? b.own + b.guild : 0);

/** personal score with a Master: merits (own + from guild actions) + the permanent racial modifier */
export function masterScore(rep: PersonalRep | undefined, heroRace: string, personId: number): number {
  const m = PERSONS[personId];
  if (!m) return 0;
  return r2(total(rep?.masters[personId]) + attitudeModifier(m.race, heroRace));
}
/** personal score with a people */
export function raceScore(rep: PersonalRep | undefined, heroRace: string, race: string): number {
  return r2(total(rep?.races[race]) + attitudeModifier(race, heroRace));
}
/** city score: the mean of the scores with the city's Masters (derived, never stored) */
export function cityScore(rep: PersonalRep | undefined, heroRace: string, place: number): number {
  const ps = PLACES[place]?.persons ?? [];
  return ps.length ? r2(ps.reduce((s, id) => s + masterScore(rep, heroRace, id), 0) / ps.length) : 0;
}
/**
 * A quest result with one Master: +merit on success, −merit on failure. Each affected Master is counted on its own
 * (a cargo moved from one Master to another raises one score and lowers the other). `guildCoef` is the guild's
 * coefficient for this new joint action; its share goes to the separate "guild" part.
 */
export function addQuestResult(rep: PersonalRep, personId: number, dir: 1 | -1, guildCoef = 0): { own: number; guild: number } {
  const m = PERSONS[personId];
  if (!m) return { own: 0, guild: 0 };
  const own = dir * RC.questMerit, guild = own * guildCoef;
  const b = (rep.masters[personId] ??= { own: 0, guild: 0 });
  b.own = r2(b.own + own); b.guild = r2(b.guild + guild);
  const rb = (rep.races[m.race] ??= { own: 0, guild: 0 });
  rb.own = r2(rb.own + own * RC.raceShareOfMerit); rb.guild = r2(rb.guild + guild * RC.raceShareOfMerit);
  return { own, guild };
}
/** What a member sends to the guild: only their own merits (never the part the guild gave them) and their people. */
export function repSnapshot(rep: PersonalRep, race: string) {
  const masters: Record<number, number> = {}, races: Record<string, number> = {};
  for (const [k, b] of Object.entries(rep.masters)) if (b.own) masters[+k] = b.own;
  for (const [k, b] of Object.entries(rep.races)) if (b.own) races[k] = b.own;
  return { race, masters, races };
}

// ---------- guild ----------
export interface GuildRep {
  /** members' own personal merits and people (member key -> snapshot) */
  members?: Record<string, { race: string; masters: Record<number, number>; races: Record<string, number> }>;
  /** contribution of each member to the guild (power of quests done while a member) */
  contrib?: Record<string, number>;
  /** guild quest results with Masters and peoples */
  masters?: Record<number, number>;
  races?: Record<string, number>;
  /** the city's attitude to the guild: source events (Masters' decisions, the guild's actions in the city) */
  city?: Record<number, number>;
}
interface ClanLike { id: string; leader: string; members: Record<string, string>; rep?: GuildRep; memberRace?: Record<string, string> }

function weighted(c: ClanLike, score: (snap: NonNullable<GuildRep["members"]>[string]) => number): number {
  let sum = 0, wsum = 0;
  for (const key of Object.keys(c.members)) {
    const w = c.rep?.contrib?.[key] ?? 0, snap = c.rep?.members?.[key];
    if (w <= 0 || !snap) continue;
    sum += w * score(snap); wsum += w;
  }
  return wsum ? sum / wsum : 0;
}
/** guild score with a Master */
export function guildMasterScore(c: ClanLike | undefined, personId: number): number {
  const m = PERSONS[personId];
  if (!c || !m) return 0;
  const mean = weighted(c, (s) => (s.masters[personId] ?? 0) + attitudeModifier(m.race, s.race));
  return r2(mean + (c.rep?.masters?.[personId] ?? 0) + RC.cityAttitudeWeight * (c.rep?.city?.[m.place] ?? 0));
}
/** guild score with a people */
export function guildRaceScore(c: ClanLike | undefined, race: string): number {
  if (!c) return 0;
  return r2(weighted(c, (s) => (s.races[race] ?? 0) + attitudeModifier(race, s.race)) + (c.rep?.races?.[race] ?? 0));
}
/** coefficient of the guild for a member's new joint action with a Master */
export function guildCoef(c: ClanLike | undefined, personId: number): number {
  const v = guildMasterScore(c, personId) * RC.guildCoefPerPoint;
  return Math.max(-RC.guildCoefMax, Math.min(RC.guildCoefMax, v));
}
export const leaderRace = (c: ClanLike | undefined) => (c ? c.memberRace?.[c.leader] : undefined);

/** world action: a member's snapshot of their own merits (does not touch contributions) */
export function applyRepSnapshot(c: ClanLike | undefined, member: string | undefined, snap: { race?: string; masters?: Record<number, number>; races?: Record<string, number> }) {
  if (!c || !member || !c.members[member]) return;
  const clean = (o: Record<string, number> | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)]));
  const race = typeof snap.race === "string" ? snap.race : c.memberRace?.[member] ?? "HUMAN";
  ((c.rep ??= {}).members ??= {})[member] = { race, masters: clean(snap.masters as any), races: clean(snap.races) };
  (c.memberRace ??= {})[member] = race;
}
/** world action: power of a quest done by a member while in the guild counts as their contribution */
export function addContribution(c: ClanLike | undefined, member: string | undefined, amount: number) {
  if (!c || !member || !c.members[member] || !Number.isFinite(amount)) return;
  const rec = ((c.rep ??= {}).contrib ??= {});
  rec[member] = r2((rec[member] ?? 0) + Math.abs(amount));
}
/**
 * world action: a result of a guild quest (from an emissary or a Master). The leader's people is the one fixed when
 * the quest was issued; a later change of leader changes nothing here. The guild's action in the city also moves the
 * city's attitude to the guild.
 */
export function applyGuildQuest(c: ClanLike | undefined, a: { place: number; personId?: number; dir: number; leaderRace?: string }) {
  if (!c || !PLACES[a.place]) return;
  const rep = (c.rep ??= {});
  const dir = a.dir >= 0 ? 1 : -1;
  const m = a.personId !== undefined ? PERSONS[a.personId] : undefined;
  if (m) {
    const warmth = a.leaderRace ? attitude(m.race, a.leaderRace)?.warmth ?? 0 : 0;
    const v = dir * RC.guildQuestMerit * Math.max(0, 1 + RC.leaderRacePerWarmth * warmth);
    (rep.masters ??= {})[m.id] = r2((rep.masters[m.id] ?? 0) + v);
    (rep.races ??= {})[m.race] = r2((rep.races[m.race] ?? 0) + v * RC.raceShareOfMerit);
  }
  (rep.city ??= {})[a.place] = r2((rep.city[a.place] ?? 0) + dir * RC.guildQuestMerit);
}
