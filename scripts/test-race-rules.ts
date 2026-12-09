// Rules for the whole world (owner, 2026-12-09): race table, starting markets, Masters' decisions, city events,
// reputation, deals and supply, plus a 30-day run over the whole map. Run with `npm test`. Plain assertions.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  applyWorldAction, currentRoads, initialWorld, personFraction, placeInfo, PERSONS, PLACES, setWorld, syncWorld, type WorldState,
} from "../api/_lib/world.js";
import { newHero, heroMarket, type HeroState } from "../api/_lib/engine.js";
import { applyPolitics, politicsRequest } from "../api/_lib/politics.js";
import { attitude, inConflict, DIRECT_CONFLICTS, RACE_IDS } from "../api/_lib/race_relations.js";
import { RACE_RULES_CONFIG as RC } from "../api/_lib/race_config.js";
import {
  applyAssist, attitudeModifier, caseOutcome, casesHour, initMarkets, marketBasis, marketFactor, marketMode, policyError, proposeEffect,
  questOfferWeight, startingMarket, voteCase, violationOf, type CityCase,
} from "../api/_lib/city_policy.js";
import { blockRoute, hasSupplyOrder, routeStatus } from "../api/_lib/supply.js";
import {
  addQuestResult, applyGuildQuest, applyRepSnapshot, addContribution, cityScore, emptyRep, guildCoef, guildMasterScore, guildRaceScore,
  masterScore, raceScore, repSnapshot,
} from "../api/_lib/reputation.js";
import { peopleName, TEXTS } from "../api/_lib/race_texts.js";

let failed = 0, passed = 0;
function check(name: string, ok: boolean, info = "") { if (ok) passed++; else { failed++; console.error(`✗ ${name} ${info}`); } }
const HOUR = 3600_000, DAY = 24 * HOUR;
const T0 = 1_800_000_000_000 - (1_800_000_000_000 % DAY);
const fresh = () => { const w = initialWorld(T0); setWorld(w); syncWorld(w, T0 + HOUR); return w; };
const masterOf = (race: string, place?: number) => PERSONS.find((p) => p.race === race && (place === undefined || p.place === place));
const weightOf = (w: WorldState) => (q: number) => personFraction(q, w);
const ORDER = ["ELF", "DWARF", "HUMAN", "HALFLING", "ORC", "GOBLIN"];

// ---------- 1. the race table is an axiom (owner's table, row = who, column = whom) ----------
{
  const TABLE: Record<string, string[]> = {
    ELF:      ["—", "-1", "0↑", "+2", "-2А⚑", "-2А⚑"],
    DWARF:    ["-1", "—", "+1", "+2", "-2А⚑", "-2П"],
    HUMAN:    ["0З", "+1", "—", "+2↑", "-2А⚑", "-2А⚑"],
    HALFLING: ["+2", "+2", "+2", "—", "-2", "-2А⚑"],
    ORC:      ["0А⚑", "0А", "0А⚑", "0А", "—", "0↑"],
    GOBLIN:   ["-2⚑", "-2", "-2⚑", "-2А⚑", "-2", "—"],
  };
  let flags = 0;
  for (const a of ORDER) ORDER.forEach((b, i) => {
    const cell = TABLE[a][i];
    if (cell === "—") { check(`${a} has no attitude to itself`, !attitude(a, b) && attitudeModifier(a, b) === 0); return; }
    const t = attitude(a, b)!;
    const warmth = Number(/[-+]?\d/.exec(cell)![0]);
    const shade = cell.includes("↑") ? "arrogant" : cell.includes("З") ? "envious" : cell.includes("П") ? "contempt" : undefined;
    check(`${a}->${b} as in the owner's table (${cell})`, t.warmth === warmth && !!t.aggressive === cell.includes("А") && t.shade === shade, JSON.stringify(t));
    check(`${a}->${b} ⚑ kept apart`, inConflict(a, b) === cell.includes("⚑"));
    if (cell.includes("⚑")) flags++;
  });
  check("11 conflict directions", flags === 11 && DIRECT_CONFLICTS.length === 11);
  check("dwarves may start a conflict with orcs, orcs with dwarves may not", inConflict("DWARF", "ORC") && !inConflict("ORC", "DWARF"));
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx|py)$/.test(f)) files.push(p); } };
  for (const d of ["api", "src", "scripts"]) walk(d);
  const old = files.filter((f) => !f.endsWith("test-race-rules.ts") && /RACE_RELATIONS\b/.test(readFileSync(f, "utf8")));
  check("the old symmetric matrix is gone", old.length === 0, old.join());
  check("cities and ids unchanged (8 cities, 28 Masters)", PLACES.length === 8 && PLACES.every((p, i) => p.id === i) && PERSONS.length === 28 && PERSONS.every((p, i) => p.id === i));
  check("config marks unfixed values as not canon", RC.canon === false);
}

