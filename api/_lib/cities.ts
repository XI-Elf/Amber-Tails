// Amber Tails — what the Book of Fates can change in cities: names and descriptions, Masters moving between cities,
// social ties between Masters, Masters' buildings, the official people of a city and its population mix (demographics),
// resource exchanges between cities and the size a city keeps up with a tax.
// Ported from The Tale (https://github.com/the-tale), BSD-3-Clause — see NOTICE.md and docs/THE_TALE_PORT.md:
//   game/bills/bills/*.py (what each law does and when it loses its meaning), game/places/races.py (demographics),
//   game/places/objects.py (race discrimination, resource exchanges, tax size border), game/persons/objects.py (buildings),
//   game/persons/logic.py (power of partners and concurrents), places/relations.py RESOURCE_EXCHANGE_TYPE.
// The static cities and Masters are in world_data.ts; changes live in the world row and are laid over them by
// applyCityOverrides (called from setWorld), so every module keeps reading PLACES / PERSONS.
import { PERSONS, PLACES, WORLD_BALANCE as C, type PersonDef, type PlaceDef } from "./world_data.js";
import { registerPlaceName } from "./speech.js";
import { raceTension } from "./race_relations.js";
import { RACE_INFO } from "./setting.js";

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

// ---------- balance (game/balance/constants.py) ----------
export const PLACE_MIN_PERSONS: number = C.PLACE_MIN_PERSONS ?? 2;
export const PLACE_ABSOLUTE_MAX_PERSONS: number = C.PLACE_ABSOLUTE_MAX_PERSONS ?? 6;
export const PERSON_MOVE_DELAY = (C.PERSON_MOVE_DELAY_IN_WEEKS ?? 2) * WEEK;
export const PERSON_SOCIAL_CONNECTIONS_LIMIT: number = C.PERSON_SOCIAL_CONNECTIONS_LIMIT ?? 3;
export const PERSON_SOCIAL_CONNECTIONS_MIN_LIVE_TIME = (C.PERSON_SOCIAL_CONNECTIONS_MIN_LIVE_TIME_IN_WEEKS ?? 2) * WEEK;
/** persons/objects.py: SOCIAL_RELATIONS_PARTNERS_POWER_MODIFIER / CONCURRENTS = 0.1 */
export const SOCIAL_POWER_MODIFIER = 0.1;
/** places race shares move this much a day towards the pressure of the Masters (PLACE_RACE_CHANGE_DELTA_IN_DAY) */
export const PLACE_RACE_CHANGE_DELTA_IN_HOUR = (C.PLACE_RACE_CHANGE_DELTA_IN_DAY ?? 0.1) / 24;
export const PLACE_STABILITY_PENALTY_FOR_RACES: number = C.PLACE_STABILITY_PENALTY_FOR_RACES ?? -0.5;
export const BUILDING_POSITION_RADIUS: number = C.BUILDING_POSITION_RADIUS ?? 2;
export const PLACE_GOODS_FOR_BUILDING_SUPPORT: number = C.PLACE_GOODS_FOR_BUILDING_SUPPORT ?? 30;
/** tt_logic politic_power MODIFIER_PERSON_BUILDING: a Master with a building gets +100% power from quests */
export const MODIFIER_PERSON_BUILDING = 1.0;
export const MAX_PRODUCTION_FROM_TAX: number = C.MAX_PRODUCTION_FROM_TAX ?? Math.trunc(C.PLACE_GOODS_BONUS * 2.5);
export const RESOURCE_EXCHANGE_COST_PER_CELL: number = C.RESOURCE_EXCHANGE_COST_PER_CELL ?? Math.floor(C.PLACE_GOODS_BONUS / 40);
const PLACE_MAX_BILLS_NUMBER: number = C.PLACE_MAX_BILLS_NUMBER ?? 3;

