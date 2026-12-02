// An aged shared world for screenshots: `npm run world-fixture` -> .tmp/world.json (served by scripts/screenshots.mjs).
// Cities grow for a month and heroes of every city keep doing quests, so land develops and terra incognita opens.
import { mkdirSync, writeFileSync } from "node:fs";
import { applyWorldAction, buildRoad, initialWorld, isKnown, PLACES, sendExpedition, setHexLegend, setWorld, syncWorld } from "../api/_lib/world.js";
import { cellIndex } from "../api/_lib/landscape.js";
import { MAP_H, MAP_W } from "../api/_lib/world_data.js";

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
// players' tickets from the Book of Fates: a legend next to a city and an expedition to the nearest unknown land in the west
const p4 = PLACES[4];
setHexLegend(w, cellIndex(p4.x + 2, p4.y + 1), "Поляна Первой Ссоры", "Здесь два туманника спорили, чей туман гуще. Спорят до сих пор, туман уже по колено.", "Картограф", w.updatedAt);
for (let x = 0; x < MAP_W; x++) { const i = cellIndex(x, p4.y); if (!isKnown(i, w)) continue; if (x >= 3) { sendExpedition(w, 4, cellIndex(x - 3, p4.y), 1, "Говорят, за Чащей шипы цветут долгами. Проверим.", "Картограф", w.updatedAt); } break; }
void MAP_H;
mkdirSync(".tmp", { recursive: true });
writeFileSync(".tmp/world.json", JSON.stringify({ world: w }));
console.log(`world after ${days} days: sizes ${PLACES.map((p) => w.size[p.id]).join(",")}, opened ${w.known?.length}, events ${w.events?.length}`);
