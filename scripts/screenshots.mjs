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

// influence journal sample (/api/influence)
const heroes = ["Мирра", "Бран", "Хлюп", "Окулина", "Пятак"];
const INFL = { available: true, limit: 500, impacts: Array.from({ length: 14 }, (_, i) => ({
  id: 100 - i, t: Date.now() - i * 41 * 60_000, turn: 0, kind: i % 3 === 0 ? 0 : 1, hero: heroes[i % 5], targetType: i % 4 === 3 ? 1 : 2,
  target: i % 4 === 3 ? 0 : [0, 1, 2][i % 3], amount: i % 5 === 2 ? -(180 + i * 7) : 240 + i * 31, requested: i === 4 ? 1200 : i % 5 === 2 ? -(180 + i * 7) : 240 + i * 31,
  source: i === 6 ? "partner" : "quest", ...(i % 5 === 0 ? { me: true } : {}) })).map((r) => (r.requested === 1200 ? { ...r, amount: 300 } : r)) };
const INFL_CIRCLES = { available: true, size: 3, circles: { 0: { circle: [{ name: "Мирра", amount: 2410, me: true }, { name: "Бран", amount: -930 }, { name: "Хлюп", amount: 512 }], positive: 4, negative: 2 }, 1: { circle: [{ name: "Окулина", amount: 777 }], positive: 1, negative: 0 } } };
// in cloud containers PW_CHROMIUM_PATH=/opt/pw-browsers/chromium (same as the e2e config)
const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {});
async function shot(name, { path = "/", tab = "Герой", knowledge, signedIn = true, mobile = false, dark = false, act, full = true } = {}) {
  if (only.length && !only.includes(name)) return;
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 });
  
  if (signedIn) await ctx.addInitScript((s) => localStorage.setItem("sb-jxmkpocjihvasyubftlk-auth-token", s), JSON.stringify(session));
  await ctx.route(/supabase\.co/, (r) => {
    const u = r.request().url();
    if (u.includes("/rpc/leaderboard")) return r.fulfill({ json: board });
    return r.fulfill({ status: 200, json: {} });
  });
  await ctx.route(/challenges\.cloudflare\.com/, (r) => r.abort());
  await ctx.route(/\/api\/influence/, (r) => r.fulfill({ json: r.request().url().includes('circles') ? INFL_CIRCLES : INFL }));
  await ctx.route(`${base}/api/game`, (r) => r.fulfill({ body: fixture, contentType: "application/json" }));
  // .tmp/world.json (npm run world-fixture) shows an aged shared world; without it the map shows the starting one
  const world = existsSync(".tmp/world.json") ? readFileSync(".tmp/world.json", "utf8") : null;
  await ctx.route(`${base}/api/world`, (r) => (world ? r.fulfill({ body: world, contentType: "application/json" }) : r.fulfill({ status: 404, body: "" })));
  const page = await ctx.newPage();
  if (dark) await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(base + path);
  if (tab) {
    const menu = page.locator(".start-menu");
    const action = tab === "Герой" ? /К герою|Войти в игру/ : tab;
    await menu.getByRole("button", { name: action, exact: true }).click();
    if (knowledge) await page.locator(".knowledge-tabs").getByRole("button", { name: knowledge, exact: true }).click();
  }
  await page.waitForTimeout(600);
  if (act) await act(page);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `.tmp/shots/${name}.png`, fullPage: full });
  await ctx.close();
  console.log("shot", name);
}

