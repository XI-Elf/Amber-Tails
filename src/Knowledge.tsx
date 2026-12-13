import { useState, type FormEvent } from "react";
import { EntityLink, type LoreKind } from "./EntityLink";
import { CommunityNotes, titles } from "./Encyclopedia";
import { RACE_INFO } from "../api/_lib/setting";
import { FACTIONS } from "../api/_lib/factions";
import Lore, { loadLore } from "./Lore";
import { ABILITIES } from "../api/_lib/tale";
import { CLASS_LEVEL, HERO_ARCHETYPES, HERO_CLASSES, perkLabel } from "../api/_lib/classes";
import EncyclopediaLayout from "./EncyclopediaLayout";
import { REGIONS } from "../api/_lib/world";
import { RegionIndex } from "./RegionEncyclopedia";

type Kind = Exclude<LoreKind, "collection"> | "regions";
const SECTIONS: { id: Kind; label: string; hint: string }[] = [
  { id: "regions", label: "Края и земли", hint: "География, реки, озёра и воздушные пути Уступа" },
  { id: "mobs", label: "Бестиарий", hint: "Существа и опасности Янтарного Уступа" },
  { id: "artifacts", label: "Артефакты", hint: "Вещи, свойства и происхождение" },
  { id: "companions", label: "Спутники", hint: "Попутчики, их особенности и способности" },
  { id: "abilities", label: "Способности", hint: "Умения и их действие" },
  { id: "cards", label: "Карты Хранителя", hint: "Карты, которыми Хранитель вмешивается в путь" },
  { id: "races", label: "Народы", hint: "Кто населяет Янтарный Уступ" },
  { id: "factions", label: "Фракции", hint: "Кто живёт рядом с народами, но не числится среди них" },
  { id: "titles", label: "Титулы и классы", hint: "Архетипы и классы героев" },
  { id: "community", label: "Записи игроков", hint: "Новые статьи Хранителей" },
];

