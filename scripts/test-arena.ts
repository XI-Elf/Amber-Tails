// Arena (PvP 1×1): run with `npm test`. Plain assertions, no framework.
import {
  abilityChance, arenaRequest, arenaView, deliverArenaResults, emptyArena, MAX_TURNS, REQUEST_TTL_MS, syncArena, TURN_SEC, usePvpAbility,
  type ArenaState,
} from "../api/_lib/arena.js";
import { arenaBot, newHero } from "../api/_lib/engine.js";

let failed = 0, passed = 0;
function check(name: string, ok: boolean, info = "") {
  if (ok) passed++; else { failed++; console.error(`✗ ${name} ${info}`); }
}
let now = 1_800_000_000_000;
const hero = (name: string, level: number) => { const h = arenaBot(name, level, now); h.diary = []; h.chronicle = []; return h; };

// The Tale formulas
check("ice chance grows with energy", abilityChance("ice", 5, 1) === 0.5 && abilityChance("ice", 20, 1) === 1 && abilityChance("ice", 10, 2) === 0.5);
check("blood chance falls with energy", abilityChance("blood", 0, 1) === 1 && abilityChance("blood", 60, 1) === 0.4 && abilityChance("blood", 150, 1) === 0.01);

// matchmaking
const w: ArenaState = emptyArena();
const A = hero("Ада", 12), Bh = hero("Бран", 14), C = hero("Цвет", 30);
check("info needs no hero", !arenaRequest(w, "ka", null, { op: "info" }, now).error);
check("call", !arenaRequest(w, "ka", A, { op: "call" }, now).error && w.requests.length === 1);
check("second call refreshes", !arenaRequest(w, "ka", A, { op: "call" }, now).error && w.requests.length === 1);
check("own request can't be accepted", !!arenaRequest(w, "ka", A, { op: "accept", id: w.requests[0].id }, now).error);
const view0 = arenaView(w, "kb", Bh.level);
check("view hides keys", !JSON.stringify(view0).includes("\"ka\"") && view0.requests[0].rated && !view0.requests[0].mine);
check("accept", !arenaRequest(w, "kb", Bh, { op: "accept", id: w.requests[0].id }, now).error && w.requests.length === 0 && w.battles.length === 1);
const b = w.battles[0];
check("rated pair (Δlevel 2)", b.rated && b.a.hp === b.a.maxHp && b.b.hp === b.b.maxHp);
check("busy hero can't call", !!arenaRequest(w, "ka", A, { op: "call" }, now).error);
check("no energy at start", usePvpAbility(b, 0, "ice", now) === "Недостаточно энергии");

// battle runs by itself as time passes
now += 10 * TURN_SEC * 1000;
const synced = syncArena(w, now);
check("sync advances turns", synced && b.turn === 10, `${synced} ${b.turn} ${b.state} ${w.battles.length}`);
check("energy grows", b.a.pvp.energy > 0 && b.a.pvp.effectiveness < 300);
check("ability by key", !arenaRequest(w, "ka", null as any, { op: "ability", ability: "blood" }, now).error && b.a.pvp.energy === 0);
check("say", !arenaRequest(w, "kb", null as any, { op: "say", text: "  За   Уступ!  " }, now).error && b.log.at(-1)!.text.endsWith("«За Уступ!»"));
now += (MAX_TURNS + 5) * TURN_SEC * 1000;
syncArena(w, now);
check("battle finishes", b.state === "done" && b.winner !== undefined && b.turn <= MAX_TURNS, `turn ${b.turn}`);
check("stats for both", w.stats.ka?.battles === 1 && w.stats.kb?.battles === 1 && w.stats.ka.wins + w.stats.kb.wins + w.stats.ka.draws === 1);
check("inbox for both", w.inbox.ka?.length === 1 && w.inbox.kb?.length === 1);
const realA = newHero("Ада", "f", now);
check("delivery", deliverArenaResults(realA, w, "ka") && realA.stats.pvp?.battles === 1 && realA.chronicle.some((e) => e.text.startsWith("Арена:")));
check("delivery is idempotent", !deliverArenaResults(realA, w, "ka") && realA.stats.pvp?.battles === 1);

