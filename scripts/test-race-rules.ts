// Race relations in play (spec of the owner, 2026-12-09): city policy and events, reputation, markets and supply.
// Run with `npm test`. Plain assertions, no framework.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { applyWorldAction, initialWorld, placeInfo, PERSONS, PLACES, setWorld, syncWorld, type WorldState } from "../api/_lib/world.js";
import { newHero, newQuest, step, heroMarket, type HeroState } from "../api/_lib/engine.js";
import { applyPolitics, politicsRequest } from "../api/_lib/politics.js";
import { ATTITUDES, attitude, inConflict, RACE_IDS } from "../api/_lib/race_relations.js";
import { RACE_RULES_CONFIG as RC } from "../api/_lib/race_config.js";
import {
  applyAssist, applyPolicyEffect, attitudeModifier, caseOutcome, casesHour, disruptSupply, marketFactor, marketMode, policyError,
  questOfferWeight, violationOf,
} from "../api/_lib/city_policy.js";
import {
  addQuestResult, applyGuildQuest, applyRepSnapshot, addContribution, cityScore, emptyRep, guildMasterScore, guildRaceScore, masterScore,
  raceScore, repSnapshot,
} from "../api/_lib/reputation.js";
import { peopleName, TEXTS } from "../api/_lib/race_texts.js";

let failed = 0, passed = 0;
function check(name: string, ok: boolean, info = "") { if (ok) passed++; else { failed++; console.error(`✗ ${name} ${info}`); } }
const HOUR = 3600_000, DAY = 24 * HOUR;
const T0 = 1_800_000_000_000 - (1_800_000_000_000 % DAY);
const fresh = () => { const w = initialWorld(T0); setWorld(w); syncWorld(w, T0 + HOUR); return w; };
const masterOf = (race: string, place?: number) => PERSONS.find((p) => p.race === race && (place === undefined || p.place === place));

// ---------- step 1: data ----------
{
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx|py)$/.test(f)) files.push(p); } };
  for (const d of ["api", "src", "scripts"]) walk(d);
  const old = files.filter((f) => !f.endsWith("test-race-rules.ts") && /RACE_RELATIONS\b/.test(readFileSync(f, "utf8")));
  check("the old symmetric matrix is gone from the code", old.length === 0, old.join());
  check("cities and ids unchanged (8 cities, 28 Masters)", PLACES.length === 8 && PLACES.every((p, i) => p.id === i) && PERSONS.length === 28 && PERSONS.every((p, i) => p.id === i));
  check("conflicting peoples still share cities", PLACES.some((p) => Object.keys(p.races).some((a) => Object.keys(p.races).some((b) => inConflict(a, b)))));
  let mirrored = 0;
  for (const a of RACE_IDS) for (const b of RACE_IDS) if (a !== b && JSON.stringify(ATTITUDES[a][b]) === JSON.stringify(ATTITUDES[b][a])) mirrored++;
  check("attitudes are directional (A->B is not copied into B->A)", attitude("ELF", "HUMAN")!.label !== attitude("HUMAN", "ELF")!.label && mirrored < 30);
  for (const a of RACE_IDS) for (const b of RACE_IDS) if (a !== b)
    check(`modifier ${a}->${b} follows ${a}'s attitude`, attitudeModifier(a, b) === (RC.attitudeModifier[String(attitude(a, b)!.warmth)] ?? 0)
      + (attitude(a, b)!.aggressive ? RC.aggressiveModifier : 0) + (["contempt", "arrogant"].includes(attitude(a, b)!.shade ?? "") ? RC.contemptModifier : 0));
  check("config is marked as not canon", RC.canon === false);
}

