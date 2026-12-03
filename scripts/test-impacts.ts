// Influence journal («Влияние»): impacts of quests (inner/outer circle), power shares, daily limits, inner circles.
// Run with `npm test`. Plain assertions, no framework.
import {
  applyWorldAction, initialWorld, personFraction, PERSONS, PLACES, POWER_REDUCE_FRACTION, setWorld, syncWorld, baseQuestPower, type WorldState,
} from "../api/_lib/world.js";
import { dailyCityLimit, innerCircle, journalRows, limitScale, OVER_LIMIT_FACTOR } from "../api/_lib/impacts.js";
import { advance, newHero } from "../api/_lib/engine.js";

let failed = 0, passed = 0;
function check(name: string, ok: boolean, info = "") {
  if (ok) passed++; else { failed++; console.error(`✗ ${name} ${info}`); }
}
const HOUR = 3600_000, DAY = 24 * HOUR;
let now = 1_800_000_000_000 - (1_800_000_000_000 % DAY);
const w: WorldState = initialWorld(now);
setWorld(w);
const place = PLACES[0], [m1, m2] = place.persons;

// a quest for a Master by a stranger: outer circle only — the Master and his city
let imp = applyWorldAction(w, { kind: "power", placeId: place.id, personId: m1, amount: 300 }, now);
check("stranger: outer impact on the Master", imp.some((i) => i.kind === 1 && i.targetType === 2 && i.target === m1 && i.amount === 300));
check("stranger: outer impact on the city", imp.some((i) => i.kind === 1 && i.targetType === 1 && i.target === place.id && i.amount === 300));
check("stranger: no inner impacts", !imp.some((i) => i.kind === 0));
check("outer power stored", w.personPower[m1] === 300 && !(w.personInner?.[m1]));

// a friend of the Master from this city: inner circle too
imp = applyWorldAction(w, { kind: "power", placeId: place.id, personId: m1, amount: 200, inner: true, home: true }, now);
check("friend: inner impact on the Master", imp.some((i) => i.kind === 0 && i.targetType === 2 && i.target === m1 && i.amount === 200));
check("hometown: inner impact on the city", imp.some((i) => i.kind === 0 && i.targetType === 1 && i.target === place.id));
check("inner power stored", w.personInner?.[m1] === 200 && w.placeInner?.[place.id] === 200);

// share = mean of inner and outer shares (storage.py total_power_fraction)
const n = place.persons.length;
const outerShare = 500 / 500, innerShare = 200 / 200;
check("share is the mean of both circles", Math.abs(personFraction(m1, w) - (outerShare + innerShare) / 2) < 1e-9, String(personFraction(m1, w)));
check("shares of a city add up to 1", Math.abs(place.persons.reduce((s, q) => s + personFraction(q, w), 0) - 1) < 1e-9);
check("Master without inner power keeps half of an equal share at most", personFraction(m2, w) <= 0.5 / Math.max(1, n - 1) + 1e-9);

// failure goes negative into both circles
imp = applyWorldAction(w, { kind: "power", placeId: place.id, personId: m2, amount: -100, inner: true }, now);
check("harm: negative inner impact", imp.some((i) => i.kind === 0 && i.target === m2 && i.amount === -100));

// limit scale: within the limit everything counts, beyond it a quarter
const lvl = 10, lim = dailyCityLimit(lvl);
check("limit = 60 base quests", lim === 60 * baseQuestPower(lvl));
check("within limit full power", limitScale(0, 500, lvl) === 1);
check("over limit a quarter", Math.abs(limitScale(lim, 500, lvl) - OVER_LIMIT_FACTOR) < 1e-9);
check("crossing the limit is split", Math.abs(limitScale(lim - 100, 500, lvl) - (100 + 400 * OVER_LIMIT_FACTOR) / 500) < 1e-9);
imp = applyWorldAction(w, { kind: "power", placeId: place.id, personId: m1, amount: 400 }, now, 0.25);
const rec = imp.find((i) => i.kind === 1 && i.targetType === 2)!;
check("scaled impact keeps what was brought", rec.amount === 100 && rec.requested === 400, JSON.stringify(rec));

// emissary quests become journal records too
imp = applyWorldAction(w, { kind: "emissary", op: "quest", emissaryId: 999, action: "harm", amount: 50 } as any, now);
check("emissary impact recorded", imp.length === 1 && imp[0].kind === 5 && imp[0].amount === -50);

// journal rows carry the actor and a transaction; zero records are dropped
const rows = journalRows([...imp, { kind: 1, targetType: 1, target: 0, amount: 0, requested: 0, source: "quest" }], { key: "abc", name: "Герой" }, now);
check("journal rows", rows.length === 1 && rows[0].actor === "abc" && rows[0].turn === Math.floor(now / HOUR) && !!rows[0].transaction);

// inner power fades like the outer one
const before = w.personInner![m1];
now += HOUR; syncWorld(w, now);
check("inner power fades hourly", Math.abs(w.personInner![m1] - before * POWER_REDUCE_FRACTION) < 1e-6);

// inner circle: top 3 by |power|, tiny impacts ignored, own place
const c = innerCircle([
  { actor: "a", name: "А", amount: 50 }, { actor: "b", name: "Б", amount: -300 }, { actor: "c", name: "В", amount: 120 },
  { actor: "d", name: "Г", amount: 0.4 }, { actor: "e", name: "Д", amount: 10 },
], 3, "e");
check("circle by absolute power", c.circle.map((x) => x.name).join() === "Б,В,А", c.circle.map((x) => x.name).join());
check("circle counts", c.positive === 3 && c.negative === 1);
check("own place outside the circle", c.mine === 4);

// the engine marks friends and the home city
const h: any = newHero("Тест", "m", 0, "HUMAN", "");
h.prefs.friend = PERSONS[0].id;
advance(h, 0, 5 * DAY);
const acts = (h.worldOutbox ?? []).filter((a: any) => a.kind === "power");
check("engine sends power actions with level", acts.length > 0 && acts.every((a: any) => a.level >= 1));
check("friend quests are inner", acts.filter((a: any) => a.personId === PERSONS[0].id).every((a: any) => a.inner === true));
check("other Masters are not inner", acts.filter((a: any) => a.personId !== undefined && a.personId !== PERSONS[0].id).every((a: any) => !a.inner));
check("home city flag", acts.filter((a: any) => a.home).every((a: any) => PLACES[a.placeId].name === h.prefs.place));

console.log(`impacts: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
