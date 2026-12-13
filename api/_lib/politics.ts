// Amber Tails — stage 3 of the The Tale port: guilds (clans), emissaries and the Book of Fates (bills).
// Ported from The Tale (https://github.com/the-tale), BSD-3-Clause — see NOTICE.md and docs/THE_TALE_PORT.md:
//   tt_logic/clans/constants.py, tt_logic/emissaries/constants.py (all numbers below, level tables computed from them),
//   clans/relations.py (UPGRADABLE_PROPERTIES), game/emissaries/relations.py (abilities, traits, all 20 event types),
//   game/emissaries/events.py (event effects), game/emissaries/logic.py (traits, damage, clan experience),
//   game/actions/prototypes.py (task board, escort, companions support for guild heroes), game/places (protectorate regions),
//   game/bills (bill types, BILL_LIVE_TIME, MIN_VOTES_PERCENT).
// Everything lives in the shared world row (WorldState.clans / emissaries / bills / ...), so no new table is needed.
// Simplifications are marked "adaptation" and listed in docs/THE_TALE_PORT.md.
import { RACE_INFO } from "./setting.js";
import type { GuildRep } from "./reputation.js";
import { voteCase } from "./city_policy.js";
import type { CaseOutcome } from "./race_config.js";
import {
  baseQuestPower, buildRoad, expeditionError, isKnown, MODIFIERS, placeInfo, PLACES, planRoad, refreshCities, removeRoad, sendExpedition,
  setHexLegend, SPECIALIZATIONS, terrainAt, worldEvent, currentRoads, type WorldState,
} from "./world.js";
import { MAP_H, MAP_W, PERSONS } from "./world_data.js";
import {
  buildingPositions, CONVERSIONS, conversionName, exchangesFor, PERSON_MOVE_DELAY, PERSON_SOCIAL_CONNECTIONS_LIMIT,
  PERSON_SOCIAL_CONNECTIONS_MIN_LIVE_TIME, PLACE_ABSOLUTE_MAX_PERSONS, PLACE_MIN_PERSONS, RESOURCES, tieBetween, tiesOf,
} from "./cities.js";
import { WORLD_BALANCE as C } from "./world_data.js";

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

// ---------- tt_logic/clans/constants.py ----------
export const EXPECTED_EVENT_LENGTH = 7;
export const MAX_EVENT_LENGTH = 30;
export const SIMULTANEOUS_EMISSARY_EVENTS = 2;
export const PRICE_START_EVENT = 1000;
export const PRICE_CREATE_EMISSARY = Math.trunc(21 * (1000 - PRICE_START_EVENT / EXPECTED_EVENT_LENGTH)); // 18000
export const PRICE_MOVE_EMISSARY = PRICE_START_EVENT;
export const PRICE_DISMISS_EMISSARY = PRICE_START_EVENT;
const PRICE_START_EVENT_DELTA = 0.15;
export const TOP_CARD_POINTS_BONUS = Math.trunc(0.1 * PRICE_START_EVENT);
export const INITIAL_FIGHTERS_MAXIMUM = 5;
export const INITIAL_EMISSARY_MAXIMUM = 2;
export const INITIAL_FREE_QUESTS_MAXIMUM = 2; // a day
export const INITIAL_POINTS_GAIN = Math.trunc(PRICE_CREATE_EMISSARY / 21); // 857 a day
export const INITIAL_POINTS = PRICE_CREATE_EMISSARY + PRICE_START_EVENT;
export const MAXIMUM_POINTS = 2 * PRICE_CREATE_EMISSARY;
export const MAXIMUM_FREE_QUESTS = 10;
const FIGHTERS_TO_EMISSARY = 5;
export const POINTS_GAIN_INCREMENT_ON_LEVEL_UP = 85;
export const EXPERIENCE_PER_EVENT = 1000; // a day
/** clans/relations.py UPGRADABLE_PROPERTIES; experience tables = tt_logic _experience_levels(...) (computed with the original code) */
export const CLAN_PROPERTIES: Record<string, { name: string; event: string; delta: number; experience: number[] }> = {
  FIGHTERS_MAXIMUM: { name: "максимум членов гильдии", event: "LEVEL_UP_FIGHTERS_MAXIMUM", delta: 1, experience: [
    12000, 13300, 14600, 16100, 17800, 19700, 21800, 24100, 26700, 29700, 32900, 36600, 40700, 45400, 50600, 56500, 63300, 70900, 79600,
    89400, 100700, 113600, 128400, 145400, 165000, 187600, 213700, 243900, 278900, 319700, 367100, 422500, 487100, 562800, 651500, 755700,
    878100, 1022200, 1192000, 1392400, 1629100, 1909000, 2240400, 2633000, 3098600] },
  EMISSARIES_MAXIMUM: { name: "максимум эмиссаров", event: "LEVEL_UP_EMISSARIES_MAXIMUM", delta: 1,
    experience: [28600, 50500, 91900, 174800, 351300, 752000, 1714800, 4136000] },
  POINTS_GAIN: { name: "скорость прироста очков действия", event: "LEVEL_UP_POINTS_GANE", delta: POINTS_GAIN_INCREMENT_ON_LEVEL_UP, experience: [
    28600, 34100, 40800, 48900, 58900, 71300, 86600, 105600, 129300, 158900, 196100, 242800, 301700, 376200, 470500, 590200, 742300, 936000,
    1182900, 1498300] },
  FREE_QUESTS_MAXIMUM: { name: "максимум свободных заданий", event: "LEVEL_UP_FREE_QUESTS_MAXIMUM", delta: 1,
    experience: [28600, 50500, 91900, 174800, 351300, 752000, 1714800, 4136000] },
};

// ---------- tt_logic/emissaries/constants.py ----------
export const MAXIMUM_HEALTH = 5000;
const MAXIMUM_HEALTH_DELTA = 750;
export const NORMAL_DAMAGE_TO_HEALTH = 1000;
const DAMAGE_TO_HEALTH_DELTA = 100;
const HEALTH_REGENERATION_MIN = Math.ceil(0.10 * NORMAL_DAMAGE_TO_HEALTH / 24);
const HEALTH_REGENERATION_MAX = Math.ceil(0.35 * NORMAL_DAMAGE_TO_HEALTH / 24);
export const EMISSARY_POWER_REDUCE_FRACTION = Math.pow(0.01, 1 / (4 * 7 * 24));
const ATRIBUTE_MAXIMUM_DELTA = 2500;
const NORMAL_ATTRIBUTE_MAXIMUM = 10000;
const MAXIMUM_ATTRIBUTE_MAXIMUM = NORMAL_ATTRIBUTE_MAXIMUM + ATRIBUTE_MAXIMUM_DELTA;
const ATTRIBUT_INCREMENT_DELTA = Math.ceil(NORMAL_ATTRIBUTE_MAXIMUM / (SIMULTANEOUS_EMISSARY_EVENTS * 365)); // 14 a day of an event
const ATTRIBUT_INCREMENT_BUFF = 7;
const QUEST_EXPERIENCE_BUFF = 2.0, QUEST_EXPERIENCE_DEBUFF = 0.7;
const POSITIVE_TRAITS_NUMBER = 3, NEGATIVE_TRAITS_NUMBER = 2;
const EVENT_POWER_FRACTION = 0.5;
const EVENT_EXPERIENCE_BUFF = 0.25, EVENT_EXPERIENCE_DEBUFF = 0.25;
const MIN_EXPERIENCE_PER_EVENT = Math.ceil(EXPERIENCE_PER_EVENT / 24 / 2); // 21 an hour
const MAX_EXPERIENCE_PER_EVENT = Math.ceil(EXPERIENCE_PER_EVENT / 24 * 2); // 84 an hour
const MIN_ACTION_POINTS_PER_EVENT = Math.trunc(0.5 * 1000 / 24);
const MAX_ACTION_POINTS_PER_EVENT = Math.trunc(1.5 * 1000 / 24);
const STANDART_LIMITED_TASK_POINTS_MINIMUM = Math.ceil(FIGHTERS_TO_EMISSARY / 2); // 3 a day
const STANDART_LIMITED_TASK_POINTS_MAXIMUM = 3 * FIGHTERS_TO_EMISSARY; // 15 a day
const RACE_PRESSURE_MODIFIER_MIN = 0.25, RACE_PRESSURE_MODIFIER_MAX = 2.0;
/** sum of abilities an emissary needs to start «Переворот», and a guild needs for quests of other guilds' emissaries */
export const ATTRIBUTES_FOR_PARTICIPATE_IN_PVP = 30 * SIMULTANEOUS_EMISSARY_EVENTS * ATTRIBUT_INCREMENT_DELTA; // 840
export const TASK_BOARD_PLACES_NUMBER = 10;
/** protectorate region of N cities gives events this bonus (PROTECTORAT_BONUSES) */
export const PROTECTORAT_BONUSES = [0, 0.5, 0.75, 0.95, 1.15, 1.35, 1.5, 1.65, 1.8, 1.9, 2.0];
const PLACE_EVENT_MIN_EFFECT_POWER = 0.25;
const PLACE_EVENT_MAX_EFFECT_POWER = 1.25;
export const PLACE_LEADERS_NUMBER = 3;
/** politic_power MODIFIER_EMISSARY: share of a guild member's quest power that goes to the guild's emissary in that city */
const MODIFIER_EMISSARY = 0.5;
/** balance COMPANIONS_HEAL_AMOUNT */
export const COMPANIONS_HEAL_AMOUNT = 20;
/** conf CARD_RECEIVING_BY_EMISSARY_TIMEOUT / PREMIUM_RECEIVING_BY_EMISSARY_TIMEOUT: one gift per member in 12 hours */
const GIFT_TIMEOUT = 12 * HOUR;

// ---------- game/bills/conf.py ----------
export const BILL_LIVE_TIME = 4 * DAY;
export const MIN_VOTES_PERCENT = 0.6;
const PLACE_MAX_BILLS_NUMBER = C.PLACE_MAX_BILLS_NUMBER ?? 3;

// ---------- data ----------
export const ABILITIES: Record<string, { name: string; profession: string }> = {
  ECONOMY: { name: "экономика", profession: "экономист" },
  WARFARE: { name: "военное дело", profession: "командующий" },
  TECHNOLOGIES: { name: "технологии", profession: "магоинженер" },
  SOCIOLOGY: { name: "социология", profession: "социолог" },
  POLITICAL_SCIENCE: { name: "политология", profession: "политик" },
  COVERT_OPERATIONS: { name: "тайные операции", profession: "шпион" },
  RELIGIOUS_STUDIES: { name: "религиоведение", profession: "религиовед" },
  CULTURAL_SCIENCE: { name: "культурология", profession: "культуролог" },
};
/** ABILITY.event_name in the genitive plural: «экономических мероприятий» */
const ABILITY_EVENT_GEN: Record<string, string> = {
  ECONOMY: "экономических", WARFARE: "милитаристских", TECHNOLOGIES: "технологических", SOCIOLOGY: "общественных",
  POLITICAL_SCIENCE: "политических", COVERT_OPERATIONS: "тайных", RELIGIOUS_STUDIES: "религиозных", CULTURAL_SCIENCE: "культурных",
};

