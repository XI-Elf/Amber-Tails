// Region names on the world map are placed inside their region: each known cell is given to one region
// (the nearest anchor of the same kind of land, with a strong pull towards matching terrain), then the label
// gets the spot, size, direction and line break where the whole text box lies on that region's cells.
import { hexCenter, hexDist, cellAt, HEX_ROW } from "../api/_lib/landscape";
import { MAP_H, MAP_W, type RegionDef } from "../api/_lib/world";

const SKYISH = new Set(["SKY", "STORM", "FLOATING_ROCK", "MOORING"]);
/** terrains each kind of region is made of (wild terrain, so a region doesn't change as cities build on it) */
const KIND_TERRAIN: Record<string, string[]> = {
  sky: ["SKY", "FLOATING_ROCK"], storm: ["STORM"], cliff: ["CLIFF"], mountains: ["MOUNTAINS", "HILLS"], pumice: ["PUMICE"],
  forest: ["FOREST", "DARK_FOREST"], swamp: ["SWAMP"], mist: ["MIST"], heath: ["HEATH", "HILLS"], wrecks: ["WRECKS"],
};
/** kinds that name an area; rivers and lakes keep their small labels by the water */
export const AREA_KINDS = new Set(Object.keys(KIND_TERRAIN));
const skyKind = (k: string) => k === "sky" || k === "storm" || k === "cliff";

export interface PlacedLabel { name: string; kind: string; x: number; y: number; angle: number; size: number; lines: string[] }

/** odd-r hex under a map point (same geometry as the map) */
function cellAtPoint(px: number, py: number): number {
  const R = 1 / Math.sqrt(3);
  const y0 = Math.round((py - R) / HEX_ROW);
  let best = -1, bd = Infinity;
  for (let y = y0 - 1; y <= y0 + 1; y++) for (let x = Math.floor(px) - 2; x <= Math.floor(px) + 1; x++) {
    if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
    const [cx, cy] = hexCenter(x, y), d = (cx - px) ** 2 + (cy - py) ** 2;
    if (d < bd) { bd = d; best = y * MAP_W + x; }
  }
  return best;
}

/**
 * Which region each known cell belongs to (-1: none). `wild(x,y)` is the wild terrain, `known(i)` says if a cell is on the map.
 * A cliff region also takes the sky right along the edge, so «Великий Срыв» can be written over the drop.
 */
export function regionCells(regions: RegionDef[], wild: (x: number, y: number) => string, known: (i: number) => boolean): Int16Array {
  const owner = new Int16Array(MAP_W * MAP_H).fill(-1);
  const anchors = regions.map((r) => cellAt(r.x, r.y));
  const area = regions.map((r) => AREA_KINDS.has(r.kind));
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    const i = y * MAP_W + x;
    if (!known(i)) continue;
    const t = wild(x, y), sky = SKYISH.has(t);
    let best = -1, bs = Infinity;
    regions.forEach((r, k) => {
      if (!area[k]) return;
      if (r.kind === "cliff") { if (!(t === "CLIFF" || sky)) return; }
      else if (skyKind(r.kind) !== sky && t !== "CLIFF") return;
      const d = hexDist(x, y, anchors[k][0], anchors[k][1]);
      if (r.kind === "cliff" && sky && d > 6) return;
      const s = d - (KIND_TERRAIN[r.kind].includes(t) ? 4 : 0) - (r.kind === "cliff" && sky ? 1.5 : 0);
      if (s < bs) { bs = s; best = k; }
    });
    owner[i] = best;
  }
  // keep only the part of each region connected to its anchor, so a label never jumps to a far-away patch
  const keep = new Uint8Array(owner.length);
  regions.forEach((_, k) => {
    if (!area[k]) return;
    const [ax, ay] = anchors[k];
    let start = -1, sd = Infinity;
    for (let i = 0; i < owner.length; i++) if (owner[i] === k) { const d = hexDist(i % MAP_W, Math.floor(i / MAP_W), ax, ay); if (d < sd) { sd = d; start = i; } }
    if (start < 0) return;
    const q = [start]; keep[start] = 1;
    while (q.length) {
      const i = q.pop()!, x = i % MAP_W, y = Math.floor(i / MAP_W);
      for (const [dx, dy] of y & 1 ? [[1, 0], [-1, 0], [0, -1], [1, -1], [0, 1], [1, 1]] : [[1, 0], [-1, 0], [-1, -1], [0, -1], [-1, 1], [0, 1]]) {
        const nx = x + dx, ny = y + dy, j = ny * MAP_W + nx;
        if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H || keep[j] || owner[j] !== k) continue;
        keep[j] = 1; q.push(j);
      }
    }
  });
  for (let i = 0; i < owner.length; i++) if (!keep[i]) owner[i] = -1;
  return owner;
}

/** the ways to write a name: one line, or two lines broken at a space */
function layouts(name: string): string[][] {
  const words = name.split(" ");
  const out: string[][] = [[name]];
  for (let i = 1; i < words.length; i++) out.push([words.slice(0, i).join(" "), words.slice(i).join(" ")]);
  return out;
}

