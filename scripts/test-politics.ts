// Guilds, emissaries and the Book of Fates (stage 3): run with `npm test`. Plain assertions, no framework.
import {
  EVENTS, INITIAL_FIGHTERS_MAXIMUM, INITIAL_POINTS, NORMAL_DAMAGE_TO_HEALTH, PRICE_CREATE_EMISSARY, eventPointsCost, eventPowerCost,
  isPlaceLeader, politicsRequest, syncHeroClan, type PoliticsAction,
} from "../api/_lib/politics.js";
import { applyWorldAction, initialWorld, placeInfo, PLACES, setWorld, syncWorld, type WorldState } from "../api/_lib/world.js";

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
check("event needs power", !!ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "PATRONAGE", days: 3 }).error);
// a member's quest in the emissary's city brings it half the power
applyWorldAction(w, { kind: "power", placeId: 0, amount: 1000, clanId: lead.clanId }, now);
check("quest power shared with the emissary", Math.round(em().power) === 500, String(em().power));
applyWorldAction(w, { kind: "emissary", op: "quest", emissaryId: em().id, action: "help", amount: 2000 } as any, now);
check("emissary quest brings power", Math.round(em().power) === 2500);
const prod0 = placeInfo(0, w).attrs.CULTURE;
check("start a city event", !ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "PATRONAGE", days: 3 }).error && em().events.length === 1);
check("event costs points and power", Math.round(em().power) === 2500 - eventPowerCost("PATRONAGE", 3) && eventPointsCost("PATRONAGE") === 1000);
check("leader's event raises culture", placeInfo(0, w).attrs.CULTURE > prod0, `${prod0} -> ${placeInfo(0, w).attrs.CULTURE}`);
check("same event twice is refused", !!ask(lead, "k-lead", { op: "emissary_event", emissaryId: em().id, event: "PATRONAGE", days: 3 }).error);
hours(24);
check("event effect stays while running", placeInfo(0, w).effects.some((e) => e.name.includes("Ловкий Финн")));
hours(3 * 24);
check("event ends", em().events.length === 0 && !placeInfo(0, w).effects.some((e) => e.name.includes("Ловкий Финн")));
check("guild points grow", clan().points > INITIAL_POINTS - PRICE_CREATE_EMISSARY - 1000);
check("power fades", em().power < 2500 - eventPowerCost("PATRONAGE", 3));
// without power the emissary is hurt every day and dies
em().power = 0;
const hp = em().health;
hours(24);
check("no power: damage once a day", em().health === hp - NORMAL_DAMAGE_TO_HEALTH, `${hp} -> ${em().health}`);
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
