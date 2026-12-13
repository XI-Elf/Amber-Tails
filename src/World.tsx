import { EntityLink } from "./EntityLink";
import { RACE_INFO } from "../api/_lib/setting";
import { FACTIONS, placeFactions } from "../api/_lib/factions";
import { useEffect, useMemo, useState } from "react";
import { ATTRIBUTE_NAMES, getWorld, MODIFIERS, PERSONS, PLACES, SPECIALIZATIONS, setWorld, worldSummary, type WorldState } from "../api/_lib/world";
import WorldMap, { cityRank, MAP_LEGEND, type HeroMarker } from "./WorldMap";
import { heroOnMap, RACE_COLORS } from "../api/_lib/heromap";
import type { HeroState } from "../api/_lib/engine";
import Politics from "./Politics";
import HexPanel from "./HexPanel";
import Influence, { CircleLine, useCircles } from "./Influence";
import { gameCall, supabase } from "./supabase";
import { pollRetryDelay, whenVisible } from "./polling";

const RACE_NAMES: Record<string, string> = { ...Object.fromEntries(Object.entries(RACE_INFO).map(([k, r]) => [k, r.many])) };
const peoples = (races: Record<string, number>) =>
  Object.entries(races).sort((a, b) => b[1] - a[1]).map(([r, v], i) => <span key={r}>{i > 0 && ", "}<EntityLink kind="races" id={r}>{RACE_NAMES[r] ?? r}</EntityLink> {Math.round(v * 100)}%</span>);
const RACE_ONE: Record<string, [string, string]> = { ...Object.fromEntries(Object.entries(RACE_INFO).map(([k, r]) => [k, r.person])) };
const RACE_ONE_TITLE = (race: string, g: string) => RACE_INFO[race]?.one[g === "f" ? 1 : 0] ?? race;
const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;
const fmt = (k: string, v: number) =>
  ["SAFETY", "TRANSPORT", "FREEDOM", "TAX", "STABILITY", "CULTURE", "EXPERIENCE_BONUS", "BUY_PRICE", "SELL_PRICE", "HERO_REGEN_CHANCE",
    "COMPANION_REGEN_CHANCE", "RESET_RELIGION_CEREMONY_TIMEOUT_CHANCE", "POLITIC_POWER_BONUS"].includes(k) ? pct(v) : String(Math.round(v * 100) / 100);

/** The player's own hero, refreshed every game tick while the map is open (null when not signed in or no hero yet). */
function useMyHero(signedIn: boolean) {
  const [hero, setHero] = useState<HeroState | null>(null);
  useEffect(() => {
    if (!signedIn) { setHero(null); return; }
    let live = true, failures = 0, timer: ReturnType<typeof setTimeout> | undefined, unwait = () => {};
    // a hidden tab does not poll: the next refresh waits until the tab is visible again
    const schedule = (ms: number) => { timer = setTimeout(() => { unwait = whenVisible(load); }, ms); };
    const load = () => gameCall("state").then((r) => {
      if (!live) return;
      failures = 0;
      setHero(r.hero ?? null);
      const next = r.hero ? Math.max(3000, (r.lastTick ?? 0) + (r.tickSec ?? 15) * 1000 - (r.serverTime ?? Date.now()) + 800) : 0;
      if (next) schedule(Math.min(next, 60_000));
    }).catch(() => { if (live) schedule(pollRetryDelay(++failures)); });
    load();
    return () => { live = false; clearTimeout(timer); unwait(); };
  }, [signedIn]);
  return hero;
}