// ---------- traits (relations.TRAIT): 3 positive and 2 negative, never two on the same attribute ----------
export interface TraitDef { name: string; attr: string; delta: number; positive: boolean; desc: string }
export const TRAITS: Record<string, TraitDef> = {};
function trait(id: string, name: string, attr: string, delta: number, positive: boolean, desc: string) { TRAITS[id] = { name, attr, delta, positive, desc }; }
trait("MAX_HEALTH__POSITIVE", "крепкий здоровьем", "MAX_HEALTH", MAXIMUM_HEALTH_DELTA, true, `максимум здоровья +${MAXIMUM_HEALTH_DELTA}`);
trait("MAX_HEALTH__NEGATIVE", "болезненный", "MAX_HEALTH", -MAXIMUM_HEALTH_DELTA, false, `максимум здоровья −${MAXIMUM_HEALTH_DELTA}`);
for (const [k, a] of Object.entries(ABILITIES)) {
  trait(`GROW_${k}__POSITIVE`, `способный ${a.profession}`, `GROW__${k}`, ATTRIBUT_INCREMENT_BUFF, true, `скорость роста способности «${a.name}» +${ATTRIBUT_INCREMENT_BUFF}`);
  trait(`GROW_${k}__NEGATIVE`, `слабый ${a.profession}`, `GROW__${k}`, -ATTRIBUT_INCREMENT_BUFF, false, `скорость роста способности «${a.name}» −${ATTRIBUT_INCREMENT_BUFF}`);
  trait(`MAX_${k}__POSITIVE`, `гениальный ${a.profession}`, `MAX__${k}`, ATRIBUTE_MAXIMUM_DELTA, true, `максимум способности «${a.name}» +${ATRIBUTE_MAXIMUM_DELTA}`);
  trait(`MAX_${k}__NEGATIVE`, `посредственный ${a.profession}`, `MAX__${k}`, -ATRIBUTE_MAXIMUM_DELTA, false, `максимум способности «${a.name}» −${ATRIBUTE_MAXIMUM_DELTA}`);
}
trait("DAMAGE__POSITIVE", "толстокожий", "DAMAGE_TO_HEALTH", -DAMAGE_TO_HEALTH_DELTA, true, `урон здоровью при покушении −${DAMAGE_TO_HEALTH_DELTA}`);
trait("DAMAGE__NEGATIVE", "хрупкий", "DAMAGE_TO_HEALTH", DAMAGE_TO_HEALTH_DELTA, false, `урон здоровью при покушении +${DAMAGE_TO_HEALTH_DELTA}`);
trait("POSITIVE_POWER__POSITIVE", "располагающий", "POSITIVE_POWER", MODIFIER_EMISSARY, true, "положительное влияние от заданий +50%");
trait("POSITIVE_POWER__NEGATIVE", "отвратный", "POSITIVE_POWER", -MODIFIER_EMISSARY, false, "положительное влияние от заданий −50%");
trait("NEGATIVE_POWER__POSITIVE", "осторожный", "NEGATIVE_POWER", -MODIFIER_EMISSARY, true, "негативное влияние от заданий −50%");
trait("NEGATIVE_POWER__NEGATIVE", "доверчивый", "NEGATIVE_POWER", MODIFIER_EMISSARY, false, "негативное влияние от заданий +50%");
trait("EXPERIENCE__POSITIVE", "хитроумный", "EXPERIENCE_BONUS", QUEST_EXPERIENCE_BUFF, true, "бонус к опыту от задания с участием эмиссара +200%");
trait("EXPERIENCE__NEGATIVE", "простоватый", "EXPERIENCE_BONUS", -QUEST_EXPERIENCE_DEBUFF, false, "бонус к опыту от задания с участием эмиссара −70%");
for (const [k, a] of Object.entries(ABILITIES)) {
  trait(`AP_${k}__POSITIVE`, `экономный ${a.profession}`, `AP__${k}`, -PRICE_START_EVENT_DELTA, true, `цена ${ABILITY_EVENT_GEN[k]} мероприятий в очках действия −15%`);
  trait(`AP_${k}__NEGATIVE`, `расточительный ${a.profession}`, `AP__${k}`, PRICE_START_EVENT_DELTA, false, `цена ${ABILITY_EVENT_GEN[k]} мероприятий в очках действия +15%`);
}
for (const [k, a] of Object.entries(ABILITIES)) {
  trait(`PW_${k}__POSITIVE`, `авторитетный ${a.profession}`, `PW__${k}`, -PRICE_START_EVENT_DELTA, true, `цена ${ABILITY_EVENT_GEN[k]} мероприятий во влиянии −15%`);
  trait(`PW_${k}__NEGATIVE`, `непопулярный ${a.profession}`, `PW__${k}`, PRICE_START_EVENT_DELTA, false, `цена ${ABILITY_EVENT_GEN[k]} мероприятий во влиянии +15%`);
}
trait("CLAN_EXPERIENCE__POSITIVE", "дальновидный", "CLAN_EXPERIENCE", EVENT_EXPERIENCE_BUFF, true, "опыт гильдии от мероприятий +25%");
trait("CLAN_EXPERIENCE__NEGATIVE", "ветреный", "CLAN_EXPERIENCE", -EVENT_EXPERIENCE_DEBUFF, false, "опыт гильдии от мероприятий −25%");

/** logic.generate_traits */
export function generateTraits(rnd = Math.random): string[] {
  const used = new Set<string>(), res: string[] = [];
  for (const [n, positive] of [[POSITIVE_TRAITS_NUMBER, true], [NEGATIVE_TRAITS_NUMBER, false]] as const) {
    for (let i = 0; i < n; i++) {
      const allowed = Object.keys(TRAITS).filter((id) => TRAITS[id].positive === positive && !used.has(TRAITS[id].attr));
      const id = allowed[Math.floor(rnd() * allowed.length)];
      res.push(id); used.add(TRAITS[id].attr);
    }
  }
  return res;
}
/** Emissary attributes = base values (objects.Emissary._effects_generator) + traits. */
export function emissaryAttrs(e: { traits?: string[] }) {
  const a: Record<string, number> = { MAX_HEALTH: MAXIMUM_HEALTH, DAMAGE_TO_HEALTH: NORMAL_DAMAGE_TO_HEALTH, POSITIVE_POWER: 1, NEGATIVE_POWER: 1,
    CLAN_EXPERIENCE: 1, EXPERIENCE_BONUS: 0, MAXIMUM_SIMULTANEOUSLY_EVENTS: SIMULTANEOUS_EMISSARY_EVENTS };
  for (const k of Object.keys(ABILITIES)) { a["MAX__" + k] = NORMAL_ATTRIBUTE_MAXIMUM; a["GROW__" + k] = ATTRIBUT_INCREMENT_DELTA; a["AP__" + k] = 0; a["PW__" + k] = 0; }
  for (const t of e.traits ?? []) { const d = TRAITS[t]; if (d) a[d.attr] = (a[d.attr] || 0) + d.delta; }
  return a;
}

// ---------- events (relations.EVENT_TYPE) ----------
export interface EventDef {
  name: string; leaders: boolean; ap: number; power: number; abilities: string[];
  /** days an event lasts at minimum (BASE_CYCLE_LENGTH) and at most (max_event_length) */
  cycle: number; max: number;
  /** effects get the protectorate bonus (HAS_PROTECTORAT_BONUS) */
  protectorat?: boolean;
  /** tokens of a counted event a day: [min, max] (CountedMixin) */
  tokens?: [number, number];
  /** what the event does (description for the UI); bonus = protectorate bonus */
  desc: (raw: number, bonus?: number) => string;
}
/** actual_value: (left + ability_power × (right − left)) × (1 + bonus), ability_power = raw / MAXIMUM_ATTRIBUTE_MAXIMUM */
const actual = (raw: number, left: number, right: number, bonus = 0) => (left + (raw / MAXIMUM_ATTRIBUTE_MAXIMUM) * (right - left)) * (1 + bonus);
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const healthPerHour = (raw: number) => Math.ceil(actual(raw, HEALTH_REGENERATION_MIN, HEALTH_REGENERATION_MAX));
const pointsPerHour = (raw: number, bonus = 0) => Math.ceil(actual(raw, MIN_ACTION_POINTS_PER_EVENT, MAX_ACTION_POINTS_PER_EVENT, bonus));
const experiencePerHour = (raw: number) => Math.ceil(actual(raw, MIN_EXPERIENCE_PER_EVENT, MAX_EXPERIENCE_PER_EVENT));
export const tokensPerDay = (type: string, raw: number, bonus = 0) => { const t = EVENTS[type].tokens!; return r4(actual(raw, t[0], t[1], bonus)); };
const PLACE_EVENTS: Record<string, { attr: string; value: (raw: number, bonus: number) => number; text: (v: number) => string }> = {
  ARTISANS_SUPPORT: { attr: "PRODUCTION",
    value: (raw, b) => Math.ceil(actual(raw, Math.ceil(PLACE_EVENT_MIN_EFFECT_POWER * C.PLACE_GOODS_BONUS), Math.ceil(PLACE_EVENT_MAX_EFFECT_POWER * C.PLACE_GOODS_BONUS), b)),
    text: (v) => `Увеличивает производство города на ${v}.` },
  PUBLIC_OPINION_MANAGEMENT: { attr: "STABILITY",
    value: (raw, b) => r4(actual(raw, PLACE_EVENT_MIN_EFFECT_POWER * C.PLACE_STABILITY_UNIT, PLACE_EVENT_MAX_EFFECT_POWER * C.PLACE_STABILITY_UNIT, b)),
    text: (v) => `Увеличивает стабильность города на ${(v * 100).toFixed(2)}%.` },
  PATRONAGE: { attr: "CULTURE",
    value: (raw, b) => r4(actual(raw, PLACE_EVENT_MIN_EFFECT_POWER * C.PLACE_CULTURE_FROM_BEST_PERSON, PLACE_EVENT_MAX_EFFECT_POWER * C.PLACE_CULTURE_FROM_BEST_PERSON, b)),
    text: (v) => `Увеличивает культуру города на ${(v * 100).toFixed(2)}%.` },
  PATRIOTIC_PATRONAGE: { attr: "DEMOGRAPHICS_PRESSURE",
    value: (raw, b) => r4(actual(raw, RACE_PRESSURE_MODIFIER_MIN, RACE_PRESSURE_MODIFIER_MAX, b)),
    text: (v) => `Увеличивает давление расы эмиссара в городе на ${(v * 100).toFixed(2)}%.` },
};
const levelUp = (prop: string) => (_raw: number) => {
  const p = CLAN_PROPERTIES[prop];
  return `Увеличивает ${p.name} на ${p.delta}${prop === "POINTS_GAIN" ? " в день" : ""}. Тратит опыт гильдии (сейчас: ${p.experience.length} уровней, от ${p.experience[0]} опыта). Если отменить мероприятие или параметр уже вырос, опыт вернётся гильдии.`;
};
const ev = (name: string, leaders: boolean, ap: number, power: number, abilities: string[], desc: EventDef["desc"], extra: Partial<EventDef> = {}): EventDef =>
  ({ name, leaders, ap, power, abilities, desc, cycle: 1, max: MAX_EVENT_LENGTH, ...extra });
