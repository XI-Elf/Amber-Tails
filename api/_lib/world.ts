// Amber Tails — the shared world: cities (places), Masters (persons), roads and the map.
// Ported from The Tale (https://github.com/the-tale), BSD-3-Clause — see NOTICE.md and docs/THE_TALE_PORT.md:
//   game/places/objects.py (city effects), game/places/modifiers.py (specializations), game/persons/objects.py and
//   economic.xls (Masters' effects), game/map/storage (cell safety/transport), game/politic_power (power fractions).
// The map itself is generated offline by scripts/generate_landscape.py into world_data.ts.
import { CITY_KEPT_FROM, CITY_LAYOUT, ECONOMIC, LEGACY_NAMES, MAP_H, OLD_PERSON_TO_NEW, OLD_PLACE_TO_NEW, MAP_W, PERSONS, PLACES, REGIONS, RIVERS, ROADS, TERRAIN, TERRAINS, WORLD_BALANCE as C, type PersonDef, type PlaceDef, type RegionDef } from "./world_data.js";
import {
  baseTerrain, cellAt, cellIndex, DEV_DECAY_PER_HOUR, DEV_GROW_PER_HOUR, devTargets, hexDist, knownAtStart,
  hexNeighbors, madeTerrain, nextFrontier, planPath, stepHex, TERRAIN_FX, TERRAIN_NAMES, type Developer,
  EXPEDITION_MAX_CELLS, EXPEDITION_REACH, hexLine, hexTitle, nearestKnown, TERRAIN_DESC,
} from "./landscape.js";
import {
  applyCityOverrides, buildingAt, dropRetiredPeoples, cityEffects, exchangesFor, optimalRaces, tiesOf, conversionName, CONVERSIONS, RESOURCES, personPowerBonus, raceDiscrimination, cityRaceTension, renamedPlace, socialImpacts, stepRaces, taxBorder,
  MAX_PRODUCTION_FROM_TAX, type CityState, type SupplySource,
} from "./cities.js";
import { applyPolitics, emissaryShare, politicsHour, type PoliticsAction, type PoliticsState } from "./politics.js";
import {
  announcePolicy, applyAssist, casesHour, proposeEffect, remember, voteCase, type AssistAction, type PolicyEffect, type PolicyState,
} from "./city_policy.js";
import { checkContracts, goodsHour, selfSufficient, supplyQuest, supplyStopped, type SupplyState } from "./supply.js";
import { addContribution, applyGuildQuest, applyRepSnapshot } from "./reputation.js";
import { RACE_RULES_CONFIG as RC, type CaseOutcome } from "./race_config.js";
export { CITY_LAYOUT, MAP_H, MAP_W, OLD_PERSON_TO_NEW, OLD_PLACE_TO_NEW, PERSONS, PLACES, REGIONS, RIVERS, ROADS, TERRAIN, TERRAINS, TERRAIN_NAMES, type PersonDef, type PlaceDef, type RegionDef };

// ---------- mutable world state (shared by all heroes; persisted from stage 2) ----------
export interface WorldState extends PoliticsState, CityState, PolicyState, SupplyState {
  v: 1;
  /** layout of cities the ids refer to (CITY_LAYOUT); rows of the 16-city world (absent) are moved over by upgradeWorld */
  cities?: number;
  /** political power of persons and places from all heroes (The Tale: outer circle, «от народа») */
  personPower: Record<number, number>;
  placePower: Record<number, number>;
  /** power from the inner circle (The Tale: «от ближнего круга»): heroes who have the Master in their preferences
   *  (friend/enemy) or the city as their home. A Master's share is the mean of his inner and outer shares. */
  personInner?: Record<number, number>;
  placeInner?: Record<number, number>;
  /** city size and goods (economy), stability effects with expiry */
  size: Record<number, number>;
  goods: Record<number, number>;
  effects: { place: number; attr: string; value: number; until: number; name: string }[];
  /** chosen specialization of a city (The Tale: chosen by a law); null = automatic */
  modifier: Record<number, string | null>;
  updatedAt: number;
  // ---- living landscape (added later: rows saved before it get these filled in by upgradeWorld) ----
  /** development of land cells by cities, cell index -> 1..100 (absent = wild) */
  land?: Record<number, number>;
  /** cells opened by heroes beyond the starting Ledge (cell indices, in order of discovery) */
  known?: number[];
  /** legacy exploration points, retained so old saved worlds can still be read */
  explore?: Record<number, number>;
  /** UTC Monday week of the last automatic frontier decision */
  frontierWeek?: number;
  /** roads between cities as hex paths (letters, see landscape.ts); can be re-planned and rebuilt */
  roads?: { a: number; b: number; path: string }[];
  /** largest size each city has ever reached (for the chronicle) */
  peak?: Record<number, number>;
  /** what the world remembers about single hexes: who discovered them and when, names and legends from the Book of Fates */
  cells?: Record<number, CellRecord>;
  /** chronicle of the world: discoveries, new roads, cities growing (newest last) */
  events?: { t: number; text: string }[];
}

export function initialWorld(now = 0): WorldState {
  const w: WorldState = { v: 1, cities: CITY_LAYOUT, personPower: {}, placePower: {}, size: {}, goods: {}, effects: [], modifier: {}, updatedAt: now };
  for (const p of PLACES) { w.size[p.id] = p.size; w.goods[p.id] = Math.round(C.PLACE_GOODS_TO_LEVEL / 2); w.placePower[p.id] = 0; w.modifier[p.id] = null; }
  for (const p of PERSONS) w.personPower[p.id] = 0;
  return w;
}
let current: WorldState = initialWorld();
/** The server sets the loaded shared state before simulating heroes. */
export function setWorld(w: WorldState) { current = w; upgradeWorld(w); applyCityOverrides(w); invalidate(); }
/** Re-read the city changes of the Book of Fates (names, Masters moving, peoples) after a law changed them. */
export function refreshCities(w: WorldState) { applyCityOverrides(w); if (w === current) invalidate(); }
function invalidate() { cache.clear(); baseCache.clear(); ownersCache = null; landCache = null; roadCache = null; routeCache.clear(); }
export function getWorld() { return current; }

// ---------- lookups ----------
export const placeById = (id: number | undefined): PlaceDef | undefined => (id === undefined ? undefined : PLACES[id]);
/** by current name, or by an old name from before the landscape change (saved heroes keep those) */
export const placeByName = (name: string): PlaceDef | undefined =>
  PLACES.find((p) => p.name === name) ?? (LEGACY_NAMES[name] !== undefined ? PLACES[LEGACY_NAMES[name]] : undefined) ??
  (renamedPlace(name) !== undefined ? PLACES[renamedPlace(name)!] : undefined);
export const personById = (id: number | undefined): PersonDef | undefined => (id === undefined ? undefined : PERSONS[id]);
/** the largest people of a city */
export const placeRace = (id: number) => PLACES[id]?.race;
/** shares of the peoples living in a city (sum 1) */
export const placeRaces = (id: number): Record<string, number> => PLACES[id]?.races ?? (PLACES[id] ? { [PLACES[id].race]: 1 } : {});
export const personsOf = (placeId: number) => PLACES[placeId].persons.map((i) => PERSONS[i]);
/** genitive / prepositional form of a city name: 0 — им., 1 — род., 2 — предл. */
export const placeForm = (id: number, f: 0 | 1 | 2) => PLACES[id].forms[f] || PLACES[id].name;
/** City a hero belongs to right now: where he is, or where he walked out of. */
export function heroPlace(h: { placeId?: number; town?: string }): PlaceDef {
  return placeById(h.placeId) ?? (h.town ? placeByName(h.town) : undefined) ?? PLACES[0];
}
export function randomPlace(rnd = Math.random): PlaceDef {
  const total = PLACES.reduce((s, p) => s + p.size, 0);
  let r = rnd() * total;
  for (const p of PLACES) { r -= p.size; if (r <= 0) return p; }
  return PLACES[0];
}

export const PROFESSIONS: Record<string, [string, string]> = {
  BLACKSMITH: ["кузнец", "кузнец"], FISHERMAN: ["рыбак", "рыбачка"], TAILOR: ["портной", "портная"], CARPENTER: ["плотник", "плотник"],
  HUNTER: ["охотник", "охотница"], WARDEN: ["стражник", "стражница"], MERCHANT: ["торговец", "торговка"], INNKEEPER: ["трактирщик", "трактирщица"],
  ROGUE: ["вор", "воровка"], FARMER: ["фермер", "фермерша"], MINER: ["шахтёр", "шахтёрка"], PRIEST: ["священник", "священница"],
  PHYSICIAN: ["лекарь", "лекарь"], ALCHEMIST: ["алхимик", "алхимик"], EXECUTIONER: ["палач", "палач"], MAGICIAN: ["волшебник", "волшебница"],
  USURER: ["ростовщик", "ростовщица"], CLERK: ["писарь", "писарь"], MAGOMECHANIC: ["магомеханик", "магомеханик"], BARD: ["бард", "бардесса"],
  TAMER: ["дрессировщик", "дрессировщица"], HERDSMAN: ["скотовод", "скотовод"],
};
export const professionName = (p: PersonDef) => PROFESSIONS[p.type]?.[p.gender === "f" ? 1 : 0] ?? p.type;

