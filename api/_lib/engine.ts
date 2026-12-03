// Amber Tails — ZPG simulation engine (v2).
// Pure TypeScript: runs in the Vercel function api/game.ts; types are shared with the client.
// Mechanics and data are ported from The Tale (https://github.com/the-tale), BSD-3-Clause — see NOTICE.md
// and docs/THE_TALE_PORT.md for what is ported and how.
import {
  ABILITIES, ARCHETYPES, ARTIFACT_EFFECTS, ARTIFACT_RENAMES, ARTIFACTS, BALANCE, CARDS, COMPANION_TRAIT_RENAMES, COLLECTION, COMPANION_ABILITIES, COMPANIONS,
  DONOTHING, HABITS, MOB_RENAMES, MOBS, QUEST_TYPES, RACES, SLOTS,
} from "./tale.js";
import { getWorld, heroPlace, personById, PERSONS, placeAttr, placeInfo, placeByName, placeForm, PLACES, questDestination, questPerson, questPower, randomPlace, route, routeFactors, type WorldAction as WorldActionBase } from "./world.js";
import { beingCode, LIVING_BEINGS, raceTitle } from "./setting.js";
export { ABILITIES, ARCHETYPES, ARTIFACT_EFFECTS, CARDS, COLLECTION, COMPANION_ABILITIES, HABITS, RACES, SLOTS };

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

// ---------- The Tale balance formulas (game/balance/formulas.py, power.py) ----------
const B = BALANCE;
/** how many The Tale turns (10 s) fit into one of our ticks (15 s) */
const TT_TURNS_PER_TICK = TICK_SEC / B.TURN_DELTA;
const ttTicks = (turns: number) => Math.max(1, Math.round(turns / TT_TURNS_PER_TICK));
/** hp_on_lvl */
export const hpOnLevel = (lvl: number) => Math.floor(B.INITIAL_HP + B.HP_PER_LVL * (lvl - 1));
/** mob_hp_to_lvl */
const mobHpToLevel = (lvl: number) => Math.floor(hpOnLevel(lvl) * B.MOB_HP_MULTIPLIER);
/** expected_damage_to_hero_per_hit */
const damageToHeroPerHit = (lvl: number) => hpOnLevel(lvl) * B.DAMAGE_TO_HERO_PER_HIT_FRACTION;
/** expected_damage_to_mob_per_hit */
const damageToMobPerHit = (lvl: number) => mobHpToLevel(lvl) * B.DAMAGE_TO_MOB_PER_HIT_FRACTION;
/** Power.clean_power_for_hero_level (physic + magic) */
const cleanPower = (lvl: number) => 2 * (Math.floor((lvl * B.POWER_PER_LVL) / 2) + 1);
/** Power.power_to_artifact: expected power of one artifact at a level */
const normalArtifactPower = (lvl: number) => Math.max(1, Math.round((lvl * B.POWER_TO_LVL) / B.EQUIP_SLOTS_NUMBER));
/** time_on_lvl, hours The Tale hero spends on a level — used to convert The Tale experience amounts to our pace */
const ttHoursOnLevel = (lvl: number) => B.TIME_TO_LVL_DELTA * lvl * Math.pow(B.TIME_TO_LVL_MULTIPLIER, lvl);
/** The Tale experience amount → our experience at this level (same share of a level as in The Tale) */
const ttExp = (h: HeroState, amount: number) => Math.max(1, Math.round((amount * expToNext(h.level)) / (B.EXP_PER_HOUR * ttHoursOnLevel(h.level))));
/** expected_gold_in_day = normal_action_price in The Tale */
function ttGoldInDay(lvl: number) {
  let sum = 0;
  for (let i = 1; i <= lvl; i++) sum += Math.floor(B.NORMAL_LOOT_COST * (i > 1 ? Math.log(i) / Math.log(1.3) : 0)) + 1;
  const medium = Math.floor(sum / lvl);
  return Math.floor(1 + Math.floor((B.BATTLES_PER_HOUR * 24 * B.GET_LOOT_PROBABILITY * medium) / B.INCOME_LOOT_FRACTION));
}
/**
 * Our normal_action_price. The Tale prices a spending at one day of income, and a The Tale day is ~1/15 of
 * the time a hero spends on a level compared to ours, so here one spending costs NORMAL_ACTION_HOURS of our income.
 * GOLD_PER_HOUR_* is the measured income of our heroes (scripts/simulate.ts).
 */
export const NORMAL_ACTION_HOURS = 1.6;
const GOLD_PER_HOUR_A = 110, GOLD_PER_HOUR_B = 40;
export const goldPerHour = (lvl: number) => GOLD_PER_HOUR_A * lvl + GOLD_PER_HOUR_B;
export const normalActionPrice = (lvl: number) => Math.round(goldPerHour(lvl) * NORMAL_ACTION_HOURS);
/** The Tale coins → our coins at this level */
const ttGold = (lvl: number, coins: number) => Math.max(1, Math.round((coins * normalActionPrice(lvl)) / ttGoldInDay(lvl)));
/** tt_logic/cards/constants.py */
const CARD_LEVEL_MULTIPLIERS = [1, 3.5, 12, 42, 150];

/** heroes.relations.RISK_LEVEL: [id, title, health_percent_to_rest, experience_modifier, reward_modifier] */
export const RISK_LEVELS: [string, string, number, number, number][] = [
  ["VERY_HIGH", "очень высокий", 0.7, 1.3, 2], ["HIGH", "высокий", 0.85, 1.15, 1], ["NORMAL", "обычный", 1, 1, 0],
  ["LOW", "низкий", 1.15, 0.85, -1], ["VERY_LOW", "очень низкий", 1.3, 0.7, -2],
];
const risk = (h: HeroState) => RISK_LEVELS.find((r) => r[0] === h.prefs.risk) ?? RISK_LEVELS[2];
/** heroes.relations.COMPANION_DEDICATION: [id, title, block_multiplier, heal_spending_priority] */
export const COMPANION_DEDICATIONS: [string, string, number, number][] = [
  ["EGOISM", "эгоизм", 1 + B.COMPANIONS_BLOCK_MULTIPLIER_HERO_DEDICATION_DELTA, 0.75], ["NORMAL", "нейтралитет", 1, 1],
  ["ALTRUISM", "альтруизм", 1 - B.COMPANIONS_BLOCK_MULTIPLIER_HERO_DEDICATION_DELTA, 1.25],
  ["EVERY_MAN_FOR_HIMSELF", "каждый сам за себя", 1 - B.COMPANIONS_BLOCK_MULTIPLIER_HERO_DEDICATION_DELTA, 0],
];
const dedication = (h: HeroState) => COMPANION_DEDICATIONS.find((d) => d[0] === h.prefs.dedication) ?? COMPANION_DEDICATIONS[1];
/** heroes.relations.COMPANION_EMPATHY: how strongly the companion's traits change the hero's */
export const COMPANION_EMPATHIES: [string, string][] = [["EGOCENTRIC", "эгоцентрик"], ["ORDINAL", "обыкновенный"], ["EMPATH", "эмпат"]];
const COMPANION_EMPATHY_MULT: Record<string, number> = { EGOCENTRIC: 1 - B.COMPANIONS_HABITS_DELTA, ORDINAL: 1, EMPATH: 1 + B.COMPANIONS_HABITS_DELTA };
/** companions.relations.DEDICATION.block_multiplier by the companion's dedication 0..4 */
const COMPANION_BLOCK_BY_DEDICATION = [1 - B.COMPANIONS_BLOCK_MULTIPLIER_COMPANION_DEDICATION_DELTA, 1 - B.COMPANIONS_BLOCK_MULTIPLIER_COMPANION_DEDICATION_DELTA / 2,
  1, 1 + B.COMPANIONS_BLOCK_MULTIPLIER_COMPANION_DEDICATION_DELTA / 2, 1 + B.COMPANIONS_BLOCK_MULTIPLIER_COMPANION_DEDICATION_DELTA];

// ---------- level of generated content ----------
/**
 * Monsters, loot, rewards and quests are not cut to the hero's level: their level is drawn from 1 … hero level +
 * CONTENT_LEVEL_ABOVE, and levels close to the hero's are only somewhat more likely (weight 1 + BIAS × e^-((L-lvl)/SPREAD)²).
 * The hero keeps the best item he finds, so the range above his level is limited to keep gear growth in check.
 * Amber Tails rule, not The Tale's.
 */
export const CONTENT_LEVEL_BIAS = 8, CONTENT_LEVEL_SPREAD = 5, CONTENT_LEVEL_ABOVE = 10;
export function contentLevel(h: { level: number }): number {
  const top = h.level + CONTENT_LEVEL_ABOVE;
  let total = 0;
  const w: number[] = [];
  for (let l = 1; l <= top; l++) { const x = 1 + CONTENT_LEVEL_BIAS * Math.exp(-(((l - h.level) / CONTENT_LEVEL_SPREAD) ** 2)); w.push(x); total += x; }
  let r = rnd() * total;
  for (let l = 1; l <= top; l++) { r -= w[l - 1]; if (r <= 0) return l; }
  return top;
}

/** heroes.relations.RELIGION_TYPE: [id, title, period, amount, length] in units of ACTION_RELIGION_* ; race → base type (game.relations.RACE) */
export const RELIGIONS: Record<string, [string, number, number, number]> = {
  PRAY: ["молитва", 1, 1, 1], SACRIFICE: ["жертвоприношение", 2, 2, 2], INCENSE: ["благовония", 4, 4, 4],
  SYMBOLS: ["символы", 3, 3, 3], MEDITATION: ["медитация", 2, 2, 2],
};
export const RACE_RELIGION: Record<string, string> = { HUMAN: "PRAY", ELF: "INCENSE", ORC: "SACRIFICE", GOBLIN: "MEDITATION", DWARF: "SYMBOLS" };
/** heroes.relations.ITEMS_OF_EXPENDITURE: [id, title, priority, price_fraction] */
export const SPENDINGS: [string, string, number, number][] = [
  ["INSTANT_HEAL", "лечение", 20, 0.3], ["BUYING_ARTIFACT", "покупка артефакта", 4, 3.0], ["SHARPENING_ARTIFACT", "заточка артефакта", 3, 2.0],
  ["USELESS", "на себя", 7, 0.4], ["EXPERIENCE", "обучение", 2, 4.0], ["REPAIRING_ARTIFACT", "починка артефакта", 15, 1.5],
  ["HEAL_COMPANION", "лечение спутника", 10, 0.3],
];
/** spend_amount × buy_price (HUCKSTER makes every spending cheaper) */
export const spendingPrice = (h: HeroState) => Math.max(1, Math.round(normalActionPrice(h.level) * (SPENDINGS.find((s) => s[0] === h.nextSpending)?.[3] ?? 1)
  * Math.max(0.1, 1 + MOD.buy(h)) * (1 + placeAttr(heroPlace(h).id, "BUY_PRICE"))));

export type Gender = "m" | "f";
export type Mode = "town" | "travel" | "fight" | "return" | "dead";
export type DiaryKind =
  | "flavor" | "fight" | "quest" | "level" | "loot" | "town" | "death" | "spirit" | "away"
  | "companion" | "ability" | "card" | "collection" | "habit";

export interface Item { name: string; price: number }
/** rarity: 0 обычный, 1 редкий, 2 эпический (The Tale artifacts RARITY); integrity — прочность; id — index in ARTIFACTS (its rare/epic effect) */
export interface Artifact { name: string; id?: number; slot: number; power: number; phys: number; rarity?: number; integrity?: number; maxIntegrity?: number }
export interface Effects { rage: number[]; miss: number[]; init: number[]; dot: number[]; stun: number; first?: number }
export interface Monster {
  name: string; type: string; mob: number; level: number; hp: number; maxHp: number; atk: number;
  abilities: Record<string, number>; fx: Effects;
}
export interface Companion { idx: number; name: string; type: string; hp: number; maxHp: number; coherence: number; abilities: string[]; dedication: number }
export interface QuestChoice { habit: "honor" | "peace"; options: [string, string]; at: number; picked?: 0 | 1; vote?: 0 | 1 }
export interface QuestTarget { town?: string; placeId?: number; personId?: number; action?: "help" | "harm"; emissaryId?: number; emissaryName?: string }
export interface Quest {
  type: string; title: string; length: number; progress: number; reward: number;
  choice?: QuestChoice; huntMob?: string; huntLeft?: number;
  /** destination town (the hero arrives exactly there) */
  town?: string;
  /** card bonuses (The Tale: experience_bonus / power_bonus of the current quest) */
  expBonus?: number; powerBonus?: number;
  target?: QuestTarget;
  /** world: destination city and travel factors of the road (speed and battle chance multipliers) */
  placeId?: number; speed?: number; danger?: number; personId?: number;
  /** level of the quest's content (contentLevel): reward and prey follow it, not the hero's level */
  level?: number;
}
/** Hero preferences (The Tale PREFERENCE_TYPE): risk level, preferred/favourite slot, hunted mob, home town, religion */
export interface Prefs {
  risk: string; slot: number | null; favorite: number | null; mob: string | null; place: string | null; religion: string;
  /** соратник / противник: Master (person) ids from the world */
  friend?: number | null; enemy?: number | null;
  /** heroes.relations COMPANION_DEDICATION / COMPANION_EMPATHY */
  dedication?: string; empathy?: string;
}
/** Actions for the shared world (world.ts), applied by the server after the hero is saved; production = KeepersGoods */
export type WorldAction = WorldActionBase | { kind: "production"; town?: string; placeId?: number; delta: number };
/** `from` is set on "away" summaries: the start of the period they cover. */
export interface DiaryEntry { t: number; text: string; kind: DiaryKind; from?: number }
/** Kinds that always go to the diary (chronicle); other kinds only when log() is called with important=true. */
export const IMPORTANT_KINDS: ReadonlySet<DiaryKind> = new Set<DiaryKind>(["level", "death", "companion", "ability", "card", "collection", "away"]);

