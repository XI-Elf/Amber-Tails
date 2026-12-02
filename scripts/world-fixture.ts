// An aged shared world for screenshots: `npm run world-fixture` -> .tmp/world.json (served by scripts/screenshots.mjs).
// Cities grow for a month and heroes of every city keep doing quests, so land develops and terra incognita opens.
import { mkdirSync, writeFileSync } from "node:fs";
import { applyWorldAction, buildRoad, initialWorld, PLACES, setWorld, syncWorld } from "../api/_lib/world.js";

const days = Number(process.argv[2] || 30);
const t0 = Date.UTC(2026, 10, 1);
const w = initialWorld(t0);
setWorld(w);
const HOUR = 3600_000;
for (let h = 1; h <= days * 24; h++) {
  for (const p of PLACES) if (h % 3 === p.id % 3) applyWorldAction(w, { kind: "power", placeId: p.id, amount: 300 }, w.updatedAt);
  if (h % 24 === 0) for (const p of PLACES) w.goods[p.id] += p.id % 4 === 0 ? 1500 : 200; // some cities boom
  syncWorld(w, w.updatedAt + HOUR);
}
buildRoad(w, 2, 4, w.updatedAt);
mkdirSync(".tmp", { recursive: true });
writeFileSync(".tmp/world.json", JSON.stringify({ world: w }));
console.log(`world after ${days} days: sizes ${PLACES.map((p) => w.size[p.id]).join(",")}, opened ${w.known?.length}, events ${w.events?.length}`);
