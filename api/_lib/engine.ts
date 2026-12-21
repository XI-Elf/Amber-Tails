// Amber Tails — ZPG simulation engine (v2).
// Pure TypeScript: runs in the Vercel function api/game.ts; types are shared with the client.
// Mechanics and data are ported from The Tale (https://github.com/the-tale), BSD-3-Clause — see NOTICE.md
// and docs/THE_TALE_PORT.md for what is ported and how.
import {
  ABILITIES, ARCHETYPES, ARTIFACT_EFFECTS, ARTIFACT_RENAMES, ARTIFACTS, BALANCE, CARDS, COMPANION_TRAIT_RENAMES, COLLECTION, COMPANION_ABILITIES, COMPANIONS,
  DONOTHING, HABITS, MOB_RENAMES, MOBS, QUEST_TYPES, RACES, SLOTS,
} from "./tale.js";
import { CITY_LAYOUT, getWorld, heroPlace, OLD_PERSON_TO_NEW, OLD_PLACE_TO_NEW, personById, PERSONS, placeAttr, placeByName, placeForm, placeInfo, PLACES, questPower, randomPlace, heroRoute, routeFactors, type WorldAction as WorldActionBase } from "./world.js";
import {
  canDoStep as _canDoStep, doStep as qgDoStep, DONOTHING_TYPE, generateQuest, makeChoice as qgMakeChoice, MARKER_GROUPS, MARKERS, nearestChoice,
  participants, percents, PROFESSION as QG_PROFESSION, QUEST_RECORDS, shuffleByPriority, step as qgStep, uid as qgUid, unsatisfied,
  type Interpreter, type KB, type QActor, type QJump, type QState, type QuestTargetSpec, type QWorld,
} from "./questgen.js";
import { marketFactor, questOfferWeight, type PolicyEffect } from "./city_policy.js";
import { hasSupplyOrder } from "./supply.js";
import { addQuestResult, cityScore, emptyRep, guildCoef, leaderRace, repSnapshot, type PersonalRep } from "./reputation.js";
import { TEXTS as RACE_TEXTS } from "./race_texts.js";
import { fill as fillText, OPTION_TEXTS, QUEST_MESSAGES, QUEST_TITLES, REWARD_TEXTS, UPGRADE_TEXTS } from "./quest_texts.js";
import { beingCode, LIVING_BEINGS, raceTitle, RACE_INFO } from "./setting.js";
import { attitude, attitudeTags, DIRECT_CONFLICTS, inConflict, QUEST_GRUDGE_PROBABILITY, QUEST_SYMPATHY_PROBABILITY, raceTension } from "./race_relations.js";
import { casesForm, heroForm, nameForm, phrase, titled, withSuffix, type Var } from "./speech.js";
import { ARCHETYPE_LEVEL, archetypeById, abilityWeight, bestArchetype, CLASS_LEVEL, classById, classOptions, HERO_ARCHETYPES, HERO_CLASSES, perkLabel, type PerkKind } from "./classes.js";
export { ARCHETYPE_LEVEL, CLASS_LEVEL, classOptions, HERO_ARCHETYPES, HERO_CLASSES, perkLabel };
export { ABILITIES, ARCHETYPES, ARTIFACT_EFFECTS, CARDS, COLLECTION, COMPANION_ABILITIES, HABITS, RACES, SLOTS };

export const TICK_SEC = 15;
/** offline progress has no limit; one request lives at most this many ticks (30 days), the rest is lived on the next requests */
export const CATCHUP_TICKS_PER_CALL = Math.floor((30 * 24 * 3600) / TICK_SEC);
export const DIARY_LIMIT = 80; // journal: every recent entry (The Tale: MESSAGES_LOG_LENGTH)
export const CHRONICLE_LIMIT = 500; // diary: important events only, kept much longer (The Tale: DIARY_LOG_LENGTH)
export const HELP_COST = 30;
export const MAX_ENERGY = 100;
export const ENERGY_PER_TICK = 1 / 6; // +10 energy per 15 min
export const CARD_EVERY_TICKS = (2 * 3600) / TICK_SEC; // one card per 2 hours
/** the hand holds MAX_CARDS; cards that do not fit wait in the stash (up to STASH_MAX) and move into the hand as places free up; beyond that they are lost */
export const MAX_CARDS = 56;
export const STASH_MAX = 30;
/** «Worldview» scale: a trait can reach ±HABIT_LIMIT (the borders of the named intervals stay at ±HABITS_BORDER; beyond the last one the hero is just as extreme) */
export const HABIT_LIMIT = 3000;
/** how many common cards each GiveCommonCards rarity gives (one place for the numbers) */
export const GIVE_COMMON_CARDS: Record<number, number> = { 1: 4, 2: 12, 3: 24, 4: 30 };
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

/** heroes.relations.RISK_LEVEL: [id, title, health_percent_to_rest, experience_modifier, reward_modifier]
 *  Amber Tails: low risks cut quest money by 50% / 75% (The Tale: −100% / −200%, which left 1 coin per quest). */
