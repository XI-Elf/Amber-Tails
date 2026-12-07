// Region names on the world map are placed inside their region: each known cell of a region's own terrain is given
// to one region (the nearest anchor of that kind of land), then the label gets the spot, size, direction and line break
// where the whole text box lies on that region's cells. A long bent region gets its name written along a curve
// through its middle (an SVG textPath), so the text follows the bend and still stays on the region's hexes.
import { hexCenter, hexDist, hexNeighbors, cellAt, HEX_ROW } from "../api/_lib/landscape";
import { MAP_H, MAP_W, type RegionDef } from "../api/_lib/world";

/** terrains each kind of region is made of, as the map shows them (land a city has built on belongs to no region) */
const KIND_TERRAIN: Record<string, string[]> = {
  sky: ["SKY", "FLOATING_ROCK"], storm: ["STORM"], cliff: ["CLIFF"], mountains: ["MOUNTAINS", "HILLS"], pumice: ["PUMICE"],
  forest: ["FOREST", "DARK_FOREST"], swamp: ["SWAMP"], mist: ["MIST"], heath: ["HEATH"], wrecks: ["WRECKS"],
};
/** kinds that name an area; rivers and lakes keep their small labels by the water */
export const AREA_KINDS = new Set(Object.keys(KIND_TERRAIN));

/** a placed name: straight (centre, angle, lines) or, with `path`, written along that curve centred at `offset` from its start */
export interface PlacedLabel { name: string; kind: string; x: number; y: number; angle: number; size: number; lines: string[]; path?: string; offset?: number }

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
 * Which region each known cell belongs to (-1: none). `wild(x,y)` is the terrain the map shows, `known(i)` says if a cell is on the map.
 * A region holds only hexes of its own terrain (a forest's name stays on the forest), connected to its anchor.
 */
export function regionCells(regions: RegionDef[], wild: (x: number, y: number) => string, known: (i: number) => boolean): Int16Array {
  const owner = new Int16Array(MAP_W * MAP_H).fill(-1);
  const anchors = regions.map((r) => cellAt(r.x, r.y));
  const area = regions.map((r) => AREA_KINDS.has(r.kind));
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    const i = y * MAP_W + x;
    if (!known(i)) continue;
    const t = wild(x, y);
    let best = -1, bs = Infinity;
    regions.forEach((r, k) => {
      if (!area[k] || !KIND_TERRAIN[r.kind].includes(t)) return;
      const d = hexDist(x, y, anchors[k][0], anchors[k][1]);
      if (d < bs) { bs = d; best = k; }
    });
    owner[i] = best;
  }
  // a river runs through a region without cutting it in two: a river hex joins the region most of its banks belong to
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    const i = y * MAP_W + x;
    if (!known(i) || wild(x, y) !== "RIVER") continue;
    const votes = new Map<number, number>();
    for (const [a, b] of hexNeighbors(x, y)) { const o = owner[b * MAP_W + a]; if (o >= 0) votes.set(o, (votes.get(o) ?? 0) + 1); }
    let best = -1, bv = 1;
    for (const [o, v] of votes) if (v > bv) { bv = v; best = o; }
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
/** a name follows its region's bend when that lets it be nearly as large as a straight one;
 * a curve that came out flat must be clearly larger to replace the straight line (it's the same thing, only tilted) */
const CURVE_KEEP = 0.92, CURVE_GAIN = 1.1;

type P2 = [number, number];
const cellXY = (i: number): P2 => [i % MAP_W, Math.floor(i / MAP_W)];

/** a polyline with its cumulative lengths, for walking along it */
interface Curve { pts: P2[]; len: number[]; total: number }
function curveOf(pts: P2[]): Curve {
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, len, total: len[len.length - 1] };
}
/** point and unit tangent at arc length s */
function along(c: Curve, s: number): [number, number, number, number] {
  s = Math.max(0, Math.min(c.total, s));
  let lo = 0, hi = c.len.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c.len[m] <= s) lo = m; else hi = m; }
  const [ax, ay] = c.pts[lo], [bx, by] = c.pts[hi], d = c.len[hi] - c.len[lo] || 1, t = (s - c.len[lo]) / d;
  return [ax + (bx - ax) * t, ay + (by - ay) * t, (bx - ax) / d, (by - ay) / d];
}
function resample(c: Curve, step: number): P2[] {
  const n = Math.max(2, Math.round(c.total / step) + 1), out: P2[] = [];
  for (let i = 0; i < n; i++) { const [x, y] = along(c, (c.total * i) / (n - 1)); out.push([x, y]); }
  return out;
}