// ---------- city specializations (game/places/modifiers.py) ----------
export interface ModifierDef { name: string; effects: [string, number][]; desc: string }
export const MODIFIERS: Record<string, ModifierDef> = {
  TRADE_CENTER: { name: "Торговый центр", effects: [["SELL_PRICE", 0.15], ["BUY_PRICE", -0.15], ["FREEDOM", 0.1], ["CULTURE", 0.4]],
    desc: "В городе идёт оживлённая торговля, поэтому герои всегда могут найти выгодную цену для продажи своих трофеев или покупки артефактов. Благодаря множеству меценатов в городе увеличиваются свобода и культура." },
  CRAFT_CENTER: { name: "Город ремёсел", effects: [["PRODUCTION", C.PLACE_GOODS_BONUS * 2]],
    desc: "Большое количество мастеров, трудящихся в городе, увеличивает уровень производства." },
  FORT: { name: "Форт", effects: [["SAFETY", 0.05]], desc: "Постоянное присутствие военных делает окрестности города безопаснее для путешествий." },
  POLITICAL_CENTER: { name: "Политический центр", effects: [["STABILITY", C.PLACE_STABILITY_UNIT], ["POLITIC_RADIUS", 3], ["FREEDOM", 0.25]],
    desc: "Активная политическая жизнь приводит к тому, что в городе увеличивается уровень свободы. Также увеличивается радиус влияния города и его стабильность." },
  POLIC: { name: "Полис", effects: [["CULTURE", 1.0], ["FREEDOM", 0.2]],
    desc: "Самостоятельная политика города вместе с большими свободами граждан способствует увеличению свободы и значительному увеличению культуры." },
  RESORT: { name: "Курорт", effects: [["HERO_REGEN_CHANCE", 1.0], ["COMPANION_REGEN_CHANCE", 1.0], ["SAFETY", 0.02], ["FREEDOM", 0.1]],
    desc: "Город прославлен своими здравницами и особой атмосферой, в которой раны затягиваются особенно быстро. При посещении города герои полностью восстанавливают своё здоровье. Спутники также восстанавливают немного здоровья." },
  TRANSPORT_NODE: { name: "Транспортный узел", effects: [["TRANSPORT", 0.2]],
    desc: "Хорошие дороги и обилие гостиниц делают путешествие по дорогам в окрестностях города быстрым и комфортным." },
  OUTLAWS: { name: "Вольница", effects: [["EXPERIENCE_BONUS", 0.25], ["FREEDOM", 0.35], ["SAFETY", -0.1]],
    desc: "Город облюбован всевозможными авантюристами, бунтарями, беглыми преступниками и просто свободолюбивыми людьми. Любое задание, связанное с этим городом, принесёт дополнительный опыт герою. Также в городе увеличен уровень свободы и уменьшен уровень безопасности." },
  HOLY_CITY: { name: "Святой город", effects: [["RESET_RELIGION_CEREMONY_TIMEOUT_CHANCE", 1.0], ["PRODUCTION", -C.PLACE_GOODS_BONUS / 2], ["TRANSPORT", 0.1], ["FREEDOM", -0.25]],
    desc: "Город является средоточием религиозной жизни. Обилие паломников способствует развитию транспортной системы города, но излишняя религиозность жителей отрицательно сказывается на производстве и свободе. При посещении города герой постарается провести обряд в честь Янтарного духа." },
  NONE: { name: "Обычный город", effects: [], desc: "Город без особых свойств." },
};
export const SPECIALIZATIONS = Object.keys(MODIFIERS).filter((k) => k !== "NONE");

export const ATTRIBUTE_NAMES: Record<string, string> = {
  SIZE: "размер", PRODUCTION: "производство", GOODS: "товары", SAFETY: "безопасность", TRANSPORT: "транспорт", FREEDOM: "свобода",
  TAX: "пошлина", STABILITY: "стабильность", CULTURE: "культура", EXPERIENCE_BONUS: "бонус к опыту", BUY_PRICE: "цена покупки",
  SELL_PRICE: "цена продажи", HERO_REGEN_CHANCE: "лечение героя", COMPANION_REGEN_CHANCE: "лечение спутника",
  RESET_RELIGION_CEREMONY_TIMEOUT_CHANCE: "обряд в честь Янтарного духа", POLITIC_RADIUS: "радиус владений", TERRAIN_RADIUS: "радиус изменений",
  POLITIC_POWER_BONUS: "бонус к влиянию",
};

// ---------- power fractions (game/politic_power/logic.py) ----------
export function powerFractions(powers: Record<number, number>): Record<number, number> {
  const ids = Object.keys(powers).map(Number);
  const min = Math.min(0, ...ids.map((i) => powers[i]));
  const total = ids.reduce((s, i) => s + powers[i] - min, 0);
  const res: Record<number, number> = {};
  for (const i of ids) res[i] = total === 0 ? 1 / ids.length : (powers[i] - min) / total;
  return res;
}
/** storage.py PersonsPowerStorage: total fraction = (inner fraction + outer fraction) / 2 among the Masters of the city */
export function personFraction(personId: number, w = current): number {
  const p = PERSONS[personId];
  const outer: Record<number, number> = {}, inner: Record<number, number> = {};
  for (const i of PLACES[p.place].persons) { outer[i] = w.personPower[i] || 0; inner[i] = w.personInner?.[i] || 0; }
  return (powerFractions(outer)[personId] + powerFractions(inner)[personId]) / 2;
}

// ---------- city attributes = sum of effects (game/places/objects.py: _effects_generator) ----------
export interface Effect { name: string; attr: string; value: number; src?: SupplySource }
/** Supply of a city per hour (owner's rules 2026-12-09): local production, actual imports and exports, consumption,
 *  upkeep of infrastructure, tax (money, not goods) and the goods reserve (apart from the stock for growth). */
export interface Supply {
  local: number; imports: number; exports: number; consumption: number; upkeep: number; tax: number;
  /** goods reserve, and the stock for growth (they are different things) */
  reserve: number; growthStock: number;
  /** consumption + upkeep (positive) */
  needs: number;
  /** game hours in a row local production covered the needs */
  selfHours: number;
  /** level >= 4, 48 hours of local cover in a row and a reserve for 48 more (race_config.ts) */
  selfSufficient: boolean;
  /** contract directions into this city that are stopped right now ("bill:ab") */
  stopped: string[];
}
export interface PlaceInfo {
  id: number; size: number; goods: number; modifier: string; modifierPoints: Record<string, number>;
  attrs: Record<string, number>; effects: Effect[]; supply: Supply;
}
const BEST: Record<string, number> = {
  PRODUCTION: C.PLACE_GOODS_FROM_BEST_PERSON, FREEDOM: C.PLACE_FREEDOM_FROM_BEST_PERSON, SAFETY: C.PLACE_SAFETY_FROM_BEST_PERSON,
  TRANSPORT: C.PLACE_TRANSPORT_FROM_BEST_PERSON, CULTURE: C.PLACE_CULTURE_FROM_BEST_PERSON, STABILITY: C.PLACE_STABILITY_FROM_BEST_PERSON,
};
const MAX_RAW_ECONOMIC = 3.0;
const specModifier = (size: number) => (Math.log2(size) + 1) / 1.7; // balance/formulas.place_specialization_modifier
const MAX_SPEC_POINTS = C.PLACE_TYPE_NECESSARY_BORDER / (2 * 3 * 0.3 * specModifier(10));

