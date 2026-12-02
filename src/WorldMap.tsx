import { memo, useMemo } from "react";
import { MAP_H, MAP_W, PLACES, REGIONS, ROADS, TERRAIN, TERRAIN_NAMES, TERRAINS } from "../api/_lib/world";

// The Amber Ledge: land to the west, the Great Drop (cliff) and the open sky with floating rocks to the east.
const FILL: Record<string, string> = {
  CLIFF: "#6b5440", MOUNTAINS: "#8d8379", HILLS: "#b4a57a", PUMICE: "#d8cdb4", HEATH: "#c9b98a",
  FOREST: "#6f8a55", DARK_FOREST: "#3f5a3c", SWAMP: "#8a7a4e", MIST: "#c9cbc0", RIVER: "#c9b98a", FALLS: "#6b5440",
  FLOATING_ROCK: "#a08b70",
};
const SKY_KINDS = new Set(["SKY", "STORM"]);
const LABEL: Record<string, { fill: string; size: number }> = {
  sky: { fill: "#1f4f78", size: 0.95 }, storm: { fill: "#2b2f45", size: 0.8 }, cliff: { fill: "#3b2a1c", size: 0.75 },
  mountains: { fill: "#2b2118", size: 0.85 }, pumice: { fill: "#5b4a36", size: 0.8 }, forest: { fill: "#e9f1d8", size: 1.0 },
  swamp: { fill: "#3d3520", size: 0.9 }, mist: { fill: "#4b5058", size: 0.8 }, river: { fill: "#1f4f78", size: 0.65 }, heath: { fill: "#5b4a36", size: 0.8 },
};

const step = (x: number, y: number, ch: string): [number, number] =>
  ch === "r" ? [x + 1, y] : ch === "l" ? [x - 1, y] : ch === "d" ? [x, y + 1] : [x, y - 1];
const at = (x: number, y: number) => TERRAINS[TERRAIN[y]?.[x] ?? 0];
// cheap deterministic jitter for glyphs
const jit = (x: number, y: number, k: number) => (((x * 73856093) ^ (y * 19349663) ^ (k * 83492791)) >>> 0) % 1000 / 1000;

function Glyph({ t, x, y }: { t: string; x: number; y: number }) {
  const cx = x + 0.5 + (jit(x, y, 1) - 0.5) * 0.3, cy = y + 0.55 + (jit(x, y, 2) - 0.5) * 0.25;
  if (t === "FOREST") return <path d={`M${cx} ${cy - 0.38}l0.24 0.5h-0.48z`} fill="#4b6a3a" />;
  if (t === "DARK_FOREST") return <path d={`M${cx - 0.2} ${cy - 0.3}l0.18 0.55h-0.36zM${cx + 0.18} ${cy - 0.42}l0.2 0.6h-0.4z`} fill="#22361f" />;
  if (t === "MOUNTAINS") return <path d={`M${cx - 0.4} ${cy + 0.25}l0.4-0.6l0.4 0.6z`} fill="#6b625a" stroke="#4d453f" strokeWidth={0.05} />;
  if (t === "HILLS") return <path d={`M${cx - 0.35} ${cy + 0.15}q0.35-0.45 0.7 0`} fill="none" stroke="#8a7a52" strokeWidth={0.07} />;
  if (t === "SWAMP") return <path d={`M${cx - 0.2} ${cy + 0.15}v-0.25M${cx} ${cy + 0.15}v-0.35M${cx + 0.2} ${cy + 0.15}v-0.22M${cx - 0.3} ${cy + 0.17}h0.6`} stroke="#5a4b28" strokeWidth={0.05} />;
  if (t === "PUMICE") return <circle cx={cx} cy={cy} r={0.07 + jit(x, y, 3) * 0.08} fill="#b0a184" />;
  return null;
}