/**
 * The middle line of a region: the longest way through it between two far-apart edge hexes, keeping to the deep inside,
 * smoothed into an even curve. Oriented to be read left to right (top to bottom when it runs mostly up and down).
 */
function spine(cells: number[], inRegion: (i: number) => boolean): Curve | null {
  if (cells.length < 3) return null;
  // depth: steps to the nearest hex outside the region
  const depth = new Map<number, number>();
  let q: number[] = [];
  for (const i of cells) {
    const [x, y] = cellXY(i), nb = hexNeighbors(x, y);
    if (nb.length < 6 || nb.some(([a, b]) => !inRegion(b * MAP_W + a))) { depth.set(i, 1); q.push(i); }
  }
  for (let d = 2; q.length; d++) {
    const next: number[] = [];
    for (const i of q) for (const [a, b] of hexNeighbors(...cellXY(i))) { const j = b * MAP_W + a; if (inRegion(j) && !depth.has(j)) { depth.set(j, d); next.push(j); } }
    q = next;
  }
  const bfs = (from: number) => {
    const dist = new Map([[from, 0]]); let far = from, queue = [from];
    while (queue.length) {
      const nq: number[] = [];
      for (const i of queue) for (const [a, b] of hexNeighbors(...cellXY(i))) {
        const j = b * MAP_W + a; if (!inRegion(j) || dist.has(j)) continue;
        dist.set(j, dist.get(i)! + 1); nq.push(j);
        if (dist.get(j)! > dist.get(far)! || (dist.get(j) === dist.get(far) && j < far)) far = j;
      }
      queue = nq;
    }
    return far;
  };
  let deepest = cells[0];
  for (const i of cells) if (depth.get(i)! > depth.get(deepest)!) deepest = i;
  const a = bfs(deepest), b = bfs(a);
  if (a === b) return null;
  // cheapest way a -> b where shallow hexes cost more, so the line keeps to the middle of the region
  const cost = new Map([[a, 0]]), prev = new Map<number, number>(), open: [number, number][] = [[0, a]];
  while (open.length) {
    let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
    const [c, i] = open.splice(bi, 1)[0];
    if (i === b) break;
    if (c > cost.get(i)!) continue;
    for (const [x, y] of hexNeighbors(...cellXY(i))) {
      const j = y * MAP_W + x; if (!inRegion(j)) continue;
      const nc = c + 1 + 2.5 / depth.get(j)! ** 2;
      if (nc < (cost.get(j) ?? Infinity)) { cost.set(j, nc); prev.set(j, i); open.push([nc, j]); }
    }
  }
  const way: number[] = [b];
  while (way[way.length - 1] !== a) { const p = prev.get(way[way.length - 1]); if (p === undefined) return null; way.push(p); }
  let pts: P2[] = way.reverse().map((i) => hexCenter(...cellXY(i)) as P2);
  // smooth: moving average over about a hex and a half each side, twice; the ends stay where they are
  pts = resample(curveOf(pts), 0.25);
  for (let pass = 0; pass < 3; pass++) {
    const W = 6;
    pts = pts.map((p, i) => {
      if (i === 0 || i === pts.length - 1) return p;
      const lo = Math.max(0, i - W), hi = Math.min(pts.length - 1, i + W), k = Math.min(i - lo, hi - i);
      let sx = 0, sy = 0; for (let j = i - k; j <= i + k; j++) { sx += pts[j][0]; sy += pts[j][1]; }
      return [sx / (2 * k + 1), sy / (2 * k + 1)];
    });
  }
  const [sx, sy] = pts[0], [ex, ey] = pts[pts.length - 1], dx = ex - sx, dy = ey - sy;
  const steep = Math.abs(dy) > Math.abs(dx) * Math.tan((60 * Math.PI) / 180);
  if (steep ? dy < 0 : dx < 0) pts.reverse();
  return curveOf(pts);
}