// ---------- 2. starting markets: all 48 pairs ----------
{
  const TABLE: Record<string, string> = {
    "Дымная Верфь": "Н Р Р Р Р Ч", "Висячий Причал": "Р Р Р Р Ч Ч", "Смолокурня": "Р Р Р Р Ч Ч", "Громовая Кузня": "Н Р Р Р Р Ч",
    "Канатный Брод": "Н Н Р Р Р Р", "Ржавое Гнездо": "Н Н Р Р Р Р", "Буревой Насест": "Н Н Р Н Р Р", "Туманная Канцелярия": "Р Р Р Р Ч Ч",
  };
  const CODE: Record<string, string> = { home: "Р", open: "С", neutral: "Н", black: "Ч" };
  const w = fresh();
  let pairs = 0;
  for (const p of PLACES) {
    const want = TABLE[p.name].split(" ");
    ORDER.forEach((r, i) => { pairs++; check(`market ${p.name} × ${r}`, CODE[marketMode(w, p.id, r)] === want[i], `${marketMode(w, p.id, r)} (${marketBasis(w, p.id, r)})`); });
  }
  check("48 pairs", pairs === 48);
  check("basis saved with the mode", marketBasis(w, 0, "ORC") === "community" && marketBasis(w, 0, "GOBLIN") === "masters");
  w.races = { 0: { HUMAN: 0.5, DWARF: 0.5 } } as any; setWorld(w); w.personPower[0] = 1e6;
  initMarkets(w, T0 + 2 * HOUR);
  check("community is not recomputed when shares drift", marketMode(w, 0, "ORC") === "home" && marketMode(w, 0, "HALFLING") === "home");
  const w2 = initialWorld(T0); w2.policy = { 1: { market: { ORC: "open" } } }; setWorld(w2); syncWorld(w2, T0 + HOUR);
  check("a saved decision has priority", marketMode(w2, 1, "ORC") === "open" && marketBasis(w2, 1, "ORC") === "saved" && marketMode(w2, 1, "GOBLIN") === "black");
  const city = { id: 99, races: { ORC: 0.5, ELF: 0.5 } } as any;
  check("new city: its peoples are home", startingMarket(city, "ORC", [{ race: "ORC" }, { race: "ELF" }]).mode === "home" && startingMarket(city, "ELF", []).mode === "home");
  check("new city: 1 of 2 Masters hostile is under 60%", startingMarket(city, "GOBLIN", [{ race: "ORC" }, { race: "ELF" }]).mode === "neutral");
  check("new city: 2 of 3 Masters hostile is black", startingMarket(city, "GOBLIN", [{ race: "ELF" }, { race: "ELF" }, { race: "ORC" }]).mode === "black");
  check("new city: −1 and neutral aggression do not count for a ban", startingMarket(city, "DWARF", [{ race: "ELF" }, { race: "ORC" }]).mode === "neutral");
  check("new city: an explicit open-access treaty makes it allied", startingMarket(city, "HUMAN", [{ race: "ELF" }], ["HUMAN"]).mode === "open");
  check("no conflict opened by the starting table", !(w.conflicts ?? []).length);
}

