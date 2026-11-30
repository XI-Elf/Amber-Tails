// Amber Tails — ZPG simulation engine (v2).
// Pure TypeScript: runs in the Vercel function api/game.ts; types are shared with the client.
// Mechanics and data are ported from The Tale (https://github.com/the-tale), BSD-3-Clause — see NOTICE.md
// and docs/THE_TALE_PORT.md for what is ported and how.
import {
  ABILITIES, ARCHETYPES, ARTIFACTS, BALANCE, CARDS, COLLECTION, COMPANION_ABILITIES, COMPANIONS,
  DONOTHING, HABITS, MOBS, QUEST_TYPES, RACES, SLOTS,
} from "./tale.js";
import { heroPlace, placeAttr, placeById, placeForm, PLACES, questDestination, randomPlace, route, routeFactors } from "./world.js";
export { ABILITIES, ARCHETYPES, CARDS, COLLECTION, COMPANION_ABILITIES, HABITS, RACES, SLOTS };

export const TICK_SEC = 15;
export const MAX_CATCHUP_TICKS = Math.floor((3 * 24 * 3600) / TICK_SEC); // 3 days
export const DIARY_LIMIT = 80; // journal: every recent entry (The Tale: MESSAGES_LOG_LENGTH)
export const CHRONICLE_LIMIT = 500; // diary: important events only, kept much longer (The Tale: DIARY_LOG_LENGTH)
export const HELP_COST = 30;
export const MAX_ENERGY = 100;
export const ENERGY_PER_TICK = 1 / 6; // +10 energy per 15 min
export const CARD_EVERY_TICKS = (2 * 3600) / TICK_SEC; // one card per 2 hours
export const MAX_CARDS = 20;
const TICKS_PER_DAY = (24 * 3600) / TICK_SEC;

export type Gender = "m" | "f";
export type Mode = "town" | "travel" | "fight" | "return" | "dead";
export type DiaryKind =
  | "flavor" | "fight" | "quest" | "level" | "loot" | "town" | "death" | "spirit" | "away"
  | "companion" | "ability" | "card" | "collection" | "habit";

export interface Item { name: string; price: number }
export interface Artifact { name: string; slot: number; power: number; phys: number }
export interface Effects { rage: number[]; miss: number[]; init: number[]; dot: number[]; stun: number }
export interface Monster {
  name: string; type: string; mob: number; level: number; hp: number; maxHp: number; atk: number;
  abilities: Record<string, number>; fx: Effects;
}
export interface Companion { idx: number; name: string; type: string; hp: number; maxHp: number; coherence: number; abilities: string[]; dedication: number }
export interface QuestChoice { habit: "honor" | "peace"; options: [string, string]; at: number; picked?: 0 | 1; vote?: 0 | 1 }
export interface Quest {
  type: string; title: string; length: number; progress: number; reward: number;
  choice?: QuestChoice; huntMob?: string; huntLeft?: number;
  /** world: destination city and travel factors of the road (speed and battle chance multipliers) */
  placeId?: number; speed?: number; danger?: number;
}
/** `from` is set on "away" summaries: the start of the period they cover. */
export interface DiaryEntry { t: number; text: string; kind: DiaryKind; from?: number }
/** Kinds that always go to the diary (chronicle); other kinds only when log() is called with important=true. */
export const IMPORTANT_KINDS: ReadonlySet<DiaryKind> = new Set<DiaryKind>(["level", "death", "companion", "ability", "card", "collection", "away"]);

export interface HeroState {
  v: 2;
  name: string; gender: Gender; race: string; archetype: string;
  level: number; exp: number; hp: number; maxHp: number; gold: number; energy: number;
  habits: { honor: number; peace: number };
  abilities: Record<string, number>;
  abilityPoints: number;
  choices: string[];
  equipment: (Artifact | null)[];
  potions: number; inventory: Item[];
  mode: Mode; prevMode: Mode; modeTicks: number; town: string;
  /** world: city the hero is in or walked out of (see world.ts) */
  placeId?: number;
  quest: Quest | null; monster: Monster | null; heroFx: Effects;
  companion: Companion | null; companionWait: number;
  cards: number[]; cardTicks: number;
  collection: number[];
  stats: { kills: number; quests: number; deaths: number; goldEarned: number; ticks: number; companionsLost: number; cardsUsed: number };
  diary: DiaryEntry[];
  /** Important events (quests done, levels, gear, deaths, cards…), newest last. Shown as «Дневник» with dates. */
  chronicle: DiaryEntry[];
}

export const TOWNS = PLACES.map((p) => p.name);
/** world hook: put the hero into a city */
function setPlace(h: HeroState, id: number) { h.placeId = id; h.town = PLACES[id].name; }

// ---------- helpers ----------
const rnd = () => Math.random();
const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const rint = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const v = (h: HeroState, m: string, f: string) => (h.gender === "f" ? f : m);
const lvlParam = (arr: any, lvl: number, def: any = 0): any => (Array.isArray(arr) ? arr[Math.min(arr.length, Math.max(1, lvl)) - 1] : def);
function weighted<T>(items: T[], weight: (t: T) => number): T | null {
  const total = items.reduce((s, i) => s + Math.max(0, weight(i)), 0);
  if (total <= 0) return null;
  let r = rnd() * total;
  for (const i of items) { r -= Math.max(0, weight(i)); if (r <= 0) return i; }
  return items[items.length - 1];
}
const emptyFx = (): Effects => ({ rage: [], miss: [], init: [], dot: [], stun: 0 });

export const expToNext = (level: number) => Math.round(80 * level * level);
export const gearPower = (h: HeroState) => h.equipment.reduce((s, a) => s + (a ? a.power : 0), 0);
export const POTION_PRICE = 15;

function log(h: HeroState, t: number, kind: DiaryKind, text: string, important = IMPORTANT_KINDS.has(kind), from?: number) {
  const e: DiaryEntry = from === undefined ? { t, kind, text } : { t, kind, text, from };
  h.diary.push(e);
  if (h.diary.length > DIARY_LIMIT) h.diary.splice(0, h.diary.length - DIARY_LIMIT);
  if (important) {
    (h.chronicle ??= []).push(e);
    if (h.chronicle.length > CHRONICLE_LIMIT) h.chronicle.splice(0, h.chronicle.length - CHRONICLE_LIMIT);
  }
}

// ---------- habits (честь / миролюбие) ----------
const BORDERS: number[] = BALANCE.HABITS_RIGHT_BORDERS; // [-700,-300,-100,100,300,700,1001]
export function habitIndex(value: number) { return BORDERS.findIndex((b) => value < b); }
export function habitText(h: HeroState, kind: "honor" | "peace") {
  const list = HABITS[kind === "honor" ? "HABIT_HONOR_INTERVAL" : "HABIT_PEACEFULNESS_INTERVAL"];
  const i = clamp(habitIndex(h.habits[kind]), 0, list.length - 1);
  return list[i][h.gender === "f" ? 1 : 0];
}
const habitSign = (x: number) => (x < BORDERS[2] ? -1 : x >= BORDERS[3] ? 1 : 0);
function changeHabit(h: HeroState, kind: "honor" | "peace", delta: number) {
  const mult = lvlParam(ABILITIES.OPEN_MINDED?.params.HABIT_MULTIPLIER, h.abilities.OPEN_MINDED || 0, 1) || 1;
  const border = BALANCE.HABITS_BORDER;
  h.habits[kind] = clamp(h.habits[kind] + delta * (h.abilities.OPEN_MINDED ? mult : 1), -border, border);
}

