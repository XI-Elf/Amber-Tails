// Race attitudes data (api/_lib/race_relations.ts): run with `npm test`. Plain assertions, no framework.
import { ATTITUDES, attitude, atWar, DIRECT_CONFLICTS, inConflict, RACE_IDS } from "../api/_lib/race_relations.js";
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

console.log(`race relations: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
