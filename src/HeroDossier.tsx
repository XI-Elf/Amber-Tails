import { useState } from "react";
import { supabase } from "./supabase";
import { archetypeById, classById } from "../api/_lib/classes";
import { raceTitle } from "../api/_lib/setting";
import { EntityLink, entityHref } from "./EntityLink";
import "./hero-dossier.css";

export type PublicHero = {
  id: string | null; name: string; level: number; race: string | null; gender: "m" | "f" | null;
  archetype: string | null; hero_class: string | null; hp: number | null; max_hp: number | null;
  kills: number | null; quests: number | null; is_mine: boolean; shared: boolean;
};

const races = new Set(["HUMAN", "ELF", "ORC", "GOBLIN", "DWARF", "HALFLING"]);

function portraitSource(race: string | null, gender: "m" | "f" | null) {
  return race && races.has(race) ? `/art/profile/${race.toLowerCase()}-${gender === "f" ? "f" : "m"}.webp` : null;
}

function PortraitFrame() {
  return <svg className="dossier-frame" viewBox="0 0 240 280" preserveAspectRatio="none" aria-hidden="true">
    <path d="M120 8C78 8 45 25 27 49L17 54V132L10 145L25 157C34 172 38 198 47 226L67 244L120 273L173 244L193 226C202 198 206 172 215 157L230 145L223 132V54L213 49C195 25 162 8 120 8Z" />
  </svg>;
}

export function HeroMiniature({ name, race, gender, heroClass, level }: {
  name: string; race: string; gender: "m" | "f"; heroClass?: string | null; level: number;
}) {
  const source = portraitSource(race, gender);
  const rank = classById(heroClass);
  return <a className="dossier-mini" href={entityHref("hero", name)} aria-label={`Открыть карточку: ${name}`}>
    <PortraitFrame />
    {source ? <img className="dossier-mini-portrait" src={source} alt="" /> : <span>{name.slice(0, 1).toUpperCase()}</span>}
    <b className="dossier-mini-level" aria-hidden="true">{level}</b>
    {rank && <img className="dossier-mini-emblem" src={`/art/profile/${rank.id.toLowerCase()}.webp`} alt="" />}
  </a>;
}

function Score({ label, value }: { label: string; value: number | null }) {
  return <dl className="dossier-score"><dt>{label}</dt><dd>{value ?? "—"}</dd></dl>;
}

function HealthRibbon({ hp, max }: { hp: number; max: number }) {
  const value = Math.max(0, Math.min(hp, max));
  const curve = "M12 12Q120 61 228 12";
  return <div className="dossier-health" role="meter" aria-label="Здоровье" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
    <svg viewBox="0 0 240 52" aria-hidden="true">
      <path className="dossier-health-edge" d={curve} />
      <path className="dossier-health-track" d={curve} />
      <path className="dossier-health-fill" d={curve} pathLength="100" strokeDasharray={`${100 * value / max} 100`} />
    </svg>
    <b>{hp} / {max}</b>
  </div>;
}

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
  const source = portraitSource(race, hero.gender);
  const tone = heroClass?.id ?? archetype?.id ?? "UNSET";
  return <article className="hero-dossier" data-class={tone}>
    <header className="dossier-heading">
      <h2>{permalink || !hero.id ? hero.name : <EntityLink kind="profile" id={hero.id}>{hero.name}</EntityLink>}</h2>
      <div className="dossier-identity">
        {race && <EntityLink className="dossier-plaque dossier-race" kind="races" id={race}>{raceTitle(race, hero.gender ?? "m")}</EntityLink>}
        <span className="dossier-level"><b>{hero.level}</b><span>Уровень</span></span>
        {rank && <EntityLink className="dossier-plaque dossier-rank" kind="titles" id={rank.id}>{rank.name}</EntityLink>}
      </div>
    </header>

    <div className="dossier-stage">
      <figure className="dossier-portrait">
        <PortraitFrame />
        {source && <img className="dossier-figure" src={source} alt="" />}
        {heroClass && <EntityLink className="dossier-emblem" kind="titles" id={heroClass.id}>
          <img src={`/art/profile/${heroClass.id.toLowerCase()}.webp`} alt={heroClass.name} />
        </EntityLink>}
        {hero.hp !== null && hero.max_hp !== null && hero.max_hp > 0 && <HealthRibbon hp={hero.hp} max={hero.max_hp} />}
      </figure>
      <Score label="Победы" value={hero.kills} />
      <Score label="Задания" value={hero.quests} />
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