export interface HeroState {
  v: 3; contentV?: number;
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
  /** world: actions for the shared world, applied by the server after saving (see world.ts applyWorldAction) */
  worldOutbox?: WorldAction[];
  quest: Quest | null; monster: Monster | null; heroFx: Effects;
  companion: Companion | null; companionWait: number;
  cards: number[]; cardTicks: number;
  /** per-card data aligned with cards (e.g. a frozen companion), null when the card has none */
  cardMeta?: (Record<string, any> | null)[];
  collection: number[];
  prefs: Prefs;
  /** The Tale ITEMS_OF_EXPENDITURE: what the hero is saving money for */
  nextSpending: string;
  /** religion ceremony: tick of the last one and ticks left in the current one */
  lastReligion: number; religionLeft: number;
  /** resting in the field (The Tale ActionRest in move) */
  resting: boolean;
  /** The Tale beings history (upbringing / death age / first death) — flavour, changed by a card */
  history: { upbringing: number; deathAge: number; firstDeath: number };
  clanId?: string | null;
  stats: { kills: number; quests: number; deaths: number; goldEarned: number; ticks: number; companionsLost: number; cardsUsed: number;
    spent?: Record<string, number>; broken?: number };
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

// ---------- world hooks (the shared world lives in its own module and plugs in here) ----------
let placeRaceResolver: (town: string) => string | undefined = (town) => placeByName(town)?.race;
/** The world module tells the engine which race lives in a town (The Tale: place.race). */
export function setPlaceRaceResolver(fn: (town: string) => string | undefined) { placeRaceResolver = fn; }
export const townRace = (town: string | undefined) => (town ? placeRaceResolver(town) : undefined);
/** Queue an action for the shared world; the server applies it after saving the hero. */
export function worldAct(h: HeroState, a: WorldAction) { (h.worldOutbox ??= []).push(a); }

// ---------- hand of cards ----------
function addCard(h: HeroState, id: number, meta: Record<string, any> | null = null): boolean {
  h.cardMeta ??= h.cards.map(() => null);
  if (h.cards.length >= MAX_CARDS) return false;
  h.cards.push(id); h.cardMeta.push(meta);
  return true;
}
function removeCard(h: HeroState, i: number) {
  h.cards.splice(i, 1);
  h.cardMeta?.splice(i, 1);
}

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
/** game/habits.py HabitBase.change: growth away from zero × HABITS_INCREASE, movement back × HABITS_DECREASE */
function changeHabit(h: HeroState, kind: "honor" | "peace", delta: number) {
  const raw = h.habits[kind];
  if ((raw > 0 && delta > 0) || (raw < 0 && delta < 0)) delta *= MOD.habitsIncrease(h);
  else if ((raw < 0 && delta > 0) || (raw > 0 && delta < 0)) delta *= MOD.habitsDecrease(h);
  const border = BALANCE.HABITS_BORDER;
  h.habits[kind] = clamp(raw + delta, -border, border);
}
/** interval index 0..6 (LEFT_3 … NEUTRAL … RIGHT_3); a clouded mind (artifact effect) picks a random one each time (heroes/habits.py) */
function habitInterval(h: HeroState, kind: "honor" | "peace") {
  return MOD.cloudedMind(h) ? rint(0, 6) : clamp(habitIndex(h.habits[kind]), 0, 6);
}
/** habitIs(h, "honor", 2): RIGHT_2 or RIGHT_3; habitIs(h, "honor", -3): LEFT_3 */
function habitIs(h: HeroState, kind: "honor" | "peace", level: number) {
  const i = habitInterval(h, kind);
  return level > 0 ? i >= 3 + level : i <= 3 + level;
}
/** heroes.objects.update_habits for sources with correlation_requirements = False: works only against the current sign */
function habitTowards(h: HeroState, kind: "honor" | "peace", delta: number) {
  if (h.habits[kind] * delta < 0) changeHabit(h, kind, delta);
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
  if (id === "THICK") recalcHero(h);
  return null;
}

// ---------- companion effects (game/companions/abilities/effects.py) ----------
/** companions.abilities.relations.EFFECT.metatype: which hero ability (WALKER / COMRADE / ECONOMIC / IMPROVISER) strengthens an effect */
const COMP_METATYPE: Record<string, string> = {
  Speed: "TRAVEL", BattleProbability: "TRAVEL", RestLenght: "TRAVEL", IDLELenght: "TRAVEL", CompanionTeleport: "TRAVEL", CompanionFly: "TRAVEL",
  MagicDamageBonus: "BATTLE", PhysicDamageBonus: "BATTLE", Initiative: "BATTLE", LootProbability: "BATTLE", CompanionDamageProbability: "BATTLE",
  CompanionExorcist: "BATTLE", CompanionBlockProbability: "BATTLE",
  QuestMoneyReward: "MONEY", CompanionStealMoney: "MONEY", CompanionStealItem: "MONEY", CompanionEat: "MONEY", CompanionEatDiscount: "MONEY",
  CompanionDrinkArtifact: "MONEY", Huckster: "MONEY",
  PoliticsPower: "OTHER", CompanionSayWisdom: "OTHER", CompanionExpPerHeal: "OTHER", DoubleReligionProfit: "OTHER", CompanionEatCorpses: "OTHER",
  CompanionRegenerate: "OTHER", EtherealMagnet: "OTHER",
};
const METATYPE_ABILITY: Record<string, string> = { TRAVEL: "WALKER", BATTLE: "COMRADE", MONEY: "ECONOMIC", OTHER: "IMPROVISER" };
const compMeta = (kind: string) => (kind.startsWith("BattleAbility:") ? "BATTLE" : COMP_METATYPE[kind]);
/** heroes.abilities.companions: the hero's level of the ability that improves this kind of companion effects (0..5) */
const compLevel = (h: HeroState, kind: string) => { const m = compMeta(kind); return m ? abilityLevel(h, METATYPE_ABILITY[m]) : 0; };
/** effects.aprox(left, right, level) */
const aprox = (l: number, r: number, level: number) => l + ((r - l) / 5) * level;
function compEff(h: HeroState, kind: string): number[][] {
  const c = h.companion;
  if (!c || c.hp <= 0) return [];
  const res: number[][] = [];
  for (const a of c.abilities) {
    const e = COMPANION_ABILITIES[a];
    if (e && e.kind === kind) res.push(e.args);
  }
  return res;
}
/** Multiplier effects: value × aprox(left, right, level) for every matching companion trait */
function compMult(h: HeroState, kind: string, def = 1): number {
  let m = def;
  const lvl = compLevel(h, kind);
  for (const [a, b = a] of compEff(h, kind)) m *= aprox(a, b, lvl);
  return m;
}
/** Summand effects: value + aprox(left, right, level) */
function compSum(h: HeroState, kind: string, def = 0): number {
  let m = def;
  const lvl = compLevel(h, kind);
  for (const [a, b = a] of compEff(h, kind)) m += aprox(a, b, lvl);
  return m;
}
function compHas(h: HeroState, kind: string) { return compEff(h, kind).length > 0; }
/** heroes.logic_accessors max_bag_size: MAX_BAG_SIZE + THRIFTY + companion traits + artifacts */
export function bagSize(h: HeroState) {
  return B.MAX_BAG_SIZE + nb(h, "THRIFTY", "MAX_BAG_SIZE_MODIFIER", 0) + compSum(h, "MaxBagSize") + effN(h, "BAG") + 3 * effN(h, "GREAT_BAG");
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
    && !c[4].some((a) => COMPANION_ABILITIES[a]?.id === "SPECIAL"));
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
  // CompanionSpareParts: coins = normal_action_price × (sum of spending price fractions)
  if (c.abilities.some((a) => COMPANION_ABILITIES[a]?.kind === "CompanionSpareParts")) {
    const g = Math.round(normalActionPrice(h.level) * SPENDINGS.reduce((sum, x) => sum + x[3], 0) / SPENDINGS.length);
    gainGold(h, g);
    log(h, t, "companion", `От спутника остались ценные запчасти: +${g} зол.`);
  }
  h.companion = null;
  h.companionWait = 0;
  h.stats.companionsLost += 1;
}
function companionCoherence(h: HeroState, amount: number, t: number) {
  const c = h.companion;
  if (!c) return;
  let speed = MOD.coherenceExperience(h);
  const type = c.type;
  const living = LIVING_BEINGS.has(beingCode(type));
  const construct = beingCode(type) === "CONSTRUCT";
  if (living) speed *= 1 + 0.2 * abilityLevel(h, "SOCIABILITY");
  else if (construct) speed *= 1 + 0.2 * abilityLevel(h, "SERVICE");
  else speed *= 1 + 0.2 * abilityLevel(h, "SACREDNESS");
  speed *= 1 + 0.1 * abilityLevel(h, "COHERENCE");
  const before = Math.floor(c.coherence);
  c.coherence = Math.min(BALANCE.COMPANIONS_MAX_COHERENCE, c.coherence + amount * speed);
  if (Math.floor(c.coherence / 25) > Math.floor(before / 25)) log(h, t, "companion", `Слаженность с ${c.name}: ${Math.floor(c.coherence)}.`);
}
function healCompanion(h: HeroState, amount: number) {
  const c = h.companion;
  if (!c) return 0;
  const before = c.hp;
  c.hp = Math.min(c.maxHp, c.hp + amount);
  return c.hp - before;
}

// ---------- hero attribute modifiers (heroes/logic_accessors.py: abilities, habits, equipment, companion) ----------
const ART_BY_NAME = new Map(ARTIFACTS.map((x, i) => [x[0], i] as const));
/** game/artifacts/objects.py _effect(): a rare artifact has its rare effect, an epic one its epic effect, a normal one none */
export function artifactEffect(a: Artifact | null | undefined): string | null {
  if (!a || !a.rarity) return null;
  const id = a.id ?? ART_BY_NAME.get(a.name);
  if (id === undefined || !ARTIFACTS[id]) return null;
  return ARTIFACTS[id][a.rarity >= 2 ? 5 : 4];
}
/** how many equipped artifacts have this effect (effects of several artifacts stack) */
function effN(h: HeroState, effect: string) { let n = 0; for (const a of h.equipment) if (artifactEffect(a) === effect) n++; return n; }
const effPow = (h: HeroState, effect: string, m: number) => Math.pow(m, effN(h, effect));
/** HUCKSTER._sell_bonus(level) with MAX_MONEY_ABILITIES_BONUS = 1.5 */
const HUCKSTER_MAX_BUY: number = (ABILITIES.HUCKSTER?.params.BUY_BONUS ?? [-0.125]).slice(-1)[0];
const huckSellBonus = (level: number) => ((((1 + HUCKSTER_MAX_BUY) * 1.5 - B.INCOME_ARTIFACTS_FRACTION) / B.INCOME_LOOT_FRACTION - 1) / 5) * level;
/** CHARISMA.money_bonus */
function charismaBonus(level: number) {
  if (!level) return 0;
  const artifactsInDay = B.ARTIFACTS_LOOT_PER_DAY + B.EXPECTED_QUESTS_IN_DAY;
  const qf = B.EXPECTED_QUESTS_IN_DAY / artifactsInDay;
  const total = ((1.5 - B.INCOME_LOOT_FRACTION) / B.INCOME_ARTIFACTS_FRACTION - (1 - qf)) / qf;
  return (level * (total - 1)) / 5;
}
/** artifact ability effects (ADDITIONAL_ABILITIES): the ability at its top level */
const EFFECT_ABILITY: Record<string, string> = Object.fromEntries(Object.entries(ARTIFACT_EFFECTS).filter(([, e]) => e.ability).map(([k, e]) => [k, e.ability!]));
/** hero battle abilities with the ones artifacts give (max level) */
export function heroBattleAbilities(h: HeroState): Record<string, number> {
  const res = { ...h.abilities };
  for (const a of h.equipment) {
    const id = EFFECT_ABILITY[artifactEffect(a) ?? ""];
    if (id && ABILITIES[id]) res[id] = Math.max(res[id] || 0, ABILITIES[id].maxLevel);
  }
  return res;
}
export const MOD = {
  physic: (h: HeroState) => compMult(h, "PhysicDamageBonus") * effPow(h, "PHYSICAL_DAMAGE", 1.02) * effPow(h, "GREAT_PHYSICAL_DAMAGE", 1.1),
  magic: (h: HeroState) => compMult(h, "MagicDamageBonus") * effPow(h, "MAGICAL_DAMAGE", 1.02) * effPow(h, "GREAT_MAGICAL_DAMAGE", 1.1),
  /** companion battle traits raise initiative by aprox(STRIKE/2, STRIKE) each (BaseBattleAbility) */
  initiative: (h: HeroState) => battleAttr(heroBattleAbilities(h), "FAST") * compMult(h, "Initiative")
    * compBattleKinds(h).reduce((m) => m * (1 + aprox(B.COMPANIONS_BATTLE_STRIKE_PROBABILITY / 2, B.COMPANIONS_BATTLE_STRIKE_PROBABILITY, abilityLevel(h, "COMRADE"))), 1)
    * effPow(h, "INITIATIVE", 1.02) * effPow(h, "GREAT_INITIATIVE", 1.1),
  health: (h: HeroState) => battleAttr(h.abilities, "THICK") * effPow(h, "HEALTH", 1.02) * effPow(h, "GREAT_HEALTH", 1.1),
  experience: (h: HeroState) => nb(h, "GIFTED", "EXPERIENCE_MULTIPLIER", 1) * effPow(h, "EXPERIENCE", 1.02) * effPow(h, "GREAT_EXPERIENCE", 1.1),
  speed: (h: HeroState) => nb(h, "WANDERER", "SPEED_MULTIPLIER", 1) * compMult(h, "Speed") * effPow(h, "SPEED", 1.02) * effPow(h, "GREAT_SPEED", 1.1),
  restLength: (h: HeroState) => compMult(h, "RestLenght") * effPow(h, "REST_LENGTH", 0.5),
  resurrectLength: (h: HeroState) => effPow(h, "RESURRECT_LENGTH", 0.75),
  idleLength: (h: HeroState) => compMult(h, "IDLELenght") * effPow(h, "IDLE_LENGTH", 0.75),
  /** BUY_PRICE summand (negative = cheaper) */
  buy: (h: HeroState) => nb(h, "HUCKSTER", "BUY_BONUS", 0) + compHuckster(h, 0) + (HUCKSTER_MAX_BUY / 2) * effN(h, "CONVICTION"),
  /** SELL_PRICE summand */
  sell: (h: HeroState) => huckSellBonus(abilityLevel(h, "HUCKSTER")) + compHuckster(h, 2) + (huckSellBonus(5) / 2) * effN(h, "CHARM"),
  doubleReligion: (h: HeroState) => compSum(h, "DoubleReligionProfit") + 0.2 * effN(h, "PEACE_OF_MIND") + 0.05 * effN(h, "CONCENTRATION"),
  bonusArtifactPower: (h: HeroState) => effN(h, "SPECIAL_AURA"),
  /** GARGOYLE at its top level: incoming damage × 0.875 */
  incomingDamage: (h: HeroState) => effPow(h, "ASTRAL_BARRIER", 0.875),
  coherenceExperience: (h: HeroState) => compMult(h, "CoherenceSpeed") * effPow(h, "ESPRIT", 1.25),
  fear: (h: HeroState) => B.KILL_BEFORE_BATTLE_PROBABILITY * effN(h, "TERRIBLE_VIEW"),
  cloudedMind: (h: HeroState) => effN(h, "CLOUDED_MIND") > 0,
  rare: (h: HeroState) => nb(h, "PICKY", "PROBABILITY", 1) * effPow(h, "LUCK_OF_STRANGER", 2),
  epic: (h: HeroState) => nb(h, "PICKY", "PROBABILITY", 1) * effPow(h, "LUCK_OF_HERO", 2),
  habitsIncrease: (h: HeroState) => nb(h, "OPEN_MINDED", "HABIT_MULTIPLIER", 1) * effPow(h, "IDEOLOGICAL", 2),
  habitsDecrease: (h: HeroState) => effPow(h, "FORTITUDE", 0.5),
  safeIntegrity: (h: HeroState) => 0.25 * effN(h, "UNBREAKABLE"),
  /** politic power bonus: DIPLOMATIC (MODIFIER_HERO_ABILITIES × level / 5), companion KNOWN / CAD, artifacts (MODIFIER_HERO_ARTIFACTS_*) */
  power: (h: HeroState) => Math.max(0, 3.0 * abilityLevel(h, "DIPLOMATIC") / 5 + compSum(h, "PoliticsPower") + 0.2 * effN(h, "POWER") + 0.6 * effN(h, "GREAT_POWER")),
  /** QUEST_MONEY_REWARD summand: CHARISMA and companion traits */
  questMoney: (h: HeroState) => charismaBonus(abilityLevel(h, "CHARISMA")) + compSum(h, "QuestMoneyReward"),
  /** CHARACTER_QUEST_PRIORITY: 1 + SELFISH + companion CONTACT */
  characterQuests: (h: HeroState) => compSum(h, "EtherealMagnet", 1 + nb(h, "SELFISH", "MULTIPLIER", 0)),
  loot: (h: HeroState) => compMult(h, "LootProbability") * (habitIs(h, "peace", 2) ? B.HABIT_LOOT_PROBABILITY_MODIFIER : 1),
};
/** companion Huckster trait: args [buyLeft, buyRight, sellLeft, sellRight] */
function compHuckster(h: HeroState, off: 0 | 2) {
  const lvl = compLevel(h, "Huckster");
  return compEff(h, "Huckster").reduce((s, a) => s + aprox(a[off], a[off + 1], lvl), 0);
}
/** battle abilities of the companion's traits (BattleAbility:HIT …) */
function compBattleKinds(h: HeroState): string[] {
  const c = h.companion;
  if (!c || c.hp <= 0) return [];
  return c.abilities.map((a) => COMPANION_ABILITIES[a]?.kind).filter((k): k is string => !!k && k.startsWith("BattleAbility:")).map((k) => k.split(":")[1]);
}