// ---------- step 2: city policy, conflicts and events ----------
{
  const w = fresh();
  const dwarf = masterOf("DWARF")!, orc = masterOf("ORC")!;
  const city = dwarf.place;
  // the arrow decides who may open a direct conflict; it does not mirror
  check("dwarf Master may open a conflict with orcs", policyError(w, { type: "conflict_open", place: city, side: "ORC", by: dwarf.id }) === null);
  check("orc Master may not open one with dwarves (no arrow ORC->DWARF)",
    policyError(w, { type: "conflict_open", place: orc.place, side: "DWARF", by: orc.id }) !== null);
  check("contempt without an arrow opens nothing (DWARF->GOBLIN)", policyError(w, { type: "conflict_open", place: city, side: "GOBLIN", by: dwarf.id }) !== null);
  check("a Master of another city cannot decide here", policyError(w, { type: "market", place: (city + 1) % PLACES.length, race: "ELF", mode: "black", by: dwarf.id }) !== null);
  for (const r of RACE_IDS) for (const s of RACE_IDS) if (r !== s) {
    const m = masterOf(r);
    if (!m) continue;
    check(`${r} Master opens a conflict with ${s} only along an arrow`, (policyError({}, { type: "conflict_open", place: m.place, side: s, by: m.id }) === null) === inConflict(r, s));
  }
  // an ordinary quest result (power) changes nothing on the political map
  applyWorldAction(w, { kind: "power", placeId: city, personId: dwarf.id, amount: 100 }, T0 + HOUR);
  check("ordinary quest does not change city order", !w.policy && !w.conflicts?.length);

  const before = T0 + 2 * HOUR;
  const tradeEarly = { kind: "assist" as const, id: "early", place: city, side: "ORC", related: true, at: before, hero: "Ранний" };
  check("conflict opened by a Master's decision", applyPolicyEffect(w, { type: "conflict_open", place: city, side: "ORC", by: dwarf.id }, "d1", T0 + 3 * HOUR));
  check("the same decision is applied once", !applyPolicyEffect(w, { type: "conflict_open", place: city, side: "ORC", by: dwarf.id }, "d1", T0 + 3 * HOUR) && w.conflicts!.length === 1);
  const at = T0 + 4 * HOUR;
  check("ordinary trade with the side is no violation", violationOf(w, { place: city, side: "ORC", related: false, at }) === undefined);
  check("everyday help to the side is no case", applyAssist(w, { kind: "assist", id: "medicine", place: city, side: "ORC", related: false, at, hero: "Лекарь" }, at) === undefined);
  check("an action before the conflict opened is not requalified", applyAssist(w, tradeEarly, at) === undefined);
  check("help to a people the city is not in conflict with is no case",
    applyAssist(w, { kind: "assist", id: "elf", place: city, side: "ELF", related: true, at, hero: "Эльфолюб" }, at) === undefined);
  const supply = { kind: "assist" as const, id: "gear-1", place: city, side: "ORC", related: true, at, hero: "Поставщик", member: "m1" };
  const c = applyAssist(w, supply, at);
  check("supplying the side of an open conflict opens one city event", !!c && w.cases!.length === 1 && c.state === "open");
  check("no sanction at detection", !w.restrictions?.length && marketMode(w, city, "HUMAN") === marketMode(fresh(), city, "HUMAN"));
  setWorld(w);
  check("a repeated sync opens no second event", applyAssist(w, supply, at + HOUR) === undefined && w.cases!.length === 1);
  // the policy changes later: the case keeps the conflict in force at the time of the action
  applyPolicyEffect(w, { type: "conflict_close", place: city, side: "ORC" }, "d2", T0 + 5 * HOUR);
  check("closing the conflict later does not drop the case", w.cases![0].state === "open" && w.cases![0].conflictId === w.conflicts![0].id);
  check("an action after the conflict closed is no violation",
    applyAssist(w, { kind: "assist", id: "late", place: city, side: "ORC", related: true, at: T0 + 6 * HOUR, hero: "Поздний" }, T0 + 6 * HOUR) === undefined);
  check("an action done while it was open still counts, even synced later",
    !!applyAssist(w, { kind: "assist", id: "delayed", place: city, side: "ORC", related: true, at: T0 + 4.5 * HOUR, hero: "Опоздавший", member: "m2" }, T0 + 7 * HOUR));
  // players influence the event; without them it closes by the explicit rule
  applyWorldAction(w, { kind: "case", op: "vote", caseId: c!.id, choice: "restriction", voter: "v1" }, at + HOUR);
  applyWorldAction(w, { kind: "case", op: "vote", caseId: c!.id, choice: "restriction", voter: "v2" }, at + HOUR);
  applyWorldAction(w, { kind: "case", op: "vote", caseId: c!.id, choice: "closed", voter: "v3" }, at + HOUR);
  const own = politicsRequest(w, { name: "Поставщик", level: 5, race: "HUMAN" }, "m1", { op: "case_vote", caseId: c!.id, choice: "closed" }, at + HOUR);
  check("the accused cannot vote on their own case", !!own.error);
  check("outcome without players is the explicit default", caseOutcome({ ...w.cases![1], votes: {} }).outcome === RC.caseDefaultOutcome && !caseOutcome({ ...w.cases![1], votes: {} }).byPlayers);
  casesHour(w, c!.endsAt - 1);
  check("still open before its time", w.cases![0].state === "open" && !w.restrictions?.length);
  casesHour(w, c!.endsAt);
  check("the players' outcome is applied once", w.cases![0].state === "resolved" && w.cases![0].outcome === "restriction" && w.restrictions?.length === 1);
  casesHour(w, c!.endsAt + HOUR);
  check("a second pass applies nothing again", w.restrictions?.length === 1);
  const m = marketFactor(w, city, "HUMAN", "buy", 0, "m1", c!.endsAt + HOUR);
  check("restriction: black market for that player only, in that city only", m.mode === "black" && m.restricted
    && marketFactor(w, city, "HUMAN", "buy", 0, "other", c!.endsAt + HOUR).mode !== "black"
    && marketFactor(w, (city + 1) % 8, "HUMAN", "buy", 0, "m1", c!.endsAt + HOUR).mode !== "black");
  casesHour(w, c!.endsAt + RC.restrictionHours * HOUR + 1);
  check("restriction runs out", !w.restrictions?.length);
  check("the default rule closed the case nobody came to", w.cases![1].state === "resolved" && w.cases![1].outcome === RC.caseDefaultOutcome && !w.cases![1].byPlayers);


  // a quest with an explicit political effect, through the hero's engine
  const w2 = fresh();
  const elfMaster = masterOf("ELF")!;
  let fired = 0, ordinary = 0, tries = 0;
  for (let n = 0; n < 12 && tries < 4; n++) {
    const h = newHero("Посыльный", "m", 0, "HALFLING");
    const target = { personId: elfMaster.id, action: "help" as const, policy: { type: "market" as const, place: elfMaster.place, race: "GOBLIN", mode: "black" as const, by: elfMaster.id } };
    if (!newQuest(h, 0, target)) continue;
    tries++;
    for (let i = 1; i < 6000 && h.quest; i++) step(h, i * 15000);
    const acts = h.worldOutbox ?? [];
    if (acts.some((a) => a.kind === "policy")) fired++;
    const h2 = newHero("Обычный", "m", 0, "HALFLING");
    if (newQuest(h2, 0)) { for (let i = 1; i < 6000 && h2.quest; i++) step(h2, i * 15000); if ((h2.worldOutbox ?? []).some((a) => a.kind === "policy" || a.kind === "assist")) ordinary++; }
    for (const a of acts) applyWorldAction(w2, a, T0 + 2 * HOUR);
  }
  check("a quest with a political effect carries it out", fired > 0 && w2.policy?.[elfMaster.place]?.market?.GOBLIN === "black", `${fired}/${tries}`);
  check("ordinary quests carry no political effect", ordinary === 0);
  check("the decision is local to that city", PLACES.every((p) => p.id === elfMaster.place || marketMode(w2, p.id, "GOBLIN") !== "black"));
  check("the race tables are untouched by policy", attitude("ELF", "GOBLIN")!.warmth === -2 && inConflict("ELF", "GOBLIN"));

  // Masters offer quests from their own people's position
  check("a dwarf Master is less keen to give a goblin a quest than a halfling", questOfferWeight("DWARF", "GOBLIN") < questOfferWeight("DWARF", "HALFLING"));
  const differ = PLACES.some((p) => RACE_IDS.some((r) => new Set(p.persons.map((q) => questOfferWeight(PERSONS[q].race, r))).size > 1));
  check("Masters of one city need not act alike", differ);
}

