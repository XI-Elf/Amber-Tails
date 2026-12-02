// Amber Tails — stage 3 of the The Tale port: guilds (clans), emissaries and the Book of Fates (bills).
// Ported from The Tale (https://github.com/the-tale), BSD-3-Clause — see NOTICE.md and docs/THE_TALE_PORT.md:
//   tt_logic/clans/constants.py, tt_logic/emissaries/constants.py (all numbers below),
//   game/emissaries/relations.py (abilities, event types and their costs), game/emissaries/events.py (event effects),
//   game/emissaries/logic.py (damage to emissaries without power), game/bills (bill types, BILL_LIVE_TIME, MIN_VOTES_PERCENT).
// Everything lives in the shared world row (WorldState.clans / emissaries / bills), so no new table is needed.
// Simplifications are marked "adaptation" and listed in docs/THE_TALE_PORT.md.
import { RACE_INFO } from "./setting.js";
import {
  baseQuestPower, buildRoad, expeditionError, isKnown, MODIFIERS, placeInfo, PLACES, removeRoad, sendExpedition, setHexLegend,
  SPECIALIZATIONS, worldEvent, type WorldState,
} from "./world.js";
import { MAP_H, MAP_W } from "./world_data.js";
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
export const TOP_CARD_POINTS_BONUS = Math.trunc(0.1 * PRICE_START_EVENT);
export const INITIAL_FIGHTERS_MAXIMUM = 5;
export const INITIAL_EMISSARY_MAXIMUM = 2;
export const INITIAL_POINTS_GAIN = Math.trunc(PRICE_CREATE_EMISSARY / 21); // per day
export const INITIAL_POINTS = PRICE_CREATE_EMISSARY + PRICE_START_EVENT;
export const MAXIMUM_POINTS = 2 * PRICE_CREATE_EMISSARY;

// ---------- tt_logic/emissaries/constants.py ----------
export const MAXIMUM_HEALTH = 5000;
export const NORMAL_DAMAGE_TO_HEALTH = 1000;
const HEALTH_REGENERATION_MIN = Math.ceil(0.10 * NORMAL_DAMAGE_TO_HEALTH / 24);
const HEALTH_REGENERATION_MAX = Math.ceil(0.35 * NORMAL_DAMAGE_TO_HEALTH / 24);
export const EMISSARY_POWER_REDUCE_FRACTION = Math.pow(0.01, 1 / (4 * 7 * 24));
const ATRIBUTE_MAXIMUM_DELTA = 2500;
const NORMAL_ATTRIBUTE_MAXIMUM = 10000;
const MAXIMUM_ATTRIBUTE_MAXIMUM = NORMAL_ATTRIBUTE_MAXIMUM + ATRIBUTE_MAXIMUM_DELTA;
const ATTRIBUT_INCREMENT_DELTA = Math.ceil(NORMAL_ATTRIBUTE_MAXIMUM / (SIMULTANEOUS_EMISSARY_EVENTS * 365)); // per day of an event
const EVENT_POWER_FRACTION = 0.5;
const MIN_ACTION_POINTS_PER_EVENT = Math.trunc(0.5 * 1000 / 24);
const MAX_ACTION_POINTS_PER_EVENT = Math.trunc(1.5 * 1000 / 24);
const PLACE_EVENT_MIN_EFFECT_POWER = 0.25;
const PLACE_EVENT_MAX_EFFECT_POWER = 1.25;
export const PLACE_LEADERS_NUMBER = 3;
/** politic_power MODIFIER_EMISSARY: share of a guild member's quest power that goes to the guild's emissary in that city */
const MODIFIER_EMISSARY = 0.5;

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

