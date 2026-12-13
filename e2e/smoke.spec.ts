import { BOARD, HERO_NAME, expect, expectNoHorizontalScroll, test } from "./fixtures";

test.describe("signed out", () => {
  test.use({ signedIn: false });

  test("main menu opens and leads to sign-in", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Amber Tails" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Главное меню" })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await page.goto("/#/tab/hero");
    await expect(page.locator('input[type="email"]').first()).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
});

test("hero page shows the player's hero", async ({ page }) => {
  await page.goto("/#/tab/hero");
  await expect(page.locator(".hero-head h2")).toHaveText(HERO_NAME);
  await expect(page.locator(".hero-tags .tag.amber")).toContainText("уровень");
  await expectNoHorizontalScroll(page);
});

test("a server error is shown instead of a blank page", async ({ page }) => {
  await page.route("**/api/game", (r) => r.fulfill({ status: 500, json: { error: "Сервер прилёг" } }));
  await page.goto("/#/tab/hero");
  await expect(page.locator(".err")).toHaveText("Сервер прилёг");
});

test("world map opens a city", async ({ page, isMobile }) => {
  await page.goto("/#/tab/world");
  await expect(page.locator(".world-map .city-pin").first()).toBeVisible();
  // a hero standing in a city covers its pin (hero dots are links), so tap a city no hero is standing on
  await page.locator(".world-map .hero-dot").first().waitFor({ timeout: 5000 }).catch(() => {});
  const free = await page.locator(".world-map .city-pin").evaluateAll((pins) => pins.findIndex((p) => {
    const r = p.getBoundingClientRect();
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!top && p.contains(top);
  }));
  const pin = page.locator(".world-map .city-pin").nth(Math.max(0, free));
  if (isMobile) await pin.tap(); else await pin.click();
  await expect(page.locator(".city h3").first()).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("encyclopedia lists creatures and opens a preview", async ({ page }) => {
  await page.goto("/#/tab/knowledge/mobs");
  const rows = page.locator(".lore-row");
  await expect(rows.first()).toBeVisible();
  await rows.first().getByRole("button", { name: "Кратко" }).click();
  await expect(page.locator(".lore-body").first()).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test("rating shows the leaderboard", async ({ page }) => {
  await page.goto("/#/tab/top");
  await expect(page.locator(".top-table")).toContainText(BOARD[0].name);
  await expectNoHorizontalScroll(page);
});

test("menu navigation reaches every main section", async ({ page }) => {
  await page.goto("/");
  for (const name of ["Мир", "Энциклопедия"]) {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Главное меню" }).getByRole("button", { name }).click();
    await expect(page).toHaveURL(/#\/tab\//);
    await expect(page.locator("header.top")).toBeVisible();
  }
});

test("no error reports leave the browser when monitoring is off", async ({ page, external }) => {
  await page.goto("/#/tab/hero");
  await expect(page.locator(".hero-head h2")).toHaveText(HERO_NAME);
  expect(external.filter((u) => /sentry/.test(u))).toEqual([]);
});

test("approved seven-tab navigation keeps each section live in dark mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/#/tab/hero");
  const nav = page.getByRole("navigation", { name: "Разделы игры", exact: true });
  await expect(nav.getByRole("button")).toHaveCount(7);
  for (const [name, route] of [["Персонажи", "characters"], ["Мир", "world"], ["Энциклопедия", "knowledge"], ["Книга Судеб", "fates"], ["Газета", "newspaper"], ["Гильдии", "guilds"], ["К игре", "hero"]]) {
    await nav.getByRole("button", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#/tab/${route}$`));
    await expect(page.locator(".painted-sky")).toBeVisible();
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(page.locator(".app")).toHaveCSS("color", "rgb(0, 0, 0)");
    await expectNoHorizontalScroll(page);
  }
  await expect(page.locator('[data-tab="guilds"] .nav-art')).toHaveCSS("background-image", /mockingbird-rest/);
  await page.getByRole("button", { name: "Ещё", exact: true }).click();
  await page.getByRole("navigation", { name: "Дополнительные разделы" }).getByRole("button", { name: "Коллекция", exact: true }).click();
  await expect(page).toHaveURL(/#\/tab\/collection$/);
});

test("map markers retain cell scale and city details stay below the map", async ({ page }) => {
  await page.goto("/#/tab/world");
  const map = page.locator('.world-map svg');
  const pin = page.locator('.city-pin').first();
  await pin.waitFor();
  for (let step = 0; step < 3; step++) {
    if (step) await page.getByRole('button', { name: 'Приблизить', exact: true }).click();
    const dimensions = await pin.evaluate(el => {
      const icon = el.querySelector('.city-seal')!.getBoundingClientRect();
      const svg = el.ownerSVGElement!.getBoundingClientRect();
      return { width: icon.width / svg.width, height: icon.height / svg.height };
    });
    expect(dimensions.width).toBeLessThan(.15);
    expect(dimensions.height).toBeLessThan(.2);
  }
  await pin.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.map-selection .city')).toBeVisible();
  await expect(page.locator('.map-selection')).toHaveCSS('position', 'static');
  const mapBox = await map.boundingBox();
  const details = await page.locator('.map-selection').boundingBox();
  expect(details!.y).toBeGreaterThanOrEqual(mapBox!.y + mapBox!.height);
  await expectNoHorizontalScroll(page);
});
