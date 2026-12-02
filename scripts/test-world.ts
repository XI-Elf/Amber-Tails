// Living landscape checks: run with `npm test`. Plain assertions, no framework.
import {
  addExplore, applyWorldAction, buildRoad, currentRoads, getWorld, initialWorld, isKnown, knownRegions, landGrid, PLACES, planRoad,
  removeRoad, roadCells, route, setWorld, syncWorld, terrainAt, hexInfo, type WorldState,
} from "../api/_lib/world.js";
import { politicsRequest } from "../api/_lib/politics.js";
import { AREA_KINDS, placeLabels, regionCells } from "../src/mapLabels.js";
import { baseTerrain, cellIndex, hexDist, hexNeighbors, MADE_TERRAINS, stepHex } from "../api/_lib/landscape.js";
import { KNOWN0, MAP_H, MAP_W, RIVERS } from "../api/_lib/world_data.js";

let failed = 0, passed = 0;
function check(name: string, ok: boolean, info = "") {
  if (ok) passed++; else { failed++; console.error(`✗ ${name} ${info}`); }
}
const HOUR = 3600_000;
const made = (w: WorldState) => landGrid(w).flat().filter((t) => (MADE_TERRAINS as readonly string[]).includes(t)).length;
const knownCount = (w: WorldState) => { let n = 0; for (let i = 0; i < MAP_W * MAP_H; i++) if (isKnown(i, w)) n++; return n; };

// hex geometry
check("hexDist to self", hexDist(10, 10, 10, 10) === 0);
for (const [x, y] of [[10, 10], [11, 11], [1, 5], [20, 7]]) {
  check(`six neighbours at distance 1 (${x},${y})`, hexNeighbors(x, y).length === 6 && hexNeighbors(x, y).every(([a, b]) => hexDist(x, y, a, b) === 1));
  for (const ch of "rlqezc") { const [a, b] = stepHex(x, y, ch); check(`step ${ch} is a neighbour`, hexDist(x, y, a, b) === 1); }
}
for (const r of RIVERS) check(`river ${r.name} is continuous`, r.cells.every(([x, y], i) => i === 0 || hexDist(x, y, r.cells[i - 1][0], r.cells[i - 1][1]) === 1));

// the start: an old row from the database (no landscape fields) is upgraded in place
const old = initialWorld(Date.UTC(2026, 0, 1)) as WorldState;
const oldRow: WorldState = JSON.parse(JSON.stringify(old));
delete oldRow.land; delete oldRow.known; delete oldRow.roads; delete oldRow.explore; delete oldRow.events;
setWorld(oldRow);
const w = getWorld();
check("upgrade fills roads", (w.roads?.length ?? 0) > 0);
check("upgrade settles land around cities", Object.keys(w.land ?? {}).length > 50, String(Object.keys(w.land ?? {}).length));
check("known world starts as the Ledge", knownCount(w) === (KNOWN0[2] - KNOWN0[0]) * (KNOWN0[3] - KNOWN0[1]));
check("terra incognita outside the Ledge", terrainAt(0, 0) === "UNKNOWN" && terrainAt(KNOWN0[0], KNOWN0[1]) !== "UNKNOWN");
check("cities have made land around them", made(w) > 20, String(made(w)));
check("big cities have suburbs", landGrid().flat().includes("SUBURB"));

// roads: each one leads from its city a to its city b over known land, and every city is reachable
for (const r of currentRoads()) {
  const cells = roadCells(r, true);
  const [x, y] = cells[cells.length - 1];
  check(`road ${r.a}-${r.b} ends at its city`, x === PLACES[r.b].x && y === PLACES[r.b].y);
  check(`road ${r.a}-${r.b} avoids lakes and the unknown`, cells.every(([cx, cy]) => !["LAKE", "UNKNOWN"].includes(terrainAt(cx, cy))));
}
for (const p of PLACES) check(`route 0 -> ${p.name}`, route(0, p.id).places.at(-1) === p.id || p.id === 0);