export interface EventDef {
  name: string; leaders: boolean; ap: number; power: number; abilities: string[];
  /** what the event does every hour (description for the UI) */
  desc: (raw: number) => string;
}
/** actual_value: left + ability_power × (right − left), ability_power = raw / MAXIMUM_ATTRIBUTE_MAXIMUM */
const actual = (raw: number, left: number, right: number) => left + (raw / MAXIMUM_ATTRIBUTE_MAXIMUM) * (right - left);
const healthPerHour = (raw: number) => Math.ceil(actual(raw, HEALTH_REGENERATION_MIN, HEALTH_REGENERATION_MAX));
const pointsPerHour = (raw: number) => Math.ceil(actual(raw, MIN_ACTION_POINTS_PER_EVENT, MAX_ACTION_POINTS_PER_EVENT));
const PLACE_EVENTS: Record<string, { attr: string; value: (raw: number) => number; text: (v: number) => string }> = {
  ARTISANS_SUPPORT: { attr: "PRODUCTION",
    value: (raw) => Math.ceil(actual(raw, Math.ceil(PLACE_EVENT_MIN_EFFECT_POWER * C.PLACE_GOODS_BONUS), Math.ceil(PLACE_EVENT_MAX_EFFECT_POWER * C.PLACE_GOODS_BONUS))),
    text: (v) => `Увеличивает производство города на ${v}.` },
  PUBLIC_OPINION_MANAGEMENT: { attr: "STABILITY",
    value: (raw) => Math.round(actual(raw, PLACE_EVENT_MIN_EFFECT_POWER * C.PLACE_STABILITY_UNIT, PLACE_EVENT_MAX_EFFECT_POWER * C.PLACE_STABILITY_UNIT) * 1e4) / 1e4,
    text: (v) => `Увеличивает стабильность города на ${(v * 100).toFixed(2)}%.` },
  PATRONAGE: { attr: "CULTURE",
    value: (raw) => Math.round(actual(raw, PLACE_EVENT_MIN_EFFECT_POWER * C.PLACE_CULTURE_FROM_BEST_PERSON, PLACE_EVENT_MAX_EFFECT_POWER * C.PLACE_CULTURE_FROM_BEST_PERSON) * 1e4) / 1e4,
    text: (v) => `Увеличивает культуру города на ${(v * 100).toFixed(2)}%.` },
};
/** game/emissaries/relations.py EVENT_TYPE: the events that work here (others need clan levels or currencies not ported yet) */
export const EVENTS: Record<string, EventDef> = {
  REST: { name: "Отдых", leaders: false, ap: 1.0, power: 1.0, abilities: ["TECHNOLOGIES", "COVERT_OPERATIONS"],
    desc: (raw) => `Восстанавливает эмиссару ${healthPerHour(raw)} здоровья каждый час.` },
  RESERVES_SEARCH: { name: "Поиск резервов", leaders: false, ap: 0.5, power: 1.5, abilities: ["ECONOMY", "TECHNOLOGIES"],
    desc: (raw) => `Приносит гильдии дополнительно ${pointsPerHour(raw)} очков действий каждый час.` },
  ARTISANS_SUPPORT: { name: "Поддержка ремесленников", leaders: true, ap: 1.5, power: 1.5, abilities: ["ECONOMY", "TECHNOLOGIES"],
    desc: (raw) => PLACE_EVENTS.ARTISANS_SUPPORT.text(PLACE_EVENTS.ARTISANS_SUPPORT.value(raw)) },
  PUBLIC_OPINION_MANAGEMENT: { name: "Управление общественным мнением", leaders: true, ap: 2.0, power: 2.0, abilities: ["SOCIOLOGY", "POLITICAL_SCIENCE"],
    desc: (raw) => PLACE_EVENTS.PUBLIC_OPINION_MANAGEMENT.text(PLACE_EVENTS.PUBLIC_OPINION_MANAGEMENT.value(raw)) },
  PATRONAGE: { name: "Меценатство", leaders: true, ap: 1.0, power: 1.0, abilities: ["ECONOMY", "CULTURAL_SCIENCE"],
    desc: (raw) => PLACE_EVENTS.PATRONAGE.text(PLACE_EVENTS.PATRONAGE.value(raw)) },
};

export const BILL_TYPES: Record<string, string> = {
  PLACE_CHANGE_MODIFIER: "изменить специализацию города",
  ROAD_CREATE: "проложить дорогу",
  ROAD_DESTROY: "разрушить дорогу",
  PLACE_CHRONICLE: "запись в летописи о городе",
  EXPEDITION: "снарядить экспедицию в неизведанное",
  HEX_LEGEND: "дать земле имя и легенду",
};

