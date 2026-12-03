// Guilds, emissaries and the Book of Fates (stage 3): run with `npm test`. Plain assertions, no framework.
import {
  ATTRIBUTES_FOR_PARTICIPATE_IN_PVP, CLAN_PROPERTIES, EVENTS, INITIAL_FIGHTERS_MAXIMUM, INITIAL_POINTS, PRICE_CREATE_EMISSARY, TRAITS,
  clanHooks, emissaryAttrs, eventDays, eventPointsCost, eventPowerCost, expectedPowerPerDay, fightersMaximum, freeQuestsMaximum, generateTraits,
  giftsFor, isPlaceLeader, politicsRequest, protectoratBonus, syncHeroClan, type PoliticsAction,
} from "../api/_lib/politics.js";
import { newHero, receiveGuildGift, setClanHooks, startEmissaryQuest, step, TICK_SEC, MAX_ENERGY } from "../api/_lib/engine.js";
import { applyWorldAction, getWorld, initialWorld, placeInfo, PLACES, setWorld, syncWorld, type WorldState } from "../api/_lib/world.js";

let failed = 0, passed = 0;
function check(name: string, ok: boolean, info = "") {
  if (ok) passed++; else { failed++; console.error(`✗ ${name} ${info}`); }
}
const HOUR = 3600_000, DAY = 24 * HOUR;
let now = 1_800_000_000_000 - (1_800_000_000_000 % DAY);
const w: WorldState = initialWorld(now);
setWorld(w);
const apply = (acts?: PoliticsAction[]) => { for (const a of acts ?? []) applyWorldAction(w, a as any, now); };
const hours = (n: number) => { now += n * HOUR; syncWorld(w, now); };
const ask = (h: any, key: string, body: Record<string, any>) => { const r = politicsRequest(w, h, key, body, now); apply(r.actions); return r; };

// guilds
const lead = { name: "Глава", level: 12, race: "HUMAN", clanId: null as string | null };
const low = { name: "Новичок", level: 3, race: "ELF", clanId: null as string | null };
check("low level can't found a guild", !!ask(low, "k-low", { op: "clan_create", name: "Ранние", abbr: "РН" }).error);
check("guild founded", !ask(lead, "k-lead", { op: "clan_create", name: "Янтарные Стражи", abbr: "ЯС" }).error && !!lead.clanId);
const clan = () => w.clans![lead.clanId!];
check("founder is leader and member", clan().leader === "k-lead" && clan().members["k-lead"] === "Глава" && clan().points === INITIAL_POINTS);
check("join", !ask(low, "k-low", { op: "clan_join", clanId: lead.clanId }).error && low.clanId === lead.clanId && Object.keys(clan().members).length === 2);
for (let i = 0; i < INITIAL_FIGHTERS_MAXIMUM - 2; i++) ask({ name: "Х" + i, level: 1, race: "HUMAN", clanId: null }, "k" + i, { op: "clan_join", clanId: lead.clanId });
check("guild size limit", !!ask({ name: "Лишний", level: 1, race: "HUMAN", clanId: null }, "k-x", { op: "clan_join", clanId: lead.clanId }).error);
check("only the leader hires emissaries", !!ask(low, "k-low", { op: "emissary_create", name: "Тень", placeId: 0 }).error);

// emissaries
check("hire an emissary", !ask(lead, "k-lead", { op: "emissary_create", name: "Ловкий Финн", gender: "m", placeId: 0 }).error && w.emissaries!.length === 1);
const em = () => w.emissaries![0];
check("hiring costs points", Math.round(clan().points) === INITIAL_POINTS - PRICE_CREATE_EMISSARY);
check("alone in a city = leader", isPlaceLeader(w, em()));
check("new emissary: 3+2 traits on different attributes", em().traits!.length === 5 && new Set(em().traits!.map((t) => TRAITS[t].attr)).size === 5
  && em().traits!.filter((t) => TRAITS[t].positive).length === 3);
