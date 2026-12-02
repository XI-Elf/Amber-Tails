import { useEffect, useMemo, useState } from "react";
import { gameCall } from "./supabase";
import type { HeroState } from "../api/_lib/engine";
import { Chapter } from "./ui/Ornament";

type Entry = { name: string; type: string; section: string; text: string };
type Filter = "all" | "found" | "missing";

export default function Collection() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [hero, setHero] = useState<HeroState | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [section, setSection] = useState("Все разделы");
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<string | null>(null);

  useEffect(() => {
    fetch("/lore/collection.json").then((r) => r.json()).then(setEntries).catch(() => setEntries([]));
    gameCall("state").then((r) => setHero(r.hero ?? null)).catch(() => setHero(null));
  }, []);

  const found = useMemo(() => new Set(hero?.collection ?? []), [hero]);
  const sections = useMemo(() => ["Все разделы", ...Array.from(new Set((entries ?? []).map((e) => e.section))).sort((a,b) => a.localeCompare(b,"ru"))], [entries]);
  const rows = useMemo(() => (entries ?? []).map((entry, index) => ({ ...entry, index, found: found.has(index) }))
    .filter((e) => filter === "all" || (filter === "found" ? e.found : !e.found))
    .filter((e) => section === "Все разделы" || e.section === section)
    .filter((e) => !query.trim() || (e.name + " " + e.text + " " + e.section).toLowerCase().includes(query.trim().toLowerCase())),
    [entries, found, filter, section, query]);
  const total = entries?.length ?? 0;
  const count = hero?.collection.length ?? 0;

  return (
    <section className="card collection-page">
      <Chapter num={4} kicker="Архив странствий" title="Коллекция"
        lead="Записи, истории и свидетельства, собранные героем в дороге." />
      <div className="collection-summary">
        <div><span className="collection-count">{hero ? count : "—"} <small>/ {total || "—"}</small></span><b>Собрано</b></div>
        <div className="collection-progress"><span style={{ width: total ? `${Math.min(100, count / total * 100)}%` : "0%" }} /></div>
        <p className="muted small">Каждая найденная запись сохраняется в архиве героя. Ненайденные страницы остаются неизвестными.</p>
      </div>
      <div className="collection-filters" role="tablist" aria-label="Фильтр коллекции">
        {([["all","Весь архив"],["found","Найденное"],["missing","Не найдено"]] as [Filter,string][]).map(([id,label]) =>
          <button key={id} type="button" className={filter === id ? "on" : ""} aria-selected={filter === id}
            onClick={() => { setFilter(id); setOpened(null); }}>{label}</button>)}
      </div>
      <div className="collection-tools">
        <select aria-label="Раздел архива" value={section} onChange={(e) => { setSection(e.target.value); setOpened(null); }}>
          {sections.map((s) => <option key={s}>{s}</option>)}
        </select>
        <input aria-label="Поиск по коллекции" placeholder="Найти запись…" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {!entries ? <p className="muted">Перелистываем архив…</p> : (
        <div className="collection-list">
          {rows.map((e) => (
            <article className={`collection-entry ${e.found ? "is-found" : "is-hidden"} ${opened === e.name ? "is-open" : ""}`} key={e.index}>
              <button type="button" className="collection-entry-head" onClick={() => setOpened(opened === e.name ? null : e.name)} aria-expanded={opened === e.name}>
                <span className="collection-entry-index">{String(e.index + 1).padStart(2,"0")}</span>
                <span className="collection-entry-title"><b>{e.found ? e.name : "Неизвестная запись"}</b><small>{e.section}</small></span>
                <span className="collection-entry-state">{e.found ? "Найдено" : "Не открыто"}</span>
              </button>
              {opened === e.name && <div className="collection-entry-body">{e.found ? <><p>{e.text}</p><span className="muted small">{e.type}</span></> : <p className="muted">Эта страница ещё не найдена. Продолжайте странствия, чтобы пополнить архив.</p>}</div>}
            </article>
          ))}
          {rows.length === 0 && <p className="muted">В этом разделе пока нет записей, подходящих под выбранный фильтр.</p>}
        </div>
      )}
    </section>
  );
}
