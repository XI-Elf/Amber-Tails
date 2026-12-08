import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "./supabase";
import { archetypeById, classById } from "../api/_lib/classes";
import { raceTitle } from "../api/_lib/setting";
import { EntityLink } from "./EntityLink";
import { ABILITIES, SLOTS } from "../api/_lib/engine";
import { BILL_TYPES } from "../api/_lib/politics";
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
  description: string; portrait: string | null;
};

const races = new Set(["HUMAN", "ELF", "ORC", "GOBLIN", "DWARF", "HALFLING"]);
function activityText(entry: { kind: string; body: string }) {
  if (entry.kind !== "book") return entry.body;
  const match = /^Закон №(\d+) · ([A-Z_]+) · (\w+)$/.exec(entry.body);
  if (!match) return entry.body;
  const status = match[3] === "accepted" ? "принят" : match[3] === "rejected" ? "отклонён" : "на голосовании";
  return `Предложение №${match[1]}: ${BILL_TYPES[match[2]] ?? "решение города"} — ${status}.`;
}

export default function HeroDossier({ hero, permalink, signedIn }: { hero: PublicHero; permalink: boolean; signedIn: boolean }) {
  const [shared, setShared] = useState(hero.shared);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [description, setDescription] = useState(hero.description ?? "");
  const [portrait, setPortrait] = useState(hero.portrait);
  const [portraitUrl, setPortraitUrl] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState("");
  const [mentions, setMentions] = useState<{ day: string; body: string }[]>([]);
  const [activity, setActivity] = useState<{ id: string; kind: string; title: string; body: string; created_at: string; link: string }[]>([]);
  const [reporting, setReporting] = useState(false);
  const [reportMessage, setReportMessage] = useState("");

  useEffect(() => {
    let active = true;
    if (portrait) supabase.storage.from("hero-portraits").createSignedUrl(portrait, 120)
      .then(({ data }) => { if (active) setPortraitUrl(data?.signedUrl ?? null); });
    else setPortraitUrl(null);
    return () => { active = false; };
  }, [portrait]);
  useEffect(() => {
    let active = true;
    supabase.rpc("newspaper_hero_mentions", { p_id: hero.id }).then(({ data }) => {
      if (active) setMentions(data ?? []);
    });
    return () => { active = false; };
  }, [hero.id]);
  useEffect(() => {
    let active = true;
    supabase.rpc("hero_public_activity", { p_id: hero.id }).then(({ data }) => {
      if (active) setActivity(data ?? []);
    });
    return () => { active = false; };
  }, [hero.id]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setSaveMessage("");
    const file = new FormData(event.currentTarget).get("portrait");
    let path = portrait;
    try {
      if (file instanceof File && file.size) {
        if (file.size > 2 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type))
          throw new Error("Выберите JPG, PNG или WebP не больше 2 МБ.");
        const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
        path = `${hero.id}/portrait.${extension}`;
        const { error } = await supabase.storage.from("hero-portraits").upload(path, file, { contentType: file.type, upsert: true });
        if (error) throw error;
      }
      const { data, error } = await supabase.rpc("set_hero_profile", { p_description: description.trim(), p_portrait_path: path });
      if (error || !data) throw error ?? new Error("Герой не найден");
      if (portrait && portrait !== path) await supabase.storage.from("hero-portraits").remove([portrait]);
      setPortrait(path); setSaveMessage("Страница обновлена.");
      if (path) {
        const signed = await supabase.storage.from("hero-portraits").createSignedUrl(path, 120);
        setPortraitUrl(signed.data?.signedUrl ?? null);
      }
    } catch (error) { setSaveMessage(error instanceof Error ? error.message : "Не удалось сохранить страницу."); }
    finally { setBusy(false); }
  }

  async function removePortrait() {
    setBusy(true); setSaveMessage("");
    try {
      const { error } = await supabase.rpc("set_hero_profile", { p_description: description.trim(), p_portrait_path: null });
      if (error) throw error;
      if (portrait) await supabase.storage.from("hero-portraits").remove([portrait]);
      setPortrait(null); setSaveMessage("Иллюстрация удалена.");
    } catch { setSaveMessage("Не удалось убрать иллюстрацию."); }
    finally { setBusy(false); }
  }

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setReportMessage("");
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    const { error } = await supabase.rpc("report_content", { p_kind: "hero", p_id: hero.id, p_reason: reason });
    setReportMessage(error ? "Не удалось отправить жалобу." : "Жалоба передана модератору.");
    if (!error) setReporting(false);
  }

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
    <div className={`dossier-columns${hero.is_mine ? "" : " dossier-columns--public"}`}>
      <section className="dossier-overview">
        <figure className="dossier-portrait">{(portraitUrl || race) && <img src={portraitUrl || `/art/profile/${race?.toLowerCase()}-${hero.gender === "f" ? "f" : "m"}.webp`} alt={`Иллюстрация: ${hero.name}`} />}</figure>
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
      {hero.is_mine && <section className="dossier-equipment"><h3>Снаряжение</h3><dl className="dossier-facts">
        {SLOTS.map((slot, index) => { const item = hero.equipment?.find(piece => piece.slot === index); return <div key={slot} className="dossier-gear-row"><dt>{slot}</dt><dd>{item ? <EntityLink kind="artifacts" id={item.name}>{item.name}</EntityLink> : "—"}</dd><span>{item?.power ? `+${item.power}` : ""}</span></div>; })}
      </dl>
        <h3>Умения</h3>{Object.entries(hero.abilities ?? {}).length ? <ul className="dossier-list">{Object.entries(hero.abilities).map(([id, level]) =>
          <li key={id}><EntityLink kind="abilities" id={ABILITIES[id]?.name ?? id}>{ABILITIES[id]?.name ?? id}</EntityLink><span>{level}-й ур.</span></li>)}</ul> : <p>Умения пока не записаны.</p>}
      </section>}
      <section className="dossier-achievements"><h3>Достижения</h3><dl className="dossier-facts">
        <dt>Победы</dt><dd>{hero.kills ?? 0}</dd><dt>Задания</dt><dd>{hero.quests ?? 0}</dd>
        <dt>Смерти</dt><dd>{hero.deaths}</dd><dt>Дуэли</dt><dd>{hero.arena_wins} / {hero.arena_battles}</dd>
        <dt>Страницы коллекции</dt><dd>{hero.collection_count}</dd>
      </dl><p className="dossier-aside">Канцелярия считает всё, даже если герой против.</p></section>
    </div>
    {hero.description && !hero.is_mine && <section className="dossier-bio"><h3>О герое</h3><p className="lore-text">{hero.description}</p></section>}
    {hero.is_mine && <section className="dossier-bio"><h3>О герое</h3><form className="form" onSubmit={saveProfile}>
      <label>Описание<textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={2000} rows={4} /></label>
      <label>Своя иллюстрация (JPG, PNG или WebP, до 2 МБ)<input name="portrait" type="file" accept="image/jpeg,image/png,image/webp" /></label>
      <div className="seg"><button disabled={busy}>Сохранить страницу</button>{portrait && <button type="button" disabled={busy} onClick={removePortrait}>Убрать иллюстрацию</button>}</div>
      {saveMessage && <p role="status">{saveMessage}</p>}
    </form></section>}
    {mentions.length > 0 && <section className="dossier-mentions"><h3>В газете</h3><ul>{mentions.map((entry, index) =>
      <li key={`${entry.day}-${index}`}><a href={`#/tab/newspaper/${entry.day}`}>{new Date(`${entry.day}T12:00:00Z`).toLocaleDateString("ru-RU")}</a> — {entry.body}</li>)}</ul></section>}
    <section className="dossier-mentions"><h3>Публикации и упоминания</h3>{activity.length ? <ul>{activity.map(entry =>
      <li key={entry.id}><a href={entry.kind === "article" ? entry.link.replace(/^(#\/entry\/[^/]+\/)(.*)$/, (_, start: string, id: string) => start + encodeURIComponent(id)) : entry.link}>{entry.title}</a> · {new Date(entry.created_at).toLocaleDateString("ru-RU")}<p className="lore-text">{activityText(entry)}</p></li>)}</ul>
      : <p>Публичных записей пока нет.</p>}</section>
    {hero.is_mine && <section className="dossier-chronicle"><h3>Летопись</h3>
      {hero.chronicle?.length ? <ul>{hero.chronicle.map((entry, index) => <li key={`${entry.t}-${index}`}><time dateTime={new Date(entry.t).toISOString()}>{new Date(entry.t).toLocaleDateString("ru-RU")}</time><span>{entry.text}</span></li>)}</ul> : <p>Событий для летописи пока нет.</p>}
    </section>}
    {hero.is_mine && <div className="dossier-sharing"><p>{shared ? "Описание, иллюстрация и публичные события доступны по ссылке. Снаряжение, умения и личная летопись видны только вам." : "Профиль виден только вам."}</p>
      <button type="button" disabled={busy} onClick={toggleSharing}>{shared ? "Закрыть доступ" : "Открыть доступ"}</button>
      {failed && <p role="alert">Не удалось изменить видимость профиля.</p>}</div>}
    {!hero.is_mine && hero.shared && signedIn && <div className="dossier-report"><button type="button" onClick={() => setReporting(value => !value)}>Пожаловаться на страницу</button>
      {reporting && <form className="form" onSubmit={submitReport}><label>Причина жалобы<textarea name="reason" minLength={10} maxLength={500} required /></label><button>Отправить</button></form>}
      {reportMessage && <p role="status">{reportMessage}</p>}</div>}
  </article>;
}
