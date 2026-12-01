import { useEffect, useMemo, useState } from "react";
import { cardTextByTitle } from "./cardText";

type Entry = Record<string, string> & { name: string; text: string; author: string; url: string };
const TITLES = { mobs: "Бестиарий", artifacts: "Артефакты", companions: "Спутники", abilities: "Способности", cards: "Карты Хранителя", collection: "Коллекция" } as const;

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
        <h2>{TITLES[kind]} <span className="muted small">{data ? list.length : ""}</span></h2>
        <input placeholder="Поиск по названию или типу" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!data ? <p className="muted">Загрузка…</p> : (
        <ul className="lore">
          {list.map((e) => (
            <li key={e.name + e.url}>
              <button className="lore-row" onClick={() => setOpen(open === e.name + e.url ? null : e.name + e.url)} aria-expanded={open === e.name + e.url}>
                <b>{e.name}</b>
                <span className="muted small">{meta(kind, e)}</span>
              </button>
              {open === e.name + e.url && (
                <div className="lore-body">
                  {extra(kind, e)}
                  {e.text && <p className="lore-text">{e.text.replace(/^>\s?/gm, "")}</p>}
                  {kind === "mobs" ? <p className="muted small">Оригинальный текст «Янтарных сказок»</p>
                    : <p className="muted small">{e.author && <>Автор: {e.author} · </>}источник: <a href={e.url || "https://github.com/the-tale/the-tale"} target="_blank" rel="noreferrer">«Сказка»</a></p>}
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
function extra(kind: string, e: Entry) {
  if (kind === "mobs") return <p className="small"><b>Добыча:</b> {e.loot || "—"} · <b>Архетип:</b> {e.archetype}</p>;
  if (kind === "artifacts") return <p className="small"><b>Сила:</b> {e.power} · <b>Выпадает с:</b> {e.mobs || "—"}</p>;
  if (kind === "cards") { const c = cardTextByTitle(e.name); return c && <p className="small">{c.text}{c.when && <span className="muted"> ({c.when})</span>}</p>; }
  if (kind !== "companions") return null;
  return <p className="small"><b>Здоровье:</b> {e.health} · <b>Способности:</b> {e.abilities}</p>;
}