/** game/emissaries/relations.py EVENT_TYPE — all 20 events */
export const EVENTS: Record<string, EventDef> = {
  REST: ev("Отдых", false, 1.0, 1.0, ["TECHNOLOGIES", "COVERT_OPERATIONS"], (raw) => `Восстанавливает эмиссару ${healthPerHour(raw)} здоровья каждый час.`),
  DISMISS: ev("Увольнение", false, 0.5, 0.0, ["POLITICAL_SCIENCE"], () => "Увольняет эмиссара. Вернуть эмиссара после увольнения нельзя.", { max: 1 }),
  RELOCATION: ev("Релокация", false, 2.0, 2.0, ["WARFARE", "COVERT_OPERATIONS"],
    () => `По завершении мероприятия эмиссар перемещается в указанный город, его влияние становится равным ${expectedPowerPerDay()}. Все активные мероприятия эмиссара автоматически отменяются.`, { cycle: 2, max: 2 }),
  RENAME: ev("Смена легенды", false, 1.0, 0.5, ["COVERT_OPERATIONS"], () => "Изменяет имя эмиссара.", { max: 1 }),
  LEVEL_UP_POINTS_GANE: ev("Оптимизация делопроизводства", false, 1.0, 0.5, ["ECONOMY"], levelUp("POINTS_GAIN"), { max: 1 }),
  LEVEL_UP_FIGHTERS_MAXIMUM: ev("Работа с кадрами", false, 1.0, 0.5, ["SOCIOLOGY"], levelUp("FIGHTERS_MAXIMUM"), { max: 1 }),
  LEVEL_UP_EMISSARIES_MAXIMUM: ev("Расширение влияния", false, 1.0, 0.5, ["POLITICAL_SCIENCE"], levelUp("EMISSARIES_MAXIMUM"), { max: 1 }),
  LEVEL_UP_FREE_QUESTS_MAXIMUM: ev("Привлечение добровольцев", false, 1.0, 0.5, ["SOCIOLOGY"], levelUp("FREE_QUESTS_MAXIMUM"), { max: 1 }),
  TRAINING: ev("Учения", false, 1.5, 1.5, ["WARFARE", "POLITICAL_SCIENCE"], (raw) => `Приносит гильдии дополнительно ${experiencePerHour(raw)} опыта каждый час.`),
  RESERVES_SEARCH: ev("Поиск резервов", false, 0.5, 1.5, ["ECONOMY", "TECHNOLOGIES"],
    (raw, b = 0) => `Приносит гильдии дополнительно ${pointsPerHour(raw, b)} очков действий каждый час.`, { protectorat: true }),
  TASK_BOARD_UPDATING: ev("Обновление доски заданий", false, 0.5, 0.5, ["SOCIOLOGY", "POLITICAL_SCIENCE"],
    (raw, b = 0) => `Герои гильдии не бездельничают в городе и ${TASK_BOARD_PLACES_NUMBER - 1} ближайших городах: сразу получают новое задание. Срабатываний в сутки: ${tokensPerDay("TASK_BOARD_UPDATING", raw, b)}.`,
    { protectorat: true, tokens: [FIGHTERS_TO_EMISSARY, 5 * FIGHTERS_TO_EMISSARY] }),
  FAST_TRANSPORTATION: ev("Организация сопровождения", false, 1.0, 2.0, ["WARFARE", "COVERT_OPERATIONS"],
    (raw, b = 0) => `Предоставляет героям гильдии безопасный путь до следующего города. Срабатываний в сутки: ${tokensPerDay("FAST_TRANSPORTATION", raw, b)}.`,
    { protectorat: true, tokens: [STANDART_LIMITED_TASK_POINTS_MINIMUM, STANDART_LIMITED_TASK_POINTS_MAXIMUM] }),
  COMPANIONS_SUPPORT: ev("Поддержка спутников", false, 1.5, 1.0, ["TECHNOLOGIES", "SOCIOLOGY", "RELIGIOUS_STUDIES"],
    (raw, b = 0) => `Лечит спутников героев гильдии при посещении города на ${COMPANIONS_HEAL_AMOUNT} здоровья. Срабатываний в сутки: ${tokensPerDay("COMPANIONS_SUPPORT", raw, b)}.`,
    { protectorat: true, tokens: [STANDART_LIMITED_TASK_POINTS_MINIMUM, STANDART_LIMITED_TASK_POINTS_MAXIMUM] }),
  ARTISANS_SUPPORT: ev("Поддержка ремесленников", true, 1.5, 1.5, ["ECONOMY", "TECHNOLOGIES"],
    (raw, b = 0) => PLACE_EVENTS.ARTISANS_SUPPORT.text(PLACE_EVENTS.ARTISANS_SUPPORT.value(raw, b)), { protectorat: true }),
  PUBLIC_OPINION_MANAGEMENT: ev("Управление общественным мнением", true, 2.0, 2.0, ["SOCIOLOGY", "POLITICAL_SCIENCE"],
    (raw, b = 0) => PLACE_EVENTS.PUBLIC_OPINION_MANAGEMENT.text(PLACE_EVENTS.PUBLIC_OPINION_MANAGEMENT.value(raw, b)), { protectorat: true }),
  PATRONAGE: ev("Меценатство", true, 1.0, 1.0, ["ECONOMY", "CULTURAL_SCIENCE"],
    (raw, b = 0) => PLACE_EVENTS.PATRONAGE.text(PLACE_EVENTS.PATRONAGE.value(raw, b)), { protectorat: true }),
  PATRIOTIC_PATRONAGE: ev("Патриотическая протекция", true, 1.0, 1.0, ["ECONOMY", "SOCIOLOGY", "CULTURAL_SCIENCE"],
    (raw, b = 0) => PLACE_EVENTS.PATRIOTIC_PATRONAGE.text(PLACE_EVENTS.PATRIOTIC_PATRONAGE.value(raw, b)), { protectorat: true }),
  GLORY_OF_THE_KEEPERS: ev("Слава Хранителей", true, 2.0, 2.0, ["RELIGIOUS_STUDIES", "CULTURAL_SCIENCE"],
    (raw, b = 0) => `Случайный игрок гильдии периодически получает карту судьбы. Срабатываний в сутки: ${tokensPerDay("GLORY_OF_THE_KEEPERS", raw, b)}. Хранитель не получает от мероприятий больше одной карты за 12 часов.`,
    { protectorat: true, tokens: [1, FIGHTERS_TO_EMISSARY] }),
  REVOLUTION: ev("Переворот", true, 5.0, 10.0, ["WARFARE", "SOCIOLOGY", "POLITICAL_SCIENCE", "COVERT_OPERATIONS"],
    () => `Делает гильдию эмиссара протектором города. Проваливается, если к концу мероприятия эмиссар не среди лидеров города, у него нет влияния или его влияние меньше, чем у эмиссара нынешней гильдии-протектора. Начать может только эмиссар с суммой способностей не меньше ${ATTRIBUTES_FOR_PARTICIPATE_IN_PVP}.`,
    { cycle: 7, max: 7 }),
  DARK_RITUALS: ev("Тёмные ритуалы", true, 2.5, 5.0, ["COVERT_OPERATIONS", "RELIGIOUS_STUDIES"],
    (raw) => `Только в городе-протекторате гильдии. Случайный игрок гильдии периодически получает тёмный дар: Янтарный дух полностью восстанавливает силы и дарит карту. Срабатываний в сутки: ${tokensPerDay("DARK_RITUALS", raw)}. Не чаще раза в 12 часов на Хранителя.`,
    { tokens: [0.5, 1.5] }),
};

export const BILL_TYPES: Record<string, string> = {
  PLACE_CHANGE_MODIFIER: "изменить специализацию города",
  ROAD_CREATE: "проложить дорогу",
  ROAD_DESTROY: "разрушить дорогу",
  PLACE_CHRONICLE: "запись в летописи о городе",
  EXPEDITION: "снарядить экспедицию в неизведанное",
  HEX_LEGEND: "дать земле имя и легенду",
  PLACE_RENAMING: "переименовать город",
  PLACE_DESCRIPTION: "изменить описание города",
  PLACE_CHANGE_RACE: "изменить официальный народ города",
  PLACE_CHANGE_TAX_SIZE_BORDER: "установить поддерживаемый размер города",
  PLACE_RESOURCE_EXCHANGE: "обмен ресурсами между городами",
  PLACE_RESOURCE_CONVERSION: "изменение параметров города (пошлина)",
  BILL_DECLINE: "отменить обмен или изменение параметров",
  BUILDING_CREATE: "возвести постройку",
  BUILDING_DESTROY: "разрушить постройку",
  BUILDING_RENAMING: "переименовать постройку",
  PERSON_MOVE: "переезд Мастера",
  PERSON_ADD_SOCIAL_CONNECTION: "добавить связь между Мастерами",
  PERSON_REMOVE_SOCIAL_CONNECTION: "разорвать связь между Мастерами",
  PERSON_CHRONICLE: "запись в летописи о Мастере",
  ROAD_CHANGE: "проложить дорогу заново",
  EMISSARY_CHRONICLE: "запись в летописи об эмиссаре",
};
/** The Tale disabled PERSON_REMOVE (removing a Master from the Council); it is not ported. */
export const SOCIAL_TYPES: Record<string, string> = { PARTNER: "партнёры", CONCURRENT: "конкуренты" };
/** Bills whose result stays in force until another law declines it (BILL_DECLINE). */
const DECLINABLE = new Set(["PLACE_RESOURCE_EXCHANGE", "PLACE_RESOURCE_CONVERSION"]);
/** at most this many exchanges and conversions in force per city (adaptation: The Tale had no hard limit, only the caravans' cost) */
export const PLACE_MAX_EXCHANGES = 3;

// ---------- state ----------
export interface Clan {
  id: string; name: string; abbr: string; createdAt: number;
  /** member key of the leader (a hash of the player's account, never the account id itself) */
  leader: string;
  /** member key -> hero name */
  members: Record<string, string>;
  /** action points (The Tale CURRENCY.ACTION_POINTS) */
  points: number;
  /** guild experience (CURRENCY.EXPERIENCE) and levels of the upgradable properties */
  exp?: number;
  levels?: Record<string, number>;
  /** free quests left today (CURRENCY.FREE_QUESTS) */
  freeQuests?: number;
  /** when each member last got a gift from an event (member key -> time) */
  giftAt?: Record<string, number>;
  /** guild reputation by Masters, peoples and cities (reputation.ts) */
  rep?: GuildRep;
  /** people of each member (member key -> race); the leader's one shapes new guild quests */
  memberRace?: Record<string, string>;
}
export interface EmissaryEvent {
  type: string; start: number; until: number; raw: number;
  /** event data: relocation target, new name, level being raised and experience reserved for it */
  place?: number; name?: string; level?: number; exp?: number;
}
export interface Emissary {
  id: number; clan: string; name: string; gender: "m" | "f"; race: string; place: number; createdAt: number;
  health: number; maxHealth: number; power: number; abilities: Record<string, number>; events: EmissaryEvent[];
  traits?: string[];
}
export interface Bill {
  id: number; type: string; place: number; value?: string; text?: string; name?: string;
  /** parameters of the city laws: person / person2 / place2 / resource1 / resource2 / conversion / connection / bill / emissary / x / y */
  data?: BillData;
  author: string; authorName: string; createdAt: number; endsAt: number;
  votes: Record<string, 1 | -1>; state: "voting" | "accepted" | "rejected"; resolvedAt?: number; result?: string;
}
export interface BillData {
  person?: number; person2?: number; place2?: number; resource1?: string; resource2?: string; conversion?: string;
  connection?: string; bill?: number; emissary?: number; x?: number; y?: number; forms?: string[];
}
/** A present for one member of a guild from an emissary's event (cards, dark gifts); the hero picks it up on next visit. */
export interface ClanGift { id: number; member: string; kind: "card" | "ritual"; t: number; from: string }
export interface PoliticsState {
  clans?: Record<string, Clan>; emissaries?: Emissary[]; bills?: Bill[]; nextId?: number;
  /** guild that holds a protectorate over a city (place attribute CLAN_PROTECTOR) */
  protector?: Record<number, string>;
  /** counted events' tokens: "clan:place:EVENT" (or "clan::EVENT" for guild-wide ones) -> tokens */
  tokens?: Record<string, number>;
  gifts?: ClanGift[];
}