// ---------- resources (places/relations.py RESOURCE_EXCHANGE_TYPE) ----------
const PRODUCTION_BASE = Math.trunc(C.PLACE_GOODS_BONUS / 2);
const SAFETY_BASE = C.PLACE_SAFETY_FROM_BEST_PERSON / 4;
const TRANSPORT_BASE = C.PLACE_TRANSPORT_FROM_BEST_PERSON / 4;
const TAX_BASE = PRODUCTION_BASE * C.PLACE_TAX_PER_ONE_GOODS;
const CULTURE_BASE = C.PLACE_CULTURE_FROM_BEST_PERSON / 4;
export interface ResourceDef { name: string; attr: string | null; amount: number; direction: 1 | -1 }
export const RESOURCES: Record<string, ResourceDef> = { NONE: { name: "ничего", attr: null, amount: 0, direction: 1 } };
const SIZES: [string, number][] = [["SMALL", 1], ["NORMAL", 2], ["LARGE", 3], ["EXTRA_LARGE", 4]];
const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
for (const [s, k] of SIZES) {
  RESOURCES[`PRODUCTION_${s}`] = { name: `${PRODUCTION_BASE * k} продукции`, attr: "PRODUCTION", amount: PRODUCTION_BASE * k, direction: 1 };
  RESOURCES[`SAFETY_${s}`] = { name: `${pct(SAFETY_BASE * k)} безопасности`, attr: "SAFETY", amount: SAFETY_BASE * k, direction: 1 };
  RESOURCES[`TRANSPORT_${s}`] = { name: `${pct(TRANSPORT_BASE * k)} транспорта`, attr: "TRANSPORT", amount: TRANSPORT_BASE * k, direction: 1 };
  RESOURCES[`TAX_${s}`] = { name: `${pct(TAX_BASE * k)} пошлины`, attr: "TAX", amount: TAX_BASE * k, direction: -1 };
  RESOURCES[`CULTURE_${s}`] = { name: `${pct(CULTURE_BASE * k)} культуры`, attr: "CULTURE", amount: CULTURE_BASE * k, direction: 1 };
}
/** bill_place_resource_conversion.CONVERSION: a city pays with a tax for production, safety or transport */
export const CONVERSIONS: Record<string, { from: string; to: string }> = {};
for (const [s] of SIZES) for (const to of ["PRODUCTION", "SAFETY", "TRANSPORT"]) CONVERSIONS[`TAX_TO_${to}_${s}`] = { from: `TAX_${s}`, to: `${to}_${s}` };
export const conversionName = (id: string) => `${RESOURCES[CONVERSIONS[id].from].name} за ${RESOURCES[CONVERSIONS[id].to].name}`;

// ---------- state ----------
export interface Building { name: string; x: number; y: number; createdAt: number; bill?: number }
export interface SocialTie { a: number; b: number; type: "PARTNER" | "CONCURRENT"; createdAt: number }
export interface Exchange { bill: number; a: number; b: number | null; r1: string; r2: string; createdAt: number }
export interface CityState {
  /** renamed cities: name and forms [им., род., предл.] */
  placeNames?: Record<number, { name: string; forms: string[] }>;
  /** old names of renamed cities -> id (saved heroes and quests may still use them) */
  oldNames?: Record<string, number>;
  /** descriptions written by the Book of Fates */
  descriptions?: Record<number, string>;
  /** Masters who moved to another city, and when they last moved */
  personPlace?: Record<number, number>;
  personMovedAt?: Record<number, number>;
  /** official people of a city (place.race), set by a law; absent = the largest people at the start */
  placeRace?: Record<number, string>;
  /** population shares of peoples in each city (place.races), drifting towards the Masters and their buildings */
  races?: Record<number, Record<string, number>>;
  /** Masters' buildings by person id */
  buildings?: Record<number, Building>;
  /** social ties between Masters */
  social?: SocialTie[];
  /** resource exchanges and conversions in force (from accepted laws) */
  exchanges?: Exchange[];
  /** size a city keeps up with a tax (TAX_SIZE_BORDER), default 1 */
  taxBorder?: Record<number, number>;
}