check("starts with a day of power and zero abilities", em().power === expectedPowerPerDay() && Object.values(em().abilities).every((v) => v === 0));
check("max health from traits", em().maxHealth === emissaryAttrs(em()).MAX_HEALTH && em().health === em().maxHealth);
check("event needs power", !!ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "PATRONAGE", days: 30 }).error);
// a member's quest in the emissary's city brings it half the power
em().traits = ["MAX_HEALTH__POSITIVE", "DAMAGE__POSITIVE", "CLAN_EXPERIENCE__POSITIVE", "MAX_HEALTH__NEGATIVE", "EXPERIENCE__NEGATIVE"]; // neutral power traits
em().power = 0;
applyWorldAction(w, { kind: "power", placeId: 0, amount: 1000, clanId: lead.clanId }, now);
check("quest power shared with the emissary", Math.round(em().power) === 500, String(em().power));
applyWorldAction(w, { kind: "emissary", op: "quest", emissaryId: em().id, action: "help", amount: 2000 } as any, now);
check("emissary quest brings power", Math.round(em().power) === 2500);
em().traits = [...em().traits!.slice(0, 4), "POSITIVE_POWER__POSITIVE"];
applyWorldAction(w, { kind: "emissary", op: "quest", emissaryId: em().id, action: "help", amount: 100 } as any, now);
check("«располагающий» brings 1.5× power", Math.round(em().power) === 2650, String(em().power));
em().power = 2500;
const prod0 = placeInfo(0, w).attrs.CULTURE;
check("start a city event", !ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "PATRONAGE", days: 3 }).error && em().events.length === 1);
check("event costs points and power", Math.round(em().power) === 2500 - eventPowerCost("PATRONAGE", 3, em()) && eventPointsCost("PATRONAGE") === 1000);
check("thrifty trait lowers the price", eventPointsCost("PATRONAGE", { ...em(), traits: ["AP_ECONOMY__POSITIVE"] } as any) === 850);
check("leader's event raises culture", placeInfo(0, w).attrs.CULTURE > prod0, `${prod0} -> ${placeInfo(0, w).attrs.CULTURE}`);
check("same event twice is refused", !!ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "PATRONAGE", days: 3 }).error);
hours(24);
check("event effect stays while running", placeInfo(0, w).effects.some((e) => e.name.includes("Ловкий Финн")));
hours(3 * 24);
check("event ends", em().events.length === 0 && !placeInfo(0, w).effects.some((e) => e.name.includes("Ловкий Финн")));
check("guild points grow", clan().points > INITIAL_POINTS - PRICE_CREATE_EMISSARY - 1000);
check("power fades", em().power < 2500 - eventPowerCost("PATRONAGE", 3, em()));
check("used abilities grew", em().abilities.ECONOMY > 0 && em().abilities.CULTURAL_SCIENCE > 0 && em().abilities.WARFARE === 0);
check("running events brought guild experience", (clan().exp ?? 0) > 2900, String(clan().exp));

// ---- guild levels: «Работа с кадрами» spends experience and adds a member slot when it ends
em().power = 100_000; clan().points = 30_000;
check("level-up needs experience", !!ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "LEVEL_UP_FIGHTERS_MAXIMUM", days: 1 }).error);
clan().exp = 20_000;
check("level-up lasts exactly 1 day", eventDays("LEVEL_UP_FIGHTERS_MAXIMUM").join() === "1"
  && !!ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "LEVEL_UP_FIGHTERS_MAXIMUM", days: 3 }).error);
check("start level-up", !ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "LEVEL_UP_FIGHTERS_MAXIMUM", days: 1 }).error);
check("experience is reserved", Math.round(clan().exp!) === 20_000 - CLAN_PROPERTIES.FIGHTERS_MAXIMUM.experience[0]);
hours(25);
check("fighters maximum +1", fightersMaximum(clan()) === INITIAL_FIGHTERS_MAXIMUM + 1, String(fightersMaximum(clan())));
check("a 6th member can join now", !ask({ name: "Шестой", level: 1, race: "HUMAN", clanId: null }, "k-6", { op: "clan_join", clanId: lead.clanId }).error);
clan().exp = 40_000;
ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "LEVEL_UP_FREE_QUESTS_MAXIMUM", days: 1 });
const expAfterStart = clan().exp!;
ask(lead, "k-lead", { op: "emissary_stop", emissaryId: em().id, event: "LEVEL_UP_FREE_QUESTS_MAXIMUM" });
check("cancelled level-up gives experience back", Math.round(clan().exp! - expAfterStart) === CLAN_PROPERTIES.FREE_QUESTS_MAXIMUM.experience[0]);

// ---- training and reserves
const exp0 = clan().exp!;
ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "TRAINING", days: 1 });
hours(2);
check("training brings experience", clan().exp! - exp0 > 2 * 21, String(clan().exp! - exp0));
ask(lead, "k-lead", { op: "emissary_stop", emissaryId: em().id, event: "TRAINING" });

