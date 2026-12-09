// Shared mocks: a signed-in (or signed-out) player, the hero from .tmp/hero.json (scripts/ui-fixture.ts)
// and stubbed Supabase / API answers. Every request that leaves localhost is answered or blocked here,
// so the tests never touch production data.
import { test as base, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const HERO = readFileSync(".tmp/hero.json", "utf8");
export const HERO_NAME: string = JSON.parse(HERO).hero.name;
const AUTH_KEY = "sb-jxmkpocjihvasyubftlk-auth-token";
const session = {
  access_token: "e2e", refresh_token: "e2e", token_type: "bearer", expires_in: 3600 * 24 * 365,
  expires_at: Math.floor(Date.now() / 1000) + 3600 * 24 * 365,
  user: { id: "00000000-0000-0000-0000-000000000000", email: "spirit@example.com", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
};
export const BOARD = ["Бран", "Хлюп", "Сестра Ржавь", "Ворчун"].map((name, i) => ({ name, level: 30 - i * 2, kills: 900 - i * 61, quests: 200 - i * 13, collection: 40 - i * 3 }));

type Options = { signedIn: boolean };
type Fixtures = { errors: string[]; external: string[] };

export const test = base.extend<Options & Fixtures>({
  signedIn: [true, { option: true }],
  external: async ({}, use) => { await use([]); },
  // uncaught page errors and console errors fail the test (blocked third-party requests excepted)
  errors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|ERR_FAILED|net::/.test(m.text())) errors.push(`console: ${m.text()}`); });
    await use(errors);
    expect(errors, "page errors").toEqual([]);
  }, { auto: true }],
  page: async ({ page, signedIn, external }, use) => {
    if (signedIn) await page.addInitScript(([k, s]) => localStorage.setItem(k, s), [AUTH_KEY, JSON.stringify(session)]);
    await page.route(/^https?:\/\/(?!localhost)/, (r) => { external.push(r.request().url()); return r.abort(); });
    await page.route(/supabase\.co/, (r) => {
      const u = r.request().url();
      if (u.includes("/auth/v1/user")) return r.fulfill({ json: session.user });
      if (u.includes("/rpc/site_role")) return r.fulfill({ json: "player" });
      if (u.includes("/rpc/leaderboard")) return r.fulfill({ json: BOARD });
      if (u.includes("/rpc/")) return r.fulfill({ json: [] });
      if (u.includes("/rest/v1/")) return r.fulfill({ json: [] });
      return r.fulfill({ json: {} });
    });
    // a test can override any of these with its own page.route: the latest route wins
    await page.route("**/api/game", (r) => r.fulfill({ body: HERO, contentType: "application/json" }));
    await page.route("**/api/world", (r) => r.fulfill({ status: 404, body: "" }));
    await page.route("**/api/influence*", (r) => r.fulfill({ json: { available: false, impacts: [], circles: {} } }));
    await page.route("**/api/arena", (r) => r.fulfill({ status: 503, json: { error: "Арена ещё не открыта" } }));
    await use(page);
  },
});

export { expect };

/** The page must not scroll sideways: the usual way a phone layout breaks. */
export async function expectNoHorizontalScroll(page: Page) {
  const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
  expect(scroll, "page is wider than the screen").toBeLessThanOrEqual(width);
}
