import { memo, useMemo, type MouseEvent } from "react";
import { HEX_ROW, hexCenter, hexNeighbors, stepHex } from "../api/_lib/landscape";
import { currentRoads, getWorld, knownRegions, landGrid, MAP_H, MAP_W, PLACES, RIVERS, TERRAIN_NAMES } from "../api/_lib/world";

// The Amber Ledge on hexes: land to the west, the Great Drop (cliff) and the open sky with floating rocks to the east,
// land that cities have made their own, and terra incognita at the edges that heroes open up over time.
const FILL: Record<string, string> = {
  CLIFF: "#6b5440", MOUNTAINS: "#8d8379", HILLS: "#b4a57a", PUMICE: "#d8cdb4", HEATH: "#c9b98a",
  FOREST: "#6f8a55", DARK_FOREST: "#3f5a3c", SWAMP: "#8a7a4e", MIST: "#c9cbc0", RIVER: "#c9b98a", FALLS: "#6b5440",
  FLOATING_ROCK: "#a08b70", LAKE: "#7fa9c9", WRECKS: "#9c8466",
  SUBURB: "#c98f5e", FIELDS: "#d7c46a", CLEARING: "#a9a26a", QUARRY: "#b9ab92", JUNKYARD: "#8f8172", MOORING: "#b59a74",
  UNKNOWN: "#e6dcc4",
};
const SKY_KINDS = new Set(["SKY", "STORM"]);
const LABEL: Record<string, { fill: string; size: number }> = {
  sky: { fill: "#1f4f78", size: 0.95 }, storm: { fill: "#2b2f45", size: 0.8 }, cliff: { fill: "#3b2a1c", size: 0.75 },
  mountains: { fill: "#2b2118", size: 0.85 }, pumice: { fill: "#5b4a36", size: 0.8 }, forest: { fill: "#e9f1d8", size: 1.0 },
  swamp: { fill: "#3d3520", size: 0.9 }, mist: { fill: "#4b5058", size: 0.8 }, river: { fill: "#1f4f78", size: 0.6 }, heath: { fill: "#5b4a36", size: 0.8 },
  lake: { fill: "#163e60", size: 0.6 }, wrecks: { fill: "#2b2118", size: 0.85 },
};
/** city rank by size, for titles */
export const cityRank = (size: number) => (size <= 2 ? "хутор" : size <= 4 ? "посёлок" : size <= 6 ? "город" : size <= 8 ? "большой город" : "столица края");

const R = 1 / Math.sqrt(3); // hex circumradius when a hex is 1 wide
const hexPoints = (x: number, y: number, k = 1.02) => {
  const [cx, cy] = hexCenter(x, y);
  return [-90, -30, 30, 90, 150, 210].map((a) => `${(cx + Math.cos((a * Math.PI) / 180) * R * k).toFixed(3)},${(cy + Math.sin((a * Math.PI) / 180) * R * k).toFixed(3)}`).join(" ");
};
// cheap deterministic jitter for glyphs
const jit = (x: number, y: number, k: number) => (((x * 73856093) ^ (y * 19349663) ^ (k * 83492791)) >>> 0) % 1000 / 1000;