export default function Knowledge({ signedIn }: { signedIn: boolean }) {
  const path = location.hash.split("/")[3];
  const section = SECTIONS.find(item => item.id === path)?.id;
  const current = SECTIONS.find(item => item.id === section);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ kind: Kind; id: string; label: string }[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const needle = query.trim().toLocaleLowerCase("ru");
    if (!needle) { setResults(null); return; }
    setSearching(true);
    setSearchError(false);
    try {
      const kinds = ["mobs", "artifacts", "companions", "abilities", "cards"] as const;
      const lists = await Promise.all(kinds.map(kind => loadLore(kind)));
      const found = lists.flatMap((list, index) => list.filter(row => row.name.toLocaleLowerCase("ru").includes(needle))
        .map(row => ({ kind: kinds[index] as Kind, id: row.name, label: row.name })));
      for (const [id, race] of Object.entries(RACE_INFO)) {
        if (race.many.toLocaleLowerCase("ru").includes(needle)) found.push({ kind: "races", id, label: race.many });
      }
      for (const [id, f] of Object.entries(FACTIONS)) {
        if (`${f.name} ${f.many}`.toLocaleLowerCase("ru").includes(needle)) found.push({ kind: "factions", id, label: f.name });
      }
      for (const title of titles) {
        if (title.name.toLocaleLowerCase("ru").includes(needle)) found.push({ kind: "titles", id: title.id, label: title.name });
      }
      for (const region of REGIONS) {
        if (region.name.toLocaleLowerCase("ru").includes(needle)) found.push({ kind: "regions", id: region.name, label: region.name });
      }
      setResults(found.slice(0, 100));
    } catch { setSearchError(true); }
    finally { setSearching(false); }
  }

  return (
    <EncyclopediaLayout section={section}>
            {!section ? <>
              <h2>Amber Tails</h2>
              <p className="wiki-subtitle">Из Энциклопедии Amber Tails</p>
              <aside className="wiki-infobox"><img className="wiki-opening-art" src="/art/menu/world.webp" alt="" /><strong>Amber Tails</strong><dl>
                <dt>Мир</dt><dd>Янтарный Уступ</dd>
                <dt>Жанр</dt><dd>Приключение героя</dd>
                <dt>Народы</dt><dd>Шесть игровых рас</dd>
                <dt>Путь</dt><dd>Герой живёт сам</dd>
              </dl></aside>
              <div className="wiki-lead"><img className="wiki-lead-art" src="/art/menu/world.webp" alt="Янтарный Уступ" /><p><b>Amber Tails</b> («Амберские Хвосцы») — игра о герое, который путешествует по <a href="#/tab/world">Янтарному Уступу</a>, встречает существ, собирает вещи и принимает решения даже тогда, когда Хранитель отвлёкся. На востоке Уступ заканчивается <a href="#/tab/world">Великим Срывом</a>; за ним идут воздушные пути и летучие города.</p>
              <p>Корабли здесь выращивают из хряща, жести и смолы, а громовые котлы иногда кусают механиков. Почётное общество вольных воздухоплавателей занимается официальной благотворительностью, которую остальные почему-то называют пиратством.</p></div>
              <div className="wiki-toc"><strong>Содержание</strong><ol>{[
                ["wiki-world", "Мир и герой"], ["wiki-index", "Разделы энциклопедии"], ["wiki-contribute", "Дополнения игроков"],
              ].map(([id, label]) => <li key={id}><button type="button" onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" })}>{label}</button></li>)}</ol></div>
              <h3 id="wiki-world">Мир и герой</h3>
              <p>Герой выбирает <a href="#/tab/knowledge/races">народ</a> и путь развития, встречает <a href="#/tab/knowledge/mobs">существ</a>, находит <a href="#/tab/knowledge/artifacts">артефакты</a> и участвует в жизни городов. Его имя ведёт на личную страницу, если владелец сделал её доступной.</p>
              <h3 id="wiki-index">Разделы энциклопедии</h3>
              <ul className="wiki-index">{SECTIONS.map(item => <li key={item.id}><a href={`#/tab/knowledge/${item.id}`}>{item.label}</a><span>{item.hint}</span></li>)}</ul>
              <h3 id="wiki-contribute">Дополнения игроков</h3>
              <p>Игроки могут дополнять статьи и создавать собственные <a href="#/tab/knowledge/community">записи</a>. Для публикации нужно войти в игру; дополнения видны читателям рядом с официальным текстом.</p>
              <form className="wiki-search" onSubmit={search} role="search"><label htmlFor="wiki-query">Поиск по энциклопедии</label><div><input id="wiki-query" value={query} onChange={event => setQuery(event.target.value)} placeholder="Название статьи" /><button type="submit" disabled={searching}>{searching ? "Ищем…" : "Найти"}</button></div></form>
              {searchError && <p role="alert">Поиск сейчас недоступен.</p>}
              {results && <section className="wiki-results" aria-live="polite"><h3>Результаты поиска</h3>{results.length ? <ul>{results.map(result => <li key={`${result.kind}:${result.id}`}><EntityLink kind={result.kind} id={result.id}>{result.label}</EntityLink><small>{SECTIONS.find(item => item.id === result.kind)?.label}</small></li>)}</ul> : <p>Статей с таким названием нет.</p>}</section>}
            </> : <>
              <p className="wiki-breadcrumb"><a href="#/tab/knowledge">Энциклопедия</a> › {current?.label}</p>
              <h2>{current?.label}</h2><p className="wiki-subtitle">{current?.hint}</p>
              {section === "abilities" && <Paths />}
              {section === "regions" ? <RegionIndex />
              : section === "races" ? <ul className="wiki-link-list">{Object.entries(RACE_INFO).map(([id, race]) =>
                <li key={id}><EntityLink kind="races" id={id}>{race.many}</EntityLink></li>)}</ul>
              : section === "factions" ? <ul className="wiki-link-list">{Object.entries(FACTIONS).map(([id, f]) =>
                <li key={id}><EntityLink kind="factions" id={id}>{f.name}</EntityLink> <span className="muted small">· {f.many}</span></li>)}</ul>
              : section === "titles" ? <ul className="wiki-link-list">{titles.map(title =>
                <li key={title.id}><EntityLink kind="titles" id={title.id}>{title.name}</EntityLink></li>)}</ul>
              : section === "community" ? <CommunityNotes kind="community" subject="" signedIn={signedIn} />
              : <Lore key={section} kind={section} />}
            </>}
    </EncyclopediaLayout>
  );
}

/** Archetypes (level 3) and classes (level 13) */
function Paths() {
  return (
    <div className="paths">
      <h3>Архетипы и классы</h3>
      <p className="muted small">
        Архетип выбирают при создании героя, на {CLASS_LEVEL}-м уровне — класс внутри архетипа.
        Какие классы предложат, зависит от уже собранных способностей. Если Янтарный дух не подскажет за сутки, герой решит сам.
      </p>
      {HERO_ARCHETYPES.map((a) => (
        <div key={a.id}>
          <p><b><EntityLink kind="titles" id={a.id}>{a.name}</EntityLink></b> — {a.desc}</p>
          <ul className="small">
            {HERO_CLASSES.filter((c) => c.archetype === a.id).map((c) => (
              <li key={c.id}><b><EntityLink kind="titles" id={c.id}>{c.name}</EntityLink></b> ({perkLabel(c)}): {c.desc} <span className="muted">Подходят способности: {c.keys.map((k) => ABILITIES[k]?.name ?? k).join(", ")}.</span></li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