/** Actions for the shared world that come from heroes (engine cards) or from the /api/game "politics" request. */
export type PoliticsAction = { kind: "clan" | "emissary" | "bill"; op?: string; [k: string]: any };

type W = WorldState & PoliticsState;
const nextId = (w: W) => (w.nextId = (w.nextId ?? 1) + 1) - 1;
function normClan(c: Clan) { c.exp ??= 0; c.levels ??= {}; c.freeQuests ??= INITIAL_FREE_QUESTS_MAXIMUM; c.giftAt ??= {}; return c; }
function normEmissary(e: Emissary) {
  if (!e.traits) { e.traits = generateTraits(); e.maxHealth = emissaryAttrs(e).MAX_HEALTH; e.health = Math.min(e.health, e.maxHealth); }
  return e;
}
export const clansOf = (w: W) => { w.clans ??= {}; for (const c of Object.values(w.clans)) normClan(c); return w.clans; };
export const emissariesOf = (w: W) => { w.emissaries ??= []; for (const e of w.emissaries) normEmissary(e); return w.emissaries; };
export const billsOf = (w: W) => (w.bills ??= []);
export const clanLabel = (c: Clan) => `[${c.abbr}] ${c.name}`;
export const clanLevel = (c: Clan, prop: string) => c.levels?.[prop] ?? 0;
export const fightersMaximum = (c: Clan) => INITIAL_FIGHTERS_MAXIMUM + clanLevel(c, "FIGHTERS_MAXIMUM");
export const emissariesMaximum = (c: Clan) => INITIAL_EMISSARY_MAXIMUM + clanLevel(c, "EMISSARIES_MAXIMUM");
export const pointsGain = (c: Clan) => INITIAL_POINTS_GAIN + clanLevel(c, "POINTS_GAIN") * POINTS_GAIN_INCREMENT_ON_LEVEL_UP;
export const freeQuestsMaximum = (c: Clan) => INITIAL_FREE_QUESTS_MAXIMUM + clanLevel(c, "FREE_QUESTS_MAXIMUM");
/** experience the next level of a property costs, or null at the maximum */
export function levelUpCost(c: Clan, prop: string): number | null {
  const l = clanLevel(c, prop), table = CLAN_PROPERTIES[prop].experience;
  return l < table.length ? table[l] : null;
}
const propOfEvent = (type: string) => Object.keys(CLAN_PROPERTIES).find((p) => CLAN_PROPERTIES[p].event === type);
const abilitiesTotal = (e: Emissary) => Object.values(e.abilities).reduce((s, v) => s + v, 0);
/** emissary.can_participate_in_pvp */
export const canParticipateInPvp = (e: Emissary) => abilitiesTotal(e) >= ATTRIBUTES_FOR_PARTICIPATE_IN_PVP;
/** a guild may do quests for other guilds' emissaries once one of its emissaries is strong enough (can_clan_participate_in_pvp) */
export const canClanParticipateInPvp = (w: W, clanId: string) => emissariesOf(w).some((e) => e.clan === clanId && canParticipateInPvp(e));
/** The Tale expected_power_per_day. Adaptation: the power of one level-5 quest a day, not 5 premium players' quests. */
export const expectedPowerPerDay = () => baseQuestPower(5);

/** Place rating among emissaries by power (The Tale place_rating_position < PLACE_LEADERS_NUMBER). */
export function isPlaceLeader(w: W, e: Emissary) {
  const here = emissariesOf(w).filter((x) => x.place === e.place).sort((a, b) => b.power - a.power || a.id - b.id);
  return here.findIndex((x) => x.id === e.id) < PLACE_LEADERS_NUMBER;
}
const rawAbility = (e: Emissary, type: string) => {
  const ab = EVENTS[type].abilities;
  return Math.ceil(ab.reduce((s, a) => s + (e.abilities[a] || 0), 0) / ab.length);
};
const traitCost = (e: Emissary | undefined, type: string, prefix: "AP__" | "PW__") => {
  if (!e) return 0;
  const a = emissaryAttrs(e);
  return EVENTS[type].abilities.reduce((s, ab) => s + (a[prefix + ab] || 0), 0);
};
/** Action points to start an event (action_points_cost with the emissary's thrifty/wasteful traits). */
export const eventPointsCost = (type: string, e?: Emissary) => Math.ceil(PRICE_START_EVENT * EVENTS[type].ap * (1 + traitCost(e, type, "AP__")));
/** Emissary power for an event (power_cost = power_for_day_cost × days). See expectedPowerPerDay for the adaptation. */
export const eventPowerCost = (type: string, days: number, e?: Emissary) =>
  Math.ceil(expectedPowerPerDay() * EVENTS[type].power * EVENT_POWER_FRACTION * (1 + traitCost(e, type, "PW__"))) * days;
/** allowed lengths of an event in days (period_choices) */
export const eventDays = (type: string) => { const d = EVENTS[type], r: number[] = []; for (let x = d.cycle; x <= d.max; x += d.cycle) r.push(x); return r; };

// ---------- protectorates: cities of one guild joined by roads form a region (places/storage.clans_regions) ----------
export function protectoratRegion(w: W, placeId: number): number[] {
  const clan = w.protector?.[placeId];
  if (!clan) return [placeId];
  const seen = new Set([placeId]), queue = [placeId];
  const roads = currentRoads(w);
  while (queue.length) {
    const u = queue.pop()!;
    for (const r of roads) {
      const v = r.a === u ? r.b : r.b === u ? r.a : -1;
      if (v >= 0 && !seen.has(v) && w.protector?.[v] === clan) { seen.add(v); queue.push(v); }
    }
  }
  return [...seen];
}
/** emissary.protectorat_event_bonus: only in the guild's own protectorate region */
export function protectoratBonus(w: W, e: Emissary) {
  if (w.protector?.[e.place] !== e.clan) return 0;
  return PROTECTORAT_BONUSES[Math.min(PROTECTORAT_BONUSES.length - 1, protectoratRegion(w, e.place).length)];
}
const eventBonus = (w: W, e: Emissary, type: string) => (EVENTS[type].protectorat ? protectoratBonus(w, e) : 0);
const tokenKey = (clan: string, place: number | null, type: string) => `${clan}:${place ?? ""}:${type}`;
const GUILD_WIDE = new Set(["GLORY_OF_THE_KEEPERS", "DARK_RITUALS"]);
const tokenKeyFor = (e: Emissary, type: string) => tokenKey(e.clan, GUILD_WIDE.has(type) ? null : e.place, type);

// ---------- hourly step (called from syncWorld) ----------
export function politicsHour(w: W, t: number) {
  const clans = clansOf(w);
  const newDay = Math.floor(t / HOUR) % 24 === 0;
  for (const c of Object.values(clans)) {
    c.points = Math.min(MAXIMUM_POINTS, c.points + pointsGain(c) / 24);
    if (newDay) c.freeQuests = freeQuestsMaximum(c); // clans_reset_free_quests
  }
  const ems = emissariesOf(w);
  for (const e of [...ems]) {
    const attrs = emissaryAttrs(e);
    e.maxHealth = attrs.MAX_HEALTH;
    e.power *= EMISSARY_POWER_REDUCE_FRACTION;
    const clan = clans[e.clan];
    for (const ev of [...e.events]) {
      if (!ems.includes(e)) break; // dismissed by an event that just finished
      if (ev.until <= t) { finishEvent(w, e, ev, t); continue; }
      const def = EVENTS[ev.type];
      if (!def) continue;
      // abilities used by an event grow by the emissary's grow speed a day, up to its maximum (Abilities.grow)
      for (const a of def.abilities) e.abilities[a] = Math.min(attrs["MAX__" + a], (e.abilities[a] || 0) + attrs["GROW__" + a] / 24);
      // every running event brings the guild experience (logic.add_clan_experience)
      if (clan) clan.exp = (clan.exp ?? 0) + EXPERIENCE_PER_EVENT * attrs.CLAN_EXPERIENCE / 24;
      eventStep(w, e, ev, t);
    }
  }
  // once a day: emissaries without power get hurt (logic.damage_emissaries), dead ones leave the game
  if (newDay) {
    for (const e of ems) if (e.power <= 0) e.health = Math.max(0, e.health - emissaryAttrs(e).DAMAGE_TO_HEALTH);
    for (const e of ems.filter((x) => x.health <= 0)) {
      const c = clans[e.clan];
      worldEvent(w, t, `Эмиссар ${e.name}${c ? ` гильдии ${clanLabel(c)}` : ""} погиб в ${PLACES[e.place]?.forms[2] || PLACES[e.place]?.name || "городе"}: без поддержки горожан он не пережил покушений.`);
      removeEmissary(w, e, t);
    }
  }
  // a guild that left the game loses its protectorates
  for (const [p, c] of Object.entries(w.protector ?? {})) if (!clans[c] || !PLACES[+p]) delete w.protector![+p];
  w.gifts = (w.gifts ?? []).filter((g) => g.t > t - 7 * DAY).slice(-200);
  syncEmissaryEffects(w);
  for (const b of billsOf(w)) if (b.state === "voting" && b.endsAt <= t) resolveBill(w, b, t);
  // keep the book short: resolved bills stay visible for 30 days
  w.bills = billsOf(w).filter((b) => b.state === "voting" || (b.resolvedAt ?? 0) > t - 30 * DAY).slice(-60);
}

/** on_step of an event, once an hour */
function eventStep(w: W, e: Emissary, ev: EmissaryEvent, t: number) {
  const clan = clansOf(w)[e.clan];
  const def = EVENTS[ev.type];
  if (ev.type === "REST") e.health = Math.min(e.maxHealth, e.health + healthPerHour(ev.raw));
  else if (ev.type === "RESERVES_SEARCH" && clan) clan.points = Math.min(MAXIMUM_POINTS, clan.points + pointsPerHour(ev.raw, eventBonus(w, e, ev.type)));
  else if (ev.type === "TRAINING" && clan) clan.exp = (clan.exp ?? 0) + experiencePerHour(ev.raw);
  else if (def.tokens) {
    // the guild-wide gift events work only while the emissary leads in its city (and dark rituals only in a protectorate)
    if (def.leaders && !isPlaceLeader(w, e)) return;
    if (ev.type === "DARK_RITUALS" && w.protector?.[e.place] !== e.clan) return;
    const key = tokenKeyFor(e, ev.type);
    const tokens = (w.tokens ??= {});
    tokens[key] = (tokens[key] || 0) + tokensPerDay(ev.type, ev.raw, eventBonus(w, e, ev.type)) / 24;
    if (GUILD_WIDE.has(ev.type) && clan) {
      while (tokens[key] >= 1) {
        const allowed = Object.keys(clan.members).filter((m) => (clan.giftAt![m] ?? 0) + GIFT_TIMEOUT < t);
        if (!allowed.length) break;
        const member = allowed[Math.floor(Math.random() * allowed.length)];
        clan.giftAt![member] = t;
        tokens[key] -= 1;
        (w.gifts ??= []).push({ id: nextId(w), member, kind: ev.type === "DARK_RITUALS" ? "ritual" : "card", t, from: `${e.name} [${clan.abbr}]` });
      }
    }
  }
}