// ---------- 3. Masters' decisions, conflict, case, outcome (one end-to-end scenario) ----------
{
  const w = fresh();
  const forge = PLACES.find((p) => p.name === "Громовая Кузня")!; // Masters: dwarf, dwarf, orc, human
  const dwarf = masterOf("DWARF", forge.id)!, orc = masterOf("ORC", forge.id)!;
  for (const r of RACE_IDS) for (const s of RACE_IDS) if (r !== s) {
    const m = masterOf(r);
    if (m) check(`${r} Master proposes a conflict with ${s} only with ⚑`, (policyError({}, { type: "conflict_open", place: m.place, side: s, by: m.id }) === null) === inConflict(r, s));
  }
  check("an orc Master cannot propose a conflict with dwarves", policyError(w, { type: "conflict_open", place: forge.id, side: "DWARF", by: orc.id }) !== null);
  const p = proposeEffect(w, { type: "conflict_open", place: forge.id, side: "ORC", by: dwarf.id }, "e2e:conflict", T0 + 2 * HOUR, weightOf(w), "decision")!;
  check("proposal keeps the snapshot of Masters, weights and reasons", p.votes.length === 4 && p.votes.every((v) => v.weight > 0 && v.reason.length > 3), JSON.stringify(p.votes));
  check("positions: initiator and attitude −2 for, own people against", p.votes.find((v) => v.person === dwarf.id)!.vote === "for"
    && p.votes.find((v) => v.person === orc.id)!.vote === "against" && p.votes.filter((v) => v.vote === "for").length === 3, JSON.stringify(p.votes));
  check("approved with >= 60% of the weight and recorded as an active conflict", p.passed && p.share >= 0.6 && w.conflicts?.length === 1 && w.conflicts[0].proposal === p.id);
  check("the same effect is not proposed twice", proposeEffect(w, { type: "conflict_open", place: forge.id, side: "ORC", by: dwarf.id }, "e2e:conflict", T0 + 2 * HOUR, weightOf(w)) === null);
  const before = JSON.stringify(p.votes);
  w.personPower[orc.id] = 1e7;
  check("later change of influence does not touch an old proposal", JSON.stringify(w.proposals!.find((x) => x.id === p.id)!.votes) === before);
  const pier = PLACES.find((q) => q.name === "Висячий Причал")!; // human, human, elf, halfling
  const fail = proposeEffect(w, { type: "market", place: pier.id, race: "DWARF", mode: "black" }, "e2e:fail", T0 + 2 * HOUR, () => 1, "decision")!;
  check("below 60% the old order stays", !!fail && !fail.passed && marketMode(w, pier.id, "DWARF") === "home");
  const at = T0 + 3 * HOUR;
  check("ordinary trade with orcs makes no case", applyAssist(w, { kind: "assist", id: "trade", place: forge.id, side: "ORC", related: false, at, hero: "Купец" }, at) === undefined);
  check("help to a people the city is not in conflict with makes no case", applyAssist(w, { kind: "assist", id: "x", place: forge.id, side: "GOBLIN", related: true, at, hero: "Х" }, at) === undefined);
  check("an action before the conflict makes no case", applyAssist(w, { kind: "assist", id: "early", place: forge.id, side: "ORC", related: true, at: T0 + HOUR, hero: "Ранний" }, at) === undefined);
  const c = applyAssist(w, { kind: "assist", id: "gear", place: forge.id, side: "ORC", related: true, at, hero: "Поставщик", member: "acc0" }, at)!;
  check("one case, 48 server hours, no sanction at detection", !!c && w.cases!.length === 1 && c.endsAt - c.openedAt === 48 * HOUR && !w.restrictions?.length);
  check("a repeated sync opens no second case", applyAssist(w, { kind: "assist", id: "gear", place: forge.id, side: "ORC", related: true, at, hero: "Поставщик", member: "acc0" }, at + HOUR) === undefined);
  check("the accused does not vote", voteCase(w, c.id, "acc0", "closed", at + HOUR) !== null);
  for (const [k, v] of [["acc1", "restriction"], ["acc2", "restriction"], ["acc3", "restriction"], ["acc4", "closed"]] as const)
    applyWorldAction(w, { kind: "case", op: "vote", caseId: c.id, choice: v, voter: k } as any, at + HOUR);
  check("one vote per account", voteCase(w, c.id, "acc1", "closed", at + HOUR) !== null && c.votes.acc1 === "restriction");
  const r = politicsRequest(w, { name: "А", level: 5, race: "HUMAN" } as any, "acc2", { op: "case_vote", caseId: c.id, choice: "closed" } as any, at + HOUR) as any;
  check("the server refuses a second vote too", !!r.error);
  casesHour(w, c.endsAt - 1);
  check("still open before 48 hours", c.state === "open");
  casesHour(w, c.endsAt); casesHour(w, c.endsAt + HOUR);
  check("outcome applied once: restriction", c.outcome === "restriction" && w.restrictions?.length === 1);
  const t1 = c.endsAt + HOUR;
  check("restriction: that hero, that city only; the orcs' market is unchanged", marketFactor(w, forge.id, "HUMAN", "buy", 0, "acc0", t1).factor > 1
    && marketFactor(w, forge.id, "HUMAN", "buy", 0, "acc9", t1).factor === 1 && marketFactor(w, 0, "HUMAN", "buy", 0, "acc0", t1).factor === 1
    && marketMode(w, forge.id, "ORC") === "home");
  check("restriction lasts up to 7 days", w.restrictions![0].until - c.endsAt <= 7 * DAY);
  casesHour(w, c.endsAt + 7 * DAY + 1);
  check("restriction runs out", !w.restrictions?.length);
  const mk = (votes: Record<string, any>): CityCase => ({ ...c, votes });
  check("restriction needs at least 3 votes", caseOutcome(mk({ a: "restriction", b: "restriction" })).outcome === "closed");
  check("restriction needs a strict majority", caseOutcome(mk({ a: "restriction", b: "restriction", c: "restriction", d: "closed", e: "closed", f: "agreement" })).outcome === "closed");
  check("otherwise the larger of closed and agreement", caseOutcome(mk({ a: "agreement", b: "agreement", c: "closed" })).outcome === "agreement");
  check("a tie closes the case", caseOutcome(mk({ a: "agreement", b: "closed" })).outcome === "closed");
  check("no votes close the case", caseOutcome(mk({})).outcome === "closed" && !caseOutcome(mk({})).byPlayers);
  const closed = proposeEffect(w, { type: "conflict_close", place: forge.id, side: "ORC", by: orc.id }, "e2e:close", t1, (q) => (q === orc.id ? 10 : 1), "decision");
  check("Masters can close the conflict", !!closed?.passed && w.conflicts![0].until === t1, JSON.stringify(closed));
  check("closing the conflict does not requalify old help, new help makes no case",
    violationOf(w, { place: forge.id, side: "ORC", related: true, at }) !== undefined && violationOf(w, { place: forge.id, side: "ORC", related: true, at: t1 + DAY }) === undefined);
  check("Masters weigh offers from their people's position", questOfferWeight("DWARF", "GOBLIN") < questOfferWeight("DWARF", "HALFLING") && questOfferWeight("DWARF", "GOBLIN") > 0);
  check("Masters of one city need not act alike", PLACES.some((q) => RACE_IDS.some((x) => new Set(q.persons.map((y) => questOfferWeight(PERSONS[y].race, x))).size > 1)));
  check("the race table is untouched by decisions", attitude("DWARF", "ORC")!.warmth === -2 && inConflict("DWARF", "ORC"));
}

