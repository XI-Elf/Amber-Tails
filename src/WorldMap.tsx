import { entityHref } from "./EntityLink";
import { memo, type CSSProperties, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent as RPointerEvent } from "react";
import { HEX_ROW, hexCenter, hexNeighbors, stepHex } from "../api/_lib/landscape";
import { cellOwners, currentRoads, getWorld, isKnown, knownRegions, landGrid, MAP_H, MAP_W, PLACES, RIVERS, TERRAIN_NAMES } from "../api/_lib/world";

import { AREA_KINDS, LINE_GAP, placeLabels, regionCells } from "./mapLabels";
import { raceColor, type Pt } from "../api/_lib/heromap";

/** a hero on the map: a circle in the colour of their people, and while travelling a line along the roads to the destination */
export interface HeroMarker { name: string; race: string; raceName: string; mine?: boolean; at: Pt; path: Pt[]; to?: number; status: string; dead?: boolean }

// Watercolor fills and ink marks retain the existing hex geometry and hit testing.
const FILL: Record<string, string> = {
  HEATH: "#c4c5a4", HILLS: "#c9b692", MOUNTAINS: "#a89980", PUMICE: "#e5d9ba", FOREST: "#a0b09a", DARK_FOREST: "#718d7d",
  SWAMP: "#a7b8a8", MIST: "#cfdad2", RIVER: "#c4c5a4", FALLS: "#7a5a3a", LAKE: "#93b1b7", WRECKS: "#b89c78", CLIFF: "#7a5534",
  FLOATING_ROCK: "#cdb47e", SKY: "#c4d4cf", STORM: "#85969c",
  SUBURB: "#c6ae8c", FIELDS: "#d6c99e", CLEARING: "#bbc3a4", QUARRY: "#cbb79a", JUNKYARD: "#ab9d8c", MOORING: "#d8b87c",
  UNKNOWN: "#efe6cf",
};
const INK: Record<string, string> = {
  HEATH: "#8e9a3c", HILLS: "#7c5a26", MOUNTAINS: "#4f3214", PUMICE: "#b3a274", FOREST: "#2f6a24", DARK_FOREST: "#1c4a1c",
  SWAMP: "#3d7a5c", MIST: "#8a978e", WRECKS: "#5e4a36", FLOATING_ROCK: "#7d6a52", STORM: "#f4e27a", SKY: "#7ab6df",
  SUBURB: "#7a3d1c", FIELDS: "#b49a2e", CLEARING: "#5b6a2c", QUARRY: "#6b5f4c", JUNKYARD: "#4a4038", MOORING: "#6b4a2a", LAKE: "#2f6fb0",
};
const SKY_KINDS = new Set(["SKY", "STORM"]);
const LABEL: Record<string, { fill: string; size: number }> = {
  sky: { fill: "#174a7a", size: 1.05 }, storm: { fill: "#232842", size: 0.85 }, cliff: { fill: "#3b2a1c", size: 0.8 },
  mountains: { fill: "#3a2410", size: 0.95 }, pumice: { fill: "#4b3a26", size: 0.85 }, forest: { fill: "#10300f", size: 1.05 },
  swamp: { fill: "#143d2c", size: 0.95 }, mist: { fill: "#3b4448", size: 0.85 }, river: { fill: "#174a7a", size: 0.6 }, heath: { fill: "#3d3a12", size: 0.9 },
  lake: { fill: "#0e3560", size: 0.6 }, wrecks: { fill: "#2b2118", size: 0.9 },
};
/** city rank by size, for titles */
export const cityRank = (size: number) => (size <= 2 ? "хутор" : size <= 4 ? "посёлок" : size <= 6 ? "город" : size <= 8 ? "большой город" : "столица края");

const R = 1 / Math.sqrt(3); // hex circumradius when a hex is 1 wide
const hexPoints = (x: number, y: number, k = 1) => {
  const [cx, cy] = hexCenter(x, y);
  return [-90, -30, 30, 90, 150, 210].map((a) => `${(cx + Math.cos((a * Math.PI) / 180) * R * k).toFixed(3)},${(cy + Math.sin((a * Math.PI) / 180) * R * k).toFixed(3)}`).join(" ");
};
/** the edge two neighbouring hexes share, as a path segment */
function sharedEdge(x: number, y: number, a: number, b: number) {
  const [cx, cy] = hexCenter(x, y), [nx, ny] = hexCenter(a, b), mx = (cx + nx) / 2, my = (cy + ny) / 2, dx = ny - cy, dy = -(nx - cx), h = R / 2;
  return `M${(mx + dx * h).toFixed(3)} ${(my + dy * h).toFixed(3)}L${(mx - dx * h).toFixed(3)} ${(my - dy * h).toFixed(3)}`;
}
// cheap deterministic jitter for glyphs
const jit = (x: number, y: number, k: number) => (((x * 73856093) ^ (y * 19349663) ^ (k * 83492791)) >>> 0) % 1000 / 1000;