// ---------- step 3: reputation ----------
{
  const w = fresh();
  const dwarf = masterOf("DWARF")!, halflingM = masterOf("HALFLING")!;
  // example 1: a goblin's reputation quest for a dwarf Master
  const rep = emptyRep();
  const s0 = masterScore(rep, "GOBLIN", dwarf.id);
  addQuestResult(rep, dwarf.id, 1);
  addQuestResult(rep, dwarf.id, 1);
  check("merits raise the score with that Master", masterScore(rep, "GOBLIN", dwarf.id) === s0 + 2 * RC.questMerit);
  check("the racial modifier stays", masterScore(rep, "GOBLIN", dwarf.id) - (rep.masters[dwarf.id].own + rep.masters[dwarf.id].guild) === attitudeModifier("DWARF", "GOBLIN") && attitudeModifier("DWARF", "GOBLIN") < 0);
  check("race score has its own modifier", raceScore(rep, "GOBLIN", "DWARF") === rep.races.DWARF.own + attitudeModifier("DWARF", "GOBLIN"));
  // example 2: cargo moved from one Master to another
  const r2 = emptyRep();
  addQuestResult(r2, halflingM.id, 1); addQuestResult(r2, dwarf.id, -1);
  check("receiver up, loser down, each counted apart", r2.masters[halflingM.id].own === RC.questMerit && r2.masters[dwarf.id].own === -RC.questMerit);
  const city = dwarf.place;
  check("city score is derived from its Masters", Math.abs(cityScore(rep, "GOBLIN", city) - PLACES[city].persons.reduce((s, q) => s + masterScore(rep, "GOBLIN", q), 0) / PLACES[city].persons.length) < 0.01);

  // a guild with two members
  applyPolitics(w, { kind: "clan", op: "create", id: "cguild1", name: "Ржавые Кошельки", abbr: "РК", leader: "a", hero: "А", race: "HUMAN" }, T0);
  applyPolitics(w, { kind: "clan", op: "join", clanId: "cguild1", member: "b", hero: "Б", race: "HUMAN" }, T0);
  const g = w.clans!.cguild1;
  applyRepSnapshot(g, "a", { race: "HUMAN", masters: { [dwarf.id]: 50 }, races: {} });
  applyRepSnapshot(g, "b", { race: "HUMAN", masters: { [dwarf.id]: -30 }, races: {} });
  const noContrib = guildMasterScore(g, dwarf.id);
  check("members weigh nothing before they contribute (membership alone changes nothing)", noContrib === 0);
  addContribution(g, "a", 100); addContribution(g, "b", 300);
  const mod = attitudeModifier("DWARF", "HUMAN");
  check("a low-score member with more contribution pulls harder (example 1)", Math.abs(guildMasterScore(g, dwarf.id) - ((100 * 50 + 300 * -30) / 400 + mod)) < 0.01 && guildMasterScore(g, dwarf.id) < mod);
  // power from quests counts as contribution through the world action
  applyWorldAction(w, { kind: "power", placeId: city, personId: dwarf.id, amount: 100, clanId: "cguild1", member: "a" } as any, T0);
  check("quest power counts as the member's contribution", g.rep!.contrib!.a === 200);
  applyWorldAction(w, { kind: "power", placeId: city, personId: dwarf.id, amount: 100, clanId: "cguild1", member: "stranger" } as any, T0);
  check("non-members add no contribution", g.rep!.contrib!.stranger === undefined);
  // a guild coefficient's part is not sent back to the guild (example 2)
  const r3 = emptyRep();
  addQuestResult(r3, dwarf.id, 1, 0.5);
  check("guild part kept apart", r3.masters[dwarf.id].own === RC.questMerit && r3.masters[dwarf.id].guild === RC.questMerit * 0.5);
  check("only own merits go to the guild", repSnapshot(r3, "HUMAN").masters[dwarf.id] === RC.questMerit);
  // guild quests: the leader's people at issue; a change of leader recomputes nothing
  applyGuildQuest(g, { place: city, personId: dwarf.id, dir: 1, leaderRace: "HUMAN" });
  const afterQuest = JSON.stringify(g.rep);
  applyPolitics(w, { kind: "clan", op: "leave", clanId: "cguild1", member: "a" }, T0 + HOUR);
  check("leader changed", g.leader === "b");
  check("a change of leader recomputes nothing", JSON.stringify({ ...g.rep, members: JSON.parse(afterQuest).members, contrib: JSON.parse(afterQuest).contrib }) === afterQuest);
  const humanLed = { id: "x", leader: "h", members: { h: "H" } }, goblinLed = { id: "y", leader: "g", members: { g: "G" } };
  applyGuildQuest(humanLed, { place: city, personId: dwarf.id, dir: 1, leaderRace: "HUMAN" });
  applyGuildQuest(goblinLed, { place: city, personId: dwarf.id, dir: 1, leaderRace: "GOBLIN" });
  check("the leader's people at issue shapes a new guild quest", (humanLed as any).rep.masters[dwarf.id] > (goblinLed as any).rep.masters[dwarf.id]);
  check("a guild quest is the guild's action in the city", (humanLed as any).rep.city[city] === RC.guildQuestMerit);
  // the city's attitude to the guild comes from Masters' decisions (source events), not from a derived score
  const beforeCity = g.rep!.city?.[city] ?? 0;
  applyPolicyEffect(w, { type: "guild", place: city, clanId: "cguild1", delta: 5, by: dwarf.id }, "g1", T0 + 2 * HOUR);
  check("a Masters' decision moves the city's attitude to the guild", g.rep!.city![city] === beforeCity + 5);
  check("guild race score exists for every people", RACE_IDS.every((r) => Number.isFinite(guildRaceScore(g, r))));
}

