// City laws of the Book of Fates (renaming, buildings, Masters moving, social ties, peoples, exchanges, tax border).
// Run with `npm test`. Plain assertions, no framework.
import { politicsRequest, type PoliticsAction } from "../api/_lib/politics.js";
import {
  applyWorldAction, hexInfo, initialWorld, placeByName, placeInfo, PERSONS, PLACES, setWorld, syncWorld, worldSummary, type WorldState,
} from "../api/_lib/world.js";
import { buildingPositions, dropRetiredPeoples, RESOURCES, raceDiscrimination, PLACE_RACE_CHANGE_DELTA_IN_HOUR } from "../api/_lib/cities.js";
import { FACTIONS, factionPlaces, mobFaction, placeFactions } from "../api/_lib/factions.js";
import { MOBS } from "../api/_lib/tale.js";
import { RACE_INFO } from "../api/_lib/setting.js";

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
let author = 0;
/** propose a law as a new player and let it pass (author's vote only = 100% «за») */
function law(body: Record<string, any>): { error?: string; state?: string; result?: string } {
  const key = "k" + author++;
  const r = politicsRequest(w, { name: "Х" + author, level: 10, race: "HUMAN" }, key, { op: "bill_create", ...body }, now);
  if (r.error) return { error: r.error };
  apply(r.actions);
  const b = w.bills!.filter((x) => x.author === key).pop()!;
  hours(4 * 24 + 1);
  return { state: b.state, result: b.result };
}

// renaming and description
const oldName = PLACES[2].name;
check("rename: bad name refused", !!law({ type: "PLACE_RENAMING", placeId: 2, name: "Я" }).error);
check("rename: another city's name refused", !!law({ type: "PLACE_RENAMING", placeId: 2, name: PLACES[0].name }).error);
let r = law({ type: "PLACE_RENAMING", placeId: 2, name: "Смоляной Град", data: { forms: ["Смоляной Град", "Смоляного Града", "Смоляном Граде"] } });
check("rename accepted", r.state === "accepted", JSON.stringify(r));
check("city renamed with forms", PLACES[2].name === "Смоляной Град" && PLACES[2].forms[1] === "Смоляного Града");
check("old name still finds the city", placeByName(oldName)?.id === 2 && placeByName("Смоляной Град")?.id === 2);
check("summary shows the new name", worldSummary()[2].name === "Смоляной Град");
r = law({ type: "PLACE_DESCRIPTION", placeId: 2, text: "Город, где смолу варят так долго, что она успевает состариться и поумнеть." });
check("description accepted", r.state === "accepted" && PLACES[2].desc!.includes("поумнеть"));
// overrides survive a reload of the world row
setWorld(JSON.parse(JSON.stringify(w)));
check("overrides survive reload", PLACES[2].name === "Смоляной Град");
setWorld(w);

// buildings
const master = PLACES[0].persons[0];
const ok = (x: number, y: number) => hexInfo(x, y).known && !["STORM", "SKY", "WATER"].includes(hexInfo(x, y).terrain);
const [bx, by] = buildingPositions(w, 0, ok)[0];
check("building: far cell refused", !!law({ type: "BUILDING_CREATE", placeId: 0, name: "Сухой Док", data: { person: master, x: bx + 10, y: by } }).error);
const prodBefore = placeInfo(0).attrs.PRODUCTION;
r = law({ type: "BUILDING_CREATE", placeId: 0, name: "Сухой Док", data: { person: master, x: bx, y: by } });
check("building accepted", r.state === "accepted" && w.buildings?.[master]?.name === "Сухой Док", JSON.stringify(r));
check("building on the hex", hexInfo(bx, by).building?.person === master);
check("building costs production", placeInfo(0).effects.some((e) => e.name.includes("Сухой Док") && e.attr === "PRODUCTION"), `${prodBefore} → ${placeInfo(0).attrs.PRODUCTION}`);
check("second building for the same Master refused", !!law({ type: "BUILDING_CREATE", placeId: 0, name: "Второй", data: { person: master, x: bx, y: by } }).error);
const p0 = w.personPower[master] || 0;
apply([{ kind: "power", personId: master, amount: 100 } as any]);
check("building doubles a Master's quest power", Math.abs((w.personPower[master] - p0) - 200) < 1e-6, String(w.personPower[master] - p0));
r = law({ type: "BUILDING_RENAMING", placeId: 0, name: "Мокрый Док", data: { person: master } });
check("building renamed", r.state === "accepted" && w.buildings![master].name === "Мокрый Док");
check("Master with a building can't move", !!law({ type: "PERSON_MOVE", placeId: 0, data: { person: master, place2: 1 } }).error);
r = law({ type: "BUILDING_DESTROY", placeId: 0, data: { person: master } });
check("building destroyed", r.state === "accepted" && !w.buildings![master]);