/** The small mark of a terrain in the middle of its hex (path data, drawn in the terrain's ink colour). */
function glyph(t: string, x: number, y: number): { d: string; fill?: boolean } | null {
  const [hx, hy] = hexCenter(x, y);
  const cx = hx + (jit(x, y, 1) - 0.5) * 0.12, cy = hy + 0.04 + (jit(x, y, 2) - 0.5) * 0.1;
  const tree = (px: number, py: number, s: number) => `M${px} ${py - 0.3 * s}l${0.17 * s} ${0.3 * s}h${-0.34 * s}zM${px} ${py}v${0.08 * s}`;
  switch (t) {
    case "FOREST": return { d: tree(cx - 0.12, cy + 0.02, 0.8) + tree(cx + 0.13, cy - 0.04, 0.9), fill: true };
    case "DARK_FOREST": return { d: tree(cx - 0.18, cy + 0.05, 0.85) + tree(cx + 0.02, cy - 0.08, 1) + tree(cx + 0.2, cy + 0.06, 0.8), fill: true };
    case "MOUNTAINS": return { d: `M${cx - 0.3} ${cy + 0.16}l0.18-0.34l0.08 0.1l0.12-0.2l0.22 0.44zM${cx - 0.03} ${cy - 0.24}l0.04 0.1`, fill: true };
    case "HILLS": return { d: `M${cx - 0.28} ${cy + 0.1}q0.14-0.24 0.28 0M${cx} ${cy + 0.02}q0.14-0.24 0.28 0` };
    case "HEATH": return { d: `M${cx - 0.1} ${cy + 0.08}l-0.05-0.12M${cx - 0.1} ${cy + 0.08}v-0.14M${cx - 0.1} ${cy + 0.08}l0.05-0.12M${cx + 0.12} ${cy + 0.1}l-0.04-0.1M${cx + 0.12} ${cy + 0.1}v-0.12M${cx + 0.12} ${cy + 0.1}l0.04-0.1` };
    case "SWAMP": return { d: `M${cx - 0.24} ${cy + 0.1}h0.48M${cx - 0.16} ${cy}h0.32M${cx - 0.08} ${cy + 0.1}v-0.16M${cx + 0.06} ${cy + 0.1}v-0.12` };
    case "MIST": return { d: `M${cx - 0.26} ${cy - 0.04}q0.13-0.08 0.26 0t0.26 0M${cx - 0.2} ${cy + 0.1}q0.1-0.08 0.2 0t0.2 0` };
    case "PUMICE": return { d: `M${cx - 0.12} ${cy}a0.06 0.06 0 1 0 0.001 0M${cx + 0.1} ${cy + 0.06}a0.05 0.05 0 1 0 0.001 0M${cx} ${cy - 0.12}a0.04 0.04 0 1 0 0.001 0`, fill: true };
    case "WRECKS": return { d: `M${cx - 0.26} ${cy + 0.02}q0.26 0.24 0.52 0zM${cx + 0.02} ${cy + 0.02}v-0.3l0.16 0.12z`, fill: true };
    case "SUBURB": return { d: `M${cx - 0.24} ${cy + 0.14}v-0.16l0.11-0.1l0.11 0.1v0.16zM${cx + 0.02} ${cy + 0.14}v-0.22l0.11-0.1l0.11 0.1v0.22z`, fill: true };
    case "FIELDS": return { d: `M${hx - 0.26} ${hy - 0.1}h0.52M${hx - 0.3} ${hy + 0.02}h0.6M${hx - 0.26} ${hy + 0.14}h0.52` };
    case "CLEARING": return { d: `M${cx - 0.16} ${cy + 0.08}h0.09v-0.07h-0.09zM${cx + 0.06} ${cy}h0.09v-0.07h-0.09z`, fill: true };
    case "QUARRY": return { d: `M${cx - 0.22} ${cy - 0.04}l0.08 0.16h0.28l0.08-0.16` };
    case "JUNKYARD": return { d: `M${cx - 0.08} ${cy}m-0.09 0a0.09 0.09 0 1 0 0.18 0a0.09 0.09 0 1 0 -0.18 0M${cx + 0.05} ${cy + 0.12}l0.18-0.22` };
    case "MOORING": return { d: `M${cx} ${cy + 0.14}v-0.34M${cx - 0.13} ${cy - 0.12}q0.13 0.1 0.26 0` };
    case "FLOATING_ROCK": return { d: `M${cx - 0.24} ${cy - 0.02}q0.24-0.18 0.48 0l-0.16 0.24l-0.08 0.14l-0.1-0.12z`, fill: true };
    case "STORM": return { d: `M${cx + 0.04} ${cy - 0.24}l-0.14 0.22h0.1l-0.08 0.2l0.2-0.26h-0.1l0.08-0.16z`, fill: true };
    case "SKY": return jit(x, y, 5) < 0.22 ? { d: `M${cx - 0.18} ${cy}q0.06-0.1 0.14-0.04q0.08-0.1 0.16 0q0.08-0.02 0.08 0.06h-0.38z`, fill: true } : null;
    case "LAKE": return { d: `M${cx - 0.18} ${cy - 0.02}q0.09-0.06 0.18 0t0.18 0` };
    default: return null;
  }
}