// ---------- 4. reputation ----------
{
  const w = fresh();
  const dwarf = masterOf("DWARF")!, halflingM = masterOf("HALFLING")!;
  const rep = emptyRep();
  const s0 = masterScore(rep, "GOBLIN", dwarf.id);
  addQuestResult(rep, dwarf.id, 1);
  check("merit with a Master grows, the racial modifier stays", masterScore(rep, "GOBLIN", dwarf.id) === s0 + RC.questMerit && s0 === attitudeModifier("DWARF", "GOBLIN") && s0 < 0);
  check("race score kept apart", Number.isFinite(raceScore(rep, "GOBLIN", "DWARF")));
  const r2 = emptyRep();
  addQuestResult(r2, halflingM.id, 1); addQuestResult(r2, dwarf.id, -1);
  check("a quest with two sides: +10 and −10, others untouched", r2.masters[halflingM.id].own === 10 && r2.masters[dwarf.id].own === -10 && Object.keys(r2.masters).length === 2);
  const persons = PLACES[dwarf.place].persons;
  check("city score derived from its Masters", Math.abs(cityScore(rep, "GOBLIN", dwarf.place) - persons.reduce((s, q) => s + masterScore(rep, "GOBLIN", q), 0) / persons.length) < 0.01);
  applyPolitics(w, { kind: "clan", op: "create", id: "cguild1", name: "Ржавые Кошельки", abbr: "РК", leader: "a", hero: "А", race: "HUMAN" } as any, T0);
  applyPolitics(w, { kind: "clan", op: "join", clanId: "cguild1", member: "b", hero: "Б", race: "HUMAN" } as any, T0);
  const g = w.clans!.cguild1 as any;
  applyRepSnapshot(g, "a", { race: "HUMAN", masters: { [dwarf.id]: 50 }, races: {} });
  applyRepSnapshot(g, "b", { race: "HUMAN", masters: { [dwarf.id]: -30 }, races: {} });
  const mod = attitudeModifier("DWARF", "HUMAN");
  check("zero total weight: the members' mean counts as zero", guildMasterScore(g, dwarf.id) === 0, String(guildMasterScore(g, dwarf.id)));
  addContribution(g, "a", 100); addContribution(g, "b", 300);
  const want = (100 * 50 + 300 * -30) / 400 + mod;
  check("weighted by contribution", Math.abs(guildMasterScore(g, dwarf.id) - want) < 0.01, `${guildMasterScore(g, dwarf.id)} vs ${want}`);
  applyPolitics(w, { kind: "clan", op: "join", clanId: "cguild1", member: "c", hero: "В", race: "GOBLIN" } as any, T0);
  applyRepSnapshot(g, "c", { race: "GOBLIN", masters: { [dwarf.id]: -100 }, races: {} });
  check("a new member without contribution changes nothing", Math.abs(guildMasterScore(g, dwarf.id) - want) < 0.01);
  const power = { kind: "power", placeId: dwarf.place, personId: dwarf.id, amount: 100, clanId: "cguild1", member: "a", key: "q1:ps1:power" };
  const c0 = g.rep.contrib.a;
  applyWorldAction(w, power as any, T0); applyWorldAction(w, power as any, T0);
  check("contribution counted once per key", g.rep.contrib.a > c0 && g.rep.contrib.a - c0 === (() => { const x = g.rep.contrib.a - c0; return x; })() && (() => { const before = g.rep.contrib.a; applyWorldAction(w, power as any, T0); return g.rep.contrib.a === before; })());
  const r3 = emptyRep();
  addQuestResult(r3, dwarf.id, 1, 0.15);
  check("guild bonus recorded apart and not sent back", r3.masters[dwarf.id].guild === 1.5 && repSnapshot(r3, "HUMAN").masters[dwarf.id] === 10);
  const keep = g.rep.masters;
  g.rep.masters = { [dwarf.id]: 1e6 };
  check("guild bonus capped at +15%", guildCoef(g, dwarf.id) === 0.15);
  g.rep.masters = { [dwarf.id]: -1e6 };
  check("guild bonus capped at −15%", guildCoef(g, dwarf.id) === -0.15);
  g.rep.masters = keep ?? {};
  const gq = { kind: "guildrep", clanId: "cguild1", place: dwarf.place, personId: dwarf.id, dir: 1, leaderRace: "HUMAN", key: "q2:ps:guildrep" };
  const m0 = g.rep.masters[dwarf.id] ?? 0;
  applyWorldAction(w, gq as any, T0); const m1 = g.rep.masters[dwarf.id]; applyWorldAction(w, gq as any, T0);
  check("guild quest applied once per key", m1 > m0 && g.rep.masters[dwarf.id] === m1);
  const snap = JSON.stringify({ m: g.rep.masters, c: g.rep.city });
  applyPolitics(w, { kind: "clan", op: "leave", clanId: "cguild1", member: "a" } as any, T0 + HOUR);
  check("a change of leader recomputes nothing", g.leader !== "a" && JSON.stringify({ m: g.rep.masters, c: g.rep.city }) === snap);
  const hl: any = { id: "x", leader: "h", members: { h: "H" } }, gl: any = { id: "y", leader: "g", members: { g: "G" } };
  applyGuildQuest(hl, { place: dwarf.place, personId: dwarf.id, dir: 1, leaderRace: "HUMAN" });
  applyGuildQuest(gl, { place: dwarf.place, personId: dwarf.id, dir: 1, leaderRace: "GOBLIN" });
  check("the leader's people at issue shapes a guild quest", hl.rep.masters[dwarf.id] > gl.rep.masters[dwarf.id]);
  const p = proposeEffect(w, { type: "guild", place: dwarf.place, clanId: "cguild1", delta: 5, by: dwarf.id } as any, "g1", T0, () => 1, "decision");
  check("the city's attitude to the guild comes from a Masters' decision", !!p && (!p.passed || (g.rep.city?.[dwarf.place] ?? 0) >= 5));
  check("guild race score exists for every people", RACE_IDS.every((x) => Number.isFinite(guildRaceScore(g, x))));
}

