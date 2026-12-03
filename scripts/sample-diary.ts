// Prints a few days of a simulated hero's journal: `npm run sample-diary` — to read the diary texts in context.
import { advance, bless, newHero } from "../api/_lib/engine.js";
const [name = "Мария", gender = "f", race = "ELF", days = "3"] = process.argv.slice(2);
const h = newHero(name, gender as "m" | "f", 0, race);
let t = 0;
for (let d = 0; d < Number(days) * 24 * 4; d++) {
  const nt = t + 15 * 60 * 1000;
  advance(h, t, nt);
  t = nt;
  if (d % 37 === 0) bless(h, t);
}
for (const e of h.diary) console.log(`[${e.kind}] ${e.text}`);