// ---------- overrides over the static data ----------
const BASE_PLACES: PlaceDef[] = PLACES.map((p) => ({ ...p, forms: [...p.forms], persons: [...p.persons], races: { ...p.races } }));
const BASE_PERSONS: PersonDef[] = PERSONS.map((p) => ({ ...p }));
let oldNames: Record<string, number> = {};
/** Lay the world's changes over PLACES / PERSONS (in place, so every module sees them). */
export function applyCityOverrides(w: CityState) {
  for (const b of BASE_PLACES) {
    const p = PLACES[b.id];
    if (!p) continue;
    const n = w.placeNames?.[b.id];
    p.name = n?.name ?? b.name; p.forms = n ? [...n.forms] : [...b.forms];
    if (n) registerPlaceName(n.name, n.forms); // the diary declines the new name
    p.desc = w.descriptions?.[b.id] ?? b.desc;
    p.races = { ...(w.races?.[b.id] ?? b.races) };
    p.race = w.placeRace?.[b.id] ?? b.race;
    p.persons = [];
  }
  for (const b of BASE_PERSONS) {
    const q = PERSONS[b.id];
    if (!q) continue;
    const to = w.personPlace?.[b.id];
    q.place = to !== undefined && PLACES[to] ? to : b.place;
  }
  for (const q of PERSONS) PLACES[q.place]?.persons.push(q.id);
  oldNames = { ...(w.oldNames ?? {}) };
}
/** Only the six peoples of the Ledge hold a share of a city. Worlds saved while the five short-lived races of 3 Dec 2026
 *  were in the cities (WINGED, MYCO, ATTIC, ABYSS, WRITTEN_OFF) still carry their shares: drop them and spread the rest
 *  back to 100%. The attic folk and the mushroom folk are factions now (factions.ts) and live beside the peoples. */
export function dropRetiredPeoples(w: CityState): boolean {
  let changed = false;
  for (const [id, races] of Object.entries(w.races ?? {})) {
    const keep = Object.entries(races).filter(([r, v]) => RACE_INFO[r] && v > 0);
    if (keep.length === Object.keys(races).length) continue;
    changed = true;
    const sum = keep.reduce((s, [, v]) => s + v, 0);
    if (sum <= 0) { delete w.races![Number(id)]; continue; }
    w.races![Number(id)] = Object.fromEntries(keep.map(([r, v]) => [r, Math.round(v / sum * 1e5) / 1e5]));
  }
  for (const [id, r] of Object.entries(w.placeRace ?? {})) if (!RACE_INFO[r]) { delete w.placeRace![Number(id)]; changed = true; }
  return changed;
}
/** id of a city by a name it had before a renaming law */
export const renamedPlace = (name: string): number | undefined => oldNames[name];
export const placeDemographics = (id: number): Record<string, number> => PLACES[id]?.races ?? {};
export const dominantRace = (races: Record<string, number>) => Object.keys(races).reduce((a, b) => (races[b] > races[a] ? b : a), Object.keys(races)[0]);

// ---------- demographics (places/races.py) ----------
/** Optimal shares: Masters' races weighted by their power fraction and the pressure of their people in the city.
 *  Adaptation: half of the trend is the city's founding mix, so mixed cities stay mixed instead of collapsing to
 *  the Masters' races (The Tale had one people per city and no founding mix). */