/** City icon by rank: a hut, houses, a town with a tower, a walled city, the capital's castle. */
function cityIcon(cx: number, cy: number, size: number): string {
  if (size <= 2) return `M${cx - 0.16} ${cy + 0.14}v-0.16l0.16-0.14l0.16 0.14v0.16z`;
  if (size <= 4) return `M${cx - 0.3} ${cy + 0.16}v-0.16l0.14-0.12l0.14 0.12v0.16zM${cx + 0.02} ${cy + 0.16}v-0.22l0.14-0.12l0.14 0.12v0.22z`;
  if (size <= 6) return `M${cx - 0.3} ${cy + 0.18}v-0.18l0.12-0.1l0.12 0.1v0.18zM${cx - 0.04} ${cy + 0.18}v-0.42h0.06v-0.06h0.06v0.06h0.06v0.42zM${cx + 0.16} ${cy + 0.18}v-0.16l0.1-0.08l0.1 0.08v0.16z`;
  const w = size >= 9 ? 0.36 : 0.3, h = size >= 9 ? 0.26 : 0.2;
  // battlements: a wall with towers at both ends, the capital gets a keep in the middle
  return `M${cx - w} ${cy + 0.18}v${-h - 0.1}h0.08v0.05h0.06v-0.05h0.06v${h + 0.1}zM${cx + w - 0.2} ${cy + 0.18}v${-h - 0.1}h0.06v0.05h0.06v-0.05h0.08v${h + 0.1}z`
    + `M${cx - w + 0.2} ${cy + 0.18}v${-h + 0.04}h${2 * w - 0.4}v${h - 0.04}z`
    + (size >= 9 ? `M${cx - 0.07} ${cy - 0.06}v-0.26h0.04v-0.05h0.06v0.05h0.04v0.26z` : "");
}

/** The world map: hexes of terrain, rivers and lakes, roads and air lanes, region names and cities. */
/** The hex under a point of the map (map units). */
export function cellAtPoint(px: number, py: number): [number, number] | null {
  const y0 = Math.round((py - R) / HEX_ROW);
  let best: [number, number] | null = null, bd = Infinity;
  for (let y = y0 - 1; y <= y0 + 1; y++) for (let x = Math.floor(px) - 2; x <= Math.floor(px) + 1; x++) {
    if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
    const [cx, cy] = hexCenter(x, y), d = (cx - px) ** 2 + (cy - py) ** 2;
    if (d < bd) { bd = d; best = [x, y]; }
  }
  return best;
}

/** what region names must not cover: city icons and the small labels of rivers and lakes */
function labelObstacles() {
  const rects: [number, number, number, number][] = []; // x0, y0, x1, y1
  for (const c of PLACES) {
    const [cx, cy] = hexCenter(c.x, c.y);
    rects.push([cx - 0.5, cy - 0.55, cx + 0.5, cy + 0.55]);
  }
  for (const r of knownRegions()) {
    if (AREA_KINDS.has(r.kind)) continue;
    const fs = LABEL[r.kind]?.size ?? 0.6, lx = r.x + 0.5, ly = r.y * HEX_ROW + R, w = measureEm(r.name) * fs, h = 0.8 * fs;
    const a = (r.angle * Math.PI) / 180, hw = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h) / 2, hh = (Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * h) / 2;
    const cy = ly - 0.3 * fs; // the text sits on its baseline
    rects.push([lx - hw, cy - hh, lx + hw, cy + hh]);
  }
  return (x: number, y: number) => rects.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
}

const MAX_ZOOM = 6;
const LABEL_FONT = "Alegreya, Georgia, serif";
/** width of a region name in em, as the browser will draw it (a rough estimate where there is no canvas) */
const measureCache = new Map<string, number>();
let measureCtx: CanvasRenderingContext2D | null | undefined;
function measureEm(text: string): number {
  const key = text;
  const hit = measureCache.get(key); if (hit !== undefined) return hit;
  if (measureCtx === undefined) measureCtx = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  let w = text.length * 0.56;
  if (measureCtx) { measureCtx.font = `italic 700 100px ${LABEL_FONT}`; w = measureCtx.measureText(text).width / 100; }
  w += text.length * LETTER_SPACING; // letter-spacing is added after each letter
  measureCache.set(key, w);
  return w;
}
const LETTER_SPACING = 0.08; // em