/** on_finish of an event */
function finishEvent(w: W, e: Emissary, ev: EmissaryEvent, t: number) {
  e.events = e.events.filter((x) => x !== ev);
  const clan = clansOf(w)[e.clan];
  const prop = propOfEvent(ev.type);
  if (prop && clan) {
    const max = CLAN_PROPERTIES[prop].experience.length;
    if (clanLevel(clan, prop) !== ev.level || clanLevel(clan, prop) >= max) clan.exp = (clan.exp ?? 0) + (ev.exp ?? 0); // rolled back
    else {
      clan.levels![prop] = clanLevel(clan, prop) + 1;
      worldEvent(w, t, `Гильдия ${clanLabel(clan)}: ${CLAN_PROPERTIES[prop].name} растёт до уровня ${clan.levels![prop]}.`);
    }
  } else if (ev.type === "RENAME" && ev.name) {
    const old = e.name; e.name = ev.name;
    worldEvent(w, t, `Эмиссар ${old}${clan ? ` гильдии ${clanLabel(clan)}` : ""} сменил легенду и теперь зовётся ${e.name}.`);
  } else if (ev.type === "RELOCATION" && ev.place !== undefined && PLACES[ev.place]) {
    e.events = [];
    e.place = ev.place; e.power = expectedPowerPerDay();
    worldEvent(w, t, `Эмиссар ${e.name}${clan ? ` гильдии ${clanLabel(clan)}` : ""} перебрался в ${PLACES[ev.place].name}.`);
  } else if (ev.type === "DISMISS") {
    if (clan) worldEvent(w, t, `Гильдия ${clanLabel(clan)} отозвала эмиссара ${e.name}.`);
    removeEmissary(w, e, t);
  } else if (ev.type === "REVOLUTION") revolution(w, e, t);
  syncEmissaryEffects(w);
}
/** on_cancel: a level-up gives the experience back */
function cancelEvent(w: W, e: Emissary, ev: EmissaryEvent) {
  e.events = e.events.filter((x) => x !== ev);
  const clan = clansOf(w)[e.clan];
  if (propOfEvent(ev.type) && clan) clan.exp = (clan.exp ?? 0) + (ev.exp ?? 0);
}
function removeEmissary(w: W, e: Emissary, _t: number) {
  for (const ev of [...e.events]) cancelEvent(w, e, ev);
  w.emissaries = emissariesOf(w).filter((x) => x.id !== e.id);
}
/** events.Revolution.on_finish */
function revolution(w: W, e: Emissary, t: number) {
  const clan = clansOf(w)[e.clan];
  const place = PLACES[e.place];
  const label = clan ? `«${clan.name}»` : "";
  const prot = w.protector?.[e.place];
  const fail = () => worldEvent(w, t, `Эмиссар ${e.name} из гильдии ${label} не смог установить протекторат над ${place.forms[2] || place.name}.`);
  if (prot === e.clan) { worldEvent(w, t, `Эмиссар ${e.name} из гильдии ${label} подтвердил протекторат над ${place.forms[2] || place.name}.`); return; }
  if (!isPlaceLeader(w, e) || e.power <= 0) return fail();
  for (const x of emissariesOf(w)) if (x.place === e.place && x.clan === prot && e.power < x.power) return fail();
  (w.protector ??= {})[e.place] = e.clan;
  worldEvent(w, t, `Эмиссар ${e.name} из гильдии ${label} установил протекторат над ${place.forms[2] || place.name}.`);
}

/** Place effects of running events of leading emissaries (PlaceEffectEvent.sync_effect). */
export function syncEmissaryEffects(w: W) {
  w.effects = w.effects.filter((e) => !(e as any).em);
  for (const e of emissariesOf(w)) {
    if (!isPlaceLeader(w, e)) continue;
    const clan = clansOf(w)[e.clan];
    for (const ev of e.events) {
      const pe = PLACE_EVENTS[ev.type];
      if (!pe) continue;
      const attr = ev.type === "PATRIOTIC_PATRONAGE" ? `DEMOGRAPHICS_PRESSURE_${e.race}` : pe.attr;
      w.effects.push({ place: e.place, attr, value: pe.value(ev.raw, eventBonus(w, e, ev.type)), until: ev.until,
        name: `эмиссар [${clan?.abbr ?? "?"}] ${e.name}`, em: e.id } as any);
    }
  }
}