export function optimalRaces(id: number, fraction: (personId: number) => number, pressure: (race: string) => number): Record<string, number> {
  const base = BASE_PLACES[id]?.races ?? {};
  const trends: Record<string, number> = {};
  for (const r of Object.keys(base)) trends[r] = 0;
  for (const q of PLACES[id].persons.map((i) => PERSONS[i])) {
    trends[q.race] = (trends[q.race] || 0) + fraction(q.id) * Math.max(0, 1 + pressure(q.race));
  }
  const norm = Object.values(trends).reduce((s, v) => s + v, 0);
  const out: Record<string, number> = {};
  for (const r of new Set([...Object.keys(base), ...Object.keys(trends)]))
    out[r] = 0.5 * (base[r] || 0) + 0.5 * (norm > 1e-3 ? (trends[r] || 0) / norm : base[r] || 0);
  return out;
}
/** races.get_next_races: one hour of drift towards the optimal shares */
export function stepRaces(w: CityState, id: number, optimal: Record<string, number>) {
  const cur = { ...(w.races?.[id] ?? BASE_PLACES[id]?.races ?? {}) };
  for (const r of Object.keys(optimal)) cur[r] ??= 0;
  const next: Record<string, number> = {};
  for (const r of Object.keys(cur)) next[r] = Math.max(0, cur[r] + PLACE_RACE_CHANGE_DELTA_IN_HOUR * (optimal[r] || 0));
  const norm = Object.values(next).reduce((s, v) => s + v, 0) || 1;
  for (const r of Object.keys(next)) { next[r] = Math.round(next[r] / norm * 1e5) / 1e5; if (next[r] < 1e-4) delete next[r]; }
  (w.races ??= {})[id] = next;
}
/** «расовая дискриминация»: the official people is not the largest one */
export function raceDiscrimination(id: number): number {
  const races = placeDemographics(id), off = PLACES[id]?.race;
  const dom = dominantRace(races);
  if (!off || !dom || dom === off) return 0;
  return PLACE_STABILITY_PENALTY_FOR_RACES * ((races[dom] || 0) - (races[off] || 0));
}

/** «межрасовая напряжённость»: peoples in open conflict living in one city (api/_lib/race_relations.ts) */
export const cityRaceTension = (id: number): number => raceTension(placeDemographics(id));

// ---------- effects of laws on a city (places/objects.py _effects_generator) ----------
/** src: where production comes from or goes to (spec 2026-12-09, section 4): local production, import, export,
 *  upkeep of infrastructure, or tax (a tax brings money, never the missing goods themselves) */
export type SupplySource = "local" | "import" | "export" | "consumption" | "upkeep" | "tax";
export interface CityEffect { name: string; attr: string; value: number; src?: SupplySource }
const manhattan = (a: number, b: number) => Math.abs(PLACES[a].x - PLACES[b].x) + Math.abs(PLACES[a].y - PLACES[b].y);
/** exchanges of a city, resources from its side: [given, received, the other city or null] */
export function exchangesFor(w: CityState, id: number): [string, string, number | null, Exchange][] {
  const res: [string, string, number | null, Exchange][] = [];
  for (const e of w.exchanges ?? []) {
    if (e.a === id) res.push([e.r1, e.r2, e.b, e]);
    else if (e.b === id) res.push([e.r2, e.r1, e.a, e]);
  }
  return res;
}
/** the hourly contract check (supply.ts) stopped this direction of a contract: no road, or the supplier has nothing */
const stopped = (w: CityState, bill: number, supplierIsA: boolean) =>
  (w as { contracts?: Record<string, { ok: boolean }> }).contracts?.[`${bill}:${supplierIsA ? "ab" : "ba"}`]?.ok === false;
