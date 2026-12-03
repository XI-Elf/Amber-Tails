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
  if (end - t < 3 * 3600 * 1000 && (h.mode === "travel" && !!h.quest?.choice?.alts.length && (h.quest.stack?.length ?? 0) > 1)) best = structuredClone(h);
}
const out = best ?? h;
if (out.cards.length < 3) out.cards.push(0, 5, 12);
mkdirSync(".tmp", { recursive: true });
writeFileSync(".tmp/hero.json", JSON.stringify({ hero: out, lastTick: Date.now(), serverTime: Date.now(), tickSec: 3600 }));
console.log(`fixture: ${out.name}, level ${out.level}, mode ${out.mode}, companion ${out.companion?.name ?? "none"}, chronicle ${out.chronicle.length}`);