// ---------- city laws (game/bills/bills/*.py): checks shared by proposing a law and by applying it (has_meaning) ----------
const int = (v: unknown) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? undefined : Math.trunc(Number(v)));
/** Keep only the known parameters of a law, with the right types. */
export function cleanBillData(raw: any): BillData {
  const d: BillData = {};
  if (!raw || typeof raw !== "object") return d;
  for (const k of ["person", "person2", "place2", "bill", "emissary", "x", "y"] as const) { const v = int(raw[k]); if (v !== undefined) d[k] = v; }
  for (const k of ["resource1", "resource2", "conversion", "connection"] as const) if (typeof raw[k] === "string") d[k] = raw[k].slice(0, 40);
  if (Array.isArray(raw.forms)) d.forms = raw.forms.slice(0, 3).map((f: unknown) => cleanText(f, 30));
  return d;
}
/** The city a law belongs to: a Master's or an emissary's city for laws about them, else the chosen city. */
export function billPlace(w: W, type: string, place: number, d: BillData): number {
  if (["BUILDING_CREATE", "BUILDING_DESTROY", "BUILDING_RENAMING", "PERSON_MOVE", "PERSON_CHRONICLE", "PERSON_ADD_SOCIAL_CONNECTION", "PERSON_REMOVE_SOCIAL_CONNECTION"].includes(type))
    return d.person !== undefined && PERSONS[d.person] ? PERSONS[d.person].place : place;
  if (type === "EMISSARY_CHRONICLE") return emissariesOf(w).find((e) => e.id === d.emissary)?.place ?? place;
  if (type === "BILL_DECLINE") return billsOf(w).find((b) => b.id === d.bill)?.place ?? place;
  return place;
}
const personOk = (id: number | undefined) => id !== undefined && !!PERSONS[id];
const canBuildAt = (w: W, x: number, y: number) => isKnown(y * MAP_W + x, w) && !["STORM", "SKY", "UNKNOWN", "WATER"].includes(terrainAt(x, y, w));
/** Why a city law can't be (or no longer can be) applied; null if it makes sense. `t` is the time it would be applied. */
export function cityLawError(w: W, type: string, place: number, value: string | undefined, name: string | undefined, d: BillData, t: number): string | null {
  const p = PLACES[place];
  if (!p) return "Неизвестный город";
  switch (type) {
    case "PLACE_RENAMING": {
      if (!name || name.length < 3) return "Новое имя города: от 3 до 30 символов";
      if (name === p.name) return "Город уже так называется";
      if (PLACES.some((q) => q.id !== place && q.name.toLowerCase() === name.toLowerCase())) return "Так уже называется другой город";
      return null;
    }
    case "PLACE_DESCRIPTION": return null;
    case "PLACE_CHANGE_RACE": {
      if (!value || !RACE_INFO[value]) return "Выберите народ";
      if (p.race === value) return "Этот народ уже официальный в городе";
      if (!p.persons.some((i) => PERSONS[i].race === value)) return "Официальным может стать только народ одного из Мастеров города";
      return null;
    }
    case "PLACE_CHANGE_TAX_SIZE_BORDER": {
      const v = int(value);
      if (v === undefined || v < 1 || v > C.PLACE_MAX_SIZE) return `Поддерживаемый размер: от 1 до ${C.PLACE_MAX_SIZE}`;
      if ((w.taxBorder?.[place] ?? 1) === v) return "Город уже поддерживает этот размер";
      return null;
    }
    case "PLACE_RESOURCE_EXCHANGE": {
      const o = d.place2;
      if (o === undefined || !PLACES[o] || o === place) return "Выберите второй город";
      const r1 = RESOURCES[d.resource1 ?? ""], r2 = RESOURCES[d.resource2 ?? ""];
      if (!r1 || !r2 || d.resource1!.startsWith("TAX") || d.resource2!.startsWith("TAX")) return "Выберите ресурсы для обмена";
      if (d.resource1 === "NONE" && d.resource2 === "NONE") return "Обмен ничего на ничего не имеет смысла";
      if (r1.attr && r1.attr === r2.attr) return "Обмениваться одним и тем же ресурсом бессмысленно";
      if (exchangesFor(w, place).length >= PLACE_MAX_EXCHANGES || exchangesFor(w, o).length >= PLACE_MAX_EXCHANGES)
        return `У города не может быть больше ${PLACE_MAX_EXCHANGES} обменов и изменений параметров`;
      return null;
    }
    case "PLACE_RESOURCE_CONVERSION": {
      if (!CONVERSIONS[d.conversion ?? ""]) return "Выберите изменение параметров";
      if (exchangesFor(w, place).length >= PLACE_MAX_EXCHANGES) return `У города не может быть больше ${PLACE_MAX_EXCHANGES} обменов и изменений параметров`;
      return null;
    }
    case "BILL_DECLINE": {
      const b = billsOf(w).find((x) => x.id === d.bill);
      if (!b || !DECLINABLE.has(b.type) || b.state !== "accepted") return "Выберите действующий обмен или изменение параметров";
      if (!(w.exchanges ?? []).some((e) => e.bill === b.id)) return "Этот закон уже не действует";
      return null;
    }
    case "BUILDING_CREATE": {
      if (!personOk(d.person)) return "Выберите Мастера";
      if (w.buildings?.[d.person!]) return "У Мастера уже есть постройка";
      if (!name || name.length < 3) return "Название постройки: от 3 до 40 символов";
      const pos = buildingPositions(w, PERSONS[d.person!].place, (x, y) => canBuildAt(w, x, y));
      if (d.x === undefined || d.y === undefined || !pos.some(([x, y]) => x === d.x && y === d.y)) return "Выберите свободное место рядом с городом (не дальше 2 клеток)";
      return null;
    }
    case "BUILDING_DESTROY":
      return personOk(d.person) && w.buildings?.[d.person!] ? null : "У Мастера нет постройки";
    case "BUILDING_RENAMING": {
      if (!personOk(d.person) || !w.buildings?.[d.person!]) return "У Мастера нет постройки";
      if (!name || name.length < 3) return "Новое название постройки: от 3 до 40 символов";
      if (w.buildings[d.person!].name === name) return "Постройка уже так называется";
      return null;
    }
    case "PERSON_MOVE": {
      if (!personOk(d.person)) return "Выберите Мастера";
      const q = PERSONS[d.person!], to = d.place2;
      if (to === undefined || !PLACES[to] || to === q.place) return "Выберите другой город";
      if ((w.personMovedAt?.[q.id] ?? -Infinity) + PERSON_MOVE_DELAY > t) return "Мастер недавно переехал: переезжать можно не чаще раза в 2 недели";
      if (w.buildings?.[q.id]) return "Мастер не может бросить свою постройку";
      if (PLACES[q.place].persons.length <= PLACE_MIN_PERSONS) return `В городе должно остаться не меньше ${PLACE_MIN_PERSONS} Мастеров`;
      if (PLACES[to].persons.length >= PLACE_ABSOLUTE_MAX_PERSONS) return `В городе не может жить больше ${PLACE_ABSOLUTE_MAX_PERSONS} Мастеров`;
      return null;
    }
    case "PERSON_ADD_SOCIAL_CONNECTION": {
      if (!personOk(d.person) || !personOk(d.person2) || d.person === d.person2) return "Выберите двух разных Мастеров";
      if (!SOCIAL_TYPES[d.connection ?? ""]) return "Выберите тип связи";
      if (tieBetween(w, d.person!, d.person2!)) return "Эти Мастера уже связаны";
      if (tiesOf(w, d.person!).length >= PERSON_SOCIAL_CONNECTIONS_LIMIT || tiesOf(w, d.person2!).length >= PERSON_SOCIAL_CONNECTIONS_LIMIT)
        return `У Мастера не может быть больше ${PERSON_SOCIAL_CONNECTIONS_LIMIT} связей`;
      return null;
    }
    case "PERSON_REMOVE_SOCIAL_CONNECTION": {
      const tie = personOk(d.person) && personOk(d.person2) ? tieBetween(w, d.person!, d.person2!) : undefined;
      if (!tie) return "Эти Мастера не связаны";
      if (tie.createdAt + PERSON_SOCIAL_CONNECTIONS_MIN_LIVE_TIME > t) return "Связь можно разорвать не раньше, чем через 2 недели после её появления";
      return null;
    }
    case "PERSON_CHRONICLE": return personOk(d.person) ? null : "Выберите Мастера";
    case "EMISSARY_CHRONICLE": return emissariesOf(w).some((e) => e.id === d.emissary) ? null : "Выберите эмиссара";
    case "ROAD_CHANGE": {
      const o = int(value);
      if (o === undefined || !PLACES[o] || o === place) return "Выберите второй город";
      const road = (w.roads ?? []).find((r) => (r.a === place && r.b === o) || (r.a === o && r.b === place));
      if (!road) return "Между этими городами нет дороги";
      const path = planRoad(road.a, road.b, w);
      if (path === null) return "Другого пути между городами нет";
      if (path === road.path) return "Дорога уже идёт самым коротким путём";
      return null;
    }
  }
  return null;
}
/** Text that a law with a chronicle or description needs */
const TEXT_LAWS: Record<string, [number, number, string]> = {
  PLACE_CHRONICLE: [20, 500, "Запись в летописи"], PERSON_CHRONICLE: [20, 500, "Запись в летописи"], EMISSARY_CHRONICLE: [20, 500, "Запись в летописи"],
  PLACE_DESCRIPTION: [20, 1000, "Описание города"],
};
/** Apply an accepted city law; false if it lost its meaning. */
function applyCityLaw(w: W, b: Bill, t: number): boolean {
  const d = b.data ?? {}, p = PLACES[b.place];
  if (cityLawError(w, b.type, b.place, b.value, b.name, d, t)) return false;
  const q = d.person !== undefined ? PERSONS[d.person] : undefined;
  switch (b.type) {
    case "PLACE_RENAMING": {
      const old = p.name, forms = [b.name!, d.forms?.[1] || b.name!, d.forms?.[2] || b.name!];
      (w.placeNames ??= {})[p.id] = { name: b.name!, forms };
      (w.oldNames ??= {})[old] = p.id;
      delete w.oldNames[b.name!];
      refreshCities(w);
      worldEvent(w, t, `Книга Судеб: город ${old} отныне зовётся ${b.name}.`);
      return true;
    }
    case "PLACE_DESCRIPTION": (w.descriptions ??= {})[p.id] = b.text!; refreshCities(w); worldEvent(w, t, `Книга Судеб: у ${p.forms[1]} новое описание.`); return true;
    case "PLACE_CHANGE_RACE":
      (w.placeRace ??= {})[p.id] = b.value!; refreshCities(w);
      worldEvent(w, t, `Книга Судеб: официальным народом ${p.forms[1]} объявлены ${RACE_INFO[b.value!]?.many ?? b.value}.`);
      return true;
    case "PLACE_CHANGE_TAX_SIZE_BORDER": (w.taxBorder ??= {})[p.id] = Number(b.value); return true;
    case "PLACE_RESOURCE_EXCHANGE":
      (w.exchanges ??= []).push({ bill: b.id, a: p.id, b: d.place2!, r1: d.resource1!, r2: d.resource2!, createdAt: t });
      worldEvent(w, t, `Книга Судеб: ${p.name} и ${PLACES[d.place2!].name} договорились: ${RESOURCES[d.resource1!].name} в обмен на ${RESOURCES[d.resource2!].name}.`);
      return true;
    case "PLACE_RESOURCE_CONVERSION": {
      const c = CONVERSIONS[d.conversion!];
      (w.exchanges ??= []).push({ bill: b.id, a: p.id, b: null, r1: c.from, r2: c.to, createdAt: t });
      worldEvent(w, t, `Книга Судеб: ${p.name} платит ${conversionName(d.conversion!)}.`);
      return true;
    }
    case "BILL_DECLINE": w.exchanges = (w.exchanges ?? []).filter((e) => e.bill !== d.bill); worldEvent(w, t, `Книга Судеб отменила закон №${d.bill}.`); return true;
    case "BUILDING_CREATE":
      (w.buildings ??= {})[q!.id] = { name: b.name!, x: d.x!, y: d.y!, createdAt: t, bill: b.id };
      worldEvent(w, t, `Мастер ${q!.name[0]} возводит у ${PLACES[q!.place].forms[1]} постройку «${b.name}».`);
      return true;
    case "BUILDING_DESTROY": {
      const name = w.buildings![q!.id].name;
      delete w.buildings![q!.id];
      worldEvent(w, t, `Постройку «${name}» Мастера ${q!.name[0]} разобрали по решению Книги Судеб.`);
      return true;
    }
    case "BUILDING_RENAMING": {
      const old = w.buildings![q!.id].name;
      w.buildings![q!.id].name = b.name!;
      worldEvent(w, t, `Постройку «${old}» Мастера ${q!.name[0]} теперь называют «${b.name}».`);
      return true;
    }
    case "PERSON_MOVE": {
      const from = q!.place;
      (w.personPlace ??= {})[q!.id] = d.place2!; (w.personMovedAt ??= {})[q!.id] = t;
      refreshCities(w);
      worldEvent(w, t, `Мастер ${q!.name[0]} переезжает из ${PLACES[from].forms[1]} в ${PLACES[d.place2!].name}.`);
      return true;
    }
    case "PERSON_ADD_SOCIAL_CONNECTION":
      (w.social ??= []).push({ a: d.person!, b: d.person2!, type: d.connection as "PARTNER" | "CONCURRENT", createdAt: t });
      worldEvent(w, t, `Мастера ${q!.name[0]} и ${PERSONS[d.person2!].name[0]} теперь ${SOCIAL_TYPES[d.connection!]}.`);
      return true;
    case "PERSON_REMOVE_SOCIAL_CONNECTION":
      w.social = (w.social ?? []).filter((x) => x !== tieBetween(w, d.person!, d.person2!));
      worldEvent(w, t, `Мастера ${q!.name[0]} и ${PERSONS[d.person2!].name[0]} больше не связаны.`);
      return true;
    case "PERSON_CHRONICLE": worldEvent(w, t, `Летопись Мастера ${q!.name[0]}: ${b.text}`); return true;
    case "EMISSARY_CHRONICLE": {
      const e = emissariesOf(w).find((x) => x.id === d.emissary)!;
      worldEvent(w, t, `Летопись эмиссара ${e.name}: ${b.text}`);
      return true;
    }
    case "ROAD_CHANGE": return buildRoad(w, p.id, Number(b.value), t);
  }
  return false;
}

function resolveBill(w: W, b: Bill, t: number) {
  const votes = Object.values(b.votes);
  const yes = votes.filter((v) => v > 0).length, no = votes.length - yes;
  const accepted = yes > 0 && yes / (yes + no) >= MIN_VOTES_PERCENT;
  b.resolvedAt = t;
  const p = PLACES[b.place];
  if (!p) { b.state = "rejected"; b.result = "город исчез с карты"; return; }
  if (!accepted) { b.state = "rejected"; b.result = `«за» ${yes}, «против» ${no}`; return; }
  b.state = "accepted";
  let ok = true;
  if (b.type === "PLACE_CHANGE_MODIFIER") {
    const m = b.value === "NONE" ? null : b.value!;
    if (m && placeInfo(p.id, w).modifierPoints[m] < C.PLACE_TYPE_NECESSARY_BORDER) ok = false;
    else { w.modifier[p.id] = m; worldEvent(w, t, `Книга Судеб: ${p.name} ${m ? `становится городом с особым укладом: «${MODIFIERS[m].name}»` : "живёт без особой специализации"}.`); }
  } else if (b.type === "ROAD_CREATE") ok = buildRoad(w, p.id, Number(b.value), t);
  else if (b.type === "ROAD_DESTROY") ok = removeRoad(w, p.id, Number(b.value), t);
  else if (b.type === "PLACE_CHRONICLE") worldEvent(w, t, `Летопись ${p.forms[1] || p.name}: ${b.text}`);
  else if (b.type === "EXPEDITION") ok = sendExpedition(w, p.id, Number(b.value), b.id, b.text ?? "", b.authorName, t) > 0;
  else if (b.type === "HEX_LEGEND") ok = setHexLegend(w, Number(b.value), b.name, b.text ?? "", b.authorName, t);
  else ok = applyCityLaw(w, b, t);
  if (!ok) { b.state = "rejected"; b.result = "принята, но потеряла смысл: мир изменился"; }
  else b.result = `«за» ${yes}, «против» ${no}`;
}

// ---------- applying actions to the world (server, after the hero is saved) ----------
/** Why an emissary can't start an event now (null if it can). Shared by the request check and by applying it. */
export function eventError(w: W, e: Emissary, type: string, days: number, data: { place?: number; name?: string } = {}): string | null {
  const def = EVENTS[type];
  const clan = clansOf(w)[e.clan];
  if (!def || !clan) return "Неизвестное мероприятие";
  if (!eventDays(type).includes(days)) return `Длительность «${def.name}»: ${eventDays(type).join(", ")} дн.`;
  if (e.events.length >= emissaryAttrs(e).MAXIMUM_SIMULTANEOUSLY_EVENTS) return `Эмиссар ведёт не больше ${SIMULTANEOUS_EMISSARY_EVENTS} мероприятий одновременно`;
  if (e.events.some((x) => x.type === type)) return "Это мероприятие уже идёт";
  if (clan.points < eventPointsCost(type, e)) return `Нужно ${eventPointsCost(type, e)} очков действий`;
  if (e.power < eventPowerCost(type, days, e)) return `Нужно ${eventPowerCost(type, days, e)} влияния эмиссара`;
  const prop = propOfEvent(type);
  if (prop) {
    const cost = levelUpCost(clan, prop);
    if (cost === null) return "Этот параметр гильдии уже достиг максимума";
    if ((clan.exp ?? 0) < cost) return `Нужно ${cost} опыта гильдии (есть ${Math.floor(clan.exp ?? 0)})`;
  }
  if (type === "RELOCATION" && (data.place === undefined || !PLACES[data.place] || data.place === e.place)) return "Выберите другой город";
  if (type === "RENAME" && (!data.name || data.name.length < 3)) return "Новое имя эмиссара: от 3 до 30 символов";
  if (type === "REVOLUTION" && !canParticipateInPvp(e)) return `Нужна сумма способностей эмиссара не меньше ${ATTRIBUTES_FOR_PARTICIPATE_IN_PVP}`;
  if (type === "DARK_RITUALS" && w.protector?.[e.place] !== e.clan) return "Тёмные ритуалы проводят только в городе-протекторате гильдии";
  return null;
}

