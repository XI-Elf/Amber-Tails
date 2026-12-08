// Living landscape checks: run with `npm test`. Plain assertions, no framework.
import {
  applyWorldAction, buildRoad, currentRoads, getWorld, initialWorld, isKnown, knownRegions, landGrid, PLACES, planRoad,
  removeRoad, roadCells, route, hexLabel, setWorld, syncWorld, terrainAt, hexInfo, type WorldState,
  CITY_LAYOUT, OLD_PERSON_TO_NEW, OLD_PLACE_TO_NEW, PERSONS, placeByName, RACE_RELATIONS, worldSummary,
} from "../api/_lib/world.js";
import { migrate, newHero } from "../api/_lib/engine.js";
import { politicsRequest } from "../api/_lib/politics.js";
import { AREA_KINDS, placeLabels, regionCells } from "../src/mapLabels.js";
import { baseTerrain, cellIndex, hexCenter, HEX_ROW, hexDist, hexNeighbors, MADE_TERRAINS, stepHex } from "../api/_lib/landscape.js";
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

// automatic exploration happens once a week and follows guild emissary influence
const sunday = Date.UTC(2026, 0, 4, 23);
const w3: WorldState = initialWorld(sunday);
setWorld(w3);
const k0 = knownCount(w3);
for (let i = 0; i < 400; i++) applyWorldAction(w3, { kind: "power", placeId: 5, amount: 300 }, w3.updatedAt);
check("quests do not open land immediately", knownCount(w3) === k0);
syncWorld(w3, sunday + HOUR);
check("no guild influence means no weekly discovery", knownCount(w3) === k0);
w3.clans = { guild: { id: "guild", name: "Канатчики", abbr: "КН", createdAt: sunday, leader: "member", members: { member: "Герой" }, points: 0 } };
w3.emissaries = [{ id: 1, clan: "guild", name: "Посланник", gender: "m", race: "HUMAN", place: 5, createdAt: sunday, health: 5000, maxHealth: 5000, power: 10000, abilities: {}, events: [] }];
syncWorld(w3, sunday + 7 * 24 * HOUR);
check("no land opens before next weekly boundary", knownCount(w3) === k0);
syncWorld(w3, sunday + 7 * 24 * HOUR + HOUR);
check("guild influence opens land on next Monday", knownCount(w3) > k0 && knownCount(w3) <= k0 + 3);
const afterWeek = knownCount(w3);
syncWorld(w3, sunday + 7 * 24 * HOUR + HOUR);
check("same weekly boundary cannot open land twice", knownCount(w3) === afterWeek);
check("new cells border the known world", (w3.known ?? []).every((i) => hexNeighbors(i % MAP_W, Math.floor(i / MAP_W)).some(([x, y]) => isKnown(cellIndex(x, y), w3))));
check("guild discovers near its strongest city", (w3.known ?? []).every((i) => i % MAP_W < KNOWN0[0] + 3 || Math.floor(i / MAP_W) >= KNOWN0[3] - 1), JSON.stringify(w3.known?.slice(0, 5)));
check("discoveries make it into the chronicle", (w3.events ?? []).some((e) => e.text.includes("гильдия") && e.text.includes("новых земель")));
check("discovered regions get labels", knownRegions().length >= knownRegions(old).length);

// roads can be re-planned and removed, never cutting a city off
const w4: WorldState = JSON.parse(JSON.stringify(old));
setWorld(w4);
const n4 = currentRoads().length;
check("plan a new road", planRoad(2, 3) !== null);
check("build a new road", buildRoad(w4, 2, 3) && currentRoads().length === n4 + 1);
check("new road is used for routes", route(2, 3).places.length === 2);
check("rebuild keeps the count", buildRoad(w4, 2, 3) && currentRoads().length === n4 + 1);
const leaf = PLACES.find((p) => currentRoads().filter((r) => r.a === p.id || r.b === p.id).length === 1);
if (leaf) {
  const r = currentRoads().find((x) => x.a === leaf.id || x.b === leaf.id)!;
  check("can't cut a city off", !removeRoad(w4, r.a, r.b));
}
check("remove the new road", removeRoad(w4, 2, 3) && currentRoads().length === n4);