const cache = new Map<number, PlaceInfo>();
const baseCache = new Map<number, { eff: Effect[]; points: Record<string, number>; modifier: string; modActive: boolean; size: number }>();
/** Orders -2..2 of The Tale effects: specialization, stability, safety/transport/freedom/culture, radii. */
function baseInfo(id: number, w: WorldState) {
  if (w === current && baseCache.has(id)) return baseCache.get(id)!;
  const place = PLACES[id];
  const size = w.size[id] ?? place.size;
  const persons = personsOf(id);
  const eff: Effect[] = [];
  const add = (name: string, attr: string, value: number) => { if (value) eff.push({ name, attr, value }); };
  const sum = (attr: string) => eff.filter((e) => e.attr === attr).reduce((s, e) => s + e.value, 0);

  // order -2: specialization points from Masters
  const mult = specModifier(size);
  const points: Record<string, number> = {};
  for (const s of SPECIALIZATIONS) points[s] = 0;
  for (const p of persons) {
    const frac = personFraction(p.id, w);
    for (const s of SPECIALIZATIONS) points[s] += MAX_SPEC_POINTS * (ECONOMIC.PROFESSION_TO_SPECIALIZATIONS[p.type]?.[s] || 0) * frac * mult;
  }
  let modifier = w.modifier[id] ?? null;
  if (!modifier) {
    const best = SPECIALIZATIONS.reduce((a, b) => (points[b] > points[a] ? b : a));
    modifier = points[best] >= C.PLACE_TYPE_NECESSARY_BORDER ? best : "NONE";
  }
  const modActive = modifier !== "NONE" && points[modifier] >= C.PLACE_TYPE_ENOUGH_BORDER;

  // order 0: stability
  add("город", "STABILITY", C.PLACE_BASE_STABILITY);
  const maxPersons = C.PLACE_MAX_PERSONS[size];
  if (persons.length > maxPersons) add(`избыток Мастеров (${persons.length - maxPersons})`, "STABILITY", C.PLACE_STABILITY_PENALTY_FOR_MASTER * (persons.length - maxPersons));
  for (const p of persons) add(`Мастер ${p.name[0]}`, "STABILITY", ECONOMIC.PROFESSION_TO_ECONOMIC[p.type].STABILITY / MAX_RAW_ECONOMIC * BEST.STABILITY);
  if (modifier !== "NONE") {
    if (modActive) for (const [a, v] of MODIFIERS[modifier].effects) if (a === "STABILITY") add(MODIFIERS[modifier].name, a, v);
    if (points[modifier] < C.PLACE_TYPE_ENOUGH_BORDER)
      add("Несоответствие специализации", "STABILITY", C.PLACE_STABILITY_PENALTY_FOR_SPECIALIZATION * (C.PLACE_TYPE_ENOUGH_BORDER - points[modifier]) / C.PLACE_TYPE_ENOUGH_BORDER);
  }
  add("расовая дискриминация", "STABILITY", raceDiscrimination(id));
  add("межрасовая напряжённость", "STABILITY", cityRaceTension(id));
  for (const e of w.effects) if (e.place === id && e.attr === "STABILITY" && e.until > w.updatedAt) add(e.name, "STABILITY", e.value);
  const st0 = sum("STABILITY");
  if (st0 < C.PLACE_MIN_STABILITY) add("Серый Орден", "STABILITY", C.PLACE_MIN_STABILITY - st0);
  if (st0 > 1) add("демоны", "STABILITY", 1 - st0);
  const unstable = 1 - sum("STABILITY");

  // order 1: everything else
  for (const p of persons) for (const a of ["SAFETY", "TRANSPORT", "FREEDOM", "CULTURE"])
    add(`Мастер ${p.name[0]}`, a, ECONOMIC.PROFESSION_TO_ECONOMIC[p.type][a] / MAX_RAW_ECONOMIC * BEST[a]);
  if (modActive) for (const [a, v] of MODIFIERS[modifier].effects) if (a !== "STABILITY" && a !== "PRODUCTION") add(MODIFIERS[modifier].name, a, v);
  add("стабильность", "SAFETY", unstable * C.PLACE_STABILITY_MAX_SAFETY_PENALTY);
  add("трафик", "TRANSPORT", -C.TRANSPORT_FROM_PLACE_SIZE_PENALTY * size);
  add("стабильность", "TRANSPORT", unstable * C.PLACE_STABILITY_MAX_TRANSPORT_PENALTY);
  add("стабильность", "FREEDOM", unstable * C.PLACE_STABILITY_MAX_FREEDOM_PENALTY);
  add("город", "CULTURE", 1.0);
  add("стабильность", "CULTURE", unstable * C.PLACE_STABILITY_MAX_CULTURE_PENALTY);
  for (const e of w.effects) if (e.place === id && e.attr !== "STABILITY" && e.until > w.updatedAt) add(e.name, e.attr, e.value);
  // laws of the Book of Fates: resource exchanges and conversions (production and tax come later, in order 3)
  for (const e of cityEffects(w, id)) if (e.attr !== "PRODUCTION" && e.attr !== "TAX") add(e.name, e.attr, e.value);
  const culture = sum("CULTURE");
  if (culture < C.PLACE_MIN_CULTURE) add("бродячие артисты", "CULTURE", C.PLACE_MIN_CULTURE - culture);
  add("Свобода", "POLITIC_POWER_BONUS", powerModifierFromFreedom(sum("FREEDOM")));

  // order 2: radii
  add("размер города", "POLITIC_RADIUS", size * 0.625);
  add("культура", "POLITIC_RADIUS", size * sum("CULTURE") * 0.625);
  add("размер города", "TERRAIN_RADIUS", size * 0.5);
  add("культура", "TERRAIN_RADIUS", size * sum("CULTURE") * 0.5);
  const res = { eff, points, modifier, modActive, size };
  if (w === current) baseCache.set(id, res);
  return res;
}
const EXPECTED_PLACE_FREEDOM_MAXIMUM = 1.0, MODIFIER_PLACE_FREEDOM = 1.5; // tt_logic/politic_power/constants.py
/** tt_logic/politic_power/formulas.py: power_modifier_from_freedom */
function powerModifierFromFreedom(freedom: number) { return freedom / EXPECTED_PLACE_FREEDOM_MAXIMUM * MODIFIER_PLACE_FREEDOM; }

/** Owner of each map cell: the nearest city whose politic radius reaches it (The Tale: places' areas). */
let ownersCache: { w: WorldState; owners: number[][] } | null = null;
export function cellOwners(w = current): number[][] {
  if (ownersCache && ownersCache.w === w) return ownersCache.owners;
  const radius = PLACES.map((p) => baseInfo(p.id, w).eff.filter((e) => e.attr === "POLITIC_RADIUS").reduce((s, e) => s + e.value, 0));
  const owners: number[][] = [];
  for (let y = 0; y < MAP_H; y++) {
    const row: number[] = [];
    for (let x = 0; x < MAP_W; x++) {
      let best = -1, bd = Infinity;
      if (!isKnown(cellIndex(x, y), w)) { row.push(-1); continue; }
      for (const p of PLACES) {
        const d = hexDist(p.x, p.y, x, y);
        if (d <= Math.max(1, radius[p.id]) && d - radius[p.id] * 0.1 < bd) { bd = d - radius[p.id] * 0.1; best = p.id; }
      }
      row.push(baseTerrain(x, y) === "STORM" ? -1 : best); // nobody holds the storm wall
    }
    owners.push(row);
  }
  ownersCache = { w, owners };
  return owners;
}

export function placeInfo(id: number, w = current): PlaceInfo {
  if (w === current && cache.has(id)) return cache.get(id)!;
  const { eff: base, points, modifier, modActive, size } = baseInfo(id, w);
  const eff = [...base];
  const add = (name: string, attr: string, value: number, src?: SupplySource) => { if (value) eff.push(src ? { name, attr, value, src } : { name, attr, value }); };
  const sum = (attr: string) => eff.filter((e) => e.attr === attr).reduce((s, e) => s + e.value, 0);
  const unstable = 1 - sum("STABILITY");

  // order 3: production and tax
  const econ = economicLevel(id, w);
  add("экономика", "PRODUCTION", 0.33 * econ * C.PLACE_GOODS_BONUS);
  add("торговля", "PRODUCTION", 0.33 * econ * C.PLACE_GOODS_BONUS);
  const area = cellOwners(w).reduce((s, row) => s + row.filter((o) => o === id).length, 0);
  add("владения", "PRODUCTION", 0.34 * ((Math.sqrt(Math.max(1, area)) - 1) / 2) * 2 * C.PLACE_GOODS_BONUS / 10);
  add("потребление", "PRODUCTION", -size * C.PLACE_GOODS_BONUS, "consumption");
  add("стабильность", "PRODUCTION", unstable * C.PLACE_STABILITY_MAX_PRODUCTION_PENALTY);
  add("стабилизация ландшафта города", "PRODUCTION", -C.CELL_STABILIZATION_PRICE, "upkeep");
  for (const r of ROADS) if (r.a === id || r.b === id)
    add(`стабилизация дороги в ${placeForm(r.a === id ? r.b : r.a, 0)}`, "PRODUCTION", -roadSupport(r.length) / 2, "upkeep");
  for (const p of personsOf(id)) add(`Мастер ${p.name[0]}`, "PRODUCTION", ECONOMIC.PROFESSION_TO_ECONOMIC[p.type].PRODUCTION / MAX_RAW_ECONOMIC * BEST.PRODUCTION);
  if (modActive) for (const [a, v] of MODIFIERS[modifier].effects) if (a === "PRODUCTION") add(MODIFIERS[modifier].name, a, v);
  for (const e of cityEffects(w, id)) if (e.attr === "PRODUCTION" || e.attr === "TAX") add(e.name, e.attr, e.value, e.src);
  let production = sum("PRODUCTION");
  const goods = w.goods[id] ?? 0;
  // places/objects.py: a city keeps up its size with a tax (TAX_SIZE_BORDER, set by the Book of Fates)
  const border = taxBorder(w, id);
  if ((size === border && goods + production <= 0) || size < border) {
    const compensation = size < border ? MAX_PRODUCTION_FROM_TAX : Math.min(MAX_PRODUCTION_FROM_TAX, Math.abs(production));
    production += compensation;
    add("стабилизация производства пошлиной", "PRODUCTION", compensation, "tax");
    add("стабилизация производства пошлиной", "TAX", Math.min(1, C.PLACE_TAX_PER_ONE_GOODS * compensation));
  }
  if (size === 1 && production < 0 && goods <= 0) {
    add("компенсация потерь пошлиной", "PRODUCTION", -production, "tax");
    add("компенсация потерь пошлиной", "TAX", Math.min(1, C.PLACE_TAX_PER_ONE_GOODS * Math.abs(production)));
  }

  const attrs: Record<string, number> = { SIZE: size, GOODS: goods, AREA: area };
  for (const e of eff) attrs[e.attr] = (attrs[e.attr] || 0) + e.value;
  for (const a of Object.keys(ATTRIBUTE_NAMES)) attrs[a] ??= 0;
  for (const s of SPECIALIZATIONS) attrs["MODIFIER_" + s] = points[s];
  const info: PlaceInfo = { id, size, goods, modifier: modActive ? modifier : "NONE", modifierPoints: points, attrs, effects: eff, supply: supplyOf(w, id, eff, size, goods) };
  if (w === current) cache.set(id, info);
  return info;
}
export const placeAttr = (id: number, attr: string) => placeInfo(id).attrs[attr] || 0;
/** Split the production of a city by source. A tax compensation is money and never counts as local goods. */
function supplyOf(w: WorldState, id: number, eff: Effect[], size: number, goods: number): Supply {
  const s = { local: 0, imports: 0, exports: 0, consumption: 0, upkeep: 0, tax: 0 };
  for (const e of eff) {
    if (e.attr !== "PRODUCTION") continue;
    const k = e.src === "import" ? "imports" : e.src === "export" ? "exports" : e.src ?? "local";
    s[k as keyof typeof s] += e.value;
  }
  const needs = -(s.consumption + s.upkeep);
  const r = (v: number) => Math.round(v * 100) / 100;
  const stopped = (w.exchanges ?? []).filter((e) => e.b !== null && (e.a === id || e.b === id))
    .map((e) => ({ bill: e.bill, supplierIsA: e.b === id })).filter((x) => supplyStopped(w, x.bill, x.supplierIsA))
    .map((x) => `${x.bill}:${x.supplierIsA ? "ab" : "ba"}`);
  return { local: r(s.local), imports: r(s.imports), exports: r(s.exports), consumption: r(s.consumption), upkeep: r(s.upkeep), tax: r(s.tax),
    reserve: r(w.reserve?.[id] ?? 0), growthStock: goods, needs: r(needs), selfHours: w.selfHours?.[id] ?? 0,
    selfSufficient: selfSufficient(w, id, size, needs), stopped };
}
function roadSupport(length: number) {
  const m = (C.ROAD_LENGTH_PRICE_MULTIPLIER as [number, number][]).find(([l]) => length <= l)?.[1] ?? 2;
  return C.CELL_STABILIZATION_PRICE * length * m / 4;
}
/** Economic level 1..PLACE_MAX_ECONOMIC by rank of size and power (The Tale: by quest power and money over 6 weeks). */
function economicLevel(id: number, w: WorldState) {
  const score = (i: number) => (w.size[i] ?? PLACES[i].size) * 1000 + (w.placePower[i] || 0);
  const sorted = PLACES.map((p) => p.id).sort((a, b) => score(a) - score(b));
  return 1 + Math.round((sorted.indexOf(id) / Math.max(1, PLACES.length - 1)) * (C.PLACE_MAX_ECONOMIC - 1));
}