/** The world map: terrain, river, roads and air lanes, region names and cities. */
export default memo(function WorldMap({ heroTown, sel, onSelect, sizes }: {
  heroTown?: string; sel: number | null; onSelect: (id: number) => void; sizes: Record<number, number>;
}) {
  const cells = useMemo(() => {
    const land: JSX.Element[] = [], glyphs: JSX.Element[] = [], rocks: JSX.Element[] = [], storm: JSX.Element[] = [], mist: JSX.Element[] = [];
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const t = at(x, y);
      const title = <title>{TERRAIN_NAMES[t]}</title>;
      if (t === "SKY") continue;
      if (t === "STORM") {
        storm.push(<g key={`s${x}-${y}`}><circle cx={x + 0.5} cy={y + 0.5} r={0.75 + jit(x, y, 4) * 0.3} fill="#4a4f66" opacity={0.75} />{title}</g>);
        continue;
      }
      if (t === "FLOATING_ROCK") {
        rocks.push(<g key={`r${x}-${y}`}>
          <path d={`M${x + 0.05} ${y + 0.45}q0.45-0.35 0.9 0l-0.3 0.5l-0.15 0.35l-0.2-0.25z`} fill="#7d6a52" />
          <path d={`M${x + 0.05} ${y + 0.45}q0.45-0.35 0.9 0q-0.45 0.15-0.9 0z`} fill="#9bb07a" />
          {title}</g>);
        continue;
      }
      land.push(<rect key={`c${x}-${y}`} x={x} y={y} width={1.03} height={1.03} fill={FILL[t]}>{title}</rect>);
      if (t === "MIST") mist.push(<ellipse key={`m${x}-${y}`} cx={x + 0.5} cy={y + 0.5} rx={1.1} ry={0.55} fill="#f4f4ee" opacity={0.5} filter="url(#wm-mist)" />);
      else glyphs.push(<Glyph key={`g${x}-${y}`} t={t} x={x} y={y} />);
    }
    // the cliff: a dark drop shadow just east of the last land cell of every row
    const drop: string[] = [];
    for (let y = 0; y < MAP_H; y++) {
      let e = 0;
      for (let x = 0; x < MAP_W; x++) if (!SKY_KINDS.has(at(x, y)) && at(x, y) !== "FLOATING_ROCK") e = x + 1;
      drop.push(`${e},${y}`, `${e},${y + 1}`);
    }
    const dropPath = `M${drop.join("L")}`;
    // the river as one line through its cells
    const river: string[] = [];
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) if (at(x, y) === "RIVER" || at(x, y) === "FALLS") river.push(`${x},${y}`);
    return { land, glyphs, rocks, storm, mist, dropPath, river };
  }, []);

  const riverPath = useMemo(() => {
    const set = new Set(cells.river);
    const start = cells.river.find((k) => { const [x, y] = k.split(",").map(Number); return y === Math.min(...cells.river.map((c) => Number(c.split(",")[1]))) && set.has(`${x},${y}`); });
    if (!start) return "";
    const seen = new Set<string>(), pts: string[] = [];
    let cur: string | undefined = start;
    while (cur) {
      seen.add(cur);
      const [x, y]: number[] = cur.split(",").map(Number);
      pts.push(`${x + 0.5},${y + 0.5}`);
      cur = [[x + 1, y], [x, y + 1], [x - 1, y], [x, y - 1]].map(([a, b]) => `${a},${b}`).find((k) => set.has(k) && !seen.has(k));
    }
    return pts.join(" ");
  }, [cells]);

  // roads on land and air lanes over the sky, split where they cross the cliff
  const lanes = useMemo(() => {
    const out: { pts: string; air: boolean }[] = [];
    for (const r of ROADS) {
      let x: number = PLACES[r.a].x, y: number = PLACES[r.a].y;
      let air = SKY_KINDS.has(at(x, y)) || at(x, y) === "FLOATING_ROCK";
      let pts = [`${x + 0.5},${y + 0.5}`];
      for (const ch of r.path) {
        [x, y] = step(x, y, ch);
        const t = at(x, y);
        const a = SKY_KINDS.has(t) || (t === "FLOATING_ROCK" && air);
        pts.push(`${x + 0.5},${y + 0.5}`);
        if (a !== air) { out.push({ pts: pts.join(" "), air }); pts = [`${x + 0.5},${y + 0.5}`]; air = a; }
      }
      out.push({ pts: pts.join(" "), air });
    }
    return out;
  }, []);

  return (
    <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} role="img" aria-label="Карта Янтарного Уступа">
      <defs>
        <linearGradient id="wm-sky" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0.6" stopColor="#b9d6ea" /><stop offset="1" stopColor="#7ea6c8" />
        </linearGradient>
        <filter id="wm-mist" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="0.35" /></filter>
      </defs>
      <rect width={MAP_W} height={MAP_H} fill="url(#wm-sky)" />
      {[[34, 2.2, 2.2], [36.5, 13.5, 1.8], [33.5, 19, 1.5], [36, 28.6, 2]].map(([x, y, r], i) => (
        <ellipse key={i} cx={x} cy={y} rx={r} ry={r * 0.35} fill="#fff" opacity={0.55} />
      ))}
      {cells.land}
      <path d={cells.dropPath} fill="none" stroke="#2b2118" strokeOpacity={0.25} strokeWidth={0.5} transform="translate(0.3 0)" />
      <path d={cells.dropPath} fill="none" stroke="#3b2a1c" strokeWidth={0.18} />
      {cells.glyphs}
      {cells.mist}
      {riverPath && <polyline points={riverPath} fill="none" stroke="#4f86b5" strokeWidth={0.32} strokeLinejoin="round" strokeLinecap="round" />}
      {cells.rocks}
      {cells.storm}
      {lanes.map((l, i) => l.air
        ? <polyline key={i} points={l.pts} fill="none" stroke="#f5fbff" strokeWidth={0.14} strokeDasharray="0.25 0.25" opacity={0.95} />
        : <polyline key={i} points={l.pts} fill="none" stroke="#6a4a26" strokeWidth={0.16} strokeDasharray="0.5 0.22" />)}
      {REGIONS.map((r) => {
        const st = LABEL[r.kind] ?? LABEL.heath;
        return (
          <text key={r.name} x={r.x} y={r.y} transform={r.angle ? `rotate(${r.angle} ${r.x} ${r.y})` : undefined} textAnchor="middle"
            fontSize={st.size} fontFamily="Lora, Georgia, serif" fontStyle="italic" letterSpacing={0.08} fill={st.fill} opacity={0.9}
            style={{ pointerEvents: "none" }}>{r.name}</text>
        );
      })}
      {PLACES.map((c) => {
        const size = sizes[c.id] ?? c.size;
        const flying = at(c.x, c.y) === "FLOATING_ROCK";
        const right = c.x > MAP_W - 6, left = c.x < 4;
        return (
          <g key={c.id} onClick={() => onSelect(c.id)} style={{ cursor: "pointer" }}>
            <title>{flying ? `${c.name} — летучий город` : c.name}</title>
            <circle cx={c.x + 0.5} cy={c.y + 0.5} r={0.35 + size * 0.06} fill={c.name === heroTown ? "#f0a43a" : "#fffaf2"}
              stroke={sel === c.id ? "#d98a1c" : "#2b2118"} strokeWidth={sel === c.id ? 0.22 : 0.1} strokeDasharray={flying ? "0.18 0.1" : undefined} />
            <text x={c.x + (right ? 1 : left ? 0 : 0.5)} y={c.y - 0.3} textAnchor={right ? "end" : left ? "start" : "middle"} fontSize={0.85}
              fontWeight={600} fill="#2b2118" stroke="#fffaf2" strokeWidth={0.28} paintOrder="stroke">{c.name}</text>
          </g>
        );
      })}
    </svg>
  );
});

export const MAP_LEGEND: [string, string][] = [
  ["#3f5a3c", "чёрная чаща"], ["#6f8a55", "смоляной лес"], ["#c9b98a", "вересковая пустошь"], ["#d8cdb4", "пемзовая пустошь"],
  ["#8d8379", "горы"], ["#8a7a4e", "ржавая трясина"], ["#c9cbc0", "туманная низина"], ["#a08b70", "парящие скалы"], ["#b9d6ea", "небо Пучины"], ["#4a4f66", "грозовая стена"],
];