// ---------- abilities ----------
const abilityLevel = (h: HeroState, id: string) => h.abilities[id] || 0;
const nb = (h: HeroState, id: string, key: string, def: number) => {
  const l = abilityLevel(h, id);
  return l ? lvlParam(ABILITIES[id]?.params[key], l, def) : def;
};
function heroCanLearn(id: string) {
  const a = ABILITIES[id];
  return a && a.avail !== "FOR_MONSTERS" && id !== "HIT";
}
function abilityGroup(id: string) {
  const a = ABILITIES[id];
  if (a.type === "BATTLE") return a.active ? "active" : "passive";
  return a.type === "NONBATTLE" ? "nonbattle" : "companion";
}
const GROUP_MAX: Record<string, number> = {
  active: BALANCE.ABILITIES_ACTIVE_MAXIMUM, passive: BALANCE.ABILITIES_PASSIVE_MAXIMUM,
  nonbattle: BALANCE.ABILITIES_NONBATTLE_MAXIMUM, companion: BALANCE.ABILITIES_COMPANION_MAXIMUM,
};
/** Candidates for the next ability point: upgrades of known abilities or new ones (The Tale: up to 4 choices). */
export function abilityChoices(h: HeroState): string[] {
  const counts: Record<string, number> = {};
  for (const id of Object.keys(h.abilities)) if (id !== "HIT") counts[abilityGroup(id)] = (counts[abilityGroup(id)] || 0) + 1;
  const all = Object.keys(ABILITIES).filter(heroCanLearn);
  const upgrades = all.filter((id) => h.abilities[id] && h.abilities[id] < ABILITIES[id].maxLevel);
  const fresh = all.filter((id) => !h.abilities[id] && (counts[abilityGroup(id)] || 0) < GROUP_MAX[abilityGroup(id)]);
  const res: string[] = [];
  const shuffle = <T>(a: T[]) => a.map((x) => [rnd(), x] as [number, T]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
  res.push(...shuffle(upgrades).slice(0, 2));
  res.push(...shuffle(fresh).slice(0, 4 - res.length));
  return res;
}
export function learnAbility(h: HeroState, id: string, t: number, byPlayer: boolean): string | null {
  if (h.abilityPoints <= 0) return "Нет свободных очков способностей";
  if (byPlayer && !h.choices.includes(id)) return "Этой способности нет среди вариантов";
  if (!heroCanLearn(id)) return "Эту способность нельзя изучить";
  const cur = h.abilities[id] || 0;
  if (cur >= ABILITIES[id].maxLevel) return "Способность уже на максимуме";
  if (!cur) {
    const g = abilityGroup(id);
    const n = Object.keys(h.abilities).filter((x) => x !== "HIT" && abilityGroup(x) === g).length;
    if (n >= GROUP_MAX[g]) return "Достигнут предел способностей этого типа";
  }
  h.abilities[id] = cur + 1;
  h.abilityPoints -= 1;
  h.choices = h.abilityPoints > 0 ? abilityChoices(h) : [];
  log(h, t, "ability", cur
    ? `${h.name} ${v(h, "отточил", "отточила")} способность «${ABILITIES[id].name}» до ${cur + 1}-го уровня.`
    : `${h.name} ${v(h, "освоил", "освоила")} способность «${ABILITIES[id].name}»${byPlayer ? " по совету Янтарного духа" : ""}.`);
  if (id === "THRIFTY" || id === "THOUGHTFUL") recalcCompanion(h);
  return null;
}

// ---------- companion effects ----------
function compEff(h: HeroState, kind: string): number[][] {
  const c = h.companion;
  if (!c) return [];
  const res: number[][] = [];
  for (const a of c.abilities) {
    const e = COMPANION_ABILITIES[a];
    if (e && e.kind === kind) res.push(e.args);
  }
  return res;
}
/** value of a (min,max) companion effect at the current coherence, multiplied over all matching abilities */
function compMult(h: HeroState, kind: string, def = 1): number {
  const c = h.companion;
  let m = def;
  for (const args of compEff(h, kind)) {
    const [a, b = a] = args;
    m *= a + (b - a) * (c!.coherence / 100);
  }
  return m;
}
function compHas(h: HeroState, kind: string) { return compEff(h, kind).length > 0; }
function companionBagBonus(h: HeroState) { return compEff(h, "MaxBagSize").reduce((s, a) => s + a[0], 0); }
export function bagSize(h: HeroState) {
  return 10 + Math.floor(h.level / 3) + nb(h, "THRIFTY", "MAX_BAG_SIZE_MODIFIER", 0) + companionBagBonus(h);
}
function recalcCompanion(h: HeroState) {
  const c = h.companion;
  if (!c) return;
  const base = COMPANIONS[c.idx][3];
  const mult = nb(h, "THOUGHTFUL", "MULTIPLIER", 1);
  const newMax = Math.round(base * mult);
  c.hp = Math.min(newMax, c.hp + Math.max(0, newMax - c.maxHp));
  c.maxHp = newMax;
}
function giveCompanion(h: HeroState, t: number, minRarity = 0, maxRarity = 4) {
  const pool = COMPANIONS.map((c, i) => [c, i] as const).filter(([c]) => c[1] >= minRarity && c[1] <= maxRarity
    && !c[4].includes("особый"));
  const got = weighted(pool, ([c]) => [100, 40, 15, 5, 1][c[1]]);
  if (!got) return;
  const [c, idx] = got;
  if (h.companion) log(h, t, "companion", `${h.companion.name} уступает место новому спутнику.`);
  h.companion = { idx, name: c[0], type: c[2], hp: c[3], maxHp: c[3], coherence: 0, abilities: [...c[4]], dedication: c[5] };
  recalcCompanion(h);
  h.companion.hp = h.companion.maxHp;
  log(h, t, "companion", `К ${h.name} ${v(h, "присоединился", "присоединился")} спутник: ${c[0]} (${c[2]}).`);
}
function loseCompanion(h: HeroState, t: number, why: string) {
  const c = h.companion!;
  log(h, t, "companion", why);
  if (c.abilities.includes("дорогой")) {
    const g = 20 * h.level;
    gainGold(h, g);
    log(h, t, "companion", `От спутника остались ценные запчасти: +${g} зол.`);
  }
  h.companion = null;
  h.companionWait = 0;
  h.stats.companionsLost += 1;
}
function companionCoherence(h: HeroState, amount: number) {
  const c = h.companion;
  if (!c) return;
  let speed = compMult(h, "CoherenceSpeed", 1);
  const type = c.type;
  const living = ["разумные двуногие", "животные", "насекомые", "растения", "хладнокровные гады"].includes(type);
  const construct = type === "конструкты";
  if (living) speed *= 1 + 0.2 * abilityLevel(h, "SOCIABILITY");
  else if (construct) speed *= 1 + 0.2 * abilityLevel(h, "SERVICE");
  else speed *= 1 + 0.2 * abilityLevel(h, "SACREDNESS");
  speed *= 1 + 0.1 * abilityLevel(h, "COHERENCE");
  const before = Math.floor(c.coherence);
  c.coherence = Math.min(BALANCE.COMPANIONS_MAX_COHERENCE, c.coherence + amount * speed);
  if (Math.floor(c.coherence / 25) > Math.floor(before / 25)) log(h, Date.now(), "companion", `Слаженность с ${c.name}: ${Math.floor(c.coherence)}.`);
}
function healCompanion(h: HeroState, amount: number) {
  const c = h.companion;
  if (!c) return 0;
  const before = c.hp;
  c.hp = Math.min(c.maxHp, c.hp + amount);
  return c.hp - before;
}

// ---------- creation ----------
export function newHero(name: string, gender: Gender, now: number, race = "HUMAN", archetype = "NEUTRAL"): HeroState {
  if (!RACES.some((r) => r[0] === race)) race = "HUMAN";
  if (!ARCHETYPES.some((a) => a[0] === archetype)) archetype = "NEUTRAL";
  const pts = BALANCE.HABITS_NEW_HERO_POINTS;
  const h: HeroState = {
    v: 2, name, gender, race, archetype, level: 1, exp: 0, hp: 40, maxHp: 40, gold: 20, energy: 50,
    habits: { honor: rint(-pts, pts), peace: rint(-pts, pts) },
    abilities: { HIT: 1 }, abilityPoints: 0, choices: [],
    equipment: SLOTS.map(() => null), potions: 1, inventory: [],
    mode: "town", prevMode: "town", modeTicks: 0, town: "",
    quest: null, monster: null, heroFx: emptyFx(), companion: null, companionWait: 0,
    cards: [], cardTicks: 0, collection: [],
    stats: { kills: 0, quests: 0, deaths: 0, goldEarned: 0, ticks: 0, companionsLost: 0, cardsUsed: 0 },
    diary: [], chronicle: [],
  };
  setPlace(h, randomPlace(rnd).id);
  const raceName = RACES.find((r) => r[0] === race)![1];
  log(h, now, "town", `${h.name}, ${raceName} родом из города ${h.town}, ${v(h, "проснулся", "проснулась")} с чувством, что пора совершить что-нибудь великое.`);
  h.cards.push(drawCard());
  return h;
}

/** Bring v1 heroes to v2 shape. */
export function migrate(h: any): HeroState {
  h.chronicle ??= (h.diary || []).filter((e: DiaryEntry) => IMPORTANT_KINDS.has(e.kind) || /выполнено!/.test(e.text));
  if (h.v === 2) { if (h.placeId === undefined) setPlace(h, heroPlace(h).id); return h; }
  const pts = BALANCE.HABITS_NEW_HERO_POINTS;
  h.v = 2;
  h.race ??= "HUMAN"; h.archetype ??= "NEUTRAL";
  h.habits ??= { honor: rint(-pts, pts), peace: rint(-pts, pts) };
  h.abilities ??= { HIT: 1 };
  h.abilityPoints ??= Math.max(0, h.level - 1);
  h.choices ??= h.abilityPoints > 0 ? abilityChoices(h) : [];
  h.heroFx ??= emptyFx();
  h.companion ??= null; h.companionWait ??= 0;
  h.cards ??= []; h.cardTicks ??= 0; h.collection ??= [];
  h.stats.companionsLost ??= 0; h.stats.cardsUsed ??= 0;
  for (const a of h.equipment as any[]) if (a && a.phys === undefined) a.phys = 0.5;
  if (h.monster && !h.monster.fx) { h.monster.fx = emptyFx(); h.monster.abilities = { HIT: 1 }; }
  if (h.quest && !h.quest.type) h.quest.type = "DELIVERY";
  delete h.invCap;
  if (h.placeId === undefined) setPlace(h, heroPlace(h).id);
  return h as HeroState;
}

// ---------- progression ----------
function gainExp(h: HeroState, amount: number, t: number) {
  h.exp += Math.round(amount * nb(h, "GIFTED", "EXPERIENCE_MULTIPLIER", 1));
  while (h.exp >= expToNext(h.level)) {
    h.exp -= expToNext(h.level);
    h.level += 1;
    h.maxHp = Math.round((40 + (h.level - 1) * 15) * battleAttr(h.abilities, "THICK"));
    h.hp = h.maxHp;
    h.abilityPoints += 1;
    if (!h.choices.length) h.choices = abilityChoices(h);
    log(h, t, "level", `${h.name} ${v(h, "достиг", "достигла")} ${h.level}-го уровня! Здоровье восстановлено, получено очко способностей.`);
  }
}
function gainGold(h: HeroState, amount: number) { h.gold += amount; h.stats.goldEarned += amount; }

/** If the player has not chosen within a while, the hero picks an ability himself. */
function autoLearn(h: HeroState, t: number) {
  if (h.abilityPoints > 0 && rnd() < 1 / 240) {
    if (!h.choices.length) h.choices = abilityChoices(h);
    if (h.choices.length) learnAbility(h, pick(h.choices), t, false);
  }
}

// ---------- equipment ----------
const archetypePhys = (h: HeroState) => (h.archetype === "PHYSICAL" ? 0.75 : h.archetype === "MAGICAL" ? 0.25 : 0.5);
export const artifactPrice = (h: HeroState) =>
  Math.round(30 * Math.pow(h.level + 1, 1.9) * (1 + nb(h, "HUCKSTER", "BUY_BONUS", 0)));
function rollArtifact(h: HeroState, pool?: number[], powerBonus = 0): Artifact | null {
  const prefer = archetypePhys(h);
  const ids = (pool && pool.length ? pool : ARTIFACTS.map((_, i) => i)).filter((i) => ARTIFACTS[i][1] <= h.level + 5);
  const id = weighted(ids, (i) => 1.5 - Math.abs(ARTIFACTS[i][3] - prefer));
  if (id === null) return null;
  const [name, , slot, phys] = ARTIFACTS[id];
  const picky = nb(h, "PICKY", "PROBABILITY", 1);
  const rare = rnd() < 0.05 * picky ? 1.25 : rnd() < 0.005 * picky ? 1.5 : 1;
  return { name, slot, phys, power: Math.max(1, Math.round(h.level * (0.8 + rnd() * 0.4) * rare) + powerBonus) };
}
function tryEquip(h: HeroState, a: Artifact, t: number, how: string): boolean {
  const cur = h.equipment[a.slot];
  if (cur && cur.power >= a.power) return false;
  h.equipment[a.slot] = a;
  log(h, t, "loot", `${h.name} ${how}: ${a.name} (${SLOTS[a.slot]}, сила ${a.power})${cur ? ` вместо «${cur.name}»` : ""}.`, true);
  return true;
}

// ---------- battle ----------
function battleAttr(abs: Record<string, number>, ...ids: string[]) {
  let m = 1;
  for (const id of ids) if (abs[id]) m *= lvlParam(ABILITIES[id].params.MODIFIER, abs[id], 1);
  return m;
}
export function heroAttack(h: HeroState) {
  const base = 4 + h.level * 2 + gearPower(h) * 0.3;
  const phys = archetypePhys(h);
  const comp = phys * compMult(h, "PhysicDamageBonus") + (1 - phys) * compMult(h, "MagicDamageBonus");
  return Math.round(base * comp * battleAttr(h.abilities, "STRONG"));
}
export const heroDefense = (h: HeroState) => Math.round(gearPower(h) * 0.25);
const heroInitiative = (h: HeroState) => battleAttr(h.abilities, "FAST") * compMult(h, "Initiative");

function mobAbilityLevel(level: number) { return clamp(1 + Math.floor(level / 10), 1, 5); }
function spawnMonster(h: HeroState): Monster {
  const fits = MOBS.map((_, i) => i).filter((i) => MOBS[i][1] <= h.level);
  const fresh = fits.filter((i) => MOBS[i][1] >= h.level - 15);
  const mob = pick(fresh.length >= 5 ? fresh : fits);
  const level = Math.max(1, h.level + rint(-1, 1));
  const abilities: Record<string, number> = { HIT: 1 };
  for (const id of MOBS[mob][5]) abilities[id] = ABILITIES[id].maxLevel === 1 ? 1 : mobAbilityLevel(level);
  const maxHp = Math.round((15 + level * 10 + rint(0, 6)) * battleAttr(abilities, "THICK", "EXTRA_THICK", "THIN", "EXTRA_THIN"));
  const atk = (1 + level * 2.4 + Math.max(0, level - 5)) * battleAttr(abilities, "STRONG", "EXTRA_STRONG", "WEAK", "EXTRA_WEAK");
  return { name: MOBS[mob][0], type: MOBS[mob][2], mob, level, hp: maxHp, maxHp, atk, abilities, fx: emptyFx() };
}
function mobInitiative(m: Monster) { return battleAttr(m.abilities, "FAST", "EXTRA_FAST", "SLOW", "EXTRA_SLOW"); }

function startFight(h: HeroState, t: number) {
  const m = spawnMonster(h);
  if (compHas(h, "CompanionExorcist") && ["демоны", "стихийные существа"].includes(m.type) && rnd() < compMult(h, "CompanionExorcist", 1) * 0.5) {
    log(h, t, "companion", `${h.companion!.name} изгоняет встречного: ${m.name}.`);
    return;
  }
  if (habitSign(h.habits.peace) > 0 && rnd() < BALANCE.PEACEFULL_BATTLE_PROBABILITY * 4) {
    log(h, t, "habit", `${h.name} и ${m.name} мирно расходятся: ${habitText(h, "peace")} не ищет драки.`);
    return;
  }
  h.monster = m;
  h.heroFx = emptyFx();
  h.prevMode = h.mode;
  h.mode = "fight";
  log(h, t, "fight", `На пути — ${m.name} (${m.type}, ур. ${m.level}). ${h.name} вступает в бой!`);
  if (rnd() < BALANCE.KILL_BEFORE_BATTLE_PROBABILITY) {
    m.hp = 0;
    log(h, t, "fight", `${h.name} ${v(h, "сразил", "сразила")} врага первым же ударом.`);
    finishFight(h, t);
  }
}

type Side = { name: string; hp: () => number; maxHp: () => number; dmg: (x: number) => void; heal: (x: number) => void;
  basic: () => number; abilities: Record<string, number>; fx: Effects; isHero: boolean };

function chooseActive(abs: Record<string, number>): string {
  const ids = Object.keys(abs).filter((id) => ABILITIES[id]?.type === "BATTLE" && ABILITIES[id].active);
  return weighted(ids, (id) => lvlParam(ABILITIES[id].priority, abs[id], 10)) || "HIT";
}
function strike(h: HeroState, att: Side, def: Side, mult: number, t: number, verbose: boolean): number {
  let dmg = att.basic() * mult;
  if (att.fx.rage.length) dmg *= att.fx.rage.shift()!;
  if (att.abilities.BERSERK) dmg *= 1 + lvlParam(ABILITIES.BERSERK.params.MAXIMUM_BONUS, att.abilities.BERSERK) * (1 - att.hp() / att.maxHp());
  if (att.abilities.CRITICAL_HIT && rnd() < lvlParam(ABILITIES.CRITICAL_HIT.params.CRITICAL_CHANCE, att.abilities.CRITICAL_HIT)) {
    dmg *= 2;
    if (verbose) log(h, t, "fight", `${att.name}: критический удар!`);
  }
  if (att.fx.miss.length && rnd() < att.fx.miss.shift()!) return 0;
  if (def.abilities.NINJA && rnd() < lvlParam(ABILITIES.NINJA.params.MISS_PROBABILITY, def.abilities.NINJA)) return 0;
  // companion blocks a strike aimed at the hero
  if (def.isHero && h.companion) {
    const base = BALANCE.COMPANIONS_DEFEND_PROBABILITY ?? 0.1875;
    const p = base * (0.8 + 0.1 * h.companion.dedication) * (1 + 0.004 * (h.companion.coherence - 50)) * compMult(h, "CompanionBlockProbability");
    if (rnd() < p) {
      const c = h.companion;
      if (rnd() < compMult(h, "CompanionDamageProbability")) {
        let wound = BALANCE.COMPANIONS_DAMAGE_PER_WOUND;
        for (const a of compEff(h, "CompanionDamage")) if (rnd() < BALANCE.COMPANIONS_BONUS_DAMAGE_PROBABILITY) wound += a[0];
        c.hp -= wound;
      }
      if (c.hp <= 0) loseCompanion(h, t, `${c.name} ${v(h, "погиб", "погиб")}, защищая ${h.name}.`);
      return 0;
    }
  }
  const real = Math.max(1, Math.round(dmg - (def.isHero ? heroDefense(h) : 0)));
  def.dmg(real);
  return real;
}
function useAbility(h: HeroState, id: string, att: Side, def: Side, t: number) {
  const a = ABILITIES[id];
  const l = att.abilities[id] || 1;
  const p = a.params;
  const verbose = id !== "HIT";
  const say = (text: string) => { if (verbose) log(h, t, "fight", text); };
  switch (id) {
    case "STRONG_HIT": { const d = strike(h, att, def, lvlParam(p.DAMAGE_MODIFIER, l, 1), t, true); say(`${att.name} применяет «${a.name}»: ${d} урона.`); break; }
    case "INSANE_STRIKE": {
      const d = strike(h, att, def, lvlParam(p.DEFENDER_DAMAGE_MODIFIER, l, 1.5), t, true);
      const self = Math.round(att.basic() * (p.ATTACKER_DAMAGE_MODIFIER || 0.33));
      att.dmg(self);
      say(`${att.name} применяет «${a.name}»: ${d} урона врагу, ${self} себе.`); break;
    }
    case "MAGIC_MUSHROOM": att.fx.rage = [...lvlParam(p.DAMAGE_FACTORS, l, [1.5])]; say(`${att.name} впадает в ярость.`); break;
    case "SIDESTEP": def.fx.miss = [...lvlParam(p.MISS_PROBABILITIES, l, [1])]; say(`${att.name} дезориентирует противника.`); break;
    case "RUN_UP_PUSH": {
      const d = strike(h, att, def, lvlParam(p.DAMAGE_MODIFIER, l, 0.5), t, true);
      const [lo, hi] = lvlParam(p.STUN_LENGTH, l, [1, 1.5]);
      def.fx.stun = Math.round(lo + rnd() * (hi - lo));
      say(`${att.name} ошеломляет противника (${d} урона).`); break;
    }
    case "REGENERATION": { const x = Math.round(att.maxHp() * lvlParam(p.RESTORED_PERCENT, l, 0.2)); att.heal(x); say(`${att.name} восстанавливает ${x} здоровья.`); break; }
    case "FIREBALL": {
      const d = strike(h, att, def, lvlParam(p.DAMAGE_MODIFIER, l, 1.5), t, true);
      def.fx.dot = lvlParam(p.PERIODIC_DAMAGE_MODIFIERS, l, [0.2]).map((m: number) => m * att.basic());
      say(`${att.name} устраивает огненный взрыв: ${d} урона, противник горит.`); break;
    }
    case "POISON_CLOUD": def.fx.dot = lvlParam(p.PERIODIC_DAMAGE_MODIFIERS, l, [0.5]).map((m: number) => m * att.basic()); say(`${att.name} отравляет противника.`); break;
    case "VAMPIRE_STRIKE": {
      const d = strike(h, att, def, lvlParam(p.DAMAGE_FRACTION, l, 1), t, true);
      const x = Math.round(d * lvlParam(p.HEAL_FRACTION, l, 0.5)); att.heal(x);
      say(`${att.name} пьёт силы врага: ${d} урона, +${x} здоровья.`); break;
    }
    case "FREEZING": def.fx.init = [...lvlParam(p.INITIATIVE_MODIFIERS, l, [0.5])]; say(`${att.name} замедляет противника.`); break;
    case "SPEEDUP": att.fx.init = [...lvlParam(p.INITIATIVE_MODIFIERS, l, [2])]; say(`${att.name} ускоряется.`); break;
    case "CHARGE": {
      const d = strike(h, att, def, 1, t, false);
      if (def.isHero && h.inventory.length && rnd() < (p.STAFF_DESTROY_CHANCE || 0.5)) {
        const lost = h.inventory.splice(rint(0, h.inventory.length - 1), 1)[0];
        say(`${att.name} бьёт разрядом (${d} урона), сгорает ${lost.name}.`);
      } else say(`${att.name} бьёт разрядом: ${d} урона.`);
      break;
    }
    default: strike(h, att, def, 1, t, false);
  }
}
function act(h: HeroState, att: Side, def: Side, t: number) {
  if (att.fx.stun > 0) { att.fx.stun -= 1; return; }
  useAbility(h, chooseActive(att.abilities), att, def, t);
}
function applyDot(side: Side) {
  if (side.fx.dot.length) side.dmg(Math.max(1, Math.round(side.fx.dot.shift()!)));
}
function survives(h: HeroState, side: Side, t: number) {
  if (side.hp() > 0) return true;
  if (side.abilities.LAST_CHANCE && rnd() < lvlParam(ABILITIES.LAST_CHANCE.params.PROBABILITIES, side.abilities.LAST_CHANCE)) {
    side.heal(1 - side.hp());
    log(h, t, "fight", `${side.name} чудом остаётся на ногах!`);
    return true;
  }
  return false;
}

function tickFight(h: HeroState, t: number) {
  const m = h.monster!;
  const hero: Side = {
    name: h.name, hp: () => h.hp, maxHp: () => h.maxHp, dmg: (x) => { h.hp -= x; }, heal: (x) => { h.hp = Math.min(h.maxHp, h.hp + x); },
    basic: () => heroAttack(h), abilities: h.abilities, fx: h.heroFx, isHero: true,
  };
  const mob: Side = {
    name: m.name, hp: () => m.hp, maxHp: () => m.maxHp, dmg: (x) => { m.hp -= x; }, heal: (x) => { m.hp = Math.min(m.maxHp, m.hp + x); },
    basic: () => m.atk, abilities: m.abilities, fx: m.fx, isHero: false,
  };
  const hi = heroInitiative(h) * (h.heroFx.init.length ? h.heroFx.init.shift()! : 1);
  const mi = mobInitiative(m) * (m.fx.init.length ? m.fx.init.shift()! : 1);
  const order: [Side, Side][] = rnd() < hi / (hi + mi) ? [[hero, mob], [mob, hero]] : [[mob, hero], [hero, mob]];
  // extra action for the much faster side
  if (hi > mi * 1.2 && rnd() < hi / mi - 1) order.push([hero, mob]);
  if (mi > hi * 1.2 && rnd() < mi / hi - 1) order.push([mob, hero]);
  // companion strike
  if (h.companion && rnd() < (BALANCE.COMPANIONS_BATTLE_STRIKE_PROBABILITY || 0.05) * 3 * (1 + 0.2 * abilityLevel(h, "COMRADE"))) {
    const key = h.companion.abilities.find((a) => COMPANION_ABILITIES[a]?.kind.startsWith("BattleAbility:"));
    const ab = key ? COMPANION_ABILITIES[key].kind.split(":")[1] : "HIT";
    const comp: Side = { ...hero, name: h.companion.name, abilities: { [ab]: 1 }, fx: emptyFx(), isHero: false, heal: () => undefined, dmg: () => undefined };
    useAbility(h, ab, comp, mob, t);
  }
  for (const [a, d] of order) {
    if (!h.monster) return;
    act(h, a, d, t);
    if (!survives(h, mob, t)) { m.hp = 0; finishFight(h, t); return; }
    if (!survives(h, hero, t)) { heroDies(h, t, m.name); return; }
  }
  applyDot(mob); applyDot(hero);
  if (!survives(h, mob, t)) { m.hp = 0; finishFight(h, t); return; }
  if (!survives(h, hero, t)) heroDies(h, t, m.name);
}

function heroDies(h: HeroState, t: number, killer: string) {
  if (tryPotion(h, t)) return;
  h.hp = 0;
  h.stats.deaths += 1;
  const lost = Math.floor(h.gold * 0.1);
  h.gold -= lost;
  log(h, t, "death", `${killer} оказывается сильнее. ${h.name} ${v(h, "пал", "пала")} в бою${lost ? ` и ${v(h, "потерял", "потеряла")} ${lost} зол.` : "."}`);
  h.monster = null; h.quest = null; h.mode = "dead"; h.heroFx = emptyFx();
  h.modeTicks = 8;
}

function finishFight(h: HeroState, t: number) {
  const m = h.monster!;
  h.stats.kills += 1;
  const gold = rint(1, 4) * m.level;
  gainGold(h, gold);
  log(h, t, "fight", `Победа над врагом: ${m.name}. +${4 + m.level * 3} опыта, +${gold} зол.`);
  gainExp(h, 4 + m.level * 3, t);
  companionCoherence(h, 0.01);
  if (h.companion && compHas(h, "CompanionEatCorpses") && !["конструкты", "нежить", "демоны", "стихийные существа"].includes(m.type) && rnd() < 0.3) {
    const x = healCompanion(h, 5);
    if (x) log(h, t, "companion", `${h.companion.name} подкрепляется трофеем (+${x} здоровья).`);
  }
  const lootMult = compMult(h, "LootProbability") * (habitSign(h.habits.peace) < 0 ? 1.2 : 1);
  if (rnd() < 0.06) {
    const a = rollArtifact(h, MOBS[m.mob][4]);
    if (a && !tryEquip(h, a, t, `${v(h, "добыл", "добыла")} артефакт`) && h.inventory.length < bagSize(h)) {
      h.inventory.push({ name: a.name, price: a.power * 8 });
      log(h, t, "loot", `${h.name} ${v(h, "добыл", "добыла")} артефакт «${a.name}», но свой лучше. Пойдёт на продажу.`);
    }
  } else if (rnd() < (BALANCE.GET_LOOT_PROBABILITY || 0.5) * 1.2 * lootMult) findLoot(h, t, m);
  if (h.quest?.huntMob === m.name && h.quest.huntLeft) {
    h.quest.huntLeft -= 1;
    h.quest.progress = h.quest.length - h.quest.huntLeft;
  }
  h.monster = null;
  h.heroFx = emptyFx();
  h.mode = h.prevMode === "fight" ? "travel" : h.prevMode;
  if (h.mode === "travel" && !h.quest) h.mode = "return";
}

// ---------- loot / potions ----------
function tryPotion(h: HeroState, t: number): boolean {
  if (h.potions <= 0) return false;
  h.potions -= 1;
  h.hp = Math.min(h.maxHp, Math.max(h.hp, 0) + Math.ceil(h.maxHp * 0.5));
  log(h, t, "flavor", `${h.name} ${v(h, "выпил", "выпила")} зелье и снова бодр${v(h, "", "а")}.`);
  return true;
}
function findLoot(h: HeroState, t: number, from?: Monster) {
  const pool = from ? MOBS[from.mob][3] : MOBS[pick(MOBS.map((_, i) => i).filter((i) => MOBS[i][1] <= h.level))][3];
  const item: Item = { name: pick(pool), price: rint(2, 6) * (from ? from.level : h.level) };
  if (h.inventory.length >= bagSize(h)) {
    if (!from) log(h, t, "loot", `${h.name} ${v(h, "нашёл", "нашла")} ${item.name}, но сумка уже полна.`);
    return;
  }
  h.inventory.push(item);
  log(h, t, "loot", from ? `С врага ${h.name} ${v(h, "снял", "сняла")}: ${item.name}.` : `${h.name} ${v(h, "подобрал", "подобрала")} с земли: ${item.name}.`);
}

// ---------- quests (questgen types) ----------
const CHOICES: Record<string, { habit: "honor" | "peace"; options: [string, string] }> = {
  CARAVAN: { habit: "honor", options: ["ограбить караван", "честно охранять караван"] },
  DELIVERY: { habit: "honor", options: ["присвоить посылку", "доставить посылку в целости"] },
  SPYING: { habit: "honor", options: ["сдать сведения тому, кто больше заплатит", "передать сведения заказчику"] },
  COLLECT_DEBT: { habit: "peace", options: ["выбить долг силой", "договориться миром"] },
};
const QUEST_TEXT: Record<string, (h: HeroState, mob: string) => string> = {
  SPYING: (h) => `Шпионаж: разузнать, что замышляют в городе ${destName(h)}`,
  HUNT: (_h, mob) => `Охота: добыть трёх существ «${mob}»`,
  HOMETOWN: () => "Посетить родной город и навестить старых друзей",
  SEARCH_SMITH: () => "Найти кузнеца и привести снаряжение в порядок",
  DELIVERY: (h) => `Доставка: отнести посылку в город ${destName(h)}`,
  CARAVAN: (h) => `Караван: сопроводить обоз до города ${destName(h)}`,
  COLLECT_DEBT: () => "Вернуть долг у нерадивого должника",
  HELP_FRIEND: () => "Помочь соратнику в его делах",
  INTERFERE_ENEMY: () => "Навредить давнему противнику",
  HELP: () => "Помочь горожанам с их бедой",
  PILGRIMAGE: () => "Паломничество к святым местам",
};
let questDest = 0;
const destName = (_h: HeroState) => PLACES[questDest].name;
function newQuest(h: HeroState, t: number) {
  const types = QUEST_TYPES.map((q) => q[0]);
  const selfish = nb(h, "SELFISH", "MULTIPLIER", 0);
  const type = weighted(types, (q) => q === "PILGRIMAGE" ? 0.4 : q === "HOMETOWN" ? 1 + selfish * 2 : q === "HUNT" && h.level < 3 ? 0 : 1)!;
  const mob = MOBS[pick(MOBS.map((_, i) => i).filter((i) => MOBS[i][1] <= h.level))][0];
  // world: the quest leads to a real city along roads; length, speed and danger come from the route
  const here = heroPlace(h).id;
  questDest = type === "HOMETOWN" || type === "HUNT" || type === "SEARCH_SMITH" ? here : questDestination(here, rnd);
  const f = routeFactors(route(here, questDest));
  const cells = questDest === here ? rint(12, 20) : f.length;
  const length = Math.round((Math.max(10, cells / Math.max(0.3, f.speed)) + h.level) * (type === "PILGRIMAGE" ? 2 : 1));
  const reward = Math.round((15 + h.level * 8) * nb(h, "CHARISMA", "MULTIPLIER", 1) * (1 + 0.05 * abilityLevel(h, "CHARISMA") + 0.05 * abilityLevel(h, "DIPLOMATIC")));
  const q: Quest = { type, title: QUEST_TEXT[type]?.(h, mob) ?? QUEST_TYPES.find((x) => x[0] === type)![1], length, progress: 0, reward,
    placeId: questDest, speed: questDest === here ? 1 : f.speed, danger: questDest === here ? 1 : f.danger };
  if (CHOICES[type]) q.choice = { ...CHOICES[type], at: Math.floor(length / 2) };
  if (type === "HUNT") { q.huntMob = mob; q.huntLeft = 3; q.length = 3; }
  h.quest = q;
  h.mode = "travel"; h.modeTicks = 0;
  log(h, t, "quest", `Новое задание: «${q.title}». ${h.name} отправляется в путь.`);
}
function resolveChoice(h: HeroState, t: number) {
  const q = h.quest!, c = q.choice!;
  const sign = habitSign(h.habits[c.habit]);
  const own: 0 | 1 = sign > 0 ? 1 : sign < 0 ? 0 : (rnd() < 0.5 ? 0 : 1);
  const picked: 0 | 1 = c.vote ?? own;
  c.picked = picked;
  const dir = picked === 1 ? 1 : -1;
  const delta = c.vote !== undefined ? BALANCE.HABITS_ACTIVE_DELTA : 1;
  changeHabit(h, c.habit, dir * delta);
  if (picked === own && sign !== 0) q.reward = Math.round(q.reward * 1.25); // HABIT_QUEST_REWARD bonus
  log(h, t, "habit", `${h.name} ${v(h, "решил", "решила")} ${c.options[picked]}${c.vote !== undefined ? " (по воле Янтарного духа)" : ""}. Теперь ${v(h, "он", "она")} — ${habitText(h, c.habit)}.`, true);
}
function completeQuest(h: HeroState, t: number) {
  const q = h.quest!;
  h.stats.quests += 1;
  let reward = q.reward;
  gainGold(h, reward);
  const exp = Math.round((20 + h.level * 15) * (1 + (q.placeId !== undefined ? placeAttr(q.placeId, "EXPERIENCE_BONUS") : 0)));
  if (q.placeId !== undefined) setPlace(h, q.placeId);
  log(h, t, "quest", `Задание «${q.title}» выполнено! Награда: ${reward} зол. и ${exp} опыта.`, true);
  gainExp(h, exp, t);
  companionCoherence(h, 0.1);
  if (rnd() < (BALANCE.ARTIFACT_FOR_QUEST_PROBABILITY || 0.2) + nb(h, "BUSINESSMAN", "PROBABILITY", 0) || q.type === "SEARCH_SMITH") {
    const a = rollArtifact(h, undefined, q.type === "SEARCH_SMITH" ? 2 : 0);
    if (a) tryEquip(h, a, t, `${v(h, "получил", "получила")} в награду`);
  }
  if (q.type === "PILGRIMAGE") { h.energy = Math.min(MAX_ENERGY, h.energy + 30); log(h, t, "spirit", "Паломничество укрепило связь с Янтарным духом: +30 силы.", true); }
  h.mode = "return";
  h.modeTicks = Math.ceil(q.length / 3);
}

// ---------- town ----------
function enterTown(h: HeroState, t: number) {
  h.mode = "town"; h.modeTicks = 0; h.quest = null;
  const place = heroPlace(h);
  setPlace(h, place.id);
  log(h, t, "town", `${h.name} ${v(h, "добрался", "добралась")} до города ${h.town}.`);
  enterTownEffects(h, t, place.id);
}
/** world hook: city attributes on entering — tax, healing of a resort (game/places: TAX, HERO_REGEN_CHANCE, COMPANION_REGEN_CHANCE) */
function enterTownEffects(h: HeroState, t: number, id: number) {
  const tax = Math.floor(h.gold * placeAttr(id, "TAX"));
  if (tax > 0) { h.gold -= tax; log(h, t, "town", `В городе ${h.town} действует пошлина: ${h.name} ${v(h, "отдал", "отдала")} ${tax} зол.`); }
  if (h.hp < h.maxHp && rnd() < placeAttr(id, "HERO_REGEN_CHANCE")) { h.hp = h.maxHp; log(h, t, "town", `Целебный воздух ${placeForm(id, 1)} затянул все раны.`); }
  if (h.companion && rnd() < placeAttr(id, "COMPANION_REGEN_CHANCE")) healCompanion(h, Math.round(h.companion.maxHp * 0.25));
}
function companionInTown(h: HeroState, t: number) {
  const c = h.companion;
  if (!c) return;
  for (const [a, b] of compEff(h, "CompanionEat")) {
    const cost = Math.round(h.level * 3 * (a + b) * compMult(h, "CompanionEatDiscount") * (1 - 0.1 * abilityLevel(h, "ECONOMIC")));
    if (cost > 0) { h.gold = Math.max(0, h.gold - cost); log(h, t, "companion", `${h.name} тратит ${cost} зол. на еду для ${c.name}.`); }
  }
  if (compHas(h, "CompanionStealMoney") && rnd() < 0.5) { const g = rint(1, 3) * h.level; gainGold(h, g); log(h, t, "companion", `${c.name} стащил${""} у зевак ${g} зол.`); }
  if (compHas(h, "CompanionStealItem") && rnd() < 0.2) findLoot(h, t);
  if (compHas(h, "CompanionDrinkArtifact") && h.inventory.length && rnd() < 0.3) {
    const it = h.inventory.splice(rint(0, h.inventory.length - 1), 1)[0];
    log(h, t, "companion", `${c.name} пропивает ${it.name} из сумки.`);
  }
  if ((compHas(h, "Unsociable") && rnd() < BALANCE.COMPANIONS_LEAVE_IN_PLACE) || (c.abilities.includes("временный") && rnd() < 0.02)) {
    loseCompanion(h, t, `${c.name} решает остаться в городе и покидает ${h.name}.`);
  }
}
function tickTown(h: HeroState, t: number) {
  if (h.modeTicks === 0) {
    if (h.inventory.length) {
      const mult = (1 - nb(h, "HUCKSTER", "BUY_BONUS", 0)) * (habitSign(h.habits.honor) < 0 ? 1.15 : 1) * (1 + placeAttr(heroPlace(h).id, "SELL_PRICE"));
      const sum = Math.round(h.inventory.reduce((s, i) => s + i.price, 0) * mult);
      log(h, t, "town", `${h.name} ${v(h, "продал", "продала")} добычу (${h.inventory.length} шт.) за ${sum} зол.`);
      gainGold(h, sum);
      h.inventory = [];
    }
    companionInTown(h, t);
  }
  if (h.modeTicks === 1) {
    const price = Math.max(1, Math.round(artifactPrice(h) * (1 + placeAttr(heroPlace(h).id, "BUY_PRICE"))));
    const dandy = nb(h, "DANDY", "PRIORITY_MULTIPLIER", 1);
    if (h.gold >= price + POTION_PRICE * 2 / dandy) {
      let slot = h.equipment.findIndex((a) => !a);
      if (slot < 0) slot = h.equipment.reduce((w, a, i, arr) => (a!.power < arr[w]!.power ? i : w), 0);
      const ids = ARTIFACTS.map((_, i) => i).filter((i) => ARTIFACTS[i][2] === slot && ARTIFACTS[i][1] <= h.level + 5);
      const a = rollArtifact(h, ids);
      if (a && (!h.equipment[slot] || h.equipment[slot]!.power < a.power)) { h.gold -= price; tryEquip(h, a, t, `${v(h, "купил", "купила")} за ${price} зол.`); }
    }
    let bought = 0;
    while (h.potions < 3 && h.gold >= POTION_PRICE) { h.gold -= POTION_PRICE; h.potions += 1; bought += 1; }
    if (bought) log(h, t, "town", `${h.name} ${v(h, "запасся", "запаслась")} зельями (+${bought}).`);
  }
  if (h.modeTicks === 2 && rnd() < 0.5) {
    // religion ceremony: the hero prays to the Keeper (here: the Amber spirit)
    let gain = 3;
    if (compHas(h, "DoubleReligionProfit") && rnd() < compMult(h, "DoubleReligionProfit", 1) + 0.1) gain *= 2;
    h.energy = Math.min(MAX_ENERGY, h.energy + gain);
    log(h, t, "spirit", `${h.name} возносит хвалу Янтарному духу (+${gain} силы).`);
  }
  if (h.modeTicks === 3 && rnd() < 0.4) log(h, t, "flavor", `${h.name} в городе: ${pick(DONOTHING)}.`);
  const rest = compMult(h, "RestLenght");
  h.hp = Math.min(h.maxHp, h.hp + Math.ceil((h.maxHp * 0.2) / rest));
  if (h.companion) {
    let heal = BALANCE.COMPANIONS_HEAL_AMOUNT / 4;
    heal *= 1 + 0.25 * (abilityLevel(h, "HEALING") + abilityLevel(h, "MAGE_MECHANICS") + abilityLevel(h, "WITCHCRAFT"));
    if (compHas(h, "CompanionRegenerate")) heal *= 1.5;
    const got = healCompanion(h, Math.round(heal));
    if (got && compHas(h, "CompanionExpPerHeal") && rnd() < 0.3) gainExp(h, 2, t);
  }
  h.modeTicks += 1;
  const idle = Math.round(4 * compMult(h, "IDLELenght"));
  if (h.modeTicks >= idle && h.hp >= h.maxHp) newQuest(h, t);
}

// ---------- travel ----------
function lowHp(h: HeroState) { return h.hp < h.maxHp * 0.3; }
function moveSpeed(h: HeroState) { return nb(h, "WANDERER", "SPEED_MULTIPLIER", 1) * compMult(h, "Speed") * (1 + 0.1 * abilityLevel(h, "WALKER") * (h.companion ? 1 : 0)); }
function encounterChance(h: HeroState, base: number) {
  if (compHas(h, "Deathy")) return base * 0.05;
  let add = 0;
  for (const [a, b = a] of compEff(h, "BattleProbability")) add += a + (b - a) * (h.companion!.coherence / 100);
  return Math.max(0, base * (1 + add));
}
function travelEvents(h: HeroState, t: number) {
  const r = rnd();
  if (r < encounterChance(h, 0.15 * (h.quest?.danger ?? 1))) { startFight(h, t); return; }
  if (r < 0.27) log(h, t, "flavor", flavor(h));
  else if (r < 0.34) findLoot(h, t);
  if (rnd() < 2 / TICKS_PER_DAY * 4) findCollectionItem(h, t);
  if (rnd() < (BALANCE.HABIT_EVENTS_IN_DAY ?? 1.33) / TICKS_PER_DAY * 3) habitEvent(h, t);
  if (h.companion && compHas(h, "CompanionSayWisdom") && rnd() < 0.01) { gainExp(h, 3, t); log(h, t, "companion", `${h.companion.name} делится мудростью (+3 опыта).`); }
}
function tickTravel(h: HeroState, t: number) {
  const q = h.quest!;
  if (lowHp(h) && !tryPotion(h, t)) {
    h.mode = "return"; h.modeTicks = Math.max(3, Math.ceil(q.progress / 2));
    log(h, t, "quest", `${h.name} ${v(h, "изранен", "изранена")} и поворачивает к городу, отложив задание.`);
    return;
  }
  if (q.type !== "HUNT") {
    let step = moveSpeed(h) * (q.speed ?? 1);
    if (h.companion && (compHas(h, "CompanionTeleport") || compHas(h, "CompanionFly")) && rnd() < 0.05) {
      step += 3; log(h, t, "companion", `${h.companion.name} переносит ${h.name} вперёд по дороге.`);
    }
    q.progress = Math.min(q.length, q.progress + step);
    if (q.choice && q.choice.picked === undefined && q.progress >= q.choice.at) resolveChoice(h, t);
  } else if (rnd() < 0.35) {
    // hunting: look for the prey
    const m = spawnMonster(h);
    const idx = MOBS.findIndex((x) => x[0] === q.huntMob);
    if (idx >= 0) Object.assign(m, { name: MOBS[idx][0], type: MOBS[idx][2], mob: idx });
    h.monster = m; h.heroFx = emptyFx(); h.prevMode = "travel"; h.mode = "fight";
    log(h, t, "fight", `${h.name} ${v(h, "выследил", "выследила")} добычу: ${m.name}.`);
    return;
  }
  if (q.progress >= q.length) { completeQuest(h, t); return; }
  travelEvents(h, t);
  if (h.inventory.length >= bagSize(h) && h.mode === "travel" && rnd() < 0.3) {
    h.mode = "return"; h.modeTicks = Math.max(3, Math.ceil(q.progress / 2));
    log(h, t, "town", `Сумка ломится от добра. ${h.name} идёт в город торговать.`);
  }
}
function tickReturn(h: HeroState, t: number) {
  if (lowHp(h)) tryPotion(h, t);
  h.modeTicks -= moveSpeed(h);
  if (h.modeTicks <= 0) { enterTown(h, t); return; }
  const r = rnd();
  if (r < encounterChance(h, 0.08)) startFight(h, t);
  else if (r < 0.18) log(h, t, "flavor", flavor(h));
}
function tickDead(h: HeroState, t: number) {
  h.modeTicks -= 1;
  if (h.modeTicks <= 0) revive(h, t, `${h.name} ${v(h, "очнулся", "очнулась")} в храме. Жизнь продолжается!`);
}
function revive(h: HeroState, t: number, text: string) {
  h.hp = Math.ceil(h.maxHp * 0.5); h.mode = "town"; h.modeTicks = 0; setPlace(h, heroPlace(h).id);
  log(h, t, "town", text);
}

// ---------- collection / habit events ----------
function findCollectionItem(h: HeroState, t: number) {
  const missing = COLLECTION.map((_, i) => i).filter((i) => !h.collection.includes(i));
  if (!missing.length) return;
  const i = pick(missing);
  h.collection.push(i);
  const [book, , title] = COLLECTION[i];
  log(h, t, "collection", `${h.name} ${v(h, "нашёл", "нашла")} страницу из «${book}»: «${title}».`);
}
function habitEvent(h: HeroState, t: number) {
  const kind = rnd() < 0.5 ? "honor" : "peace";
  const s = habitSign(h.habits[kind]);
  if (!s) return;
  const r = rnd() * 11; // priorities: nothing 4, money 4, artifact 2, experience 1
  const what = kind === "honor"
    ? (s > 0 ? "помогает путнику и получает благодарность" : "обманывает простака")
    : (s > 0 ? "мирит поссорившихся крестьян" : "задирает прохожих и отбирает у них");
  if (r < 4) log(h, t, "habit", `${h.name} ${what}.`);
  else if (r < 8) { const g = 5 * h.level; gainGold(h, g); log(h, t, "habit", `${h.name} ${what}: +${g} зол.`); }
  else if (r < 10) { const a = rollArtifact(h); if (a && !tryEquip(h, a, t, `${what} и получает`)) log(h, t, "habit", `${h.name} ${what}.`); }
  else { gainExp(h, 10 + h.level * 2, t); log(h, t, "habit", `${h.name} ${what} и набирается опыта.`); }
}

const FLAVOR: ((h: HeroState) => string)[] = [
  (h) => `${h.name} насвистывает песенку про трёх ежей.`,
  (h) => `${h.name} ${v(h, "нашёл", "нашла")} на тропе подкову и ${v(h, "загадал", "загадала")} желание.`,
  (h) => `${h.name} спорит с вороной о погоде. Ворона побеждает.`,
  (h) => `${h.name} ${v(h, "остановился", "остановилась")} полюбоваться закатом цвета янтаря.`,
  (h) => `${h.name} пересчитывает монеты. Опять не сходится.`,
  (h) => `${h.name} делится сухарём с бродячим псом.`,
  (h) => `${h.name} пишет на камне: «Здесь был${v(h, "", "а")} ${h.name}».`,
  (h) => `${h.name} чувствует, что Янтарный дух за ${v(h, "ним", "ней")} присматривает.`,
  (h) => `${h.name} ${v(h, "сочинил", "сочинила")} стишок про ${h.equipment[0]?.name ?? "свои кулаки"}.`,
  (h) => `${h.name} ${v(h, "заблудился", "заблудилась")}, но делает вид, что так и задумано.`,
  (h) => h.companion ? `${h.name} и ${h.companion.name} делят привал у костра.` : `${h.name} скучает без спутника.`,
  (h) => `${h.name}, ${habitText(h, "honor")} и ${habitText(h, "peace")}, шагает дальше.`,
];
const flavor = (h: HeroState) => pick(FLAVOR)(h);

// ---------- cards ----------
const PLAYABLE = new Set(["AddGold", "AddExperience", "GetArtifact", "InstantMonsterKill", "HealCompanion", "GetCompanion", "ChangeHabit",
  "AddCompanionExpirence", "ShortTeleport", "LongTeleport", "SharpRandomArtifact", "SharpAllArtifacts", "RepairRandomArtifact",
  "RepairAllArtifacts", "UpgradeArtifact", "CancelQuest", "ResetAbilities", "ReleaseCompanion", "Regeneration", "StopIdleness",
  "GiveCommonCards", "KeepersGoods", "ChangeAbilitiesChoices"]);
export const cardPlayable = (i: number) => PLAYABLE.has(CARDS[i].effect);
function drawCard(maxRarity = 4): number {
  const ids = CARDS.map((_, i) => i).filter((i) => cardPlayable(i) && CARDS[i].rarity <= maxRarity);
  return weighted(ids, (i) => [100, 30, 10, 3, 1][CARDS[i].rarity])!;
}
const argLevel = (args: string) => Number(/level=(\d+)/.exec(args)?.[1] ?? 1);
export function useCard(h: HeroState, handIndex: number, t: number): string | null {
  const id = h.cards[handIndex];
  if (id === undefined) return "Карты нет";
  const c = CARDS[id];
  const lvl = argLevel(c.args) || c.rarity + 1;
  const pow = [1, 2, 4, 8, 16][lvl - 1] ?? 1;
  const say = (s: string) => log(h, t, "card", `Карта «${c.title}»: ${s}`);
  switch (c.effect) {
    case "AddGold": case "KeepersGoods": { const g = 10 * h.level * pow; gainGold(h, g); say(`+${g} зол.`); break; }
    case "AddExperience": { const e = Math.round(expToNext(h.level) * 0.05 * pow); gainExp(h, e, t); say(`+${e} опыта.`); break; }
    case "GetArtifact": { const a = rollArtifact(h, undefined, c.rarity * 2); if (a) { h.equipment[a.slot] = a; say(`${a.name} (${SLOTS[a.slot]}, сила ${a.power}).`); } break; }
    case "InstantMonsterKill": if (h.mode !== "fight" || !h.monster) return "Сейчас нет врага"; h.monster.hp = 0; say(`${h.monster.name} повержен.`); finishFight(h, t); break;
    case "HealCompanion": if (!h.companion) return "У героя нет спутника"; say(`спутник исцелён на ${healCompanion(h, 25 * lvl * lvl)}.`); break;
    case "GetCompanion": giveCompanion(h, t, Math.min(4, c.rarity), Math.min(4, c.rarity)); say("новый спутник."); break;
    case "ChangeHabit": { const k = rnd() < 0.5 ? "honor" : "peace"; const d = (rnd() < 0.5 ? -1 : 1) * 25 * pow; changeHabit(h, k, d); say(`${k === "honor" ? "честь" : "миролюбие"} ${d > 0 ? "+" : ""}${d}.`); break; }
    case "AddCompanionExpirence": if (!h.companion) return "У героя нет спутника"; companionCoherence(h, 2 * pow); say("слаженность со спутником выросла."); break;
    case "ShortTeleport": case "LongTeleport": {
      if (!h.quest || h.mode !== "travel") return "Герой сейчас не в пути";
      const step = c.effect === "LongTeleport" ? h.quest.length : Math.ceil(h.quest.length / 3);
      h.quest.progress = Math.min(h.quest.length - (h.quest.type === "HUNT" ? h.quest.length : 0), h.quest.progress + step);
      say("герой перенесён вперёд."); break;
    }
    case "SharpRandomArtifact": case "RepairRandomArtifact": case "UpgradeArtifact": {
      const own = h.equipment.filter(Boolean) as Artifact[];
      if (!own.length) return "У героя нет снаряжения";
      const a = pick(own); a.power += c.effect === "UpgradeArtifact" ? 3 : 1; say(`${a.name} усилен до ${a.power}.`); break;
    }
    case "SharpAllArtifacts": case "RepairAllArtifacts": { for (const a of h.equipment) if (a) a.power += 1; say("всё снаряжение усилено."); break; }
    case "CancelQuest": if (!h.quest) return "У героя нет задания"; say(`задание «${h.quest.title}» отменено.`); h.quest = null; h.mode = "return"; h.modeTicks = 2; break;
    case "ResetAbilities": { const n = Object.keys(h.abilities).reduce((s, k) => s + (k === "HIT" ? 0 : h.abilities[k]), 0); h.abilities = { HIT: 1 }; h.abilityPoints += n; h.choices = abilityChoices(h); say(`способности сброшены, очков: ${h.abilityPoints}.`); break; }
    case "ChangeAbilitiesChoices": if (h.abilityPoints <= 0) return "Нет свободных очков способностей"; h.choices = abilityChoices(h); say("варианты способностей обновлены."); break;
    case "ReleaseCompanion": if (!h.companion) return "У героя нет спутника"; loseCompanion(h, t, `${h.companion.name} отпущен на все четыре стороны.`); h.stats.companionsLost -= 1; break;
    case "Regeneration": h.hp = h.maxHp; say("здоровье восстановлено."); break;
    case "StopIdleness": if (h.mode !== "town") return "Герой не в городе"; h.hp = h.maxHp; newQuest(h, t); say("снова в путь!"); break;
    case "GiveCommonCards": { const n = [2, 3, 4, 5][Math.max(0, lvl - 2)] ?? 2; for (let i = 0; i < n && h.cards.length < MAX_CARDS + 5; i++) h.cards.push(drawCard(0)); say(`+${n} обычных карт.`); break; }
    default: return "Эта карта пока не работает (политика и кланы — этап 2)";
  }
  h.cards.splice(handIndex, 1);
  h.stats.cardsUsed += 1;
  return null;
}

// ---------- main loop ----------
export function step(h: HeroState, t: number) {
  h.stats.ticks += 1;
  h.energy = Math.min(MAX_ENERGY, h.energy + ENERGY_PER_TICK);
  h.cardTicks += 1;
  if (h.cardTicks >= CARD_EVERY_TICKS) {
    h.cardTicks = 0;
    if (h.cards.length < MAX_CARDS) { const c = drawCard(); h.cards.push(c); log(h, t, "card", `Янтарному духу выпала карта «${CARDS[c].title}».`); }
  }
  if (!h.companion && h.mode !== "dead") {
    h.companionWait += 1;
    if (h.companionWait > 6 * 240 && rnd() < 1 / ((BALANCE.COMPANIONS_GIVE_COMPANION_AFTER || 24) * 240)) giveCompanion(h, t, 0, 2);
  }
  if (h.companion && rnd() < 0.02) for (const a of h.companion.abilities) {
    const e = COMPANION_ABILITIES[a];
    if (e?.kind.startsWith("ChangeHabits")) {
      const [, which, src] = e.kind.split(":");
      const k = which === "HONOR" ? "honor" : "peace";
      const dir = /DISHONORABLE|AGGRESSIVE/.test(src) ? -1 : /HONORABLE|PEACEFULL/.test(src) ? 1 : -Math.sign(h.habits[k]);
      changeHabit(h, k, dir * 1);
    }
  }
  autoLearn(h, t);
  switch (h.mode) {
    case "town": return tickTown(h, t);
    case "travel": return h.quest ? tickTravel(h, t) : enterTown(h, t);
    case "return": return tickReturn(h, t);
    case "fight": return h.monster ? tickFight(h, t) : ((h.mode = "return"), (h.modeTicks = 3), undefined);
    case "dead": return tickDead(h, t);
  }
}

/** "14 ч 5 мин", "2 сут 3 ч", "25 мин". */
export function durationText(sec: number) {
  const d = Math.floor(sec / 86400), hr = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  if (d) return `${d} сут${hr ? ` ${hr} ч` : ""}`;
  if (hr) return `${hr} ч${m ? ` ${m} мин` : ""}`;
  return `${m} мин`;
}

export function advance(h: HeroState, lastTick: number, now: number): number {
  let ticks = Math.floor((now - lastTick) / (TICK_SEC * 1000));
  if (ticks <= 0) return lastTick;
  let start = lastTick;
  if (ticks > MAX_CATCHUP_TICKS) { start = now - MAX_CATCHUP_TICKS * TICK_SEC * 1000; ticks = MAX_CATCHUP_TICKS; }
  const capped = start > lastTick;
  const before = { ...h.stats, level: h.level, coll: h.collection.length, gear: gearPower(h), cards: h.cards.length + h.stats.cardsUsed, companion: h.companion?.name };
  for (let i = 1; i <= ticks; i++) step(h, start + i * TICK_SEC * 1000);
  if (ticks >= 40) {
    const n = (x: number) => x.toLocaleString("ru-RU");
    const parts = [`побед: ${n(h.stats.kills - before.kills)}`, `заданий: ${n(h.stats.quests - before.quests)}`, `золота добыто: ${n(h.stats.goldEarned - before.goldEarned)}`];
    if (h.level > before.level) parts.push(`уровень: ${before.level} → ${h.level}`);
    if (gearPower(h) > before.gear) parts.push(`сила снаряжения: ${before.gear} → ${gearPower(h)}`);
    if (h.stats.deaths > before.deaths) parts.push(`смертей: ${h.stats.deaths - before.deaths}`);
    if (h.collection.length > before.coll) parts.push(`страниц коллекции: +${h.collection.length - before.coll}`);
    const newCards = h.cards.length + h.stats.cardsUsed - before.cards;
    if (newCards > 0) parts.push(`новых карт: ${newCards}`);
    if (h.companion?.name !== before.companion) parts.push(h.companion ? `новый спутник: ${h.companion.name}` : `спутник ${before.companion} ушёл`);
    const span = capped ? `больше 3 суток; герой прожил последние 3 из них` : durationText(ticks * TICK_SEC);
    log(h, now, "away", `Пока Янтарный дух дремал (${span}): ${parts.join(", ")}.`, true, lastTick);
  }
  return start + ticks * TICK_SEC * 1000;
}

// ---------- player actions ----------
export function bless(h: HeroState, t: number): string | null {
  if (h.energy < HELP_COST) return "Недостаточно янтарной силы";
  h.energy -= HELP_COST;
  if (rnd() < 0.25 && h.cards.length < MAX_CARDS) { const c = drawCard(); h.cards.push(c); log(h, t, "card", `Вместе с благословением выпала карта «${CARDS[c].title}».`); }
  if (h.mode === "dead") { revive(h, t, `Янтарный свет вернул ${h.name} к жизни прямо на месте!`); h.hp = h.maxHp; }
  else if (h.mode === "fight" && h.monster) {
    const dmg = Math.ceil(h.monster.maxHp * 0.6);
    h.monster.hp -= dmg;
    log(h, t, "spirit", `С неба ударил янтарный луч: ${h.monster.name} теряет ${dmg} здоровья!`);
    if (h.monster.hp <= 0) { h.monster.hp = 0; finishFight(h, t); }
  } else if (h.hp < h.maxHp) { h.hp = h.maxHp; log(h, t, "spirit", `${h.name} чувствует тёплое сияние. Раны затянулись.`); }
  else if (h.companion && h.companion.hp < h.companion.maxHp) { healCompanion(h, 50); log(h, t, "spirit", `Янтарный свет исцеляет ${h.companion.name}.`); }
  else { gainGold(h, 5 * h.level); log(h, t, "spirit", `${h.name} ${v(h, "нашёл", "нашла")} в кармане ${5 * h.level} зол., которых там точно не было.`); }
  return null;
}
export function vote(h: HeroState, option: 0 | 1): string | null {
  const c = h.quest?.choice;
  if (!c || c.picked !== undefined) return "Сейчас нет выбора в задании";
  c.vote = option;
  return null;
}
