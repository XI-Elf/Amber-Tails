// UI screenshots with a mocked backend: `npm run shots` -> .tmp/shots/*.png
// Supabase is mocked (fake session in localStorage, stubbed REST), /api/game returns .tmp/hero.json.
import { createRequire } from "node:module";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
// playwright may be installed globally (cloud containers) rather than in node_modules
const req = createRequire(import.meta.url);
let pw; try { pw = req("playwright"); } catch { pw = req(process.env.PLAYWRIGHT_PATH || "/opt/node-tools/node_modules/playwright"); }
const { chromium } = pw;

const PORT = 5179;
const base = `http://localhost:${PORT}`;
const fixture = readFileSync(".tmp/hero.json", "utf8");
const only = process.argv.slice(2);
mkdirSync(".tmp/shots", { recursive: true });

const vite = spawn("npx", ["vite", "--port", String(PORT), "--strictPort"], { stdio: "ignore", detached: true });

for (let i = 0; i < 100; i++) { try { await fetch(base); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }

const session = {
  access_token: "x", refresh_token: "x", token_type: "bearer", expires_in: 3600 * 24 * 365, expires_at: Math.floor(Date.now() / 1000) + 3600 * 24 * 365,
  user: { id: "00000000-0000-0000-0000-000000000000", email: "spirit@example.com", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
};
const board = Array.from({ length: 12 }, (_, i) => ({ name: ["Мирра", "Бран", "Хлюп", "Сестра Ржавь", "Ворчун", "Окулина", "Тимофей-7", "Гнилоуст", "Пятак", "Ласка", "Дед Мазут", "Кривь"][i], level: 30 - i * 2, kills: 900 - i * 61, quests: 200 - i * 13, collection: 40 - i * 3 }));

const browser = await chromium.launch();
async function shot(name, { path = "/", tab, signedIn = true, mobile = false, dark = false, act, full = true } = {}) {
  if (only.length && !only.includes(name)) return;
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 });
  
  if (signedIn) await ctx.addInitScript((s) => localStorage.setItem("sb-jxmkpocjihvasyubftlk-auth-token", s), JSON.stringify(session));
  await ctx.route(/supabase\.co/, (r) => {
    const u = r.request().url();
    if (u.includes("/rpc/leaderboard")) return r.fulfill({ json: board });
    return r.fulfill({ status: 200, json: {} });
  });
  await ctx.route(/challenges\.cloudflare\.com/, (r) => r.abort());
  await ctx.route(`${base}/api/game`, (r) => r.fulfill({ body: fixture, contentType: "application/json" }));
  // .tmp/world.json (npm run world-fixture) shows an aged shared world; without it the map shows the starting one
  const world = existsSync(".tmp/world.json") ? readFileSync(".tmp/world.json", "utf8") : null;
  await ctx.route(`${base}/api/world`, (r) => (world ? r.fulfill({ body: world, contentType: "application/json" }) : r.fulfill({ status: 404, body: "" })));
  const page = await ctx.newPage();
  if (dark) await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(base + path);
  if (tab) await page.getByRole("button", { name: tab, exact: true }).first().click();
  await page.waitForTimeout(600);
  if (act) await act(page);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `.tmp/shots/${name}.png`, fullPage: full });
  await ctx.close();
  console.log("shot", name);
}

await shot("hero");
await shot("hero-mobile", { mobile: true });
await shot("auth", { signedIn: false });
await shot("world", { tab: "Мир", act: (p) => p.locator(".world-map .city-pin").nth(0).click() });
await shot("world-hex", { tab: "Мир", act: async (p) => {
  const b = await p.locator('.world-map svg path[fill="#7a1f1c"]').first().boundingBox();
  if (b) await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
} });
await shot("bestiary", { tab: "Бестиарий", act: (p) => p.locator(".lore-row").nth(2).click() });
await shot("artifacts", { tab: "Артефакты", act: (p) => p.locator(".lore-row").nth(1).click() });
await shot("companions", { tab: "Спутники", act: (p) => p.locator(".lore-row").nth(0).click() });
await shot("cards", { tab: "Карты", act: (p) => p.locator(".lore-row").nth(0).click() });
await shot("top", { tab: "Рейтинг" });
await shot("account", { tab: "Аккаунт" });
await shot("hero-dark", { dark: true });
await shot("bestiary-dark", { dark: true, tab: "Бестиарий", act: (p) => p.locator(".lore-row").nth(2).click() });
await shot("bestiary-mobile", { mobile: true, tab: "Бестиарий", act: (p) => p.locator(".lore-row").nth(2).click() });
await browser.close();
process.kill(-vite.pid);
process.exit(0);