// Masters moving
const mover = PLACES[0].persons[3];
const sizes = PLACES.map((p) => p.persons.length);
r = law({ type: "PERSON_MOVE", placeId: 0, data: { person: mover, place2: 4 } });
check("Master moved", r.state === "accepted" && PERSONS[mover].place === 4 && PLACES[4].persons.includes(mover) && !PLACES[0].persons.includes(mover), JSON.stringify(r));
check("city sizes changed", PLACES[0].persons.length === sizes[0] - 1 && PLACES[4].persons.length === sizes[4] + 1);
check("move timeout", !!law({ type: "PERSON_MOVE", placeId: 4, data: { person: mover, place2: 0 } }).error);
const mm = law({ type: "PERSON_MOVE", placeId: 0, data: { person: PLACES[0].persons[0], place2: 5 } });
check("a city keeps at least 2 Masters", mm.state === "accepted" && PLACES[0].persons.length === 2 && !!law({ type: "PERSON_MOVE", placeId: 0, data: { person: PLACES[0].persons[0], place2: 6 } }).error);
setWorld(JSON.parse(JSON.stringify(w)));
check("move survives reload", PERSONS[mover].place === 4);
setWorld(w);

// social ties
const [a, b] = [PLACES[1].persons[0], PLACES[3].persons[0]];
check("tie needs a type", !!law({ type: "PERSON_ADD_SOCIAL_CONNECTION", placeId: 1, data: { person: a, person2: b } }).error);
r = law({ type: "PERSON_ADD_SOCIAL_CONNECTION", placeId: 1, data: { person: a, person2: b, connection: "PARTNER" } });
check("partners", r.state === "accepted" && w.social?.length === 1);
const pb = w.personPower[b] || 0;
apply([{ kind: "power", personId: a, amount: 100 } as any]);
check("partner gets 10% of power", Math.abs((w.personPower[b] - pb) - 10) < 1e-6, String(w.personPower[b] - pb));
check("duplicate tie refused", !!law({ type: "PERSON_ADD_SOCIAL_CONNECTION", placeId: 1, data: { person: b, person2: a, connection: "CONCURRENT" } }).error);
r = law({ type: "PERSON_REMOVE_SOCIAL_CONNECTION", placeId: 1, data: { person: a, person2: b } });
check("young tie can't be removed", !!r.error);
hours(15 * 24);
if (w.social!.length) { r = law({ type: "PERSON_REMOVE_SOCIAL_CONNECTION", placeId: 1, data: { person: a, person2: b } }); }
check("tie gone", (w.social ?? []).length === 0);

// peoples: official race and demographics
check("official people must be a Master's", !!law({ type: "PLACE_CHANGE_RACE", placeId: 1, value: "WINGED" }).error);
r = law({ type: "PLACE_CHANGE_RACE", placeId: 1, value: "ELF" });
check("official people changed", r.state === "accepted" && PLACES[1].race === "ELF");
check("discrimination penalty when the official people is not the largest", raceDiscrimination(1) < 0
  && placeInfo(1).effects.some((e) => e.name === "расовая дискриминация"), String(raceDiscrimination(1)));
const shares = Object.values(PLACES[3].races).reduce((s, v) => s + v, 0);
check("shares sum to 1", Math.abs(shares - 1) < 1e-3, String(shares));
check("demographics drift slowly", PLACE_RACE_CHANGE_DELTA_IN_HOUR > 0 && JSON.stringify(PLACES[3].races) !== JSON.stringify({ DWARF: 0.5, ORC: 0.25, HUMAN: 0.15, MYCO: 0.1 }));
check("mixed cities stay mixed", Object.keys(PLACES[5].races).length >= 3 && Math.max(...Object.values(PLACES[5].races)) < 0.8, JSON.stringify(PLACES[5].races));