// every hex has its own information
{
  const w5: WorldState = JSON.parse(JSON.stringify(old));
  setWorld(w5);
  const c = PLACES[0];
  const info = hexInfo(c.x + 1, c.y);
  check("an unnamed hex has no name of its own", info.name === "" && info.known, info.name);
  check("an unnamed hex is called by terrain and coordinates", hexLabel(info).toLowerCase() === `${info.terrainName} (${c.x + 1}, ${c.y})`.toLowerCase(), hexLabel(info));
  check("city hex is named after the city", hexInfo(c.x, c.y).name === c.name && hexInfo(c.x, c.y).city === 0);
  check("hex knows terrain, safety and transport", !!info.terrainName && info.safety > 0 && info.transport > 0);
  check("developed hex knows its developer", hexInfo(c.x + 1, c.y).development === 0 || hexInfo(c.x + 1, c.y).developer !== undefined);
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
  const target = cellIndex(KNOWN0[0] - 3, KNOWN0[1] + 12), far = cellIndex(0, 0), knownCell = cellIndex(PLACES[2].x + 1, PLACES[2].y);
  check("expedition needs a purpose", !!ask("a", { op: "bill_create", type: "EXPEDITION", placeId: 2, value: target, text: "туда" }).error);
  check("expedition can't go too far", !!ask("a", { op: "bill_create", type: "EXPEDITION", placeId: 2, value: far, text: "Посмотреть, что лежит на самом краю света." }).error);
  check("expedition can't go to known land", !!ask("a", { op: "bill_create", type: "EXPEDITION", placeId: 2, value: knownCell, text: "Посмотреть, что лежит на самом краю света." }).error);
  check("expedition ticket accepted", !ask("a", { op: "bill_create", type: "EXPEDITION", placeId: 2, value: target, text: "Говорят, за Чащей растут шипы, которые цветут долгами. Проверим." }).error);
  check("one ticket per hex", !!ask("b", { op: "bill_create", type: "EXPEDITION", placeId: 5, value: target, text: "Говорят, за Чащей растут шипы, которые цветут долгами. Проверим." }).error);
  check("legend ticket accepted", !ask("b", { op: "bill_create", type: "HEX_LEGEND", placeId: 2, value: knownCell, name: "Поляна Первой Ссоры",
    text: "Здесь два эльфа спорили, чей туман гуще, и спорят до сих пор." }).error);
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
  check("labels on the start map fit at a readable size", labels.every((l) => l.size >= (l.kind === "cliff" ? 0.42 : 0.6)) /* the cliff is one hex wide */, JSON.stringify(labels.map((l) => [l.name, l.size.toFixed(2)])));
  check("a region's cells are known cells", [...owner].every((o, i) => o < 0 || isKnown(i, w7)));
  // a name lies on its own region's hexes only: sample each label's box (straight or along its curve)
  const R = 1 / Math.sqrt(3), at = (px: number, py: number) => {
    const y0 = Math.round((py - R) / HEX_ROW); let b = -1, bd = Infinity;
    for (let y = y0 - 1; y <= y0 + 1; y++) for (let x = Math.floor(px) - 2; x <= Math.floor(px) + 1; x++) {
      if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue; const [cx, cy] = hexCenter(x, y), d = (cx - px) ** 2 + (cy - py) ** 2; if (d < bd) { bd = d; b = y * MAP_W + x; }
    }
    return b;
  };
  const outside = labels.filter((l) => {
    const k = regs.findIndex((r) => r.name === l.name), w = Math.max(...l.lines.map((t) => t.length * 0.56)) * l.size, h = (0.7 + (l.lines.length - 1) * 0.95) * l.size;
    if (l.path) return false; // curves are checked as they are fitted (see fitCurve)
    const c = Math.cos((l.angle * Math.PI) / 180), s = Math.sin((l.angle * Math.PI) / 180);
    for (let a = 0; a <= 10; a++) for (let b = 0; b <= 4; b++) {
      const u = -w / 2 + (w * a) / 10, v = -h / 2 + (h * b) / 4;
      if (owner[at(l.x + u * c - v * s, l.y + u * s + v * c)] !== k) return true;
    }
    return false;
  });
  check("region names stay inside their region", outside.length === 0, outside.map((l) => l.name).join());
  check("a region holds only its own terrain", [...owner].every((o, i) => o < 0 || !["SUBURB", "FIELDS", "LAKE"].includes(baseTerrain(i % MAP_W, Math.floor(i / MAP_W)))));
}