export const LINE_GAP = 0.95; // line height in em
const BOX_H = 0.78; // the inked height of one line in em (caps and most descenders)

/**
 * Fit each area label inside its region. `measure(text)` is the text width in em; `maxSize(kind)` the preferred size in map units.
 * `blocked(x, y)` marks points taken by other labels and city icons.
 * Returns where to draw each label; labels that can't fit at the minimum size go to the roomiest spot found, at the minimum size.
 */
export function placeLabels(regions: RegionDef[], owner: Int16Array, measure: (text: string) => number, maxSize: (kind: string) => number, blocked: (x: number, y: number) => boolean = () => false, minSize = 0.42): PlacedLabel[] {
  const out: PlacedLabel[] = [];
  regions.forEach((r, k) => {
    if (!AREA_KINDS.has(r.kind)) return;
    const cells: number[] = [];
    for (let i = 0; i < owner.length; i++) if (owner[i] === k) cells.push(i);
    if (!cells.length) return;
    const [ax, ay] = hexCenter(...cellAt(r.x, r.y));
    const maxFs = maxSize(r.kind);
    const angles = Math.abs(r.angle) >= 60 ? [90, 0] : [0, 90];
    const opts = layouts(r.name).map((lines) => ({ lines, w: Math.max(...lines.map(measure)), h: BOX_H + (lines.length - 1) * LINE_GAP }));
    // candidate centres: hex centres and the points between neighbours across a row, nearest to the anchor first
    const centres: [number, number][] = [];
    for (const i of cells) {
      const [cx, cy] = hexCenter(i % MAP_W, Math.floor(i / MAP_W));
      centres.push([cx, cy], [cx + 0.5, cy], [cx + 0.25, cy + HEX_ROW / 2]);
    }
    centres.sort((a, b) => Math.hypot(a[0] - ax, a[1] - ay) - Math.hypot(b[0] - ax, b[1] - ay));
    /** share of the text box that lies on this region's cells */
    const cover = (cx: number, cy: number, angle: number, wEm: number, hEm: number, fs: number, need = 1) => {
      const w = wEm * fs, h = hEm * fs, c = Math.cos((angle * Math.PI) / 180), s = Math.sin((angle * Math.PI) / 180);
      const nu = Math.max(2, Math.ceil(w / 0.22)), nv = Math.max(2, Math.ceil(h / 0.22));
      let inside = 0, total = 0;
      const allowedMiss = Math.floor((1 - need) * (nu + 1) * (nv + 1));
      for (let a = 0; a <= nu; a++) for (let b = 0; b <= nv; b++) {
        const u = -w / 2 + (w * a) / nu, v = -h / 2 + (h * b) / nv;
        total++;
        const px = cx + u * c - v * s, py = cy + u * s + v * c;
        if (owner[cellAtPoint(px, py)] === k && !blocked(px, py)) inside++;
        else if (total - inside > allowedMiss) return 0;
      }
      return inside / total;
    };
    const ANGLE_PENALTY = 0.12, LINES_PENALTY = 0.08, DIST = 0.015;
    let best: { score: number; label: PlacedLabel } | null = null;
    for (const [cx, cy] of centres) {
      const dist = Math.hypot(cx - ax, cy - ay) * DIST;
      if (best && maxFs - dist <= best.score) break; // nothing further away can beat it
      for (const angle of angles) for (const o of opts) {
        const pen = dist + (angle !== angles[0] ? ANGLE_PENALTY : 0) + (o.lines.length - 1) * LINES_PENALTY;
        const floor = Math.max(minSize, (best?.score ?? -Infinity) + pen); // the size this candidate must reach to win
        if (floor > maxFs || !cover(cx, cy, angle, o.w, o.h, floor)) continue;
        let lo = floor, hi = maxFs;
        if (cover(cx, cy, angle, o.w, o.h, hi)) lo = hi;
        else for (let it = 0; it < 7; it++) { const m = (lo + hi) / 2; if (cover(cx, cy, angle, o.w, o.h, m)) lo = m; else hi = m; }
        const score = lo - pen;
        if (!best || score > best.score) best = { score, label: { name: r.name, kind: r.kind, x: cx, y: cy, angle, size: lo, lines: o.lines } };
      }
    }
    if (!best) {
      // too small a region for the minimum size: use the spot where most of the text stays inside
      let bc = -1;
      for (const [cx, cy] of centres.slice(0, 400)) for (const angle of angles) for (const o of opts) {
        const c = cover(cx, cy, angle, o.w, o.h, minSize, 0) - Math.hypot(cx - ax, cy - ay) * 0.002 - (o.lines.length - 1) * 0.02;
        if (c > bc) { bc = c; best = { score: 0, label: { name: r.name, kind: r.kind, x: cx, y: cy, angle, size: minSize, lines: o.lines } }; }
      }
    }
    if (best) out.push(best.label);
  });
  return out;
}
