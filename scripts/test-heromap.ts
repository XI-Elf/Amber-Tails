// The hero marker on the world map (api/_lib/heromap.ts): run with `npm test`. Plain assertions, no framework.
import { newHero, step, TICK_SEC, type HeroState } from "../api/_lib/engine.js";
import { heroOnMap, RACE_COLORS } from "../api/_lib/heromap.js";
import { hexCenter } from "../api/_lib/landscape.js";
import { PLACES, route } from "../api/_lib/world.js";
import { RACES } from "../api/_lib/tale.js";

let failed = 0, passed = 0;
function check(name: string, ok: boolean, info = "") { if (ok) passed++; else { failed++; console.error(`✗ ${name} ${info}`); } }
const near = (a: [number, number], b: [number, number], d = 1e-6) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= d;
const finite = (p: [number, number]) => Number.isFinite(p[0]) && Number.isFinite(p[1]);

// every starting people has its own colour
check("a colour per race", RACES.every(([r]) => !!RACE_COLORS[r]) && new Set(Object.values(RACE_COLORS)).size === RACES.length);

// a hero in town stands at its city, with no route
const h0 = newHero("Тест", "m", 0, "DWARF");
const m0 = heroOnMap(h0), home = hexCenter(PLACES[h0.placeId!].x, PLACES[h0.placeId!].y);
check("in town: next to the city", Math.hypot(m0.at[0] - home[0], m0.at[1] - home[1]) < 0.6, JSON.stringify(m0));
check("in town: no route", m0.path.length === 0);

// a long life: on every tick the point is finite, a route starts at the hero and ends at the destination city or on its road
let t = 0, moving = 0, ended = 0, progressed = 0;
const h: HeroState = newHero("Путник", "f", t, "GOBLIN");
let prev: { to?: number; at: [number, number]; len: number } | null = null;
for (let i = 0; i < 20000; i++) {
  t += TICK_SEC * 1000; step(h, t);
  const m = heroOnMap(h);
  check("point is finite", finite(m.at) && m.path.every(finite), `${h.mode} ${JSON.stringify(h.quest?.task)}`);
  if (m.path.length > 1) {
    moving++;
    check("route starts at the hero", near(m.path[0], m.at));
    if (m.to !== undefined) {
      const c = hexCenter(PLACES[m.to].x, PLACES[m.to].y);
      if (near(m.path[m.path.length - 1], c)) ended++;
      else check("route ends at the destination", false, `${JSON.stringify(m.path.at(-1))} vs ${JSON.stringify(c)}`);
    }
    const task = h.quest?.task;
    if (task?.k === "move" && task.from !== task.to) {
      // the hero is on the road between the two cities: within one hex of some route cell
      const cells = route(task.from, task.to).cells.map(([x, y]) => hexCenter(x, y));
      check("hero is on the road", cells.some((c) => Math.hypot(c[0] - m.at[0], c[1] - m.at[1]) <= 1.01), JSON.stringify(m.at));
      if (prev && prev.to === m.to && m.path.length <= prev.len) progressed++;
      prev = { to: m.to, at: m.at, len: m.path.length };
    }
  }
}
check("the hero travelled with a route sometimes", moving > 100, String(moving));
check("routes end at the destination city", ended > 50, String(ended));
check("the route shortens as the hero walks", progressed > 50, String(progressed));

console.log(`heromap: ${passed} passed, ${failed} failed (moving ${moving} ticks)`);
if (failed) process.exit(1);