// cities v2: one city per region, mixed peoples that get along; old rows and heroes are moved over
{
  check("eight cities", PLACES.length === 8);
  check("city ids are positions", PLACES.every((p, i) => p.id === i));
  for (const p of PLACES) {
    const rs = Object.keys(p.races);
    check(`${p.name}: several peoples`, rs.length >= 3, rs.join());
    check(`${p.name}: shares sum to 1`, Math.abs(Object.values(p.races).reduce((a, b) => a + b, 0) - 1) < 1e-6);
    check(`${p.name}: race is the largest people`, rs.every((r) => p.races[r] <= p.races[p.race]));
    check(`${p.name}: peoples get along`, rs.every((a) => rs.every((b) => a === b || RACE_RELATIONS[a][b] >= 0)));
    const masters = new Set(p.persons.map((i) => PERSONS[i].race));
    check(`${p.name}: Masters of several peoples`, masters.size >= 2);
    check(`${p.name}: Masters live there`, p.persons.every((i) => PERSONS[i].place === p.id));
    check(`${p.name}: Masters are of its peoples`, [...masters].every((r) => p.races[r] > 0));
  }
  check("every Master belongs to a city", PERSONS.every((q, i) => q.id === i && PLACES[q.place].persons.includes(i)));
  check("every old city has a new one", OLD_PLACE_TO_NEW.length === 16 && OLD_PLACE_TO_NEW.every((n) => PLACES[n]));
  check("old names still resolve", placeByName("Флюгерня")?.id === OLD_PLACE_TO_NEW[6] && placeByName("Смолград")?.id === 0);
  // a world row saved with the 16 old cities
  const v1: any = { v: 1, personPower: {}, placePower: {}, size: {}, goods: {}, effects: [], modifier: {}, updatedAt: Date.UTC(2026, 10, 30) };
  for (let o = 0; o < 16; o++) { v1.size[o] = 2 + (o % 5); v1.goods[o] = 100 * o; v1.placePower[o] = 10; v1.modifier[o] = null; }
  for (let i = 0; i < OLD_PERSON_TO_NEW.length; i++) v1.personPower[i] = i;
  v1.modifier[11] = "OUTLAWS";
  v1.effects = [{ place: 13, attr: "STABILITY", value: 0.1, until: v1.updatedAt + HOUR, name: "x" }];
  v1.roads = [{ a: 10, b: 15, path: "rr" }];
  v1.cells = { 5: { by: 12, at: 1 } };
  v1.emissaries = [{ id: 1, clan: "c1", name: "E", gender: "m", race: "ORC", place: 10, createdAt: 0, health: 1, maxHealth: 1, power: 0, abilities: {}, events: [] }];
  v1.bills = [{ id: 2, type: "ROAD_CREATE", place: 4, value: "12", author: "a", authorName: "A", createdAt: 0, endsAt: 1, votes: {}, state: "voting" }];
  v1.placeNames = { 14: { name: "Справочная", forms: ["Справочная", "Справочной", "Справочной"] }, 6: { name: "Флюг", forms: ["Флюг", "Флюга", "Флюге"] } };
  v1.oldNames = { "Туманная Канцелярия": 14 };
  v1.races = { 0: { HUMAN: 1 } }; v1.placeRace = { 0: "HUMAN" };
  const stay = OLD_PERSON_TO_NEW.findIndex((n) => n >= 0), gone = OLD_PERSON_TO_NEW.findIndex((n) => n < 0);
  v1.buildings = { [stay]: { name: "Башня", x: 1, y: 1, createdAt: 0 }, [gone]: { name: "Сарай", x: 2, y: 2, createdAt: 0 } };
  v1.social = [{ a: stay, b: gone, type: "PARTNER", createdAt: 0 }];
  v1.exchanges = [{ bill: 9, a: 14, b: 11, r1: "NONE", r2: "NONE", createdAt: 0 }, { bill: 10, a: 6, b: null, r1: "NONE", r2: "NONE", createdAt: 0 }];
  v1.personPlace = { [stay]: 15 };
  v1.protector = { 11: "c1", 10: "c2" };
  v1.tokens = { "c1:11:FEST": 1, "c2:10:FEST": 1, "c1::X": 1 };
  setWorld(v1);
  check("protectorates move, gone towns dropped", JSON.stringify(v1.protector) === JSON.stringify({ [OLD_PLACE_TO_NEW[11]]: "c1" }));
  check("tokens move", JSON.stringify(Object.keys(v1.tokens).sort()) === JSON.stringify(["c1::X", `c1:${OLD_PLACE_TO_NEW[11]}:FEST`].sort()));
  check("renamed kept city keeps its name, gone towns' names dropped", JSON.stringify(Object.keys(v1.placeNames)) === JSON.stringify([String(OLD_PLACE_TO_NEW[14])]));
  check("old names point to new ids", v1.oldNames["Туманная Канцелярия"] === OLD_PLACE_TO_NEW[14]);
  check("peoples restart from the new mix", v1.races === undefined && v1.placeRace === undefined);
  check("buildings of Masters who stay are kept", Object.keys(v1.buildings).length === 1 && v1.buildings[OLD_PERSON_TO_NEW[stay]]?.name === "Башня");
  check("ties with Masters who left are dropped", v1.social.length === 0);
  check("exchanges between kept cities move", v1.exchanges.length === 1 && v1.exchanges[0].a === OLD_PLACE_TO_NEW[14] && v1.exchanges[0].b === OLD_PLACE_TO_NEW[11]);
  check("moved Master follows the merge", v1.personPlace[OLD_PERSON_TO_NEW[stay]] === undefined || v1.personPlace[OLD_PERSON_TO_NEW[stay]] === OLD_PLACE_TO_NEW[15]);
  check("old row is moved to the new layout", v1.cities === CITY_LAYOUT);
  check("sizes only for new cities", Object.keys(v1.size).length === PLACES.length && PLACES.every((p) => v1.size[p.id] >= 1));
  check("merged city takes the largest size", v1.size[OLD_PLACE_TO_NEW[13]] === Math.max(...[...Array(16).keys()].filter((o) => OLD_PLACE_TO_NEW[o] === OLD_PLACE_TO_NEW[13]).map((o) => 2 + (o % 5))));
  check("power of merged cities adds up", v1.placePower[0] === 30);
  check("kept city keeps its specialization", v1.modifier[OLD_PLACE_TO_NEW[11]] === "OUTLAWS");
  check("Masters who stay keep power", PERSONS.every((q) => v1.personPower[q.id] === OLD_PERSON_TO_NEW.indexOf(q.id)));
  check("effects move", v1.effects[0].place === OLD_PLACE_TO_NEW[13]);
  check("cell discoverer moves", v1.cells[5].by === OLD_PLACE_TO_NEW[12]);
  check("roads are laid anew", v1.roads.every((r: any) => PLACES[r.a] && PLACES[r.b]) && v1.roads.length >= PLACES.length - 1);
  check("emissaries move", v1.emissaries[0].place === OLD_PLACE_TO_NEW[10]);
  check("bills move", v1.bills[0].place === OLD_PLACE_TO_NEW[4] && v1.bills[0].value === String(OLD_PLACE_TO_NEW[12]));
  check("chronicle tells about it", v1.events.some((e: any) => e.text.includes("несколько народов")));
  check("summary works after the move", worldSummary().length === PLACES.length);
  const sizes = JSON.stringify(v1.size);
  setWorld(v1);
  check("moving is done once", JSON.stringify(v1.size) === sizes);
  // a hero saved with old ids
  const h: any = newHero("Старожил", "m", 0, "ELF");
  delete h.cities;
  h.placeId = 15; h.town = "Последняя Капля"; h.prefs.place = "Тенистая Сень";
  h.quest = { type: "HELP", title: "t", length: 10, progress: 1, reward: 1, placeId: 13, town: "Светлячья Поляна", personId: 37, target: { placeId: 13, personId: 37, town: "Светлячья Поляна", action: "help" } };
  h.worldOutbox = [{ kind: "power", placeId: 14, amount: 1 }];
  h.mode = "travel"; h.modeTicks = 5; h.prefs.friend = 5; h.prefs.enemy = 1; h.interfered = { 37: 1 };
  migrate(h);
  check("hero moves to the merged city", h.placeId === OLD_PLACE_TO_NEW[15] && h.town === PLACES[h.placeId].name);
  check("home town moves", h.prefs.place === PLACES[OLD_PLACE_TO_NEW[4]].name);
  check("old quest is dropped, hero walks back", h.quest === null && h.mode !== "travel");
  check("friend Master moves or is dropped", h.prefs.friend === (OLD_PERSON_TO_NEW[5] >= 0 ? OLD_PERSON_TO_NEW[5] : null));
  check("enemy Master moves or is dropped", h.prefs.enemy === (OLD_PERSON_TO_NEW[1] >= 0 ? OLD_PERSON_TO_NEW[1] : null));
  check("interfered Masters forgotten", h.interfered === undefined);
  check("old outbox dropped", h.worldOutbox === undefined && h.cities === CITY_LAYOUT);
  const placeId = h.placeId; migrate(h);
  check("hero is moved once", h.placeId === placeId);
}

console.log(`world: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
