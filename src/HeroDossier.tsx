import { useState } from "react";
import { supabase } from "./supabase";
import { archetypeById, classById } from "../api/_lib/classes";
import { raceTitle } from "../api/_lib/setting";
import { EntityLink } from "./EntityLink";
import "./hero-dossier.css";

export type PublicHero = {
  id: string; name: string; level: number; race: string | null; gender: "m" | "f" | null;
  archetype: string | null; hero_class: string | null; hp: number | null; max_hp: number | null;
  kills: number | null; quests: number | null; is_mine: boolean; shared: boolean;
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
  const tone = heroClass?.id ?? archetype?.id ?? "UNSET";
  return <article className="hero-dossier" data-class={tone}>
    <header className="dossier-heading">
      <h2>{permalink ? hero.name : <EntityLink kind="profile" id={hero.id}>{hero.name}</EntityLink>}</h2>
      <div className="dossier-identity">
        {race && <EntityLink className="dossier-plaque dossier-race" kind="races" id={race}>{raceTitle(race, hero.gender ?? "m")}</EntityLink>}
        <span className="dossier-level"><b>{hero.level}</b><span>Уровень</span></span>
        {rank && <EntityLink className="dossier-plaque dossier-rank" kind="titles" id={rank.id}>{rank.name}</EntityLink>}
      </div>
    </header>

    <div className="dossier-stage">
      <dl className="dossier-score dossier-score--kills"><dt>Победы</dt><dd>{hero.kills ?? "—"}</dd></dl>
      <figure className="dossier-portrait">
        {race && <img className="dossier-figure" src={`/art/profile/${race.toLowerCase()}-${hero.gender === "f" ? "f" : "m"}.webp`} alt="" />}
        {heroClass && <EntityLink className="dossier-emblem" kind="titles" id={heroClass.id}>
          <img src={`/art/profile/${heroClass.id.toLowerCase()}.webp`} alt={heroClass.name} />
        </EntityLink>}
      </figure>
      <dl className="dossier-score dossier-score--quests"><dt>Задания</dt><dd>{hero.quests ?? "—"}</dd></dl>
      {hero.hp !== null && hero.max_hp !== null && hero.max_hp > 0 && <div className="dossier-health">
        <meter min={0} max={hero.max_hp} value={Math.max(0, Math.min(hero.hp, hero.max_hp))} aria-label="Здоровье" />
        <span>Здоровье · {hero.hp} / {hero.max_hp}</span>
      </div>}
    </div>
    {heroClass && archetype && <p className="dossier-archetype">
      Архетип · <EntityLink kind="titles" id={archetype.id}>{archetype.name}</EntityLink>
    </p>}
    {hero.is_mine && <div className="dossier-sharing">
      <p>{shared ? "Карточка доступна по ссылке." : "Карточка видна только вам."}</p>
      <button type="button" disabled={busy} onClick={toggleSharing}>{shared ? "Закрыть доступ" : "Открыть доступ"}</button>
      {failed && <p role="alert">Не удалось изменить видимость карточки.</p>}
    </div>}
  </article>;
}
