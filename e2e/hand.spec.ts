// The Keeper's hand: cards must never be cut off, and combining must not make them jump.
import { readFileSync } from "node:fs";
import { expect, expectNoHorizontalScroll, test } from "./fixtures";

test("combining shows every card whole, with the button always in reach", async ({ page }) => {
  await page.goto("/#/tab/hero");
  await page.getByRole("button", { name: "Превратить карты" }).click();
  const hand = page.locator(".card.hand");
  const cards = hand.locator(".gcard");
  await expect(hand.locator(".gc-face").first()).toBeVisible();
  const cut = await cards.evaluateAll((els) => {
    const box = document.querySelector(".card.hand")!.getBoundingClientRect();
    return els.filter((el) => { const r = el.getBoundingClientRect(); return r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom; }).length;
  });
  expect(cut, "cards outside the panel").toBe(0);
  // a far card is marked with one tap, and «Превратить» is still on the screen next to it
  await cards.last().getByRole("button").click();
  await expect(cards.last()).toHaveClass(/picked/);
  await expect(page.locator(".combine-bar button")).toBeInViewport({ ratio: 1 });
  await expectNoHorizontalScroll(page);
});

test("the fan of cards does not scroll up and down", async ({ page }) => {
  await page.goto("/#/tab/hero");
  const track = page.locator(".fan-track");
  await expect(track.locator(".gc-face").first()).toBeVisible();
  await expect(track).toHaveCSS("overflow-y", "hidden");
  const card = await track.locator(".fan-slot[aria-current]").boundingBox();
  const box = await track.boundingBox();
  expect(card!.y).toBeGreaterThanOrEqual(box!.y);
  expect(card!.y + card!.height).toBeLessThanOrEqual(box!.y + box!.height);
});

test("painted cards do not flash placeholders after a combine", async ({ page }) => {
  const state = JSON.parse(readFileSync(".tmp/hero.json", "utf8"));
  await page.route("**/api/game", (r) => {
    if (r.request().postData()?.includes("combine")) { state.hero.cards.splice(0, 1); state.hero.cardMeta?.splice(0, 1); }
    return r.fulfill({ json: state });
  });
  await page.goto("/#/tab/hero");
  await page.getByRole("button", { name: "Превратить карты" }).click();
  const hand = page.locator(".card.hand");
  const count = await hand.locator(".gcard-art").count();
  // a single common card cannot be combined, so take a rarer one
  await hand.locator(".gcard:not(.r0):not(.dim)").first().getByRole("button").click();
  await page.evaluate(() => {
    const w = window as unknown as { flashed: number }; w.flashed = 0;
    new MutationObserver(() => { w.flashed = Math.max(w.flashed, document.querySelectorAll(".hand .gc-placeholder").length); })
      .observe(document.querySelector(".card.hand")!, { childList: true, subtree: true });
  });
  await page.locator(".combine-bar button").click();
  await expect(hand.locator(".gcard-art")).toHaveCount(count - 1);
  expect(await page.evaluate(() => (window as unknown as { flashed: number }).flashed)).toBe(0);
});
