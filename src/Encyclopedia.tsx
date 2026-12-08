import { useEffect, useState, type FormEvent } from "react";
import { RACE_INFO, raceTitle } from "../api/_lib/setting";
import { HERO_ARCHETYPES, HERO_CLASSES } from "../api/_lib/classes";
import { PERSONS, PLACES, professionName } from "../api/_lib/world";
import { EntityLink, type EntityRoute, type LoreKind } from "./EntityLink";
import HeroDossier, { type PublicHero } from "./HeroDossier";
import { LoreEntryBody, loadLore } from "./Lore";
import type { HeroState } from "../api/_lib/engine";
import { gameCall, supabase } from "./supabase";

export const titles = [...HERO_ARCHETYPES, ...HERO_CLASSES];
const noteColumns = "id,kind,subject,title,body,created_at";
type Note = { id: string; kind: string; subject: string; title: string; body: string; created_at: string };


export function EntityPage({ route, signedIn, onKnowledge }: {
  route: EntityRoute; signedIn: boolean; onKnowledge: () => void;
}) {
  const { kind, id } = route;
  if (kind === "hero" || kind === "profile") return <HeroProfile route={route} signedIn={signedIn} />;
  if (kind === "master") {
    const master = /^\d+$/.test(id) ? PERSONS[Number(id)] : undefined;
    if (!master) return <section className="card"><p>Мастер не найден.</p></section>;
    return <section className="card"><h2>{master.name[0]}</h2>
      <p>{professionName(master)} · <EntityLink kind="races" id={master.race}>{raceTitle(master.race, master.gender)}</EntityLink></p>
      <p>{PLACES[master.place].name}</p>
    </section>;
  }
  return <section className="card narrow wide">
    <button type="button" className="link" onClick={onKnowledge}>К разделу «Знания»</button>
    {kind === "community" ? <CommunityArticle id={id} /> : <>
      <OfficialArticle kind={kind} id={id} />
      <CommunityNotes kind={kind} subject={id} signedIn={signedIn} />
    </>}
  </section>;
}

function OfficialArticle({ kind, id }: { kind: LoreKind; id: string }) {
  const [entry, setEntry] = useState<Awaited<ReturnType<typeof loadLore>>[number] | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (kind === "races" || kind === "titles" || kind === "community") return;
    let active = true;
    loadLore(kind).then(rows => {
      if (active) setEntry(rows.find(row => row.name === id) ?? null);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [kind, id]);

  if (kind === "races") {
    const race = Object.prototype.hasOwnProperty.call(RACE_INFO, id) ? RACE_INFO[id] : undefined;
    return race ? <><h2>{race.many}</h2><p>{race.desc}</p>
      <dl><dt>Внешность</dt><dd>{race.look}</dd><dt>Культура</dt><dd>{race.culture}</dd>
        <dt>Где живут</dt><dd>{race.home}</dd><dt>Особенность</dt><dd>{race.quirk}</dd></dl></> : <p>Народ не найден.</p>;
  }
  if (kind === "titles") {
    const title = titles.find(row => row.id === id);
    return title ? <><h2>{title.name}</h2><p>{title.desc}</p></> : <p>Титул не найден.</p>;
  }
  if (failed) return <p role="alert">Не удалось загрузить раздел.</p>;
  if (entry === undefined) return <p role="status">Загружаем статью…</p>;
  return entry ? <><h2>{entry.name}</h2><LoreEntryBody kind={kind} entry={entry} /></>
    : <><h2>{id}</h2><p>Официального описания пока нет.</p></>;
}

function HeroProfile({ route, signedIn }: { route: EntityRoute; signedIn: boolean }) {
  const [profiles, setProfiles] = useState<PublicHero[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const args = route.kind === "profile" ? { p_id: route.id } : { p_name: route.id };
    setProfiles(undefined);
    setFailed(false);
    supabase.rpc("public_hero_profiles", args).then(async ({ data, error }) => {
      if (!active) return;
      if (!error) { setProfiles(data ?? []); return; }
      if (error.code !== "PGRST202" || !signedIn || route.kind !== "hero") { setFailed(true); return; }
      try {
        const { hero }: { hero: HeroState | null } = await gameCall("state");
        if (!active) return;
        setProfiles(hero?.name === route.id ? [{
          id: null, name: hero.name, level: hero.level, race: hero.race, gender: hero.gender,
          archetype: hero.archetype ?? null, hero_class: hero.heroClass ?? null, hp: hero.hp, max_hp: hero.maxHp,
          kills: hero.stats.kills, quests: hero.stats.quests, is_mine: false, shared: false,
        }] : []);
      } catch {
        if (active) setFailed(true);
      }
    });
    return () => { active = false; };
  }, [route, signedIn]);
  if (failed) return <section className="card"><p role="alert">Не удалось открыть страницу героя.</p></section>;
  if (!profiles) return <section className="card"><p role="status">Ищем героя…</p></section>;
  if (!profiles.length) return <section className="card"><p>Карточка недоступна. Если это ваш герой, войдите в игру.</p></section>;
  return <section className="dossier-list" aria-label="Карточки героев">
    {profiles.length > 1 && <p>В Уступе несколько героев с этим именем.</p>}
    {profiles.map(hero => <HeroDossier key={hero.id ?? hero.name} hero={hero} permalink={route.kind === "profile"} />)}
  </section>;
}

