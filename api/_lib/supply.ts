// Supply between cities (owner's rules 2026-12-09, «Снабжение»). A contract is a resource exchange of the Book of
// Fates (cities.ts Exchange). Every hour each direction of each contract is checked: the supplier has the goods, the
// main road or a detour over other roads is passable, the contract is in force. A blocked route stops only that
// supply. A city covers consumption and upkeep with local production and actual imports first; what is left comes
// from its goods reserve, which is kept apart from the stock for growth and from the tax. If the reserve does not
// cover it, one supply order per cause opens; a quest removes the cause (opens the route) or delivers goods.
// Self-sufficiency: level >= 4, local production covering needs 48 game hours in a row, a reserve for 48 more.
// Imports are never forbidden. Numbers: race_config.ts.
import { RACE_RULES_CONFIG as RC } from "./race_config.js";
import { TEXTS } from "./race_texts.js";
import { remember, ruleLog, type PolicyState } from "./city_policy.js";
import { PLACES } from "./world_data.js";
import type { Exchange } from "./cities.js";

const HOUR = 3600 * 1000;

export interface RouteBlock { id: number; a: number; b: number; since: number; until?: number; reason: string }
export interface ContractStatus { ok: boolean; reason?: "route" | "supplier"; via?: "main" | "detour" }
export interface SupplyOrder { id: number; place: number; cause: string; reason: string; openedAt: number; closedAt?: number; deficit: number }
export interface SupplyState extends PolicyState {
  exchanges?: Exchange[];
  goods?: Record<number, number>;
  /** blocked roads between two cities (until a time, or until a quest opens them) */
  routeBlocks?: RouteBlock[];
  /** last check of every contract direction: "bill:ab" (a supplies b) / "bill:ba" */
  contracts?: Record<string, ContractStatus>;
  /** goods reserve of each city, apart from the stock for growth */
  reserve?: Record<number, number>;
  /** game hours in a row local production covered the city's needs */
  selfHours?: Record<number, number>;
  supplyOrders?: SupplyOrder[];
}
type Road = { a: number; b: number };

const nextId = (w: PolicyState) => (w.nextPolicyId = (w.nextPolicyId ?? 0) + 1);
const cityName = (id: number, f: 0 | 1 | 2 = 0) => PLACES[id]?.forms[f] ?? PLACES[id]?.name ?? "?";
const same = (r: Road, a: number, b: number) => (r.a === a && r.b === b) || (r.a === b && r.b === a);
export const blocked = (w: SupplyState, a: number, b: number, t: number) =>
  (w.routeBlocks ?? []).some((x) => same(x, a, b) && (x.until === undefined || x.until > t));

/** How goods go from one city to another: the main road, a detour over other passable roads, or not at all. */
export function routeStatus(w: SupplyState, roads: Road[], from: number, to: number, t: number): "main" | "detour" | null {
  const open = roads.filter((r) => !blocked(w, r.a, r.b, t));
  if (open.some((r) => same(r, from, to))) return "main";
  const seen = new Set([from]), queue = [from];
  while (queue.length) {
    const u = queue.shift()!;
    for (const r of open) {
      const v = r.a === u ? r.b : r.b === u ? r.a : -1;
      if (v < 0 || seen.has(v)) continue;
      if (v === to) return "detour";
      seen.add(v); queue.push(v);
    }
  }
  return null;
}
export const contractKey = (bill: number, supplierIsA: boolean) => `${bill}:${supplierIsA ? "ab" : "ba"}`;
/** is the supply in this direction of this contract stopped right now (last hourly check)? */
export const supplyStopped = (w: SupplyState, bill: number, supplierIsA: boolean) => w.contracts?.[contractKey(bill, supplierIsA)]?.ok === false;

/** Hourly check of every contract. Only the affected direction stops; changes go to the rule log. */
export function checkContracts(w: SupplyState, roads: Road[], t: number, hasGoods: (place: number) => boolean) {
  const next: Record<string, ContractStatus> = {};
  for (const e of w.exchanges ?? []) {
    if (e.b === null) continue; // a conversion is no delivery
    for (const supplierIsA of [true, false]) {
      const from = supplierIsA ? e.a : e.b, to = supplierIsA ? e.b : e.a;
      const key = contractKey(e.bill, supplierIsA);
      const via = routeStatus(w, roads, from, to, t);
      const st: ContractStatus = !via ? { ok: false, reason: "route" } : !hasGoods(from) ? { ok: false, reason: "supplier" } : { ok: true, via };
      next[key] = st;
      const old = w.contracts?.[key];
      if ((old?.ok ?? true) !== st.ok || (old?.via && st.via && old.via !== st.via)) {
        const byRoute = st.reason === "route" || (st.ok && (old?.reason === "route" || (old?.ok === true && old.via !== st.via)));
        ruleLog(w, t, byRoute ? "route" : "contract",
          TEXTS.supplyChanged(cityName(from, 1), cityName(to, 2), st), to, !st.ok || old?.ok === false);
      }
    }
  }
  w.contracts = next;
}

/** Close a road for a while (or until a quest opens it). */
export function blockRoute(w: SupplyState, a: number, b: number, reason: string, now: number, hours?: number): RouteBlock | null {
  if (!PLACES[a] || !PLACES[b] || a === b) return null;
  const x: RouteBlock = { id: nextId(w), a, b, since: now, reason, ...(hours ? { until: now + hours * HOUR } : {}) };
  (w.routeBlocks ??= []).push(x);
  ruleLog(w, now, "route", TEXTS.routeBlocked(cityName(a, 1), cityName(b, 1), reason));
  return x;
}