// ---------- map cells: safety and transport (game/map/storage) ----------
function dominantPlace(x: number, y: number): PlaceDef | undefined {
  const o = cellOwners()[y]?.[x];
  return o === undefined || o < 0 ? undefined : PLACES[o];
}
let roadCache: { w: WorldState; cells: Set<number> } | null = null;
function roadCellSet(w = current): Set<number> {
  if (roadCache && roadCache.w === w) return roadCache.cells;
  const cells = new Set<number>();
  for (const r of currentRoads(w)) for (const [x, y] of roadCells(r, true)) cells.add(cellIndex(x, y));
  roadCache = { w, cells };
  return cells;
}
/** probability that nothing attacks the hero in a cell per turn */
export function cellSafety(x: number, y: number) {
  const dom = dominantPlace(x, y);
  let s = 1 - C.BATTLES_PER_TURN;
  if (!dom) s -= C.WHILD_BATTLES_PER_TURN_BONUS ?? 0.05;
  else {
    const safety = placeAttr(dom.id, "SAFETY");
    s += safety;
    if (!(dom.x === x && dom.y === y)) s += C.CELL_SAFETY_NO_PATRULES * Math.abs(safety);
  }
  s += TERRAIN_FX[terrainAt(x, y)]?.[1] ?? 0;
  return Math.max(C.CELL_SAFETY_MIN, Math.min(C.CELL_SAFETY_MAX, s));
}
export function cellTransport(x: number, y: number) {
  const dom = dominantPlace(x, y);
  let t = C.CELL_TRANSPORT_BASE;
  const isCity = PLACES.some((p) => p.x === x && p.y === y);
  if (!isCity) t += C.CELL_TRANSPORT_MAGIC;
  if (!dom) t -= C.WHILD_TRANSPORT_PENALTY;
  else {
    t += placeAttr(dom.id, "TRANSPORT");
    t += isCity || roadCellSet().has(cellIndex(x, y)) ? C.CELL_TRANSPORT_HAS_MAIN_ROAD : C.CELL_TRANSPORT_HAS_OFF_ROAD;
  }
  t += TERRAIN_FX[terrainAt(x, y)]?.[0] ?? 0;
  return Math.max(C.CELL_TRANSPORT_MIN, t);
}
/** What a cell looks like now (wild terrain changed by cities, or terra incognita). */
export const terrainAt = (x: number, y: number, w = current) => landGrid(w)[y]?.[x] ?? "SKY";

// ---------- routes over roads ----------
export interface Route { from: number; to: number; cells: [number, number][]; places: number[] }
export interface Road { id: number; a: number; b: number; path: string; length: number }
/** Roads of the current world (rebuilt roads included), with ids = positions. */
export function currentRoads(w = current): Road[] {
  return (w.roads ?? ROADS).map((r, id) => ({ id, a: r.a, b: r.b, path: r.path, length: r.path.length }));
}
export function roadCells(r: { a: number; path: string }, fromA: boolean): [number, number][] {
  let x = PLACES[r.a].x, y = PLACES[r.a].y;
  const cells: [number, number][] = [[x, y]];
  for (const ch of r.path) { [x, y] = stepHex(x, y, ch); cells.push([x, y]); }
  return fromA ? cells : cells.reverse();
}
const routeCache = new Map<string, Route>();
/** Shortest path between two cities along roads (Dijkstra by road length). */
export function route(from: number, to: number): Route {
  const key = `${from}-${to}`;
  if (routeCache.has(key)) return routeCache.get(key)!;
  const roads = currentRoads();
  const dist: number[] = PLACES.map(() => Infinity), prev: (number | null)[] = PLACES.map(() => null), via: number[] = PLACES.map(() => -1);
  dist[from] = 0;
  const done = new Set<number>();
  while (done.size < PLACES.length) {
    let u = -1;
    for (let i = 0; i < PLACES.length; i++) if (!done.has(i) && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || dist[u] === Infinity) break;
    done.add(u);
    for (const r of roads) {
      const v = r.a === u ? r.b : r.b === u ? r.a : -1;
      if (v >= 0 && dist[u] + r.length < dist[v]) { dist[v] = dist[u] + r.length; prev[v] = u; via[v] = r.id; }
    }
  }
  const chain: number[] = [];
  for (let c: number | null = to; c !== null && c !== from; c = prev[c]) chain.unshift(c);
  const cells: [number, number][] = [[PLACES[from].x, PLACES[from].y]];
  let at = from;
  for (const p of chain) { const r = roads[via[p]]; cells.push(...roadCells(r, r.a === at).slice(1)); at = p; }
  const res = { from, to, cells, places: [from, ...chain] };
  routeCache.set(key, res);
  return res;
}
// ---------- how heroes travel over the land ----------
/**
 * Cost of one step off the roads by terrain (a road or a city costs ROAD_STEP whatever the land under it).
 * Heroes keep to the roads and leave them only for a real shortcut; off the roads they take easy land and go round
 * water, mountains, swamps and thickets. Terrains not listed (sky, storm, lakes, floating rocks, falls, terra incognita) can't be walked:
 * only roads and air lanes lead there.
 */
