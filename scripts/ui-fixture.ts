// Builds a hero by running the real engine for a while, for UI screenshots (scripts/screenshots.mjs).
// Usage: npm run shots  (writes .tmp/hero.json)
import { writeFileSync, mkdirSync } from "node:fs";
import { newHero, step, TICK_SEC, type HeroState } from "../api/_lib/engine.js";

const end = Date.now();
const hours = 30;
let t = end - hours * 3600 * 1000;
const h: HeroState = newHero("Мирра", "f", t, "ELF", "MAGICAL");
let best: HeroState | null = null;
while (t < end) {
  t += TICK_SEC * 1000;
  step(h, t);
  // keep the latest snapshot in which the hero travels with a quest choice or fights, for a lively screen
  if (end - t < 3 * 3600 * 1000 && (h.mode === "travel" && !!h.quest?.choice?.alts.length && (h.quest.stack?.length ?? 0) > 1)) {
    // prefer a moment on the road between two cities, so the world map shows the hero's route
    const onRoad = h.quest.task?.k === "move" && h.quest.task.from !== h.quest.task.to && h.quest.task.stop >= 1 && h.quest.task.progress > h.quest.task.length * 0.3 && h.quest.task.progress < h.quest.task.length * 0.6;
    if (onRoad || !best || best.quest?.task?.k !== "move") best = structuredClone(h);
  }
}
const out = best ?? h;
// a varied hand for the card fan: every rarity and a gift card that asks for a choice (new race), placed around the middle
const showcase = [26, 40, 33, 76, 52].filter((c) => !out.cards.includes(c)).slice(0, Math.max(0, 20 - out.cards.length));
out.cards.splice(Math.floor(out.cards.length / 2) - 1, 0, ...showcase);
out.cardMeta?.splice(Math.floor(out.cardMeta.length / 2) - 1, 0, ...showcase.map(() => null));
mkdirSync(".tmp", { recursive: true });
writeFileSync(".tmp/hero.json", JSON.stringify({ hero: out, lastTick: Date.now(), serverTime: Date.now(), tickSec: 3600 }));
console.log(`fixture: ${out.name}, level ${out.level}, mode ${out.mode}, companion ${out.companion?.name ?? "none"}, chronicle ${out.chronicle.length}`);