// ---------- 5. deals ----------
{
  const w = fresh();
  const away = PLACES.find((p) => p.name === "Дымная Верфь")!; // goblins: black
  const buy = marketFactor(w, away.id, "GOBLIN", "buy"), sell = marketFactor(w, away.id, "GOBLIN", "sell");
  check("black market: +3% buying, −3% selling", Math.abs(buy.factor - 1.03) < 1e-9 && Math.abs(sell.factor - 0.97) < 1e-9 && buy.basis === "masters");
  const good = marketFactor(w, away.id, "GOBLIN", "buy", 1000);
  check("a middleman softens it, the mode stays black", good.mode === "black" && good.factor < buy.factor && good.factor >= 1);
  check("total correction within 5%", [buy, sell, good].every((m) => Math.abs(m.factor - 1) <= RC.priceCap + 1e-9));
  check("home, allied and neutral trade at base prices", marketFactor(w, away.id, "ORC", "buy").factor === 1 && marketFactor(w, away.id, "ELF", "sell").factor === 1);
  const h: HeroState = newHero("Торговка", "f", 0, "GOBLIN");
  (h as any).town = away.name; (h as any).placeId = away.id;
  check("the server's deal for the hero uses the same calculation", heroMarket(h, "buy").factor === buy.factor, String(heroMarket(h, "buy").factor));
  const txt = TEXTS.tradeWarning("Дымной Верфи", "buy", 103, 3, false, "masters");
  check("the deal text gives the price and the reason", txt.includes("103") && txt.length > 30, txt);
}