export const RISK_LEVELS: [string, string, number, number, number][] = [
  ["VERY_HIGH", "очень высокий", 0.7, 1.3, 2], ["HIGH", "высокий", 0.85, 1.15, 1], ["NORMAL", "обычный", 1, 1, 0],
  ["LOW", "низкий", 1.15, 0.85, -0.5], ["VERY_LOW", "очень низкий", 1.3, 0.7, -0.75],
];
const risk = (h: HeroState) => RISK_LEVELS.find((r) => r[0] === h.prefs.risk) ?? RISK_LEVELS[2];
const pct = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : "±"}${Math.round(Math.abs(x) * 100)}%`;
/** what a risk level does, for the player: money and experience for quests, when the hero rests */
export function riskText(id: string): string {
  const r = RISK_LEVELS.find((x) => x[0] === id) ?? RISK_LEVELS[2];
  const rest = r[2] > 1 ? "отдыхает раньше" : r[2] < 1 ? "отдыхает позже" : "отдыхает как обычно";
  return `деньги за задания ${pct(r[4])}, опыт ${pct(r[3] - 1)}, ${rest}`;
}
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
export const RACE_RELIGION: Record<string, string> = { HUMAN: "PRAY", ELF: "INCENSE", ORC: "SACRIFICE", GOBLIN: "MEDITATION", DWARF: "SYMBOLS", HALFLING: "PRAY" };
const RACE_RELIGION_OLD: Record<string, string> = { WINGED: "MEDITATION", MYCO: "SACRIFICE", ATTIC: "INCENSE", ABYSS: "MEDITATION", WRITTEN_OFF: "PRAY" };
/** Races that briefly existed before the six standard ones; old heroes are moved to the closest people. */
export const RETIRED_RACES: Record<string, string> = { WINGED: "ELF", MYCO: "GOBLIN", ATTIC: "HALFLING", ABYSS: "HALFLING", WRITTEN_OFF: "HUMAN" };
/** heroes.relations.ITEMS_OF_EXPENDITURE: [id, title, priority, price_fraction] */
export const SPENDINGS: [string, string, number, number][] = [
  ["INSTANT_HEAL", "лечение", 20, 0.3], ["BUYING_ARTIFACT", "покупка артефакта", 4, 3.0], ["SHARPENING_ARTIFACT", "заточка артефакта", 3, 2.0],
  ["USELESS", "на себя", 7, 0.4], ["EXPERIENCE", "обучение", 2, 4.0], ["REPAIRING_ARTIFACT", "починка артефакта", 15, 1.5],
  ["HEAL_COMPANION", "лечение спутника", 10, 0.3],
];
/** spend_amount × buy_price (HUCKSTER makes every spending cheaper) */
export const spendingPrice = (h: HeroState) => Math.max(1, Math.round(normalActionPrice(h.level) * (SPENDINGS.find((s) => s[0] === h.nextSpending)?.[3] ?? 1)
  * Math.max(0.1, 1 + MOD.buy(h)) * (1 + placeAttr(heroPlace(h).id, "BUY_PRICE")) * heroMarket(h, "buy").factor));
/** market conditions for the hero's people in the city they are in (city_policy.ts): black market only by a Masters'
 *  decision or a restriction from a city event; general city fees (BUY_PRICE / SELL_PRICE) stay as they are */
export function heroMarket(h: HeroState, side: "buy" | "sell") {
  const place = heroPlace(h).id, w = getWorld();
  return marketFactor(w, place, h.race, side, cityScore(h.rep, h.race, place), h.memberKey, w.updatedAt || Date.now());
}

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
/** the nearest fork of the quest: what the hero is going to do and, while it is still his own choice, what a player may pick instead */
export interface QuestChoice { current: string; own: boolean; alts: { uid: string; text: string }[] }
/** a (sub)quest in progress (The Tale QuestInfo): type, start state, title, markers of the options taken (marker → hero's own choice) */
export interface QuestInfo { type: string; uid: string; title: string; markers: Record<number, boolean> }
/** what the hero is doing for the quest right now (The Tale pushes move / battle / do-nothing actions on top of the quest) */
export type QuestTask =
  | { k: "move"; from: number; to: number; length: number; progress: number; stop: number; speed: number; danger: number }
  | { k: "near"; place: number; left: number }
  | { k: "wait"; type: string; left: number; prob: number };
/** where the hero is for the quest: in a city, wandering near one, or a share of the road between two cities */
export interface QuestPos { at?: number; near?: number; road?: [number, number, number] }
export interface QuestTarget { town?: string; placeId?: number; personId?: number; action?: "help" | "harm"; emissaryId?: number; emissaryName?: string;
  /** an explicit political effect of the quest's result: applied once if the quest's target succeeds (city_policy.ts) */
  policy?: PolicyEffect;
  /** the quest is directly tied to a conflict: helping `side` in city `place` (may be a violation, city_policy.ts) */
  conflict?: { place: number; side: string };
  /** a guild quest: the guild and the leader's people when it was issued (a later change of leader changes nothing) */
  guild?: { clanId: string; leaderRace?: string } }
export interface Quest {
  type: string; title: string; length: number; progress: number; reward: number;
  choice?: QuestChoice;
  /** questgen: the quest graph, the stack of (sub)quests, the current task and position, the last quest fight */
  kb?: KB; stack?: QuestInfo[]; task?: QuestTask | null; pos?: QuestPos; percent?: number; fighting?: boolean; alive?: boolean;
  /** destination town (the hero arrives exactly there) */
  town?: string;
  /** card bonuses (The Tale: experience_bonus / power_bonus of the current quest) */
  expBonus?: number; powerBonus?: number;
  /** quest experience multiplier bonus of the emissary's traits (EXPERIENCE_BONUS: «хитроумный» +2.0, «простоватый» −0.7) */
  expMult?: number;
  target?: QuestTarget;
  /** world: destination city and travel factors of the road (speed and battle chance multipliers) */
  placeId?: number; speed?: number; danger?: number; personId?: number;
  /** level of the quest's content (contentLevel): reward and prey follow it, not the hero's level */
  level?: number;
  /** id of the quest for this hero: its results are applied once per id + side + kind of effect */
  id?: string;
}
/** Hero preferences (The Tale PREFERENCE_TYPE): risk level, preferred/favourite slot, hunted mob, home town, religion */
export interface Prefs { risk: string; slot: number | null; favorite: number | null; mob: string | null; place: string | null; religion: string;
  /** a Master the hero is friends / at odds with (person ids): quests to help or to harm them */
  friend?: number | null; enemy?: number | null;
  /** heroes.relations COMPANION_DEDICATION / COMPANION_EMPATHY */
  dedication?: string; empathy?: string }
/** Actions for the shared world (world.ts), applied by the server after the hero is saved; production = KeepersGoods */
export type WorldAction = WorldActionBase | { kind: "production"; town?: string; placeId?: number; delta: number };
/** `from` is set on "away" summaries: the start of the period they cover. */
export interface DiaryEntry { t: number; text: string; kind: DiaryKind; from?: number }
/** Kinds that always go to the diary (chronicle); other kinds only when log() is called with important=true. */
export const IMPORTANT_KINDS: ReadonlySet<DiaryKind> = new Set<DiaryKind>(["level", "death", "companion", "ability", "card", "collection", "away"]);

export interface HeroState {
  v: 3; contentV?: number;
  name: string; gender: Gender; race: string;
  /** hero archetype (classes.ts), chosen when the hero is created; "" = not chosen, then it is offered at ARCHETYPE_LEVEL */
  archetype: string;
  /** hero class (classes.ts), chosen at CLASS_LEVEL inside the archetype; null until then */
  heroClass?: string | null;
  /** stats.ticks after which the hero picks the pending archetype/class himself */
  pickDue?: number;
  /** 1 = archetype/class system of levels 3 and 13 */
  classV?: number;
  /** 1 = got the one-off gift of race/archetype/class change cards (2026-12-03) */
  giftV?: number;
  resetGiftV?: number;
  level: number; exp: number; hp: number; maxHp: number; gold: number; energy: number;
  habits: { honor: number; peace: number };
  abilities: Record<string, number>;
  abilityPoints: number;
  /** Returned points from a respec remain under the player's control until spent. */
  respecPoints?: number;
  choices: string[];
  equipment: (Artifact | null)[];
  potions: number; inventory: Item[];
  mode: Mode; prevMode: Mode; modeTicks: number; town: string;
  /** world: city the hero is in or walked out of (see world.ts) */
  placeId?: number;
  /** world: actions for the shared world, applied by the server after saving (see world.ts applyWorldAction) */
  worldOutbox?: WorldAction[];
  /** an absence that is still being lived over several requests: when it began and the counters before it (for the summary) */
  awayPending?: AwayBefore & { from: number };
  /** city layout the ids of this hero refer to (world CITY_LAYOUT) */
  cities?: number;
  quest: Quest | null; monster: Monster | null; heroFx: Effects;
  companion: Companion | null; companionWait: number;
  cards: number[]; cardTicks: number;
  /** per-card data aligned with cards (e.g. a frozen companion), null when the card has none */
  cardMeta?: (Record<string, any> | null)[];
  /** cards that did not fit in the hand: waiting, they move into the hand when it has room */
  cardStash?: { id: number; meta: Record<string, any> | null }[];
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
  /** personal reputation by Masters and peoples (reputation.ts); the racial modifier is computed, never stored */
  rep?: PersonalRep;
  /** the player's public guild key (set by the server); restrictions from city events are tied to it */
  memberKey?: string;
  /** arena: id of the last duel result taken from the arena inbox (arena.ts deliverArenaResults) */
  pvpLast?: number;
  /** id of the last guild gift (politics.ts ClanGift) the hero has taken */
  giftSeen?: number;
  /** quests: when each quest type was last started (ticks) and persons the hero harmed (ticks) */
  questHistory?: Record<string, number>; interfered?: Record<number, number>;
  stats: { kills: number; quests: number; deaths: number; goldEarned: number; ticks: number; companionsLost: number; cardsUsed: number;
    spent?: Record<string, number>; broken?: number;
    /** arena (The Tale statistics.pvp_battles_1x1_*): rated duels, victories and draws */
    pvp?: { battles: number; wins: number; draws: number } };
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
/** a diary text from the lexicon (api/_lib/phrases.ts): the hero is always passed */
const tell = (h: HeroState, key: string, vars: Record<string, Var> = {}, tags: string[] = []) => phrase(key, { hero: heroForm(h), ...vars }, tags);
/** a battle side as a word: the hero declines by its name and gender, monsters and companions by the dictionary */
const who = (h: HeroState, side: { name: string; isHero: boolean }): Var => (side.isHero ? heroForm(h) : side.name);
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
let placeRacesResolver: (town: string) => Record<string, number> | undefined = (town) => placeByName(town)?.races;
/** The world module tells the engine which peoples live in a town and in what shares (The Tale: place.races). */
export function setPlaceRacesResolver(fn: (town: string) => Record<string, number> | undefined) { placeRacesResolver = fn; }
/** older hook: a single race per town */
export function setPlaceRaceResolver(fn: (town: string) => string | undefined) { placeRacesResolver = (town) => { const r = fn(town); return r ? { [r]: 1 } : undefined; }; }
export const townRaces = (town: string | undefined) => (town ? placeRacesResolver(town) : undefined);
/** the largest people of a town */
export const townRace = (town: string | undefined) => {
  const r = townRaces(town);
  return r ? Object.keys(r).reduce((a, b) => (r[b] > r[a] ? b : a), Object.keys(r)[0]) : undefined;
};
/** a people counts as "living in the town" when it makes up at least this share (cities are mixed since cities v2) */
export const TOWN_RACE_SHARE = 0.25;
/** Guild services from emissaries' events (politics.ts clanHooks): task board, escort, companions support, emissary quests. */
export interface ClanHooks {
  taskBoard(h: HeroState, placeId: number): boolean;
  companionsSupport(h: HeroState, placeId: number): boolean;
  fastTransport(h: HeroState, placeId: number): boolean;
  emissaryQuest(h: HeroState, emissaryId: number): { error?: string; expBonus: number };
}
let clanHooks: ClanHooks | null = null;
export function setClanHooks(x: ClanHooks | null) { clanHooks = x; }
/** Queue an action for the shared world; the server applies it after saving the hero. */
export function worldAct(h: HeroState, a: WorldAction) { (h.worldOutbox ??= []).push(a); }

// ---------- hand of cards ----------
/** a new card goes to the hand, or to the stash when the hand is full; "lost" when both are full */
function putCard(h: HeroState, id: number, meta: Record<string, any> | null = null): "hand" | "stash" | "lost" {
  h.cardMeta ??= h.cards.map(() => null);
  if (h.cards.length < MAX_CARDS) { h.cards.push(id); h.cardMeta.push(meta); return "hand"; }
  h.cardStash ??= [];
  if (h.cardStash.length < STASH_MAX) { h.cardStash.push({ id, meta }); return "stash"; }
  return "lost";
}
const addCard = (h: HeroState, id: number, meta: Record<string, any> | null = null) => putCard(h, id, meta) !== "lost";
function removeCard(h: HeroState, i: number) {
  h.cards.splice(i, 1);
  h.cardMeta?.splice(i, 1);
  while (h.cardStash?.length && h.cards.length < MAX_CARDS) { const c = h.cardStash.shift()!; h.cards.push(c.id); h.cardMeta ??= []; h.cardMeta.push(c.meta); }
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
export function habitIndex(value: number) { const i = BORDERS.findIndex((b) => value < b); return i < 0 ? BORDERS.length - 1 : i; }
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
  h.habits[kind] = clamp(raw + delta, -HABIT_LIMIT, HABIT_LIMIT);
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
  if ((h.respecPoints ?? 0) > 0) return [...upgrades, ...fresh];
  const res: string[] = [];
  // weighted shuffle: abilities of the hero's archetype and class come up more often
  const shuffle = (a: string[]) => a.map((x) => [Math.pow(rnd(), 1 / abilityWeight(h.archetype, h.heroClass, x)), x] as [number, string])
    .sort((p, q) => q[0] - p[0]).map((p) => p[1]);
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
  if ((h.respecPoints ?? 0) > 0) h.respecPoints = Math.max(0, h.respecPoints! - 1);
  h.choices = h.abilityPoints > 0 ? abilityChoices(h) : [];
  log(h, t, "ability", tell(h, cur ? "ABILITY_UPGRADED" : byPlayer ? "ABILITY_LEARNED_SPIRIT" : "ABILITY_LEARNED", { ability: ABILITIES[id].name, level: cur + 1 }));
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
  const mult = nb(h, "THOUGHTFUL", "MULTIPLIER", 1) * perk(h, "companion");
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
  if (h.companion) log(h, t, "companion", tell(h, "COMPANION_REPLACED", { companion: h.companion.name }));
  h.companion = { idx, name: c[0], type: c[2], hp: c[3], maxHp: c[3], coherence: 0, abilities: [...c[4]], dedication: c[5] };
  recalcCompanion(h);
  h.companion.hp = h.companion.maxHp;
  log(h, t, "companion", tell(h, "COMPANION_JOINED", { companion: c[0], ctype: c[2] }));
}
function loseCompanion(h: HeroState, t: number, why: string) {
  const c = h.companion!;
  log(h, t, "companion", why);
  // CompanionSpareParts: coins = normal_action_price × (sum of spending price fractions)
  if (c.abilities.some((a) => COMPANION_ABILITIES[a]?.kind === "CompanionSpareParts")) {
    const g = Math.round(normalActionPrice(h.level) * SPENDINGS.reduce((sum, x) => sum + x[3], 0) / SPENDINGS.length);
    gainGold(h, g);
    log(h, t, "companion", tell(h, "COMPANION_PARTS", { coins: g }));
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
  if (Math.floor(c.coherence / 25) > Math.floor(before / 25)) log(h, t, "companion", tell(h, "COMPANION_COHERENCE", { companion: c.name, value: Math.floor(c.coherence) }));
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
  initiative: (h: HeroState) => battleAttr(heroBattleAbilities(h), "FAST") * compMult(h, "Initiative") * perk(h, "initiative")
    * compBattleKinds(h).reduce((m) => m * (1 + aprox(B.COMPANIONS_BATTLE_STRIKE_PROBABILITY / 2, B.COMPANIONS_BATTLE_STRIKE_PROBABILITY, abilityLevel(h, "COMRADE"))), 1)
    * effPow(h, "INITIATIVE", 1.02) * effPow(h, "GREAT_INITIATIVE", 1.1),
  health: (h: HeroState) => battleAttr(h.abilities, "THICK") * perk(h, "health") * effPow(h, "HEALTH", 1.02) * effPow(h, "GREAT_HEALTH", 1.1),
  experience: (h: HeroState) => nb(h, "GIFTED", "EXPERIENCE_MULTIPLIER", 1) * perk(h, "experience") * effPow(h, "EXPERIENCE", 1.02) * effPow(h, "GREAT_EXPERIENCE", 1.1),
  speed: (h: HeroState) => perk(h, "speed") * nb(h, "WANDERER", "SPEED_MULTIPLIER", 1) * compMult(h, "Speed") * effPow(h, "SPEED", 1.02) * effPow(h, "GREAT_SPEED", 1.1),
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

export function newHero(name: string, gender: Gender, now: number, race = "HUMAN", archetype = ""): HeroState {
  if (!RACES.some((r) => r[0] === race)) race = "HUMAN";
  const pts = BALANCE.HABITS_NEW_HERO_POINTS;
  const hp = hpOnLevel(1);
  const h: HeroState = {
    v: 3, contentV: 1, cities: CITY_LAYOUT, classV: 1, giftV: GIFT_V, resetGiftV: RESET_GIFT_V, name, gender, race, archetype: archetypeById(archetype)?.id ?? "", heroClass: null, level: 1, exp: 0, hp, maxHp: hp, gold: 20, energy: 50,
    habits: { honor: rint(-pts, pts), peace: rint(-pts, pts) },
    abilities: { HIT: 1 }, abilityPoints: 0, respecPoints: 0, choices: [],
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
  log(h, now, "town", tell(h, "HERO_BORN", { race: raceName, town: h.town }));
  addCard(h, drawCard());
  const reset = CARDS.findIndex(card => card.effect === "ResetAbilities");
  if (reset >= 0) addCard(h, reset);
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

/**
 * Archetype/class v1: the archetype chosen at registration is kept; from level 13 the hero is offered a class
 * (and picks one himself in a day).
 */
function migrateClasses(h: any) {
  h.heroClass ??= null;
  if (!archetypeById(h.archetype)) h.archetype = "";
  if (h.level >= ARCHETYPE_LEVEL) h.pickDue = (h.stats?.ticks ?? 0) + PICK_WAIT_TICKS;
  h.classV = 1;
}

/** One-off gift to every hero who existed before 2026-12-03: one card each to change race, archetype and class.
 *  Added past the hand limit so that a full hand does not lose them. */
export const GIFT_V = 1;
export const GIFT_CARDS = ["ChangeRace", "ChangeArchetype", "ChangeClass"];
const RESET_GIFT_V = 1;
function giveGiftCards(h: any) {
  h.cards ??= []; h.cardMeta ??= h.cards.map(() => null);
  for (const effect of GIFT_CARDS) {
    const id = CARDS.findIndex((c) => c.effect === effect);
    if (id >= 0) { h.cards.push(id); h.cardMeta.push(null); }
  }
  h.giftV = GIFT_V;
}

/** Cities v2 (16 cities merged into one per region): move ids saved by the hero to the new cities and Masters. */
function moveToCitiesV2(h: any) {
  const place = (id: number | undefined) => (id === undefined ? undefined : OLD_PLACE_TO_NEW[id] ?? 0);
  const person = (id: number | undefined) => { const n = id === undefined ? -1 : OLD_PERSON_TO_NEW[id] ?? -1; return n >= 0 ? n : undefined; };
  if (h.placeId !== undefined) { h.placeId = place(h.placeId); h.town = PLACES[h.placeId].name; }
  // a quest chain keeps city and Master ids inside its graph: drop it, the hero walks back to town and gets a new one
  if (h.quest) { h.quest = null; if (h.mode === "travel") { h.mode = "return"; h.modeTicks = Math.max(1, h.modeTicks); } if (h.prevMode === "travel") h.prevMode = "return"; }
  if (h.prefs) for (const k of ["friend", "enemy"]) if (h.prefs[k] != null) h.prefs[k] = person(h.prefs[k]) ?? null;
  delete h.interfered; // keyed by Master ids
  if (h.prefs?.place) h.prefs.place = placeByName(h.prefs.place)?.name ?? h.prefs.place;
  delete h.worldOutbox; // actions with old ids; the server applies and clears the outbox after every save
  h.cities = CITY_LAYOUT;
}

/** Bring older heroes to the current shape. */
export function migrate(h: any): HeroState {
  if (h.race && RETIRED_RACES[h.race]) {
    const old = h.race; h.race = RETIRED_RACES[old];
    if (h.prefs?.religion === RACE_RELIGION_OLD[old]) h.prefs.religion = RACE_RELIGION[h.race];
  }
  h.chronicle ??= (h.diary || []).filter((e: DiaryEntry) => IMPORTANT_KINDS.has(e.kind) || /выполнено!/.test(e.text));
  if (!h.resetGiftV) {
    h.cards ??= []; h.cardMeta ??= h.cards.map(() => null);
    const reset = CARDS.findIndex(card => card.effect === "ResetAbilities");
    if (reset >= 0) { h.cards.push(reset); h.cardMeta.push(null); }
    h.resetGiftV = RESET_GIFT_V;
  }
  h.respecPoints ??= 0;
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
  if ((h.cities ?? 1) < CITY_LAYOUT) moveToCitiesV2(h);
  if ((h.classV ?? 0) < 1) migrateClasses(h);
  if ((h.giftV ?? 0) < GIFT_V) giveGiftCards(h);
  if (h.placeId === undefined) setPlace(h, heroPlace(h).id);
  // landscape v2 renamed the cities: keep saved names in step with the city ids
  if (h.town !== PLACES[h.placeId!].name) h.town = PLACES[h.placeId!].name;
  if (h.prefs?.place && !PLACES.some((p) => p.name === h.prefs.place)) h.prefs.place = placeByName(h.prefs.place)?.name ?? h.prefs.place;
  if (h.quest?.town && !PLACES.some((p) => p.name === h.quest!.town)) h.quest.town = placeByName(h.quest.town)?.name ?? h.quest.town;
  // original bestiary: monster names from The Tale -> Amber Tails names (idempotent)
  if (h.prefs?.mob && MOB_RENAMES[h.prefs.mob]) h.prefs.mob = MOB_RENAMES[h.prefs.mob];
  // quest chains: a quest of the old single-road format is dropped, the hero walks back to town
  if (h.quest && !h.quest.kb) { h.quest = null; if (h.mode === "travel") { h.mode = "return"; h.modeTicks = Math.max(1, h.modeTicks); } if (h.prevMode === "travel") h.prevMode = "return"; }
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
    log(h, t, "level", tell(h, "LEVEL_UP", { level: h.level }));
    if (h.level === ARCHETYPE_LEVEL || h.level === CLASS_LEVEL) {
      h.pickDue = h.stats.ticks + PICK_WAIT_TICKS;
      if (pendingPick(h)) log(h, t, "level", tell(h, h.level === ARCHETYPE_LEVEL ? "PICK_ARCHETYPE" : "PICK_CLASS"), true);
    }
  }
}
function gainGold(h: HeroState, amount: number) { h.gold += amount; h.stats.goldEarned += amount; }
function spendGold(h: HeroState, amount: number, what: string) {
  h.gold -= amount;
  const sp = (h.stats.spent ??= {});
  sp[what] = (sp[what] || 0) + amount;
}

// ---------- archetype (level 3) and class (level 13) ----------
/** a day for the player to choose; then the hero decides himself */
const PICK_WAIT_TICKS = TICKS_PER_DAY;
/** what the hero has to choose now: an archetype, a class, or nothing */
export function pendingPick(h: HeroState): "archetype" | "class" | null {
  if (h.level >= ARCHETYPE_LEVEL && !archetypeById(h.archetype)) return "archetype";
  if (h.level >= CLASS_LEVEL && archetypeById(h.archetype) && !classById(h.heroClass)) return "class";
  return null;
}
/** classes the hero may pick now (by archetype and collected abilities) */
export const heroClassOptions = (h: HeroState) => classOptions(h.archetype, h.abilities);
export function pickArchetype(h: HeroState, id: string, t: number, byPlayer: boolean): string | null {
  if (pendingPick(h) !== "archetype") return h.level < ARCHETYPE_LEVEL ? `Архетип выбирается на ${ARCHETYPE_LEVEL}-м уровне` : "Архетип уже выбран";
  const a = archetypeById(id);
  if (!a) return "Нет такого архетипа";
  h.archetype = a.id;
  h.pickDue = h.stats.ticks + PICK_WAIT_TICKS;
  if (h.abilityPoints > 0) h.choices = abilityChoices(h);
  log(h, t, "ability", tell(h, byPlayer ? "ARCHETYPE_CHOSEN_SPIRIT" : "ARCHETYPE_CHOSEN", { title: a.name }));
  return null;
}
export function pickClass(h: HeroState, id: string, t: number, byPlayer: boolean): string | null {
  if (pendingPick(h) !== "class") return h.level < CLASS_LEVEL ? `Класс выбирается на ${CLASS_LEVEL}-м уровне` : "Класс уже выбран";
  const c = heroClassOptions(h).find((x) => x.id === id);
  if (!c) return "Этот класс герою сейчас недоступен";
  h.heroClass = c.id;
  if (h.abilityPoints > 0) h.choices = abilityChoices(h);
  recalcHero(h); recalcCompanion(h);
  log(h, t, "ability", tell(h, byPlayer ? "CLASS_CHOSEN_SPIRIT" : "CLASS_CHOSEN", { title: c.name }));
  return null;
}
/** The player had a day to choose: the hero follows his abilities. */
function autoPick(h: HeroState, t: number) {
  const what = pendingPick(h);
  if (!what || h.stats.ticks < (h.pickDue ?? 0)) return;
  if (what === "archetype") pickArchetype(h, bestArchetype(h.abilities, rnd), t, false);
  else pickClass(h, heroClassOptions(h)[0].id, t, false);
}
/** class perk multiplier (1 without a class or for another perk) */
const perk = (h: HeroState, kind: PerkKind) => { const c = classById(h.heroClass); return c && c.perk === kind ? c.mult : 1; };

/** If the player has not chosen within a while, the hero picks an ability himself. */
function autoLearn(h: HeroState, t: number) {
  if ((h.respecPoints ?? 0) > 0) return;
  if (h.abilityPoints > 0 && rnd() < 1 / 240) {
    if (!h.choices.length) h.choices = abilityChoices(h);
    if (h.choices.length) learnAbility(h, pick(h.choices), t, false);
  }
}

// ---------- equipment ----------
const archetypePhys = (h: HeroState) => archetypeById(h.archetype)?.phys ?? 0.5;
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
const artifactSuffix = (a: Artifact) => (a.rarity ? ` (${RARITY_NAME[a.rarity]}${artifactEffect(a) ? `: ${ARTIFACT_EFFECTS[artifactEffect(a)!]?.name ?? ""}` : ""})` : "");
const artifactLabel = (a: Artifact) => `${a.name}${artifactSuffix(a)}`;
const artifactWord = (a: Artifact) => withSuffix(nameForm(a.name), artifactSuffix(a));
const sellPrice = (h: HeroState, a: Artifact) => Math.max(1, Math.round(a.power * 8 * RARITY_COST[a.rarity || 0] * Math.max(0.2, (a.integrity ?? 1) / (a.maxIntegrity || 1))));
/** artifact.preference_rating: power valued by rarity */
const preferenceRating = (a: Artifact) => a.power * RARITY_RATING[a.rarity || 0];
/** Equip if better than the current one; the old item goes to the bag to be sold (The Tale: unequipped artifact is sold). */
/** how: EQUIP_<how> lexicon key (LOOT, QUEST, BUY, HABIT, KEEPER) with its vars */
function tryEquip(h: HeroState, a: Artifact, t: number, how: string, force = false, vars: Record<string, Var> = {}): boolean {
  const cur = h.equipment[a.slot];
  if (!force && cur && preferenceRating(cur) >= preferenceRating(a)) return false;
  if (!force && cur && h.prefs.favorite === a.slot) return false; // favourite item is never replaced
  h.equipment[a.slot] = a;
  if (cur && h.inventory.length < bagSize(h)) h.inventory.push({ name: cur.name, price: sellPrice(h, cur) });
  log(h, t, "loot", tell(h, `EQUIP_${how}${cur ? "_REPLACE" : ""}`, { ...vars, artifact: artifactWord(a), slot: SLOTS[a.slot], power: a.power, old: cur?.name ?? "" }), true);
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
  log(h, t, "loot", tell(h, "ARTIFACT_BROKEN", { artifact: artifactWord(a), power: a.power }), true);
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
  return Math.max(1, Math.round(base * comp * battleAttr(h.abilities, "STRONG") * perk(h, "damage")));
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
export const FLEE_PROBABILITY = 0.25;
/** in a fight with a stronger monster the hero runs at this share of health (× risk level rest threshold) */
export const FLEE_HEALTH_FRACTION = 0.2;
/** chance per tick to run away once health is that low */
export const FLEE_IN_FIGHT_PROBABILITY = 0.25;
function mobInitiative(m: Monster) { return battleAttr(m.abilities, "FAST", "EXTRA_FAST", "SLOW", "EXTRA_SLOW"); }

/** actions.prototypes ActionBattlePvE1x1Prototype._create: the ways a meeting can end before the battle starts */
function startFight(h: HeroState, t: number, forced?: Monster) {
  const m = forced ?? spawnMonster(h);
  const code = beingCode(m.type);
  const say = (key: string, vars: Record<string, Var> = {}, kind: DiaryKind = "fight") => log(h, t, kind, tell(h, key, { mob: m.name, ...vars }));
  if (habitIs(h, "honor", -3) && rnd() < B.KILL_BEFORE_BATTLE_PROBABILITY) { // KILL_BEFORE_BATTLE (LEFT_3 honor)
    say("BATTLE_FIRST_STRIKE");
    h.monster = m; h.prevMode = h.mode; h.mode = "fight"; m.hp = 0; finishFight(h, t); return;
  }
  if (code === "BIPED" && habitIs(h, "peace", 3) && rnd() < B.PEACEFULL_BATTLE_PROBABILITY / typeFraction("BIPED")) { // PEACEFULL_BATTLE
    say("BATTLE_PEACE", { habit: habitText(h, "peace") }, "habit"); return;
  }
  if (rnd() < MOD.fear(h)) { say("BATTLE_FEAR"); return; }
  if (h.companion && compHas(h, "CompanionExorcist") && ["DEMON", "ELEMENTAL"].includes(code) && rnd() < compMult(h, "CompanionExorcist")) {
    say("COMPANION_EXORCISES", { companion: h.companion.name }, "companion");
    h.monster = m; h.prevMode = h.mode; h.mode = "fight"; m.hp = 0; finishFight(h, t); return;
  }
  // Amber Tails: monsters are not cut to the hero's level, so the hero slips away from one that is far too strong
  if (!forced && m.level > h.level + (DANGER_GAP[h.prefs.risk] ?? 3) && rnd() < FLEE_PROBABILITY) {
    say("BATTLE_AVOID", { level: m.level }); return;
  }
  h.monster = m;
  h.heroFx = emptyFx();
  h.prevMode = h.mode;
  h.mode = "fight";
  say("BATTLE_START", { mtype: m.type, level: m.level });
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
    if (verbose) log(h, t, "fight", tell(h, "BATTLE_CRIT", { actor: who(h, att) }));
  }
  // honor LEFT_2/3 crits more against intelligent bipeds, RIGHT_2/3 against monsters (MONSTER_TYPE_BATTLE_CRIT_MAX_CHANCE / mob_type_fraction)
  if (att.isHero && h.monster) {
    const code = beingCode(h.monster.type);
    const hunt = (habitIs(h, "honor", -2) && code === "BIPED") || (habitIs(h, "honor", 2) && code === "MONSTER");
    if (hunt && rnd() < B.MONSTER_TYPE_BATTLE_CRIT_MAX_CHANCE / typeFraction(code)) {
      dmg *= B.DAMAGE_CRIT_MULTIPLIER;
      if (verbose) log(h, t, "fight", tell(h, "BATTLE_CRIT_HABIT", { actor: who(h, att) }));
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
      if (c.hp <= 0) loseCompanion(h, t, tell(h, "COMPANION_DIED", { companion: c.name }));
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
  const sayA = (key: string, vars: Record<string, Var> = {}) => { if (verbose) log(h, t, "fight", tell(h, key, { actor: who(h, att), ability: a.name, ...vars })); };
  switch (id) {
    case "STRONG_HIT": { const d = strike(h, att, def, lvlParam(p.DAMAGE_MODIFIER, l, 1), t, true); sayA("BATTLE_ABILITY", { value: d }); break; }
    case "INSANE_STRIKE": {
      const d = strike(h, att, def, lvlParam(p.DEFENDER_DAMAGE_MODIFIER, l, 1.5), t, true);
      const self = Math.round(att.basic() * (p.ATTACKER_DAMAGE_MODIFIER || 0.33));
      att.dmg(self);
      sayA("BATTLE_SELF_HIT", { value: d, hp: self }); break;
    }
    case "MAGIC_MUSHROOM": att.fx.rage = [...lvlParam(p.DAMAGE_FACTORS, l, [1.5])]; sayA("BATTLE_RAGE"); break;
    case "SIDESTEP": def.fx.miss = [...lvlParam(p.MISS_PROBABILITIES, l, [1])]; sayA("BATTLE_SIDESTEP"); break;
    case "RUN_UP_PUSH": {
      const d = strike(h, att, def, lvlParam(p.DAMAGE_MODIFIER, l, 0.5), t, true);
      const [lo, hi] = lvlParam(p.STUN_LENGTH, l, [1, 1.5]);
      def.fx.stun = Math.round(lo + rnd() * (hi - lo));
      sayA("BATTLE_STUN", { value: d }); break;
    }
    case "REGENERATION": { const x = Math.round(att.maxHp() * lvlParam(p.RESTORED_PERCENT, l, 0.2)); att.heal(x); sayA("BATTLE_REGEN", { hp: x }); break; }
    case "FIREBALL": {
      const d = strike(h, att, def, lvlParam(p.DAMAGE_MODIFIER, l, 1.5), t, true);
      def.fx.dot = lvlParam(p.PERIODIC_DAMAGE_MODIFIERS, l, [0.2]).map((m: number) => m * att.basic());
      sayA("BATTLE_FIREBALL", { value: d }); break;
    }
    case "POISON_CLOUD": def.fx.dot = lvlParam(p.PERIODIC_DAMAGE_MODIFIERS, l, [0.5]).map((m: number) => m * att.basic()); sayA("BATTLE_POISON"); break;
    case "VAMPIRE_STRIKE": {
      const d = strike(h, att, def, lvlParam(p.DAMAGE_FRACTION, l, 1), t, true);
      const x = Math.round(d * lvlParam(p.HEAL_FRACTION, l, 0.5)); att.heal(x);
      sayA("BATTLE_VAMPIRE", { value: d, hp: x }); break;
    }
    case "FREEZING": def.fx.init = [...lvlParam(p.INITIATIVE_MODIFIERS, l, [0.5])]; sayA("BATTLE_FREEZE"); break;
    case "SPEEDUP": att.fx.init = [...lvlParam(p.INITIATIVE_MODIFIERS, l, [2])]; sayA("BATTLE_SPEEDUP"); break;
    case "CHARGE": {
      const d = strike(h, att, def, 1, t, false);
      if (def.isHero && h.inventory.length && rnd() < (p.STAFF_DESTROY_CHANCE || 0.5)) {
        const lost = h.inventory.splice(rint(0, h.inventory.length - 1), 1)[0];
        sayA("BATTLE_LIGHTNING_BURN", { value: d, item: lost.name });
      } else sayA("BATTLE_LIGHTNING", { value: d });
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
    log(h, t, "fight", tell(h, "BATTLE_LAST_CHANCE", { actor: who(h, side) }));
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
  if (m.level > h.level && m.hp > h.hp && h.hp < h.maxHp * FLEE_HEALTH_FRACTION * risk(h)[2] && rnd() < FLEE_IN_FIGHT_PROBABILITY) {
    log(h, t, "fight", tell(h, "BATTLE_FLEE", { mob: m.name }));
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
  log(h, t, "death", tell(h, "HERO_KILLED", { killer }));
  h.prevMode = h.prevMode === "fight" || h.prevMode === "dead" ? (h.quest ? "travel" : "return") : h.prevMode;
  if (h.quest?.fighting) { h.quest.fighting = false; h.quest.alive = false; }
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
  log(h, t, "fight", tell(h, "BATTLE_VICTORY", { mob: m.name, exp, coins: gold }));
  gainExp(h, exp, t);
  companionCoherence(h, 0.01, t);
  // CompanionEatCorpses: not constructs, undead, demons and elementals
  if (h.companion && compHas(h, "CompanionEatCorpses") && !["CONSTRUCT", "UNDEAD", "DEMON", "ELEMENTAL"].includes(beingCode(m.type))
    && rnd() < B.COMPANIONS_EATEN_CORPSES_PER_BATTLE * compMult(h, "CompanionEatCorpses") * TICKS_PER_FIGHT) {
    const x = healCompanion(h, Math.round(B.COMPANIONS_HEAL_AMOUNT * B.COMPANIONS_EATEN_CORPSES_HEAL_AMOUNT));
    if (x) log(h, t, "companion", tell(h, "COMPANION_EATS", { companion: h.companion.name, hp: x }));
  }
  if (rnd() < ARTIFACT_LOOT_PROBABILITY * MOD.loot(h)) {
    const a = rollArtifact(h, MOBS[m.mob][4], 0, { level: Math.round((m.level + contentLevel(h)) / 2) });
    if (a && !tryEquip(h, a, t, "LOOT") && h.inventory.length < bagSize(h)) {
      h.inventory.push({ name: a.name, price: sellPrice(h, a) });
      log(h, t, "loot", tell(h, "LOOT_WORSE", { artifact: artifactWord(a) }));
    }
  } else if (rnd() < (BALANCE.GET_LOOT_PROBABILITY || 0.5) * 1.2 * MOD.loot(h)) findLoot(h, t, m);
  if (h.quest?.fighting) { h.quest.fighting = false; h.quest.alive = true; }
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
  log(h, t, "flavor", tell(h, "POTION"));
  return true;
}
function findLoot(h: HeroState, t: number, from?: Monster) {
  const lvl = from ? from.level : contentLevel(h);
  const fits = MOBS.map((_, i) => i).filter((i) => MOBS[i][1] <= lvl);
  const pool = from ? MOBS[from.mob][3] : MOBS[pick(fits.length ? fits : [0])][3];
  const item: Item = { name: pick(pool), price: Math.max(1, Math.round(rint(2, 6) * h.level * levelShare(h, lvl))) };
  if (h.inventory.length >= bagSize(h)) {
    if (!from) log(h, t, "loot", tell(h, "BAG_FULL", { item: item.name }));
    return;
  }
  h.inventory.push(item);
  log(h, t, "loot", from ? tell(h, "ITEM_FROM_MOB", { item: item.name, mob: from.name }) : tell(h, "ITEM_FOUND", { item: item.name }));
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
    log(h, t, "flavor", tell(h, "REST"));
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
const RELIGION_KEYS = new Set(["PRAY", "SACRIFICE", "INCENSE", "SYMBOLS", "MEDITATION"]);
function startReligion(h: HeroState, t: number) {
  h.religionLeft = ttTicks(religion(h)[3] * B.ACTION_RELIGION_TIME);
  log(h, t, "spirit", tell(h, `RELIGION_${RELIGION_KEYS.has(h.prefs.religion) ? h.prefs.religion : "PRAY"}`));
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
  log(h, t, "spirit", tell(h, mult > 1 ? "RELIGION_DONE_GENEROUS" : "RELIGION_DONE", { rite: r[0], exp, energy }));
  gainExp(h, exp, t);
  return true;
}
/** start a ceremony when it is due (not SACRIFICE — that one waits for a battle) */
function religionDue(h: HeroState, t: number): boolean {
  if (h.religionLeft > 0) return religionTick(h, t);
  if (h.prefs.religion !== "SACRIFICE" && needReligion(h)) { startReligion(h, t); return true; }
  return false;
}

// ---------- quests: questgen chains (questgen.ts) run by The Tale's interpreter (game/quests/prototypes.py) ----------
/** The Tale get_places_path_modifiers_effects: the road to a town where the hero's people live or his home town is a bit shorter */
function pathModifier(h: HeroState, town: string) {
  let m = 1;
  if ((townRaces(town)?.[h.race] ?? 0) >= TOWN_RACE_SHARE) m -= B.PATH_MODIFIER_MINOR_DELTA;
  if (h.prefs.place === town) m -= B.PATH_MODIFIER_NORMAL_DELTA;
  // friend's city is closer, enemy's and a city with a tax are further
  const placeId = placeByName(town)?.id;
  if (placeId !== undefined) {
    if (h.prefs.friend != null && PERSONS[h.prefs.friend]?.place === placeId) m -= B.PATH_MODIFIER_NORMAL_DELTA;
    if (h.prefs.enemy != null && PERSONS[h.prefs.enemy]?.place === placeId) m += B.PATH_MODIFIER_NORMAL_DELTA;
    if (placeAttr(placeId, "TAX") > 0) m += B.PATH_MODIFIER_MAJOR_DELTA;
  }
  return Math.max(B.PATH_MINIMUM_COST_MULTIPLIER, m);
}
const QUEST_ID: Record<string, string> = Object.fromEntries(QUEST_RECORDS.map((r) => [r.type, r.id]));
const QUEST_REGION_SIZE = 8;
const INTERFERED_PERSONS_LIVE_TICKS = TICKS_PER_DAY;
const PERSON_TYPES_NUMBER = 22; // persons_relations.PERSON_TYPE.records
const questProfession = (type: string) => (type === "BLACKSMITH" ? QG_PROFESSION.BLACKSMITH : type === "ROGUE" ? QG_PROFESSION.ROGUE : QG_PROFESSION.NONE);
const isHoly = (id: number) => placeInfo(id).modifier === "HOLY_CITY";
/** heroes.logic_accessors.prefered_quest_markers: a marker of each character trait, with probability |trait| / border */
function preferredMarkers(h: HeroState): number[] {
  const out: number[] = [];
  const border = B.HABITS_BORDER;
  const add = (v: number, left: number, right: number) => {
    const s = habitSign(v);
    if (s !== 0 && rnd() < Math.min(1, Math.abs(v) / border)) out.push(s < 0 ? left : right);
  };
  add(h.habits.honor, MARKERS.DISHONORABLE, MARKERS.HONORABLE);
  add(h.habits.peace, MARKERS.AGGRESSIVE, MARKERS.UNAGGRESSIVE);
  return out;
}
/** QUEST_MARKERS_REWARD_BONUS: a choice that fits the hero's character pays up to HABIT_QUEST_REWARD_MAX_BONUS more */
function markerRewardBonus(h: HeroState, marker: number) {
  const [kind, good] = marker === MARKERS.HONORABLE ? ["honor", 1] : marker === MARKERS.DISHONORABLE ? ["honor", -1]
    : marker === MARKERS.UNAGGRESSIVE ? ["peace", 1] : ["peace", -1];
  const v = h.habits[kind as "honor" | "peace"];
  return habitSign(v) === good ? Math.min(1, Math.abs(v) / B.HABITS_BORDER) * B.HABIT_QUEST_REWARD_MAX_BONUS : 0;
}
const upgradeEquipmentCost = (h: HeroState) => Math.round(normalActionPrice(h.level) * SPENDINGS.find((s) => s[0] === "BUYING_ARTIFACT")![3] * 0.75);
/** game/quests/logic.py get_knowledge_base: the hero, the nearest cities, their Masters and the hero's preferences */
function questWorld(h: HeroState, asked = false): QWorld {
  const here = heroPlace(h);
  // the first quest of a new hero stays close to home; a quest the player asks for (card, emissary) gets the full region,
  // otherwise in a region of two cities only one quest type fits and the request could fail (~0.5% of emissary quests)
  const size = h.stats.quests === 0 && !asked ? 2 : QUEST_REGION_SIZE;
  const near = [...PLACES].sort((a, b) => Math.hypot(a.x - here.x, a.y - here.y) - Math.hypot(b.x - here.x, b.y - here.y)).slice(0, size);
  const friend = h.prefs.friend ?? undefined, enemy = h.prefs.enemy ?? undefined;
  const mob = h.prefs.mob ? MOBS.findIndex((m) => m[0] === h.prefs.mob) : -1;
  const w = getWorld() as any;
  return {
    heroPlace: here.id,
    places: near.map((p) => ({ id: p.id, holy: isHoly(p.id) })),
    persons: PERSONS.map((p) => ({ id: p.id, place: p.place, prof: questProfession(p.type), weight: questOfferWeight(p.race, h.race) })),
    social: Array.isArray(w?.social) ? w.social : undefined,
    prefs: { mob: mob >= 0 ? mob : undefined, place: h.prefs.place ? placeByName(h.prefs.place)?.id : undefined,
      friend: friend !== undefined && PERSONS[friend] ? friend : undefined, enemy: enemy !== undefined && PERSONS[enemy] ? enemy : undefined },
    grudges: PERSONS.filter((p) => inConflict(h.race, p.race) && rnd() < QUEST_GRUDGE_PROBABILITY).map((p) => p.id),
    sympathies: PERSONS.filter((p) => attitude(h.race, p.race)?.warmth === 2 && rnd() < QUEST_SYMPATHY_PROBABILITY).map((p) => p.id),
    notFirst: Object.entries(h.interfered ?? {}).filter(([, at]) => h.stats.ticks - at < INTERFERED_PERSONS_LIVE_TICKS).map(([id]) => Number(id)),
    upgradeCost: upgradeEquipmentCost(h),
    markers: preferredMarkers(h),
  };
}
/** heroes.objects.get_quests_priorities + modify_quest_priority */
function questPriorities(h: HeroState): [string, number][] {
  const here = heroPlace(h).id;
  // CHARACTER_QUEST_PRIORITY: SELFISH and a companion's CONTACT trait
  const character = compSum(h, "EtherealMagnet", 1 + 2 * nb(h, "SELFISH", "MULTIPLIER", 0));
  const out: [string, number][] = [];
  for (const r of QUEST_RECORDS) {
    let ok = r.kind === "NORMAL";
    if (r.type === "hunt") ok = !!h.prefs.mob && MOBS.some((m) => m[0] === h.prefs.mob);
    if (r.type === "hometown") ok = !!h.prefs.place && placeByName(h.prefs.place)?.id !== here;
    if (r.type === "help_friend") ok = h.prefs.friend != null && PERSONS[h.prefs.friend]?.place !== here;
    if (r.type === "interfere_enemy") ok = h.prefs.enemy != null && PERSONS[h.prefs.enemy]?.place !== here;
    if (r.type === "pilgrimage") ok = PLACES.some((p) => isHoly(p.id)) && !isHoly(here);
    // HABIT_QUEST_PRIORITY_MODIFIER: the most peaceful help friends more often, the most aggressive harm enemies
    const habit = (r.type === "help_friend" && habitIs(h, "peace", 3)) || (r.type === "interfere_enemy" && habitIs(h, "peace", -3)) ? 1 + B.HABIT_QUEST_PRIORITY_MODIFIER : 1;
    if (ok) out.push([r.type, r.priority * (r.kind === "CHARACTER" ? character : 1) * habit]);
  }
  return out;
}
/** Start a quest for a guild emissary (card «QuestForEmissary» or a free guild quest). Returns an error or null. */
export function startEmissaryQuest(h: HeroState, t: number, emissaryId: number, harm: boolean): string | null {
  if (!h.clanId) return "Вы должны быть членом гильдии, чтобы выполнять задания эмиссаров";
  if (h.mode === "dead") return "Герой мёртв";
  const em = getWorld().emissaries?.find((e) => e.id === emissaryId);
  if (!em) return "Эмиссар не найден";
  const check = clanHooks?.emissaryQuest(h, em.id) ?? { expBonus: 0 };
  if (check.error) return check.error;
  const clan = getWorld().clans?.[h.clanId];
  const target: QuestTarget = { town: PLACES[em.place].name, placeId: em.place, action: harm ? "harm" : "help", emissaryId: em.id, emissaryName: em.name,
    guild: { clanId: h.clanId, leaderRace: leaderRace(clan) } };
  const kb = prepareQuest(h, target);
  if (!kb) return "Сейчас для этого эмиссара не нашлось задания";
  if (h.mode === "fight" && h.monster) { h.monster.hp = 0; finishFight(h, t); }
  h.quest = null; h.resting = false;
  startQuest(h, t, kb, target);
  if (check.expBonus) h.quest!.expMult = check.expBonus;
  return null;
}
/** A gift from a guild event: «Слава Хранителей» gives a card; «Тёмные ритуалы» (adaptation of a day of subscription)
 *  restore the Keeper's energy and give a card. */
export function receiveGuildGift(h: HeroState, kind: "card" | "ritual", from: string, t: number) {
  if (kind === "ritual") h.energy = MAX_ENERGY;
  const c = drawCard();
  const got = addCard(h, c);
  log(h, t, "card", kind === "ritual"
    ? `Тёмные ритуалы эмиссара ${from} принесли дар: силы Янтарного духа восстановлены${got ? `, выпала карта «${CARDS[c].title}»` : ""}.`
    : `Слава Хранителей: эмиссар ${from} добыл для гильдии ${got ? `карту «${CARDS[c].title}»` : "карту, но рука уже полна"}.`, true);
}
/** quests.container.excluded_quests: the most recent half of the quest types is not offered again */
function excludedQuests(h: HeroState, n: number) {
  return Object.entries(h.questHistory ?? {}).sort((a, b) => b[1] - a[1]).slice(0, Math.floor(n / 2)).map(([type]) => type);
}

// --- names for texts ---
function actorName(a: QActor | undefined): string | undefined {
  if (!a) return undefined;
  if (a.k === "place") return PLACES[a.id]?.name;
  if (a.k === "person") return a.emissary ? `эмиссар ${getWorld().emissaries?.find((e) => e.id === a.id)?.name ?? "гильдии"}` : PERSONS[a.id]?.name[0];
  if (a.k === "mob") return MOBS[a.id]?.[0];
  return undefined;
}
function actorPlace(a: QActor | undefined): number | undefined {
  if (!a) return undefined;
  if (a.k === "place") return a.id;
  if (a.k === "person") return a.emissary ? getWorld().emissaries?.find((e) => e.id === a.id)?.place : PERSONS[a.id]?.place;
  return undefined;
}
/** QuestInfo.substitution: participants by role and the places of persons as `<role>_position` */
/** an actor of a quest as a declinable word for the quest texts */
function actorWord(a: QActor | undefined): Var | undefined {
  if (!a) return undefined;
  if (a.k === "person" && a.emissary) return titled("эмиссар", getWorld().emissaries?.find((e) => e.id === a.id)?.name ?? "гильдии");
  if (a.k === "person") { const p = PERSONS[a.id]; return p ? casesForm(p.name, p.gender) : undefined; }
  return actorName(a);
}
function questSubst(h: HeroState, kb: KB, start: string): Record<string, Var | undefined> {
  const out: Record<string, Var | undefined> = { hero: heroForm(h) };
  for (const p of participants(kb, start)) {
    const a = kb.actors[p.who];
    out[p.role] = actorWord(a);
    if (a?.k === "person") { const pl = actorPlace(a); out[p.role + "_position"] = pl !== undefined ? PLACES[pl].name : undefined; }
  }
  return out;
}
const infoOf = (q: Quest) => q.stack![q.stack!.length - 1];
function questMessage(h: HeroState, t: number, q: Quest, key: string, extra: Record<string, string | number> = {}, important = false) {
  const info = infoOf(q);
  if (!info) return;
  const text = QUEST_MESSAGES[info.type]?.[key];
  if (!text) return;
  log(h, t, "quest", fillText(text, { ...questSubst(h, q.kb!, info.uid), ...extra }), important);
}

// --- hero position during a quest (The Tale moves the hero cell by cell; here: a city, near a city or a share of a road) ---
function questFrom(q: Quest, to: number): { from: number; extra: number } {
  const pos = q.pos ?? {};
  if (pos.at !== undefined) return { from: pos.at, extra: 0 };
  if (pos.near !== undefined) return { from: pos.near, extra: 2 };
  if (pos.road) {
    const [a, b, pct] = pos.road;
    const len = routeFactors(heroRoute(a, b)).length;
    if (to === b) return { from: b, extra: Math.round((1 - pct) * len) };
    return pct < 0.5 ? { from: a, extra: Math.round(pct * len) } : { from: b, extra: Math.round((1 - pct) * len) };
  }
  return { from: 0, extra: 0 };
}
function moveTask(h: HeroState, q: Quest, to: number, road?: { from: number; pct: number }): QuestTask {
  let from: number, extra = 0;
  if (road) {
    const pos = q.pos ?? {};
    if (pos.road && pos.road[0] === road.from && pos.road[1] === to) {
      // already on this road: go on from where the hero is
      const f = routeFactors(heroRoute(road.from, to));
      const len = Math.max(2, Math.round(f.length * pathModifier(h, PLACES[to].name)));
      return { k: "move", from: road.from, to, length: len, progress: pos.road[2] * len, stop: road.pct, speed: f.speed, danger: f.danger };
    }
    ({ from, extra } = questFrom(q, road.from));
    if (from !== road.from) {
      // first get to the start of the road
      return moveTask(h, q, road.from);
    }
  } else ({ from, extra } = questFrom(q, to));
  if (from === to) return { k: "move", from, to, length: Math.max(1, extra), progress: 0, stop: 1, speed: 1, danger: 1 };
  const f = routeFactors(heroRoute(from, to));
  const length = Math.max(2, Math.round((f.length + extra) * pathModifier(h, PLACES[to].name)));
  return { k: "move", from, to, length, progress: 0, stop: road ? road.pct : 1, speed: f.speed, danger: f.danger };
}
const placeOfUid = (kb: KB, u: string | undefined) => (u && kb.actors[u]?.k === "place" ? kb.actors[u].id : undefined);
const nearestQuestPlace = (h: HeroState, q: Quest) => {
  const pos = q.pos ?? {};
  return pos.at ?? pos.near ?? (pos.road ? (pos.road[2] < 0.5 ? pos.road[0] : pos.road[1]) : heroPlace(h).id);
};

// --- the interpreter ---
function questInterpreter(h: HeroState, t: number, q: Quest): Interpreter {
  const kb = q.kb!;
  return {
    check(r) {
      const a = kb.actors[r.o];
      if (r.k === "in") {
        if (a?.k === "person") return actorPlace(a) === placeOfUid(kb, r.p);
        return q.pos?.at === placeOfUid(kb, r.p);
      }
      if (r.k === "near") return a?.k === "hero" && q.pos?.near === placeOfUid(kb, r.p);
      if (r.k === "road") {
        const road = q.pos?.road;
        return a?.k === "hero" && !!road && road[0] === placeOfUid(kb, r.from) && road[1] === placeOfUid(kb, r.to) && r.pct <= road[2] + 0.01;
      }
      if (r.k === "money") return a?.k === "hero" && h.gold >= r.money;
      return a?.k !== "hero" || q.alive !== false;
    },
    satisfy(r) {
      const a = kb.actors[r.o];
      if (r.k === "in" && a?.k === "person") {
        // the person (an emissary) moved: rewrite every requirement to the new place
        const pl = actorPlace(a);
        if (pl === undefined) return;
        const pu = qgUid.place(pl);
        kb.actors[pu] ??= { uid: pu, k: "place", id: pl };
        for (const s of Object.values(kb.states)) for (const req of s.req) if (req.k === "in" && req.o === a.uid) req.p = pu;
        return;
      }
      if (r.k === "in") q.task = moveTask(h, q, placeOfUid(kb, r.p)!);
      else if (r.k === "near") q.task = { k: "near", place: placeOfUid(kb, r.p)!, left: rint(3, 6) };
      else if (r.k === "road") q.task = moveTask(h, q, placeOfUid(kb, r.to)!, { from: placeOfUid(kb, r.from)!, pct: r.pct });
    },
    act(a) {
      if (a.k === "msg") questMessage(h, t, q, a.t);
      else if (a.k === "reward") giveQuestReward(h, t, q, a.t, a.scale);
      else if (a.k === "fight") questFight(h, t, q, a.mob ? kb.actors[a.mob]?.id : undefined);
      else if (a.k === "wait") {
        const [turns, prob] = DONOTHING_TYPE[a.t] ?? [5, 0.3];
        q.task = { k: "wait", type: a.t, left: ttTicks(turns * 10), prob };
      } else if (a.k === "upgrade") upgradeEquipment(h, t, a.cost);
      else if (a.k === "near") q.task = { k: "near", place: placeOfUid(kb, a.p) ?? nearestQuestPlace(h, q), left: rint(3, 6) };
    },
    onStart(s) {
      // _start_quest: the info of a (sub)quest with its experience and power
      (h.questHistory ??= {})[s.type!] = h.stats.ticks;
      const subst = questSubst(h, kb, s.uid);
      q.stack!.push({ type: s.type!, uid: s.uid, markers: {}, title: fillText(QUEST_TITLES[s.type!] ?? s.type!, subst) });
    },
    onFinish(s) { finishQuestInfo(h, t, q, s); },
    onOption(j, def) {
      // on_jump_end: markers of the option taken (a later marker of the same group replaces the earlier one)
      const used = infoOf(q).markers;
      for (const m of j.markers ?? []) {
        for (const g of MARKER_GROUPS) if (g.includes(m)) for (const x of g) delete used[x];
        used[m] = def;
      }
    },
  };
}
/** _give_reward: an artifact of the quest level or money (sell_artifact_price × scale) */
function giveQuestReward(h: HeroState, t: number, q: Quest, type: string, scale0: number) {
  const info = infoOf(q);
  const [, , , , rewardMod] = risk(h);
  // quest_money_reward_multiplier: risk level, CHARISMA and companion traits (QUEST_MONEY_REWARD)
  let scale = scale0 * Math.max(0, 1 + rewardMod + MOD.questMoney(h));
  for (const m of Object.keys(info.markers)) scale += markerRewardBonus(h, Number(m));
  const what = fillText(REWARD_TEXTS[info.type]?.[type] ?? "Задание выполнено", questSubst(h, q.kb!, info.uid));
  if (rnd() < (B.ARTIFACT_FOR_QUEST_PROBABILITY || 0.2) + nb(h, "BUSINESSMAN", "PROBABILITY", 0)) {
    const a = rollArtifact(h, undefined, Math.max(0, Math.ceil(Math.abs(scale)) - 1), { level: q.level });
    if (a) {
      log(h, t, "quest", tell(h, "QUEST_REWARD_ARTIFACT", { what, artifact: artifactWord(a) }), true);
      if (!tryEquip(h, a, t, "QUEST") && h.inventory.length < bagSize(h)) h.inventory.push({ name: a.name, price: sellPrice(h, a) });
      return;
    }
  }
  // Amber Tails: the reward follows the quest's content level (×0.5…1.5 of the hero's)
  const base = (15 + h.level * 8) * levelShare(h, q.level ?? h.level) * perk(h, "gold");
  const money = Math.max(1, Math.round(base * scale));
  gainGold(h, money);
  log(h, t, "quest", tell(h, "QUEST_REWARD_COINS", { what, coins: money }), true);
}
/** _upgrade_equipment: buy, sharpen or repair at a smith (for money, or free after a service) */
function upgradeEquipment(h: HeroState, t: number, cost0: number | null) {
  const cost = cost0 === null ? null : Math.min(cost0, h.gold);
  const choices = ["buy"];
  const pref = h.prefs.slot !== null ? h.equipment[h.prefs.slot] : null;
  if (pref) { choices.push("sharp"); if (canBeBroken(pref)) choices.push("repair"); }
  const c = pick(choices);
  let a: Artifact | null = null;
  if (c === "buy") {
    a = rollArtifact(h, undefined, 0, { better: true, slots: h.prefs.slot !== null ? [h.prefs.slot] : undefined });
    if (a) tryEquip(h, a, t, "SMITH", true);
  } else if (c === "sharp") a = sharpArtifact(h, pref);
  else { pref!.integrity = pref!.maxIntegrity; a = pref; }
  if (cost !== null) spendGold(h, cost, c === "buy" ? "BUYING_ARTIFACT" : c === "sharp" ? "SHARPENING_ARTIFACT" : "REPAIRING_ARTIFACT");
  const key = (cost === null ? "free_" : "") + (a ? c : "fail");
  log(h, t, "quest", fillText(UPGRADE_TEXTS[key], { hero: heroForm(h), artifact: a ? artifactWord(a) : "", coins: cost ?? 0 }));
}
/** _fight: a boss of the quest (the hero's preferred mob on a hunt) */
function questFight(h: HeroState, t: number, q: Quest, mob?: number) {
  const m = spawnMonster(h, Math.max(mob !== undefined && MOBS[mob] ? MOBS[mob][1] : 1, q.level ?? contentLevel(h)));
  if (mob !== undefined && MOBS[mob]) Object.assign(m, { name: MOBS[mob][0], type: MOBS[mob][2], mob });
  h.monster = m; h.heroFx = emptyFx(); h.prevMode = "travel"; h.mode = "fight";
  q.fighting = true; q.alive = undefined;
  log(h, t, "fight", tell(h, "BATTLE_START", { mob: m.name, mtype: m.type, level: m.level }));
}
/** The Tale: preferences.place_is_hometown — the hero's home city puts him in its inner circle */
const isHometown = (h: HeroState, place: number) => !!h.prefs.place && PLACES[place]?.name === h.prefs.place;
/** _finish_quest: experience, power for every participant by result, habits from the markers used */
function finishQuestInfo(h: HeroState, t: number, q: Quest, finish: QState) {
  const info = q.stack!.pop();
  if (!info) return;
  const kb = q.kb!;
  const [, , , expMod] = risk(h);
  h.stats.quests += 1;
  const places = new Set<number>();
  for (const p of participants(kb, info.uid)) { const pl = actorPlace(kb.actors[p.who]); if (pl !== undefined) places.add(pl); }
  const placeBonus = [...places].reduce((s, id) => s + placeAttr(id, "EXPERIENCE_BONUS"), 0);
  const exp = Math.max(1, Math.round((20 + h.level * 15) * levelShare(h, q.level ?? h.level) * expMod * (1 + placeBonus + (q.expMult || 0)))) + (q.expBonus || 0);
  q.expBonus = 0;
  gainExp(h, exp, t);
  companionCoherence(h, 0.1, t);
  const bonus = q.powerBonus || 0;
  const w = getWorld();
  const clan = h.clanId ? w.clans?.[h.clanId] : undefined;
  const guildQuest = q.target?.guild;
  // every result is applied once per quest id + side + kind of effect
  const qid = `${h.name}:${q.id ?? `${h.stats.quests}:${t}`}:${info.uid}`;
  let repChanged = false;
  const supplied = new Set<number>();
  for (const [who, result] of Object.entries(finish.results ?? {})) {
    if (result === "neutral") continue;
    const a = kb.actors[who];
    const place = actorPlace(a);
    if (place === undefined) continue;
    const dir = result === "successed" ? 1 : -1;
    let amount = dir * (questPower(h.level, place) * (1 + MOD.power(h)) + bonus);
    // a guild quest counts for the guild with the leader's people fixed at issue (reputation.ts)
    if (guildQuest && (a.k === "person" || a.k === "place"))
      worldAct(h, { kind: "guildrep", clanId: guildQuest.clanId, place, personId: a.k === "person" && !a.emissary ? a.id : undefined, dir, leaderRace: guildQuest.leaderRace, key: `${qid}:${who}:guildrep` });
    // help to a city whose imports are cut wins back some of the disruption
    if (dir > 0 && !supplied.has(place) && hasSupplyOrder(w, place)) { supplied.add(place); worldAct(h, { kind: "supply", placeId: place, key: `${qid}:${place}:supply` }); }
    if (a.k === "person" && a.emissary) {
      worldAct(h, { kind: "emissary", op: "quest", emissaryId: a.id, action: dir > 0 ? "help" : "harm", amount: Math.abs(amount) });
      continue;
    }
    if (a.k === "person" && PERSONS[a.id]) {
      // personal reputation with every Master the result concerns; the guild coefficient only for this new joint action
      addQuestResult(h.rep ??= emptyRep(), a.id, dir as 1 | -1, clan ? guildCoef(clan, a.id) : 0);
      repChanged = true;
    }
    if (a.k === "person") {
      if (kb.prof.includes(a.uid)) amount /= PERSON_TYPES_NUMBER;
      if (result === "failed") (h.interfered ??= {})[a.id] = h.stats.ticks;
      worldAct(h, { kind: "power", placeId: place, personId: a.id, amount: Math.round(amount), clanId: h.clanId, level: h.level,
        inner: h.prefs.friend === a.id || h.prefs.enemy === a.id, home: isHometown(h, place), key: `${qid}:${who}:power` });
    } else worldAct(h, { kind: "power", placeId: place, amount: Math.round(amount), clanId: h.clanId, level: h.level, home: isHometown(h, place), key: `${qid}:${who}:power` });
  }
  if (repChanged && clan) worldAct(h, { kind: "rep", clanId: clan.id, ...repSnapshot(h.rep!, h.race) });
  if (finish.nesting === 0) questConsequences(h, t, q, kb, finish);
  if (h.worldOutbox && h.worldOutbox.length > 200) h.worldOutbox.splice(0, h.worldOutbox.length - 200);
  // HABIT_CHANGE_SOURCE: a player's choice moves the trait by the active delta, the hero's own one only against the trait
  for (const [m, def] of Object.entries(info.markers)) {
    const marker = Number(m);
    const kind = marker <= MARKERS.DISHONORABLE ? "honor" : "peace";
    const dir = marker === MARKERS.HONORABLE || marker === MARKERS.UNAGGRESSIVE ? 1 : -1;
    if (!def) changeHabit(h, kind, dir * B.HABITS_ACTIVE_DELTA);
    else if (h.habits[kind] * dir < 0) changeHabit(h, kind, dir * B.HABITS_PASSIVE_DELTA);
  }
  log(h, t, "quest", tell(h, "QUEST_DONE", { title: info.title, exp }), finish.nesting === 0);
}

const SUPPLY_QUEST_CHANCE = 0.5;
/** Consequences of the outer quest beyond power: an explicit political effect, and an action tied to a conflict. */
function questConsequences(h: HeroState, t: number, q: Quest, kb: KB, finish: QState) {
  const target = q.target;
  if (!target || (!target.policy && !target.conflict)) return;
  const targetUid = target.personId !== undefined ? `ps${target.personId}` : target.placeId !== undefined ? `pl${target.placeId}` : undefined;
  const results = Object.values(finish.results ?? {});
  const ok = targetUid && finish.results?.[targetUid] !== undefined ? finish.results[targetUid] === "successed" : results.includes("successed");
  if (!ok) return;
  const id = `${h.name}:${q.id ?? `${h.stats.quests}:${t}`}`;
  if (target.policy) worldAct(h, { kind: "policy", id: `${id}:${target.policy.place}:policy`, effect: target.policy });
  if (target.conflict) worldAct(h, { kind: "assist", id: `${id}:${target.conflict.side}:assist`, place: target.conflict.place, side: target.conflict.side, related: true, at: t, hero: h.name });
}
/** QuestTarget of a card → questgen constructor of a quest for a city, a Master or an emissary */
function targetSpec(target?: QuestTarget): QuestTargetSpec | undefined {
  if (!target) return undefined;
  const action = target.action ?? "help";
  if (target.emissaryId !== undefined) return { kind: "emissary", emissaryId: target.emissaryId, placeId: target.placeId ?? 0, action };
  if (target.personId !== undefined) return { kind: "person", personId: target.personId, action };
  const placeId = target.placeId ?? (target.town ? placeByName(target.town)?.id : undefined);
  return placeId === undefined ? undefined : { kind: "place", placeId, action };
}
/** create_random_quest_*: the quest graph for the hero (a card target: a quest for that city, Master or emissary) */
function prepareQuest(h: HeroState, target?: QuestTarget): KB | null {
  // a city with cut imports asks its heroes for supply quests (help for the city) more often
  const here = heroPlace(h).id, w = getWorld();
  if (!target && hasSupplyOrder(w, here) && rnd() < SUPPLY_QUEST_CHANCE) target = { placeId: here, town: PLACES[here].name, action: "help" };
  const spec = targetSpec(target);
  const prios = questPriorities(h);
  const types = spec ? shuffleByPriority(QUEST_RECORDS.filter((r) => r.cards).map((r): [string, number] => [r.type, r.priority]), rnd)
    : shuffleByPriority(prios, rnd);
  return generateQuest(questWorld(h, !!spec), types, rnd, spec, spec ? 8 : 3, spec ? [] : excludedQuests(h, prios.length));
}
export function newQuest(h: HeroState, t: number, target?: QuestTarget): boolean {
  const kb = prepareQuest(h, target);
  if (!kb) {
    if (!target) { log(h, t, "town", tell(h, "QUEST_NONE", { town: h.town })); h.modeTicks = 0; }
    return false;
  }
  startQuest(h, t, kb, target);
  return true;
}
function startQuest(h: HeroState, t: number, kb: KB, target?: QuestTarget) {
  const here = heroPlace(h).id;
  const start = Object.values(kb.states).find((s) => s.k === "start" && s.nesting === 0)!;
  const q: Quest = { type: QUEST_ID[start.type!] ?? start.type!.toUpperCase(), title: "", length: 1, progress: 0, reward: 0, target,
    kb, stack: [], task: null, pos: { at: here }, percent: 0, level: contentLevel(h), id: `${h.stats.quests}-${t}` };
  h.quest = q;
  h.mode = "travel"; h.modeTicks = 0;
  // setup_quest_for_hero: the first step enters the start; then the hero goes where the start requires
  const it = questInterpreter(h, t, q);
  qgStep(kb, it, rnd);
  const missing = unsatisfied(start, it)[0];
  if (missing) it.satisfy(missing);
  syncQuestUi(h, q, it);
  log(h, t, "quest", tell(h, "QUEST_START", { title: q.title }));
}
/** what the client shows: the quest line, overall progress, the move in progress and the nearest choice */
function syncQuestUi(h: HeroState, q: Quest, it: Interpreter) {
  q.title = q.stack![0]?.title ?? q.title;
  q.percent = percents(q.kb!);
  const task = q.task;
  if (task?.k === "move") { q.length = Math.max(1, Math.round(task.length * task.stop)); q.progress = Math.min(q.length, Math.round(task.progress)); }
  else { q.length = 100; q.progress = Math.round(q.percent * 100); }
  const near = nearestChoice(q.kb!, it, rnd);
  if (!near) { q.choice = undefined; return; }
  const ns = /^q\d+_/.exec(near.choice.uid)?.[0] ?? "";
  const type = Object.values(q.kb!.states).find((s) => s.k === "start" && s.uid.startsWith(ns))?.type ?? "";
  const label = (o: QJump, i: 0 | 1) => OPTION_TEXTS[type]?.[o.type!]?.[i] ?? o.type!;
  const chosen = q.kb!.jumps[near.path.o];
  q.choice = {
    current: chosen ? label(chosen, 0) : "",
    own: near.path.d,
    alts: near.path.d ? near.options.filter((o) => o.uid !== near.path.o && o.type !== "dummy_lie").map((o) => ({ uid: o.uid, text: label(o, 1) })) : [],
  };
  void h;
}
/** the quest is over (the outer finish is reached): the hero is in a city or walks to the nearest one */
function endQuest(h: HeroState, t: number, q: Quest) {
  const at = q.pos?.at;
  if (at !== undefined) { setPlace(h, at); enterTown(h, t); return; }
  setPlace(h, nearestQuestPlace(h, q));
  h.quest = null;
  h.mode = "return"; h.modeTicks = 3;
}
function runQuestTask(h: HeroState, t: number, q: Quest) {
  const task = q.task!;
  if (task.k === "move") {
    // guild escort (FAST_TRANSPORTATION): leaving the emissary's city the hero is taken safely to the next city on the way
    if (task.progress === 0 && task.from !== task.to && h.clanId && clanHooks?.fastTransport(h, task.from)) {
      const r = heroRoute(task.from, task.to);
      if (r.places.length > 1) {
        const next = r.places[1], firstLeg = r.cells.findIndex(([x, y]) => x === PLACES[next].x && y === PLACES[next].y);
        task.progress = Math.min(task.length * task.stop - 1, task.length * firstLeg / Math.max(1, r.cells.length - 1));
        log(h, t, "quest", tell(h, "GUILD_ESCORT", { town: PLACES[next].name }));
      }
    }
    let stepLen = moveSpeed(h) * task.speed;
    // CompanionFly: a short hop (COMPANIONS_FLY_DISTANCE); CompanionTeleport: straight to the end of this leg of the road
    if (h.companion && compHas(h, "CompanionFly") && rnd() < compSum(h, "CompanionFly")) {
      stepLen += B.COMPANIONS_FLY_DISTANCE * 2;
      if (rnd() < 0.2) log(h, t, "companion", tell(h, "COMPANION_CARRIES", { companion: h.companion.name }));
    }
    if (h.companion && compHas(h, "CompanionTeleport") && rnd() < compSum(h, "CompanionTeleport") / 10) {
      stepLen = Math.max(stepLen, task.length * task.stop - task.progress);
      log(h, t, "companion", tell(h, "COMPANION_TELEPORTS", { companion: h.companion.name }));
    }
    task.progress = Math.min(task.length * task.stop, task.progress + stepLen);
    if (task.progress >= task.length * task.stop - 1e-9) { arrive(h, q, task); return; }
    travelEvents(h, t, task.danger);
  } else if (task.k === "near") {
    task.left -= 1;
    if (task.left <= 0) { q.pos = { near: task.place }; q.task = null; return; }
    travelEvents(h, t, 1);
  } else if (task.k === "wait") {
    task.left -= 1;
    if (rnd() < task.prob) log(h, t, "flavor", tell(h, "TOWN_IDLE", { what: pick(DONOTHING) }));
    if (task.left <= 0) q.task = null;
  } else q.task = null;
}
function arrive(h: HeroState, q: Quest, task: Extract<QuestTask, { k: "move" }>) {
  q.task = null;
  if (task.stop >= 1) { q.pos = { at: task.to }; setPlace(h, task.to); }
  else q.pos = { road: [task.from, task.to, task.stop] };
}

// ---------- town ----------
function enterTown(h: HeroState, t: number) {
  h.mode = "town"; h.modeTicks = 0; h.quest = null;
  const place = heroPlace(h);
  setPlace(h, place.id);
  log(h, t, "town", tell(h, "TOWN_ENTER", { town: h.town }));
  enterTownEffects(h, t, place.id);
  if (rnd() < RACE_DIARY_PROBABILITY) raceDiary(h, t);
}
/** chance on entering a city of a diary line about its peoples (race relations, api/_lib/race_relations.ts) */
const RACE_DIARY_PROBABILITY = 0.25;
/** share of those lines about a quarrel of peoples in open conflict, when the city has one */
const RACE_TENSION_LINE_SHARE = 0.4;
/** A diary line about the peoples of the hero's city: a quarrel of peoples in open conflict, or how the hero's people regard a local one. */
function raceDiary(h: HeroState, t: number) {
  const races = townRaces(h.town) ?? {};
  const quarrels = DIRECT_CONFLICTS.filter(([a, b]) => races[a] && races[b]);
  if (quarrels.length && raceTension(races) < 0 && rnd() < RACE_TENSION_LINE_SHARE) {
    const [a, b] = weighted(quarrels, ([x, y]) => races[x] * races[y])!;
    log(h, t, "town", tell(h, "RACE_TENSION", { town: h.town, race: RACE_INFO[a].many, what: RACE_INFO[b].many }));
    return;
  }
  const other = weighted(Object.keys(races).filter((r) => r !== h.race && RACE_INFO[r]), (r) => races[r]);
  if (!other) return;
  log(h, t, "town", tell(h, "RACE_MEET", { town: h.town, race: RACE_INFO[other].many }, attitudeTags(h.race, other)));
}
/** world hook: city attributes on entering — tax, healing of a resort (game/places: TAX, HERO_REGEN_CHANCE, COMPANION_REGEN_CHANCE) */
function enterTownEffects(h: HeroState, t: number, id: number) {
  const tax = Math.floor(h.gold * placeAttr(id, "TAX"));
  if (tax > 0) { h.gold -= tax; log(h, t, "town", tell(h, "TOWN_TAX", { town: h.town, coins: tax })); }
  if (h.hp < h.maxHp && rnd() < placeAttr(id, "HERO_REGEN_CHANCE")) { h.hp = h.maxHp; log(h, t, "town", tell(h, "TOWN_RESORT", { town: PLACES[id].name })); }
  if (h.companion && rnd() < placeAttr(id, "COMPANION_REGEN_CHANCE")) healCompanion(h, Math.round(h.companion.maxHp * 0.25));
  // guild companions support (COMPANIONS_SUPPORT event of an emissary in this city)
  if (h.companion && h.companion.hp < h.companion.maxHp && h.clanId && clanHooks?.companionsSupport(h, id)) {
    const got = healCompanion(h, BALANCE.COMPANIONS_HEAL_AMOUNT);
    log(h, t, "companion", tell(h, "GUILD_COMPANION_HEAL", { companion: h.companion.name, hp: got }));
  }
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
    if (cost > 0) { spendGold(h, cost, "HEAL_COMPANION"); log(h, t, "companion", tell(h, "COMPANION_FOOD", { companion: c.name, coins: cost })); }
  }
  if (compHas(h, "CompanionStealMoney")) {
    const g = ttGold(h.level, lootCost(h.level) * (0.8 + rnd() * 0.4) * compMult(h, "CompanionStealMoney") + 1);
    gainGold(h, g); log(h, t, "companion", tell(h, "COMPANION_STEALS", { companion: c.name, coins: g }));
  }
  if (compHas(h, "CompanionStealItem") && rnd() < Math.min(0.8, 0.2 * compMult(h, "CompanionStealItem"))) {
    if (rnd() < B.ARTIFACT_FOR_QUEST_PROBABILITY / 4) {
      const a = rollArtifact(h);
      if (a && !tryEquip(h, a, t, "COMPANION", false, { companion: c.name }) && h.inventory.length < bagSize(h)) h.inventory.push({ name: a.name, price: sellPrice(h, a) });
    } else findLoot(h, t);
  }
  if (compHas(h, "CompanionDrinkArtifact") && h.inventory.length && rnd() < 0.3 * compMult(h, "CompanionDrinkArtifact")) {
    const it = h.inventory.splice(rint(0, h.inventory.length - 1), 1)[0];
    log(h, t, "companion", tell(h, "COMPANION_DRINKS", { companion: c.name, item: it.name }));
  }
  // Unsociable: leaves in a city with the probability of its trait
  if (rnd() < compSum(h, "Unsociable")) loseCompanion(h, t, tell(h, "COMPANION_STAYS_IN_TOWN", { companion: c.name, town: h.town }));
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
      pay(); { const x = h.maxHp - h.hp; h.hp = h.maxHp; log(h, t, "town", tell(h, "TOWN_HEAL", { town: h.town, coins: price, hp: x })); }
      return;
    case "BUYING_ARTIFACT": {
      if (!enough) return;
      const empty = h.equipment.map((a, i) => (a ? -1 : i)).filter((i) => i >= 0);
      const prefer = h.prefs.slot !== null && rnd() < B.ARTIFACT_FROM_PREFERED_SLOT_PROBABILITY ? [h.prefs.slot] : null;
      const slots = prefer ?? (empty.length ? empty : SLOTS.map((_, i) => i).filter((i) => i !== h.prefs.favorite));
      const a = rollArtifact(h, undefined, 0, { better: true, slots });
      if (!a) return;
      const market = heroMarket(h, "buy");
      if (market.factor !== 1) log(h, t, "town", RACE_TEXTS.tradeWarning(heroPlace(h).forms[2] ?? h.town, "buy", price, market.pct, market.restricted, market.basis));
      pay();
      if (!tryEquip(h, a, t, "BUY", false, { coins: price })) {
        h.inventory.push({ name: a.name, price: sellPrice(h, a) });
        log(h, t, "town", tell(h, "TOWN_BUY_WORSE", { artifact: a.name, coins: price }));
      }
      return;
    }
    case "SHARPENING_ARTIFACT": {
      if (!enough || !h.equipment.some(Boolean)) { if (!h.equipment.some(Boolean)) switchSpending(h, what); return; }
      pay(); const a = sharpArtifact(h)!;
      log(h, t, "town", tell(h, "TOWN_SHARPEN", { artifact: a.name, coins: price, power: a.power }));
      return;
    }
    case "REPAIRING_ARTIFACT": {
      if (!enough || !h.equipment.some(Boolean)) { if (!h.equipment.some(Boolean)) switchSpending(h, what); return; }
      pay(); const a = repairArtifact(h)!;
      log(h, t, "town", tell(h, "TOWN_REPAIR", { artifact: a.name, coins: price }));
      return;
    }
    case "USELESS":
      if (!enough) return;
      pay(); log(h, t, "town", tell(h, "TOWN_TAVERN", { coins: price }));
      return;
    case "EXPERIENCE": {
      if (!enough) return;
      pay();
      const exp = ttExp(h, Math.floor(B.BASE_EXPERIENCE_FOR_MONEY_SPEND * (1 + (rnd() * 2 - 1) * B.EXPERIENCE_DELTA_FOR_MONEY_SPEND) + 1));
      log(h, t, "town", tell(h, "TOWN_TEACHER", { coins: price, exp }));
      gainExp(h, exp, t);
      return;
    }
    case "HEAL_COMPANION": {
      const c = h.companion;
      if (!c) { switchSpending(h); return; }
      if (c.hp >= c.maxHp) { if (enough) switchSpending(h); return; }
      if (!enough) return;
      pay(); const x = healCompanion(h, B.COMPANIONS_REGEN_BY_MONEY_SPEND);
      log(h, t, "companion", tell(h, "COMPANION_HEAL_PAID", { companion: c.name, coins: price, hp: x }));
      return;
    }
  }
}
function tickTown(h: HeroState, t: number) {
  if (h.modeTicks === 0) {
    if (h.inventory.length) {
      const market = heroMarket(h, "sell");
      const mult = (1 + MOD.sell(h)) * (1 + placeAttr(heroPlace(h).id, "SELL_PRICE")) * market.factor;
      const sum = Math.round(h.inventory.reduce((s, i) => s + i.price, 0) * mult);
      if (market.factor !== 1) log(h, t, "town", RACE_TEXTS.tradeWarning(heroPlace(h).forms[2] ?? h.town, "sell", sum, market.pct, market.restricted, market.basis));
      log(h, t, "town", tell(h, "TOWN_SELL", { town: h.town, count: h.inventory.length, coins: sum }));
      gainGold(h, sum);
      h.inventory = [];
    }
    companionInTown(h, t);
  }
  if (h.modeTicks === 1) spendMoney(h, t);
  if (h.modeTicks >= 2 && religionDue(h, t)) return; // the ceremony takes a few ticks
  if (h.modeTicks === 3 && rnd() < 0.4) log(h, t, "flavor", tell(h, "TOWN_IDLE", { what: pick(DONOTHING) }));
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
  // guild task board (TASK_BOARD_UPDATING): heroes of the guild don't sit idle near the emissary's city
  if (h.modeTicks === 2 && h.clanId && !needRestInTown(h) && h.hp >= h.maxHp && clanHooks?.taskBoard(h, heroPlace(h).id)) {
    log(h, t, "town", tell(h, "GUILD_TASK_BOARD"));
    newQuest(h, t); return;
  }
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
function travelEvents(h: HeroState, t: number, danger = 1) {
  const r = rnd();
  if (r < encounterChance(h, 0.15 * danger)) { startFight(h, t); return; }
  if (r < 0.27) log(h, t, "flavor", flavor(h));
  else if (r < 0.34) findLoot(h, t);
  if (rnd() < 2 / TICKS_PER_DAY * 4) findCollectionItem(h, t);
  if (rnd() < B.HABIT_MOVE_EVENTS_IN_TURN * TT_TURNS_PER_TICK) habitEvent(h, t);
  // CompanionSayWisdom: COMPANIONS_GET_EXP_MOVE_EVENTS_PER_HOUR wisdom moments, experience not modified by the hero's bonuses
  if (h.companion && compHas(h, "CompanionSayWisdom") && rnd() < B.COMPANIONS_GET_EXP_MOVE_EVENTS_PER_HOUR * TICK_SEC / 3600 * compMult(h, "CompanionSayWisdom")) {
    const x = Math.max(1, ttExp(h, B.COMPANIONS_EXP_PER_MOVE_GET_EXP));
    h.exp += x; gainExp(h, 0, t);
    log(h, t, "companion", tell(h, "COMPANION_WISDOM", { companion: h.companion.name, exp: x }));
  }
}
function tickTravel(h: HeroState, t: number) {
  const q = h.quest!;
  if (!q.kb) { endQuest(h, t, q); return; }
  if (restInMove(h, t)) return;
  if (religionDue(h, t)) return;
  const it = questInterpreter(h, t, q);
  if (q.task) runQuestTask(h, t, q);
  else for (let i = 0; i < 20 && h.quest === q && h.mode === "travel" && !q.task; i++) {
    if (!qgDoStep(q.kb, it, rnd)) { endQuest(h, t, q); return; }
  }
  if (h.quest === q) syncQuestUi(h, q, it);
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
  if (h.modeTicks <= 0) revive(h, t, tell(h, "REVIVE"));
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
  log(h, t, "collection", tell(h, "COLLECTION_PAGE", { book, page: title }));
}
/** heroes.logic / habits: an event of the hero's strong habit with a reward by HABIT_EVENT_*_PRIORITY */
function habitEvent(h: HeroState, t: number) {
  const cats: string[] = [];
  if (habitIs(h, "honor", 2)) cats.push("HONOR_GOOD");
  if (habitIs(h, "honor", -2)) cats.push("HONOR_BAD");
  if (habitIs(h, "peace", 2)) cats.push("PEACE_GOOD");
  if (habitIs(h, "peace", -2)) cats.push("PEACE_BAD");
  if (!cats.length) return;
  const what = tell(h, `HABIT_${pick(cats)}`);
  const reward = weighted(["NOTHING", "MONEY", "ARTIFACT", "EXPERIENCE"], (x) => B[`HABIT_EVENT_${x}_PRIORITY`] as number);
  if (reward === "MONEY") { const g = ttGold(h.level, lootCost(h.level)); gainGold(h, g); log(h, t, "habit", tell(h, "HABIT_EVENT_COINS", { what, coins: g })); }
  else if (reward === "ARTIFACT") {
    const a = rollArtifact(h);
    if (a && tryEquip(h, a, t, "HABIT", false, { what })) { /* the equip line tells the deed */ }
    else if (a && h.inventory.length < bagSize(h)) { h.inventory.push({ name: a.name, price: sellPrice(h, a) }); log(h, t, "habit", tell(h, "HABIT_EVENT_ITEM", { what, artifact: artifactWord(a) })); }
    else log(h, t, "habit", tell(h, "HABIT_EVENT", { what }));
  } else if (reward === "EXPERIENCE") {
    const x = ttExp(h, B.HABIT_EVENT_EXPERIENCE * (1 + (rnd() * 2 - 1) * B.HABIT_EVENT_EXPERIENCE_DELTA));
    log(h, t, "habit", tell(h, "HABIT_EVENT_EXP", { what, exp: x }));
    gainExp(h, x, t);
  } else log(h, t, "habit", tell(h, "HABIT_EVENT", { what }));
}

/** road flavor: a random phrase, some only with a companion, without one, or for a race (tags in phrases.ts) */
const flavor = (h: HeroState) => rnd() < 0.08
  ? tell(h, "FLAVOR_HABITS", { honor: habitText(h, "honor"), peace: habitText(h, "peace") })
  : phrase("FLAVOR", { hero: heroForm(h), ...(h.companion ? { companion: h.companion.name } : {}) }, [h.companion ? "companion" : "no-companion", `race:${h.race}`], true);

// ---------- cards (The Tale game/cards/effects.py) ----------
const PLAYABLE = new Set(["AddGold", "AddExperience", "GetArtifact", "InstantMonsterKill", "HealCompanion", "GetCompanion", "ChangeHabit",
  "AddCompanionExpirence", "ShortTeleport", "LongTeleport", "SharpRandomArtifact", "SharpAllArtifacts", "RepairRandomArtifact",
  "RepairAllArtifacts", "UpgradeArtifact", "CancelQuest", "ResetAbilities", "ReleaseCompanion", "Regeneration", "StopIdleness",
  "GiveCommonCards", "KeepersGoods", "ChangeAbilitiesChoices",
  "AddPoliticPower", "GiveStability", "ChangeItemOfExpenditure", "ChangePreference", "ChangeHistory", "FreezeCompanion",
  "QuestForPlace", "QuestForPerson", "QuestForEmissary", "CreateClan", "AddClansPoints",
  "ChangeRace", "ChangeArchetype", "ChangeClass"]);
export const cardPlayable = (i: number) => PLAYABLE.has(CARDS[i].effect);
function drawCard(maxRarity = 4): number {
  const ids = CARDS.map((_, i) => i).filter((i) => cardPlayable(i) && !CARDS[i].gift && CARDS[i].rarity <= maxRarity);
  return weighted(ids, (i) => [100, 30, 10, 3, 1][CARDS[i].rarity])!;
}
const argNum = (args: string, key: string, def: number) => { const m = new RegExp(`${key}=([\\d.]+)`).exec(args); return m ? Number(m[1]) : def; };
/** ModificatorBase.modificator = base × LEVEL_MULTIPLIERS[level-1]; InvertModificatorBase divides */
export const cardMod = (args: string, base: number) => base * CARD_LEVEL_MULTIPLIERS[argNum(args, "level", 1) - 1];
export const cardInvMod = (args: string, base: number) => base / CARD_LEVEL_MULTIPLIERS[argNum(args, "level", 1) - 1];
export const CARD_MAX_POWER = 600 * CARD_LEVEL_MULTIPLIERS[2]; // tt_logic politic_power: EXPECTED_STABLE_BASE_QUEST_POWER × LEVEL_MULTIPLIERS[2]
export const TOP_CARD_POINTS_BONUS = 100; // tt_logic clans: 0.1 × PRICE_START_EVENT
/** how far a worldview card moves a trait: the number printed on the card */
export const habitCardAmount = (args: string) => Math.round(cardMod(args, 10));
export const HABIT_NAMES: Record<"honor" | "peace", string> = { honor: "честь", peace: "миролюбие" };
/** what a card gives at a hero's level, for the text on the card: gold, quest experience */
export const cardGoldAt = (level: number, args: string) => ttGold(level, Math.ceil(cardMod(args, 1000)));
export const cardExpAt = (level: number, args: string) => ttExp({ level } as HeroState, cardMod(args, 50));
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
    case "risk": {
      // the card moves risk by one step: "up" is riskier (more money and experience, rests later), "down" is safer
      const i = RISK_LEVELS.findIndex((r) => r[0] === p.risk);
      const to = raw === "up" ? i - 1 : raw === "down" ? i + 1 : NaN;
      if (raw !== "up" && raw !== "down") return "Нет такого изменения риска";
      if (!RISK_LEVELS[to]) return raw === "up" ? "Нет смысла: риск уже самый высокий" : "Нет смысла: риск уже самый низкий";
      p.risk = RISK_LEVELS[to][0];
      return `уровень риска: ${RISK_LEVELS[i][1]} → ${RISK_LEVELS[to][1]}`;
    }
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
      const val = raw !== undefined ? Number(raw) : choose(PERSONS.map((x) => x.id).filter((id) => id !== other), p[key] ?? -1);
      if (!PERSONS[val]) return "Нет такого жителя";
      if (val === other) return key === "friend" ? "Нет смысла: этот житель — противник героя" : "Нет смысла: этот житель — соратник героя";
      if (val === p[key]) return "Предпочтение уже такое";
      p[key] = val; return `${PREFERENCES[key]}: ${PERSONS[val].name[0]} из города ${PLACES[PERSONS[val].place].name}`;
    }
    case "dedication": { const val = raw ?? choose(COMPANION_DEDICATIONS.map((d) => d[0]), p.dedication ?? "NORMAL"); const d = COMPANION_DEDICATIONS.find((x) => x[0] === val); if (!d) return "Нет такого отношения к спутнику"; if (val === (p.dedication ?? "NORMAL")) return "Предпочтение уже такое"; p.dedication = val; return `отношение к спутнику: ${d[1]}`; }
    case "empathy": { const val = raw ?? choose(COMPANION_EMPATHIES.map((d) => d[0]), p.empathy ?? "ORDINAL"); const d = COMPANION_EMPATHIES.find((x) => x[0] === val); if (!d) return "Нет такой эмпатии"; if (val === (p.empathy ?? "ORDINAL")) return "Предпочтение уже такое"; p.empathy = val; return `эмпатия: ${d[1]}`; }
    case "archetype": {
      if (!archetypeById(h.archetype) && h.level < ARCHETYPE_LEVEL) return `Нет архетипа: его выбирают на ${ARCHETYPE_LEVEL}-м уровне`;
      return changeArchetype(h, raw ?? choose(HERO_ARCHETYPES.map((a) => a.id), h.archetype));
    }
  }
  return "Нет такого предпочтения";
}
/** Switch the archetype; the class (of the old archetype) is reset and offered again from level 13. */
function changeArchetype(h: HeroState, val: string): string {
  const a = archetypeById(val);
  if (!a) return "Нет такого архетипа";
  if (val === h.archetype) return "Предпочтение уже такое";
  const hadClass = classById(h.heroClass);
  h.archetype = val; h.heroClass = null; h.pickDue = h.stats.ticks + PICK_WAIT_TICKS;
  if (hadClass) { recalcHero(h); recalcCompanion(h); }
  if (h.abilityPoints > 0) h.choices = abilityChoices(h);
  return `архетип: ${a.name}${hadClass ? `; класс «${hadClass.name}» сброшен, новый можно выбрать заново` : ""}`;
}
/** «Worldview» cards: the four moves the player can pick, each with the exact number printed on the card; value = "trait:±1" */
export function habitCardOptions(h: HeroState, id: number): [string, string][] {
  const n = habitCardAmount(CARDS[id].args);
  const o: [string, string][] = [];
  for (const k of ["honor", "peace"] as const) for (const dir of [1, -1]) {
    const v = h.habits[k], after = clamp(v + dir * n, -HABIT_LIMIT, HABIT_LIMIT);
    if (after !== v) o.push([`${k}:${dir}`, `${HABIT_NAMES[k]} ${dir > 0 ? "+" : "−"}${n}${Math.abs(after - v) < n ? ` (дойдёт до ${after > 0 ? "+" : "−"}${Math.abs(after)})` : ""}`]);
  }
  return o;
}
/** Options for the race / archetype / class change cards: [value, label], the current one left out; or why the card can't be used now. */
export function changeCardOptions(h: HeroState, effect: string): { options: [string, string, string?][]; blocked?: string } {
  switch (effect) {
    case "ChangeRace": return { options: RACES.filter((r) => r[0] !== h.race).map((r) => [r[0], raceTitle(r[0], h.gender)]) };
    case "ChangeArchetype": return { options: HERO_ARCHETYPES.filter((a) => a.id !== h.archetype).map((a) => [a.id, a.name]) };
    case "ChangeClass": {
      if (h.level < CLASS_LEVEL) return { options: [], blocked: `Класс можно сменить с ${CLASS_LEVEL}-го уровня` };
      if (!archetypeById(h.archetype)) return { options: [], blocked: "Сначала нужен архетип" };
      const opts = heroClassOptions(h).filter((c) => c.id !== h.heroClass);
      return opts.length ? { options: opts.map((c) => [c.id, `${c.name} (${perkLabel(c)})`]) } : { options: [], blocked: "Других классов герою пока не предлагают" };
    }
    case "ChangePreference": {
      // «свежий взгляд»: the player picks the preference and its new value (value = "key:value")
      const p = h.prefs;
      const o: [string, string, string][] = [];
      const add = (key: string, list: [string | number, string][], cur: unknown) => {
        for (const [v, label] of list) if (v !== cur) o.push([`${key}:${v}`, label, PREFERENCES[key]]);
      };
      const ri = RISK_LEVELS.findIndex((r) => r[0] === p.risk);
      if (RISK_LEVELS[ri - 1]) o.push(["risk:up", `выше на 1 ступень: ${RISK_LEVELS[ri][1]} → ${RISK_LEVELS[ri - 1][1]} (${riskText(RISK_LEVELS[ri - 1][0])})`, PREFERENCES.risk]);
      if (RISK_LEVELS[ri + 1]) o.push(["risk:down", `ниже на 1 ступень: ${RISK_LEVELS[ri][1]} → ${RISK_LEVELS[ri + 1][1]} (${riskText(RISK_LEVELS[ri + 1][0])})`, PREFERENCES.risk]);
      add("religion", Object.entries(RELIGIONS).map(([k, v]) => [k, v[0]]), p.religion);
      add("place", TOWNS.map((t) => [t, t]), p.place);
      add("mob", MOBS.filter((m) => m[1] <= h.level).map((m) => [m[0], m[0]]), p.mob);
      add("slot", SLOTS.map((s, i) => [i, s]), p.slot);
      add("favorite", SLOTS.map((s, i) => [i, s]), p.favorite);
      add("friend", PERSONS.filter((x) => x.id !== p.enemy).map((x) => [x.id, `${x.name[0]} (${PLACES[x.place].name})`]), p.friend);
      add("enemy", PERSONS.filter((x) => x.id !== p.friend).map((x) => [x.id, `${x.name[0]} (${PLACES[x.place].name})`]), p.enemy);
      add("dedication", COMPANION_DEDICATIONS.map((d) => [d[0], d[1]]), p.dedication ?? "NORMAL");
      add("empathy", COMPANION_EMPATHIES.map((d) => [d[0], d[1]]), p.empathy ?? "ORDINAL");
      if (archetypeById(h.archetype) || h.level >= ARCHETYPE_LEVEL) add("archetype", HERO_ARCHETYPES.map((a) => [a.id, a.name]), h.archetype);
      return { options: o };
    }
  }
  return { options: [] };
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
      tryEquip(h, a, t, "KEEPER", true);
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
        if (h.companion) log(h, t, "companion", tell(h, "COMPANION_REPLACED", { companion: h.companion.name }));
        h.companion = { idx: meta.companionIdx, name: cc[0], type: cc[2], hp: cc[3], maxHp: cc[3], coherence: 0, abilities: [...cc[4]], dedication: cc[5] };
        recalcCompanion(h); h.companion.hp = h.companion.maxHp;
        say(`возвращается спутник ${cc[0]}.`); break;
      }
      giveCompanion(h, t, Math.min(4, c.rarity), Math.min(4, c.rarity)); say("новый спутник."); break;
    }
    case "ChangeHabit": {
      // a worldview card moves the trait by exactly the amount printed on it (artifact and ability multipliers do not apply)
      const k = vKey === "honor" || vKey === "peace" ? vKey : rnd() < 0.5 ? "honor" : "peace";
      const dir = vVal === "-1" ? -1 : vVal === "1" ? 1 : rnd() < 0.5 ? -1 : 1;
      const d = dir * habitCardAmount(c.args);
      const before = h.habits[k];
      h.habits[k] = clamp(before + d, -HABIT_LIMIT, HABIT_LIMIT);
      if (before === h.habits[k]) return "Эта черта уже на пределе: карта ничего не изменит";
      say(`${HABIT_NAMES[k]} ${h.habits[k] > before ? "+" : "−"}${Math.round(Math.abs(h.habits[k] - before))}.`); break;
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
      // only while moving; short: a third of the current leg of the road, long: to the end of the leg (the nearest key point)
      if (h.mode === "return") { h.modeTicks = 0; say("герой перенесён к городу."); enterTown(h, t); break; }
      if (!h.quest || h.mode !== "travel") return "Герой не находится в движении";
      const task = h.quest.task;
      if (!task || task.k !== "move") return "Герой не находится в движении";
      const end = task.length * task.stop;
      task.progress = c.effect === "LongTeleport" ? end : Math.min(end, task.progress + task.length / 3);
      if (task.progress >= end - 1e-9) arrive(h, h.quest, task);
      say(c.effect === "LongTeleport" || !h.quest.task ? "герой перенесён к ближайшей точке задания." : "герой перенесён вперёд на треть участка пути.");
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
      h.abilities = { HIT: 1 }; h.abilityPoints += n; h.respecPoints = (h.respecPoints ?? 0) + n; h.choices = abilityChoices(h);
      recalcHero(h); recalcCompanion(h);
      say(`способности сброшены, очков: ${h.abilityPoints}.`); break;
    }
    case "ChangeAbilitiesChoices": if (h.abilityPoints <= 0) return "Нет свободных очков способностей"; h.choices = abilityChoices(h); say("варианты способностей обновлены."); break;
    case "ReleaseCompanion": if (!h.companion) return "У героя нет спутника"; loseCompanion(h, t, tell(h, "COMPANION_RELEASED", { companion: h.companion.name })); h.stats.companionsLost -= 1; break;
    case "FreezeCompanion": {
      // the companion leaves and comes back as a summoning card of its rarity (coherence is not kept)
      const cp = h.companion;
      if (!cp) return "У героя сейчас нет спутника";
      const rarity = COMPANIONS[cp.idx][1];
      const cardId = CARDS.findIndex((x) => x.effect === "GetCompanion" && x.rarity === rarity);
      if (cardId < 0) return "Текущий спутник не может вернуться в карту";
      removeCard(h, handIndex); h.stats.cardsUsed += 1;
      addCard(h, cardId, { companionIdx: cp.idx, name: cp.name });
      loseCompanion(h, t, tell(h, "COMPANION_TO_CARD", { companion: cp.name })); h.stats.companionsLost -= 1;
      say(`получена карта «${CARDS[cardId].title}» с ${cp.name}.`);
      return null;
    }
    case "Regeneration": if (h.hp >= h.maxHp) return "Герой полностью здоров"; h.hp = h.maxHp; h.resting = false; say("здоровье восстановлено."); break;
    case "StopIdleness": if (h.mode !== "town") return "Герой не в городе"; h.hp = h.maxHp; newQuest(h, t); say("снова в путь!"); break;
    case "GiveCommonCards": {
      const n = GIVE_COMMON_CARDS[c.rarity] ?? Math.ceil(cardMod(c.args, 1));
      let got = 0, stashed = 0;
      removeCard(h, handIndex); h.stats.cardsUsed += 1;
      for (let i = 0; i < n; i++) { const w = putCard(h, drawCard(0)); if (w !== "lost") got++; if (w === "stash") stashed++; }
      say(`+${got} обычных карт${stashed ? ` (${stashed} ждут в сховище)` : ""}${got < n ? ` (${n - got} не поместились и пропали)` : ""}.`);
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
      const key = vKey ?? (vVal && PREFERENCES[vVal] ? vVal : pick(Object.keys(PREFERENCES).filter((k) => k !== "archetype" || archetypeById(h.archetype) || h.level >= ARCHETYPE_LEVEL)));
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
      say(`на склад города ${town} добавлено ${cardMod(c.args, 1)} ед. товаров.`); break;
    }
    case "GiveStability": {
      const pl = placeFromValue(h, vVal), town = pl.name;
      const d = cardMod(c.args, 0.01);
      worldAct(h, { kind: "stability", town, placeId: pl.id, delta: d });
      say(`стабильность в городе ${town} выросла на ${+(d * 100).toFixed(1)}% на 15 дней.`); break;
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
      const target: QuestTarget = { town: pl.name, placeId: pl.id, personId, action: harm ? "harm" : "help" };
      const kb = prepareQuest(h, target);
      if (!kb) return "Сейчас для этой цели не нашлось задания";
      killMonster();
      h.quest = null; h.resting = false;
      startQuest(h, t, kb, target);
      say(`новое задание: ${h.quest!.title}.`); break;
    }
    case "QuestForEmissary": {
      if (!vVal || !/^\d+$/.test(vVal)) return h.clanId ? "Эмиссар не найден" : "Вы должны быть членом гильдии, чтобы выполнять задания эмиссаров";
      const err = startEmissaryQuest(h, t, Number(vVal), vKey === "harm");
      if (err) return err;
      say(`задание эмиссара гильдии: ${vKey === "harm" ? "навредить" : "помочь"}.`); break;
    }
    case "CreateClan": {
      if (h.clanId) return "Вы уже состоите в гильдии";
      const [abbr, name] = vKey && vVal ? [vKey, vVal] : [undefined, vVal];
      if (!name || name.length < 3 || name.length > 40 || !abbr || abbr.length < 2 || abbr.length > 5) return "Укажите название гильдии (3–40 символов) и аббревиатуру (2–5): «АББР:Название»";
      const id = "c" + t.toString(36) + Math.floor(rnd() * 1679616).toString(36);
      h.clanId = id; // the server adds the player as the guild's leader (api/game.ts)
      worldAct(h, { kind: "clan", op: "create", id, name, abbr, hero: h.name, race: h.race });
      say(`основана гильдия «${name}» [${abbr}].`); break;
    }
    case "AddClansPoints": {
      if (!h.clanId) return "Вы должны быть членом гильдии, чтобы использовать эту карту";
      const n = Math.ceil(cardInvMod(c.args, TOP_CARD_POINTS_BONUS));
      worldAct(h, { kind: "clan", op: "points", amount: n, clanId: h.clanId });
      say(`гильдия получит ${n} очков действия.`); break;
    }
    case "ChangeRace": case "ChangeArchetype": case "ChangeClass": {
      const { options, blocked } = changeCardOptions(h, c.effect);
      if (blocked) return blocked;
      const val = vVal ?? (options.length ? pick(options)[0] : undefined);
      const opt = options.find((o) => o[0] === val);
      if (!opt) return c.effect === "ChangeRace" ? "Нет такой расы или она уже у героя" : c.effect === "ChangeArchetype" ? "Нет такого архетипа или он уже у героя" : "Этот класс герою сейчас недоступен";
      if (c.effect === "ChangeRace") {
        const old = h.race; h.race = val!;
        // the religion that came with the old race follows the new one; a religion chosen by card stays
        if (h.prefs.religion === RACE_RELIGION[old]) h.prefs.religion = RACE_RELIGION[h.race] ?? h.prefs.religion;
        say(`теперь герой — ${opt[1]}.`);
      } else if (c.effect === "ChangeArchetype") {
        say(changeArchetype(h, val!));
      } else {
        h.heroClass = val!;
        if (h.abilityPoints > 0) h.choices = abilityChoices(h);
        recalcHero(h); recalcCompanion(h);
        say(`новый класс: ${opt[1]}.`);
      }
      break;
    }
    default: return "Эта карта пока не работает";
  }
  void lvl;
  removeCard(h, handIndex);
  h.stats.cardsUsed += 1;
  return null;
}

// ---------- combining cards (The Tale game/cards/logic.py get_combined_cards + reactors.py) ----------
/** The Tale relations.COMBINED_CARD_RESULT texts */
export const COMBINE_ERRORS = {
  NO_CARDS: "Нечего превращать",
  EQUAL_RARITY_REQUIRED: "Карты должны быть одной редкости",
  DUPLICATE_IDS: "Попытка передать одну карту как две",
  COMBINE_1_COMMON: "Нельзя превращать одну обычную карту",
  COMBINE_3_LEGENDARY: "Нельзя превращать три легендарные карты",
  TOO_MANY_CARDS: "Вы пытаетесь объединить слишком много карт",
  GIFT: "Подарочные карты смены расы, архетипа и класса не превращаются",
  HAND_FULL: "После превращения карты не поместятся в руку",
} as const;
/** most cards one combination takes: «судовая артель» is made of 9 emissary quests */
export const COMBINE_MAX = 9;
const RARITY_NAMES = ["обычная", "необычная", "редкая", "эпическая", "легендарная"];
/** Simple3 families (types.py): 3 equal cards → the card of the same effect one rarity higher, where one exists */
const SIMPLE3 = new Set(["AddGold", "GetArtifact", "KeepersGoods", "AddExperience", "AddPoliticPower", "GetCompanion", "HealCompanion",
  "ChangeHabit", "AddCompanionExpirence", "GiveCommonCards", "GiveStability", "AddClansPoints"]);
/** Special(n, target, count) reactors of types.py, by the effect of the combined cards; target = [effect, rarity?] */
const SPECIAL: Record<string, [number, string, number | undefined, number][]> = {
  ChangeAbilitiesChoices: [[3, "ResetAbilities", undefined, 1]],
  RepairRandomArtifact: [[3, "RepairAllArtifacts", undefined, 1]],
  CancelQuest: [[2, "StopIdleness", undefined, 1]],
  InstantMonsterKill: [[2, "HealCompanion", 0, 1]],
  ShortTeleport: [[3, "LongTeleport", undefined, 1]],
  SharpRandomArtifact: [[3, "SharpAllArtifacts", undefined, 1]],
  ReleaseCompanion: [[3, "FreezeCompanion", undefined, 1]],
  CreateClan: [[1, "QuestForEmissary", undefined, 9]],
  AddCompanionExpirence: [[2, "HealCompanion", 0, 1]], // only the common card (ADD_COMPANION_EXPERIENCE_COMMON)
  QuestForEmissary: [[2, "StopIdleness", undefined, 1], [9, "CreateClan", undefined, 1]],
  StopIdleness: [[2, "QuestForEmissary", undefined, 1]],
  QuestForPlace: [[3, "QuestForPerson", undefined, 1]],
  QuestForPerson: [[1, "QuestForPlace", undefined, 3]],
};
const findCard = (effect: string, rarity?: number) => CARDS.findIndex((c) => c.effect === effect && (rarity === undefined || c.rarity === rarity) && !c.gift);

type CombinePlan =
  | { error: string }
  | { kind: "exact"; out: number[]; text: string; meta?: "otherCompanion" }
  | { kind: "random"; rarity: number; exclude: number[]; text: string };

/**
 * What combining the given hand cards gives, without rolling the dice (shown in the hand before the player confirms).
 * Follows get_combined_cards: same rarity, distinct cards; the reactors of the first card's type are tried first, then
 * 1 card → a random card one rarity lower (not for common), 2 → a random card of the same rarity (other than the two),
 * 3 → a random card one rarity higher (not for legendary), more → only by a reactor.
 * Amber Tails deviation: the Same2 / SameEqual2 / SameHabbits3 reactors re-roll a card's data (which habit, which city);
 * here those are chosen when the card is played, so they apply only to companion cards (a new card with another companion).
 */
export function combinePlan(h: HeroState, indices: number[]): CombinePlan {
  if (!indices.length) return { error: COMBINE_ERRORS.NO_CARDS };
  if (new Set(indices).size !== indices.length) return { error: COMBINE_ERRORS.DUPLICATE_IDS };
  if (indices.some((i) => !Number.isInteger(i) || i < 0 || i >= h.cards.length)) return { error: "Карты нет" };
  const ids = indices.map((i) => h.cards[i]);
  if (ids.some((id) => CARDS[id].gift)) return { error: COMBINE_ERRORS.GIFT };
  const rarity = CARDS[ids[0]].rarity;
  if (ids.some((id) => CARDS[id].rarity !== rarity)) return { error: COMBINE_ERRORS.EQUAL_RARITY_REQUIRED };
  const n = ids.length;
  if (n === 1 && rarity === 0) return { error: COMBINE_ERRORS.COMBINE_1_COMMON };
  const first = CARDS[ids[0]];
  const sameType = ids.every((id) => id === ids[0]);
  const named = (id: number, k = 1) => `${k > 1 ? `${k} × ` : ""}«${CARDS[id].title}»`;
  // reactors, in the order of types.py
  if (sameType) {
    if (n === 2 && first.effect === "GetCompanion")
      return { kind: "exact", out: [ids[0]], meta: "otherCompanion", text: `${named(ids[0])} с другим спутником` };
    const special = (SPECIAL[first.effect] ?? []).filter(([k]) => k === n)
      .filter(() => first.effect !== "AddCompanionExpirence" || rarity === 0)[0];
    const simpleNext = n === 3 && SIMPLE3.has(first.effect) ? findCard(first.effect, rarity + 1) : -1;
    // types.py order: Special goes first for AddCompanionExpirence; the families never have both at the same n otherwise
    if (special) {
      const target = findCard(special[1], special[2]);
      if (target >= 0) return { kind: "exact", out: Array(special[3]).fill(target), text: named(target, special[3]) };
    }
    if (simpleNext >= 0) return { kind: "exact", out: [simpleNext], text: named(simpleNext) };
  }
  if (n === 1) return { kind: "random", rarity: rarity - 1, exclude: [], text: `случайная ${RARITY_NAMES[rarity - 1]} карта` };
  if (n === 2) return { kind: "random", rarity, exclude: ids, text: `случайная ${RARITY_NAMES[rarity]} карта (другая)` };
  if (n === 3) {
    if (rarity === 4) return { error: COMBINE_ERRORS.COMBINE_3_LEGENDARY };
    return { kind: "random", rarity: rarity + 1, exclude: [], text: `случайная ${RARITY_NAMES[rarity + 1]} карта` };
  }
  return { error: COMBINE_ERRORS.TOO_MANY_CARDS };
}

/** create_card(rarity, exclude): a random card of that rarity, all equally likely, not of an excluded type */
function randomCardOfRarity(rarity: number, exclude: number[]): number {
  const ids = CARDS.map((_, i) => i).filter((i) => cardPlayable(i) && !CARDS[i].gift && CARDS[i].rarity === rarity && !exclude.includes(i));
  return pick(ids);
}

/** Combine hand cards (by their positions in the hand). Returns an error or null; the new cards go to the end of the hand. */
export function combineCards(h: HeroState, indices: unknown, t: number): string | null {
  if (!Array.isArray(indices) || indices.length > COMBINE_MAX) return Array.isArray(indices) ? COMBINE_ERRORS.TOO_MANY_CARDS : COMBINE_ERRORS.NO_CARDS;
  const idx = indices.map(Number);
  const plan = combinePlan(h, idx);
  if ("error" in plan) return plan.error;
  const outCount = plan.kind === "exact" ? plan.out.length : 1;
  if (h.cards.length - idx.length + outCount > MAX_CARDS) return COMBINE_ERRORS.HAND_FULL;
  h.cardMeta ??= h.cards.map(() => null);
  const inIds = idx.map((i) => h.cards[i]);
  const inMeta = idx.map((i) => h.cardMeta![i]);
  // a random card excludes the types of the combined ones (is_same_effect: the same type and the same data)
  const out: [number, Record<string, any> | null][] = plan.kind === "random"
    ? [[randomCardOfRarity(plan.rarity, plan.exclude.filter((_, k) => !inMeta[k])), null]]
    : plan.out.map((id) => [id, null]);
  if (plan.kind === "exact" && plan.meta === "otherCompanion") {
    // Same2: a card of the same type whose companion differs from the companions of both combined cards
    const had = new Set(inMeta.map((m) => m?.companionIdx).filter((x) => x !== undefined));
    const pool = COMPANIONS.map((c, i) => [c, i] as const).filter(([c, i]) => c[1] === Math.min(4, CARDS[inIds[0]].rarity) && !had.has(i)
      && !c[4].some((a) => COMPANION_ABILITIES[a]?.id === "SPECIAL"));
    if (pool.length) { const [c, i] = pick(pool); out[0][1] = { companionIdx: i, name: c[0] }; }
  }
  for (const i of [...idx].sort((a, b) => b - a)) removeCard(h, i);
  for (const [id, meta] of out) addCard(h, id, meta);
  const names = (list: [number, Record<string, any> | null][]) => list.map(([id, m]) => `«${CARDS[id].title}»${m?.name ? ` (${m.name})` : ""}`).join(", ");
  log(h, t, "card", `Превращение карт: ${names(inIds.map((id, k) => [id, inMeta[k]]))} → ${names(out)}.`);
  return null;
}

export function step(h: HeroState, t: number) {
  h.stats.ticks += 1;
  h.energy = Math.min(MAX_ENERGY, h.energy + ENERGY_PER_TICK);
  h.cardTicks += 1;
  if (h.cardTicks >= CARD_EVERY_TICKS) {
    h.cardTicks = 0;
    const c = drawCard();
    const where = putCard(h, c);
    if (where === "hand") log(h, t, "card", tell(h, "CARD_DRAWN", { card: CARDS[c].title }));
    else if (where === "stash") log(h, t, "card", `Рука полна: карта «${CARDS[c].title}» ждёт в сховище.`);
    else log(h, t, "card", tell(h, "CARD_LOST", { card: CARDS[c].title, count: MAX_CARDS + STASH_MAX }));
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
  autoPick(h, t);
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

interface AwayBefore { kills: number; quests: number; deaths: number; goldEarned: number; level: number; coll: number; gear: number; cards: number; companion?: string }
const awaySnapshot = (h: HeroState): AwayBefore => ({ kills: h.stats.kills, quests: h.stats.quests, deaths: h.stats.deaths, goldEarned: h.stats.goldEarned,
  level: h.level, coll: h.collection.length, gear: gearPower(h), cards: h.cards.length + h.stats.cardsUsed, companion: h.companion?.name });

/**
 * Lives the ticks between lastTick and now. There is no limit on the absence: a long one is lived in parts of at most
 * `maxTicks` ticks (and, with `deadline`, until that wall-clock time), the returned tick tells where the hero stopped,
 * and the next call goes on from there. The «Пока Янтарный дух дремал» summary covers the whole absence and is written
 * once the hero has caught up.
 */
export function advance(h: HeroState, lastTick: number, now: number, opts: { maxTicks?: number; deadline?: number } = {}): number {
  const TICK_MS = TICK_SEC * 1000;
  const total = Math.floor((now - lastTick) / TICK_MS);
  if (total <= 0) return lastTick;
  const limit = Math.min(total, Math.max(1, opts.maxTicks ?? CATCHUP_TICKS_PER_CALL));
  const pending = h.awayPending;
  const from = pending?.from ?? lastTick;
  const before: AwayBefore = pending ?? awaySnapshot(h);
  let done = 0;
  while (done < limit) {
    step(h, lastTick + (done + 1) * TICK_MS);
    done++;
    if (opts.deadline !== undefined && done % 1024 === 0 && Date.now() >= opts.deadline) break;
  }
  const reached = lastTick + done * TICK_MS;
  if (done < total) { h.awayPending = { ...before, from }; return reached; }
  delete h.awayPending;
  const lived = Math.floor((reached - from) / TICK_MS);
  if (lived >= 40) {
    const n = (x: number) => x.toLocaleString("ru-RU");
    const parts = [`побед: ${n(h.stats.kills - before.kills)}`, `заданий: ${n(h.stats.quests - before.quests)}`, `золота добыто: ${n(h.stats.goldEarned - before.goldEarned)}`];
    if (h.level > before.level) parts.push(`уровень: ${before.level} → ${h.level}`);
    if (gearPower(h) > before.gear) parts.push(`сила снаряжения: ${before.gear} → ${gearPower(h)}`);
    if (h.stats.deaths > before.deaths) parts.push(`смертей: ${h.stats.deaths - before.deaths}`);
    if (h.collection.length > before.coll) parts.push(`страниц коллекции: +${h.collection.length - before.coll}`);
    const newCards = h.cards.length + h.stats.cardsUsed - before.cards;
    if (newCards > 0) parts.push(`новых карт: ${newCards}`);
    if (h.companion?.name !== before.companion) parts.push(h.companion ? `новый спутник: ${h.companion.name}` : `спутник ${before.companion} ушёл`);
    log(h, now, "away", `Пока Янтарный дух дремал (${durationText(lived * TICK_SEC)}): ${parts.join(", ")}.`, true, from);
  }
  return reached;
}

// ---------- player actions ----------
export function bless(h: HeroState, t: number): string | null {
  if (h.energy < HELP_COST) return "Недостаточно янтарной силы";
  h.energy -= HELP_COST;
  if (rnd() < 0.25) { const c = drawCard(); if (addCard(h, c)) log(h, t, "card", tell(h, "CARD_WITH_HELP", { card: CARDS[c].title })); }
  if (h.mode === "dead") revive(h, t, tell(h, "REVIVE_SPIRIT"));
  else if (h.mode === "fight" && h.monster) {
    const dmg = Math.ceil(h.monster.maxHp * 0.6);
    h.monster.hp -= dmg;
    log(h, t, "spirit", tell(h, "SPIRIT_LIGHTNING", { mob: h.monster.name, value: dmg }));
    if (h.monster.hp <= 0) { h.monster.hp = 0; finishFight(h, t); }
  } else if (h.hp < h.maxHp) { h.hp = h.maxHp; h.resting = false; log(h, t, "spirit", tell(h, "SPIRIT_HEAL")); }
  else if (h.companion && h.companion.hp < h.companion.maxHp) { healCompanion(h, 50); log(h, t, "spirit", tell(h, "SPIRIT_HEAL_COMPANION", { companion: h.companion.name })); }
  else { gainGold(h, 5 * h.level); log(h, t, "spirit", tell(h, "SPIRIT_GOLD", { coins: 5 * h.level })); }
  return null;
}
/** QuestPrototype.make_choice: the player overrides the hero's own choice at the nearest fork (once) */
export function vote(h: HeroState, option: unknown, t = Date.now()): string | null {
  const q = h.quest;
  if (!q?.kb || typeof option !== "string") return "Сейчас нет выбора в задании";
  const it = questInterpreter(h, t, q);
  if (!qgMakeChoice(q.kb, option, it, rnd)) return "Этот выбор уже нельзя изменить";
  const j = q.kb.jumps[option];
  syncQuestUi(h, q, it);
  log(h, t, "habit", tell(h, "QUEST_SPIRIT_CHOICE", { option: q.choice?.current ?? j.type ?? "" }));
  return null;
}

// ---------- arena (PvP 1×1, see arena.ts) ----------
/** an important (chronicle) entry from another module, e.g. a duel result */
export function addChronicle(h: HeroState, t: number, text: string) { log(h, t, "fight", text, true); }
/** What a hero brings to the arena: a snapshot of the battle parameters (The Tale copies the hero into ArenaPvP1x1). */
export interface DuelStats {
  name: string; gender: Gender; race: string; archetype: string; level: number; maxHp: number;
  /** basic damage per hit (Power.damage) and initiative */
  atk: number; init: number;
  /** battle abilities only */
  abilities: Record<string, number>;
  gear: number;
  companion: { name: string; ability: string; block: number; strike: number } | null;
}
export function duelStats(h: HeroState): DuelStats {
  const abilities: Record<string, number> = {};
  for (const [id, l] of Object.entries(h.abilities)) if (ABILITIES[id]?.type === "BATTLE") abilities[id] = l;
  const c = h.companion;
  let companion: DuelStats["companion"] = null;
  if (c) {
    const key = c.abilities.find((a) => COMPANION_ABILITIES[a]?.kind.startsWith("BattleAbility:"));
    companion = {
      name: c.name,
      ability: key ? COMPANION_ABILITIES[key].kind.split(":")[1] : "HIT",
      block: (BALANCE.COMPANIONS_DEFEND_PROBABILITY ?? 0.1875) * (0.8 + 0.1 * c.dedication) * (1 + 0.004 * (c.coherence - 50)) * compMult(h, "CompanionBlockProbability"),
      strike: (BALANCE.COMPANIONS_BATTLE_STRIKE_PROBABILITY || 0.05) * 3 * (1 + 0.2 * abilityLevel(h, "COMRADE")),
    };
  }
  return { name: h.name, gender: h.gender, race: h.race, archetype: h.archetype, level: h.level, maxHp: h.maxHp,
    atk: heroAttack(h), init: heroInitiative(h), abilities, gear: gearPower(h), companion };
}
/**
 * The Tale ArenaPvP1x1.prepair_bot: a hero of the enemy's level with a random archetype, randomized
 * abilities and equipment and a random companion. Our «отражение» is built the same way from a fresh hero.
 */
export function arenaBot(name: string, level: number, now: number): HeroState {
  const race = pick(RACES)[0], archetype = pick(ARCHETYPES)[0];
  const h = newHero(name, rnd() < 0.5 ? "m" : "f", now, race, archetype);
  for (let l = 1; l < level; l++) {
    h.level += 1; h.abilityPoints += 1;
    const ch = abilityChoices(h);
    if (ch.length) learnAbility(h, pick(ch), now, false);
  }
  recalcHero(h); h.hp = h.maxHp;
  for (let s = 0; s < SLOTS.length; s++) { const a = rollArtifact(h, undefined, 0, { slots: [s] }); if (a) h.equipment[s] = a; }
  giveCompanion(h, now, 0, 4);
  return h;
}