// resources
check("exchange needs two cities", !!law({ type: "PLACE_RESOURCE_EXCHANGE", placeId: 0, data: { place2: 0, resource1: "PRODUCTION_SMALL", resource2: "SAFETY_SMALL" } }).error);
check("tax is not exchanged", !!law({ type: "PLACE_RESOURCE_EXCHANGE", placeId: 0, data: { place2: 1, resource1: "TAX_SMALL", resource2: "SAFETY_SMALL" } }).error);
const s1 = placeInfo(1).attrs.SAFETY;
r = law({ type: "PLACE_RESOURCE_EXCHANGE", placeId: 0, data: { place2: 1, resource1: "SAFETY_SMALL", resource2: "PRODUCTION_SMALL" } });
check("exchange accepted", r.state === "accepted" && w.exchanges?.length === 1, JSON.stringify(r));
check("second city gets safety", Math.abs(placeInfo(1).attrs.SAFETY - s1 - RESOURCES.SAFETY_SMALL.amount) < 0.02, `${s1} → ${placeInfo(1).attrs.SAFETY}`);
check("second city pays for caravans", placeInfo(1).effects.some((e) => e.name.startsWith("поддержка караванов")));
check("summary lists the exchange", worldSummary()[0].exchanges.length === 1);
const exBill = w.exchanges![0].bill;
r = law({ type: "PLACE_RESOURCE_CONVERSION", placeId: 3, data: { conversion: "TAX_TO_SAFETY_NORMAL" } });
check("conversion accepted", r.state === "accepted" && placeInfo(3).attrs.TAX > 0 && w.exchanges!.length === 2);
r = law({ type: "BILL_DECLINE", placeId: 0, data: { bill: exBill } });
check("bill decline removes the exchange", r.state === "accepted" && !w.exchanges!.some((e) => e.bill === exBill));

// tax border
check("tax border range", !!law({ type: "PLACE_CHANGE_TAX_SIZE_BORDER", placeId: 7, value: 0 }).error);
r = law({ type: "PLACE_CHANGE_TAX_SIZE_BORDER", placeId: 7, value: 10 });
check("tax border keeps the city up", r.state === "accepted" && placeInfo(7).effects.some((e) => e.name === "стабилизация производства пошлиной" && e.attr === "TAX"));

// chronicles and roads
r = law({ type: "PERSON_CHRONICLE", placeId: 0, text: "Мастер однажды починил котёл, просто строго на него посмотрев.", data: { person: PLACES[0].persons[0] } });
check("person chronicle", r.state === "accepted" && w.events!.some((e) => e.text.includes("строго на него")));
const road = w.roads![0];
const rc = politicsRequest(w, { name: "Д", level: 10, race: "HUMAN" }, "k-road", { op: "bill_create", type: "ROAD_CHANGE", placeId: road.a, value: road.b }, now);
check("road change on a shortest road is refused or accepted, never crashes", typeof (rc.error ?? "") === "string");

// ---- factions: the three short-lived races of 3 Dec 2026 live only where their description allows ----
{
  const old: WorldState = initialWorld(now);
  old.races = { 3: { DWARF: 0.5, ORC: 0.25, HUMAN: 0.15, MYCO: 0.1 }, 5: { GOBLIN: 0.4, ORC: 0.25, MYCO: 0.2, WRITTEN_OFF: 0.15 } };
  old.placeRace = { 5: "MYCO" };
  setWorld(old);
  check("retired races leave the city shares", !PLACES[3].races.MYCO && !PLACES[5].races.MYCO && !PLACES[5].races.WRITTEN_OFF, JSON.stringify(PLACES[5].races));
  check("remaining shares add up to 100%", Math.abs(Object.values(PLACES[5].races).reduce((s, v) => s + v, 0) - 1) < 1e-3);
  check("official people is a real people again", !!RACE_INFO[PLACES[5].race], PLACES[5].race);
  check("cleanup is idempotent", !dropRetiredPeoples(old));
  for (const p of PLACES) check(`only peoples hold shares in ${p.name}`, Object.keys(p.races).every((r) => RACE_INFO[r]));
  setWorld(w);
}
check("attic folk live in every city", factionPlaces("ATTIC").length === PLACES.length);
const drop = factionPlaces("MYCO").map((id) => PLACES[id].name);
check("mushroom folk live only at the Great Drop", drop.length > 0 && drop.length < PLACES.length && drop.includes("Дымная Верфь") && !drop.includes("Ржавое Гнездо"), drop.join(", "));
check("the written-off live in no city", factionPlaces("WRITTEN_OFF").length === 0 && PLACES.every((p) => !placeFactions(p.id).includes("WRITTEN_OFF")));
check("written-off crews are real bestiary mobs", (FACTIONS.WRITTEN_OFF.mobs ?? []).every((m) => MOBS.some((x) => x[0] === m) && mobFaction(m) === "WRITTEN_OFF"));
check("factions are not playable peoples", Object.keys(FACTIONS).every((id) => !RACE_INFO[id]));

console.log(`cities: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
