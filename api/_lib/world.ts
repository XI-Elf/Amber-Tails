// Amber Tails — the shared world: cities (places), Masters (persons), roads and the map.
// Ported from The Tale (https://github.com/the-tale), BSD-3-Clause — see NOTICE.md and docs/THE_TALE_PORT.md:
//   game/places/objects.py (city effects), game/places/modifiers.py (specializations), game/persons/objects.py and
//   economic.xls (Masters' effects), game/map/storage (cell safety/transport), game/politic_power (power fractions).
// The map itself is generated offline by scripts/generate_world.py (deworld) into world_data.ts.
import { ECONOMIC, MAP_H, MAP_W, PERSONS, PLACES, ROADS, TERRAIN, TERRAINS, WORLD_BALANCE as C, type PersonDef, type PlaceDef } from "./world_data.js";
export { MAP_H, MAP_W, PERSONS, PLACES, ROADS, TERRAIN, TERRAINS, type PersonDef, type PlaceDef };

// ---------- mutable world state (shared by all heroes; persisted from stage 2) ----------
export interface WorldState {
  v: 1;
  /** political power of persons and places (The Tale: inner/outer power, here one number each) */
  personPower: Record<number, number>;
  placePower: Record<number, number>;
  /** city size and goods (economy), stability effects with expiry */
  size: Record<number, number>;
  goods: Record<number, number>;
  effects: { place: number; attr: string; value: number; until: number; name: string }[];
  /** chosen specialization of a city (The Tale: chosen by a law); null = automatic */
  modifier: Record<number, string | null>;
  updatedAt: number;
}

export function initialWorld(now = 0): WorldState {
  const w: WorldState = { v: 1, personPower: {}, placePower: {}, size: {}, goods: {}, effects: [], modifier: {}, updatedAt: now };
  for (const p of PLACES) { w.size[p.id] = p.size; w.goods[p.id] = Math.round(C.PLACE_GOODS_TO_LEVEL / 2); w.placePower[p.id] = 0; w.modifier[p.id] = null; }
  for (const p of PERSONS) w.personPower[p.id] = 0;
  return w;
}
let current: WorldState = initialWorld();
/** The server sets the loaded shared state before simulating heroes. */
export function setWorld(w: WorldState) { current = w; cache.clear(); baseCache.clear(); ownersCache = null; }
export function getWorld() { return current; }

// ---------- lookups ----------
export const placeById = (id: number | undefined): PlaceDef | undefined => (id === undefined ? undefined : PLACES[id]);
export const placeByName = (name: string): PlaceDef | undefined => PLACES.find((p) => p.name === name);
export const personById = (id: number | undefined): PersonDef | undefined => (id === undefined ? undefined : PERSONS[id]);
export const placeRace = (id: number) => PLACES[id]?.race;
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
export function personFraction(personId: number, w = current): number {
  const p = PERSONS[personId];
  const powers: Record<number, number> = {};
  for (const i of PLACES[p.place].persons) powers[i] = w.personPower[i] || 0;
  return powerFractions(powers)[personId];
}

// ---------- city attributes = sum of effects (game/places/objects.py: _effects_generator) ----------
export interface Effect { name: string; attr: string; value: number }
export interface PlaceInfo {
  id: number; size: number; goods: number; modifier: string; modifierPoints: Record<string, number>;
  attrs: Record<string, number>; effects: Effect[];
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
      for (const p of PLACES) {
        const d = Math.hypot(p.x - x, p.y - y);
        if (d <= Math.max(1, radius[p.id]) && d - radius[p.id] * 0.1 < bd) { bd = d - radius[p.id] * 0.1; best = p.id; }
      }
      row.push(TERRAINS[TERRAIN[y][x]].startsWith("WATER_DEEP") ? -1 : best);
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
  const add = (name: string, attr: string, value: number) => { if (value) eff.push({ name, attr, value }); };
  const sum = (attr: string) => eff.filter((e) => e.attr === attr).reduce((s, e) => s + e.value, 0);
  const unstable = 1 - sum("STABILITY");

  // order 3: production and tax
  const econ = economicLevel(id, w);
  add("экономика", "PRODUCTION", 0.33 * econ * C.PLACE_GOODS_BONUS);
  add("торговля", "PRODUCTION", 0.33 * econ * C.PLACE_GOODS_BONUS);
  const area = cellOwners(w).reduce((s, row) => s + row.filter((o) => o === id).length, 0);
  add("владения", "PRODUCTION", 0.34 * ((Math.sqrt(Math.max(1, area)) - 1) / 2) * 2 * C.PLACE_GOODS_BONUS / 10);
  add("потребление", "PRODUCTION", -size * C.PLACE_GOODS_BONUS);
  add("стабильность", "PRODUCTION", unstable * C.PLACE_STABILITY_MAX_PRODUCTION_PENALTY);
  add("стабилизация ландшафта города", "PRODUCTION", -C.CELL_STABILIZATION_PRICE);
  for (const r of ROADS) if (r.a === id || r.b === id)
    add(`стабилизация дороги в ${placeForm(r.a === id ? r.b : r.a, 0)}`, "PRODUCTION", -roadSupport(r.length) / 2);
  for (const p of personsOf(id)) add(`Мастер ${p.name[0]}`, "PRODUCTION", ECONOMIC.PROFESSION_TO_ECONOMIC[p.type].PRODUCTION / MAX_RAW_ECONOMIC * BEST.PRODUCTION);
  if (modActive) for (const [a, v] of MODIFIERS[modifier].effects) if (a === "PRODUCTION") add(MODIFIERS[modifier].name, a, v);
  const production = sum("PRODUCTION");
  const goods = w.goods[id] ?? 0;
  if (size === 1 && production < 0 && goods <= 0) {
    add("компенсация потерь пошлиной", "PRODUCTION", -production);
    add("компенсация потерь пошлиной", "TAX", Math.min(1, C.PLACE_TAX_PER_ONE_GOODS * Math.abs(production)));
  }

