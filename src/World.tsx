import { useEffect, useMemo, useState } from "react";
import {
  ATTRIBUTE_NAMES, MAP_H, MAP_W, MODIFIERS, PLACES, ROADS, SPECIALIZATIONS, TERRAIN, TERRAIN_NAMES, TERRAINS,
  setWorld, worldSummary, type WorldState,
} from "../api/_lib/world";

const RACE_NAMES: Record<string, string> = { HUMAN: "люди", ELF: "эльфы", ORC: "орки", GOBLIN: "гоблины", DWARF: "дварфы" };
// game.relations.RACE male_text / female_text
const RACE_ONE: Record<string, [string, string]> = { HUMAN: ["мужчина", "женщина"], ELF: ["эльф", "эльфийка"], ORC: ["орк", "оркесса"], GOBLIN: ["гоблин", "гоблинша"], DWARF: ["дварф", "дварфийка"] };
// terrain colours: one hue per meta terrain, darker for forests and mountains
function color(t: string) {
  if (t === "WATER_DEEP") return "#3d6f9e";
  if (t === "WATER_SHOAL") return "#6fa1c9";
  if (t === "MOUNTAINS_HIGH") return "#8a8178";
  if (t === "MOUNTAINS_LOW") return "#a99d8c";
  if (t.includes("SAND") || t.includes("DRY_LAND")) return "#e2cf95";
  if (t.includes("WITHERED")) return "#9d8f6e";
  if (t.includes("SWAMP") || t.includes("MUD")) return "#7f9a73";
  if (t.includes("JUNGLE")) return "#3f8a4a";
  if (t.includes("CONIFER")) return "#4d7a52";
  if (t.includes("GREENWOOD")) return "#6a9a5a";
  if (t.includes("DRY_GRASS")) return "#c4c27f";
  return t.startsWith("HILLS") ? "#9fb876" : "#a9c97f";
}
const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;
const fmt = (k: string, v: number) =>
  ["SAFETY", "TRANSPORT", "FREEDOM", "TAX", "STABILITY", "CULTURE", "EXPERIENCE_BONUS", "BUY_PRICE", "SELL_PRICE", "HERO_REGEN_CHANCE",
    "COMPANION_REGEN_CHANCE", "RESET_RELIGION_CEREMONY_TIMEOUT_CHANCE", "POLITIC_POWER_BONUS"].includes(k) ? pct(v) : String(Math.round(v * 100) / 100);

export default function World({ heroTown }: { heroTown?: string }) {
  const [ver, setVer] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  useEffect(() => {
    fetch("/api/world").then((r) => (r.ok ? r.json() : null)).then((d: { world?: WorldState } | null) => {
      if (d?.world) { setWorld(d.world); setVer((x) => x + 1); }
    }).catch(() => {});
  }, []);
  const places = useMemo(() => worldSummary(), [ver]);
  const roads = useMemo(() => ROADS.map((r) => {
    let x = PLACES[r.a].x, y = PLACES[r.a].y;
    const pts = [[x, y]];
    for (const ch of r.path) { if (ch === "r") x++; else if (ch === "l") x--; else if (ch === "d") y++; else y--; pts.push([x, y]); }
    return pts.map(([a, b]) => `${a + 0.5},${b + 0.5}`).join(" ");
  }), []);
  const p = sel === null ? null : places[sel];

  return (
    <section className="card">
      <h2>Карта мира <span className="muted small">{places.length} городов</span></h2>
      <p className="muted small">Ландшафт выращен генератором «Сказки» (deworld) из рас городов и их Мастеров. Нажмите на город, чтобы увидеть его параметры.</p>
      <div className="world-map">
        <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} role="img" aria-label="Карта мира">
          {TERRAIN.map((row, y) => row.map((t, x) => (
            <rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={color(TERRAINS[t])}>
              <title>{TERRAIN_NAMES[TERRAINS[t]]}</title>
            </rect>
          )))}
          {roads.map((pts, i) => <polyline key={i} points={pts} fill="none" stroke="#7a5a32" strokeWidth={0.18} strokeDasharray="0.5 0.25" />)}
          {places.map((c) => (
            <g key={c.id} onClick={() => setSel(c.id)} style={{ cursor: "pointer" }}>
              <circle cx={c.x + 0.5} cy={c.y + 0.5} r={0.35 + c.size * 0.06} fill={c.name === heroTown ? "#f0a43a" : "#fffaf2"}
                stroke={sel === c.id ? "#d98a1c" : "#2b2118"} strokeWidth={sel === c.id ? 0.2 : 0.1} />
              <text x={c.x + (c.x > MAP_W - 5 ? 1 : c.x < 4 ? 0 : 0.5)} y={c.y - 0.3} textAnchor={c.x > MAP_W - 5 ? "end" : c.x < 4 ? "start" : "middle"} fontSize={0.9} fill="#2b2118" stroke="#fffaf2" strokeWidth={0.25} paintOrder="stroke">{c.name}</text>
            </g>
          ))}
        </svg>
      </div>
      {heroTown && <p className="small muted">Янтарным отмечен город, где сейчас ваш герой: {heroTown}.</p>}
      {p ? (
        <div className="city">
          <h3>{p.name} <span className="muted small">размер {p.size} · {RACE_NAMES[p.race]} · {p.modifierName}</span></h3>
          {p.modifier !== "NONE" && <p className="small">{MODIFIERS[p.modifier].desc}</p>}
          <table className="attrs"><tbody>
            {["STABILITY", "PRODUCTION", "GOODS", "SAFETY", "TRANSPORT", "FREEDOM", "CULTURE", "TAX", "POLITIC_RADIUS", "AREA", "EXPERIENCE_BONUS", "BUY_PRICE", "SELL_PRICE", "POLITIC_POWER_BONUS"]
              .filter((k) => p.attrs[k] !== undefined).map((k) => (
                <tr key={k} title={p.effects.filter((e) => e.attr === k).map((e) => `${e.name}: ${fmt(k, e.value)}`).join("\n")}>
                  <td>{k === "AREA" ? "площадь владений" : ATTRIBUTE_NAMES[k]}</td><td>{k === "GOODS" ? `${Math.round(p.attrs[k])} / 6000` : fmt(k, p.attrs[k])}</td>
                </tr>
              ))}
          </tbody></table>
          <h4>Мастера</h4>
          <ul className="persons">
            {p.persons.map((q) => <li key={q.id}><b>{q.name}</b> — {q.profession}, {RACE_ONE[q.race][q.gender === "f" ? 1 : 0]} · влияние {q.power}%</li>)}
          </ul>
          <details>
            <summary className="small">Соответствие специализациям</summary>
            <ul className="small">
              {SPECIALIZATIONS.map((s) => <li key={s}>{MODIFIERS[s].name}: {Math.round(p.attrs["MODIFIER_" + s])} (нужно 75)</li>)}
            </ul>
          </details>
        </div>
      ) : <p className="muted small">Город не выбран.</p>}
    </section>
  );
}