export function applyPolitics(w: W, a: PoliticsAction, now: number) {
  const clans = clansOf(w);
  if (a.kind === "clan") {
    if (a.op === "create") {
      const id = String(a.id || "");
      if (!/^c[0-9a-z]{4,20}$/.test(id) || clans[id] || !a.leader) return;
      const name = cleanText(a.name, 40), abbr = cleanText(a.abbr, 5);
      if (name.length < 3 || abbr.length < 2) return;
      clans[id] = normClan({ id, name, abbr, createdAt: now, leader: String(a.leader), members: { [String(a.leader)]: cleanText(a.hero, 24) || "?" }, points: INITIAL_POINTS });
      if (RACE_INFO[a.race]) clans[id].memberRace = { [String(a.leader)]: a.race };
      worldEvent(w, now, `Основана гильдия ${clanLabel(clans[id])}.`);
    } else if (a.op === "points") {
      const c = clans[String(a.clanId)];
      if (c) c.points = Math.min(MAXIMUM_POINTS, c.points + Math.max(0, Math.min(10 * TOP_CARD_POINTS_BONUS, Number(a.amount) || 0)));
    } else if (a.op === "join") {
      const c = clans[String(a.clanId)];
      if (c && Object.keys(c.members).length < fightersMaximum(c)) {
        c.members[String(a.member)] = cleanText(a.hero, 24) || "?";
        // joining changes no reputation: the new member weighs nothing until they contribute
        if (RACE_INFO[a.race]) (c.memberRace ??= {})[String(a.member)] = a.race;
      }
    } else if (a.op === "free_quest") {
      const c = clans[String(a.clanId)];
      if (c) c.freeQuests = Math.max(0, (c.freeQuests ?? 0) - 1);
    } else if (a.op === "service") {
      // a guild hero used a counted service (task board, escort, companions support): one token less
      const key = String(a.key);
      if (w.tokens?.[key] !== undefined) w.tokens[key] = Math.max(0, w.tokens[key] - 1);
    } else if (a.op === "leave") {
      const c = clans[String(a.clanId)];
      if (!c) return;
      delete c.members[String(a.member)];
      if (c.leader === a.member) {
        const next = Object.keys(c.members)[0];
        if (next) c.leader = next;
        else {
          delete clans[c.id];
          for (const e of emissariesOf(w).filter((x) => x.clan === c.id)) removeEmissary(w, e, now);
          for (const [p, cl] of Object.entries(w.protector ?? {})) if (cl === c.id) delete w.protector![+p];
          worldEvent(w, now, `Гильдия ${clanLabel(c)} распалась, её эмиссары покинули города.`);
          syncEmissaryEffects(w);
        }
      }
    }
    return;
  }
  if (a.kind === "emissary") {
    const em = emissariesOf(w).find((e) => e.id === Number(a.emissaryId));
    const clan = em ? clans[em.clan] : clans[String(a.clanId)];
    if (!a.op || a.op === "quest") {
      // quest for an emissary: help brings power, harm takes it and wounds (attempt on the emissary);
      // traits change how much (POSITIVE_POWER / NEGATIVE_POWER)
      if (!em) return;
      const attrs = emissaryAttrs(em);
      const amount = Math.abs(Number(a.amount) || baseQuestPower(1));
      if (a.action === "harm") { em.power -= amount * attrs.NEGATIVE_POWER; em.health = Math.max(0, em.health - attrs.DAMAGE_TO_HEALTH / 10); }
      else em.power += amount * attrs.POSITIVE_POWER;
    } else if (a.op === "create") {
      if (!clan || clan.points < PRICE_CREATE_EMISSARY || emissariesOf(w).filter((e) => e.clan === clan.id).length >= emissariesMaximum(clan)) return;
      const place = Number(a.placeId);
      if (!PLACES[place]) return;
      clan.points -= PRICE_CREATE_EMISSARY;
      const abilities: Record<string, number> = {};
      for (const k of Object.keys(ABILITIES)) abilities[k] = 0; // INITIAL_ATTRIBUTE_VALUE
      const traits = generateTraits();
      const maxHealth = emissaryAttrs({ traits }).MAX_HEALTH;
      const e: Emissary = { id: nextId(w), clan: clan.id, name: cleanText(a.name, 30) || "Безымянный", gender: a.gender === "f" ? "f" : "m",
        race: RACE_INFO[a.race] ? a.race : "HUMAN", place, createdAt: now, health: maxHealth, maxHealth, power: expectedPowerPerDay(), abilities, events: [], traits };
      emissariesOf(w).push(e);
      worldEvent(w, now, `Гильдия ${clanLabel(clan)} прислала в ${PLACES[place].name} эмиссара: ${e.name}.`);
    } else if (a.op === "event" && em && clan) {
      const type = String(a.event), days = Math.round(Number(a.days) || EVENTS[type]?.cycle || 1);
      const data = { place: a.placeId === undefined ? undefined : Number(a.placeId), name: a.name ? cleanText(a.name, 30) : undefined };
      if (eventError(w, em, type, days, data)) return;
      clan.points -= eventPointsCost(type, em); em.power -= eventPowerCost(type, days, em);
      const ev: EmissaryEvent = { type, start: now, until: now + days * DAY, raw: rawAbility(em, type) };
      if (type === "RELOCATION") ev.place = data.place;
      if (type === "RENAME") ev.name = data.name;
      const prop = propOfEvent(type);
      if (prop) { ev.level = clanLevel(clan, prop); ev.exp = levelUpCost(clan, prop)!; clan.exp = (clan.exp ?? 0) - ev.exp; }
      em.events.push(ev);
      // counted events give one token ahead so the effect starts at once (BaseCountedEvent.after_create)
      if (EVENTS[type].tokens && !GUILD_WIDE.has(type)) { const k = tokenKeyFor(em, type); (w.tokens ??= {})[k] = (w.tokens[k] || 0) + 1; }
      if (type === "REVOLUTION") worldEvent(w, now, `Эмиссар ${em.name} из гильдии «${clan.name}» пытается установить протекторат над ${PLACES[em.place].forms[2] || PLACES[em.place].name}.`);
      syncEmissaryEffects(w);
    } else if (a.op === "stop" && em) {
      for (const ev of em.events.filter((x) => x.type === a.event)) cancelEvent(w, em, ev);
      syncEmissaryEffects(w);
    }
    return;
  }
  if (a.kind === "bill") {
    const bills = billsOf(w);
    if (a.op === "create") {
      const err = billError(w, a);
      if (err) return;
      const data = cleanBillData(a.data);
      bills.push({ id: nextId(w), type: a.type, place: billPlace(w, a.type, Number(a.placeId), data), value: a.value === undefined ? undefined : String(a.value),
        data: Object.keys(data).length ? data : undefined,
        text: a.text ? cleanText(a.text, TEXT_LAWS[a.type]?.[1] ?? 500) : undefined, name: a.name ? cleanText(a.name, 40) || undefined : undefined, author: String(a.author), authorName: cleanText(a.hero, 24) || "?",
        createdAt: now, endsAt: now + BILL_LIVE_TIME, votes: { [String(a.author)]: 1 }, state: "voting" });
    } else if (a.op === "vote") {
      const b = bills.find((x) => x.id === Number(a.billId));
      if (b && b.state === "voting" && a.voter) b.votes[String(a.voter)] = Number(a.vote) < 0 ? -1 : 1;
    }
  }
}

/** Power from a quest: a guild member's quest in a city also brings power to the guild's emissary there (MODIFIER_EMISSARY). */
export function emissaryShare(w: W, clanId: string | null | undefined, placeId: number | undefined, amount: number) {
  if (!clanId || placeId === undefined) return;
  for (const e of emissariesOf(w)) if (e.clan === clanId && e.place === placeId) e.power += amount * MODIFIER_EMISSARY;
}

// ---------- services of guild events for heroes (engine hooks, see setClanHooks in engine.ts) ----------
type HeroLike = { clanId?: string | null; worldOutbox?: any[] };
/** tokens of a service still free for this hero: world tokens minus the uses already queued in the hero's outbox */
function serviceFree(w: W, h: HeroLike, key: string) {
  const pending = (h.worldOutbox ?? []).filter((a) => a.kind === "clan" && a.op === "service" && a.key === key).length;
  return (w.tokens?.[key] ?? 0) - pending >= 1;
}
function useService(w: W, h: HeroLike, type: string, places: (e: Emissary) => boolean): number | null {
  if (!h.clanId) return null;
  for (const e of emissariesOf(w)) {
    if (e.clan !== h.clanId || !e.events.some((x) => x.type === type) || !places(e)) continue;
    const key = tokenKeyFor(e, type);
    if (!serviceFree(w, h, key)) continue;
    (h.worldOutbox ??= []).push({ kind: "clan", op: "service", key });
    return e.place;
  }
  return null;
}
/** the 10 cities nearest to a city (places_logic.task_board_places), itself included */
export function taskBoardPlaces(placeId: number): number[] {
  const p = PLACES[placeId];
  if (!p) return [];
  return [...PLACES].sort((a, b) => Math.abs(a.x - p.x) + Math.abs(a.y - p.y) - (Math.abs(b.x - p.x) + Math.abs(b.y - p.y)) || a.id - b.id)
    .slice(0, TASK_BOARD_PLACES_NUMBER).map((x) => x.id);
}
export function clanHooks(getWorld: () => WorldState) {
  const w = () => getWorld() as W;
  return {
    /** ActionIdlenessPrototype.find_task_board_place: the idle hero gets a quest at once */
    taskBoard: (h: HeroLike, placeId: number) => useService(w(), h, "TASK_BOARD_UPDATING", (e) => taskBoardPlaces(e.place).includes(placeId)) !== null,
    /** ActionInPlace: companions support heals the companion in the city */
    companionsSupport: (h: HeroLike, placeId: number) => useService(w(), h, "COMPANIONS_SUPPORT", (e) => e.place === placeId) !== null,
    /** ActionMoveTo.try_to_teleport_with_clan: escort to the next city on the way */
    fastTransport: (h: HeroLike, placeId: number) => useService(w(), h, "FAST_TRANSPORTATION", (e) => e.place === placeId) !== null,
    /** card «QuestForEmissary» / free guild quest: is the hero allowed to work for this emissary, and the experience bonus of its traits */
    emissaryQuest: (h: HeroLike, emissaryId: number): { error?: string; expBonus: number } => {
      const e = emissariesOf(w()).find((x) => x.id === emissaryId);
      if (!e) return { error: "Эмиссар не найден", expBonus: 0 };
      if (h.clanId && e.clan !== h.clanId && !canClanParticipateInPvp(w(), h.clanId))
        return { error: `Ваша гильдия пока не может выполнять задания чужих эмиссаров: нужен эмиссар с суммой способностей не меньше ${ATTRIBUTES_FOR_PARTICIPATE_IN_PVP}`, expBonus: 0 };
      return { expBonus: emissaryAttrs(e).EXPERIENCE_BONUS };
    },
  };
}
/** Gifts from guild events waiting for this member (newer than what the hero already took). */
export function giftsFor(w: W, key: string, seen: number) {
  return (w.gifts ?? []).filter((g) => g.member === key && g.id > seen);
}