export function cityEffects(w: CityState, id: number): CityEffect[] {
  const eff: CityEffect[] = [];
  for (const [give, get, other, e] of exchangesFor(w, id)) {
    const g = RESOURCES[give], r = RESOURCES[get];
    const name = other !== null ? PLACES[other]?.name ?? "?" : g.attr ? RESOURCES[get].name : g.name;
    // a conversion pays with a tax; an exchange sends goods away (export) and brings others in (import)
    const giveSrc: SupplySource = other === null ? "tax" : "export", getSrc: SupplySource = other === null ? "tax" : "import";
    // a stopped delivery stops only that direction: what does not leave the supplier does not reach the buyer
    const giveStopped = other !== null && stopped(w, e.bill, e.a === id), getStopped = other !== null && stopped(w, e.bill, e.a !== id);
    if (g?.attr && !giveStopped) eff.push({ name: other !== null ? name : r.name, attr: g.attr, value: -g.amount * g.direction, src: g.attr === "PRODUCTION" ? giveSrc : undefined });
    if (r?.attr && !getStopped) eff.push({ name: other !== null ? name : g.name, attr: r.attr, value: r.amount * r.direction, src: r.attr === "PRODUCTION" ? getSrc : undefined });
    // only the second city pays for the caravans
    if (other !== null && e.b === id) eff.push({ name: `поддержка караванов в ${PLACES[other]?.forms[0] ?? "?"}`, attr: "PRODUCTION", value: -manhattan(id, other) * RESOURCE_EXCHANGE_COST_PER_CELL, src: "upkeep" });
  }
  for (const q of PLACES[id].persons) {
    const b = w.buildings?.[q];
    if (!b) continue;
    const who = `Мастер ${PERSONS[q].name[0]}`;
    eff.push({ name: `стабилизация «${b.name}» (${who})`, attr: "PRODUCTION", value: -(C.CELL_STABILIZATION_PRICE ?? 10), src: "upkeep" });
    eff.push({ name: `ремонт «${b.name}» (${who})`, attr: "PRODUCTION", value: -PLACE_GOODS_FOR_BUILDING_SUPPORT, src: "upkeep" });
  }
  return eff;
}
export const taxBorder = (w: CityState, id: number) => w.taxBorder?.[id] ?? 1;
/** power bonus of a Master's quests: a building doubles it */
export const personPowerBonus = (w: CityState, personId: number) => (w.buildings?.[personId] ? MODIFIER_PERSON_BUILDING : 0);
/** persons/logic.py: partners get +10% of a Master's power, concurrents −10% */
export function socialImpacts(w: CityState, personId: number, amount: number): [number, number][] {
  const res: [number, number][] = [];
  for (const t of w.social ?? []) {
    const other = t.a === personId ? t.b : t.b === personId ? t.a : -1;
    if (other < 0 || !PERSONS[other]) continue;
    res.push([other, (t.type === "PARTNER" ? 1 : -1) * amount * SOCIAL_POWER_MODIFIER]);
  }
  return res;
}
export const tiesOf = (w: CityState, personId: number) => (w.social ?? []).filter((t) => t.a === personId || t.b === personId);
export const tieBetween = (w: CityState, a: number, b: number) => (w.social ?? []).find((t) => (t.a === a && t.b === b) || (t.a === b && t.b === a));
/** free cells for a building near a city (places_logic.get_available_positions): within BUILDING_POSITION_RADIUS,
 *  not a city, not another building */
export function buildingPositions(w: CityState, placeId: number, ok: (x: number, y: number) => boolean): [number, number][] {
  const p = PLACES[placeId], res: [number, number][] = [];
  const taken = new Set([...Object.values(w.buildings ?? {}).map((b) => `${b.x},${b.y}`), ...PLACES.map((c) => `${c.x},${c.y}`)]);
  for (let y = p.y - BUILDING_POSITION_RADIUS; y <= p.y + BUILDING_POSITION_RADIUS; y++)
    for (let x = p.x - BUILDING_POSITION_RADIUS; x <= p.x + BUILDING_POSITION_RADIUS; x++)
      if (!taken.has(`${x},${y}`) && ok(x, y)) res.push([x, y]);
  return res;
}
export const buildingAt = (w: CityState, x: number, y: number) => {
  const e = Object.entries(w.buildings ?? {}).find(([, b]) => b.x === x && b.y === y);
  return e ? { person: Number(e[0]), ...e[1] } : undefined;
};
export const exchangesCount = (w: CityState, id: number) => exchangesFor(w, id).length;
export { PLACE_MAX_BILLS_NUMBER };
