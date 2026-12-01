import { useEffect, useMemo, useState } from "react";
import { cardTextByTitle } from "./cardText";
import { Badge, Chapter } from "./ui/Ornament";

type Entry = Record<string, string> & { name: string; text: string; author: string; url: string };
const TITLES = { mobs: "Бестиарий", artifacts: "Артефакты", companions: "Спутники", abilities: "Способности", cards: "Карты Хранителя", collection: "Коллекция" } as const;
// chapter numbers follow the order of the navigation
const CHAPTERS: Record<keyof typeof TITLES, [number, string, string]> = {
  mobs: [3, "Глава о тварях", "Кто живёт по обочинам дорог и чем с ним расплачиваются за встречу."],
  artifacts: [4, "Глава о вещах", "Всё, что можно надеть, затупить, сломать и продать."],
  companions: [5, "Глава о попутчиках", "Те, кто идёт рядом с героем, пока не надоест одному из них."],
  abilities: [6, "Глава об умениях", "Чему герой учится сам и чему его можно надоумить."],
  cards: [7, "Глава о картах", "Подсказки Хранителя, которые разыгрываются прямо в жизнь героя."],
  collection: [8, "Глава о книгах", "Страницы, найденные в пути и сложенные в одну библиотеку."],
};

export default function Lore({ kind }: { kind: keyof typeof TITLES }) {
  const [data, setData] = useState<Entry[] | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    setData(null); setOpen(null);
    fetch(`/lore/${kind}.json`).then((r) => r.json()).then(setData).catch(() => setData([]));
  }, [kind]);
  const list = useMemo(() => {
    if (!data) return [];
    const s = q.trim().toLowerCase();
    const rows = s ? data.filter((e) => e.name.toLowerCase().includes(s) || (e.type || "").toLowerCase().includes(s)) : data;
    return [...rows].sort((a, b) => (+a.level || 0) - (+b.level || 0) || a.name.localeCompare(b.name, "ru"));
  }, [data, q]);

  return (
    <section className="card">
      <div className="lore-head">
        <Chapter num={CHAPTERS[kind][0]} kicker={CHAPTERS[kind][1]} title={TITLES[kind]}
          lead={<>{CHAPTERS[kind][2]}{data && <> Записей: {list.length}.</>}</>}>
          <input placeholder="Поиск по названию или типу" aria-label="Поиск" value={q} onChange={(e) => setQ(e.target.value)} />
        </Chapter>
      </div>
      {!data ? <p className="muted">Загрузка…</p> : (
        <ul className="lore">
          {list.map((e) => (
            <li key={e.name + e.url} className={open === e.name + e.url ? "open" : ""}>
              <button className="lore-row" onClick={() => setOpen(open === e.name + e.url ? null : e.name + e.url)} aria-expanded={open === e.name + e.url}>
                <b>{e.name}</b>
                {+e.level > 0 && <span className="lore-lvl" title={`с ${e.level} уровня`}>{e.level}</span>}
                <span className="muted small">{meta(kind, e)}</span>
              </button>
              {open === e.name + e.url && (
                <div className="lore-body statcard">
                  <div className="statcard-tags">{tags(kind, e).map(([t, tone]) => <span key={t} className={`tag ${tone}`}>{t}</span>)}</div>
                  {badges(kind, e).length > 0 && <div className="statcard-badges">{badges(kind, e)}</div>}
                  <div className="statcard-extra">{extra(kind, e)}</div>
                  {e.text && <p className="lore-text">{e.text.replace(/^>\s?/gm, "")}</p>}
                  <p className="muted small">{e.author && <>Автор: {e.author} · </>}источник: <a href={e.url || "https://github.com/the-tale/the-tale"} target="_blank" rel="noreferrer">«Сказка»</a></p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function meta(kind: string, e: Entry) {
  if (kind === "mobs") return `${e.type} · с ${e.level} ур.`;
  if (kind === "artifacts") return `${e.type} · с ${e.level} ур.`;
  if (kind === "abilities") return `${e.type} · ${e.active} · ${e.availability}`;
  if (kind === "cards") return e.type;
  if (kind === "collection") return `${e.type} · ${e.section}`;
  return `${e.type} · ${e.rarity}`;
}
function tags(kind: string, e: Entry): [string, string][] {
  const out: [string, string][] = [];
  if (e.type) out.push([e.type, "teal"]);
  if (e.archetype) out.push([e.archetype, ""]);
  if (kind === "companions" && e.rarity) out.push([e.rarity, "amber"]);
  if (kind === "abilities") { if (e.active) out.push([e.active, "rust"]); if (e.availability) out.push([e.availability, ""]); }
  if (kind === "collection" && e.section) out.push([e.section, ""]);
  return out;
}
function badges(kind: string, e: Entry) {
  const out: JSX.Element[] = [];
  if (+e.level > 0) out.push(<Badge key="lvl" label="с уровня" value={e.level} tone="dark" />);
  if (kind === "companions" && e.health) out.push(<Badge key="hp" label="здоровье" value={e.health} tone="amber" />);
  return out;
}
function extra(kind: string, e: Entry) {
  if (kind === "mobs") return (
    <p className="small"><b>Добыча:</b> {e.loot ? e.loot.split(",").map((x) => <span key={x} className="chip">{x}</span>) : "—"}</p>
  );
  if (kind === "artifacts") return <p className="small"><b>Сила:</b> {e.power} · <b>Выпадает с:</b> {e.mobs || "—"}</p>;
  if (kind === "cards") { const c = cardTextByTitle(e.name); return c && <p className="small">{c.text}{c.when && <span className="muted"> ({c.when})</span>}</p>; }
  if (kind !== "companions") return null;
  return <p className="small"><b>Способности:</b> {e.abilities ? e.abilities.split(",").map((x) => <span key={x} className="chip">{x}</span>) : "—"}</p>;
}