// cities develop land over time
const w2: WorldState = JSON.parse(JSON.stringify(w));
setWorld(w2);
const before = made(w2);
for (const p of PLACES) { w2.size[p.id] = 10; w2.goods[p.id] = 3000; }
for (let h = 1; h <= 96; h++) {
  for (const p of PLACES) w2.goods[p.id] = 3000; // keep sizes fixed
  syncWorld(w2, w2.updatedAt + HOUR);
}
setWorld(w2);
check("grown cities develop more land", made(w2) > before + 30, `${before} -> ${made(w2)}`);
const shrunk: WorldState = JSON.parse(JSON.stringify(w2));
setWorld(shrunk);
for (let h = 1; h <= 30; h++) { for (const p of PLACES) { shrunk.size[p.id] = 1; shrunk.goods[p.id] = 3000; } syncWorld(shrunk, shrunk.updatedAt + HOUR); }
setWorld(shrunk);
check("abandoned land slowly goes wild", made(shrunk) < made(w2), `${made(w2)} -> ${made(shrunk)}`);

// exploration: quests for a city open unknown cells next to the known world
const w3: WorldState = JSON.parse(JSON.stringify(old));
setWorld(w3);
const k0 = knownCount(w3);
for (let i = 0; i < 400; i++) applyWorldAction(w3, { kind: "power", placeId: 4, amount: 300 }, w3.updatedAt);
setWorld(w3);
check("quests open new land", knownCount(w3) > k0 + 5, `${k0} -> ${knownCount(w3)}`);
check("new cells border the known world", (w3.known ?? []).every((i) => hexNeighbors(i % MAP_W, Math.floor(i / MAP_W)).some(([x, y]) => isKnown(cellIndex(x, y), w3))));
check("west city explores to the west", (w3.known ?? []).every((i) => i % MAP_W < KNOWN0[0] + 3 || Math.floor(i / MAP_W) < KNOWN0[1]), JSON.stringify(w3.known?.slice(0, 5)));
for (let i = 0; i < 3000; i++) addExplore(w3, 9, 5);
setWorld(w3);
check("discoveries make it into the chronicle", (w3.events ?? []).some((e) => e.text.includes("открыли новые земли")), JSON.stringify(w3.events?.slice(-2)));
check("discovered regions get labels", knownRegions().length > knownRegions(old).length);

// roads can be re-planned and removed, never cutting a city off
const w4: WorldState = JSON.parse(JSON.stringify(old));
setWorld(w4);
const n4 = currentRoads().length;
check("plan a new road", planRoad(2, 4) !== null);
check("build a new road", buildRoad(w4, 2, 4) && currentRoads().length === n4 + 1);
check("new road is used for routes", route(2, 4).places.length === 2);
check("rebuild keeps the count", buildRoad(w4, 2, 4) && currentRoads().length === n4 + 1);
const leaf = PLACES.find((p) => currentRoads().filter((r) => r.a === p.id || r.b === p.id).length === 1);
if (leaf) {
  const r = currentRoads().find((x) => x.a === leaf.id || x.b === leaf.id)!;
  check("can't cut a city off", !removeRoad(w4, r.a, r.b));
}
check("remove the new road", removeRoad(w4, 2, 4) && currentRoads().length === n4);

// every hex has its own information
{
  const w5: WorldState = JSON.parse(JSON.stringify(old));
  setWorld(w5);
  const c = PLACES[0];
  const info = hexInfo(c.x + 1, c.y);
  check("hex has a name", info.name.length > 5 && info.known, info.name);
  check("city hex is named after the city", hexInfo(c.x, c.y).name === c.name && hexInfo(c.x, c.y).city === 0);
  check("hex knows terrain, safety and transport", !!info.terrainName && info.safety > 0 && info.transport > 0);
  check("developed hex knows its developer", hexInfo(c.x + 1, c.y).development === 0 || hexInfo(c.x + 1, c.y).developer !== undefined);
  check("names differ between hexes", new Set([0, 1, 2, 3, 4, 5].map((d) => hexInfo(c.x - d, c.y + 2).name)).size > 2);
  const road = currentRoads()[0], mid = roadCells(road, true)[2];
  check("hex on a road lists it", hexInfo(mid[0], mid[1]).roads.length > 0);
  const river = RIVERS[0].cells[3];
  check("hex on a river names it", hexInfo(river[0], river[1]).river === RIVERS[0].name);
  check("unknown hex", !hexInfo(0, 0).known && hexInfo(0, 0).terrain === "UNKNOWN");
}