/**
 * Fit each area label inside its region. `measure(text)` is the text width in em; `maxSize(kind)` the preferred size in map units.
 * `blocked(x, y)` marks points taken by other labels and city icons.
 * A name is written straight (one or two lines) or along the region's middle curve, whichever lets it be larger;
 * it always lies wholly on the region's hexes, shrinking down to `tinySize` if it must. A region too small even for that gets no name.
 */
export function placeLabels(regions: RegionDef[], owner: Int16Array, measure: (text: string) => number, maxSize: (kind: string) => number, blocked: (x: number, y: number) => boolean = () => false, minSize = 0.42, tinySize = 0.3): PlacedLabel[] {
  const out: PlacedLabel[] = [];
  regions.forEach((r, k) => {
    if (!AREA_KINDS.has(r.kind)) return;
    const cells: number[] = [];
    for (let i = 0; i < owner.length; i++) if (owner[i] === k) cells.push(i);
    if (!cells.length) return;
    const free = (px: number, py: number) => { const c = cellAtPoint(px, py); return c >= 0 && owner[c] === k && !blocked(px, py); };
    const [ax, ay] = hexCenter(...cellAt(r.x, r.y));
    const maxFs = maxSize(r.kind);
    const straight = (lowest: number) => fitStraight(r, cells, ax, ay, maxFs, lowest, measure, free);
    const curved = (lowest: number) => fitCurve(r, cells, k, owner, ax, ay, maxFs, lowest, measure, free);
    // a bent name is used where the region's shape cramps a straight one, or where it runs along the land like a ridge;
    // a large region that holds a straight name at full size keeps it (steep curved text reads worse than a straight line)
    const pick = (s: PlacedLabel | null, c: PlacedLabel | null) => {
      if (!s || !c) return s ?? c;
      if (!c.path) return c.size >= s.size * CURVE_GAIN ? c : s;
      return c.size >= s.size * CURVE_KEEP && (s.size < maxFs * 0.98 || Math.abs(c.angle) <= 30) ? c : s;
    };
    let best = pick(straight(minSize), curved(minSize));
    if (!best) best = pick(straight(tinySize), curved(tinySize));
    if (best) out.push(best);
  });
  return out;
}

/** the largest straight name (0 or 90 degrees, one or two lines) whose whole box lies on free points */
function fitStraight(r: RegionDef, cells: number[], ax: number, ay: number, maxFs: number, minSize: number, measure: (t: string) => number, free: (x: number, y: number) => boolean): PlacedLabel | null {
  const angles = Math.abs(r.angle) >= 60 ? [90, 0] : [0, 90];
  const opts = layouts(r.name).map((lines) => ({ lines, w: Math.max(...lines.map(measure)), h: BOX_H + (lines.length - 1) * LINE_GAP }));
  // candidate centres: hex centres and the points between neighbours across a row, nearest to the anchor first
  const centres: P2[] = [];
  for (const i of cells) {
    const [cx, cy] = hexCenter(...cellXY(i));
    centres.push([cx, cy], [cx + 0.5, cy], [cx + 0.25, cy + HEX_ROW / 2]);
  }
  centres.sort((a, b) => Math.hypot(a[0] - ax, a[1] - ay) - Math.hypot(b[0] - ax, b[1] - ay));
  const fits = (cx: number, cy: number, angle: number, wEm: number, hEm: number, fs: number) => {
    const w = wEm * fs, h = hEm * fs, c = Math.cos((angle * Math.PI) / 180), s = Math.sin((angle * Math.PI) / 180);
    const nu = Math.max(2, Math.ceil(w / 0.15)), nv = Math.max(2, Math.ceil(h / 0.15));
    for (let a = 0; a <= nu; a++) for (let b = 0; b <= nv; b++) {
      const u = -w / 2 + (w * a) / nu, v = -h / 2 + (h * b) / nv;
      if (!free(cx + u * c - v * s, cy + u * s + v * c)) return false;
    }
    return true;
  };
  const ANGLE_PENALTY = 0.12, LINES_PENALTY = 0.08, DIST = 0.015;
  let best: { score: number; label: PlacedLabel } | null = null;
  for (const [cx, cy] of centres) {
    const dist = Math.hypot(cx - ax, cy - ay) * DIST;
    if (best && maxFs - dist <= best.score) break; // nothing further away can beat it
    for (const angle of angles) for (const o of opts) {
      const pen = dist + (angle !== angles[0] ? ANGLE_PENALTY : 0) + (o.lines.length - 1) * LINES_PENALTY;
      const floor = Math.max(minSize, (best?.score ?? -Infinity) + pen); // the size this candidate must reach to win
      if (floor > maxFs || !fits(cx, cy, angle, o.w, o.h, floor)) continue;
      let lo = floor, hi = maxFs;
      if (fits(cx, cy, angle, o.w, o.h, hi)) lo = hi;
      else for (let it = 0; it < 7; it++) { const m = (lo + hi) / 2; if (fits(cx, cy, angle, o.w, o.h, m)) lo = m; else hi = m; }
      const score = lo - pen;
      if (!best || score > best.score) best = { score, label: { name: r.name, kind: r.kind, x: cx, y: cy, angle, size: lo, lines: o.lines } };
    }
  }
  return best?.label ?? null;
}