/**
 * One hour of goods for one city: production goes first to its needs (already inside `net`), a surplus partly fills
 * the reserve up to its cap and the rest goes to growth; a deficit comes from the reserve first, then from the stock
 * for growth. The tax is money and goes to the growth stock, never to the reserve. Returns the new growth stock.
 */
export function goodsHour(w: SupplyState, place: number, goods: number, s: { net: number; tax: number; local: number; needs: number; stopped: string[] }, t: number): number {
  const reserve = (w.reserve ??= {});
  const r0 = reserve[place] ?? 0;
  const goodsNet = s.net - s.tax;
  let uncovered = 0;
  if (goodsNet >= 0) {
    const room = Math.max(0, RC.reserveCapHours * s.needs - r0);
    const toRes = Math.min(room, goodsNet * RC.reserveFillShare);
    reserve[place] = r0 + toRes;
    goods += goodsNet - toRes + s.tax;
  } else {
    const fromRes = Math.min(r0, -goodsNet);
    reserve[place] = r0 - fromRes;
    uncovered = -goodsNet - fromRes;
    goods += -uncovered + s.tax;
  }
  reserve[place] = Math.round(reserve[place] * 100) / 100;
  const self = (w.selfHours ??= {});
  self[place] = s.local >= s.needs ? (self[place] ?? 0) + 1 : 0;
  // orders: one per cause while the reserve fails to cover the needs; closed when the cause is gone
  const orders = (w.supplyOrders ??= []);
  const causes = s.stopped.length ? s.stopped.map((k) => `contract:${k}`) : ["production"];
  if (uncovered > 0) for (const cause of causes) {
    if (orders.some((o) => o.place === place && o.cause === cause && o.closedAt === undefined)) continue;
    const k = cause.startsWith("contract:") ? cause.slice(9) : "";
    const reason = k ? (w.contracts?.[k]?.reason === "route" ? "дорога к поставщику закрыта" : "поставщику нечего везти") : "местного производства не хватает";
    orders.push({ id: nextId(w), place, cause, reason, openedAt: t, deficit: Math.round(uncovered) });
    ruleLog(w, t, cause === "production" ? "contract" : w.contracts?.[k]?.reason === "route" ? "route" : "contract", TEXTS.supplyOrder(cityName(place, 2), reason), place);
  }
  for (const o of orders) {
    if (o.place !== place || o.closedAt !== undefined) continue;
    const gone = o.cause === "production" ? goodsNet >= 0 : w.contracts?.[o.cause.slice(9)]?.ok !== false;
    if (gone) { o.closedAt = t; ruleLog(w, t, o.cause === "production" ? "contract" : "route", TEXTS.supplyRestored(cityName(place, 2)), place); }
  }
  w.supplyOrders = orders.filter((o) => o.closedAt === undefined || t - o.closedAt < 7 * 24 * HOUR);
  return goods;
}
export const openOrders = (w: SupplyState, place: number) => (w.supplyOrders ?? []).filter((o) => o.place === place && o.closedAt === undefined);
export const hasSupplyOrder = (w: SupplyState, place: number) => openOrders(w, place).length > 0;
/** Self-sufficient now: level, 48 hours of local cover in a row, and a reserve for 48 more hours. */
export function selfSufficient(w: SupplyState, place: number, size: number, needs: number): boolean {
  return size >= RC.selfSufficientMinSize && (w.selfHours?.[place] ?? 0) >= RC.selfSufficientHours
    && (w.reserve?.[place] ?? 0) >= RC.selfSufficientReserveHours * needs;
}

/**
 * A successful supply quest for a city with an open order: a closed route opens (its blocks are lifted), otherwise
 * the delivered goods go to the reserve. Applied once per key (quest id + city + kind).
 */
export function supplyQuest(w: SupplyState, place: number, key: string, now: number, roads: Road[]): boolean {
  const order = openOrders(w, place)[0];
  if (!order || !remember(w, "supply:" + key)) return false;
  const k = order.cause.startsWith("contract:") ? order.cause.slice(9) : "";
  if (k && w.contracts?.[k]?.reason === "route") {
    const [bill, dir] = k.split(":");
    const e = (w.exchanges ?? []).find((x) => x.bill === Number(bill));
    if (e && e.b !== null) {
      const from = dir === "ab" ? e.a : e.b;
      // open the main road between the two cities (and any block on it)
      w.routeBlocks = (w.routeBlocks ?? []).filter((x) => !same(x, from, place));
      if (!routeStatus(w, roads, from, place, now)) w.routeBlocks = w.routeBlocks.filter((x) => x.a !== place && x.b !== place);
      w.contracts![k] = { ok: true, via: routeStatus(w, roads, from, place, now) ?? "main" };
      ruleLog(w, now, "quest", TEXTS.routeOpened(cityName(from, 1), cityName(place, 1)), place);
      return true;
    }
  }
  (w.reserve ??= {})[place] = (w.reserve[place] ?? 0) + RC.deliveredGoods;
  ruleLog(w, now, "quest", TEXTS.goodsDelivered(cityName(place, 2), RC.deliveredGoods), place);
  return true;
}