// ---------- creation ----------
const UPBRINGINGS = ["найдёныш со свалочного острова", "палубный юнга", "подмастерье жестянщика", "отпрыск лавочника", "облачная знать", "отшельник с одинокой скалы"];
const DEATH_AGES = ["по молодости и глупости", "в расцвете сил", "на заслуженной пенсии"];
const FIRST_DEATHS = ["от простуды на высоте", "в абордажной драке", "выпав за борт", "от скуки", "от собственного заклинания", "при обстоятельствах, о которых лучше не спрашивать"];
const randomHistory = () => ({ upbringing: rint(0, UPBRINGINGS.length - 1), deathAge: rint(0, DEATH_AGES.length - 1), firstDeath: rint(0, FIRST_DEATHS.length - 1) });
const defaultPrefs = (race: string): Prefs => ({ risk: "NORMAL", slot: null, favorite: null, mob: null, place: null, religion: RACE_RELIGION[race] ?? "PRAY" });

export function newHero(name: string, gender: Gender, now: number, race = "HUMAN", archetype = "NEUTRAL"): HeroState {
  if (!RACES.some((r) => r[0] === race)) race = "HUMAN";
  if (!ARCHETYPES.some((a) => a[0] === archetype)) archetype = "NEUTRAL";
  const pts = BALANCE.HABITS_NEW_HERO_POINTS;
  const hp = hpOnLevel(1);
  const h: HeroState = {
    v: 3, contentV: 1, name, gender, race, archetype, level: 1, exp: 0, hp, maxHp: hp, gold: 20, energy: 50,
    habits: { honor: rint(-pts, pts), peace: rint(-pts, pts) },
    abilities: { HIT: 1 }, abilityPoints: 0, choices: [],
    equipment: SLOTS.map(() => null), potions: 0, inventory: [],
    mode: "town", prevMode: "town", modeTicks: 0, town: "",
    quest: null, monster: null, heroFx: emptyFx(), companion: null, companionWait: 0,
    cards: [], cardMeta: [], cardTicks: 0, collection: [],
    prefs: defaultPrefs(race), nextSpending: "INSTANT_HEAL", lastReligion: 0, religionLeft: 0, resting: false,
    history: randomHistory(), clanId: null,
    stats: { kills: 0, quests: 0, deaths: 0, goldEarned: 0, ticks: 0, companionsLost: 0, cardsUsed: 0, spent: {}, broken: 0 },
    diary: [], chronicle: [],
  };
  setPlace(h, randomPlace(rnd).id);
  h.prefs.place = h.town;
  switchSpending(h);
  const raceName = raceTitle(race, gender);
  log(h, now, "town", `${h.name}, ${raceName} родом из города ${h.town}, ${v(h, "проснулся", "проснулась")} с гудящей головой и твёрдым ощущением, что судьба задолжала ${v(h, "ему", "ей")} подвиг.`);
  addCard(h, drawCard());
  return h;
}

/** Amber Tails content v1: items, companions and traits got original names; rename them in older saves. */
function renameContent(h: any) {
  const art = (n: string) => ARTIFACT_RENAMES[n] ?? n;
  for (const a of h.equipment ?? []) if (a) a.name = art(a.name);
  for (const it of h.inventory ?? []) if (it) it.name = art(it.name);
  if (h.companion) {
    const c = h.companion;
    if (COMPANIONS[c.idx]) c.name = COMPANIONS[c.idx][0];
    c.abilities = (c.abilities ?? []).map((a: string) => COMPANION_TRAIT_RENAMES[a] ?? a);
  }
  h.contentV = 1;
}

/** Bring older heroes to the current shape. */
export function migrate(h: any): HeroState {
  h.chronicle ??= (h.diary || []).filter((e: DiaryEntry) => IMPORTANT_KINDS.has(e.kind) || /выполнено!/.test(e.text));
  const pts = BALANCE.HABITS_NEW_HERO_POINTS;
  if (h.v === 1 || h.v === undefined) {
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
    h.v = 2;
  }
  if (h.v === 2) {
    // v3: The Tale health/damage scale, preferences, spendings, artifact integrity, religion
    h.v = 3;
    h.prefs ??= defaultPrefs(h.race);
    h.prefs.place ??= h.town;
    h.lastReligion ??= h.stats.ticks || 0; h.religionLeft ??= 0; h.resting ??= false;
    h.history ??= randomHistory(); h.clanId ??= null;
    h.cardMeta = (h.cards as number[]).map(() => null);
    h.stats.spent ??= {}; h.stats.broken ??= 0;
    for (const a of h.equipment as (Artifact | null)[]) if (a) initIntegrity(a);
    if (h.monster) { h.monster = null; h.mode = h.quest ? "travel" : "return"; h.modeTicks = Math.max(1, h.modeTicks); }
    const frac = h.maxHp > 0 ? h.hp / h.maxHp : 1;
    recalcHero(h);
    h.hp = Math.max(1, Math.round(h.maxHp * frac));
    if (h.mode === "dead") h.hp = 0;
    h.nextSpending ??= "";
    if (!SPENDINGS.some((x) => x[0] === h.nextSpending)) switchSpending(h);
  }
  if ((h.contentV ?? 0) < 1) renameContent(h);
  for (const a of (h.equipment ?? []) as (Artifact | null)[]) if (a && a.id === undefined && ART_BY_NAME.has(a.name)) a.id = ART_BY_NAME.get(a.name);
  if (h.placeId === undefined) setPlace(h, heroPlace(h).id);
  // landscape v2 renamed the cities: keep saved names in step with the city ids
  if (h.town !== PLACES[h.placeId!].name) h.town = PLACES[h.placeId!].name;
  if (h.prefs?.place && !PLACES.some((p) => p.name === h.prefs.place)) h.prefs.place = placeByName(h.prefs.place)?.name ?? h.prefs.place;
  if (h.quest?.town && !PLACES.some((p) => p.name === h.quest!.town)) h.quest.town = placeByName(h.quest.town)?.name ?? h.quest.town;
  // original bestiary: monster names from The Tale -> Amber Tails names (idempotent)
  if (h.prefs?.mob && MOB_RENAMES[h.prefs.mob]) h.prefs.mob = MOB_RENAMES[h.prefs.mob];
  if (h.quest?.huntMob && MOB_RENAMES[h.quest.huntMob]) h.quest.huntMob = MOB_RENAMES[h.quest.huntMob];
  if (h.monster && MOBS[h.monster.mob]) { h.monster.name = MOBS[h.monster.mob][0]; h.monster.type = MOBS[h.monster.mob][2]; }
  return h as HeroState;
}

// ---------- progression ----------
/** max health from level and THICK (recomputed whenever level or abilities change) */
function recalcHero(h: HeroState) {
  h.maxHp = Math.round(hpOnLevel(h.level) * MOD.health(h));
  h.hp = Math.min(h.hp, h.maxHp);
}
function gainExp(h: HeroState, amount: number, t: number) {
  h.exp += Math.round(amount * MOD.experience(h));
  while (h.exp >= expToNext(h.level)) {
    h.exp -= expToNext(h.level);
    h.level += 1;
    recalcHero(h);
    h.hp = h.maxHp;
    h.abilityPoints += 1;
    if (!h.choices.length) h.choices = abilityChoices(h);
    log(h, t, "level", `${h.name} ${v(h, "достиг", "достигла")} ${h.level}-го уровня! Здоровье восстановлено, получено очко способностей.`);
  }
}
function gainGold(h: HeroState, amount: number) { h.gold += amount; h.stats.goldEarned += amount; }
function spendGold(h: HeroState, amount: number, what: string) {
  h.gold -= amount;
  const sp = (h.stats.spent ??= {});
  sp[what] = (sp[what] || 0) + amount;
}

/** If the player has not chosen within a while, the hero picks an ability himself. */
function autoLearn(h: HeroState, t: number) {
  if (h.abilityPoints > 0 && rnd() < 1 / 240) {
    if (!h.choices.length) h.choices = abilityChoices(h);
    if (h.choices.length) learnAbility(h, pick(h.choices), t, false);
  }
}

// ---------- equipment ----------
const archetypePhys = (h: HeroState) => (h.archetype === "PHYSICAL" ? 0.75 : h.archetype === "MAGICAL" ? 0.25 : 0.5);
/** The Tale RARITY.max_integrity: normal / rare (×1.5) / epic (×2) with ±ARTIFACT_MAX_INTEGRITY_DELTA */
function initIntegrity(a: Artifact) {
  a.rarity ??= 0;
  const mult = [1, B.ARTIFACT_RARE_MAX_INTEGRITY_MULTIPLIER, B.ARTIFACT_EPIC_MAX_INTEGRITY_MULTIPLIER][a.rarity] ?? 1;
  a.maxIntegrity = Math.round(B.ARTIFACT_MAX_INTEGRITY * mult * (1 + (rnd() * 2 - 1) * B.ARTIFACT_MAX_INTEGRITY_DELTA));
  a.integrity = a.maxIntegrity;
}
/** artifacts.relations.RARITY: preference_rating (how much the hero values it) and cost multiplier; rarity does not add power */
const RARITY_RATING = [1, 1.5, 2];
const RARITY_COST = [1, 3, 9];
const RARITY_NAME = ["", "редкий", "эпический"];
/** artifact_power_interval: normal power of an artifact at a level ± ARTIFACT_POWER_DELTA */
function powerInterval(lvl: number): [number, number] {
  const base = normalArtifactPower(lvl);
  const d = Math.max(Math.floor(base * B.ARTIFACT_POWER_DELTA), 0);
  return [Math.max(1, base - d), Math.max(1, base + d)];
}
/**
 * Roll an artifact. better = The Tale better_artifact_power_randomized (shop / cards: always above the usual range).
 * rarity: forced rarity (cards), otherwise rare/epic by chance (PICKY raises it).
 */
function rollArtifact(h: HeroState, pool?: number[], powerBonus = 0, opts: { better?: boolean; rarity?: number; slots?: number[]; level?: number } = {}): Artifact | null {
  const prefer = archetypePhys(h);
  // loot and rewards come from the whole world (contentLevel); shop purchases and cards keep the hero's level
  const level = opts.level ?? (opts.better ? h.level : contentLevel(h));
  const fit = (i: number) => ARTIFACTS[i][1] <= level + 5;
  let ids = (pool && pool.length ? pool : ARTIFACTS.map((_, i) => i)).filter(fit);
  if (!ids.length && pool) ids = ARTIFACTS.map((_, i) => i).filter(fit);
  if (opts.slots) { const sl = opts.slots; ids = ARTIFACTS.map((_, i) => i).filter((i) => sl.includes(ARTIFACTS[i][2]) && fit(i)); }
  const id = weighted(ids, (i) => 1.5 - Math.abs(ARTIFACTS[i][3] - prefer));
  if (id === null) return null;
  const [name, , slot, phys] = ARTIFACTS[id];
  // artifacts.storage generate_artifact: EPIC_ARTIFACT_PROBABILITY / RARE_ARTIFACT_PROBABILITY × hero modifiers (PICKY, luck effects)
  const rarity = opts.rarity ?? (rnd() < B.EPIC_ARTIFACT_PROBABILITY * MOD.epic(h) ? 2 : rnd() < B.RARE_ARTIFACT_PROBABILITY * MOD.rare(h) ? 1 : 0);
  let power: number;
  if (opts.better) {
    const base = normalArtifactPower(level);
    const d = Math.max(Math.floor(base * B.ARTIFACT_POWER_DELTA), B.ARTIFACT_BETTER_MIN_POWER_DELTA);
    power = rint(base + 1, base + 1 + 2 * d);
  } else {
    const [lo, hi] = powerInterval(level);
    power = rint(lo, hi);
  }
  // SPECIAL_AURA: +1 power to every artifact the hero receives
  const a: Artifact = { id, name, slot, phys, rarity, power: Math.max(1, power + powerBonus + MOD.bonusArtifactPower(h)) };
  initIntegrity(a);
  return a;
}
const artifactLabel = (a: Artifact) => `${a.name}${a.rarity ? ` (${RARITY_NAME[a.rarity]}${artifactEffect(a) ? `: ${ARTIFACT_EFFECTS[artifactEffect(a)!]?.name ?? ""}` : ""})` : ""}`;
const sellPrice = (h: HeroState, a: Artifact) => Math.max(1, Math.round(a.power * 8 * RARITY_COST[a.rarity || 0] * Math.max(0.2, (a.integrity ?? 1) / (a.maxIntegrity || 1))));
/** artifact.preference_rating: power valued by rarity */
const preferenceRating = (a: Artifact) => a.power * RARITY_RATING[a.rarity || 0];
/** Equip if better than the current one; the old item goes to the bag to be sold (The Tale: unequipped artifact is sold). */
function tryEquip(h: HeroState, a: Artifact, t: number, how: string, force = false): boolean {
  const cur = h.equipment[a.slot];
  if (!force && cur && preferenceRating(cur) >= preferenceRating(a)) return false;
  if (!force && cur && h.prefs.favorite === a.slot) return false; // favourite item is never replaced
  h.equipment[a.slot] = a;
  if (cur && h.inventory.length < bagSize(h)) h.inventory.push({ name: cur.name, price: sellPrice(h, cur) });
  log(h, t, "loot", `${h.name} ${how}: ${artifactLabel(a)} (${SLOTS[a.slot]}, сила ${a.power})${cur ? ` вместо «${cur.name}»` : ""}.`, true);
  const frac = h.maxHp > 0 ? h.hp / h.maxHp : 1;
  recalcHero(h); // health effects of the new item
  if (h.mode !== "dead") h.hp = Math.max(1, Math.min(h.maxHp, Math.round(h.maxHp * frac)));
  return true;
}
/** heroes.equipment_methods.sharp_artifact: +1 power (preferred slot first), max integrity −4% */
function sharpArtifact(h: HeroState, a?: Artifact | null): Artifact | null {
  const own = h.equipment.filter(Boolean) as Artifact[];
  if (!own.length) return null;
  const [, max] = powerInterval(h.level);
  let target = a ?? null;
  if (!target) {
    const pref = h.prefs.slot !== null ? h.equipment[h.prefs.slot] : null;
    const cands = [...(pref ? [pref] : []), ...own.sort(() => rnd() - 0.5)];
    target = cands.find((x) => x.power < max) ?? pick(own); // all at maximum: sharpen anyway (force)
  }
  if (!target) return null;
  target.power += 1;
  if (target.maxIntegrity) {
    target.maxIntegrity = Math.max(1, target.maxIntegrity - Math.max(1, Math.floor(target.maxIntegrity * B.ARTIFACT_SHARP_MAX_INTEGRITY_LOST_FRACTION)));
    target.integrity = Math.min(target.integrity ?? target.maxIntegrity, target.maxIntegrity);
  }
  return target;
}
const integrityFraction = (a: Artifact) => (a.maxIntegrity ? (a.integrity ?? a.maxIntegrity) / a.maxIntegrity : 1);
const canBeBroken = (a: Artifact) => integrityFraction(a) < 1 - B.ARTIFACT_INTEGRITY_SAFE_BARRIER;
/** artifacts_to_break: the most worn half of the equipment */
function artifactsToBreak(h: HeroState, fromAll = false): Artifact[] {
  const own = (h.equipment.filter(Boolean) as Artifact[]).filter((a) => fromAll || canBeBroken(a));
  return own.sort((x, y) => integrityFraction(x) - integrityFraction(y)).slice(0, Math.floor(B.EQUIP_SLOTS_NUMBER * B.EQUIPMENT_BREAK_FRACTION) + 1);
}
function repairArtifact(h: HeroState): Artifact | null {
  let list = artifactsToBreak(h);
  if (!list.length) list = artifactsToBreak(h, true);
  if (!list.length) return null;
  const a = weighted(list, (x) => (h.prefs.favorite === x.slot || h.prefs.slot === x.slot ? B.SPECIAL_SLOT_REPAIR_PRIORITY : B.NORMAL_SLOT_REPAIR_PRIORITY))!;
  a.integrity = a.maxIntegrity;
  return a;
}
/** actions.prototypes process_artifact_breaking (after every battle) */
function wearArtifacts(h: HeroState, t: number) {
  const expected = normalArtifactPower(h.level);
  const safe = MOD.safeIntegrity(h);
  for (const a of h.equipment) {
    if (!a || a.integrity === undefined) continue;
    if (rnd() < safe) continue; // UNBREAKABLE: the item does not wear this time
    let d = B.ARTIFACT_INTEGRITY_DAMAGE_PER_BATTLE * Math.pow(a.power / expected, 2);
    if (h.prefs.favorite === a.slot) d *= B.ARTIFACT_INTEGRITY_DAMAGE_FOR_FAVORITE_ITEM;
    a.integrity = Math.max(0, a.integrity - d);
  }
  const total = cleanPower(h.level) + gearPower(h);
  const normalTotal = h.level * (B.POWER_PER_LVL + B.POWER_TO_LVL);
  if (rnd() > B.ARTIFACTS_BREAKS_PER_BATTLE * Math.pow(total / normalTotal, 2)) return;
  const list = artifactsToBreak(h);
  if (!list.length || rnd() < safe) return;
  const a = weighted(list, (x) => 1 - integrityFraction(x))!;
  const [p0, p1] = B.ARTIFACT_BREAK_POWER_FRACTIONS, [i0, i1] = B.ARTIFACT_BREAK_INTEGRITY_FRACTIONS;
  a.power = Math.max(1, Math.floor(a.power * (1 - (p0 + rnd() * (p1 - p0)))) - 1);
  a.maxIntegrity = Math.floor((a.maxIntegrity || 1) * (1 - (i0 + rnd() * (i1 - i0))));
  a.integrity = Math.min(a.integrity ?? 0, a.maxIntegrity);
  h.stats.broken = (h.stats.broken || 0) + 1;
  log(h, t, "loot", `В бою ломается ${artifactLabel(a)}: сила упала до ${a.power}.`, true);
}

