import { useState } from "react";
import { supabase } from "./supabase";
import { archetypeById, classById } from "../api/_lib/classes";
import { raceTitle } from "../api/_lib/setting";
import { EntityLink } from "./EntityLink";
import { ABILITIES, SLOTS } from "../api/_lib/engine";
import "./hero-dossier.css";

export type PublicHero = {
  id: string; name: string; level: number; race: string | null; gender: "m" | "f" | null;
  archetype: string | null; hero_class: string | null; hp: number | null; max_hp: number | null;
  kills: number | null; quests: number | null; is_mine: boolean; shared: boolean;
  deaths: number; gold: number; arena_wins: number; arena_battles: number; collection_count: number;
  town: string | null; updated_at: string;
  equipment: { slot: number; name: string; power: string }[];
  abilities: Record<string, number>;
  companion: { name: string; type: string } | null;
  chronicle: { t: number; text: string }[];
};

const races = new Set(["HUMAN", "ELF", "ORC", "GOBLIN", "DWARF", "HALFLING"]);

export default function HeroDossier({ hero, permalink }: { hero: PublicHero; permalink: boolean }) {
  const [shared, setShared] = useState(hero.shared);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function toggleSharing() {
    setBusy(true);
    setFailed(false);
    try {
      const { data, error } = await supabase.rpc("set_hero_profile_shared", { p_shared: !shared });
      if (error || typeof data !== "boolean") throw error ?? new Error("Missing profile");
      setShared(data);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const heroClass = classById(hero.hero_class);
  const archetype = archetypeById(heroClass?.archetype ?? hero.archetype);
  const rank = heroClass ?? archetype;
  const race = hero.race && races.has(hero.race) ? hero.race : null;
  return <article className="hero-dossier">
    <header className="dossier-heading">
      <p className="wiki-breadcrumb"><a href="#/tab/knowledge">Энциклопедия</a> › Герои</p>
      <h2>{permalink ? hero.name : <EntityLink kind="profile" id={hero.id}>{hero.name}</EntityLink>}</h2>
      <p>Герой Янтарного Уступа · {hero.level}-й уровень</p>
    </header>
    <div className="dossier-columns">
      <section className="dossier-overview">
        <figure className="dossier-portrait">{race && <img src={`/art/profile/${race.toLowerCase()}-${hero.gender === "f" ? "f" : "m"}.webp`} alt={`Иллюстрация: ${hero.name}`} />}</figure>
        <dl className="dossier-facts">
          <dt>Народ</dt><dd>{race ? <EntityLink kind="races" id={race}>{raceTitle(race, hero.gender ?? "m")}</EntityLink> : "—"}</dd>
          <dt>Путь</dt><dd>{rank ? <EntityLink kind="titles" id={rank.id}>{rank.name}</EntityLink> : "Не определён"}</dd>
          {heroClass && archetype && <><dt>Архетип</dt><dd><EntityLink kind="titles" id={archetype.id}>{archetype.name}</EntityLink></dd></>}
          <dt>Уровень</dt><dd>{hero.level}</dd>
          <dt>Город</dt><dd>{hero.town || "В дороге"}</dd>
          {hero.hp !== null && hero.max_hp !== null && <><dt>Здоровье</dt><dd>{hero.hp} / {hero.max_hp}</dd></>}
          <dt>Золото</dt><dd>{hero.gold}</dd>
          {hero.companion && <><dt>Спутник</dt><dd><EntityLink kind="companions" id={hero.companion.name}>{hero.companion.name}</EntityLink></dd></>}
        </dl>
      </section>
      <section className="dossier-equipment"><h3>Снаряжение</h3><dl className="dossier-facts">
        {SLOTS.map((slot, index) => { const item = hero.equipment?.find(piece => piece.slot === index); return <div key={slot} className="dossier-gear-row"><dt>{slot}</dt><dd>{item ? <EntityLink kind="artifacts" id={item.name}>{item.name}</EntityLink> : "—"}</dd><span>{item?.power ? `+${item.power}` : ""}</span></div>; })}
      </dl>
        <h3>Умения</h3>{Object.entries(hero.abilities ?? {}).length ? <ul className="dossier-list">{Object.entries(hero.abilities).map(([id, level]) =>
          <li key={id}><EntityLink kind="abilities" id={ABILITIES[id]?.name ?? id}>{ABILITIES[id]?.name ?? id}</EntityLink><span>{level}-й ур.</span></li>)}</ul> : <p>Умения пока не записаны.</p>}
      </section>
      <section className="dossier-achievements"><h3>Достижения</h3><dl className="dossier-facts">
        <dt>Победы</dt><dd>{hero.kills ?? 0}</dd><dt>Задания</dt><dd>{hero.quests ?? 0}</dd>
        <dt>Смерти</dt><dd>{hero.deaths}</dd><dt>Дуэли</dt><dd>{hero.arena_wins} / {hero.arena_battles}</dd>
        <dt>Страницы коллекции</dt><dd>{hero.collection_count}</dd>
      </dl><p className="dossier-aside">Канцелярия считает всё, даже если герой против.</p></section>
    </div>
    <section className="dossier-chronicle"><h3>Летопись</h3>
      {hero.chronicle?.length ? <ul>{hero.chronicle.map((entry, index) => <li key={`${entry.t}-${index}`}><time dateTime={new Date(entry.t).toISOString()}>{new Date(entry.t).toLocaleDateString("ru-RU")}</time><span>{entry.text}</span></li>)}</ul> : <p>Событий для летописи пока нет.</p>}
    </section>
    {hero.is_mine && <div className="dossier-sharing"><p>{shared ? "Профиль и последние записи летописи доступны по ссылке." : "Профиль виден только вам."}</p>
      <button type="button" disabled={busy} onClick={toggleSharing}>{shared ? "Закрыть доступ" : "Открыть доступ"}</button>
      {failed && <p role="alert">Не удалось изменить видимость профиля.</p>}</div>}
  </article>;
}