  const attrs: Record<string, number> = { SIZE: size, GOODS: goods, AREA: area };
  for (const e of eff) attrs[e.attr] = (attrs[e.attr] || 0) + e.value;
  for (const a of Object.keys(ATTRIBUTE_NAMES)) attrs[a] ??= 0;
  for (const s of SPECIALIZATIONS) attrs["MODIFIER_" + s] = points[s];
  const info: PlaceInfo = { id, size, goods, modifier: modActive ? modifier : "NONE", modifierPoints: points, attrs, effects: eff };
  if (w === current) cache.set(id, info);
  return info;
}
export const placeAttr = (id: number, attr: string) => placeInfo(id).attrs[attr] || 0;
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
const ROAD_CELLS = new Set<string>();
for (const r of ROADS) {
  let x = PLACES[r.a].x, y = PLACES[r.a].y;
  for (const ch of r.path) { if (ch === "r") x++; else if (ch === "l") x--; else if (ch === "d") y++; else y--; ROAD_CELLS.add(`${x},${y}`); }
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
    t += isCity || ROAD_CELLS.has(`${x},${y}`) ? C.CELL_TRANSPORT_HAS_MAIN_ROAD : C.CELL_TRANSPORT_HAS_OFF_ROAD;
  }
  return Math.max(C.CELL_TRANSPORT_MIN, t);
}
export const terrainAt = (x: number, y: number) => TERRAINS[TERRAIN[y]?.[x] ?? 8];
export const TERRAIN_NAMES: Record<string, string> = {
  WATER_DEEP: "глубокая вода", WATER_SHOAL: "мелкая вода", MOUNTAINS_HIGH: "высокие горы", MOUNTAINS_LOW: "низкие горы", PLANE_SAND: "пустыня",
  PLANE_DRY_LAND: "высохшая растрескавшаяся земля", PLANE_MUD: "грязь", PLANE_DRY_GRASS: "сухие луга", PLANE_GRASS: "луга", PLANE_SWAMP_GRASS: "болото",
  PLANE_CONIFER_FOREST: "хвойный лес", PLANE_GREENWOOD: "лиственный лес", PLANE_SWAMP_FOREST: "заболоченный лес", PLANE_JUNGLE: "джунгли",
  PLANE_WITHERED_FOREST: "мёртвый лес", HILLS_SAND: "песчаные дюны", HILLS_DRY_LAND: "высохшие растрескавшиеся холмы", HILLS_MUD: "грязевые холмы",
  HILLS_DRY_GRASS: "холмы с высохшей травой", HILLS_GRASS: "зелёные холмы", HILLS_SWAMP_GRASS: "заболоченные холмы", HILLS_CONIFER_FOREST: "хвойный лес на холмах",
  HILLS_GREENWOOD: "лиственный лес на холмах", HILLS_SWAMP_FOREST: "заболоченный лес на холмах", HILLS_JUNGLE: "джунгли на холмах", HILLS_WITHERED_FOREST: "мёртвый лес на холмах",
};