// ---------- requests from the player (/api/game action "politics"), validated against the current world ----------
export interface PoliticsHero { name: string; level: number; race: string; clanId?: string | null; mode?: string }
const cleanText = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const MIN_LEVEL_CLAN = 10; // adaptation: The Tale asks for a "Братство" card or might; here the card or hero level 10
const MIN_LEVEL_BILL = 5; // adaptation of MINIMUM_BILL_OWNER_AGE / PLACES__TO_ACCESS_VOTING

function billError(w: W, a: PoliticsAction): string | null {
  const data = cleanBillData(a.data);
  const place = billPlace(w, a.type, Number(a.placeId), data);
  if (!BILL_TYPES[a.type] || !PLACES[place]) return "Неизвестный закон или город";
  const active = billsOf(w).filter((b) => b.state === "voting");
  if (active.some((b) => b.author === a.author)) return "У вас уже есть закон на голосовании";
  if (active.filter((b) => b.place === place).length >= PLACE_MAX_BILLS_NUMBER) return "Для этого города уже обсуждается слишком много законов";
  if (a.type === "PLACE_CHANGE_MODIFIER") {
    if (a.value !== "NONE" && !SPECIALIZATIONS.includes(a.value)) return "Неизвестная специализация";
    if (a.value !== "NONE" && placeInfo(place, w).modifierPoints[a.value] < C.PLACE_TYPE_NECESSARY_BORDER)
      return `Город не подходит для этой специализации (нужно ${C.PLACE_TYPE_NECESSARY_BORDER} очков соответствия)`;
  } else if (a.type === "ROAD_CREATE" || a.type === "ROAD_DESTROY") {
    const other = Number(a.value);
    if (!PLACES[other] || other === place) return "Выберите второй город";
    const exists = (w.roads ?? []).some((r) => (r.a === place && r.b === other) || (r.a === other && r.b === place));
    if (a.type === "ROAD_DESTROY" && !exists) return "Между этими городами нет дороги";
  } else if (a.type === "PLACE_CHRONICLE") {
    const n = cleanText(a.text, 500).length;
    if (n < 20) return "Запись в летописи: от 20 до 500 символов";
  } else if (a.type === "EXPEDITION" || a.type === "HEX_LEGEND") {
    // tickets: players ask the world to grow (expedition) or tell the story of a hex (legend)
    const cell = Number(a.value);
    if (!Number.isInteger(cell) || cell < 0 || cell >= MAP_W * MAP_H) return "Выберите землю на карте";
    if (active.some((b) => (b.type === "EXPEDITION" || b.type === "HEX_LEGEND") && Number(b.value) === cell)) return "Об этой земле уже есть заявка в Книге Судеб";
    if (cleanText(a.text, 500).length < 20) return a.type === "EXPEDITION" ? "Опишите цель экспедиции: от 20 до 500 символов" : "Легенда: от 20 до 500 символов";
    if (a.type === "EXPEDITION") { const e = expeditionError(cell, w); if (e) return e; }
    else {
      if (!isKnown(cell, w)) return "Легенду можно сложить только об открытой земле";
      const name = cleanText(a.name, 40);
      if (name && name.length < 3) return "Имя земли: от 3 до 40 символов";
    }
  } else {
    const tl = TEXT_LAWS[a.type];
    if (tl) { const n = cleanText(a.text, tl[1]).length; if (n < tl[0]) return `${tl[2]}: от ${tl[0]} до ${tl[1]} символов`; }
    if (a.type === "BILL_DECLINE" && active.some((b) => b.type === "BILL_DECLINE" && b.data?.bill === data.bill)) return "Отмена этого закона уже обсуждается";
    const err = cityLawError(w, a.type, place, a.value === undefined ? undefined : String(a.value), a.name ? cleanText(a.name, 40) : undefined, data, w.updatedAt);
    if (err) return err;
  }
  return null;
}

/** Validate a player's request and turn it into world actions; may change the hero's guild.
 *  `quest` asks the server to start a free guild quest for the hero (engine startEmissaryQuest). */
export function politicsRequest(w: W, h: PoliticsHero, key: string, body: Record<string, any>, now: number):
  { error?: string; actions?: PoliticsAction[]; quest?: { emissaryId: number; harm: boolean } } {
  const op = String(body.op || "");
  const clans = clansOf(w);
  const myClan = h.clanId ? clans[h.clanId] : undefined;
  const leader = !!myClan && myClan.leader === key;
  const em = body.emissaryId !== undefined ? emissariesOf(w).find((e) => e.id === Number(body.emissaryId)) : undefined;
  switch (op) {
    case "clan_create": {
      if (h.clanId) return { error: "Вы уже состоите в гильдии" };
      if (h.level < MIN_LEVEL_CLAN) return { error: `Основать гильдию можно с ${MIN_LEVEL_CLAN}-го уровня или картой «Братство»` };
      const name = cleanText(body.name, 40), abbr = cleanText(body.abbr, 5);
      if (name.length < 3 || abbr.length < 2) return { error: "Название гильдии: 3–40 символов, сокращение: 2–5" };
      const id = "c" + now.toString(36) + Math.random().toString(36).slice(2, 6);
      h.clanId = id;
      return { actions: [{ kind: "clan", op: "create", id, name, abbr, leader: key, hero: h.name, race: h.race }] };
    }
    case "clan_join": {
      if (h.clanId) return { error: "Вы уже состоите в гильдии" };
      const c = clans[String(body.clanId)];
      if (!c) return { error: "Гильдия не найдена" };
      if (Object.keys(c.members).length >= fightersMaximum(c)) return { error: `В гильдии уже ${fightersMaximum(c)} участников` };
      h.clanId = c.id;
      return { actions: [{ kind: "clan", op: "join", clanId: c.id, member: key, hero: h.name, race: h.race }] };
    }
    case "clan_leave": {
      if (!h.clanId) return { error: "Вы не состоите в гильдии" };
      const id = h.clanId; h.clanId = null;
      return { actions: [{ kind: "clan", op: "leave", clanId: id, member: key }] };
    }
    case "clan_quest": {
      // free guild quest (CURRENCY.FREE_QUESTS): a member takes a quest for an emissary without a card, a few a day per guild
      if (!myClan) return { error: "Вы должны быть членом гильдии, чтобы выполнять задания эмиссаров" };
      if ((myClan.freeQuests ?? 0) < 1) return { error: "Исчерпан лимит свободных заданий гильдии, попробуйте завтра" };
      if (!em) return { error: "Эмиссар не найден" };
      if (em.clan !== myClan.id && !canClanParticipateInPvp(w, myClan.id))
        return { error: `Ваша гильдия пока не может выполнять задания чужих эмиссаров: нужен эмиссар с суммой способностей не меньше ${ATTRIBUTES_FOR_PARTICIPATE_IN_PVP}` };
      if (h.mode === "dead") return { error: "Герой мёртв" };
      return { actions: [{ kind: "clan", op: "free_quest", clanId: myClan.id }], quest: { emissaryId: em.id, harm: body.harm === true || body.action === "harm" } };
    }
    case "emissary_create": {
      if (!leader) return { error: "Только глава гильдии распоряжается эмиссарами" };
      if (myClan!.points < PRICE_CREATE_EMISSARY) return { error: `Нужно ${PRICE_CREATE_EMISSARY} очков действий` };
      if (emissariesOf(w).filter((e) => e.clan === myClan!.id).length >= emissariesMaximum(myClan!)) return { error: `У гильдии может быть не больше ${emissariesMaximum(myClan!)} эмиссаров` };
      const name = cleanText(body.name, 30);
      if (name.length < 3) return { error: "Имя эмиссара: от 3 до 30 символов" };
      if (!PLACES[Number(body.placeId)]) return { error: "Город не найден" };
      return { actions: [{ kind: "emissary", op: "create", clanId: myClan!.id, name, gender: body.gender === "f" ? "f" : "m", race: RACE_INFO[body.race] ? body.race : h.race, placeId: Number(body.placeId) }] };
    }
    case "emissary_event": case "emissary_stop": case "emissary_move": case "emissary_dismiss": case "emissary_rename": {
      if (!leader) return { error: "Только глава гильдии распоряжается эмиссарами" };
      if (!em || em.clan !== myClan!.id) return { error: "Эмиссар не найден" };
      if (op === "emissary_stop") return { actions: [{ kind: "emissary", op: "stop", emissaryId: em.id, event: String(body.event) }] };
      // relocation, dismissal and renaming are events too (RELOCATION, DISMISS, RENAME)
      const type = op === "emissary_move" ? "RELOCATION" : op === "emissary_dismiss" ? "DISMISS" : op === "emissary_rename" ? "RENAME" : String(body.event);
      if (!EVENTS[type]) return { error: "Неизвестное мероприятие" };
      const days = Math.round(Number(body.days) || EVENTS[type].cycle);
      const data = { place: body.placeId === undefined ? undefined : Number(body.placeId), name: body.name ? cleanText(body.name, 30) : undefined };
      const err = eventError(w, em, type, days, data);
      if (err) return { error: err };
      return { actions: [{ kind: "emissary", op: "event", emissaryId: em.id, event: type, days, placeId: data.place, name: data.name }] };
    }
    case "bill_create": {
      if (h.level < MIN_LEVEL_BILL) return { error: `Вносить законы в Книгу Судеб можно с ${MIN_LEVEL_BILL}-го уровня` };
      const a: PoliticsAction = { kind: "bill", op: "create", type: String(body.type), placeId: Number(body.placeId), value: body.value,
        text: body.text, name: body.name, data: body.data, author: key, hero: h.name };
      const err = billError(w, a);
      return err ? { error: err } : { actions: [a] };
    }
    case "case_vote": {
      // a say in an open city event (city_policy.ts); checked again when the world applies it
      const choice = String(body.choice) as CaseOutcome;
      const probe = { cases: (w as any).cases?.map((c: any) => ({ ...c, votes: { ...c.votes } })) };
      const err = voteCase(probe, Number(body.caseId), key, choice, now);
      if (err) return { error: err };
      return { actions: [{ kind: "case", op: "vote", caseId: Number(body.caseId), choice, voter: key } as any] };
    }
    case "bill_vote": {
      const b = billsOf(w).find((x) => x.id === Number(body.billId));
      if (!b || b.state !== "voting") return { error: "Закон уже не обсуждается" };
      return { actions: [{ kind: "bill", op: "vote", billId: b.id, voter: key, vote: Number(body.vote) < 0 ? -1 : 1 }] };
    }
  }
  return { error: "Неизвестное действие" };
}

/** Drop a stale guild from the hero (guild dissolved, or the hero was never added). */
export function syncHeroClan(w: W, h: { clanId?: string | null }, key: string) {
  if (!h.clanId) return;
  const c = clansOf(w)[h.clanId];
  if (!c) { h.clanId = null; return; }
  // the join was refused because the guild filled up meanwhile
  if (!c.members[key] && Object.keys(c.members).length >= fightersMaximum(c)) h.clanId = null;
}