export default memo(function WorldMap({ heroTown, sel, onSelect, sizes, ver, selCell, onSelectCell, heroes }: {
  heroTown?: string; sel: number | null; onSelect: (id: number) => void; sizes: Record<number, number>; ver: number;
  selCell?: [number, number] | null; onSelectCell?: (cell: [number, number]) => void; heroes?: HeroMarker[];
}) {
  function click(e: MouseEvent<SVGSVGElement>) {
    if (!onSelectCell) return;
    const svg = e.currentTarget, m = svg.getScreenCTM();
    if (!m) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const c = cellAtPoint(pt.x, pt.y);
    if (c) onSelectCell(c);
  }
  // region names are fitted with the real font's widths, so place them again once the fonts have loaded
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => { let live = true; document.fonts?.ready.then(() => { measureCache.clear(); if (live) setFontsReady(true); }); return () => { live = false; }; }, []);
  const map = useMemo(() => {
    const w = getWorld();
    const grid = landGrid(w);
    const owners = cellOwners(w);
    const at = (x: number, y: number) => grid[y]?.[x] ?? "SKY";
    const fills: Record<string, string[]> = {}, inks: Record<string, { stroke: string[]; fill: string[] }> = {};
    const fog: string[] = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const cliff: string[] = [], borders: string[] = [];
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const t = at(x, y);
      const [cx, cy] = hexCenter(x, y);
      if (t === "UNKNOWN") {
        if (hexNeighbors(x, y).some(([a, b]) => at(a, b) !== "UNKNOWN")) fog.push(hexPoints(x, y));
        continue;
      }
      x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      (fills[t] ??= []).push(hexPoints(x, y));
      const g = glyph(t, x, y);
      if (g) { const k = (inks[t] ??= { stroke: [], fill: [] }); (g.fill ? k.fill : k.stroke).push(g.d); }
      const land = !SKY_KINDS.has(t);
      for (const [a, b] of hexNeighbors(x, y)) {
        // the Great Drop: a dark edge wherever land meets the open sky
        if (land && t !== "MOORING" && t !== "FLOATING_ROCK" && (SKY_KINDS.has(at(a, b)) || at(a, b) === "MOORING")) cliff.push(sharedEdge(x, y, a, b));
        // borders of cities' lands (each shared edge once)
        if ((b > y || (b === y && a > x)) && at(a, b) !== "UNKNOWN") {
          const o1 = owners[y]?.[x] ?? -1, o2 = owners[b]?.[a] ?? -1;
          if (o1 !== o2 && (o1 >= 0 || o2 >= 0)) borders.push(sharedEdge(x, y, a, b));
        }
      }
    }
    // rivers: polylines through the known part of each river
    const rivers: string[] = [];
    for (const r of RIVERS) {
      let pts: string[] = [];
      for (const [x, y] of r.cells) {
        if (at(x, y) === "UNKNOWN") { if (pts.length > 1) rivers.push(pts.join(" ")); pts = []; continue; }
        const [cx, cy] = hexCenter(x, y);
        pts.push(`${cx.toFixed(3)},${cy.toFixed(3)}`);
      }
      if (pts.length > 1) rivers.push(pts.join(" "));
    }
    // roads on land and air lanes over the sky, split where they cross the cliff; fords where they cross a river
    const lanes: { pts: string; air: boolean }[] = [], fords: [number, number][] = [];
    for (const r of currentRoads()) {
      let x: number = PLACES[r.a].x, y: number = PLACES[r.a].y;
      let air = SKY_KINDS.has(at(x, y)) || at(x, y) === "FLOATING_ROCK";
      const c0 = hexCenter(x, y);
      let pts = [`${c0[0].toFixed(3)},${c0[1].toFixed(3)}`];
      for (const ch of r.path) {
        [x, y] = stepHex(x, y, ch);
        const t = at(x, y), [cx, cy] = hexCenter(x, y);
        if (t === "RIVER" && !PLACES.some((p) => p.x === x && p.y === y)) fords.push([cx, cy]);
        const a = SKY_KINDS.has(t) || ((t === "FLOATING_ROCK" || t === "MOORING") && air);
        pts.push(`${cx.toFixed(3)},${cy.toFixed(3)}`);
        if (a !== air) { lanes.push({ pts: pts.join(" "), air }); pts = [`${cx.toFixed(3)},${cy.toFixed(3)}`]; air = a; }
      }
      lanes.push({ pts: pts.join(" "), air });
    }
    const pad = 1.2;
    const box = { x: Math.max(-0.5, x0 - pad), y: Math.max(-0.5, y0 - pad), w: 0, h: 0 };
    box.w = Math.min(MAP_W + 1, x1 + pad) - box.x; box.h = Math.min(MAP_H * HEX_ROW + 1, y1 + pad) - box.y;
    // hexes with a players' legend get a small quill, and a name of their own if they were given one
    const legends: { x: number; y: number; name?: string; text: string }[] = [];
    for (const [k, rec] of Object.entries(w.cells ?? {})) {
      if (!rec.legend && !rec.name) continue;
      const i = Number(k), x = i % MAP_W, y = Math.floor(i / MAP_W);
      if (at(x, y) === "UNKNOWN") continue;
      const [cx, cy] = hexCenter(x, y);
      legends.push({ x: cx, y: cy, name: rec.name, text: rec.legend ?? "" });
    }
    // Masters' buildings from the Book of Fates: a small house
    const buildings: { x: number; y: number; name: string }[] = [];
    for (const b of Object.values(w.buildings ?? {})) { if (at(b.x, b.y) === "UNKNOWN") continue; const [cx, cy] = hexCenter(b.x, b.y); buildings.push({ x: cx, y: cy, name: b.name }); }
    return { buildings, fills, inks, fog, cliff: cliff.join(""), borders: borders.join(""), rivers, lanes, fords, box, regions: knownRegions().filter((r) => !AREA_KINDS.has(r.kind)), areas: placeLabels(knownRegions(), regionCells(knownRegions(), at, (i) => isKnown(i, w)), measureEm,
      (k) => (LABEL[k]?.size ?? 0.9) * 1.25, labelObstacles()), legends };
  }, [ver, fontsReady]);

  const { box } = map;
  // zoom and pan: the visible part of the map is a window into the whole box, same aspect ratio, never outside it
  const [view, setView] = useState({ s: 1, x: box.x, y: box.y });
  const svgRef = useRef<SVGSVGElement>(null);
  const viewRef = useRef(view); viewRef.current = view;
  const fit = (s: number, x: number, y: number) => {
    s = Math.min(MAX_ZOOM, Math.max(1, s));
    const w = box.w / s, h = box.h / s;
    return { s, x: Math.min(box.x + box.w - w, Math.max(box.x, x)), y: Math.min(box.y + box.h - h, Math.max(box.y, y)) };
  };
  useEffect(() => setView((v) => fit(v.s, v.x, v.y)), [box.x, box.y, box.w, box.h]); // the known world grew
  /** zoom by factor k keeping the map point under (clientX, clientY) in place (the centre when no point) */
  const zoomAt = (k: number, cx?: number, cy?: number) => {
    const svg = svgRef.current; if (!svg) return;
    const r = svg.getBoundingClientRect(), v = viewRef.current;
    const fx = cx === undefined ? 0.5 : (cx - r.left) / r.width, fy = cy === undefined ? 0.5 : (cy - r.top) / r.height;
    const px = v.x + fx * box.w / v.s, py = v.y + fy * box.h / v.s, s = Math.min(MAX_ZOOM, Math.max(1, v.s * k));
    const nv = fit(s, px - fx * box.w / s, py - fy * box.h / s);
    viewRef.current = nv; setView(nv);
  };
  useEffect(() => {
    const svg = svgRef.current; if (!svg) return;
    const wheel = (e: WheelEvent) => {
      // at the full map, scrolling down scrolls the page as usual
      if (e.deltaY > 0 && viewRef.current.s <= 1) return;
      e.preventDefault();
      zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0018)), e.clientX, e.clientY);
    };
    svg.addEventListener("wheel", wheel, { passive: false });
    return () => svg.removeEventListener("wheel", wheel);
  });
  // drag with one pointer, pinch with two; a drag is not a click
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ d: number; mx: number; my: number; moved: number } | null>(null);
  const dragged = useRef(false);
  const startGesture = () => {
    const p = [...pts.current.values()];
    const mx = p.reduce((a, q) => a + q.x, 0) / p.length, my = p.reduce((a, q) => a + q.y, 0) / p.length;
    const d = p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0;
    gesture.current = { d, mx, my, moved: gesture.current?.moved ?? 0 };
  };
  const down = (e: RPointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 1) { gesture.current = null; dragged.current = false; }
    startGesture();
  };
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    if (!pts.current.has(e.pointerId) || !gesture.current) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current, p = [...pts.current.values()];
    const mx = p.reduce((a, q) => a + q.x, 0) / p.length, my = p.reduce((a, q) => a + q.y, 0) / p.length;
    g.moved += Math.hypot(mx - g.mx, my - g.my);
    if (g.moved > 6 || p.length > 1) {
      if (!dragged.current) { dragged.current = true; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
      const r = e.currentTarget.getBoundingClientRect(), v = viewRef.current;
      let next = fit(v.s, v.x - (mx - g.mx) / r.width * box.w / v.s, v.y - (my - g.my) / r.height * box.h / v.s);
      viewRef.current = next;
      if (p.length > 1 && g.d > 0) {
        const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        zoomAt(d / g.d, mx, my); g.d = d;
        next = viewRef.current;
      } else setView(next);
    }
    g.mx = mx; g.my = my;
  };
  const up = (e: RPointerEvent<SVGSVGElement>) => {
    pts.current.delete(e.pointerId);
    if (pts.current.size) startGesture(); else gesture.current = null;
  };
  const vw = box.w / view.s, vh = box.h / view.s;
  // labels grow slower than the land when zooming in, so a close-up stays readable
  const ts = 1 / Math.sqrt(view.s);
  return (
    <div className="map-zoom">
    <svg ref={svgRef} viewBox={`${view.x.toFixed(3)} ${view.y.toFixed(3)} ${vw.toFixed(3)} ${vh.toFixed(3)}`} role="group" aria-label="Карта Янтарного Уступа"
      onClick={click} onClickCapture={(e) => { if (dragged.current) { e.stopPropagation(); e.preventDefault(); dragged.current = false; } }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      style={{ cursor: dragged.current ? "grabbing" : onSelectCell ? "crosshair" : undefined, touchAction: view.s > 1 ? "none" : "pan-y" }}>
      <defs>
        <pattern id="wm-unknown" width="0.6" height="0.6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <rect width="0.6" height="0.6" fill={FILL.UNKNOWN} /><path d="M0 0.3h0.6" stroke="#c9b98f" strokeWidth="0.05" />
        </pattern>
      </defs>
      <rect x={box.x - 1} y={box.y - 1} width={box.w + 2} height={box.h + 2} fill={FILL.UNKNOWN} />
      {/* one polygon list per terrain keeps the DOM small; grid appears on hover */}
      {Object.entries(map.fills).map(([t, polys]) => (
        <g key={t} fill={FILL[t] ?? FILL.HEATH} fillOpacity={0.82} stroke="none">
          <title>{TERRAIN_NAMES[t]}</title>
          {polys.map((p, i) => <polygon className="terrain-cell" key={i} points={p} />)}
        </g>
      ))}
      {Object.entries(map.inks).map(([t, k]) => (
        <g key={t} style={{ pointerEvents: "none" }}>
          {k.fill.length > 0 && <path d={k.fill.join("")} fill={INK[t] ?? "#555"} />}
          {k.stroke.length > 0 && <path d={k.stroke.join("")} fill="none" stroke={INK[t] ?? "#555"} strokeWidth={0.045} strokeLinecap="round" />}
        </g>
      ))}
      <g fill="url(#wm-unknown)" stroke="none"><title>{TERRAIN_NAMES.UNKNOWN}</title>{map.fog.map((p, i) => <polygon key={i} points={p} />)}</g>
      <path d={map.cliff} fill="none" stroke="#3b2410" strokeWidth={0.14} strokeLinecap="round" style={{ pointerEvents: "none" }} />
      {map.rivers.map((pts, i) => <polyline key={i} points={pts} fill="none" stroke="#638c97" strokeOpacity={0.65} strokeWidth={0.2} strokeLinejoin="round" strokeLinecap="round" style={{ pointerEvents: "none" }} />)}
      <path d={map.borders} fill="none" stroke="#8d4936" strokeWidth={0.055} strokeDasharray="0.12 0.1" strokeLinecap="round" opacity={0.65} style={{ pointerEvents: "none" }} />
      {map.lanes.map((l, i) => l.air
        ? <polyline key={i} points={l.pts} fill="none" stroke="#ffffff" strokeWidth={0.12} strokeDasharray="0.22 0.2" style={{ pointerEvents: "none" }} />
        : <polyline key={i} points={l.pts} fill="none" stroke="#4a2c10" strokeWidth={0.12} strokeDasharray="0.4 0.16" style={{ pointerEvents: "none" }} />)}
      {map.fords.map(([x, y], i) => <rect key={i} x={x - 0.16} y={y - 0.06} width={0.32} height={0.12} rx={0.03} fill="#5a3a1a"><title>брод</title></rect>)}
      {map.buildings.map((b, i) => (
        <path key={`b${i}`} style={{ pointerEvents: "none" }} d={`M${b.x - 0.2} ${b.y + 0.18}v-0.2l0.2-0.18l0.2 0.18v0.2z`} fill="#6b4a2b" stroke="#fffaf2" strokeWidth={0.04}><title>{b.name}</title></path>
      ))}
      {map.legends.map((l, i) => (
        <g key={`l${i}`} style={{ pointerEvents: "none" }}>
          <path d={`M${l.x - 0.12} ${l.y + 0.2}l0.3-0.42l0.06 0.05l-0.3 0.42z`} fill="#7a1f1c" />
          {l.name && <text x={l.x} y={l.y + 0.5} textAnchor="middle" fontSize={0.42 * ts} fontStyle="italic" fill="#5b1a14" stroke="#fffaf2" strokeWidth={0.12 * ts} paintOrder="stroke">{l.name}</text>}
        </g>
      ))}
      {map.areas.map((l) => {
        const st = LABEL[l.kind] ?? LABEL.heath, fs = l.size * ts, n = l.lines.length;
        // the box was fitted at full size; when zoomed in the text shrinks around the same centre, so it still fits
        const paint = { fontSize: fs, fontFamily: LABEL_FONT, fontStyle: "italic", fontWeight: 700, letterSpacing: LETTER_SPACING * fs,
          fill: st.fill, opacity: 0.9, stroke: "#fffbea", strokeWidth: 0.12 * fs, strokeOpacity: 0.75, paintOrder: "stroke", style: { pointerEvents: "none" as const } };
        if (l.path) {
          // a bent region: the name follows the curve through its middle, centred where it was fitted
          const id = `wm-lp-${l.name.replace(/\s+/g, "-")}`;
          return (
            <g key={l.name}>
              <path id={id} d={l.path} fill="none" stroke="none" />
              <text {...paint}>
                <textPath href={`#${id}`} startOffset={l.offset} textAnchor="middle"><tspan dy={0.3 * fs}>{l.name}</tspan></textPath>
                <title>{l.name}</title>
              </text>
            </g>
          );
        }
        return (
          <text key={l.name} x={l.x} y={l.y} transform={l.angle ? `rotate(${l.angle} ${l.x} ${l.y})` : undefined} textAnchor="middle" {...paint}>
            {l.lines.map((line, i) => (
              <tspan key={i} x={l.x} y={l.y + (i - (n - 1) / 2) * LINE_GAP * fs + 0.3 * fs}>{line}</tspan>
            ))}
            <title>{l.name}</title>
          </text>
        );
      })}
      {map.regions.map((r) => {
        const st = LABEL[r.kind] ?? LABEL.heath;
        const lx = r.x + 0.5, ly = r.y * HEX_ROW + R;
        const big = r.kind !== "river" && r.kind !== "lake";
        return (
          <text key={r.name} x={lx} y={ly} transform={r.angle ? `rotate(${r.angle} ${lx} ${ly})` : undefined} textAnchor="middle"
            fontSize={(big ? st.size * 1.25 : st.size) * ts} fontFamily="Lora, Georgia, serif" fontStyle="italic" fontWeight={big ? 700 : 600}
            letterSpacing={(big ? 0.18 : 0.05) * ts} fill={st.fill} opacity={0.88}
            stroke="#fffbea" strokeWidth={(big ? 0.16 : 0.14) * ts} strokeOpacity={0.75} paintOrder="stroke"
            style={{ pointerEvents: "none" }}>{r.name}</text>
        );
      })}
      {heroes && heroes.length > 0 && <HeroRoutes heroes={heroes} ts={ts} />}
      {PLACES.map((c) => {
        const size = sizes[c.id] ?? c.size;
        const [cx, cy] = hexCenter(c.x, c.y);
        const flying = landGrid()[c.y]?.[c.x] === "FLOATING_ROCK";
        const mine = c.name === heroTown, chosen = sel === c.id;
        return (
          <g key={c.id} className="city-pin" role="button" tabIndex={0} aria-label={`${c.name}: ${cityRank(size)}`} aria-pressed={chosen} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(c.id); } }} onClick={(e) => { e.stopPropagation(); onSelect(c.id); }} style={{ cursor: "pointer" }}>
            <title>{`${c.name}: ${cityRank(size)}, размер ${size}${flying ? ", летучий город" : ""}`}</title>
            <g transform={`translate(${cx} ${cy}) scale(${1 / view.s})`}>
              <circle r={0.7} fill="transparent" />
              {size <= 4 ? <path className="city-seal" d={size <= 2 ? "M-.36 .3V-.12L0-.4L.36-.12V.3Z" : "M0-.53 .53 0 0 .53-.53 0Z"} fill={mine ? "#e2c693" : "#f1e5c8"} stroke={chosen ? "#a66f28" : "#1f4a45"} strokeWidth={chosen ? 2 : 1} vectorEffect="non-scaling-stroke" />
                : <circle className="city-seal" r={0.5} fill={mine ? "#e2c693" : "#f1e5c8"} stroke={chosen ? "#a66f28" : "#1f4a45"} strokeWidth={chosen ? 2 : 1} vectorEffect="non-scaling-stroke" />}
              {size > 6 && <circle r={0.6} fill="none" stroke="#1f4a45" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
              <path d={cityIcon(0, 0, size)} fill="#1f4a45" />
            </g>
          </g>
        );
      })}
      {selCell && <polygon points={hexPoints(selCell[0], selCell[1], 0.94)} fill="none" stroke="#a66f28" strokeWidth={0.12} style={{ pointerEvents: "none" }} />}
      {heroes && heroes.length > 0 && <HeroDots heroes={heroes} ts={ts} />}
    </svg>
    <div className="map-zoom-ctl">
      <button type="button" aria-label="Приблизить" title="Приблизить" disabled={view.s >= MAX_ZOOM} onClick={() => zoomAt(1.5)}>+</button>
      <button type="button" aria-label="Отдалить" title="Отдалить" disabled={view.s <= 1} onClick={() => zoomAt(1 / 1.5)}>−</button>
      <button type="button" aria-label="Вся карта" title="Вся карта" disabled={view.s <= 1} onClick={() => setView(fit(1, box.x, box.y))}>⤢</button>
    </div>
    </div>
  );
});