await shot("menu", { tab: null, signedIn: false });
await shot("menu-mobile", { tab: null, signedIn: false, mobile: true });
await shot("hero");
await shot("hero-mobile", { mobile: true });
// the hand of painted Keeper cards (public/art/cards), desktop and phone
const hand = (file) => async (p) => { const h = p.locator(".card.hand"); await h.scrollIntoViewIfNeeded(); await p.locator(".gc-face").first().waitFor(); await p.waitForTimeout(500); await h.screenshot({ path: `.tmp/shots/${file}.png` }); };
await shot("hand", { full: false, act: hand("hand-card") });
await shot("hand-mobile", { mobile: true, full: false, act: hand("hand-card-mobile") });
await shot("auth", { signedIn: false });
await shot("world", { tab: "Мир", act: (p) => p.locator(".world-map .city-pin").nth(0).click() });
await shot("influence", { tab: "Мир", full: false, act: async (p) => { await p.locator(".world-map .city-pin").nth(0).click(); await p.waitForTimeout(300); await p.locator(".city .persons").screenshot({ path: ".tmp/shots/influence-circle.png" }); await p.locator(".influence").screenshot({ path: ".tmp/shots/influence-journal.png" }); } });
await shot("influence-mobile", { tab: "Мир", mobile: true, full: false, act: async (p) => { await p.locator(".influence").scrollIntoViewIfNeeded(); } });
await shot("world-hex", { tab: "Мир", act: async (p) => {
  const b = await p.locator('.world-map svg path[fill="#7a1f1c"]').first().boundingBox();
  if (b) await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
} });
await shot("world-zoom", { tab: "Мир", full: false, act: async (p) => {
  const svg = p.locator(".world-map svg");
  await svg.scrollIntoViewIfNeeded();
  const b = await svg.boundingBox();
  await p.mouse.move(b.x + b.width * 0.35, b.y + b.height * 0.45);
  for (let i = 0; i < 4; i++) { await p.mouse.wheel(0, -250); await p.waitForTimeout(50); }
  // a drag pans and must not select anything
  await p.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.5); await p.mouse.down();
  await p.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.45, { steps: 8 }); await p.mouse.up();
  console.log("after drag, hex panel:", await p.locator(".city.hex").count());
  await p.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.5);
  console.log("after click, hex panel:", await p.locator(".city.hex h3").first().textContent().catch(() => "none"));
  await svg.scrollIntoViewIfNeeded();
} });
await shot("world-zoom-mobile", { tab: "Мир", mobile: true, full: false, act: async (p) => {
  await p.locator(".world-map svg").scrollIntoViewIfNeeded();
  await p.getByRole("button", { name: "Приблизить" }).tap(); await p.getByRole("button", { name: "Приблизить" }).tap();
  const b = await p.locator(".world-map svg").boundingBox();
  await p.touchscreen.tap(b.x + b.width * 0.5, b.y + b.height * 0.5);
  console.log("mobile tap, hex panel:", await p.locator(".city.hex h3, .city h3").first().textContent().catch(() => "none"));
  await p.locator(".world-map svg").scrollIntoViewIfNeeded();
} });
// the player's hero on the map: a circle in the colour of their people and the dashed route to the destination
const heroWhere = async (p) => console.log("hero on map:", await p.locator(".hero-where").textContent().catch(() => "none"), "| route points:", await p.locator(".hero-route").first().getAttribute("points").then((x) => x?.split(" ").length).catch(() => 0));
const zoomToHero = async (p, mobile) => {
  const svg = p.locator(".world-map svg"); await svg.scrollIntoViewIfNeeded();
  const d = await p.locator(".hero-dot.mine circle").nth(1).boundingBox();
  // the wheel keeps the point under the cursor in place, so zooming at the hero keeps the hero in view (on a phone this stands in for a pinch)
  await p.mouse.move(d.x + d.width / 2, d.y + d.height / 2);
  for (let i = 0; i < (mobile ? 3 : 4); i++) { await p.mouse.wheel(0, -250); await p.waitForTimeout(80); }
  await heroWhere(p); await svg.scrollIntoViewIfNeeded();
};
await shot("world-heroes", { tab: "Мир", full: false, act: async (p) => { await heroWhere(p); await p.locator(".world-map").scrollIntoViewIfNeeded(); await p.locator(".page-world section.card").first().screenshot({ path: ".tmp/shots/world-heroes-card.png" }); } });
await shot("world-heroes-zoom", { tab: "Мир", full: false, act: (p) => zoomToHero(p, false) });
await shot("world-heroes-mobile", { tab: "Мир", mobile: true, full: false, act: (p) => zoomToHero(p, true) });
await shot("world-heroes-mobile-full", { tab: "Мир", mobile: true, full: false, act: async (p) => { await p.locator(".world-map").scrollIntoViewIfNeeded(); await p.locator(".page-world section.card").first().screenshot({ path: ".tmp/shots/world-heroes-mobile-card.png" }); } });
await shot("bestiary", { tab: "Знания", knowledge: "Бестиарий", act: (p) => p.locator(".lore-row").nth(2).click() });
await shot("artifacts", { tab: "Знания", knowledge: "Артефакты", act: (p) => p.locator(".lore-row").nth(1).click() });
await shot("companions", { tab: "Знания", knowledge: "Спутники", act: (p) => p.locator(".lore-row").nth(0).click() });
await shot("cards", { tab: "Знания", knowledge: "Карты Хранителя", act: (p) => p.locator(".lore-row").nth(0).click() });
await shot("top", { tab: "Рейтинг" });
await shot("account", { tab: "Настройки" });
await shot("hero-dark", { dark: true });
await shot("bestiary-dark", { dark: true, tab: "Знания", knowledge: "Бестиарий", act: (p) => p.locator(".lore-row").nth(2).click() });
await shot("bestiary-mobile", { mobile: true, tab: "Знания", knowledge: "Бестиарий", act: (p) => p.locator(".lore-row").nth(2).click() });
await browser.close();
process.kill(-vite.pid);
process.exit(0);