// unrated: big level gap and bots
check("call 2", !arenaRequest(w, "kc", C, { op: "call" }, now).error);
check("accept with gap", !arenaRequest(w, "ka", A, { op: "accept", id: w.requests[0].id }, now).error);
const b2 = w.battles.find((x) => x.state === "running")!;
check("level gap → not rated", !b2.rated);
check("bot battle refused while fighting", !!arenaRequest(w, "ka", A, { op: "bot" }, now).error);
check("bot battle", !arenaRequest(w, "kb", Bh, { op: "bot" }, now).error);
const b3 = w.battles.find((x) => x.state === "running" && (x.a.key === "kb" || x.b.key === "kb"))!;
check("bot is same level, unrated", b3.a.level === Bh.level && !!b3.a.bot && !b3.rated);
now += (MAX_TURNS + 5) * TURN_SEC * 1000;
syncArena(w, now);
check("unrated duels don't touch stats", w.stats.ka.battles === 1 && w.stats.kb.battles === 1 && !w.stats.kc);
check("but results still come", w.inbox.kc?.length === 1 && w.inbox.kb.length === 2);

// requests expire, finished battles leave the list
arenaRequest(w, "ka", A, { op: "call" }, now);
now += REQUEST_TTL_MS + 1;
syncArena(w, now);
check("stale requests and old battles are dropped", w.requests.length === 0 && w.battles.length === 0);
check("leave without request", !!arenaRequest(w, "ka", null as any, { op: "leave" }, now).error);

// balance: equal heroes win about half of the time, duels last minutes like in The Tale
let wins = 0, turns = 0, n = 0, maxed = 0;
for (let i = 0; i < 200; i++) {
  const ww = emptyArena(); const t0 = now;
  const h1 = hero("Раз", 20), h2 = hero("Два", 20);
  arenaRequest(ww, "x", h1, { op: "call" }, t0);
  arenaRequest(ww, "y", h2, { op: "accept", id: ww.requests[0].id }, t0);
  syncArena(ww, t0 + (MAX_TURNS + 1) * TURN_SEC * 1000);
  const bb = ww.recent[0];
  if (bb.winner === 0) wins++;
  if (bb.turns >= MAX_TURNS) maxed++;
  turns += bb.turns; n++;
}
const avg = turns / n;
console.log(`level 20 duels: first side won ${wins}/${n}, average ${avg.toFixed(0)} turns (${(avg * TURN_SEC / 60).toFixed(1)} min), stopped by limit ${maxed}`);
check("fair duels", wins > 60 && wins < 140, String(wins));
check("duels take a few minutes", avg > 6 && avg < 200, String(avg));
check("limit is rare", maxed < 10, String(maxed));

// race relations: a people in open conflict with the other hits a little harder (dwarves -> orcs, one-way)
{
  let dwarf = 0, said = 0; const N = 400;
  for (let i = 0; i < N; i++) {
    const ww = emptyArena(); const t0 = now;
    const h1 = hero("Гном", 20), h2 = structuredClone(h1);
    h1.race = "DWARF"; h2.race = "ORC"; h2.name = "Орк";
    const first = i % 2 === 0;
    arenaRequest(ww, "x", first ? h1 : h2, { op: "call" }, t0);
    arenaRequest(ww, "y", first ? h2 : h1, { op: "accept", id: ww.requests[0].id }, t0);
    const log = ww.battles[0].log.map((l) => l.text).join("\n");
    if (log.includes("гномы против орки") && !log.includes("орки против гномы")) said++;
    syncArena(ww, t0 + (MAX_TURNS + 1) * TURN_SEC * 1000);
    const bb = ww.recent[0];
    if (bb.winner === (first ? 0 : 1)) dwarf++;
  }
  console.log(`twins, dwarf vs orc: dwarf won ${dwarf}/${N}`);
  check("conflict bonus tilts twin duels", dwarf > N * 0.53 && dwarf < N * 0.75, String(dwarf));
  check("conflict announced one-way", said === N, String(said));
}

// the Keeper's abilities decide the duel: spending energy on «Кровь» every turn beats a passive Keeper
let active = 0;
for (let i = 0; i < 100; i++) {
  const ww = emptyArena(); let t = now;
  arenaRequest(ww, "x", hero("Раз", 20), { op: "call" }, t);
  arenaRequest(ww, "y", hero("Два", 20), { op: "accept", id: ww.requests[0].id }, t);
  const bb = ww.battles[0];
  while (bb.state === "running") {
    t += TURN_SEC * 1000; syncArena(ww, t);
    if (bb.state === "running" && bb.b.pvp.energy > 0) arenaRequest(ww, "y", null, { op: "ability", ability: "blood" }, t);
  }
  if (bb.winner === 1) active++;
}
console.log(`active Keeper (Кровь every turn) won ${active}/100`);
check("abilities matter", active > 70, String(active));

console.log(`arena: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