const ptsAttr = (p: Pt[]) => p.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(" ");
const mineLast = (heroes: HeroMarker[]) => [...heroes].sort((a, b) => Number(!!a.mine) - Number(!!b.mine));
/** Heroes' routes, under the city pins: a dashed line in the colour of the hero's people along the roads to the destination,
 * which is outlined in the same colour (a city's hex, or a ring on the road when the hero stops halfway). */
function HeroRoutes({ heroes, ts }: { heroes: HeroMarker[]; ts: number }) {
  return (
    <g className="hero-layer" style={{ pointerEvents: "none" }}>
      {mineLast(heroes).filter((h) => h.path.length > 1).map((h, i) => {
        const c = raceColor(h.race), end = h.path[h.path.length - 1], pts = ptsAttr(h.path);
        return (
          <g key={i} opacity={h.mine ? 1 : 0.75}>
            <polyline points={pts} fill="none" stroke="#fffaf2" strokeWidth={0.22 * ts} strokeLinejoin="round" strokeLinecap="round" opacity={0.9} />
            <polyline className="hero-route" points={pts} fill="none" stroke={c} strokeWidth={0.12 * ts} strokeDasharray={`${0.3 * ts} ${0.18 * ts}`} strokeLinejoin="round" strokeLinecap="round"
              style={{ ["--dash" as string]: `${-0.96 * ts}` } as CSSProperties} />
            {h.to === undefined && <circle cx={end[0]} cy={end[1]} r={0.18 * ts} fill="#fffaf2" stroke={c} strokeWidth={0.09 * ts} />}
          </g>
        );
      })}
    </g>
  );
}
/** Heroes over the map: the player's own hero last and larger, with a soft halo, and the destination city outlined in the hero's colour. */
function HeroDots({ heroes, ts }: { heroes: HeroMarker[]; ts: number }) {
  const r = 0.38 * Math.max(0.55, ts);
  return (
    <g className="hero-layer" style={{ pointerEvents: "none" }}>
      {mineLast(heroes).filter((h) => h.path.length > 1 && h.to !== undefined && PLACES[h.to]).map((h, i) => (
        <polygon key={`d${i}`} className="hero-dest" points={hexPoints(PLACES[h.to!].x, PLACES[h.to!].y, 1.02)} fill="none" stroke={raceColor(h.race)} strokeWidth={0.1}
          strokeDasharray="0.18 0.1" opacity={h.mine ? 1 : 0.7} />
      ))}
      {mineLast(heroes).map((h, i) => {
        const c = raceColor(h.race), k = h.mine ? 1.3 : 1;
        return (
          <a key={`h${i}`} href={entityHref("hero", h.name)} aria-label={h.name} className={h.mine ? "hero-dot mine" : "hero-dot"} style={{ pointerEvents: "auto", opacity: h.dead ? 0.55 : 1 }}>
            <title>{`${h.name} (${h.raceName}): ${h.status}${h.dead ? ", без сознания" : ""}`}</title>
            {h.mine && <circle className="hero-halo" cx={h.at[0]} cy={h.at[1]} r={r * 1.9} fill={c} opacity={0.28} />}
            <circle cx={h.at[0]} cy={h.at[1]} r={r * k} fill={c} stroke="#fffaf2" strokeWidth={0.09 * ts} />
            <circle cx={h.at[0]} cy={h.at[1]} r={r * k + 0.045 * ts} fill="none" stroke="#1d1208" strokeWidth={0.035 * ts} />
            {h.mine && <path d={`M${h.at[0]} ${h.at[1]-r*1.5}l${r*.6} ${r*1.5}l${-r*.6} ${r*.5}l${-r*.6} ${-r*.5}Z`} fill="#c58a35" stroke="#1f4a45" strokeWidth={0.035*ts} />}
          </a>
        );
      })}
    </g>
  );
}

export const MAP_LEGEND: [string, string][] = [
  [FILL.HEATH, "вересковая пустошь"], [FILL.FOREST, "смоляной лес"], [FILL.DARK_FOREST, "чёрная чаща"], [FILL.HILLS, "холмы"],
  [FILL.MOUNTAINS, "горы"], [FILL.PUMICE, "пемзовая пустошь"], [FILL.SWAMP, "ржавая трясина"], [FILL.MIST, "туманная низина"],
  [FILL.LAKE, "озеро"], [FILL.WRECKS, "обломки кораблей"], [FILL.SUBURB, "слободы"], [FILL.FIELDS, "огороды и выпасы"],
  [FILL.CLEARING, "вырубки"], [FILL.JUNKYARD, "утильные пустыри"], [FILL.QUARRY, "карьеры"], [FILL.FLOATING_ROCK, "парящие скалы"],
  [FILL.SKY, "небо Пучины"], [FILL.STORM, "грозовая стена"], [FILL.UNKNOWN, "неизведанные земли"],
];