// ---------- battle ----------
function battleAttr(abs: Record<string, number>, ...ids: string[]) {
  let m = 1;
  for (const id of ids) if (abs[id]) m *= lvlParam(ABILITIES[id].params.MODIFIER, abs[id], 1);
  return m;
}
/** Hero power (The Tale Power: clean power for the level + equipment) */
export const heroPower = (h: HeroState) => cleanPower(h.level) + gearPower(h);
/** Power.damage(): expected damage to a mob of the level the hero's power corresponds to */
export function heroAttack(h: HeroState) {
  const expectedLevel = heroPower(h) / (B.POWER_PER_LVL + B.POWER_TO_LVL);
  const base = damageToMobPerHit(expectedLevel);
  const phys = archetypePhys(h);
  const comp = phys * MOD.physic(h) + (1 - phys) * MOD.magic(h);
  return Math.max(1, Math.round(base * comp * battleAttr(h.abilities, "STRONG")));
}
/** The Tale has no armour: equipment only makes the hero hit harder (and so take fewer hits). Kept for the UI. */
export const heroDefense = (_h: HeroState) => 0;
const heroInitiative = (h: HeroState) => MOD.initiative(h);

function mobAbilityLevel(level: number) { return clamp(1 + Math.floor(level / 10), 1, 5); }
/**
 * Any monster of the world can meet the hero: the monster's level comes from contentLevel() (slightly more often near
 * the hero's), the kind is one whose own level fits it, the monster's strength follows its level
 * (The Tale scales mob_hp_to_lvl / expected_damage_to_hero_per_hit by the mob level).
 */
function spawnMonster(h: HeroState, level = contentLevel(h)): Monster {
  const fits = MOBS.map((_, i) => i).filter((i) => MOBS[i][1] <= level);
  const fresh = fits.filter((i) => MOBS[i][1] >= level - 15);
  const mob = pick(fresh.length >= 5 ? fresh : fits.length ? fits : MOBS.map((_, i) => i));
  const abilities: Record<string, number> = { HIT: 1 };
  for (const id of MOBS[mob][5]) abilities[id] = ABILITIES[id].maxLevel === 1 ? 1 : mobAbilityLevel(level);
  const maxHp = Math.round(mobHpToLevel(level) * battleAttr(abilities, "THICK", "EXTRA_THICK", "THIN", "EXTRA_THIN"));
  const atk = damageToHeroPerHit(level) * battleAttr(abilities, "STRONG", "EXTRA_STRONG", "WEAK", "EXTRA_WEAK");
  return { name: MOBS[mob][0], type: MOBS[mob][2], mob, level, hp: maxHp, maxHp, atk, abilities, fx: emptyFx() };
}
/** mobs.storage.mob_type_fraction: share of monsters of this kind */
const TYPE_FRACTION: Record<string, number> = {};
for (const m of MOBS) TYPE_FRACTION[beingCode(m[2])] = (TYPE_FRACTION[beingCode(m[2])] || 0) + 1 / MOBS.length;
const typeFraction = (code: string) => TYPE_FRACTION[code] || 1 / MOBS.length;
/** how many levels above his own the hero is ready to fight, by risk level */
const DANGER_GAP: Record<string, number> = { VERY_HIGH: 8, HIGH: 5, NORMAL: 3, LOW: 1, VERY_LOW: 0 };
export const FLEE_PROBABILITY = 0.75;
/** in a fight with a stronger monster the hero runs at this share of health (× risk level rest threshold) */
export const FLEE_HEALTH_FRACTION = 0.35;
function mobInitiative(m: Monster) { return battleAttr(m.abilities, "FAST", "EXTRA_FAST", "SLOW", "EXTRA_SLOW"); }

/** actions.prototypes ActionBattlePvE1x1Prototype._create: the ways a meeting can end before the battle starts */
function startFight(h: HeroState, t: number, forced?: Monster) {
  const m = forced ?? spawnMonster(h);
  const code = beingCode(m.type);
  const say = (text: string, kind: DiaryKind = "fight") => log(h, t, kind, text);
  if (habitIs(h, "honor", -3) && rnd() < B.KILL_BEFORE_BATTLE_PROBABILITY) { // KILL_BEFORE_BATTLE (LEFT_3 honor)
    say(`${h.name} без лишних слов ${v(h, "прикончил", "прикончила")} врага (${m.name}), пока тот не опомнился.`);
    h.monster = m; h.prevMode = h.mode; h.mode = "fight"; m.hp = 0; finishFight(h, t); return;
  }
  if (code === "BIPED" && habitIs(h, "peace", 3) && rnd() < B.PEACEFULL_BATTLE_PROBABILITY / typeFraction("BIPED")) { // PEACEFULL_BATTLE
    say(`${h.name} и ${m.name} мирно расходятся: ${habitText(h, "peace")} не ищет драки.`, "habit"); return;
  }
  if (rnd() < MOD.fear(h)) { say(`${m.name} видит ${h.name} и в ужасе убегает, не дожидаясь боя.`); return; }
  if (h.companion && compHas(h, "CompanionExorcist") && ["DEMON", "ELEMENTAL"].includes(code) && rnd() < compMult(h, "CompanionExorcist")) {
    say(`${h.companion.name} изгоняет встречного: ${m.name}.`, "companion");
    h.monster = m; h.prevMode = h.mode; h.mode = "fight"; m.hp = 0; finishFight(h, t); return;
  }
  // Amber Tails: monsters are not cut to the hero's level, so the hero slips away from one that is far too strong
  if (!forced && m.level > h.level + (DANGER_GAP[h.prefs.risk] ?? 3) && rnd() < FLEE_PROBABILITY) {
    say(`${h.name} ${v(h, "заметил", "заметила")} издали ${m.name} (ур. ${m.level}) и благоразумно ${v(h, "обошёл", "обошла")} стороной.`); return;
  }
  h.monster = m;
  h.heroFx = emptyFx();
  h.prevMode = h.mode;
  h.mode = "fight";
  say(`На пути — ${m.name} (${m.type}, ур. ${m.level}). ${h.name} вступает в бой!`);
  // first strike: aggressive heroes (peacefulness LEFT_2/3) hit before the battle begins (BattleContext.use_first_strike)
  if (habitIs(h, "peace", -2)) h.heroFx.first = 1;
}

type Side = { name: string; hp: () => number; maxHp: () => number; dmg: (x: number) => void; heal: (x: number) => void;
  basic: () => number; abilities: Record<string, number>; fx: Effects; isHero: boolean };