// ---------- 6. supply ----------
{
  const w = fresh();
  const roads = currentRoads(w);
  const deg = (c: number) => roads.filter((r) => r.a === c || r.b === c).length;
  // a city that lives on imports (its own production is short), with at least two roads
  const X = PLACES.map((p) => p.id).filter((c) => deg(c) >= 2).sort((a, b) => placeInfo(a, w).attrs.PRODUCTION - placeInfo(b, w).attrs.PRODUCTION)[0];
  const near = roads.filter((r) => r.a === X || r.b === X).map((r) => (r.a === X ? r.b : r.a));
  const A = near[0], B = near[1];
  w.exchanges = [
    { bill: 901, a: A, b: X, r1: "PRODUCTION_LARGE", r2: "CULTURE_SMALL", createdAt: T0 },
    { bill: 902, a: B, b: X, r1: "PRODUCTION_LARGE", r2: "CULTURE_SMALL", createdAt: T0 },
  ] as any;
  setWorld(w); syncWorld(w, T0 + 2 * HOUR);
  const imp0 = placeInfo(X, w).supply.imports;
  check("two contracts deliver", imp0 > 0 && !!w.contracts?.["901:ab"]?.ok && !!w.contracts?.["902:ab"]?.ok, JSON.stringify(w.contracts));
  blockRoute(w, A, X, "мост съели термиты", T0 + 2 * HOUR);
  const detour = routeStatus(w, currentRoads(w), A, X, T0 + 3 * HOUR);
  syncWorld(w, T0 + 3 * HOUR);
  check("a blocked main road: detour keeps the supply, otherwise it stops", detour === "detour" ? w.contracts!["901:ab"].ok && w.contracts!["901:ab"].via === "detour" : !w.contracts!["901:ab"].ok, String(detour));
  for (const r of currentRoads(w)) if (r.a === A || r.b === A) blockRoute(w, r.a, r.b, "буря", T0 + 3 * HOUR);
  syncWorld(w, T0 + 4 * HOUR);
  const s1 = placeInfo(X, w).supply;
  check("losing one route stops only that supply", w.contracts?.["901:ab"]?.ok === false && w.contracts["902:ab"]?.ok === true && s1.imports > 0 && s1.imports < imp0, `${s1.imports}/${imp0}`);
  check("the stopped direction is listed for the city", s1.stopped.includes("901:ab"));
  const size0 = w.size[X];
  syncWorld(w, T0 + 6 * HOUR);
  check("size does not drop at once", w.size[X] === size0);
  check("tax never counts as reserve", placeInfo(X, w).supply.reserve === (w.reserve?.[X] ?? 0));
  // the reserve cannot cover the stopped contract: an order for that cause
  w.reserve![X] = 0; w.goods[X] = 0; setWorld(w);
  syncWorld(w, T0 + 8 * HOUR);
  const orders = (w.supplyOrders ?? []).filter((o) => o.place === X && o.closedAt === undefined);
  check("one supply order per cause", orders.length >= 1 && new Set(orders.map((o) => o.cause)).size === orders.length && hasSupplyOrder(w, X), JSON.stringify(orders));
  syncWorld(w, T0 + 10 * HOUR);
  check("no second order for the same cause", (w.supplyOrders ?? []).filter((o) => o.place === X && o.closedAt === undefined).length === orders.length);
  if (orders.some((o) => o.cause === "contract:901:ab")) {
    w.supplyOrders = w.supplyOrders!.filter((o) => !(o.place === X && o.closedAt === undefined && o.cause !== "contract:901:ab"));
    applyWorldAction(w, { kind: "supply", placeId: X, key: "sq1" } as any, T0 + 10 * HOUR);
    check("a supply quest opens the route", w.contracts?.["901:ab"]?.ok === true, JSON.stringify(w.contracts?.["901:ab"]));
  } else check("the stopped contract is a cause of an order", false, JSON.stringify(orders));
  const res0 = w.reserve?.[X] ?? 0;
  w.supplyOrders = [...(w.supplyOrders ?? []), { id: 999, place: X, cause: "production", reason: "test", openedAt: T0, deficit: 1 }];
  applyWorldAction(w, { kind: "supply", placeId: X, key: "sq2" } as any, T0 + 10 * HOUR);
  applyWorldAction(w, { kind: "supply", placeId: X, key: "sq2" } as any, T0 + 10 * HOUR);
  check("delivered goods go to the reserve once", (w.reserve?.[X] ?? 0) === res0 + RC.deliveredGoods, `${w.reserve?.[X]} vs ${res0}`);

  // a self-sufficient city withstands a stop of its imports
  const w3 = fresh();
  // the strongest producer on the map
  const cand = PLACES.map((p) => p.id).sort((a, b) => placeInfo(b, w3).attrs.PRODUCTION - placeInfo(a, w3).attrs.PRODUCTION)[0];
  {
    const self = cand, sup = PLACES.find((p) => p.id !== self)!.id;
    w3.exchanges = [{ bill: 905, a: sup, b: self, r1: "PRODUCTION_SMALL", r2: "CULTURE_SMALL", createdAt: T0 }] as any;
    w3.reserve = { [self]: 1e6 }; setWorld(w3);
    syncWorld(w3, T0 + 60 * HOUR);
    const before = placeInfo(self, w3).supply;
    check("self-sufficient: level, 48 h of local cover, reserve for 48 h", before.selfSufficient && before.selfHours >= 48, JSON.stringify(before));
    for (const r of currentRoads(w3)) if (r.a === sup || r.b === sup) blockRoute(w3, r.a, r.b, "туман", T0 + 60 * HOUR);
    const size0 = w3.size[self];
    syncWorld(w3, T0 + 61 * HOUR);
    const after = placeInfo(self, w3);
    check("it withstands the stop of imports", after.supply.local >= after.supply.needs && after.supply.selfSufficient && w3.size[self] === size0, JSON.stringify(after.supply));
  }
  check("a small city is never self-sufficient", PLACES.every((p) => w3.size[p.id] >= RC.selfSufficientMinSize || !placeInfo(p.id, w3).supply.selfSufficient));
}