// ---------- step 4: economy and markets ----------
{
  const w = fresh();
  // a large city that lives on imports and a developed self-sufficient one, both importing extra goods
  const dep = 1, self = 2;
  w.exchanges = [
    { bill: 901, a: 7, b: dep, r1: "PRODUCTION_EXTRA_LARGE", r2: "CULTURE_SMALL", createdAt: T0 },
    { bill: 902, a: 7, b: self, r1: "PRODUCTION_SMALL", r2: "CULTURE_SMALL", createdAt: T0 },
  ];
  setWorld(w);
  const d0 = placeInfo(dep, w), s0 = placeInfo(self, w);
  check("imports, consumption and reserve are told apart", d0.supply.imports > 0 && d0.supply.consumption < 0 && d0.supply.reserve === w.goods[dep]);
  check("the import-dependent city is not self-sufficient", !d0.supply.selfSufficient && d0.attrs.PRODUCTION > 0);
  check("the developed city is self-sufficient and still trades", s0.supply.selfSufficient && s0.supply.imports > 0);
  const sizeDep = w.size[dep], sizeSelf = w.size[self];
  disruptSupply(w, dep, 24, "караван съели облака", T0 + HOUR);
  disruptSupply(w, self, 24, "караван съели облака", T0 + HOUR);
  setWorld(w);
  const d1 = placeInfo(dep, w), s1 = placeInfo(self, w);
  check("a disruption stops imports", d1.supply.imports === 0 && d1.supply.disrupted && s1.supply.imports === 0);
  check("the dependent city now eats its reserve", d1.attrs.PRODUCTION < 0 && d1.supply.tax === 0);
  check("the self-sufficient city still covers its needs", s1.attrs.PRODUCTION >= 0);
  const g0 = w.goods[dep];
  syncWorld(w, T0 + 3 * HOUR);
  check("the reserve goes first, the size does not drop at once", w.goods[dep] < g0 && w.size[dep] === sizeDep && w.size[self] === sizeSelf);
  {
    const wt = fresh();
    const local0 = placeInfo(7, wt).supply.local;
    wt.taxBorder = { 7: 4 }; setWorld(wt); // the city keeps a size above its own with a tax
    const t = placeInfo(7, wt);
    check("a tax brings production money but is not counted as local goods", t.supply.tax > 0 && t.supply.local === local0 && !t.supply.selfSufficient);
  }
  // supply quests win back time
  const until = w.disruptions![dep].until;
  applyWorldAction(w, { kind: "supply", placeId: dep }, T0 + 3 * HOUR);
  check("a supply quest shortens the disruption", (w.disruptions![dep]?.until ?? 0) === until - RC.supplyQuestHours * HOUR);
  syncWorld(w, T0 + 30 * HOUR);
  check("the disruption ends on its own", !w.disruptions?.[dep] && placeInfo(dep, w).supply.imports > 0);

  // market access: the pair "city -> trader's people"
  const w2 = fresh();
  const home = PLACES.find((p) => (p.races.ORC ?? 0) >= RC.homeShare)!, away = PLACES.find((p) => !p.races.ELF)!;
  check("a people living in the city trades at home", marketMode(w2, home.id, "ORC") === "home" && marketFactor(w2, home.id, "ORC", "buy").factor === 1);
  check("a neutral city trades at base prices", marketMode(w2, away.id, "ELF") === RC.defaultMarketMode && marketFactor(w2, away.id, "ELF", "sell").factor === 1);
  applyPolicyEffect(w2, { type: "market", place: away.id, race: "ELF", mode: "black" }, "m1", T0);
  const buy = marketFactor(w2, away.id, "ELF", "buy"), sell = marketFactor(w2, away.id, "ELF", "sell");
  check("black market: +3% buying, −3% selling", Math.abs(buy.factor - (1 + RC.blackMarketBuy)) < 1e-9 && Math.abs(sell.factor - (1 - RC.blackMarketSell)) < 1e-9);
  const good = marketFactor(w2, away.id, "ELF", "buy", 1000);
  check("reputation softens it through a middleman but the market stays black", good.mode === "black" && good.factor < buy.factor && good.factor >= 1);
  check("the total correction is capped at 5%", [buy, sell, good].every((m) => Math.abs(m.factor - 1) <= RC.priceCap + 1e-9));
  check("a market decision acts only in that city", PLACES.every((p) => p.id === away.id || marketMode(w2, p.id, "ELF") !== "black"));
  applyPolicyEffect(w2, { type: "market", place: home.id, race: "ELF", mode: "open" }, "m2", T0);
  check("an allied (open) city trades without racial surcharges", marketFactor(w2, home.id, "ELF", "buy").factor === 1);
  // through the hero: the black market reaches the hero's prices
  setWorld(w2);
  const h: HeroState = newHero("Торговка", "f", 0, "ELF");
  h.town = away.name; h.placeId = away.id;
  check("the hero buys dearer in a black-market city", heroMarket(h, "buy").factor > 1);
  h.race = "HUMAN";
  check("another people in the same city is not affected", heroMarket(h, "buy").factor === 1 || marketMode(w2, away.id, "HUMAN") === "black");
}