/** the largest name written along the region's middle curve whose glyph band lies on free points and doesn't bend too sharply */
function fitCurve(r: RegionDef, cells: number[], k: number, owner: Int16Array, ax: number, ay: number, maxFs: number, minSize: number, measure: (t: string) => number, free: (x: number, y: number) => boolean): PlacedLabel | null {
  const c = spine(cells, (i) => owner[i] === k);
  if (!c) return null;
  const wEm = measure(r.name);
  const fits = (m: number, fs: number) => {
    const L = wEm * fs, s0 = m - L / 2, s1 = m + L / 2;
    if (s0 < 0 || s1 > c.total) return false;
    const half = (BOX_H / 2) * fs, n = Math.max(3, Math.ceil(L / 0.12));
    let pt: number | null = null;
    for (let i = 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n, [x, y, tx, ty] = along(c, s), nx = -ty, ny = tx;
      for (const v of [-half, -half / 2, 0, half / 2, half]) if (!free(x + nx * v, y + ny * v)) return false;
      // the tangent must not turn faster than the glyphs can follow: radius at least 1.6 times the letter height
      const ang = Math.atan2(ty, tx);
      if (pt !== null) { let d = Math.abs(ang - pt); if (d > Math.PI) d = 2 * Math.PI - d; if (d / ((s1 - s0) / n) > 1 / (1.6 * BOX_H * fs)) return false; }
      pt = ang;
    }
    return true;
  };
  const DIST = 0.01;
  let best: { score: number; m: number; fs: number } | null = null;
  for (let m = 0; m <= c.total; m += 0.25) {
    const [x, y] = along(c, m), dist = Math.hypot(x - ax, y - ay) * DIST;
    const floor = Math.max(minSize, (best?.score ?? -Infinity) + dist);
    if (floor > maxFs || !fits(m, floor)) continue;
    let lo = floor, hi = maxFs;
    if (fits(m, hi)) lo = hi;
    else for (let it = 0; it < 7; it++) { const mid = (lo + hi) / 2; if (fits(m, mid)) lo = mid; else hi = mid; }
    if (!best || lo - dist > best.score) best = { score: lo - dist, m, fs: lo };
  }
  if (!best) return null;
  // is it really bent? a nearly straight stretch is drawn as a plain rotated line instead
  const L = wEm * best.fs, [x0, y0] = along(c, best.m - L / 2), [x1, y1] = along(c, best.m + L / 2), [mx, my] = along(c, best.m);
  let dev = 0;
  for (let i = 0; i <= 20; i++) {
    const [x, y] = along(c, best.m - L / 2 + (L * i) / 20);
    dev = Math.max(dev, Math.abs((x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)) / (Math.hypot(x1 - x0, y1 - y0) || 1));
  }
  // the drawn path runs a little past the text at both ends, so letters at the ends keep their direction
  const a0 = Math.max(0, best.m - L / 2 - 1), a1 = Math.min(c.total, best.m + L / 2 + 1), seg: P2[] = [];
  for (let s = a0; s < a1; s += 0.25) seg.push(along(c, s).slice(0, 2) as P2);
  seg.push(along(c, a1).slice(0, 2) as P2);
  const path = "M" + seg.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join("L");
  return { name: r.name, kind: r.kind, x: mx, y: my, angle: (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI, size: best.fs, lines: [r.name],
    ...(dev > 0.12 * best.fs ? { path, offset: best.m - a0 } : {}) };
}
