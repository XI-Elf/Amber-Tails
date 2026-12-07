// Journal (every recent entry) and diary (important events with dates), as in The Tale's game page,
// plus the "while you were away" panel built from the latest catch-up summary.
import { useDiaryReferences } from "./DiaryReferences";
import { useMemo, useState } from "react";
import type { DiaryEntry, DiaryKind, HeroState } from "../api/_lib/engine";

const FILTERS: [string, string, DiaryKind[] | null][] = [
  ["all", "Все", null],
  ["quest", "Задания", ["quest"]],
  ["growth", "Рост", ["level", "ability", "habit"]],
  ["loot", "Находки", ["loot", "collection", "card"]],
  ["companion", "Спутник", ["companion"]],
  ["death", "Смерти", ["death"]],
  ["away", "Сводки", ["away"]],
];
const PAGE = 100;

const dayKey = (t: number) => new Date(t).toDateString();
function dayLabel(t: number, now = Date.now()) {
  const d = new Date(t);
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" };
  if (d.getFullYear() !== new Date(now).getFullYear()) opts.year = "numeric";
  const s = d.toLocaleDateString("ru-RU", opts);
  if (dayKey(t) === dayKey(now)) return `Сегодня, ${s}`;
  if (dayKey(t) === dayKey(now - 864e5)) return `Вчера, ${s}`;
  return s;
}
const timeText = (t: number) => new Date(t).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
const fullText = (t: number) => new Date(t).toLocaleString("ru-RU", { dateStyle: "long", timeStyle: "short" });

export function Diary({ h }: { h: HeroState }) {
  const [view, setView] = useState<"diary" | "journal">("diary");
  const [filter, setFilter] = useState("all");
  const [limit, setLimit] = useState(PAGE);
  const chronicle = h.chronicle ?? [];
  const list = useMemo(() => {
    const src = view === "diary" ? chronicle : h.diary;
    const kinds = view === "diary" ? FILTERS.find((f) => f[0] === filter)?.[2] : null;
    return (kinds ? src.filter((e) => kinds.includes(e.kind)) : src).slice().reverse();
  }, [view, filter, chronicle, h.diary]);
  const shown = list.slice(0, limit);

  return (
    <div className="diary-box">
      <div className="diary-tabs" role="tablist">
        <button role="tab" aria-selected={view === "diary"} className={view === "diary" ? "on" : ""} onClick={() => { setView("diary"); setLimit(PAGE); }}>
          Дневник <span className="muted small">{chronicle.length}</span>
        </button>
        <button role="tab" aria-selected={view === "journal"} className={view === "journal" ? "on" : ""} onClick={() => { setView("journal"); setLimit(PAGE); }}>
          Журнал
        </button>
      </div>
      <p className="muted small diary-hint">
        {view === "diary"
          ? "Важные события: задания, уровни, находки, спутники, карты. Хранится до 500 записей."
          : "Всё, что происходило в последние минуты: бои, дорога, разговоры."}
      </p>
      {view === "diary" && (
        <div className="chips-row">
          {FILTERS.map(([k, l]) => (
            <button key={k} className={`chip${filter === k ? " on" : ""}`} onClick={() => { setFilter(k); setLimit(PAGE); }}>{l}</button>
          ))}
        </div>
      )}
      {shown.length === 0 ? <p className="muted small">Пока пусто.</p> : <Entries list={shown} hero={h} />}
      {list.length > limit && <button className="link" onClick={() => setLimit(limit + PAGE)}>Показать ещё ({list.length - limit})</button>}
    </div>
  );
}

function Entries({ list, hero }: { list: DiaryEntry[]; hero: HeroState }) {
  const linkText = useDiaryReferences(hero);
  const out: JSX.Element[] = [];
  let day = "";
  list.forEach((d, i) => {
    const k = dayKey(d.t);
    if (k !== day) {
      day = k;
      out.push(
        <li key={`d-${k}`} className="day">
          <span className="day-num" aria-hidden>{String(new Date(d.t).getDate()).padStart(2, "0")}</span>
          <span className="day-text">{dayLabel(d.t)}</span>
        </li>,
      );
    }
    out.push(
      <li key={`${d.t}-${i}`} className={`k-${d.kind}`}>
        <time dateTime={new Date(d.t).toISOString()} title={fullText(d.t)}>{timeText(d.t)}</time>
        <span>{linkText(d)}</span>
      </li>,
    );
  });
  return <ol className="diary">{out}</ol>;
}

// ---------- "while you were away" ----------
const KEY: DiaryKind[] = ["level", "death", "companion", "ability", "collection"]; // always shown
const EXTRA: DiaryKind[] = ["loot", "card"]; // the latest few
const seenKey = (h: HeroState) => `amber-tails:away-seen:${h.name}`;
function readSeen(h: HeroState) { try { return Number(localStorage.getItem(seenKey(h)) || 0); } catch { return 0; } }
function writeSeen(h: HeroState, t: number) { try { localStorage.setItem(seenKey(h), String(t)); } catch { /* private mode */ } }

export function AwayPanel({ h }: { h: HeroState }) {
  const [seen, setSeen] = useState(() => readSeen(h));
  const [all, setAll] = useState(false);
  const chronicle = h.chronicle ?? [];
  const away = useMemo(() => { for (let i = chronicle.length - 1; i >= 0; i--) if (chronicle[i].kind === "away") return chronicle[i]; return null; }, [chronicle]);
  if (!away || away.t <= seen) return null;
  const from = away.from ?? away.t;
  const events = chronicle.filter((e) => e !== away && e.t >= from && e.t <= away.t);
  const highlights = events.filter((e) => KEY.includes(e.kind) || EXTRA.includes(e.kind));
  const latestExtra = new Set(events.filter((e) => EXTRA.includes(e.kind)).slice(-4));
  const brief = highlights.filter((e) => KEY.includes(e.kind) || latestExtra.has(e)).slice(-12);
  const shown = all ? highlights : brief;
  const summary = away.text.replace(/^Пока Янтарный дух дремал \([^)]*\):\s*/, "");
  const dismiss = () => { writeSeen(h, away.t); setSeen(away.t); };
  return (
    <section className="card away-panel" aria-live="polite">
      <div className="away-head">
        <h3>Пока вас не было</h3>
        <span className="muted small">с {fullText(from)} по {timeText(away.t)}</span>
      </div>
      <p className="away-sum">{summary.charAt(0).toUpperCase() + summary.slice(1)}</p>
      {/больше 3 суток/.test(away.text) && <p className="muted small">Без вас герой живёт не больше трёх суток подряд, поэтому в сводке только последние 3 суток.</p>}
      {highlights.length > 0 && (
        <>
          <p className="muted small">Главное (остальное в дневнике ниже):</p>
          <Entries list={shown.slice().reverse()} hero={h} />
          {highlights.length > shown.length && <button className="link" onClick={() => setAll(true)}>Показать все ({highlights.length})</button>}
        </>
      )}
      <div><button className="primary" onClick={dismiss}>Понятно</button></div>
    </section>
  );
}