// ---------- routes over roads ----------
export interface Route { from: number; to: number; cells: [number, number][]; places: number[] }
function roadCells(r: (typeof ROADS)[number], fromA: boolean): [number, number][] {
  let x = PLACES[r.a].x, y = PLACES[r.a].y;
  const cells: [number, number][] = [[x, y]];
  for (const ch of r.path) { if (ch === "r") x++; else if (ch === "l") x--; else if (ch === "d") y++; else y--; cells.push([x, y]); }
  return fromA ? cells : cells.reverse();
}
const routeCache = new Map<string, Route>();
/** Shortest path between two cities along roads (Dijkstra by road length). */
export function route(from: number, to: number): Route {
  const key = `${from}-${to}`;
  if (routeCache.has(key)) return routeCache.get(key)!;
  const dist: number[] = PLACES.map(() => Infinity), prev: (number | null)[] = PLACES.map(() => null), via: number[] = PLACES.map(() => -1);
  dist[from] = 0;
  const done = new Set<number>();
  while (done.size < PLACES.length) {
    let u = -1;
    for (let i = 0; i < PLACES.length; i++) if (!done.has(i) && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || dist[u] === Infinity) break;
    done.add(u);
    for (const r of ROADS) {
      const v = r.a === u ? r.b : r.b === u ? r.a : -1;
      if (v >= 0 && dist[u] + r.length < dist[v]) { dist[v] = dist[u] + r.length; prev[v] = u; via[v] = r.id; }
    }
  }
  const chain: number[] = [];
  for (let c: number | null = to; c !== null && c !== from; c = prev[c]) chain.unshift(c);
  const cells: [number, number][] = [[PLACES[from].x, PLACES[from].y]];
  let at = from;
  for (const p of chain) { const r = ROADS[via[p]]; cells.push(...roadCells(r, r.a === at).slice(1)); at = p; }
  const res = { from, to, cells, places: [from, ...chain] };
  routeCache.set(key, res);
  return res;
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
  | { kind: "power"; town?: string; placeId?: number; personId?: number; amount: number }
  | { kind: "stability"; town?: string; placeId?: number; delta: number }
  | { kind: "production"; town?: string; placeId?: number; delta: number }
  | { kind: "clan"; op: "create" | "points"; name?: string; abbr?: string; amount?: number }
  | { kind: "emissary"; emissaryId: number; action: "help" | "harm" };

/** Short public description of the world for the client (map page). */
export function worldSummary() {
  return PLACES.map((p) => {
    const info = placeInfo(p.id);
    return {
      id: p.id, name: p.name, x: p.x, y: p.y, race: p.race, size: info.size, modifier: info.modifier,
      modifierName: MODIFIERS[info.modifier].name,
      attrs: Object.fromEntries(Object.entries(info.attrs).map(([k, v]) => [k, Math.round(v * 1000) / 1000])),
      effects: info.effects.map((e) => ({ ...e, value: Math.round(e.value * 1000) / 1000 })),
      persons: personsOf(p.id).map((q) => ({ id: q.id, name: q.name[0], gender: q.gender, race: q.race, type: q.type, profession: professionName(q), power: Math.round(personFraction(q.id) * 1000) / 10 })),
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
/** tt_logic/politic_power/formulas.py: base_quest_power(rung), rung = hero level */
export const baseQuestPower = (rung: number) => Math.ceil(POWER_PER_QUEST * (1 + Math.log2(Math.max(1, rung))));

/** Hourly world step: goods grow by production, cities grow or shrink, power fades, effects expire. */
export function syncWorld(w: WorldState, now: number): boolean {
  if (!w.updatedAt) { w.updatedAt = now; return true; }
  let hours = Math.floor((now - w.updatedAt) / HOUR);
  if (hours <= 0) return false;
  if (hours > MAX_SYNC_HOURS) { w.updatedAt = now - MAX_SYNC_HOURS * HOUR; hours = MAX_SYNC_HOURS; }
  for (let i = 0; i < hours; i++) {
    const prod = PLACES.map((p) => placeInfo(p.id, w).attrs.PRODUCTION);
    for (const p of PLACES) {
      let size = w.size[p.id] ?? p.size, goods = (w.goods[p.id] ?? 0) + prod[p.id];
      if (goods >= C.PLACE_GOODS_TO_LEVEL) {
        size += 1;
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
    w.updatedAt += HOUR;
    w.effects = w.effects.filter((e) => e.until > w.updatedAt);
    if (w === current) { cache.clear(); baseCache.clear(); ownersCache = null; }
  }
  return true;
}

/** Apply one action from a hero's outbox to the shared world. Returns a diary-friendly text or null. */
export function applyWorldAction(w: WorldState, a: WorldAction, now: number): void {
  const pid = a.kind === "power" || a.kind === "stability" || a.kind === "production" ? (a.placeId ?? (a.town ? placeByName(a.town)?.id : undefined)) : undefined;
  if (a.kind === "power") {
    const amount = Number(a.amount) || 0;
    if (a.personId !== undefined && PERSONS[a.personId]) {
      w.personPower[a.personId] = (w.personPower[a.personId] || 0) + amount;
      const place = PERSONS[a.personId].place;
      w.placePower[place] = (w.placePower[place] || 0) + amount;
    } else if (pid !== undefined && PLACES[pid]) w.placePower[pid] = (w.placePower[pid] || 0) + amount;
  } else if (a.kind === "stability" && pid !== undefined && PLACES[pid]) {
    // The Tale: GiveStability adds a temporary effect for PLACE_STANDARD_EFFECT_LENGTH days
    w.effects.push({ place: pid, attr: "STABILITY", value: Number(a.delta) || 0, until: now + C.PLACE_STANDARD_EFFECT_LENGTH * 24 * HOUR, name: "Хранитель" });
  }
  else if (a.kind === "production" && pid !== undefined && PLACES[pid]) {
    // The Tale: KeepersGoods card adds goods to the city's stock
    w.goods[pid] = (w.goods[pid] || 0) + (Number(a.delta) || 0);
  }
  // clans and emissaries: stage 3
  if (w === current) { cache.clear(); baseCache.clear(); ownersCache = null; }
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