function Glyph({ t, x, y }: { t: string; x: number; y: number }) {
  const [hx, hy] = hexCenter(x, y);
  const cx = hx + (jit(x, y, 1) - 0.5) * 0.25, cy = hy + 0.05 + (jit(x, y, 2) - 0.5) * 0.2;
  switch (t) {
    case "FOREST": return <path d={`M${cx} ${cy - 0.34}l0.22 0.46h-0.44z`} fill="#4b6a3a" />;
    case "DARK_FOREST": return <path d={`M${cx - 0.18} ${cy - 0.28}l0.17 0.5h-0.34zM${cx + 0.16} ${cy - 0.38}l0.19 0.56h-0.38z`} fill="#22361f" />;
    case "MOUNTAINS": return <path d={`M${cx - 0.36} ${cy + 0.22}l0.36-0.55l0.36 0.55z`} fill="#6b625a" stroke="#4d453f" strokeWidth={0.05} />;
    case "HILLS": return <path d={`M${cx - 0.3} ${cy + 0.12}q0.3-0.4 0.6 0`} fill="none" stroke="#8a7a52" strokeWidth={0.07} />;
    case "SWAMP": return <path d={`M${cx - 0.18} ${cy + 0.13}v-0.22M${cx} ${cy + 0.13}v-0.32M${cx + 0.18} ${cy + 0.13}v-0.2M${cx - 0.27} ${cy + 0.15}h0.54`} stroke="#5a4b28" strokeWidth={0.05} />;
    case "PUMICE": return <circle cx={cx} cy={cy} r={0.07 + jit(x, y, 3) * 0.07} fill="#b0a184" />;
    case "WRECKS": return <path d={`M${cx - 0.3} ${cy}q0.3 0.3 0.6 0zM${cx + 0.05} ${cy}v-0.35l0.18 0.12`} fill="#5e4a36" stroke="#5e4a36" strokeWidth={0.05} />;
    case "SUBURB": return <path d={`M${cx - 0.26} ${cy + 0.16}v-0.2l0.13-0.12l0.13 0.12v0.2zM${cx + 0.02} ${cy + 0.16}v-0.26l0.12-0.11l0.12 0.11v0.26z`} fill="#8a4f2a" />;
    case "FIELDS": return <path d={`M${hx - 0.3} ${hy - 0.12}h0.6M${hx - 0.32} ${hy + 0.02}h0.64M${hx - 0.3} ${hy + 0.16}h0.6`} stroke="#a88f3a" strokeWidth={0.05} />;
    case "CLEARING": return <path d={`M${cx - 0.15} ${cy + 0.1}h0.1v-0.08h-0.1zM${cx + 0.08} ${cy}h0.1v-0.08h-0.1z`} fill="#5b4a2c" />;
    case "QUARRY": return <path d={`M${cx - 0.25} ${cy - 0.05}l0.1 0.18h0.3l0.1-0.18`} fill="none" stroke="#6b5f4c" strokeWidth={0.06} />;
    case "JUNKYARD": return <g stroke="#4a4038" strokeWidth={0.05} fill="none"><circle cx={cx - 0.08} cy={cy} r={0.1} /><path d={`M${cx + 0.05} ${cy + 0.12}l0.2-0.24`} /></g>;
    case "MOORING": return <path d={`M${cx} ${cy + 0.15}v-0.4M${cx - 0.15} ${cy - 0.15}q0.15 0.12 0.3 0`} stroke="#5e4a36" strokeWidth={0.05} fill="none" />;
    default: return null;
  }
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

export default memo(function WorldMap({ heroTown, sel, onSelect, sizes, ver, selCell, onSelectCell }: {
  heroTown?: string; sel: number | null; onSelect: (id: number) => void; sizes: Record<number, number>; ver: number;
  selCell?: [number, number] | null; onSelectCell?: (cell: [number, number]) => void;
}) {
  function click(e: MouseEvent<SVGSVGElement>) {
    if (!onSelectCell) return;
    const svg = e.currentTarget, m = svg.getScreenCTM();
    if (!m) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const c = cellAtPoint(pt.x, pt.y);
    if (c) onSelectCell(c);
  }
  const map = useMemo(() => {
    const grid = landGrid(getWorld());
    const at = (x: number, y: number) => grid[y]?.[x] ?? "SKY";
    const land: JSX.Element[] = [], glyphs: JSX.Element[] = [], rocks: JSX.Element[] = [], storm: JSX.Element[] = [], mist: JSX.Element[] = [], fog: JSX.Element[] = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const edges: string[] = [];
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const t = at(x, y);
      const [cx, cy] = hexCenter(x, y);
      if (t === "UNKNOWN") {
        if (hexNeighbors(x, y).some(([a, b]) => at(a, b) !== "UNKNOWN"))
          fog.push(<polygon key={`f${x}-${y}`} points={hexPoints(x, y)} fill="url(#wm-unknown)"><title>{TERRAIN_NAMES.UNKNOWN}</title></polygon>);
        continue;
      }
      x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      const title = <title>{TERRAIN_NAMES[t]}</title>;
      if (t === "SKY") continue;
      if (t === "STORM") {
        storm.push(<g key={`s${x}-${y}`}><circle cx={cx} cy={cy} r={0.7 + jit(x, y, 4) * 0.3} fill="#4a4f66" opacity={0.75} />{title}</g>);
        continue;
      }
      if (t === "FLOATING_ROCK" || t === "MOORING") {
        rocks.push(<g key={`r${x}-${y}`}>
          <path d={`M${cx - 0.45} ${cy - 0.05}q0.45-0.35 0.9 0l-0.3 0.5l-0.15 0.3l-0.2-0.25z`} fill="#7d6a52" />
          <path d={`M${cx - 0.45} ${cy - 0.05}q0.45-0.35 0.9 0q-0.45 0.15-0.9 0z`} fill={t === "MOORING" ? "#c9a46a" : "#9bb07a"} />
          {t === "MOORING" && <Glyph t={t} x={x} y={y} />}
          {title}</g>);
        continue;
      }
      land.push(<polygon key={`c${x}-${y}`} points={hexPoints(x, y)} fill={FILL[t] ?? FILL.HEATH}>{title}</polygon>);
      if (t === "MIST") mist.push(<ellipse key={`m${x}-${y}`} cx={cx} cy={cy} rx={1.0} ry={0.5} fill="#f4f4ee" opacity={0.5} filter="url(#wm-mist)" />);
      else glyphs.push(<Glyph key={`g${x}-${y}`} t={t} x={x} y={y} />);
      // the Great Drop: a dark edge wherever land meets the open sky
      for (const [a, b] of hexNeighbors(x, y)) {
        if (!SKY_KINDS.has(at(a, b)) && at(a, b) !== "MOORING") continue;
        const [nx, ny] = hexCenter(a, b), mx = (cx + nx) / 2, my = (cy + ny) / 2, dx = ny - cy, dy = -(nx - cx), h = R / 2;
        edges.push(`M${(mx + dx * h).toFixed(3)} ${(my + dy * h).toFixed(3)}L${(mx - dx * h).toFixed(3)} ${(my - dy * h).toFixed(3)}`);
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
    for (const [k, rec] of Object.entries(getWorld().cells ?? {})) {
      if (!rec.legend && !rec.name) continue;
      const i = Number(k), x = i % MAP_W, y = Math.floor(i / MAP_W);
      if (at(x, y) === "UNKNOWN") continue;
      const [cx, cy] = hexCenter(x, y);
      legends.push({ x: cx, y: cy, name: rec.name, text: rec.legend ?? "" });
    }
    return { land, glyphs, rocks, storm, mist, fog, edges: edges.join(""), rivers, lanes, fords, box, regions: knownRegions(), legends };
  }, [ver]);

  const { box } = map;
  return (
    <svg viewBox={`${box.x.toFixed(2)} ${box.y.toFixed(2)} ${box.w.toFixed(2)} ${box.h.toFixed(2)}`} role="img" aria-label="Карта Янтарного Уступа"
      onClick={click} style={onSelectCell ? { cursor: "crosshair" } : undefined}>
      <defs>
        <linearGradient id="wm-sky" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0.55" stopColor="#b9d6ea" /><stop offset="1" stopColor="#7ea6c8" />
        </linearGradient>
        <filter id="wm-mist" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="0.35" /></filter>
        <pattern id="wm-unknown" width="0.6" height="0.6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <rect width="0.6" height="0.6" fill="#e6dcc4" /><path d="M0 0.3h0.6" stroke="#b9a98a" strokeWidth="0.06" />
        </pattern>
      </defs>
      <rect x={-1} y={-1} width={MAP_W + 2} height={MAP_H + 2} fill="url(#wm-sky)" />
      {map.land}
      <path d={map.edges} fill="none" stroke="#3b2a1c" strokeWidth={0.16} strokeLinecap="round" />
      {map.glyphs}
      {map.mist}
      {map.rivers.map((pts, i) => <polyline key={i} points={pts} fill="none" stroke="#4f86b5" strokeWidth={0.26} strokeLinejoin="round" strokeLinecap="round" />)}
      {map.rocks}
      {map.storm}
      {map.fog}
      {map.lanes.map((l, i) => l.air
        ? <polyline key={i} points={l.pts} fill="none" stroke="#f5fbff" strokeWidth={0.14} strokeDasharray="0.25 0.25" opacity={0.95} />
        : <polyline key={i} points={l.pts} fill="none" stroke="#6a4a26" strokeWidth={0.15} strokeDasharray="0.45 0.2" />)}
      {map.fords.map(([x, y], i) => <rect key={i} x={x - 0.18} y={y - 0.07} width={0.36} height={0.14} rx={0.03} fill="#7a5a32"><title>брод</title></rect>)}
      {map.legends.map((l, i) => (
        <g key={`l${i}`} style={{ pointerEvents: "none" }}>
          <path d={`M${l.x - 0.12} ${l.y + 0.2}l0.3-0.42l0.06 0.05l-0.3 0.42z`} fill="#7a2f1c" />
          {l.name && <text x={l.x} y={l.y + 0.5} textAnchor="middle" fontSize={0.42} fontStyle="italic" fill="#5b2a14" stroke="#fffaf2" strokeWidth={0.12} paintOrder="stroke">{l.name}</text>}
        </g>
      ))}
      {map.regions.map((r) => {
        const st = LABEL[r.kind] ?? LABEL.heath;
        const lx = r.x + 0.5, ly = r.y * HEX_ROW + R;
        return (
          <text key={r.name} x={lx} y={ly} transform={r.angle ? `rotate(${r.angle} ${lx} ${ly})` : undefined} textAnchor="middle"
            fontSize={st.size} fontFamily="Lora, Georgia, serif" fontStyle="italic" letterSpacing={0.08} fill={st.fill} opacity={0.9}
            stroke={r.kind === "river" || r.kind === "lake" ? "#f3ead6" : "none"} strokeWidth={0.18} strokeOpacity={0.7} paintOrder="stroke"
            style={{ pointerEvents: "none" }}>{r.name}</text>
        );
      })}
      {PLACES.map((c) => {
        const size = sizes[c.id] ?? c.size;
        const [cx, cy] = hexCenter(c.x, c.y);
        const flying = landGrid()[c.y]?.[c.x] === "FLOATING_ROCK";
        const right = cx > box.x + box.w - 5, left = cx < box.x + 4;
        return (
          <g key={c.id} className="city-pin" onClick={(e) => { e.stopPropagation(); onSelect(c.id); }} style={{ cursor: "pointer" }}>
            <title>{`${c.name}: ${cityRank(size)}, размер ${size}${flying ? ", летучий город" : ""}`}</title>
            <circle cx={cx} cy={cy} r={0.3 + size * 0.055} fill={c.name === heroTown ? "#f0a43a" : "#fffaf2"}
              stroke={sel === c.id ? "#d98a1c" : "#2b2118"} strokeWidth={sel === c.id ? 0.22 : 0.1} strokeDasharray={flying ? "0.18 0.1" : undefined} />
            {size >= 7 && <circle cx={cx} cy={cy} r={0.12} fill="#2b2118" />}
            <text x={cx + (right ? 0.5 : left ? -0.5 : 0)} y={cy - 0.75} textAnchor={right ? "end" : left ? "start" : "middle"} fontSize={0.82}
              fontWeight={600} fill="#2b2118" stroke="#fffaf2" strokeWidth={0.28} paintOrder="stroke">{c.name}</text>
          </g>
        );
      })}
      {selCell && <polygon points={hexPoints(selCell[0], selCell[1], 0.96)} fill="none" stroke="#d98a1c" strokeWidth={0.12} style={{ pointerEvents: "none" }} />}
    </svg>
  );
});

export const MAP_LEGEND: [string, string][] = [
  ["#3f5a3c", "чёрная чаща"], ["#6f8a55", "смоляной лес"], ["#c9b98a", "вересковая пустошь"], ["#d8cdb4", "пемзовая пустошь"],
  ["#8d8379", "горы"], ["#8a7a4e", "ржавая трясина"], ["#c9cbc0", "туманная низина"], ["#7fa9c9", "озеро"], ["#9c8466", "обломки кораблей"],
  ["#c98f5e", "слободы"], ["#d7c46a", "огороды и выпасы"], ["#a9a26a", "вырубки"], ["#8f8172", "утильные пустыри"], ["#b9ab92", "карьеры"],
  ["#a08b70", "парящие скалы"], ["#b9d6ea", "небо Пучины"], ["#4a4f66", "грозовая стена"], ["#e6dcc4", "неизведанные земли"],
];