// ---- free guild quests
const member = { name: "Боец", level: 3, race: "HUMAN", clanId: lead.clanId, mode: "town" };
clan().members["k-member"] = "Боец";
clan().freeQuests = freeQuestsMaximum(clan());
let fq = politicsRequest(w, member, "k-member", { op: "clan_quest", emissaryId: em().id }, now);
check("free guild quest", !fq.error && fq.quest?.emissaryId === em().id);
apply(fq.actions); apply(politicsRequest(w, member, "k-member", { op: "clan_quest", emissaryId: em().id }, now).actions);
check("free quests run out", !!politicsRequest(w, member, "k-member", { op: "clan_quest", emissaryId: em().id }, now).error && clan().freeQuests === 0);
hours(24);
check("free quests reset daily", clan().freeQuests === freeQuestsMaximum(clan()));

// ---- counted services: task board, escort, companions support
const hooks = clanHooks(getWorld);
const hero: any = { clanId: lead.clanId, worldOutbox: [] };
check("no service without the event", !hooks.taskBoard(hero, 0));
ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "TASK_BOARD_UPDATING", days: 1 });
check("task board works at once (token ahead)", hooks.taskBoard(hero, 0) && hero.worldOutbox.length === 1);
check("a used token is not used twice before saving", !hooks.taskBoard(hero, 0));
apply(hero.worldOutbox); hero.worldOutbox = [];
hours(12);
check("tokens accumulate during the day", hooks.taskBoard(hero, 0));
check("another guild's hero gets nothing", !hooks.taskBoard({ clanId: "cother", worldOutbox: [] } as any, 0));
check("pvp: a weak guild can't quest for others", !!hooks.emissaryQuest({ clanId: "cother" } as any, em().id).error);
check("own emissary is fine", !hooks.emissaryQuest(hero, em().id).error);

// ---- the engine uses the services through hooks
setClanHooks(hooks as any);
const eh = newHero("Гильдиец", "m", now);
eh.clanId = lead.clanId; eh.placeId = 0; eh.mode = "town"; eh.modeTicks = 1; eh.quest = null;
for (let i = 0; i < 3 && !eh.quest; i++) step(eh, now + i * TICK_SEC * 1000);
check("engine: task board gives a quest at once", !!eh.quest && (eh.worldOutbox ?? []).some((a: any) => a.op === "service"));
check("engine: emissary quest", startEmissaryQuest(eh, now, em().id, false) === null && eh.quest?.target?.emissaryId === em().id);
const cards0 = eh.cards.length;
eh.energy = 0;
receiveGuildGift(eh, "ritual", "Финн [ЯС]", now);
check("engine: dark gift restores energy and gives a card", eh.energy === MAX_ENERGY && eh.cards.length === cards0 + 1);
setClanHooks(null);

// ---- revolution and protectorate
const revErr = ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "REVOLUTION", days: 7 }).error;
check("revolution needs strong abilities", !!revErr);
for (const k of Object.keys(em().abilities)) em().abilities[k] = ATTRIBUTES_FOR_PARTICIPATE_IN_PVP / 4;
check("dark rituals need a protectorate", !!ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "DARK_RITUALS", days: 1 }).error);
em().events = []; em().power = 100_000; clan().points = 30_000;
check("start revolution", !ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "REVOLUTION", days: 7 }).error);
hours(7 * 24 + 1);
check("protectorate established", w.protector?.[0] === lead.clanId);
check("protectorate bonus", protectoratBonus(w, em()) === 0.5);
em().power = 100_000; clan().points = 30_000;
check("dark rituals in the protectorate", !ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "DARK_RITUALS", days: 3 }).error);
check("glory of the keepers", !ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "GLORY_OF_THE_KEEPERS", days: 3 }).error);
hours(48);
const gifts = Object.keys(clan().members).flatMap((m) => giftsFor(w, m, 0));
check("gifts for members", gifts.length >= 2 && gifts.some((g) => g.kind === "ritual") && gifts.every((g) => clan().members[g.member]), String(gifts.length));
check("gifts after a seen id are skipped", giftsFor(w, gifts[0].member, gifts[0].id).every((g) => g.id > gifts[0].id));
check("not more than one gift per member in 12 hours", Object.values(clan().members).length > 0
  && Object.keys(clan().members).every((m) => { const ts = (w.gifts ?? []).filter((g) => g.member === m).map((g) => g.t).sort(); return ts.every((t, i) => i === 0 || t - ts[i - 1] >= 12 * HOUR); }));
