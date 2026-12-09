// Hero refresh (audit items 2–3): a failed refresh is retried after 2 s, 5 s, then every 15 s,
// and a hidden tab does not poll the server at all. Timers run on Playwright's fake clock.
import { readFileSync } from "node:fs";
import { expect, test } from "./fixtures";

const T0 = new Date("2026-12-09T12:00:00Z").getTime();
const fixture = JSON.parse(readFileSync(".tmp/hero.json", "utf8"));
// the next tick is always due, so every successful answer asks for a new refresh in 0.8 s
const due = () => JSON.stringify({ ...fixture, lastTick: T0 - 3600_000, serverTime: T0, tickSec: 3600 });

test.skip(({ isMobile }) => isMobile, "timing logic is the same on phones");

test("a failed refresh is retried after 2 s and 5 s instead of stopping", async ({ page }) => {
  let calls = 0;
  await page.clock.install({ time: T0 });
  await page.route("**/api/game", (r) => {
    calls++;
    if (calls === 2 || calls === 3) return r.fulfill({ status: 500, json: { error: "Ошибка сервера" } });
    return r.fulfill({ body: due(), contentType: "application/json" });
  });
  await page.goto("/#/tab/hero");
  await expect(page.locator(".hero-head h2")).toBeVisible();
  await expect.poll(() => calls).toBe(1);
  await page.clock.runFor(1000); // 0.8 s: the refresh, which fails
  await expect.poll(() => calls).toBe(2);
  await page.clock.runFor(1500); // the first retry waits 2 s
  expect(calls).toBe(2);
  await page.clock.runFor(700);
  await expect.poll(() => calls).toBe(3); // fails again
  await page.clock.runFor(4000); // the second retry waits 5 s
  expect(calls).toBe(3);
  await page.clock.runFor(1200);
  await expect.poll(() => calls).toBe(4); // succeeds: back to the normal rhythm
  await expect(page.locator(".hero-head h2")).toBeVisible();
});

test("a hidden tab does not poll and refreshes when shown again", async ({ page }) => {
  let calls = 0;
  await page.clock.install({ time: T0 });
  await page.route("**/api/game", (r) => { calls++; return r.fulfill({ body: due(), contentType: "application/json" }); });
  await page.goto("/#/tab/hero");
  await expect(page.locator(".hero-head h2")).toBeVisible();
  const setHidden = (hidden: boolean) => page.evaluate((h) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  await setHidden(true);
  await page.waitForTimeout(100);
  const before = calls;
  await page.clock.runFor(120_000);
  await page.waitForTimeout(200);
  expect(calls, "no requests while hidden").toBe(before);
  await setHidden(false);
  await page.clock.runFor(1000);
  await expect.poll(() => calls).toBeGreaterThan(before);
});