// ---------- state ----------
export interface Clan {
  id: string; name: string; abbr: string; createdAt: number;
  /** member key of the leader (a hash of the player's account, never the account id itself) */
  leader: string;
  /** member key -> hero name */
  members: Record<string, string>;
  /** action points (The Tale CURRENCY.ACTION_POINTS) */
  points: number;
}
export interface EmissaryEvent { type: string; start: number; until: number; raw: number }
export interface Emissary {
  id: number; clan: string; name: string; gender: "m" | "f"; race: string; place: number; createdAt: number;
  health: number; maxHealth: number; power: number; abilities: Record<string, number>; events: EmissaryEvent[];
}
export interface Bill {
  id: number; type: string; place: number; value?: string; text?: string; name?: string;
  author: string; authorName: string; createdAt: number; endsAt: number;
  votes: Record<string, 1 | -1>; state: "voting" | "accepted" | "rejected"; resolvedAt?: number; result?: string;
}
export interface PoliticsState { clans?: Record<string, Clan>; emissaries?: Emissary[]; bills?: Bill[]; nextId?: number }

/** Actions for the shared world that come from heroes (engine cards) or from the /api/game "politics" request. */
export type PoliticsAction = { kind: "clan" | "emissary" | "bill"; op?: string; [k: string]: any };

type W = WorldState & PoliticsState;
const nextId = (w: W) => (w.nextId = (w.nextId ?? 1) + 1) - 1;
export const clansOf = (w: W) => (w.clans ??= {});
export const emissariesOf = (w: W) => (w.emissaries ??= []);
export const billsOf = (w: W) => (w.bills ??= []);
export const clanLabel = (c: Clan) => `[${c.abbr}] ${c.name}`;

/** Place rating among emissaries by power (The Tale place_rating_position < PLACE_LEADERS_NUMBER). */
export function isPlaceLeader(w: W, e: Emissary) {
  const here = emissariesOf(w).filter((x) => x.place === e.place).sort((a, b) => b.power - a.power || a.id - b.id);
  return here.findIndex((x) => x.id === e.id) < PLACE_LEADERS_NUMBER;
}
const rawAbility = (e: Emissary, type: string) => {
  const ab = EVENTS[type].abilities;
  return Math.ceil(ab.reduce((s, a) => s + (e.abilities[a] || 0), 0) / ab.length);
};
/** Action points to start an event (action_points_cost; trait modifiers are not ported). */
export const eventPointsCost = (type: string) => Math.ceil(PRICE_START_EVENT * EVENTS[type].ap);
/** Emissary power per day of an event. Adaptation: The Tale's expected_power_per_day assumes 5 active guild members
 *  with premium card speed; here it is the power of one level-5 quest, so a small guild can keep events running. */
export const eventPowerCost = (type: string, days: number) => Math.ceil(baseQuestPower(5) * EVENTS[type].power * EVENT_POWER_FRACTION) * days;

// ---------- hourly step (called from syncWorld) ----------
export function politicsHour(w: W, t: number) {
  for (const c of Object.values(clansOf(w))) c.points = Math.min(MAXIMUM_POINTS, c.points + INITIAL_POINTS_GAIN / 24);
  const ems = emissariesOf(w);
  for (const e of ems) {
    e.power *= EMISSARY_POWER_REDUCE_FRACTION;
    e.events = e.events.filter((ev) => ev.until > t);
    for (const ev of e.events) {
      // abilities used by an event grow by ATTRIBUT_INCREMENT_DELTA a day (up to the normal maximum)
      for (const a of EVENTS[ev.type]?.abilities ?? []) e.abilities[a] = Math.min(NORMAL_ATTRIBUTE_MAXIMUM, (e.abilities[a] || 0) + ATTRIBUT_INCREMENT_DELTA / 24);
      if (ev.type === "REST") e.health = Math.min(e.maxHealth, e.health + healthPerHour(ev.raw));
      const clan = clansOf(w)[e.clan];
      if (ev.type === "RESERVES_SEARCH" && clan) clan.points = Math.min(MAXIMUM_POINTS, clan.points + pointsPerHour(ev.raw));
    }
  }
  // once a day: emissaries without power get hurt (logic.damage_emissaries), dead ones leave the game
  if (Math.floor(t / HOUR) % 24 === 0) {
    for (const e of ems) if (e.power <= 0) e.health = Math.max(0, e.health - NORMAL_DAMAGE_TO_HEALTH);
    for (const e of ems.filter((x) => x.health <= 0)) {
      const c = clansOf(w)[e.clan];
      worldEvent(w, t, `Эмиссар ${e.name}${c ? ` гильдии ${clanLabel(c)}` : ""} погиб в ${PLACES[e.place].forms[2] || PLACES[e.place].name}: без поддержки горожан он не пережил покушений.`);
    }
    w.emissaries = ems.filter((x) => x.health > 0);
  }
  syncEmissaryEffects(w);
  for (const b of billsOf(w)) if (b.state === "voting" && b.endsAt <= t) resolveBill(w, b, t);
  // keep the book short: resolved bills stay visible for 30 days
  w.bills = billsOf(w).filter((b) => b.state === "voting" || (b.resolvedAt ?? 0) > t - 30 * DAY).slice(-60);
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
      w.effects.push({ place: e.place, attr: pe.attr, value: pe.value(ev.raw), until: ev.until,
        name: `эмиссар [${clan?.abbr ?? "?"}] ${e.name}`, em: e.id } as any);
    }
  }
}