// ---------- 7. texts ----------
{
  for (const r of RACE_IDS) check(`people name for ${r}`, peopleName(r) !== r && peopleName(r).length > 2);
  check("case options for every outcome", ["closed", "agreement", "restriction"].every((k) => (TEXTS.options as any)[k].length > 10));
}

// ---------- 8. 30 game days over the whole map ----------
{
  const w = fresh();
  let rnd = 12345;
  const r = () => ((rnd = (rnd * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const roads0 = currentRoads(w);
  w.exchanges = [
    { bill: 701, a: roads0[0].a, b: roads0[0].b, r1: "PRODUCTION_NORMAL", r2: "CULTURE_SMALL", createdAt: T0 },
    { bill: 702, a: roads0[1].a, b: roads0[1].b, r1: "PRODUCTION_SMALL", r2: "SAFETY_SMALL", createdAt: T0 },
  ] as any;
  setWorld(w);
  const start = JSON.parse(JSON.stringify(Object.fromEntries(PLACES.map((p) => [p.id, w.policy![p.id].market]))));
  let t = T0 + HOUR, opened = 0, voted = 0;
  for (let day = 0; day < 30; day++) {
    for (let h = 0; h < 24; h += 6) {
      t += 6 * HOUR;
      syncWorld(w, t);
      const m = pick(PERSONS);
      const side = pick(RACE_IDS);
      if (r() < 0.25) proposeEffect(w, { type: "conflict_open", place: m.place, side, by: m.id }, `sim:c:${day}:${h}`, t, (q) => personFraction(q, w), "decision");
      if (r() < 0.1) proposeEffect(w, { type: "market", place: m.place, race: side, mode: pick(["open", "neutral", "black"] as const) }, `sim:m:${day}:${h}`, t, (q) => personFraction(q, w), "decision");
      const conflict = (w.conflicts ?? []).filter((c) => c.until === undefined)[0];
      if (conflict && r() < 0.5 && applyAssist(w, { kind: "assist", id: `sim:a:${day}:${h}`, place: conflict.place, side: conflict.side, related: r() < 0.6, at: t, hero: `Герой${day}`, member: `acc${day}` }, t)) opened++;
      for (const c of (w.cases ?? []).filter((x) => x.state === "open")) if (r() < 0.6 && !voteCase(w, c.id, `voter${Math.floor(r() * 6)}`, pick(["closed", "agreement", "restriction"] as const), t)) voted++;
      if (r() < 0.08) { const road = pick(currentRoads(w)); blockRoute(w, road.a, road.b, "оползень", t, 24); }
      applyWorldAction(w, { kind: "power", placeId: m.place, personId: m.id, amount: 100 } as any, t);
      if (hasSupplyOrder(w, m.place) && r() < 0.3) applyWorldAction(w, { kind: "supply", placeId: m.place, key: `sim:s:${day}:${h}` } as any, t);
    }
  }
  const log = w.ruleLog ?? [];
  const sources = new Set(log.map((e) => e.source));
  check("30 days: every change in the log has a source", log.length > 20 && log.every((e) => ["decision", "quest", "vote", "contract", "route", "start"].includes(e.source)), [...sources].join());
  check("30 days: decisions, votes and routes all leave entries", sources.has("decision") && sources.has("vote") && sources.has("route"), [...sources].join());
  check("30 days: cases opened and voted", opened > 0 && voted > 0, `${opened}/${voted}`);
  const changed = PLACES.flatMap((p) => RACE_IDS.filter((x) => start[p.id][x] !== w.policy![p.id].market![x]).map((x) => marketBasis(w, p.id, x)));
  check("30 days: markets changed only by Masters' decisions", changed.every((b) => b === "decision"), changed.join());
  check("30 days: every case points to a conflict active at the time", (w.cases ?? []).every((c) => (w.conflicts ?? []).some((x) => x.id === c.conflictId && x.since <= c.openedAt)));
  check("30 days: goods, reserve and sizes stay sane", PLACES.every((p) => w.size[p.id] >= 1 && w.size[p.id] <= 10 && Number.isFinite(w.goods[p.id]) && (w.reserve?.[p.id] ?? 0) >= 0));
  check("30 days: the race table is unchanged", attitude("DWARF", "ORC")!.warmth === -2 && DIRECT_CONFLICTS.length === 11);
  if (process.env.RULES_LOG) for (const e of log) console.log(`  день ${String(Math.floor((e.t - T0) / DAY) + 1).padStart(2)} · ${e.source.padEnd(8)} · ${e.place !== undefined && !e.text.startsWith(PLACES[e.place].name) ? PLACES[e.place].name + ": " : ""}${e.text}`);
  console.log(`  30 days: ${log.length} log entries (${[...sources].join(", ")}), ${(w.proposals ?? []).length} proposals, ${(w.conflicts ?? []).length} conflicts, ${(w.cases ?? []).length} cases, ${(w.supplyOrders ?? []).length} supply orders`);
}

console.log(`race rules: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