function CommunityArticle({ id }: { id: string }) {
  const [note, setNote] = useState<Note | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    supabase.from("encyclopedia_notes").select(noteColumns).eq("kind", "community").eq("id", id).maybeSingle()
      .then(({ data, error }) => { if (active) { setFailed(Boolean(error)); setNote(data); } });
    return () => { active = false; };
  }, [id]);
  if (failed) return <p role="alert">Не удалось загрузить запись.</p>;
  if (note === undefined) return <p role="status">Загружаем запись…</p>;
  return note ? <><h2>{note.title}</h2><p className="lore-text">{note.body}</p></> : <p>Запись не найдена.</p>;
}

export function CommunityNotes({ kind, subject, signedIn }: { kind: LoreKind; subject: string; signedIn: boolean }) {
  const [notes, setNotes] = useState<Note[]>();
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const standalone = kind === "community";
  const PAGE_SIZE = 20;

  useEffect(() => {
    let active = true;
    setFailed(false);
    supabase.from("encyclopedia_notes").select(noteColumns).eq("kind", kind).eq("subject", subject)
      .order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).then(({ data, error }) => {
        if (!active) return;
        if (error) { setFailed(true); return; }
        setNotes(data.slice(0, PAGE_SIZE));
        setMore(data.length > PAGE_SIZE);
      });
    return () => { active = false; };
  }, [kind, subject, page, refresh]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!signedIn || busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const title = String(fields.get("title") ?? "").trim();
    const body = String(fields.get("body") ?? "").trim();
    if (!body || (standalone && !title)) { setStatus("Заполните поля записи."); return; }
    setBusy(true);
    setStatus("");
    try {
      const { error } = await supabase.from("encyclopedia_notes").insert({ kind, subject, title, body });
      if (error) throw error;
      form.reset();
      setPage(0);
      setRefresh(value => value + 1);
      setStatus("Запись опубликована.");
    } catch {
      setStatus("Запись не удалось опубликовать. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="encyclopedia-notes">
    <h3>{standalone ? "Записи игроков" : "Дополнения игроков"}</h3>
    {failed ? <p role="alert">Записи сейчас недоступны.</p> : !notes ? <p role="status">Загружаем записи…</p> :
      notes.length ? <ul>{notes.map(note => <li key={note.id}>{standalone
        ? <EntityLink kind="community" id={note.id}>{note.title}</EntityLink>
        : <p className="lore-text">{note.body}</p>}</li>)}</ul> : <p>Записей пока нет.</p>}
    {(page > 0 || more) && <div className="seg">
      <button type="button" disabled={page === 0} onClick={() => setPage(value => value - 1)}>Назад</button>
      <button type="button" disabled={!more} onClick={() => setPage(value => value + 1)}>Дальше</button>
    </div>}
    {signedIn ? <form className="form" onSubmit={submit}>
      {standalone && <label>Название<input name="title" maxLength={100} required /></label>}
      <label>{standalone ? "Текст записи" : "Дополнение к статье"}<textarea name="body" rows={4} maxLength={2000} required /></label>
      <button type="submit" disabled={busy || failed}>{busy ? "Публикуем…" : "Опубликовать"}</button>
      {status && <p role="status">{status}</p>}
    </form> : <p className="muted">Войдите в игру, чтобы добавить запись.</p>}
  </section>;
}