em().events = [];

// ---- relocation and renaming are events
em().power = 100_000; clan().points = 30_000;
check("rename", !ask(lead, "k-lead", { op: "emissary_rename", emissaryId: em().id, name: "Тихий Финн" }).error);
check("relocation", !ask(lead, "k-lead", { op: "emissary_move", emissaryId: em().id, placeId: 1 }).error && em().place === 0);
hours(2 * 24 + 1);
check("renamed and moved after the events", em().name === "Тихий Финн" && em().place === 1 && Math.abs(em().power - expectedPowerPerDay()) < 5, `${em().name} ${em().place} ${em().power}`);
check("traits generator never repeats an attribute", Array.from({ length: 200 }, () => generateTraits()).every((t) => new Set(t.map((x) => TRAITS[x].attr)).size === 5));
em().power = 100_000; clan().points = 30_000;
check("dismiss", !ask(lead, "k-lead", { op: "emissary_dismiss", emissaryId: em().id }).error);
hours(25);
check("emissary dismissed after a day", (w.emissaries ?? []).length === 0);
ask(lead, "k-lead", { op: "emissary_create", name: "Ловкий Финн", gender: "m", placeId: 0 });
// without power the emissary is hurt every day and dies
em().power = 0;
const hp = em().health;
hours(24);
check("no power: damage once a day", em().health === hp - emissaryAttrs(em()).DAMAGE_TO_HEALTH, `${hp} -> ${em().health}`);
hours(24 * 6);
check("emissary dies", (w.emissaries ?? []).length === 0);
check("death is in the chronicle", (w.events ?? []).some((e) => e.text.includes("погиб")));

// Book of Fates
check("low level can't propose", !!ask(low, "k-low", { op: "bill_create", type: "PLACE_CHRONICLE", placeId: 1, text: "Здесь был очень важный и длинный текст." }).error);
check("chronicle too short", !!ask(lead, "k-lead", { op: "bill_create", type: "PLACE_CHRONICLE", placeId: 1, text: "коротко" }).error);
check("propose", !ask(lead, "k-lead", { op: "bill_create", type: "PLACE_CHRONICLE", placeId: 1, text: "В этот день над городом прошёл первый воздушный караван." }).error);
check("one active bill per author", !!ask(lead, "k-lead", { op: "bill_create", type: "PLACE_CHRONICLE", placeId: 2, text: "Ещё одна запись, но второй закон нельзя." }).error);
const bill = () => w.bills!.find((b) => b.type === "PLACE_CHRONICLE")!;
check("author votes for", bill().votes["k-lead"] === 1);
ask(low, "k-low", { op: "bill_vote", billId: bill().id, vote: -1 });
check("vote counted", bill().votes["k-low"] === -1);
hours(4 * 24 + 1);
check("50% is not enough", bill().state === "rejected", bill().state);
ask(lead, "k-lead", { op: "bill_create", type: "PLACE_CHRONICLE", placeId: 1, text: "Горожане клянутся беречь причальные скалы от бурь." });
hours(4 * 24 + 1);
const last = w.bills!.filter((b) => b.type === "PLACE_CHRONICLE").pop()!;
check("accepted bill writes the chronicle", last.state === "accepted" && (w.events ?? []).some((e) => e.text.includes("причальные скалы")));
const roadsBefore = (w.roads ?? []).length;
const pair = PLACES.flatMap((a) => PLACES.map((b) => [a.id, b.id])).find(([a, b]) => a < b && !(w.roads ?? []).some((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a)))!;
ask({ ...lead, name: "Дорожник" }, "k-road", { op: "bill_create", type: "ROAD_CREATE", placeId: pair[0], value: pair[1] });
hours(4 * 24 + 1);
const rb = w.bills!.find((b) => b.type === "ROAD_CREATE")!;
check("road bill resolves", rb.state !== "voting" && ((w.roads ?? []).length === roadsBefore + 1) === (rb.state === "accepted"), `${rb.state} ${rb.result}`);

// leaving
check("leader leaves, leadership passes", !ask(lead, "k-lead", { op: "clan_leave" }).error && lead.clanId === null && w.clans![low.clanId!].leader !== "k-lead");
const h = { clanId: "cmissing" };
syncHeroClan(w, h, "k");
check("stale guild is dropped from the hero", h.clanId === null);
check("events have descriptions", Object.values(EVENTS).every((e) => e.desc(5000).length > 10));

console.log(`politics: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