export const TRAVEL_COST: Record<string, number> = {
  HEATH: 1, FIELDS: 1, SUBURB: 0.9, CLEARING: 1.2, PUMICE: 1.5, QUARRY: 1.6, JUNKYARD: 1.6, MOORING: 1.5,
  FOREST: 2, MIST: 2, HILLS: 2.6, WRECKS: 2.6, DARK_FOREST: 3.6, SWAMP: 4.5, RIVER: 6, CLIFF: 9, MOUNTAINS: 10,
};
export const ROAD_STEP = 0.4;
const travelCache = new WeakMap<WorldState, Map<string, [number, number][] | null>>();
/** Cost of stepping into a cell for a walking hero (Infinity where they can't go). */
export function travelStep(x: number, y: number, w = current): number {
  if (roadCellSet(w).has(cellIndex(x, y)) || PLACES.some((p) => p.x === x && p.y === y)) return ROAD_STEP;
  return TRAVEL_COST[terrainAt(x, y, w)] ?? Infinity;
}
/** The easiest way between two cells for a hero (A* over travelStep), start and end included; null if there is none. */
export function travelCells(from: [number, number], to: [number, number], w = current): [number, number][] | null {
  let cache = travelCache.get(w);
  if (!cache) travelCache.set(w, (cache = new Map()));
  const key = `${from[0]},${from[1]}>${to[0]},${to[1]}`;
  if (cache.has(key)) return cache.get(key)!;
  const [sx, sy] = from, [gx, gy] = to, start = cellIndex(sx, sy), goal = cellIndex(gx, gy);
  const g = new Map<number, number>([[start, 0]]), prev = new Map<number, number>();
  const heap: [number, number][] = [[hexDist(sx, sy, gx, gy) * ROAD_STEP, start]];
  const push = (e: [number, number]) => { heap.push(e); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  let found = start === goal;
  while (heap.length && !found) {
    const [, k] = pop();
    if (k === goal) { found = true; break; }
    const x = k % MAP_W, y = Math.floor(k / MAP_W), d = g.get(k)!;
    for (const [nx, ny] of hexNeighbors(x, y)) {
      const c = travelStep(nx, ny, w);
      if (c === Infinity) continue;
      const nk = cellIndex(nx, ny), nd = d + c;
      if (nd < (g.get(nk) ?? Infinity)) { g.set(nk, nd); prev.set(nk, k); push([nd + hexDist(nx, ny, gx, gy) * ROAD_STEP, nk]); }
    }
  }
  let res: [number, number][] | null = null;
  if (found) {
    res = [];
    for (let k: number | undefined = goal; k !== undefined; k = k === start ? undefined : prev.get(k)) res.unshift([k % MAP_W, Math.floor(k / MAP_W)]);
  }
  cache.set(key, res);
  return res;
}
/** The way a hero goes from one city to another: mostly along the roads, off them where it is much easier (falls back to the roads). */
export function heroRoute(from: number, to: number, w = current): Route {
  const cells = travelCells([PLACES[from].x, PLACES[from].y], [PLACES[to].x, PLACES[to].y], w);
  if (!cells) return route(from, to);
  // the cities passed on the way, in order (the engine's guild fast transport counts legs between them)
  const places = cells.map(([x, y]) => PLACES.findIndex((p) => p.x === x && p.y === y)).filter((i) => i >= 0);
  return { from, to, cells, places };
}
/** Off-road share of a hero's route (0..1): for tests and the map. */
export function offRoadShare(r: Route, w = current): number {
  const roads = roadCellSet(w);
  const n = r.cells.filter(([x, y]) => !roads.has(cellIndex(x, y)) && !PLACES.some((p) => p.x === x && p.y === y)).length;
  return n / Math.max(1, r.cells.length);
}

/** Average travel multipliers on a route: speed (transport) and battle chance (1 - safety), both 1.0 for an average road. */
export function routeFactors(r: Route) {
  const base = cellSafety(-100, -100); // wild land
  let t = 0, d = 0;
  for (const [x, y] of r.cells) { t += cellTransport(x, y); d += 1 - cellSafety(x, y); }
  const n = Math.max(1, r.cells.length);
  return { speed: t / n, danger: d / n / C.BATTLES_PER_TURN, length: r.cells.length - 1, wild: 1 - base };
}
/** Pick a destination city for a quest: weighted by size, closer cities more likely. */
export function questDestination(from: number, rnd = Math.random): number {
  const opts = PLACES.filter((p) => p.id !== from).map((p) => ({ id: p.id, w: p.size / Math.max(3, route(from, p.id).cells.length) }));
  const total = opts.reduce((s, o) => s + o.w, 0);
  let r = rnd() * total;
  for (const o of opts) { r -= o.w; if (r <= 0) return o.id; }
  return opts[0].id;
}

// ---------- actions that change the shared world (applied by the server, see api/game.ts) ----------
export type WorldAction =
  | { kind: "power"; town?: string; placeId?: number; personId?: number; amount: number; clanId?: string | null;
      /** the Master is the hero's friend or enemy / the city is the hero's home: the power also goes to the inner circle */
      inner?: boolean; home?: boolean; level?: number; source?: "quest" | "card";
      /** quest id + side + kind: a member's contribution from this result is counted once */
      key?: string }
  | { kind: "stability"; town?: string; placeId?: number; delta: number }
  | { kind: "production"; town?: string; placeId?: number; delta: number }
  /** a political effect: a Masters' decision or a quest result that explicitly carries one (applied once by id) */
  | { kind: "policy"; id: string; effect: PolicyEffect }
  /** a hero's action for a side of a conflict, possibly tied to it (city_policy.ts decides whether it is a violation) */
  | AssistAction
  /** a player's say in an open city event */
  | { kind: "case"; op: "vote"; caseId: number; choice: CaseOutcome; voter?: string }
  /** a guild member's own personal merits, for the guild's reputation (the server adds the member key) */
  | { kind: "rep"; clanId: string; race: string; masters: Record<number, number>; races: Record<string, number>; member?: string }
  /** a result of a guild quest with the leader's people fixed when it was issued */
  | { kind: "guildrep"; clanId: string; place: number; personId?: number; dir: number; leaderRace?: string; key?: string }
  /** a successful supply quest for a city with cut imports */
  | { kind: "supply"; placeId: number; key?: string }
  | PoliticsAction;

/** Short public description of the world for the client (map page). */
export function worldSummary() {
  return PLACES.map((p) => {
    const info = placeInfo(p.id);
    return {
      id: p.id, name: p.name, x: p.x, y: p.y, race: p.race, races: placeRaces(p.id), size: info.size, modifier: info.modifier,
      desc: p.desc, taxBorder: taxBorder(current, p.id), supply: info.supply,
      exchanges: exchangesFor(current, p.id).map(([give, get, other, e]) => ({
        bill: e.bill, other, text: other === null ? `преобразование: ${conversionName(Object.keys(CONVERSIONS).find((k) => CONVERSIONS[k].from === e.r1 && CONVERSIONS[k].to === e.r2) ?? "")}`
          : `обмен с ${PLACES[other]?.forms[2] ?? "?"}: отдаёт ${RESOURCES[give]?.name}, получает ${RESOURCES[get]?.name}` })),
      modifierName: MODIFIERS[info.modifier].name,
      attrs: Object.fromEntries(Object.entries(info.attrs).map(([k, v]) => [k, Math.round(v * 1000) / 1000])),
      effects: info.effects.map((e) => ({ ...e, value: Math.round(e.value * 1000) / 1000 })),
      persons: personsOf(p.id).map((q) => ({ id: q.id, name: q.name[0], gender: q.gender, race: q.race, type: q.type, profession: professionName(q), power: Math.round(personFraction(q.id) * 1000) / 10,
        building: current.buildings?.[q.id] ? { name: current.buildings[q.id].name, x: current.buildings[q.id].x, y: current.buildings[q.id].y } : undefined,
        ties: tiesOf(current, q.id).map((t) => ({ with: t.a === q.id ? t.b : t.a, type: t.type, createdAt: t.createdAt })),
        movedAt: current.personMovedAt?.[q.id] })),
    };
  });
}

// ---------- stage 2: politics and economy over time (game/places/attributes.py sync_size, tt_logic/politic_power) ----------
export const POWER_PER_QUEST = 100; // tt_logic/politic_power/constants.py
const POWER_HISTORY_HOURS = 6 * 7 * 24; // POWER_HISTORY_WEEKS = 6
/** power fades to 1% over the history length (POWER_REDUCE_FRACTION per map sync = 1 game hour here) */
export const POWER_REDUCE_FRACTION = Math.pow(0.01, 1 / POWER_HISTORY_HOURS);
const HOUR = 3600 * 1000;
const MAX_SYNC_HOURS = 24 * 7;
const WEEK = 7 * 24 * HOUR;
/** ISO-style UTC weeks, starting on Monday. */
const frontierWeek = (at: number) => Math.floor((at + 3 * 24 * HOUR) / WEEK);
/** tt_logic/politic_power/formulas.py: base_quest_power(rung), rung = hero level */
export const baseQuestPower = (rung: number) => Math.ceil(POWER_PER_QUEST * (1 + Math.log2(Math.max(1, rung))));

/** Hourly world step: goods grow by production, cities grow or shrink, power fades, effects expire. */
export function syncWorld(w: WorldState, now: number): boolean {
  if (!w.updatedAt) { w.updatedAt = now; return true; }
  // Old worlds begin their new schedule now; no retrospective discoveries on deployment.
  const scheduleAdded = w.frontierWeek === undefined;
  w.frontierWeek ??= frontierWeek(now);
  // city policy (2026-12-09): starting markets saved once per city, one launch line; nothing done before opens a case
  const launched = announcePolicy(w, now);
  let hours = Math.floor((now - w.updatedAt) / HOUR);
  if (hours <= 0) return scheduleAdded || launched;
  if (hours > MAX_SYNC_HOURS) { w.updatedAt = now - MAX_SYNC_HOURS * HOUR; hours = MAX_SYNC_HOURS; }
  for (let i = 0; i < hours; i++) {
    // supply: every contract direction is checked (supplier has goods, a road or a detour is open), then every city
    // covers its needs from local production and actual imports, the rest from its reserve (supply.ts)
    checkContracts(w, currentRoads(w), w.updatedAt + HOUR, (id) => (w.goods[id] ?? 0) + (w.reserve?.[id] ?? 0) > 0);
    if (w === current) invalidate();
    const infos = PLACES.map((p) => placeInfo(p.id, w));
    for (const p of PLACES) {
      const sp = infos[p.id].supply;
      let size = w.size[p.id] ?? p.size;
      let goods = goodsHour(w, p.id, w.goods[p.id] ?? 0, { net: infos[p.id].attrs.PRODUCTION, tax: sp.tax, local: sp.local, needs: sp.needs, stopped: sp.stopped }, w.updatedAt + HOUR);
      if (goods >= C.PLACE_GOODS_TO_LEVEL) {
        size += 1;
        if (size <= C.PLACE_MAX_SIZE) {
          // the chronicle notes a city's new record size, not every swing of its economy
          const peak = (w.peak ??= {})[p.id] ?? p.size;
          if (size > peak) {
            w.peak[p.id] = size;
            worldEvent(w, w.updatedAt + HOUR, `Вокруг ${p.forms[1]} появились новые слободы и огороды.`);
          }
        }
        if (size <= C.PLACE_MAX_SIZE) goods = Math.floor(C.PLACE_GOODS_TO_LEVEL * C.PLACE_GOODS_AFTER_LEVEL_UP);
        else { size = C.PLACE_MAX_SIZE; goods = C.PLACE_GOODS_TO_LEVEL; }
      } else if (goods <= 0) {
        size -= 1;
        if (size > 0) goods = Math.floor(C.PLACE_GOODS_TO_LEVEL * C.PLACE_GOODS_AFTER_LEVEL_DOWN);
        else { size = 1; goods = 0; }
      }
      w.size[p.id] = size; w.goods[p.id] = Math.floor(goods);
    }
    for (const k of Object.keys(w.personPower)) w.personPower[+k] *= POWER_REDUCE_FRACTION;
    for (const k of Object.keys(w.placePower)) w.placePower[+k] *= POWER_REDUCE_FRACTION;
    for (const rec of [w.personInner, w.placeInner]) if (rec) for (const k of Object.keys(rec)) rec[+k] *= POWER_REDUCE_FRACTION;
    w.updatedAt += HOUR;
    w.effects = w.effects.filter((e) => e.until > w.updatedAt);
    politicsHour(w, w.updatedAt); // stage 3: guilds, emissaries, Book of Fates
    casesHour(w, w.updatedAt); // city events after violations, and restrictions running out
    const week = frontierWeek(w.updatedAt);
    if (week > w.frontierWeek!) {
      w.frontierWeek = week;
      openWeeklyFrontier(w, w.updatedAt);
    }
    if (w === current) invalidate();
    stepDemographics(w);
    stepLand(w);
    if (w === current) invalidate();
  }
  return true;
}

/** places/races.py: peoples of every city drift towards its Masters (weighted by power and the pressure of events). */
function stepDemographics(w: WorldState) {
  for (const p of PLACES) {
    const attrs = placeInfo(p.id, w).attrs;
    stepRaces(w, p.id, optimalRaces(p.id, (q) => personFraction(q, w), (r) => attrs[`DEMOGRAPHICS_PRESSURE_${r}`] || 0));
  }
  applyCityOverrides(w);
  if (w === current) invalidate();
}

/**
 * One record of the influence journal (The Tale: PowerImpact of tt_impacts). kind: 0 inner circle, 1 outer circle
 * («от народа»), 5 emissary power; targetType: 1 city, 2 Master, 3 emissary. The server adds who and when (see impacts.ts).
 */
export interface Impact { kind: 0 | 1 | 5; targetType: 1 | 2 | 3; target: number; amount: number; requested: number; source: string }
export const IMPACT_KIND_NAMES: Record<number, string> = { 0: "от ближнего круга", 1: "от народа", 5: "влияние эмиссара" };

/** Apply one action from a hero's outbox to the shared world. Returns the impacts it made (for the journal).
 *  `scale` (0..1) is the anti-abuse factor of the hero's daily limit on this target (see impacts.ts). */
export function applyWorldAction(w: WorldState, a: WorldAction, now: number, scale = 1): Impact[] {
  const out: Impact[] = [];
  const pid = a.kind === "power" || a.kind === "stability" || a.kind === "production" ? (a.placeId ?? (a.town ? placeByName(a.town)?.id : undefined)) : undefined;
  if (a.kind === "power") {
    const requested = Number(a.amount) || 0;
    const amount = requested * scale;
    const src = a.source ?? "quest";
    // persons/logic.py tt_power_impacts: every impact goes to the outer circle, and to the inner one for heroes close to the target
    const add = (targetType: 1 | 2, target: number, v: number, req: number, inner: boolean | undefined, source: string) => {
      const outerRec = targetType === 2 ? w.personPower : w.placePower;
      outerRec[target] = (outerRec[target] || 0) + v;
      out.push({ kind: 1, targetType, target, amount: Math.round(v), requested: Math.round(req), source });
      if (inner) {
        const innerRec = targetType === 2 ? (w.personInner ??= {}) : (w.placeInner ??= {});
        innerRec[target] = (innerRec[target] || 0) + v;
        out.push({ kind: 0, targetType, target, amount: Math.round(v), requested: Math.round(req), source });
      }
    };
    // every quest or card for a city sends its people a little further into the unknown
    const target = a.personId !== undefined && PERSONS[a.personId] ? PERSONS[a.personId].place : pid;
    emissaryShare(w, a.clanId, target, amount);
    // a quest done while in a guild is the member's contribution (the weight of their reputation in the guild's)
    const qkey = (a as { key?: string }).key;
    if (a.clanId && src === "quest" && (!qkey || remember(w, "contrib:" + qkey))) addContribution(w.clans?.[a.clanId], (a as { member?: string }).member, amount);
    if (a.personId !== undefined && PERSONS[a.personId]) {
      // a Master's building doubles the power of quests for him; partners share in it, concurrents lose (persons/logic.py)
      const k = 1 + personPowerBonus(w, a.personId);
      const total = amount * k;
      add(2, a.personId, total, requested * k, a.inner, src);
      for (const [other, v] of socialImpacts(w, a.personId, total))
        add(2, other, v, total ? v * requested * k / total : 0, a.inner, v >= 0 ? "partner" : "concurrent");
      add(1, PERSONS[a.personId].place, total, requested * k, a.home, src);
    } else if (pid !== undefined && PLACES[pid]) add(1, pid, amount, requested, a.home, src);
  } else if (a.kind === "stability" && pid !== undefined && PLACES[pid]) {
    // The Tale: GiveStability adds a temporary effect for PLACE_STANDARD_EFFECT_LENGTH days
    w.effects.push({ place: pid, attr: "STABILITY", value: Number(a.delta) || 0, until: now + C.PLACE_STANDARD_EFFECT_LENGTH * 24 * HOUR, name: "Хранитель" });
  }
  else if (a.kind === "production" && pid !== undefined && PLACES[pid]) {
    // The Tale: KeepersGoods card adds goods to the city's stock
    w.goods[pid] = (w.goods[pid] || 0) + (Number(a.delta) || 0);
  }
  // a political effect goes to the city's Masters, weighed by their influence now
  else if (a.kind === "policy") proposeEffect(w, a.effect, String(a.id), now, (q) => personFraction(q, w), "quest");
  else if (a.kind === "assist") applyAssist(w, a, now);
  else if (a.kind === "case" && a.op === "vote" && a.voter) voteCase(w, Number(a.caseId), String(a.voter), a.choice, now);
  else if (a.kind === "rep") applyRepSnapshot(w.clans?.[a.clanId], a.member, a);
  else if (a.kind === "guildrep" && (!a.key || remember(w, "guildrep:" + a.key))) applyGuildQuest(w.clans?.[a.clanId], a);
  else if (a.kind === "supply" && PLACES[a.placeId]) supplyQuest(w, a.placeId, String(a.key ?? `${a.placeId}:${now}`), now, currentRoads(w));
  else if (a.kind === "clan" || a.kind === "emissary" || a.kind === "bill") {
    applyPolitics(w, a, now);
    // emissaries/logic.py: a hero's quest for an emissary is an EMISSARY_POWER impact
    if (a.kind === "emissary" && a.op === "quest") {
      const v = Math.round((a.action === "harm" ? -1 : 1) * (Number(a.amount) || 0));
      out.push({ kind: 5, targetType: 3, target: Number(a.emissaryId), amount: v, requested: v, source: "quest" });
    }
  }
  if (w === current) invalidate();
  return out;
}

/** Power a hero brings by finishing a quest for a city/person (quests/prototypes.py: base_quest_power × bonuses). */
export function questPower(level: number, placeId: number) {
  return Math.round(baseQuestPower(level) * (1 + placeAttr(placeId, "POLITIC_POWER_BONUS")));
}
/** A Master of the city the quest is for (random). */
export function questPerson(placeId: number, rnd = Math.random): number {
  const ps = PLACES[placeId].persons;
  return ps[Math.floor(rnd() * ps.length)];
}

// ---------- living landscape: known cells, development of land by cities, exploration, roads ----------
// See landscape.ts for the rules. The Tale changed the map around cities by their TERRAIN_RADIUS (deworld);
// here cities develop the land gradually, heroes open terra incognita, and roads are data that can be rebuilt.
let knownCache: { w: WorldState; set: Set<number> } | null = null;
export function isKnown(i: number, w = current): boolean {
  if (knownAtStart(i)) return true;
  if (!knownCache || knownCache.w !== w || knownCache.set.size !== (w.known?.length ?? 0)) knownCache = { w, set: new Set(w.known ?? []) };
  return knownCache.set.has(i);
}
/** peoples that build junk yards around their homes; a city gets them when they make up at least 40% of it */
const JUNK_RACES = new Set(["GOBLIN", "ORC"]);
const junkCity = (id: number) => Object.entries(placeRaces(id)).reduce((s, [r, v]) => s + (JUNK_RACES.has(r) ? v : 0), 0) >= 0.4;
function developers(w: WorldState): Developer[] {
  return PLACES.map((p) => {
    const b = baseInfo(p.id, w);
    const radius = b.eff.filter((e) => e.attr === "TERRAIN_RADIUS").reduce((s, e) => s + e.value, 0);
    return { id: p.id, x: p.x, y: p.y, size: b.size, radius, junk: b.modifier === "CRAFT_CENTER" || junkCity(p.id) };
  });
}
/** Fill the landscape fields of a world saved before they existed: land starts settled around today's cities. */
export function upgradeWorld(w: WorldState) {
  if ((w.cities ?? 1) < CITY_LAYOUT) migrateCities(w);
  dropRetiredPeoples(w);
  w.known ??= [];
  w.explore ??= {};
  w.events ??= [];
  w.roads ??= ROADS.map((r) => ({ a: r.a, b: r.b, path: r.path }));
  if (!w.land) {
    const { target } = devTargets(developers(w), (i) => isKnown(i, w));
    w.land = Object.fromEntries(target);
  }
}
/**
 * Cities v2: the 16 cities of the first layout were merged into one city per region (see scripts/generate_landscape.py).
 * Moves a world row saved with the old ids: a merged city takes the largest size, goods and peak of its parts, their
 * political power and exploration together; Masters who stay keep their power; emissaries and laws move with their city;
 * roads are laid anew between the remaining cities. Land developed by the vanished towns stays and slowly grows wild.
 */
export function migrateCities(w: WorldState) {
  const n = PLACES.length, to = (o: number) => OLD_PLACE_TO_NEW[o];
  const merge = (rec: Record<number, number> | undefined, how: "max" | "sum") => {
    if (!rec) return rec;
    const out: Record<number, number> = {};
    for (const [k, v] of Object.entries(rec)) {
      const id = to(Number(k));
      if (id === undefined || typeof v !== "number") continue;
      out[id] = out[id] === undefined ? v : how === "max" ? Math.max(out[id], v) : out[id] + v;
    }
    return out;
  };
  w.size = merge(w.size, "max") ?? {};
  w.goods = merge(w.goods, "max") ?? {};
  w.placePower = merge(w.placePower, "sum") ?? {};
  w.explore = merge(w.explore, "sum");
  w.peak = merge(w.peak, "max");
  // the city that kept its name keeps its specialization
  const modifier: Record<number, string | null> = {};
  CITY_KEPT_FROM.forEach((o, id) => { modifier[id] = w.modifier?.[o] ?? null; });
  w.modifier = modifier;
  const personPower: Record<number, number> = {};
  for (const [k, v] of Object.entries(w.personPower ?? {})) { const id = OLD_PERSON_TO_NEW[Number(k)]; if (id !== undefined && id >= 0) personPower[id] = v; }
  w.personPower = personPower;
  w.effects = (w.effects ?? []).filter((e) => to(e.place) !== undefined).map((e) => ({ ...e, place: to(e.place) }));
  for (const rec of Object.values(w.cells ?? {})) if (rec.by !== undefined) rec.by = to(rec.by) ?? 0;
  w.roads = ROADS.map((r) => ({ a: r.a, b: r.b, path: r.path }));
  for (const e of w.emissaries ?? []) e.place = to(e.place) ?? 0;
  for (const b of w.bills ?? []) {
    b.place = to(b.place) ?? 0;
    if ((b.type === "ROAD_CREATE" || b.type === "ROAD_DESTROY") && b.value !== undefined && to(Number(b.value)) !== undefined) b.value = String(to(Number(b.value)));
  }
  // guild protectorates and event tokens (politics): only those of the cities that kept their name stay
  const kept = (o: number) => CITY_KEPT_FROM.indexOf(o);
  const ww = w as any;
  if (ww.protector) {
    const out: Record<number, string> = {};
    for (const [k, v] of Object.entries(ww.protector)) if (kept(Number(k)) >= 0) out[kept(Number(k))] = v as string;
    ww.protector = out;
  }
  const moveToken = (key: string) => {
    const [clan, place, ...rest] = key.split(":");
    if (place === "" || place === undefined) return key;
    const id = kept(Number(place));
    return id >= 0 ? [clan, String(id), ...rest].join(":") : null;
  };
  if (Array.isArray(ww.tokens)) ww.tokens = ww.tokens.map(moveToken).filter((k: string | null) => k !== null);
  else if (ww.tokens && typeof ww.tokens === "object")
    ww.tokens = Object.fromEntries(Object.entries(ww.tokens).map(([k, v]) => [moveToken(k), v]).filter(([k]) => k !== null));
  // city laws of the Book of Fates (cities.ts): kept for the cities that kept their name and the Masters who stay
  const keptRec = <T,>(rec: Record<number, T> | undefined) => {
    if (!rec) return rec;
    const out: Record<number, T> = {};
    for (const [k, v] of Object.entries(rec)) if (kept(Number(k)) >= 0) out[kept(Number(k))] = v;
    return out;
  };
  const personRec = <T,>(rec: Record<number, T> | undefined) => {
    if (!rec) return rec;
    const out: Record<number, T> = {};
    for (const [k, v] of Object.entries(rec)) { const id = OLD_PERSON_TO_NEW[Number(k)]; if (id !== undefined && id >= 0) out[id] = v; }
    return out;
  };
  w.placeNames = keptRec(w.placeNames);
  w.descriptions = keptRec(w.descriptions);
  w.taxBorder = keptRec(w.taxBorder);
  if (w.oldNames) w.oldNames = Object.fromEntries(Object.entries(w.oldNames).map(([n, o]) => [n, to(o) ?? 0]));
  // peoples start from the new founding mix (the old cities had one people each); official people is the largest again
  delete w.races; delete w.placeRace;
  const personPlace: Record<number, number> = {};
  for (const [k, v] of Object.entries(w.personPlace ?? {})) { const id = OLD_PERSON_TO_NEW[Number(k)], pl = to(v); if (id >= 0 && pl !== undefined && pl !== PERSONS[id]?.place) personPlace[id] = pl; }
  if (w.personPlace) w.personPlace = personPlace;
  w.personMovedAt = personRec(w.personMovedAt);
  w.buildings = personRec(w.buildings);
  if (w.social) w.social = w.social.map((t) => ({ ...t, a: OLD_PERSON_TO_NEW[t.a] ?? -1, b: OLD_PERSON_TO_NEW[t.b] ?? -1 })).filter((t) => t.a >= 0 && t.b >= 0 && t.a !== t.b);
  if (w.exchanges) w.exchanges = w.exchanges.filter((e) => kept(e.a) >= 0 && (e.b === null || kept(e.b) >= 0)).map((e) => ({ ...e, a: kept(e.a), b: e.b === null ? null : kept(e.b) }));
  for (const b of w.bills ?? []) {
    const d = b.data;
    if (!d) continue;
    if (d.place2 !== undefined) d.place2 = to(d.place2) ?? 0;
    for (const k of ["person", "person2"] as const) if (d[k] !== undefined) d[k] = OLD_PERSON_TO_NEW[d[k]!] ?? -1;
  }
  for (const p of PLACES) {
    w.size[p.id] ??= p.size; w.goods[p.id] ??= Math.round(C.PLACE_GOODS_TO_LEVEL / 2); w.placePower[p.id] ??= 0;
    for (const q of p.persons) w.personPower[q] ??= 0;
  }
  w.cities = CITY_LAYOUT;
  worldEvent(w, w.updatedAt, `Городов на Уступе стало ${n}: малые города слились с соседями, и теперь в каждом крае один город, где живут бок о бок несколько народов.`);
  if (w === current) invalidate();
}
/** One hour of land development: every cell moves towards what its city pulls it to (fast to build, slow to grow wild). */
function stepLand(w: WorldState) {
  upgradeWorld(w);
  const { target } = devTargets(developers(w), (i) => isKnown(i, w));
  const land = w.land!;
  for (const k of new Set([...Object.keys(land).map(Number), ...target.keys()])) {
    const cur = land[k] ?? 0, t = target.get(k) ?? 0;
    const next = cur < t ? Math.min(t, cur + DEV_GROW_PER_HOUR) : Math.max(t, cur - DEV_DECAY_PER_HOUR);
    if (next > 0) land[k] = next; else delete land[k];
  }
}
let landCache: { w: WorldState; grid: string[][]; by: Map<number, number> } | null = null;
/** Current terrain of every cell (UNKNOWN for terra incognita). */
export function landGrid(w = current): string[][] {
  if (landCache && landCache.w === w) return landCache.grid;
  upgradeWorld(w);
  const devs = developers(w);
  const { by } = devTargets(devs, (i) => isKnown(i, w));
  // a cell that is still developed but no longer pulled by anyone keeps the look of its nearest city
  const nearest = (x: number, y: number) => devs.reduce((a, b) => (hexDist(a.x, a.y, x, y) <= hexDist(b.x, b.y, x, y) ? a : b));
  const grid: string[][] = [];
  for (let y = 0; y < MAP_H; y++) {
    const row: string[] = [];
    for (let x = 0; x < MAP_W; x++) {
      const i = cellIndex(x, y);
      if (!isKnown(i, w)) { row.push("UNKNOWN"); continue; }
      const dev = w.land![i] ?? 0, base = baseTerrain(x, y);
      if (!dev) { row.push(base); continue; }
      const d = by.has(i) ? devs[by.get(i)!] : nearest(x, y);
      row.push(madeTerrain(base, dev, d, x, y));
    }
    grid.push(row);
  }
  landCache = { w, grid, by };
  return grid;
}
/** Add a line to the chronicle of the world (keeps the last 40). */
export function worldEvent(w: WorldState, t: number, text: string) {
  (w.events ??= []).push({ t, text });
  if (w.events.length > 40) w.events.splice(0, w.events.length - 40);
}
const regionCell = (r: RegionDef) => cellIndex(...cellAt(r.x, r.y));
/** Once per UTC week, the guild with the most active emissary influence opens the frontier near its strongest city. */
export function openWeeklyFrontier(w: WorldState, now: number): number {
  upgradeWorld(w);
  const guilds = Object.values(w.clans ?? {});
  const ranked = guilds.map(guild => {
    const envoys = (w.emissaries ?? []).filter(e => e.clan === guild.id && e.health > 0 && e.power > 0 && PLACES[e.place]);
    const score = envoys.reduce((sum, e) => sum + e.power * (w.protector?.[e.place] === guild.id ? 1.25 : 1), 0);
    const strongest = [...envoys].sort((a, b) => b.power - a.power || a.place - b.place)[0];
    return { guild, score, place: strongest?.place };
  }).filter(row => row.score > 0 && row.place !== undefined)
    .sort((a, b) => b.score - a.score || a.guild.id.localeCompare(b.guild.id));
  const leader = ranked[0];
  if (!leader) return 0;
  const place = PLACES[leader.place!];
  const count = Math.min(3, 1 + Math.floor(leader.score / 1000));
  let opened = 0;
  for (let i = 0; i < count; i++) {
    const cell = nextFrontier(place.x, place.y, index => isKnown(index, w));
    if (cell === null) break;
    w.known!.push(cell);
    ((w.cells ??= {})[cell] ??= {}).by = place.id;
    w.cells[cell].at = now;
    opened++;
    if (w === current) invalidate();
    const region = REGIONS.find(r => regionCell(r) === cell);
    if (region) worldEvent(w, now, `Гильдия «${leader.guild.name}» открыла ${region.name} из ${place.forms[1]}. ${region.desc}`);
  }
  if (opened) worldEvent(w, now, `За неделю гильдия «${leader.guild.name}» открыла ${opened} новых земель у ${place.forms[1]}.`);
  return opened;
}
/** Region labels the world already knows about. */
export const knownRegions = (w = current) => REGIONS.filter((r) => isKnown(regionCell(r), w));
/** Plan a road between two cities over the current known land; null if they can't be joined. */
export function planRoad(a: number, b: number, w = current): string | null {
  const cityAt = new Set(PLACES.map((p) => cellIndex(p.x, p.y)));
  const grid = landGrid(w);
  return planPath([PLACES[a].x, PLACES[a].y], [PLACES[b].x, PLACES[b].y], (x, y) => grid[y][x],
    (x, y) => grid[y][x] === "UNKNOWN" || cityAt.has(cellIndex(x, y)));
}
/** Build (or re-plan) the road between two cities. Returns false if no way exists. For world decisions (Book of Fates). */
export function buildRoad(w: WorldState, a: number, b: number, now = w.updatedAt): boolean {
  if (a === b || !PLACES[a] || !PLACES[b]) return false;
  const path = planRoad(a, b, w);
  if (path === null) return false;
  upgradeWorld(w);
  const old = w.roads!.findIndex((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
  if (old >= 0) w.roads![old] = { a, b, path }; else w.roads!.push({ a, b, path });
  worldEvent(w, now, old >= 0 ? `Дорогу от ${PLACES[a].forms[1]} до ${PLACES[b].forms[1]} проложили заново.`
    : `Проложена новая дорога от ${PLACES[a].forms[1]} до ${PLACES[b].forms[1]}.`);
  if (w === current) invalidate();
  return true;
}
/** Remove a road unless that cuts a city off from the rest. Returns false if it would. */
export function removeRoad(w: WorldState, a: number, b: number, now = w.updatedAt): boolean {
  upgradeWorld(w);
  const rest = w.roads!.filter((r) => !((r.a === a && r.b === b) || (r.a === b && r.b === a)));
  if (rest.length === w.roads!.length) return false;
  const seen = new Set([0]), queue = [0];
  while (queue.length) { const u = queue.pop()!; for (const r of rest) { const v = r.a === u ? r.b : r.b === u ? r.a : -1; if (v >= 0 && !seen.has(v)) { seen.add(v); queue.push(v); } } }
  if (seen.size < PLACES.length) return false;
  w.roads = rest;
  worldEvent(w, now, `Дорогу от ${PLACES[a].forms[1]} до ${PLACES[b].forms[1]} забросили, она зарастает.`);
  if (w === current) invalidate();
  return true;
}

// ---------- single hexes: their own information, names and legends, expeditions ----------
export interface CellRecord {
  /** city whose heroes discovered the hex, and when */
  by?: number; at?: number;
  /** discovered by an expedition from the Book of Fates (bill id) */
  bill?: number;
  /** name and legend given by players through the Book of Fates */
  name?: string; legend?: string; author?: string; legendAt?: number;
}
export interface HexInfo {
  x: number; y: number; index: number; known: boolean; name: string; terrain: string; terrainName: string; desc: string;
  wild: string; wildName: string; development: number; developer?: number; owner?: number; region?: string; river?: string;
  roads: string[]; safety: number; transport: number; city?: number; frontier: boolean; reach?: number; record?: CellRecord;
  /** a Master's building on this hex */
  building?: { name: string; person: number; personName: string; place: number };
}
/** Title of a hex in a sentence: its name, or terrain and coordinates while nobody has named it (The Tale style). */
export function hexRef(cell: number, w = current): string {
  const x = cell % MAP_W, y = Math.floor(cell / MAP_W);
  return `«${w.cells?.[cell]?.name ?? PLACES.find((p) => p.x === x && p.y === y)?.name ?? hexTitle(x, y, TERRAIN_NAMES[baseTerrain(x, y)] ?? "")}»`;
}
/** Title of a hex for players: its name if it has one, otherwise terrain and coordinates (The Tale style). */
export const hexLabel = (info: { name: string; terrainName: string; x: number; y: number }) => info.name || hexTitle(info.x, info.y, info.terrainName);
/** Everything the world knows about one hex. */
export function hexInfo(x: number, y: number, w = current): HexInfo {
  const index = cellIndex(x, y), known = isKnown(index, w), t = terrainAt(x, y, w), base = baseTerrain(x, y);
  const record = w.cells?.[index];
  const city = PLACES.find((p) => p.x === x && p.y === y)?.id;
  const near = known ? null : nearestKnown(x, y, (i) => isKnown(i, w));
  const info: HexInfo = {
    x, y, index, known, name: record?.name ?? (city !== undefined ? PLACES[city].name : ""), terrain: t,
    terrainName: TERRAIN_NAMES[t] ?? t, desc: TERRAIN_DESC[t] ?? "", wild: base, wildName: TERRAIN_NAMES[base] ?? base,
    development: known ? (w.land?.[index] ?? 0) : 0, roads: [], safety: 0, transport: 0, city, frontier: !!near && near.dist === 1,
    reach: near?.dist, record,
  };
  if (!known) return info;
  const b = buildingAt(w, x, y);
  if (b && PERSONS[b.person]) info.building = { name: b.name, person: b.person, personName: PERSONS[b.person].name[0], place: PERSONS[b.person].place };
  if (info.development) {
    const by = (landCache && landCache.w === w ? landCache.by : null)?.get(index);
    info.developer = by ?? PLACES.reduce((a, b) => (hexDist(a.x, a.y, x, y) <= hexDist(b.x, b.y, x, y) ? a : b)).id;
  }
  const owner = cellOwners(w)[y]?.[x];
  if (owner !== undefined && owner >= 0) info.owner = owner;
  const region = REGIONS.filter((r) => isKnown(regionCell(r), w)).map((r) => ({ r, d: hexDist(x, y, ...cellAt(r.x, r.y)) })).sort((a, b) => a.d - b.d)[0];
  if (region && region.d <= 4) info.region = region.r.name;
  info.river = RIVERS.find((r) => r.cells.some(([rx, ry]) => rx === x && ry === y))?.name;
  for (const r of currentRoads(w)) if (roadCells(r, true).some(([rx, ry]) => rx === x && ry === y)) info.roads.push(`${PLACES[r.a].name} — ${PLACES[r.b].name}`);
  info.safety = cellSafety(x, y); info.transport = cellTransport(x, y);
  return info;
}
/** Why an expedition to this hex is impossible right now (null if it is possible). */
export function expeditionError(cell: number, w = current): string | null {
  if (!Number.isInteger(cell) || cell < 0 || cell >= MAP_W * MAP_H) return "Такой земли нет на карте";
  if (isKnown(cell, w)) return "Эта земля уже открыта";
  const near = nearestKnown(cell % MAP_W, Math.floor(cell / MAP_W), (i) => isKnown(i, w));
  if (!near || near.dist > EXPEDITION_REACH) return `Экспедиция дойдёт не дальше ${EXPEDITION_REACH} земель от края известного мира`;
  return null;
}
/** An accepted expedition: open the way from the edge of the known world to the target hex (at most EXPEDITION_MAX_CELLS). */
export function sendExpedition(w: WorldState, from: number, cell: number, billId: number, legend: string, author: string, now = w.updatedAt): number {
  if (expeditionError(cell, w)) return 0;
  const x = cell % MAP_W, y = Math.floor(cell / MAP_W);
  const near = nearestKnown(x, y, (i) => isKnown(i, w))!;
  let opened = 0;
  for (const [cx, cy] of hexLine(near.cell, [x, y])) {
    const i = cellIndex(cx, cy);
    if (isKnown(i, w) || opened >= EXPEDITION_MAX_CELLS) continue;
    w.known!.push(i); opened++;
    ((w.cells ??= {})[i] ??= {}).by = from; w.cells[i].at = now; w.cells[i].bill = billId;
  }
  const target = ((w.cells ??= {})[cell] ??= {});
  target.legend = legend; target.author = author; target.legendAt = now;
  if (w === current) invalidate();
  const found = REGIONS.find((r) => isKnown(regionCell(r), w) && hexDist(x, y, ...cellAt(r.x, r.y)) <= 2);
  worldEvent(w, now, `Экспедиция из ${PLACES[from].forms[1]} по решению Книги Судеб дошла до земли ${hexRef(cell, w)}${found ? ` (${found.name})` : ""} и открыла ${opened} новых земель.`);
  return opened;
}
/** An accepted legend: the hex gets a players' name and story. */
export function setHexLegend(w: WorldState, cell: number, name: string | undefined, legend: string, author: string, now = w.updatedAt): boolean {
  if (!isKnown(cell, w)) return false;
  const rec = ((w.cells ??= {})[cell] ??= {});
  const old = hexRef(cell, w), wasNamed = !!rec.name;
  if (name) rec.name = name;
  rec.legend = legend; rec.author = author; rec.legendAt = now;
  worldEvent(w, now, name && `«${name}»` !== old
    ? (wasNamed ? `Книга Судеб: земля ${old} отныне зовётся «${name}». ${legend}` : `Книга Судеб: безымянная земля ${old} получила имя «${name}». ${legend}`)
    : `Книга Судеб: легенда о земле ${old}. ${legend}`);
  return true;
}
