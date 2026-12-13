// Race attitudes data (api/_lib/race_relations.ts): run with `npm test`. Plain assertions, no framework.
import { ARENA_CONFLICT_DAMAGE_BONUS, ATTITUDES, attitude, attitudeTags, atWar, DIRECT_CONFLICTS, inConflict, RACE_IDS, raceTension } from "../api/_lib/race_relations.js";
import { cityRaceTension } from "../api/_lib/cities.js";
import { PLACES, placeInfo } from "../api/_lib/world.js";
import { heroForm, phrase } from "../api/_lib/speech.js";
import { RACES } from "../api/_lib/tale.js";

let failed = 0, passed = 0;
function check(name: string, ok: boolean, info = "") { if (ok) passed++; else { failed++; console.error(`✗ ${name} ${info}`); } }

check("same six peoples as the game", RACE_IDS.length === RACES.length && RACES.every(([r]) => (RACE_IDS as string[]).includes(r)));
for (const a of RACE_IDS) for (const b of RACE_IDS) {
  const t = ATTITUDES[a][b];
  if (a === b) check(`${a} has no attitude to itself`, t === undefined);
  else check(`${a} -> ${b} is set`, !!t && t.warmth >= -2 && t.warmth <= 2 && t.label.length > 0);
}
for (const [x, y] of DIRECT_CONFLICTS) check(`conflict ${x}-${y} names two different peoples`, x !== y && !!attitude(x, y));
check("no duplicate conflicts", new Set(DIRECT_CONFLICTS.map((p) => p.join())).size === DIRECT_CONFLICTS.length);
// conflicts are their own list, independent of attitudes: 11 directions = 5 two-way pairs + DWARF -> ORC
check("11 conflict directions", DIRECT_CONFLICTS.length === 11);
const twoWay = DIRECT_CONFLICTS.filter(([x, y]) => inConflict(y, x)).map(([x, y]) => [x, y].sort().join("-"));
check("5 two-way pairs", new Set(twoWay).size === 5, [...new Set(twoWay)].join());
const oneWay = DIRECT_CONFLICTS.filter(([x, y]) => !inConflict(y, x)).map((p) => p.join("->"));
check("only DWARF->ORC is one-way", oneWay.length === 1 && oneWay[0] === "DWARF->ORC", oneWay.join());
check("conflict without aggression is allowed", inConflict("GOBLIN", "ELF") && !attitude("GOBLIN", "ELF")!.aggressive);
check("contempt without conflict is allowed", !atWar("DWARF", "GOBLIN") && attitude("DWARF", "GOBLIN")!.shade === "contempt");
check("directional conflict", inConflict("DWARF", "ORC") && !inConflict("ORC", "DWARF") && atWar("ORC", "DWARF"));
check("unknown race", attitude("WINGED", "ELF") === undefined && !atWar("WINGED", "ELF"));

// cities: tension from peoples in open conflict, shown among stability effects
check("no tension without conflicts", raceTension({ ELF: 0.5, HALFLING: 0.5 }) === 0 && raceTension({ DWARF: 0.6, GOBLIN: 0.4 }) === 0);
check("two-way conflict counts twice", Math.abs(raceTension({ ELF: 0.5, ORC: 0.5 }) - 2 * raceTension({ DWARF: 0.5, ORC: 0.5 })) < 1e-9 && raceTension({ ELF: 0.5, ORC: 0.5 }) < 0);
const tense = PLACES.filter((p) => cityRaceTension(p.id) < 0).map((p) => p.name);
check("5 of 8 cities are tense", tense.length === 5, tense.join());
for (const p of PLACES) {
  const e = placeInfo(p.id).effects.find((x) => x.name === "межрасовая напряжённость");
  check(`${p.name}: tension effect`, cityRaceTension(p.id) < 0 ? !!e && Math.abs(e.value - cityRaceTension(p.id)) < 1e-9 : !e);
  check(`${p.name}: tension is mild`, cityRaceTension(p.id) > -0.25, String(cityRaceTension(p.id)));
}

// diary: every pair of peoples finds a line that renders cleanly
const hero = { name: "Тестер", gender: "m" as const };
for (const a of RACE_IDS) for (const b of RACE_IDS) if (a !== b) {
  const tags = attitudeTags(a, b);
  check(`${a} -> ${b} tags follow the tables`, tags.includes("conflict") === inConflict(a, b) && tags.includes("aggressive") === attitude(a, b)!.aggressive);
  for (let i = 0; i < 10; i++) {
    const s = phrase("RACE_MEET", { hero: heroForm(hero), town: PLACES[0].name, race: "гоблины" }, tags);
    check(`RACE_MEET ${a}->${b} renders`, !!s && !/[\[\]|]/.test(s), s);
  }
}
for (let i = 0; i < 20; i++) {
  const s = phrase("RACE_TENSION", { hero: heroForm(hero), town: PLACES[4].name, race: "люди", what: "гоблины" });
  check("RACE_TENSION renders", !!s && !/[\[\]|]/.test(s), s);
}
check("arena bonus is small", ARENA_CONFLICT_DAMAGE_BONUS > 0 && ARENA_CONFLICT_DAMAGE_BONUS <= 0.1);

console.log(`race relations: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
