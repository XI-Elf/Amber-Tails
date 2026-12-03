// Balance simulation: runs the real engine for N heroes over D game days and prints a summary.
// Usage: npm run simulate -- [days=7] [heroes=3]
import { newHero, step, TICK_SEC, gearPower, type HeroState } from "../api/_lib/engine.js";

const days = Number(process.argv[2] || 7);
const heroes = Number(process.argv[3] || 3);
const TICKS_PER_DAY = (24 * 3600) / TICK_SEC;
const races = ["HUMAN", "ELF", "ORC", "GOBLIN", "DWARF"];
const archetypes = ["PHYSICAL", "NEUTRAL", "MAGICAL"];

for (let n = 0; n < heroes; n++) {
  const t0 = Date.UTC(2026, 0, 1);
  const h: HeroState = newHero(`Герой${n + 1}`, n % 2 ? "f" : "m", t0, races[n % races.length], archetypes[n % archetypes.length]);
  const fights = { n: 0 };
  let prevMode = h.mode;
  const spent: Record<string, number> = {};
  let goldPrev = h.gold, earnedPrev = h.stats.goldEarned;
  const levelAt: number[] = [];
  const rows: string[] = [];
  for (let d = 1; d <= days; d++) {
    for (let i = 0; i < TICKS_PER_DAY; i++) {
      const t = t0 + ((d - 1) * TICKS_PER_DAY + i + 1) * TICK_SEC * 1000;
      const lvl = h.level;
      step(h, t);
      if (h.mode === "fight" && prevMode !== "fight") fights.n++;
      prevMode = h.mode;
      if (h.level > lvl) levelAt[h.level] = (d - 1) * 24 + (i * TICK_SEC) / 3600;
      const earned = h.stats.goldEarned - earnedPrev;
      const dg = h.gold - goldPrev - earned;
      if (dg < 0) spent.total = (spent.total || 0) - dg;
      goldPrev = h.gold; earnedPrev = h.stats.goldEarned;
    }
    rows.push(`  день ${d}: ур. ${h.level}, золото ${h.gold}, заработано ${h.stats.goldEarned}, потрачено ${spent.total || 0}, боёв ${fights.n}, смертей ${h.stats.deaths}, заданий ${h.stats.quests}, сила снаряжения ${gearPower(h)}`);
  }
  console.log(`${h.name} (${h.race}, ${h.archetype || "без архетипа"}, ${h.heroClass || "без класса"})`);
  console.log(rows.join("\n"));
  const hs = (h as any).stats.spent;
  if (hs) console.log("  траты:", JSON.stringify(hs));
  console.log("  уровни (ч):", levelAt.map((x, i) => x === undefined ? null : `${i}:${x.toFixed(1)}`).filter(Boolean).join(" "));
}
