// Where a hero is on the world map and where they are heading, for the hero marker on the map.
// The engine keeps the hero's position as a city, "near a city" or a share of a route between two cities (QuestPos / move task);
// here that becomes a point in map units plus the line along the roads from the hero to the destination.
import { hexCenter } from "./landscape.js";
import { heroRoute, placeForm, PLACES, travelCells, travelStep } from "./world.js";
import { hexNeighbors } from "./landscape.js";
import type { HeroState } from "./engine.js";

export type Pt = [number, number];
export interface HeroOnMap {
  /** the hero's point (map units, hex centres are hexCenter(x, y)) */
  at: Pt;
  /** the line from the hero to the destination along the roads, starting at `at`; empty when the hero is not going anywhere */
  path: Pt[];
  /** destination city id (when the hero heads for a city) */
  to?: number;
  /** what the hero is doing, in a few words */
  status: string;
}

/** Marker colour of each people (the six starting races). */
export const RACE_COLORS: Record<string, string> = {
  HUMAN: "#2457c5", ELF: "#9446d0", ORC: "#d9481a", GOBLIN: "#13998f", DWARF: "#4a5563", HALFLING: "#e2a90f",
};
export const raceColor = (race: string) => RACE_COLORS[race] ?? "#7a1f1c";

const centre = (id: number): Pt => { const p = PLACES[id]; return p ? hexCenter(p.x, p.y) : [0, 0]; };
/** a point next to a city (a hero standing in a city sits at the corner of its hex, so the city icon stays visible) */
const beside = (id: number, dist: number, angle: number): Pt => { const [x, y] = centre(id); return [x + Math.cos(angle) * dist, y + Math.sin(angle) * dist]; };
const IN_CITY_ANGLE = Math.PI / 5;
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 2 ** 32; };

/** the point at share f (0..1) of a route between two cities, and the index of the last route cell before it */
function along(cells: Pt[], f: number): { pt: Pt; i: number } {
  const n = cells.length - 1;
  if (n <= 0) return { pt: cells[0], i: 0 };
  const k = Math.min(n, Math.max(0, f)) * n, i = Math.min(n - 1, Math.floor(k)), t = k - i;
  const [ax, ay] = cells[i], [bx, by] = cells[i + 1];
  return { pt: [ax + (bx - ax) * t, ay + (by - ay) * t], i };
}
/** The part of a way (cells) between shares f0 and f1, as map points. */
function wayPart(way: [number, number][], f0: number, f1: number): { at: Pt; path: Pt[] } {
  const cells = way.map(([x, y]) => hexCenter(x, y));
  const s = along(cells, f0), e = along(cells, f1);
  if (f1 <= f0) return { at: s.pt, path: [] };
  return { at: s.pt, path: [s.pt, ...cells.slice(s.i + 1, e.i + 1), e.pt] };
}
/** The part of the hero's way between cities a→b (roads first, easy land off them) between shares f0 and f1. */
const routePart = (a: number, b: number, f0: number, f1: number) => wayPart(heroRoute(a, b).cells, f0, f1);
/**
 * A walkable cell in the outskirts of a city (1–2 hexes away), picked by `seed`, and the easiest way from it to the city gate.
 * Used for a hero wandering near a city or coming back to it.
 */
function outskirts(id: number, seed: number): [number, number][] {
  const p = PLACES[id];
  if (!p) return [];
  const ring = new Map<string, [number, number]>();
  for (const [ax, ay] of hexNeighbors(p.x, p.y)) for (const [bx, by] of [[ax, ay] as [number, number], ...hexNeighbors(ax, ay).map(([x, y]) => [x, y] as [number, number])])
    if (!(bx === p.x && by === p.y) && travelStep(bx, by) < Infinity) ring.set(`${bx},${by}`, [bx, by]);
  const cells = [...ring.values()];
  if (!cells.length) return [[p.x, p.y]];
  const start = cells[Math.floor(seed * cells.length) % cells.length];
  return travelCells(start, [p.x, p.y]) ?? [start, [p.x, p.y]];
}

/** Where the hero is on the map now and the line to where they are going. */
export function heroOnMap(h: HeroState): HeroOnMap {
  const home = h.placeId ?? PLACES.find((p) => p.name === h.town)?.id ?? 0;
  const q = h.quest, task = q?.task, pos = q?.pos;
  const name = (id: number | undefined) => (id === undefined ? "" : PLACES[id]?.name ?? "");
  const gen = (id: number) => (PLACES[id] ? placeForm(id, 1) : ""); // «у Смолокурни»
  // wandering near a city: a different walkable outskirt cell every few turns
  const wander = (id: number): Pt => { const w = outskirts(id, (hash(h.name) + Math.floor((h.stats?.ticks ?? 0) / 4) * 0.618) % 1); return hexCenter(...w[0]); };
  // the quest's own route: from one city to another (or to a point of the road)
  if (q && task?.k === "move") {
    const total = Math.max(1, task.length);
    const f = Math.min(1, task.progress / total), stop = Math.min(1, task.stop);
    if (task.from === task.to) {
      // coming back to a city from its outskirts
      const { at, path } = wayPart(outskirts(task.from, hash(h.name)), f, 1);
      return { at, path, to: task.to, status: `возвращается в город ${name(task.to)}` };
    }
    const { at, path } = routePart(task.from, task.to, f, stop);
    return { at, path, to: stop >= 1 ? task.to : undefined, status: stop >= 1 ? `в пути, цель: ${name(task.to)}` : `в пути к месту на дороге ${name(task.from)} — ${name(task.to)}` };
  }
  if (q && pos) {
    if (pos.road) { const [a, b, pct] = pos.road; return { at: routePart(a, b, pct, pct).at, path: [], status: `на дороге ${name(a)} — ${name(b)}` }; }
    if (pos.near !== undefined || task?.k === "near") { const id = task?.k === "near" ? task.place : pos.near!; return { at: wander(id), path: [], status: `бродит в окрестностях ${gen(id)}` }; }
    if (pos.at !== undefined) return { at: beside(pos.at, 0.42, IN_CITY_ANGLE), path: [], status: `в городе ${name(pos.at)}` };
  }
  if (h.mode === "return" || ((h.mode === "fight" || h.mode === "dead") && !q)) {
    // on the way back to the city after a quest or a fight: close to it, the line goes to the gate
    const { at, path } = wayPart(outskirts(home, hash(h.name)), 1 - Math.min(3, Math.max(0, h.modeTicks)) / 4, 1);
    return { at, path: h.mode === "return" ? path : [], to: home, status: h.mode === "return" ? `возвращается в город ${name(home)}` : `у ${gen(home)}` };
  }
  return { at: beside(home, 0.42, IN_CITY_ANGLE), path: [], status: `в городе ${name(home)}` };
}