// ---------- step 5: texts ----------
{
  for (const r of RACE_IDS) check(`people name for ${r}`, peopleName(r) !== r && peopleName(r).length > 2);
  const w = fresh();
  const dwarf = masterOf("DWARF")!;
  applyPolicyEffect(w, { type: "conflict_open", place: dwarf.place, side: "ORC", by: dwarf.id }, "t1", T0 + HOUR);
  const c = applyAssist(w, { kind: "assist", id: "t", place: dwarf.place, side: "ORC", related: true, at: T0 + 2 * HOUR, hero: "Пиро Жестянкин" }, T0 + 2 * HOUR)!;
  casesHour(w, c.endsAt);
  const log = (w.events ?? []).map((e) => e.text).join("\n");
  check("launch line in the chronicle", log.includes("печати"));
  check("conflict text names the Master and the people", log.includes(dwarf.name[0]) && log.includes("орки"));
  check("event text names the hero, the city and the side", log.includes("Пиро Жестянкин") && log.includes(PLACES[dwarf.place].forms[2]) && log.includes("«орки»"));
  check("resolution text is in the chronicle", /Дело героя Пиро Жестянкин/.test(log));
  check("intervention options for every outcome", ["closed", "agreement", "restriction"].every((k) => (TEXTS.options as any)[k].length > 10));
  check("trade warning gives the real percent", TEXTS.tradeWarning("Ржавом Гнезде", "black", 3, false).includes("3%"));
  check("market change text names city and people", TEXTS.marketChanged("Смолокурни", "GOBLIN", "black").includes("гоблины"));
}

console.log(`race rules: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