// tickets in the Book of Fates: expeditions into the unknown and legends of hexes
{
  const HOURS = 3600_000;
  let now = Date.UTC(2026, 0, 1);
  const w6: WorldState = initialWorld(now);
  setWorld(w6);
  const hero = { name: "Картограф", level: 12, race: "HUMAN", clanId: null };
  const ask = (key: string, body: Record<string, unknown>) => {
    const r = politicsRequest(w6 as any, hero, key, body, now);
    for (const a of r.actions ?? []) applyWorldAction(w6, a as any, now);
    return r;
  };
  const target = cellIndex(KNOWN0[0] - 3, KNOWN0[1] + 12), far = cellIndex(0, 0), knownCell = cellIndex(PLACES[4].x + 1, PLACES[4].y);
  check("expedition needs a purpose", !!ask("a", { op: "bill_create", type: "EXPEDITION", placeId: 4, value: target, text: "туда" }).error);
  check("expedition can't go too far", !!ask("a", { op: "bill_create", type: "EXPEDITION", placeId: 4, value: far, text: "Посмотреть, что лежит на самом краю света." }).error);
  check("expedition can't go to known land", !!ask("a", { op: "bill_create", type: "EXPEDITION", placeId: 4, value: knownCell, text: "Посмотреть, что лежит на самом краю света." }).error);
  check("expedition ticket accepted", !ask("a", { op: "bill_create", type: "EXPEDITION", placeId: 4, value: target, text: "Говорят, за Чащей растут шипы, которые цветут долгами. Проверим." }).error);
  check("one ticket per hex", !!ask("b", { op: "bill_create", type: "EXPEDITION", placeId: 8, value: target, text: "Говорят, за Чащей растут шипы, которые цветут долгами. Проверим." }).error);
  check("legend ticket accepted", !ask("b", { op: "bill_create", type: "HEX_LEGEND", placeId: 4, value: knownCell, name: "Поляна Первой Ссоры",
    text: "Здесь два туманника спорили, чей туман гуще, и спорят до сих пор." }).error);
  const bills = (w6 as any).bills as any[];
  for (const b of bills) for (const k of ["c", "d", "e"]) ask(k, { op: "bill_vote", billId: b.id, vote: 1 });
  const k0 = knownCount(w6);
  for (let i = 0; i < 4 * 24 + 2; i++) { now += HOURS; syncWorld(w6, now); }
  setWorld(w6);
  check("bills resolved", bills.every((b) => b.state !== "voting"), JSON.stringify(bills.map((b) => [b.type, b.state, b.result])));
  check("expedition opened the target", isKnown(target, w6) && knownCount(w6) > k0, `${k0} -> ${knownCount(w6)}`);
  check("expedition legend stays on the target", hexInfo(target % MAP_W, Math.floor(target / MAP_W)).record?.legend?.includes("шипы") === true);
  check("legend renames the hex", hexInfo(knownCell % MAP_W, Math.floor(knownCell / MAP_W)).name === "Поляна Первой Ссоры");
  check("chronicle tells about both", (w6.events ?? []).some((e) => e.text.includes("Экспедиция")) && (w6.events ?? []).some((e) => e.text.includes("Поляна Первой Ссоры")));
}

// region names are placed inside their regions
{
  const w7: WorldState = initialWorld(Date.UTC(2026, 0, 1));
  setWorld(w7);
  const regs = knownRegions(), owner = regionCells(regs, baseTerrain, (i) => isKnown(i, w7));
  const labels = placeLabels(regs, owner, (t) => t.length * 0.56, () => 1.15);
  check("every known area gets a label", labels.length === regs.filter((r) => AREA_KINDS.has(r.kind)).length, String(labels.length));
  check("labels on the start map fit at a readable size", labels.every((l) => l.size >= 0.6), JSON.stringify(labels.map((l) => [l.name, l.size.toFixed(2)])));
  check("a region's cells are known cells", [...owner].every((o, i) => o < 0 || isKnown(i, w7)));
}

console.log(`world: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