function resolveBill(w: W, b: Bill, t: number) {
  const votes = Object.values(b.votes);
  const yes = votes.filter((v) => v > 0).length, no = votes.length - yes;
  const accepted = yes > 0 && yes / (yes + no) >= MIN_VOTES_PERCENT;
  b.resolvedAt = t;
  const p = PLACES[b.place];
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
  if (!ok) { b.state = "rejected"; b.result = "принята, но потеряла смысл: мир изменился"; }
  else b.result = `«за» ${yes}, «против» ${no}`;
}

// ---------- applying actions to the world (server, after the hero is saved) ----------
export function applyPolitics(w: W, a: PoliticsAction, now: number) {
  const clans = clansOf(w);
  if (a.kind === "clan") {
    if (a.op === "create") {
      const id = String(a.id || "");
      if (!/^c[0-9a-z]{4,20}$/.test(id) || clans[id] || !a.leader) return;
      const name = cleanText(a.name, 40), abbr = cleanText(a.abbr, 5);
      if (name.length < 3 || abbr.length < 2) return;
      clans[id] = { id, name, abbr, createdAt: now, leader: String(a.leader), members: { [String(a.leader)]: cleanText(a.hero, 24) || "?" }, points: INITIAL_POINTS };
      worldEvent(w, now, `Основана гильдия ${clanLabel(clans[id])}.`);
    } else if (a.op === "points") {
      const c = clans[String(a.clanId)];
      if (c) c.points = Math.min(MAXIMUM_POINTS, c.points + Math.max(0, Math.min(10 * TOP_CARD_POINTS_BONUS, Number(a.amount) || 0)));
    } else if (a.op === "join") {
      const c = clans[String(a.clanId)];
      if (c && Object.keys(c.members).length < INITIAL_FIGHTERS_MAXIMUM) c.members[String(a.member)] = cleanText(a.hero, 24) || "?";
    } else if (a.op === "leave") {
      const c = clans[String(a.clanId)];
      if (!c) return;
      delete c.members[String(a.member)];
      if (c.leader === a.member) {
        const next = Object.keys(c.members)[0];
        if (next) c.leader = next;
        else {
          delete clans[c.id];
          w.emissaries = emissariesOf(w).filter((e) => e.clan !== c.id);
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
      // quest for an emissary: help brings power, harm takes it and wounds (attempt on the emissary)
      if (!em) return;
      const amount = Math.abs(Number(a.amount) || baseQuestPower(1));
      if (a.action === "harm") { em.power -= amount; em.health = Math.max(0, em.health - NORMAL_DAMAGE_TO_HEALTH / 10); }
      else em.power += amount;
    } else if (a.op === "create") {
      if (!clan || clan.points < PRICE_CREATE_EMISSARY || emissariesOf(w).filter((e) => e.clan === clan.id).length >= INITIAL_EMISSARY_MAXIMUM) return;
      const place = Number(a.placeId);
      if (!PLACES[place]) return;
      clan.points -= PRICE_CREATE_EMISSARY;
      const abilities: Record<string, number> = {};
      // adaptation: The Tale rolls traits; here each ability starts at a random value up to ATRIBUTE_MAXIMUM_DELTA
      for (const k of Object.keys(ABILITIES)) abilities[k] = Math.floor(Math.random() * ATRIBUTE_MAXIMUM_DELTA);
      const e: Emissary = { id: nextId(w), clan: clan.id, name: cleanText(a.name, 30) || "Безымянный", gender: a.gender === "f" ? "f" : "m",
        race: RACE_INFO[a.race] ? a.race : "HUMAN", place, createdAt: now, health: MAXIMUM_HEALTH, maxHealth: MAXIMUM_HEALTH, power: 0, abilities, events: [] };
      emissariesOf(w).push(e);
      worldEvent(w, now, `Гильдия ${clanLabel(clan)} прислала в ${PLACES[place].name} эмиссара: ${e.name}.`);
    } else if (a.op === "event" && em && clan) {
      const type = String(a.event), days = Math.max(1, Math.min(MAX_EVENT_LENGTH, Math.round(Number(a.days) || 1)));
      if (!EVENTS[type] || em.events.length >= SIMULTANEOUS_EMISSARY_EVENTS || em.events.some((x) => x.type === type)) return;
      const ap = eventPointsCost(type), pw = eventPowerCost(type, days);
      if (clan.points < ap || em.power < pw) return;
      clan.points -= ap; em.power -= pw;
      em.events.push({ type, start: now, until: now + days * DAY, raw: rawAbility(em, type) });
      syncEmissaryEffects(w);
    } else if (a.op === "stop" && em) {
      em.events = em.events.filter((x) => x.type !== a.event);
      syncEmissaryEffects(w);
    } else if (a.op === "move" && em && clan) {
      const place = Number(a.placeId);
      if (!PLACES[place] || place === em.place || clan.points < PRICE_MOVE_EMISSARY) return;
      clan.points -= PRICE_MOVE_EMISSARY;
      em.place = place; em.events = []; em.power = 0;
      worldEvent(w, now, `Эмиссар ${em.name} гильдии ${clanLabel(clan)} перебрался в ${PLACES[place].name}.`);
      syncEmissaryEffects(w);
    } else if (a.op === "dismiss" && em && clan) {
      if (clan.points < PRICE_DISMISS_EMISSARY) return;
      clan.points -= PRICE_DISMISS_EMISSARY;
      w.emissaries = emissariesOf(w).filter((e) => e.id !== em.id);
      worldEvent(w, now, `Гильдия ${clanLabel(clan)} отозвала эмиссара ${em.name}.`);
      syncEmissaryEffects(w);
    }
    return;
  }
  if (a.kind === "bill") {
    const bills = billsOf(w);
    if (a.op === "create") {
      const err = billError(w, a);
      if (err) return;
      bills.push({ id: nextId(w), type: a.type, place: Number(a.placeId), value: a.value === undefined ? undefined : String(a.value),
        text: a.text ? cleanText(a.text, 500) : undefined, name: a.name ? cleanText(a.name, 40) || undefined : undefined, author: String(a.author), authorName: cleanText(a.hero, 24) || "?",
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

// ---------- requests from the player (/api/game action "politics"), validated against the current world ----------
export interface PoliticsHero { name: string; level: number; race: string; clanId?: string | null; mode?: string }
const cleanText = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const MIN_LEVEL_CLAN = 10; // adaptation: The Tale asks for a "Братство" card or might; here the card or hero level 10
const MIN_LEVEL_BILL = 5; // adaptation of MINIMUM_BILL_OWNER_AGE / PLACES__TO_ACCESS_VOTING

function billError(w: W, a: PoliticsAction): string | null {
  const place = Number(a.placeId);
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
  }
  return null;
}

/** Validate a player's request and turn it into world actions; may change the hero's guild. */
export function politicsRequest(w: W, h: PoliticsHero, key: string, body: Record<string, any>, now: number): { error?: string; actions?: PoliticsAction[] } {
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
      return { actions: [{ kind: "clan", op: "create", id, name, abbr, leader: key, hero: h.name }] };
    }
    case "clan_join": {
      if (h.clanId) return { error: "Вы уже состоите в гильдии" };
      const c = clans[String(body.clanId)];
      if (!c) return { error: "Гильдия не найдена" };
      if (Object.keys(c.members).length >= INITIAL_FIGHTERS_MAXIMUM) return { error: `В гильдии уже ${INITIAL_FIGHTERS_MAXIMUM} участников` };
      h.clanId = c.id;
      return { actions: [{ kind: "clan", op: "join", clanId: c.id, member: key, hero: h.name }] };
    }
    case "clan_leave": {
      if (!h.clanId) return { error: "Вы не состоите в гильдии" };
      const id = h.clanId; h.clanId = null;
      return { actions: [{ kind: "clan", op: "leave", clanId: id, member: key }] };
    }
    case "emissary_create": {
      if (!leader) return { error: "Только глава гильдии распоряжается эмиссарами" };
      if (myClan!.points < PRICE_CREATE_EMISSARY) return { error: `Нужно ${PRICE_CREATE_EMISSARY} очков действий` };
      if (emissariesOf(w).filter((e) => e.clan === myClan!.id).length >= INITIAL_EMISSARY_MAXIMUM) return { error: `У гильдии может быть не больше ${INITIAL_EMISSARY_MAXIMUM} эмиссаров` };
      const name = cleanText(body.name, 30);
      if (name.length < 3) return { error: "Имя эмиссара: от 3 до 30 символов" };
      if (!PLACES[Number(body.placeId)]) return { error: "Город не найден" };
      return { actions: [{ kind: "emissary", op: "create", clanId: myClan!.id, name, gender: body.gender === "f" ? "f" : "m", race: RACE_INFO[body.race] ? body.race : h.race, placeId: Number(body.placeId) }] };
    }
    case "emissary_event": case "emissary_stop": case "emissary_move": case "emissary_dismiss": {
      if (!leader) return { error: "Только глава гильдии распоряжается эмиссарами" };
      if (!em || em.clan !== myClan!.id) return { error: "Эмиссар не найден" };
      if (op === "emissary_event") {
        const type = String(body.event), days = Math.max(1, Math.min(MAX_EVENT_LENGTH, Math.round(Number(body.days) || 1)));
        if (!EVENTS[type]) return { error: "Неизвестное мероприятие" };
        if (em.events.length >= SIMULTANEOUS_EMISSARY_EVENTS) return { error: `Эмиссар ведёт не больше ${SIMULTANEOUS_EMISSARY_EVENTS} мероприятий одновременно` };
        if (em.events.some((x) => x.type === type)) return { error: "Это мероприятие уже идёт" };
        if (myClan!.points < eventPointsCost(type)) return { error: `Нужно ${eventPointsCost(type)} очков действий` };
        if (em.power < eventPowerCost(type, days)) return { error: `Нужно ${eventPowerCost(type, days)} влияния эмиссара` };
        return { actions: [{ kind: "emissary", op: "event", emissaryId: em.id, event: type, days }] };
      }
      if (op === "emissary_stop") return { actions: [{ kind: "emissary", op: "stop", emissaryId: em.id, event: String(body.event) }] };
      if (op === "emissary_move") {
        if (!PLACES[Number(body.placeId)] || Number(body.placeId) === em.place) return { error: "Выберите другой город" };
        if (myClan!.points < PRICE_MOVE_EMISSARY) return { error: `Нужно ${PRICE_MOVE_EMISSARY} очков действий` };
        return { actions: [{ kind: "emissary", op: "move", emissaryId: em.id, placeId: Number(body.placeId) }] };
      }
      if (myClan!.points < PRICE_DISMISS_EMISSARY) return { error: `Нужно ${PRICE_DISMISS_EMISSARY} очков действий` };
      return { actions: [{ kind: "emissary", op: "dismiss", emissaryId: em.id }] };
    }
    case "bill_create": {
      if (h.level < MIN_LEVEL_BILL) return { error: `Вносить законы в Книгу Судеб можно с ${MIN_LEVEL_BILL}-го уровня` };
      const a: PoliticsAction = { kind: "bill", op: "create", type: String(body.type), placeId: Number(body.placeId), value: body.value,
        text: body.text, name: body.name, author: key, hero: h.name };
      const err = billError(w, a);
      return err ? { error: err } : { actions: [a] };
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
  if (!c.members[key] && Object.keys(c.members).length >= INITIAL_FIGHTERS_MAXIMUM) h.clanId = null;
}