function chooseActive(abs: Record<string, number>): string {
  const ids = Object.keys(abs).filter((id) => ABILITIES[id]?.type === "BATTLE" && ABILITIES[id].active);
  return weighted(ids, (id) => lvlParam(ABILITIES[id].priority, abs[id], 10)) || "HIT";
}
function strike(h: HeroState, att: Side, def: Side, mult: number, t: number, verbose: boolean): number {
  let dmg = att.basic() * mult * (1 + (rnd() * 2 - 1) * B.DAMAGE_DELTA); // Damage.randomize
  if (att.fx.rage.length) dmg *= att.fx.rage.shift()!;
  if (att.abilities.BERSERK) dmg *= 1 + lvlParam(ABILITIES.BERSERK.params.MAXIMUM_BONUS, att.abilities.BERSERK) * (1 - att.hp() / att.maxHp());
  if (att.abilities.CRITICAL_HIT && rnd() < lvlParam(ABILITIES.CRITICAL_HIT.params.CRITICAL_CHANCE, att.abilities.CRITICAL_HIT)) {
    dmg *= B.DAMAGE_CRIT_MULTIPLIER;
    if (verbose) log(h, t, "fight", `${att.name}: критический удар!`);
  }
  // honor LEFT_2/3 crits more against intelligent bipeds, RIGHT_2/3 against monsters (MONSTER_TYPE_BATTLE_CRIT_MAX_CHANCE / mob_type_fraction)
  if (att.isHero && h.monster) {
    const code = beingCode(h.monster.type);
    const hunt = (habitIs(h, "honor", -2) && code === "BIPED") || (habitIs(h, "honor", 2) && code === "MONSTER");
    if (hunt && rnd() < B.MONSTER_TYPE_BATTLE_CRIT_MAX_CHANCE / typeFraction(code)) {
      dmg *= B.DAMAGE_CRIT_MULTIPLIER;
      if (verbose) log(h, t, "fight", `${att.name} знает, куда бить: критический удар!`);
    }
  }
  if (def.isHero) dmg *= MOD.incomingDamage(h);
  if (att.fx.miss.length && rnd() < att.fx.miss.shift()!) return 0;
  if (def.abilities.NINJA && rnd() < lvlParam(ABILITIES.NINJA.params.MISS_PROBABILITY, def.abilities.NINJA)) return 0;
  // companion blocks a strike aimed at the hero
  if (def.isHero && h.companion) {
    // companion.defend_in_battle_probability × hero.companion_block_probability_multiplier (The Tale)
    const c0 = h.companion;
    const defend = (1 + ((c0.coherence / B.COMPANIONS_MAX_COHERENCE - 0.5) / 0.5) * B.COMPANIONS_BLOCK_MULTIPLIER_COHERENCE_DELTA) * B.COMPANIONS_DEFEND_PROBABILITY;
    const p = defend * (COMPANION_BLOCK_BY_DEDICATION[c0.dedication] ?? 1) * dedication(h)[2] * compMult(h, "CompanionBlockProbability");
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
  const real = Math.max(1, Math.round(dmg));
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
    basic: () => heroAttack(h), abilities: heroBattleAbilities(h), fx: h.heroFx, isHero: true,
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
  // aggressive heroes strike first (BattleContext first strike)
  if (h.heroFx.first) { h.heroFx.first = 0; order.unshift([hero, mob]); }
  // companion battle traits: each one strikes with COMPANIONS_BATTLE_STRIKE_PROBABILITY per turn, damage of a normal hit at the hero's level
  for (const ab of compBattleKinds(h)) {
    if (!h.companion || rnd() >= B.COMPANIONS_BATTLE_STRIKE_PROBABILITY * TT_TURNS_PER_TICK) continue;
    const comp: Side = { ...hero, name: h.companion.name, basic: () => damageToMobPerHit(h.level), abilities: { [ab]: 1 }, fx: emptyFx(), isHero: false, heal: () => undefined, dmg: () => undefined };
    useAbility(h, ABILITIES[ab] ? ab : "HIT", comp, mob, t);
  }
  // Amber Tails: monsters are not cut to the hero's level, so a hero losing to a stronger one runs away (no reward)
  if (m.level > h.level && m.hp > h.hp && h.hp < h.maxHp * FLEE_HEALTH_FRACTION * risk(h)[2] && rnd() < 0.5) {
    log(h, t, "fight", `${h.name} понимает, что ${m.name} не по зубам, и ${v(h, "сбежал", "сбежала")} с поля боя.`);
    h.monster = null; h.heroFx = emptyFx();
    h.mode = h.prevMode === "fight" || h.prevMode === "dead" ? (h.quest ? "travel" : "return") : h.prevMode;
    if (h.mode === "travel" && !h.quest) h.mode = "return";
    return;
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

/** The Tale: the hero dies, lies dead TURNS_TO_RESURRECT × level turns, then rises with full health and goes on with the quest. */
export const resurrectTicks = (h: HeroState) => ttTicks(B.TURNS_TO_RESURRECT * h.level * MOD.resurrectLength(h));
function heroDies(h: HeroState, t: number, killer: string) {
  h.hp = 0;
  h.stats.deaths += 1;
  log(h, t, "death", `${killer} оказывается сильнее. ${h.name} ${v(h, "пал", "пала")} в бою.`);
  h.prevMode = h.prevMode === "fight" || h.prevMode === "dead" ? (h.quest ? "travel" : "return") : h.prevMode;
  h.monster = null; h.mode = "dead"; h.heroFx = emptyFx(); h.resting = false; h.religionLeft = 0;
  h.modeTicks = resurrectTicks(h);
}

/** rewards of a monster of another level: closer to its level, but not below half or above 1.5× of the hero's */
const levelShare = (h: HeroState, level: number) => clamp(level / h.level, 0.5, 1.5);
function finishFight(h: HeroState, t: number) {
  const m = h.monster!;
  h.stats.kills += 1;
  const share = levelShare(h, m.level);
  const gold = Math.max(1, Math.round(rint(1, 4) * h.level * share));
  let exp = Math.round((4 + h.level * 3) * share);
  // EXP_FOR_KILL: the most aggressive heroes sometimes learn from a kill (peacefulness LEFT_3)
  if (habitIs(h, "peace", -3) && rnd() < B.EXP_FOR_KILL_PROBABILITY) exp += ttExp(h, B.EXP_FOR_KILL * (1 + (rnd() * 2 - 1) * B.EXP_FOR_KILL_DELTA));
  gainGold(h, gold);
  log(h, t, "fight", `Победа над врагом: ${m.name}. +${exp} опыта, +${gold} зол.`);
  gainExp(h, exp, t);
  companionCoherence(h, 0.01, t);
  // CompanionEatCorpses: not constructs, undead, demons and elementals
  if (h.companion && compHas(h, "CompanionEatCorpses") && !["CONSTRUCT", "UNDEAD", "DEMON", "ELEMENTAL"].includes(beingCode(m.type))
    && rnd() < B.COMPANIONS_EATEN_CORPSES_PER_BATTLE * compMult(h, "CompanionEatCorpses") * TICKS_PER_FIGHT) {
    const x = healCompanion(h, Math.round(B.COMPANIONS_HEAL_AMOUNT * B.COMPANIONS_EATEN_CORPSES_HEAL_AMOUNT));
    if (x) log(h, t, "companion", `${h.companion.name} подкрепляется трофеем (+${x} здоровья).`);
  }
  if (rnd() < ARTIFACT_LOOT_PROBABILITY * MOD.loot(h)) {
    const a = rollArtifact(h, MOBS[m.mob][4], 0, { level: Math.round((m.level + contentLevel(h)) / 2) });
    if (a && !tryEquip(h, a, t, `${v(h, "добыл", "добыла")} артефакт`) && h.inventory.length < bagSize(h)) {
      h.inventory.push({ name: a.name, price: sellPrice(h, a) });
      log(h, t, "loot", `${h.name} ${v(h, "добыл", "добыла")} артефакт «${artifactLabel(a)}», но свой лучше. Пойдёт на продажу.`);
    }
  } else if (rnd() < (BALANCE.GET_LOOT_PROBABILITY || 0.5) * 1.2 * MOD.loot(h)) findLoot(h, t, m);
  if (h.quest?.huntMob === m.name && h.quest.huntLeft) {
    h.quest.huntLeft -= 1;
    h.quest.progress = h.quest.length - h.quest.huntLeft;
  }
  wearArtifacts(h, t);
  h.monster = null;
  h.heroFx = emptyFx();
  h.mode = h.prevMode === "fight" || h.prevMode === "dead" ? "travel" : h.prevMode;
  if (h.mode === "travel" && !h.quest) h.mode = "return";
  // The Tale: SACRIFICE religion is performed right after a battle
  if (h.prefs.religion === "SACRIFICE" && needReligion(h)) startReligion(h, t);
}
/** our pace: a battle is ~1 tick, The Tale per-battle chances are kept per battle */
const TICKS_PER_FIGHT = 1;
/** our pace: an artifact drops from 6% of monsters (The Tale ARTIFACTS_LOOT_PER_DAY is tuned to its much longer levels) */
export const ARTIFACT_LOOT_PROBABILITY = 0.06;

// ---------- loot / potions ----------
/** Potions are left from older versions: the hero drinks the ones he has instead of resting; they are no longer sold. */
function tryPotion(h: HeroState, t: number): boolean {
  if (h.potions <= 0) return false;
  h.potions -= 1;
  h.hp = Math.min(h.maxHp, Math.max(h.hp, 0) + Math.ceil(h.maxHp * 0.5));
  log(h, t, "flavor", `${h.name} ${v(h, "выпил", "выпила")} зелье и снова бодр${v(h, "", "а")}.`);
  return true;
}
function findLoot(h: HeroState, t: number, from?: Monster) {
  const lvl = from ? from.level : contentLevel(h);
  const fits = MOBS.map((_, i) => i).filter((i) => MOBS[i][1] <= lvl);
  const pool = from ? MOBS[from.mob][3] : MOBS[pick(fits.length ? fits : [0])][3];
  const item: Item = { name: pick(pool), price: Math.max(1, Math.round(rint(2, 6) * h.level * levelShare(h, lvl))) };
  if (h.inventory.length >= bagSize(h)) {
    if (!from) log(h, t, "loot", `${h.name} ${v(h, "нашёл", "нашла")} ${item.name}, но сумка уже полна.`);
    return;
  }
  h.inventory.push(item);
  log(h, t, "loot", from ? `С врага ${h.name} ${v(h, "снял", "сняла")}: ${item.name}.` : `${h.name} ${v(h, "подобрал", "подобрала")} с земли: ${item.name}.`);
}

// ---------- rest (The Tale ActionRest) ----------
const restLength = (h: HeroState) => ttTicks(B.HEAL_LENGTH) * MOD.restLength(h);
/**
 * Our one deliberate deviation in combat: with The Tale's threshold (rest below 25% health) a hero practically
 * never dies — a single fight takes 12–20% of health (measured by scripts/simulate.ts). Heroes here push on longer
 * before resting; the risk level preference still scales it exactly as in The Tale.
 */
export const REST_IN_MOVE_MULTIPLIER = 0.6;
const needRestInMove = (h: HeroState) => h.hp < h.maxHp * B.HEALTH_IN_MOVE_TO_START_HEAL_FRACTION * REST_IN_MOVE_MULTIPLIER * risk(h)[2];
const needRestInTown = (h: HeroState) => h.hp < h.maxHp * B.HEALTH_IN_SETTLEMENT_TO_START_HEAL_FRACTION * risk(h)[2];
function restTick(h: HeroState) {
  const x = Math.round((h.maxHp / restLength(h)) * (1 + (rnd() * 2 - 1) * B.HEAL_STEP_FRACTION));
  h.hp = Math.min(h.maxHp, h.hp + Math.max(1, x));
}
/** returns true while the hero is busy resting in the field */
function restInMove(h: HeroState, t: number): boolean {
  if (!h.resting && needRestInMove(h)) {
    if (tryPotion(h, t)) return false;
    h.resting = true;
    log(h, t, "flavor", `${h.name} ${v(h, "устроил", "устроила")} привал, чтобы зализать раны.`);
  }
  if (!h.resting) return false;
  restTick(h);
  if (h.hp >= h.maxHp) h.resting = false;
  return true;
}

// ---------- religion (The Tale ActionReligionCeremony; type comes from the race) ----------
const religion = (h: HeroState) => RELIGIONS[h.prefs.religion] ?? RELIGIONS.PRAY;
const religionPeriodTicks = (h: HeroState) => ttTicks(religion(h)[1] * B.ACTION_RELIGION_PERIOD);
function needReligion(h: HeroState) { return h.religionLeft <= 0 && h.stats.ticks > h.lastReligion + religionPeriodTicks(h); }
const RELIGION_TEXT: Record<string, (h: HeroState) => string> = {
  PRAY: (h) => `${h.name} ${v(h, "опустился", "опустилась")} на колени и молится Янтарному духу.`,
  SACRIFICE: (h) => `${h.name} приносит в жертву Янтарному духу часть добычи.`,
  INCENSE: (h) => `${h.name} раскуривает благовония во славу Янтарного духа.`,
  SYMBOLS: (h) => `${h.name} выкладывает из камней священные символы.`,
  MEDITATION: (h) => `${h.name} погружается в медитацию.`,
};
function startReligion(h: HeroState, t: number) {
  h.religionLeft = ttTicks(religion(h)[3] * B.ACTION_RELIGION_TIME);
  log(h, t, "spirit", (RELIGION_TEXT[h.prefs.religion] ?? RELIGION_TEXT.PRAY)(h));
}
/** one tick of the ceremony; returns true while the hero is busy with it */
function religionTick(h: HeroState, t: number): boolean {
  if (h.religionLeft <= 0) return false;
  h.religionLeft -= 1;
  if (h.religionLeft > 0) return true;
  h.lastReligion = h.stats.ticks;
  const r = religion(h);
  const mult = rnd() < MOD.doubleReligion(h) ? 2 : 1;
  const exp = ttExp(h, r[2] * B.ACTION_RELIGION_EXPERIENCE * mult);
  const energy = r[2] * mult; // the older The Tale gave Keeper energy for the same ceremony
  h.energy = Math.min(MAX_ENERGY, h.energy + energy);
  log(h, t, "spirit", `${h.name} ${v(h, "закончил", "закончила")} обряд (${r[0]})${mult > 1 ? ", и Янтарный дух особенно щедр" : ""}: +${exp} опыта, +${energy} силы.`);
  gainExp(h, exp, t);
  return true;
}
/** start a ceremony when it is due (not SACRIFICE — that one waits for a battle) */
function religionDue(h: HeroState, t: number): boolean {
  if (h.religionLeft > 0) return religionTick(h, t);
  if (h.prefs.religion !== "SACRIFICE" && needReligion(h)) { startReligion(h, t); return true; }
  return false;
}

// ---------- quests (questgen types) ----------
const CHOICES: Record<string, { habit: "honor" | "peace"; options: [string, string] }> = {
  CARAVAN: { habit: "honor", options: ["ограбить караван", "честно охранять караван"] },
  DELIVERY: { habit: "honor", options: ["присвоить посылку", "доставить посылку в целости"] },
  SPYING: { habit: "honor", options: ["сдать сведения тому, кто больше заплатит", "передать сведения заказчику"] },
  COLLECT_DEBT: { habit: "peace", options: ["выбить долг силой", "договориться миром"] },
};
const QUEST_TEXT: Record<string, (h: HeroState, mob: string, town: string) => string> = {
  SPYING: (_h, _m, town) => `Шпионаж: разузнать, что замышляют в городе ${town}`,
  HUNT: (_h, mob) => `Охота: добыть трёх существ «${mob}»`,
  HOMETOWN: (_h, _m, town) => `Посетить родной город ${town} и навестить старых друзей`,
  SEARCH_SMITH: () => "Найти кузнеца и привести снаряжение в порядок",
  DELIVERY: (_h, _m, town) => `Доставка: отнести посылку в город ${town}`,
  CARAVAN: (_h, _m, town) => `Караван: сопроводить обоз до города ${town}`,
  COLLECT_DEBT: () => "Вернуть долг у нерадивого должника",
  HELP_FRIEND: (h, _m, town) => `Помочь соратнику${h.prefs.friend != null ? ` ${PERSONS[h.prefs.friend]?.name[0] ?? ""}` : ""} в городе ${town}`,
  INTERFERE_ENEMY: (h, _m, town) => `Навредить противнику${h.prefs.enemy != null ? ` ${PERSONS[h.prefs.enemy]?.name[0] ?? ""}` : ""} в городе ${town}`,
  HELP: () => "Помочь горожанам с их бедой",
  PILGRIMAGE: () => "Паломничество к святым местам",
};
/** The Tale get_places_path_modifiers_effects: race, home town, friend and enemy cities, taxes change how far a city feels */
function pathModifier(h: HeroState, town: string, placeId?: number) {
  let m = 1;
  if (townRace(town) === h.race) m -= B.PATH_MODIFIER_MINOR_DELTA;
  if (h.prefs.place === town) m -= B.PATH_MODIFIER_NORMAL_DELTA;
  if (placeId !== undefined) {
    if (h.prefs.friend != null && PERSONS[h.prefs.friend]?.place === placeId) m -= B.PATH_MODIFIER_NORMAL_DELTA;
    if (h.prefs.enemy != null && PERSONS[h.prefs.enemy]?.place === placeId) m += B.PATH_MODIFIER_NORMAL_DELTA;
    if (placeAttr(placeId, "TAX") > 0) m += B.PATH_MODIFIER_MAJOR_DELTA;
  }
  return Math.max(B.PATH_MINIMUM_COST_MULTIPLIER, m);
}
/** cities with an active holy-city specialization (PILGRIMAGE goes there) */
const holyCities = () => PLACES.map((p) => p.id).filter((id) => placeInfo(id).modifier === "HOLY_CITY");
/**
 * quests.logic choose_quest priorities: normal quests 1 (smith 0.25), character quests (hunt for the preferred prey,
 * home town, friend, enemy) × CHARACTER_QUEST_PRIORITY; friend / enemy quests are favoured by peacefulness
 * (HABIT_QUEST_PRIORITY_MODIFIER); pilgrimage only to an existing holy city.
 */
function questPriority(h: HeroState, q: string, here: number): number {
  const character = MOD.characterQuests(h);
  const friend = h.prefs.friend != null ? PERSONS[h.prefs.friend] : undefined;
  const enemy = h.prefs.enemy != null ? PERSONS[h.prefs.enemy] : undefined;
  switch (q) {
    case "SEARCH_SMITH": return 0.25;
    case "HUNT": return h.prefs.mob ? character : 0;
    case "HOMETOWN": return h.prefs.place && h.prefs.place !== h.town ? character : 0;
    case "HELP_FRIEND": return friend && friend.place !== here ? character * (1 + (habitIs(h, "peace", 3) ? B.HABIT_QUEST_PRIORITY_MODIFIER : 0)) : 0;
    case "INTERFERE_ENEMY": return enemy && enemy.place !== here ? character * (1 + (habitIs(h, "peace", -3) ? B.HABIT_QUEST_PRIORITY_MODIFIER : 0)) : 0;
    case "PILGRIMAGE": return holyCities().some((id) => id !== here) ? 0.1 : 0;
    default: return 1;
  }
}
export function newQuest(h: HeroState, t: number, target?: QuestTarget) {
  const types = QUEST_TYPES.map((q) => q[0]);
  const here = heroPlace(h).id;
  const type = target ? (target.action === "harm" ? "INTERFERE_ENEMY" : "HELP")
    : weighted(types, (q) => questPriority(h, q, here)) ?? "HELP";
  // Amber Tails: a quest's content is not cut to the hero's level (contentLevel: any level, slightly more often near his)
  const qLevel = contentLevel(h);
  const mobs = MOBS.map((_, i) => i).filter((i) => MOBS[i][1] <= qLevel);
  const preferred = h.prefs.mob ? MOBS.findIndex((m) => m[0] === h.prefs.mob) : -1;
  const mob = MOBS[preferred >= 0 ? preferred : pick(mobs.length ? mobs : [0])][0];
  const friendOrEnemy = !target && (type === "HELP_FRIEND" || type === "INTERFERE_ENEMY")
    ? (type === "HELP_FRIEND" ? h.prefs.friend : h.prefs.enemy) ?? undefined : undefined;
  // world: the quest leads to a real city along roads; length, speed and danger come from the route
  const dest = target?.placeId ?? (target?.town ? placeByName(target.town)?.id : undefined)
    ?? (type === "HOMETOWN" && h.prefs.place ? placeByName(h.prefs.place)?.id : undefined)
    ?? (friendOrEnemy !== undefined ? PERSONS[friendOrEnemy]?.place : undefined)
    ?? (type === "PILGRIMAGE" ? pick(holyCities().filter((id) => id !== here).concat(holyCities().length ? [] : [questDestination(here, rnd)])) : undefined)
    ?? (type === "HUNT" || type === "SEARCH_SMITH" ? here : questDestination(here, rnd));
  const town = PLACES[dest].name;
  const f = routeFactors(route(here, dest));
  const cells = dest === here ? rint(12, 20) : f.length;
  const length = Math.max(4, Math.round((Math.max(10, cells / Math.max(0.3, f.speed)) + h.level) * (type === "PILGRIMAGE" ? 2 : 1) * pathModifier(h, town, dest)));
  // CHARISMA and companion traits work through MOD.questMoney when the reward is paid
  const reward = Math.round((15 + h.level * 8) * levelShare(h, qLevel));
  const person = target?.personId !== undefined ? personById(target.personId) : undefined;
  let title = target
    ? `${target.action === "harm" ? "Навредить" : "Помочь"} ${target.emissaryName ? `эмиссару ${target.emissaryName} в ${town}` : person ? `жителю ${town} по имени ${person.name[0]}` : `городу ${town}`}`
    : QUEST_TEXT[type]?.(h, mob, town) ?? QUEST_TYPES.find((x) => x[0] === type)![1];
  // world: a Master of the destination city gives the quest (The Tale: quests are for persons and places)
  let personId = target?.personId ?? friendOrEnemy;
  if (!target && personId === undefined && type !== "HUNT" && type !== "PILGRIMAGE") {
    personId = questPerson(dest, rnd);
    const m = PERSONS[personId];
    title += ` (по просьбе ${m.name[1] || m.name[0]})`;
  }
  const q: Quest = { type, title, length, progress: 0, reward, town, target, personId, level: qLevel,
    placeId: dest, speed: dest === here ? 1 : f.speed, danger: dest === here ? 1 : f.danger };
  if (!target && CHOICES[type]) q.choice = { ...CHOICES[type], at: Math.floor(length / 2) };
  if (type === "HUNT") { q.huntMob = mob; q.huntLeft = 3; q.length = 3; }
  h.quest = q;
  h.mode = "travel"; h.modeTicks = 0;
  log(h, t, "quest", `Новое задание: «${q.title}». ${h.name} отправляется в путь.`);
}
/**
 * quests: at a choice the hero takes the option of his own habit with probability |habit| / HABITS_BORDER (otherwise at random)
 * and gets up to HABIT_QUEST_REWARD_MAX_BONUS more reward for it. The Keeper's vote changes habits by HABITS_ACTIVE_DELTA,
 * the hero's own choice by HABITS_PASSIVE_DELTA and only against his current leaning.
 */
function resolveChoice(h: HeroState, t: number) {
  const q = h.quest!, c = q.choice!;
  const raw = h.habits[c.habit];
  const strength = Math.min(1, Math.abs(raw) / B.HABITS_BORDER);
  const leaning: 0 | 1 = raw >= 0 ? 1 : 0;
  const own: 0 | 1 = raw !== 0 && rnd() < strength ? leaning : (rnd() < 0.5 ? 0 : 1);
  const picked: 0 | 1 = c.vote ?? own;
  c.picked = picked;
  const dir = picked === 1 ? 1 : -1;
  if (c.vote !== undefined) changeHabit(h, c.habit, dir * B.HABITS_ACTIVE_DELTA);
  else habitTowards(h, c.habit, dir * B.HABITS_PASSIVE_DELTA);
  if (raw !== 0 && picked === leaning) q.reward = Math.round(q.reward * (1 + strength * B.HABIT_QUEST_REWARD_MAX_BONUS));
  log(h, t, "habit", `${h.name} ${v(h, "решил", "решила")} ${c.options[picked]}${c.vote !== undefined ? " (по воле Янтарного духа)" : ""}. Теперь ${v(h, "он", "она")} — ${habitText(h, c.habit)}.`, true);
}
function completeQuest(h: HeroState, t: number) {
  const q = h.quest!;
  const [, , , expMod, rewardMod] = risk(h);
  h.stats.quests += 1;
  // quest_money_reward_multiplier: 1 + risk level reward_modifier (VERY_HIGH ×3, LOW and below — almost nothing)
  // + CHARISMA and companion traits (QUEST_MONEY_REWARD)
  const reward = Math.max(1, Math.round(q.reward * Math.max(0, 1 + rewardMod + MOD.questMoney(h))));
  gainGold(h, reward);
  const exp = Math.round((20 + h.level * 15) * levelShare(h, q.level ?? h.level) * expMod * (1 + (q.placeId !== undefined ? placeAttr(q.placeId, "EXPERIENCE_BONUS") : 0))) + (q.expBonus || 0);
  if (q.placeId !== undefined) setPlace(h, q.placeId);
  log(h, t, "quest", `Задание «${q.title}» выполнено! Награда: ${reward} зол. и ${exp} опыта.`, true);
  gainExp(h, exp, t);
  companionCoherence(h, 0.1, t);
  // world: the quest brings political power (base_quest_power by level, city freedom, card bonus) to its Master and city;
  // a harm target or a dishonest choice takes power away instead
  if (q.target?.emissaryId !== undefined) {
    // stage 3: a quest for a guild emissary brings power to the emissary (or harms it), not to the city
    const amount = Math.round((q.target.placeId !== undefined ? questPower(h.level, q.target.placeId) : 0) * (1 + MOD.power(h))) + (q.powerBonus || 0);
    worldAct(h, { kind: "emissary", op: "quest", emissaryId: q.target.emissaryId, action: q.target.action ?? "help", amount });
  } else if (q.placeId !== undefined || q.target || q.powerBonus) {
    const sign = q.target?.action === "harm" || q.type === "INTERFERE_ENEMY" || q.choice?.picked === 0 ? -1 : 1;
    const placeId = q.target?.placeId ?? q.placeId;
    const amount = sign * (Math.round((placeId !== undefined ? questPower(h.level, placeId) : 0) * (1 + MOD.power(h))) + (q.powerBonus || 0));
    worldAct(h, { kind: "power", town: q.target?.town ?? q.town, placeId, personId: q.target?.personId ?? q.personId, amount, clanId: h.clanId });
    if (h.worldOutbox!.length > 200) h.worldOutbox!.splice(0, h.worldOutbox!.length - 200);
  }
  if (rnd() < (BALANCE.ARTIFACT_FOR_QUEST_PROBABILITY || 0.2) + nb(h, "BUSINESSMAN", "PROBABILITY", 0) || q.type === "SEARCH_SMITH") {
    const a = rollArtifact(h, undefined, q.type === "SEARCH_SMITH" ? 2 : 0, { level: q.level });
    if (a) tryEquip(h, a, t, `${v(h, "получил", "получила")} в награду`);
  }
  if (q.type === "SEARCH_SMITH") { const r = repairArtifact(h); if (r) log(h, t, "loot", `Кузнец бесплатно чинит ${artifactLabel(r)}.`); }
  if (q.type === "PILGRIMAGE") { h.energy = Math.min(MAX_ENERGY, h.energy + 30); log(h, t, "spirit", "Паломничество укрепило связь с Янтарным духом: +30 силы.", true); }
  h.mode = "return";
  h.modeTicks = Math.max(1, Math.ceil(q.length / 3));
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
/** normal_loot_cost_at_lvl (The Tale coins) */
const lootCost = (lvl: number) => Math.floor(B.NORMAL_LOOT_COST * (lvl > 1 ? Math.log(lvl) / Math.log(1.3) : 0)) + 1;
/** companion traits that act when the hero enters a city (companions/abilities/effects.py) */
function companionInTown(h: HeroState, t: number) {
  const c = h.companion;
  if (!c) return;
  const lvl = compLevel(h, "CompanionEat");
  for (const [a, b] of compEff(h, "CompanionEat")) {
    const cost = Math.min(h.gold, Math.round(normalActionPrice(h.level) * 0.1 * aprox(a, b, lvl) * compMult(h, "CompanionEatDiscount")));
    if (cost > 0) { spendGold(h, cost, "HEAL_COMPANION"); log(h, t, "companion", `${h.name} тратит ${cost} зол. на еду для ${c.name}.`); }
  }
  if (compHas(h, "CompanionStealMoney")) {
    const g = ttGold(h.level, lootCost(h.level) * (0.8 + rnd() * 0.4) * compMult(h, "CompanionStealMoney") + 1);
    gainGold(h, g); log(h, t, "companion", `${c.name} вытаскивает у зевак ${g} зол.`);
  }
  if (compHas(h, "CompanionStealItem") && rnd() < Math.min(0.8, 0.2 * compMult(h, "CompanionStealItem"))) {
    if (rnd() < B.ARTIFACT_FOR_QUEST_PROBABILITY / 4) {
      const a = rollArtifact(h);
      if (a && !tryEquip(h, a, t, `${v(h, "получил", "получила")} от ${c.name}`) && h.inventory.length < bagSize(h)) h.inventory.push({ name: a.name, price: sellPrice(h, a) });
    } else findLoot(h, t);
  }
  if (compHas(h, "CompanionDrinkArtifact") && h.inventory.length && rnd() < 0.3 * compMult(h, "CompanionDrinkArtifact")) {
    const it = h.inventory.splice(rint(0, h.inventory.length - 1), 1)[0];
    log(h, t, "companion", `${c.name} пропивает ${it.name} из сумки.`);
  }
  // Unsociable: leaves in a city with the probability of its trait
  if (rnd() < compSum(h, "Unsociable")) loseCompanion(h, t, `${c.name} решает остаться в городе и покидает ${h.name}.`);
}
/** heroes.objects.switch_spending: pick the next goal by priority */
function switchSpending(h: HeroState, except?: string) {
  const list = SPENDINGS.filter((x) => x[0] !== except && !(x[0] === "HEAL_COMPANION" && !h.companion));
  const dandy = nb(h, "DANDY", "PRIORITY_MULTIPLIER", 1);
  h.nextSpending = weighted(list, (x) => x[2] * (["SHARPENING_ARTIFACT", "REPAIRING_ARTIFACT", "BUYING_ARTIFACT"].includes(x[0]) ? dandy : 1)
    * (x[0] === "HEAL_COMPANION" ? dedication(h)[3] : 1))![0];
}
/** actions.prototypes ActionInPlace.spend_money */
function spendMoney(h: HeroState, t: number) {
  const price = spendingPrice(h);
  const what = h.nextSpending;
  const enough = h.gold >= price;
  const pay = () => { spendGold(h, price, what); switchSpending(h); };
  switch (what) {
    case "INSTANT_HEAL":
      if (h.hp > h.maxHp * B.SPEND_MONEY_FOR_HEAL_HEALTH_FRACTION) { if (enough) switchSpending(h); return; }
      if (!enough) return;
      pay(); { const x = h.maxHp - h.hp; h.hp = h.maxHp; log(h, t, "town", `${h.name} ${v(h, "заплатил", "заплатила")} лекарю ${price} зол. и ${v(h, "восстановил", "восстановила")} ${x} здоровья.`); }
      return;
    case "BUYING_ARTIFACT": {
      if (!enough) return;
      const empty = h.equipment.map((a, i) => (a ? -1 : i)).filter((i) => i >= 0);
      const prefer = h.prefs.slot !== null && rnd() < B.ARTIFACT_FROM_PREFERED_SLOT_PROBABILITY ? [h.prefs.slot] : null;
      const slots = prefer ?? (empty.length ? empty : SLOTS.map((_, i) => i).filter((i) => i !== h.prefs.favorite));
      const a = rollArtifact(h, undefined, 0, { better: true, slots });
      if (!a) return;
      pay();
      if (!tryEquip(h, a, t, `${v(h, "купил", "купила")} за ${price} зол.`)) {
        h.inventory.push({ name: a.name, price: sellPrice(h, a) });
        log(h, t, "town", `${h.name} ${v(h, "купил", "купила")} ${a.name} за ${price} зол., но своё снаряжение оказалось лучше. Пойдёт на продажу.`);
      }
      return;
    }
    case "SHARPENING_ARTIFACT": {
      if (!enough || !h.equipment.some(Boolean)) { if (!h.equipment.some(Boolean)) switchSpending(h, what); return; }
      pay(); const a = sharpArtifact(h)!;
      log(h, t, "town", `${h.name} ${v(h, "отдал", "отдала")} ${price} зол. за заточку: ${a.name} теперь сила ${a.power}.`);
      return;
    }
    case "REPAIRING_ARTIFACT": {
      if (!enough || !h.equipment.some(Boolean)) { if (!h.equipment.some(Boolean)) switchSpending(h, what); return; }
      pay(); const a = repairArtifact(h)!;
      log(h, t, "town", `${h.name} ${v(h, "починил", "починила")} ${a.name} за ${price} зол.`);
      return;
    }
    case "USELESS":
      if (!enough) return;
      pay(); log(h, t, "town", `${h.name} ${v(h, "прокутил", "прокутила")} ${price} зол. в таверне. Ни о чём не жалеет.`);
      return;
    case "EXPERIENCE": {
      if (!enough) return;
      pay();
      const exp = ttExp(h, Math.floor(B.BASE_EXPERIENCE_FOR_MONEY_SPEND * (1 + (rnd() * 2 - 1) * B.EXPERIENCE_DELTA_FOR_MONEY_SPEND) + 1));
      log(h, t, "town", `${h.name} ${v(h, "заплатил", "заплатила")} учителю ${price} зол. и ${v(h, "получил", "получила")} ${exp} опыта.`);
      gainExp(h, exp, t);
      return;
    }
    case "HEAL_COMPANION": {
      const c = h.companion;
      if (!c) { switchSpending(h); return; }
      if (c.hp >= c.maxHp) { if (enough) switchSpending(h); return; }
      if (!enough) return;
      pay(); const x = healCompanion(h, B.COMPANIONS_REGEN_BY_MONEY_SPEND);
      log(h, t, "companion", `${h.name} ${v(h, "заплатил", "заплатила")} ${price} зол. за лечение спутника (${c.name} +${x} здоровья).`);
      return;
    }
  }
}
function tickTown(h: HeroState, t: number) {
  if (h.modeTicks === 0) {
    if (h.inventory.length) {
      const mult = (1 + MOD.sell(h)) * (1 + placeAttr(heroPlace(h).id, "SELL_PRICE"));
      const sum = Math.round(h.inventory.reduce((s, i) => s + i.price, 0) * mult);
      log(h, t, "town", `${h.name} ${v(h, "продал", "продала")} добычу (${h.inventory.length} шт.) за ${sum} зол.`);
      gainGold(h, sum);
      h.inventory = [];
    }
    companionInTown(h, t);
  }
  if (h.modeTicks === 1) spendMoney(h, t);
  if (h.modeTicks >= 2 && religionDue(h, t)) return; // the ceremony takes a few ticks
  if (h.modeTicks === 3 && rnd() < 0.4) log(h, t, "flavor", `${h.name} в городе: ${pick(DONOTHING)}.`);
  // rest in the settlement: The Tale ActionRest speed
  if (h.hp < h.maxHp) restTick(h);
  if (h.companion) {
    let heal = BALANCE.COMPANIONS_HEAL_AMOUNT / 4;
    heal *= 1 + 0.25 * (abilityLevel(h, "HEALING") + abilityLevel(h, "MAGE_MECHANICS") + abilityLevel(h, "WITCHCRAFT"));
    if (compHas(h, "CompanionRegenerate") && rnd() < B.COMPANIONS_REGEN_ON_HEAL_PER_HEAL * compMult(h, "CompanionRegenerate")) heal += B.COMPANIONS_HEAL_AMOUNT * B.COMPANIONS_REGEN_ON_HEAL_AMOUNT;
    const got = healCompanion(h, Math.round(heal));
    if (got && compHas(h, "CompanionExpPerHeal") && rnd() < 0.3 * compMult(h, "CompanionExpPerHeal")) gainExp(h, B.COMPANIONS_EXP_PER_HEAL, t);
  }
  if (rnd() < B.HABIT_IN_PLACE_EVENTS_IN_TURN * TT_TURNS_PER_TICK) habitEvent(h, t);
  h.modeTicks += 1;
  const idle = Math.round(4 * MOD.idleLength(h));
  if (h.modeTicks >= idle && !needRestInTown(h) && (h.hp >= h.maxHp || rnd() < 0.1)) newQuest(h, t);
}

// ---------- travel ----------
function moveSpeed(h: HeroState) {
  // honor RIGHT_3: kind people sometimes give the hero a lift (PICKED_UP_IN_ROAD)
  const lift = habitIs(h, "honor", 3) && rnd() < B.PICKED_UP_IN_ROAD_PROBABILITY ? B.PICKED_UP_IN_ROAD_TELEPORT_LENGTH : 0;
  return MOD.speed(h) + lift;
}
function encounterChance(h: HeroState, base: number) {
  if (compHas(h, "Deathy")) return base * 0.05;
  return Math.max(0, base * (1 + compSum(h, "BattleProbability")));
}
function travelEvents(h: HeroState, t: number) {
  const r = rnd();
  if (r < encounterChance(h, 0.15 * (h.quest?.danger ?? 1))) { startFight(h, t); return; }
  if (r < 0.27) log(h, t, "flavor", flavor(h));
  else if (r < 0.34) findLoot(h, t);
  if (rnd() < 2 / TICKS_PER_DAY * 4) findCollectionItem(h, t);
  if (rnd() < B.HABIT_MOVE_EVENTS_IN_TURN * TT_TURNS_PER_TICK) habitEvent(h, t);
  // CompanionSayWisdom: COMPANIONS_GET_EXP_MOVE_EVENTS_PER_HOUR wisdom moments, experience not modified by the hero's bonuses
  if (h.companion && compHas(h, "CompanionSayWisdom") && rnd() < B.COMPANIONS_GET_EXP_MOVE_EVENTS_PER_HOUR * TICK_SEC / 3600 * compMult(h, "CompanionSayWisdom")) {
    const x = Math.max(1, ttExp(h, B.COMPANIONS_EXP_PER_MOVE_GET_EXP));
    h.exp += x; gainExp(h, 0, t);
    log(h, t, "companion", `${h.companion.name} делится мудростью (+${x} опыта).`);
  }
}
function tickTravel(h: HeroState, t: number) {
  const q = h.quest!;
  if (restInMove(h, t)) return;
  if (religionDue(h, t)) return;
  if (q.type !== "HUNT") {
    let step = moveSpeed(h) * (q.speed ?? 1);
    // CompanionFly: a short hop (COMPANIONS_FLY_DISTANCE); CompanionTeleport: straight to the next key point of the quest
    if (h.companion && compHas(h, "CompanionFly") && rnd() < compSum(h, "CompanionFly")) {
      step += B.COMPANIONS_FLY_DISTANCE * 2;
      if (rnd() < 0.2) log(h, t, "companion", `${h.companion.name} подхватывает ${h.name} и переносит по воздуху.`);
    }
    if (h.companion && compHas(h, "CompanionTeleport") && rnd() < compSum(h, "CompanionTeleport") / 10) {
      const next = q.choice && q.choice.picked === undefined && q.progress < q.choice.at ? q.choice.at : q.length;
      step = Math.max(step, next - q.progress);
      log(h, t, "companion", `${h.companion.name} отправляет ${h.name} пневмопочтой прямо к цели.`);
    }
    q.progress = Math.min(q.length, q.progress + step);
    if (q.choice && q.choice.picked === undefined && q.progress >= q.choice.at) resolveChoice(h, t);
  } else if (rnd() < 0.35) {
    // hunting: look for the prey
    const idx = MOBS.findIndex((x) => x[0] === q.huntMob);
    const m = spawnMonster(h, Math.max(idx >= 0 ? MOBS[idx][1] : 1, q.level ?? contentLevel(h)));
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
  if (restInMove(h, t)) return;
  if (religionDue(h, t)) return;
  h.modeTicks -= moveSpeed(h);
  if (h.modeTicks <= 0) { enterTown(h, t); return; }
  const r = rnd();
  if (r < encounterChance(h, 0.08)) startFight(h, t);
  else if (r < 0.18) log(h, t, "flavor", flavor(h));
}
function tickDead(h: HeroState, t: number) {
  h.modeTicks -= 1;
  if (h.modeTicks <= 0) revive(h, t, `${h.name} ${v(h, "очнулся", "очнулась")} и, отряхнувшись, ${v(h, "продолжил", "продолжила")} путь. Жизнь продолжается!`);
}
/** The Tale resurrect(): full health, the hero goes on with what he was doing */
function revive(h: HeroState, t: number, text: string) {
  h.hp = h.maxHp; h.resting = false;
  if (h.quest) { h.mode = "travel"; h.modeTicks = 0; }
  else { h.mode = "return"; h.modeTicks = Math.max(1, h.modeTicks); }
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
/** habit events by category (heroes habits NOBLE / DISHONORABLE / PEACEABLE / AGGRESSIVE): only for strong habits (2nd and 3rd intervals) */
const HABIT_EVENTS: Record<string, ((h: HeroState) => string)[]> = {
  NOBLE: [
    (h) => `${h.name} ${v(h, "помог", "помогла")} старухе поднять корзину на верхний ярус`,
    (h) => `${h.name} ${v(h, "вернул", "вернула")} растяпе-торговцу оброненный кошель`,
    (h) => `${h.name} ${v(h, "заступился", "заступилась")} за юнгу, которого обижали матросы`,
  ],
  DISHONORABLE: [
    (h) => `${h.name} ${v(h, "обыграл", "обыграла")} простака в кости крапленными костями`,
    (h) => `${h.name} ${v(h, "стащил", "стащила")} с лотка всё, что плохо лежало`,
    (h) => `${h.name} ${v(h, "продал", "продала")} доверчивому фермеру «карту облачных кладов»`,
  ],
  PEACEABLE: [
    (h) => `${h.name} ${v(h, "помирил", "помирила")} двух соседей, деливших межу`,
    (h) => `${h.name} ${v(h, "уговорил", "уговорила")} задиру-пирата не начинать драку`,
    (h) => `${h.name} ${v(h, "накормил", "накормила")} голодного зверька и ${v(h, "отпустил", "отпустила")} восвояси`,
  ],
  AGGRESSIVE: [
    (h) => `${h.name} ${v(h, "затеял", "затеяла")} драку в портовом кабаке`,
    (h) => `${h.name} ${v(h, "отвесил", "отвесила")} затрещину нахальному лавочнику`,
    (h) => `${h.name} ${v(h, "распугал", "распугала")} мирных путников, размахивая оружием`,
  ],
};
/** heroes.logic / habits: an event of the hero's strong habit with a reward by HABIT_EVENT_*_PRIORITY */
function habitEvent(h: HeroState, t: number) {
  const cats: string[] = [];
  if (habitIs(h, "honor", 2)) cats.push("NOBLE");
  if (habitIs(h, "honor", -2)) cats.push("DISHONORABLE");
  if (habitIs(h, "peace", 2)) cats.push("PEACEABLE");
  if (habitIs(h, "peace", -2)) cats.push("AGGRESSIVE");
  if (!cats.length) return;
  const what = pick(HABIT_EVENTS[pick(cats)])(h);
  const reward = weighted(["NOTHING", "MONEY", "ARTIFACT", "EXPERIENCE"], (x) => B[`HABIT_EVENT_${x}_PRIORITY`] as number);
  if (reward === "MONEY") { const g = ttGold(h.level, lootCost(h.level)); gainGold(h, g); log(h, t, "habit", `${what}: +${g} зол.`); }
  else if (reward === "ARTIFACT") {
    const a = rollArtifact(h);
    if (a && tryEquip(h, a, t, `${v(h, "получил", "получила")} за это`)) log(h, t, "habit", `${what}.`);
    else if (a && h.inventory.length < bagSize(h)) { h.inventory.push({ name: a.name, price: sellPrice(h, a) }); log(h, t, "habit", `${what} и ${v(h, "получил", "получила")} ${artifactLabel(a)}.`); }
    else log(h, t, "habit", `${what}.`);
  } else if (reward === "EXPERIENCE") {
    const x = ttExp(h, B.HABIT_EVENT_EXPERIENCE * (1 + (rnd() * 2 - 1) * B.HABIT_EVENT_EXPERIENCE_DELTA));
    log(h, t, "habit", `${what} и ${v(h, "набрался", "набралась")} опыта (+${x}).`);
    gainExp(h, x, t);
  } else log(h, t, "habit", `${what}.`);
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

// ---------- cards (The Tale game/cards/effects.py) ----------
const PLAYABLE = new Set(["AddGold", "AddExperience", "GetArtifact", "InstantMonsterKill", "HealCompanion", "GetCompanion", "ChangeHabit",
  "AddCompanionExpirence", "ShortTeleport", "LongTeleport", "SharpRandomArtifact", "SharpAllArtifacts", "RepairRandomArtifact",
  "RepairAllArtifacts", "UpgradeArtifact", "CancelQuest", "ResetAbilities", "ReleaseCompanion", "Regeneration", "StopIdleness",
  "GiveCommonCards", "KeepersGoods", "ChangeAbilitiesChoices",
  "AddPoliticPower", "GiveStability", "ChangeItemOfExpenditure", "ChangePreference", "ChangeHistory", "FreezeCompanion",
  "QuestForPlace", "QuestForPerson", "QuestForEmissary", "CreateClan", "AddClansPoints"]);
export const cardPlayable = (i: number) => PLAYABLE.has(CARDS[i].effect);
function drawCard(maxRarity = 4): number {
  const ids = CARDS.map((_, i) => i).filter((i) => cardPlayable(i) && CARDS[i].rarity <= maxRarity);
  return weighted(ids, (i) => [100, 30, 10, 3, 1][CARDS[i].rarity])!;
}
const argNum = (args: string, key: string, def: number) => { const m = new RegExp(`${key}=([\\d.]+)`).exec(args); return m ? Number(m[1]) : def; };
/** ModificatorBase.modificator = base × LEVEL_MULTIPLIERS[level-1]; InvertModificatorBase divides */
const cardMod = (args: string, base: number) => base * CARD_LEVEL_MULTIPLIERS[argNum(args, "level", 1) - 1];
const cardInvMod = (args: string, base: number) => base / CARD_LEVEL_MULTIPLIERS[argNum(args, "level", 1) - 1];
const CARD_MAX_POWER = 600 * CARD_LEVEL_MULTIPLIERS[2]; // tt_logic politic_power: EXPECTED_STABLE_BASE_QUEST_POWER × LEVEL_MULTIPLIERS[2]
const TOP_CARD_POINTS_BONUS = 100; // tt_logic clans: 0.1 × PRICE_START_EVENT
export const PREFERENCES: Record<string, string> = {
  risk: "уровень риска", slot: "экипировка", favorite: "любимая вещь", mob: "любимая добыча", place: "родной город", religion: "религиозность", archetype: "архетип",
  friend: "соратник", enemy: "противник", dedication: "отношение к спутнику", empathy: "эмпатия",
};
export const HISTORY: Record<string, [string, string[]]> = {
  upbringing: ["воспитание", UPBRINGINGS], deathAge: ["возраст смерти", DEATH_AGES], firstDeath: ["первая смерть", FIRST_DEATHS],
};
/** value for cards with a form: "key:value" or a plain value */
function parseValue(value: unknown): [string | undefined, string | undefined] {
  if (value === undefined || value === null || value === "") return [undefined, undefined];
  const s = String(value);
  const i = s.indexOf(":");
  return i > 0 ? [s.slice(0, i), s.slice(i + 1)] : [undefined, s];
}
function setPreference(h: HeroState, key: string, raw: string | undefined): string | null {
  const p = h.prefs;
  const choose = <T>(list: T[], cur: T) => { const rest = list.filter((x) => x !== cur); return rest.length ? pick(rest) : cur; };
  switch (key) {
    case "risk": { const val = raw ?? choose(RISK_LEVELS.map((r) => r[0]), p.risk); if (!RISK_LEVELS.some((r) => r[0] === val)) return "Нет такого уровня риска"; if (val === p.risk) return "Предпочтение уже такое"; p.risk = val; return `уровень риска: ${risk(h)[1]}`; }
    case "slot": case "favorite": {
      const val = raw !== undefined ? Number(raw) : choose(SLOTS.map((_, i) => i), p[key] ?? -1);
      if (!(val >= 0 && val < SLOTS.length)) return "Нет такого слота";
      if (val === p[key]) return "Предпочтение уже такое";
      p[key] = val; return `${PREFERENCES[key]}: ${SLOTS[val]}`;
    }
    case "mob": {
      const known = MOBS.filter((m) => m[1] <= h.level).map((m) => m[0]);
      const val = raw ?? choose(known, p.mob ?? "");
      if (!MOBS.some((m) => m[0] === val)) return "Нет такого существа";
      if (val === p.mob) return "Предпочтение уже такое";
      p.mob = val; return `любимая добыча: ${val}`;
    }
    case "place": { const val = raw ?? choose(TOWNS, p.place ?? ""); if (!TOWNS.includes(val)) return "Нет такого города"; if (val === p.place) return "Предпочтение уже такое"; p.place = val; return `родной город: ${val}`; }
    case "religion": { const val = raw ?? choose(Object.keys(RELIGIONS), p.religion); if (!RELIGIONS[val]) return "Нет такой религии"; if (val === p.religion) return "Предпочтение уже такое"; p.religion = val; return `религиозность: ${RELIGIONS[val][0]}`; }
    case "friend": case "enemy": {
      const other = key === "friend" ? p.enemy : p.friend;
      const found = raw === undefined ? undefined : /^\d+$/.test(raw) ? PERSONS[Number(raw)] : PERSONS.find((x) => x.name[0] === raw);
      if (raw !== undefined && !found) return "Нет такого Мастера";
      const val = found ? found.id : choose(PERSONS.map((x) => x.id).filter((id) => id !== other), p[key] ?? -1);
      if (val === other) return key === "friend" ? "Нет смысла: этот Мастер уже противник героя" : "Нет смысла: этот Мастер уже соратник героя";
      if (val === p[key]) return "Предпочтение уже такое";
      p[key] = val;
      const who = PERSONS[val];
      return `${PREFERENCES[key]}: ${who.name[0]} (${PLACES[who.place].name})`;
    }
    case "dedication": { const val = raw ?? choose(COMPANION_DEDICATIONS.map((d) => d[0]), p.dedication ?? "NORMAL"); const d = COMPANION_DEDICATIONS.find((x) => x[0] === val); if (!d) return "Нет такого отношения к спутнику"; if (val === (p.dedication ?? "NORMAL")) return "Предпочтение уже такое"; p.dedication = val; return `отношение к спутнику: ${d[1]}`; }
    case "empathy": { const val = raw ?? choose(COMPANION_EMPATHIES.map((d) => d[0]), p.empathy ?? "ORDINAL"); const d = COMPANION_EMPATHIES.find((x) => x[0] === val); if (!d) return "Нет такой эмпатии"; if (val === (p.empathy ?? "ORDINAL")) return "Предпочтение уже такое"; p.empathy = val; return `эмпатия: ${d[1]}`; }
    case "archetype": { const val = raw ?? choose(ARCHETYPES.map((a) => a[0]), h.archetype); if (!ARCHETYPES.some((a) => a[0] === val)) return "Нет такого архетипа"; if (val === h.archetype) return "Предпочтение уже такое"; h.archetype = val; return `архетип: ${ARCHETYPES.find((a) => a[0] === val)![1]}`; }
  }
  return "Нет такого предпочтения";
}
/** a city given to a card as its id or its name; the hero's city by default */
const findPlace = (val?: string) => (val !== undefined && /^\d+$/.test(val) ? PLACES[Number(val)] : val ? placeByName(val) : undefined);
const placeFromValue = (h: HeroState, val?: string) => findPlace(val) ?? heroPlace(h);
const isError = (r: string) => /^(Нет |Предпочтение уже)/.test(r);

export function useCard(h: HeroState, handIndex: number, t: number, value?: unknown): string | null {
  const id = h.cards[handIndex];
  if (id === undefined) return "Карты нет";
  const meta = h.cardMeta?.[handIndex] ?? null;
  const c = CARDS[id];
  const lvl = argNum(c.args, "level", c.rarity + 1);
  const say = (s: string) => log(h, t, "card", `Карта «${c.title}»: ${s}`);
  const [vKey, vVal] = parseValue(value);
  const killMonster = () => { if (h.mode === "fight" && h.monster) { h.monster.hp = 0; finishFight(h, t); } };
  switch (c.effect) {
    case "AddGold": { const g = ttGold(h.level, Math.ceil(cardMod(c.args, 1000))); gainGold(h, g); say(`+${g} зол.`); break; }
    case "AddExperience": {
      if (!h.quest) return "У героя нет задания";
      const e = ttExp(h, cardMod(c.args, 50));
      h.quest.expBonus = (h.quest.expBonus || 0) + e;
      say(`за текущее задание герой получит на ${e} опыта больше.`); break;
    }
    case "GetArtifact": {
      const type = argNum(c.args, "type", 1);
      if (type === 0) {
        if (h.inventory.length >= bagSize(h) + 5) return "Сумка героя переполнена";
        const pool = MOBS[pick(MOBS.map((_, i) => i).filter((i) => MOBS[i][1] <= h.level))][3];
        const it = { name: pick(pool), price: rint(2, 6) * h.level };
        h.inventory.push(it); say(`в сумке появился предмет: ${it.name}.`); break;
      }
      // better=True: a slot whose artifact is not already at the top of the range (favourite item excluded)
      const [, max] = powerInterval(h.level);
      const slots = SLOTS.map((_, i) => i).filter((i) => i !== h.prefs.favorite && (!h.equipment[i] || h.equipment[i]!.power < max + 1));
      const a = rollArtifact(h, undefined, 0, { better: true, rarity: type - 1, slots: slots.length ? slots : undefined });
      if (!a) return "Не удалось подобрать артефакт";
      const cur = h.equipment[a.slot];
      if (cur && cur.power >= a.power) a.power = cur.power + 1; // a card never makes the gear worse
      tryEquip(h, a, t, `${v(h, "получил", "получила")} от Хранителя`, true);
      say(`${artifactLabel(a)} (${SLOTS[a.slot]}, сила ${a.power}).`); break;
    }
    case "InstantMonsterKill": if (h.mode !== "fight" || !h.monster) return "Герой ни с кем не сражается"; say(`${h.monster.name} повержен.`); killMonster(); break;
    case "HealCompanion": {
      if (!h.companion) return "У героя нет спутника";
      if (h.companion.hp >= h.companion.maxHp) return "Спутник героя полностью здоров";
      say(`спутник исцелён на ${healCompanion(h, Math.ceil(cardMod(c.args, 15)))}.`); break;
    }
    case "GetCompanion": {
      if (meta?.companionIdx !== undefined) {
        const cc = COMPANIONS[meta.companionIdx];
        if (h.companion) log(h, t, "companion", `${h.companion.name} уступает место новому спутнику.`);
        h.companion = { idx: meta.companionIdx, name: cc[0], type: cc[2], hp: cc[3], maxHp: cc[3], coherence: 0, abilities: [...cc[4]], dedication: cc[5] };
        recalcCompanion(h); h.companion.hp = h.companion.maxHp;
        say(`возвращается спутник ${cc[0]}.`); break;
      }
      giveCompanion(h, t, Math.min(4, c.rarity), Math.min(4, c.rarity)); say("новый спутник."); break;
    }
    case "ChangeHabit": {
      const k = vKey === "honor" || vKey === "peace" ? vKey : rnd() < 0.5 ? "honor" : "peace";
      const dir = vVal === "-1" ? -1 : vVal === "1" ? 1 : rnd() < 0.5 ? -1 : 1;
      const d = dir * cardMod(c.args, 10);
      const before = h.habits[k];
      changeHabit(h, k, d);
      if (before === h.habits[k]) return "Применение карты никак не изменит черты героя";
      say(`${k === "honor" ? "честь" : "миролюбие"} ${d > 0 ? "+" : ""}${Math.round(d)}.`); break;
    }
    case "AddCompanionExpirence": {
      const cp = h.companion;
      if (!cp) return "У героя нет спутника";
      if (cp.coherence >= BALANCE.COMPANIONS_MAX_COHERENCE) return "Спутник уже имеет максимум возможного опыта";
      // companions add_experience(force=True): one coherence point costs (coherence + 1) experience
      let exp = cardMod(c.args, 10), gained = 0;
      while (exp > 0 && cp.coherence < BALANCE.COMPANIONS_MAX_COHERENCE) {
        const need = Math.floor(cp.coherence) + 1;
        if (exp >= need) { exp -= need; cp.coherence = Math.min(BALANCE.COMPANIONS_MAX_COHERENCE, Math.floor(cp.coherence) + 1); gained++; }
        else { cp.coherence = Math.min(BALANCE.COMPANIONS_MAX_COHERENCE, cp.coherence + exp / need); exp = 0; }
      }
      say(`слаженность с ${cp.name} теперь ${Math.floor(cp.coherence)}.`); break;
    }
    case "ShortTeleport": case "LongTeleport": {
      // The Tale: only while moving; short — to the nearest key point of the quest (or town), long — to the end of the road
      if (h.mode === "return") { h.modeTicks = 0; say("герой перенесён к городу."); enterTown(h, t); break; }
      if (!h.quest || h.mode !== "travel") return "Герой не находится в движении";
      if (h.quest.type === "HUNT") return "На охоте герой не идёт по дороге — телепорт не поможет";
      const q = h.quest;
      const keyPoint = q.choice && q.choice.picked === undefined && q.progress < q.choice.at ? q.choice.at : q.length;
      q.progress = c.effect === "LongTeleport" ? q.length : Math.max(q.progress, keyPoint);
      if (q.choice && q.choice.picked === undefined && q.progress >= q.choice.at) resolveChoice(h, t);
      say(c.effect === "LongTeleport" ? "герой перенесён в конец пути." : "герой перенесён к ближайшей точке задания.");
      if (q.progress >= q.length) completeQuest(h, t);
      break;
    }
    case "SharpRandomArtifact": { const own = h.equipment.filter(Boolean) as Artifact[]; if (!own.length) return "У героя нет снаряжения"; const a = sharpArtifact(h, pick(own))!; say(`${a.name} улучшен до силы ${a.power}.`); break; }
    case "SharpAllArtifacts": { const own = h.equipment.filter(Boolean) as Artifact[]; if (!own.length) return "У героя нет снаряжения"; for (const a of own) sharpArtifact(h, a); say("вся экипировка героя улучшена."); break; }
    case "RepairRandomArtifact": {
      const worn = (h.equipment.filter(Boolean) as Artifact[]).filter((a) => integrityFraction(a) < 1);
      if (!worn.length) return "Экипировка не нуждается в ремонте";
      const a = pick(worn); a.integrity = a.maxIntegrity; say(`прочность «${a.name}» полностью восстановлена.`); break;
    }
    case "RepairAllArtifacts": {
      const own = h.equipment.filter(Boolean) as Artifact[];
      if (!own.some((a) => integrityFraction(a) < 1)) return "Экипировка не нуждается в ремонте";
      for (const a of own) a.integrity = a.maxIntegrity; say("вся экипировка починена."); break;
    }
    case "UpgradeArtifact": {
      // increment_equipment_rarity: rarer artifact of the same kind, power re-rolled for the level (may be lower)
      const own = (h.equipment.filter(Boolean) as Artifact[]).filter((a) => (a.rarity || 0) < 2);
      if (!own.length) return "У героя нет экипированных не эпических артефактов";
      const a = pick(own);
      a.rarity = (a.rarity || 0) + 1;
      const [lo, hi] = powerInterval(h.level);
      a.power = Math.max(a.power, rint(lo, hi));
      a.id ??= ART_BY_NAME.get(a.name);
      const keep = a.integrity; initIntegrity(a); a.integrity = Math.min(keep ?? a.maxIntegrity!, a.maxIntegrity!);
      say(`«${a.name}» теперь ${RARITY_NAME[a.rarity]}${artifactEffect(a) ? ` («${ARTIFACT_EFFECTS[artifactEffect(a)!]?.name}»)` : ""}, сила ${a.power}.`); break;
    }
    case "CancelQuest": {
      if (!h.quest) return "У героя нет задания";
      say(`задание «${h.quest.title}» отменено.`);
      if (h.mode === "fight") { h.monster = null; h.heroFx = emptyFx(); }
      h.quest = null; h.mode = "return"; h.modeTicks = 2; h.resting = false; break;
    }
    case "ResetAbilities": {
      const n = Object.keys(h.abilities).reduce((s, k) => s + (k === "HIT" ? 0 : h.abilities[k]), 0);
      if (!n) return "Способности героя уже сброшены";
      h.abilities = { HIT: 1 }; h.abilityPoints += n; h.choices = abilityChoices(h);
      recalcHero(h); recalcCompanion(h);
      say(`способности сброшены, очков: ${h.abilityPoints}.`); break;
    }
    case "ChangeAbilitiesChoices": if (h.abilityPoints <= 0) return "Нет свободных очков способностей"; h.choices = abilityChoices(h); say("варианты способностей обновлены."); break;
    case "ReleaseCompanion": if (!h.companion) return "У героя нет спутника"; loseCompanion(h, t, `${h.companion.name} отпущен на все четыре стороны.`); h.stats.companionsLost -= 1; break;
    case "FreezeCompanion": {
      // the companion leaves and comes back as a summoning card of its rarity (coherence is not kept)
      const cp = h.companion;
      if (!cp) return "У героя сейчас нет спутника";
      const rarity = COMPANIONS[cp.idx][1];
      const cardId = CARDS.findIndex((x) => x.effect === "GetCompanion" && x.rarity === rarity);
      if (cardId < 0) return "Текущий спутник не может вернуться в карту";
      removeCard(h, handIndex); h.stats.cardsUsed += 1;
      addCard(h, cardId, { companionIdx: cp.idx, name: cp.name });
      loseCompanion(h, t, `${cp.name} уходит в отгул и превращается в карту призыва.`); h.stats.companionsLost -= 1;
      say(`получена карта «${CARDS[cardId].title}» с ${cp.name}.`);
      return null;
    }
    case "Regeneration": if (h.hp >= h.maxHp) return "Герой полностью здоров"; h.hp = h.maxHp; h.resting = false; say("здоровье восстановлено."); break;
    case "StopIdleness": if (h.mode !== "town") return "Герой не в городе"; h.hp = h.maxHp; newQuest(h, t); say("снова в путь!"); break;
    case "GiveCommonCards": {
      const n = Math.ceil(cardMod(c.args, 1));
      let got = 0;
      removeCard(h, handIndex); h.stats.cardsUsed += 1;
      for (let i = 0; i < n; i++) if (addCard(h, drawCard(0))) got++;
      say(`+${got} обычных карт${got < n ? ` (${n - got} не поместились в руку)` : ""}.`);
      return null;
    }
    case "ChangeItemOfExpenditure": {
      const allowed = SPENDINGS.map((x) => x[0]).filter((x) => x !== "USELESS");
      const item = vVal ?? pick(allowed.filter((x) => x !== h.nextSpending));
      if (!allowed.includes(item)) return "Нет такой цели трат";
      if (h.nextSpending === item) return "Герой уже копит деньги на эту цель";
      if (item === "HEAL_COMPANION" && !h.companion) return "У героя нет спутника, лечить некого";
      h.nextSpending = item;
      say(`теперь герой копит на цель «${SPENDINGS.find((x) => x[0] === item)![1]}».`); break;
    }
    case "ChangePreference": {
      const key = vKey ?? (vVal && PREFERENCES[vVal] ? vVal : pick(Object.keys(PREFERENCES)));
      const r = setPreference(h, key, vKey ? vVal : undefined);
      if (!r || isError(r)) return r || "Нет такого предпочтения";
      say(`предпочтение изменено — ${r}.`); break;
    }
    case "ChangeHistory": {
      const key = vKey && HISTORY[vKey] ? vKey : pick(Object.keys(HISTORY));
      const [title, list] = HISTORY[key];
      const cur = h.history[key as keyof HeroState["history"]];
      const val = vVal !== undefined && vKey ? Number(vVal) : pick(list.map((_, i) => i).filter((i) => i !== cur));
      if (!(val >= 0 && val < list.length)) return "Нет такого варианта";
      if (val === cur) return "Герой уже имеет такую историю";
      h.history[key as keyof HeroState["history"]] = val;
      say(`${title}: ${list[val]}.`); break;
    }
    case "KeepersGoods": {
      const pl = placeFromValue(h, vVal), town = pl.name;
      worldAct(h, { kind: "production", town, placeId: pl.id, delta: cardMod(c.args, 1) });
      say(`производство в городе ${town} временно выросло на ${cardMod(c.args, 1)}.`); break;
    }
    case "GiveStability": {
      const pl = placeFromValue(h, vVal), town = pl.name;
      const d = cardMod(c.args, 0.01);
      worldAct(h, { kind: "stability", town, placeId: pl.id, delta: d });
      say(`стабильность в городе ${town} выросла на ${(d * 100).toFixed(1)}%.`); break;
    }
    case "AddPoliticPower": {
      if (!h.quest) return "У героя нет задания";
      if (h.quest.powerBonus) return "Вы уже добавили влияние для текущего задания";
      h.quest.powerBonus = Math.ceil(cardInvMod(c.args, CARD_MAX_POWER));
      say(`влияние за текущее задание увеличено на ${h.quest.powerBonus}.`); break;
    }
    case "QuestForPlace": case "QuestForPerson": {
      // _QuestMixin: cancels current quests, kills the monster, gives a quest to help or harm the place/person
      if (h.mode === "dead") return "Герой мёртв";
      const harm = vKey === "harm" || (vKey !== "help" && rnd() < 0.5);
      let pl = placeFromValue(h, c.effect === "QuestForPlace" ? vVal : undefined);
      let personId: number | undefined;
      if (c.effect === "QuestForPerson") {
        const person = vVal !== undefined && /^\d+$/.test(vVal) ? personById(Number(vVal)) : undefined;
        if (!person) return "Житель не найден";
        personId = person.id; pl = PLACES[person.place];
      }
      if (c.effect === "QuestForPlace" && vVal && !findPlace(vVal)) return "Город не найден";
      killMonster();
      h.quest = null; h.resting = false;
      newQuest(h, t, { town: pl.name, placeId: pl.id, personId, action: harm ? "harm" : "help" });
      say(`новое задание: ${h.quest!.title}.`); break;
    }
    case "QuestForEmissary": {
      if (!h.clanId) return "Вы должны быть членом гильдии, чтобы выполнять задания эмиссаров";
      if (!vVal) return "Эмиссар не найден";
      if (h.mode === "dead") return "Герой мёртв";
      const harm = vKey === "harm";
      const em = /^\d+$/.test(vVal) ? getWorld().emissaries?.find((e) => e.id === Number(vVal)) : undefined;
      if (!em) return "Эмиссар не найден";
      killMonster();
      h.quest = null;
      newQuest(h, t, { town: PLACES[em.place].name, placeId: em.place, action: harm ? "harm" : "help", emissaryId: em.id, emissaryName: em.name });
      say(`задание эмиссара гильдии: ${harm ? "навредить" : "помочь"}.`); break;
    }
    case "CreateClan": {
      if (h.clanId) return "Вы уже состоите в гильдии";
      const [abbr, name] = vKey && vVal ? [vKey, vVal] : [undefined, vVal];
      if (!name || name.length < 3 || name.length > 40 || !abbr || abbr.length < 2 || abbr.length > 5) return "Укажите название гильдии (3–40 символов) и аббревиатуру (2–5): «АББР:Название»";
      const id = "c" + t.toString(36) + Math.floor(rnd() * 1679616).toString(36);
      h.clanId = id; // the server adds the player as the guild's leader (api/game.ts)
      worldAct(h, { kind: "clan", op: "create", id, name, abbr, hero: h.name });
      say(`основана гильдия «${name}» [${abbr}].`); break;
    }
    case "AddClansPoints": {
      if (!h.clanId) return "Вы должны быть членом гильдии, чтобы использовать эту карту";
      const n = Math.ceil(cardInvMod(c.args, TOP_CARD_POINTS_BONUS));
      worldAct(h, { kind: "clan", op: "points", amount: n, clanId: h.clanId });
      say(`гильдия получит ${n} очков действия.`); break;
    }
    default: return "Эта карта пока не работает";
  }
  void lvl;
  removeCard(h, handIndex);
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
    const c = drawCard();
    if (addCard(h, c)) log(h, t, "card", `Янтарному духу выпала карта «${CARDS[c].title}».`);
    else log(h, t, "card", `Карта «${CARDS[c].title}» пропала: в руке уже ${MAX_CARDS} карт.`);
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
      // HABIT_CHANGE_SOURCE.COMPANION_*: ±HABITS_PASSIVE_DELTA; the neutral ones pull towards zero; COMPANION_EMPATHY scales it
      const delta = B.HABITS_PASSIVE_DELTA * (COMPANION_EMPATHY_MULT[h.prefs.empathy ?? "ORDINAL"] ?? 1);
      if (/NEUTRAL/.test(src)) habitTowards(h, k, -Math.sign(h.habits[k]) * delta);
      else changeHabit(h, k, (/DISHONORABLE|AGGRESSIVE/.test(src) ? -1 : 1) * delta);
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
  if (rnd() < 0.25 && h.cards.length < MAX_CARDS) { const c = drawCard(); addCard(h, c); log(h, t, "card", `Вместе с благословением выпала карта «${CARDS[c].title}».`); }
  if (h.mode === "dead") revive(h, t, `Янтарный свет вернул ${h.name} к жизни прямо на месте!`);
  else if (h.mode === "fight" && h.monster) {
    const dmg = Math.ceil(h.monster.maxHp * 0.6);
    h.monster.hp -= dmg;
    log(h, t, "spirit", `С неба ударил янтарный луч: ${h.monster.name} теряет ${dmg} здоровья!`);
    if (h.monster.hp <= 0) { h.monster.hp = 0; finishFight(h, t); }
  } else if (h.hp < h.maxHp) { h.hp = h.maxHp; h.resting = false; log(h, t, "spirit", `${h.name} чувствует тёплое сияние. Раны затянулись.`); }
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