export default function World({ section = "world" }: { section?: "world" | "fates" | "guilds" }) {
  const [ver, setVer] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const [cell, setCell] = useState<[number, number] | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => { supabase.auth.getSession().then(({ data }) => setSignedIn(!!data.session)).catch(() => {}); }, []);
  useEffect(() => {
    fetch("/api/world").then((r) => (r.ok ? r.json() : null)).then((d: { world?: WorldState } | null) => {
      if (d?.world) { setWorld(d.world); setVer((x) => x + 1); }
    }).catch(() => {});
  }, []);
  const places = useMemo(() => worldSummary(), [ver]);
  const sizes = useMemo(() => Object.fromEntries(places.map((c) => [c.id, c.size])), [places]);
  const p = sel === null ? null : places[sel];
  const w = useMemo(() => getWorld(), [ver]);
  const events = (w.events ?? []).slice(-12).reverse();
  const circles = useCircles(ver);
  const [focus, setFocus] = useState<number | null>(null);
  const hero = useMyHero(signedIn);
  const heroTown = hero?.town;
  const where = useMemo(() => (hero ? heroOnMap(hero) : null), [hero, ver]);
  const markers = useMemo<HeroMarker[]>(() => (hero && where ? [{
    name: hero.name, race: hero.race, raceName: RACE_ONE_TITLE(hero.race, hero.gender), mine: true, at: where.at, path: where.path, to: where.to, status: where.status, dead: hero.mode === "dead",
  }] : []), [hero, where]);

  if (section !== "world") return <Politics section={section} world={w} onWorld={() => setVer((x) => x + 1)} />;

  return (
    <>
    <section className="card">
      <h2>Карта мира</h2>
      <p className="muted small">Янтарный Уступ: земля, которая обрывается в небо. За Великим Срывом лежит Небесная Пучина с летучими скалами, куда ходят воздушные корабли. Нажмите на город, чтобы увидеть его параметры, или на любую землю, чтобы узнать о ней всё.</p>
      <p className="muted small">Мир живой. Растущие города распахивают огороды, вырубают лес, строят слободы и причальные скалы, а заброшенные земли снова дичают. Раз в неделю граница известного мира продвигается благодаря влиянию гильдий: открыто {w.known?.length ?? 0} новых земель за краем Уступа.</p>
      <div className="world-map">
        <WorldMap heroTown={heroTown} sel={sel} onSelect={(id) => { setSel(id); setCell(null); }} sizes={sizes} ver={ver}
          selCell={cell} onSelectCell={(c) => { setCell(c); setSel(null); }} heroes={markers} />
      </div>
      <ul className="map-legend small">
        {MAP_LEGEND.map(([c, n]) => <li key={n}><i style={{ background: c }} />{n}</li>)}
        <li><i className="road" />дорога</li><li><i className="lane" />воздушный путь</li>
      </ul>
      {hero && where && (
        <p className="small hero-where"><i className="hero-chip mine" style={{ background: RACE_COLORS[hero.race] }} />
          <b><EntityLink kind="hero" id={hero.name} /></b> {where.status}{hero.mode === "dead" ? " (без сознания)" : ""}.{" "}
          <span className="muted">{where.path.length > 1 ? "Пунктир показывает путь по дорогам до цели. " : ""}Янтарным отмечен город, где герой был последним: {heroTown}.</span></p>
      )}
      {hero && (
        <ul className="map-legend race-legend small" aria-label="Цвета народов на карте">
          {Object.entries(RACE_COLORS).map(([r, c]) => <li key={r}><i className="hero-chip" style={{ background: c }} />{RACE_INFO[r]?.many ?? r}</li>)}
        </ul>
      )}
      <section className={`map-selection${cell || p ? " is-open" : ""}`} aria-label="Выбранное место" onKeyDown={event => { if (event.key === "Escape") { setSel(null); setCell(null); } }}>
      {(cell || p) && <button type="button" className="map-selection-close" onClick={() => { setSel(null); setCell(null); }}>Закрыть сведения</button>}
      {cell && <HexPanel key={`${cell[0]}:${cell[1]}`} cell={cell} ver={ver} signedIn={signedIn} onWorld={() => setVer((x) => x + 1)} />}
      {cell ? null : p ? (
        <div className="city">
          <h3>{p.name} <span className="muted small">{cityRank(p.size)}, размер {p.size} · {p.modifierName}</span></h3>
          <p className="small"><b>Жители:</b> {peoples(p.races)}. <b>Официальный народ:</b> <EntityLink kind="races" id={p.race}>{RACE_NAMES[p.race] ?? p.race}</EntityLink>{p.taxBorder > 1 ? `. Пошлиной поддерживается размер ${p.taxBorder}` : ""}</p>
          {placeFactions(p.id).length > 0 && <p className="small"><b>Фракции:</b> {placeFactions(p.id).map((f, i) =>
            <span key={f}>{i > 0 && ", "}<EntityLink kind="factions" id={f}>{FACTIONS[f].many}</EntityLink></span>)}</p>}
          {PLACES[p.id].desc && <p className="small">{PLACES[p.id].desc}</p>}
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
            {p.persons.map((q) => <li key={q.id}><b><EntityLink kind="master" id={q.id}>{q.name}</EntityLink></b> — {q.profession}, <EntityLink kind="races" id={q.race}>{RACE_ONE[q.race]?.[q.gender === "f" ? 1 : 0] ?? q.race}</EntityLink> · влияние {q.power}%
              {q.building && <> · постройка «{q.building.name}»</>}
              {q.ties.length > 0 && <> · {q.ties.map((t) => `${t.type === "PARTNER" ? "партнёр" : "конкурент"}: ${PERSONS[t.with]?.name[0] ?? "?"}`).join(", ")}</>}
              <div className="small"><CircleLine c={circles[q.id]} /></div>
            </li>)}
          </ul>
          <p className="small"><button className="link" onClick={() => { setFocus(null); setTimeout(() => setFocus(p.id)); document.querySelector(".influence")?.scrollIntoView({ behavior: "smooth" }); }}>История влияния в городе</button></p>
          {p.exchanges.length > 0 && <><h4>Законы о ресурсах</h4><ul className="small">{p.exchanges.map((e) => <li key={e.bill}>№{e.bill}: {e.text}</li>)}</ul></>}
          <details>
            <summary className="small">Соответствие специализациям</summary>
            <ul className="small">
              {SPECIALIZATIONS.map((s) => <li key={s}>{MODIFIERS[s].name}: {Math.round(p.attrs["MODIFIER_" + s])} (нужно 75)</li>)}
            </ul>
          </details>
        </div>
      ) : <p className="muted small">Ни город, ни земля не выбраны.</p>}
      </section>
      {events.length > 0 && (
        <details open>
          <summary className="small">Летопись мира</summary>
          <ul className="small chronicle">
            {events.map((e, i) => <li key={i}><span className="muted">{new Date(e.t).toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}</span> {e.text}</li>)}
          </ul>
        </details>
      )}
    </section>
    <Influence world={w} signedIn={signedIn} focusPlace={focus} ver={ver} />
    <p className="world-section-links"><a href="#/tab/fates">Книга Судеб</a> · <a href="#/tab/guilds">Гильдии</a></p>
    </>
  );
}
