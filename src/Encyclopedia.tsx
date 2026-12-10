import { useEffect, useState, type FormEvent } from "react";
import { RACE_INFO, raceTitle } from "../api/_lib/setting";
import { HERO_ARCHETYPES, HERO_CLASSES } from "../api/_lib/classes";
import { PERSONS, PLACES, professionName } from "../api/_lib/world";
import { FACTIONS, factionPlaces } from "../api/_lib/factions";
import { EntityLink, LORE_LABELS, type EntityRoute, type LoreKind } from "./EntityLink";
import EncyclopediaLayout from "./EncyclopediaLayout";
import { RegionArticle } from "./RegionEncyclopedia";
import HeroDossier, { type PublicHero } from "./HeroDossier";
import { LoreEntryBody, loadLore } from "./Lore";
import { supabase } from "./supabase";

export const titles = [...HERO_ARCHETYPES, ...HERO_CLASSES];
const noteColumns = "id,kind,subject,title,body,created_at,moderation_status";
type Note = { id: string; kind: string; subject: string; title: string; body: string; created_at: string; moderation_status: string };


export function EntityPage({ route, signedIn }: {
  route: EntityRoute; signedIn: boolean;
}) {
  // the factions were playable races for a few hours on 3 Dec 2026: old links #/entry/races/ATTIC lead to the faction
  const kind = route.kind === "races" && !RACE_INFO[route.id] && FACTIONS[route.id] ? "factions" : route.kind;
  const { id } = route;
  if (kind === "hero" || kind === "profile") return <HeroProfile route={route} signedIn={signedIn} />;
  if (kind === "regions") return <EncyclopediaLayout section="regions">
    <p className="wiki-breadcrumb"><a href="#/tab/knowledge">Энциклопедия</a> › <a href="#/tab/knowledge/regions">Края и земли</a></p>
    <RegionArticle name={id} />
  </EncyclopediaLayout>;
  if (kind === "master") {
    const master = /^\d+$/.test(id) ? PERSONS[Number(id)] : undefined;
    return <EncyclopediaLayout><p className="wiki-breadcrumb"><a href="#/tab/knowledge">Энциклопедия</a> › Жители</p>
      {master ? <><h2>{master.name[0]}</h2><p className="wiki-subtitle">Мастер Янтарного Уступа</p>
        <aside className="wiki-infobox"><strong>{master.name[0]}</strong><dl>
          <dt>Занятие</dt><dd>{professionName(master)}</dd>
          <dt>Народ</dt><dd><EntityLink kind="races" id={master.race}>{raceTitle(master.race, master.gender)}</EntityLink></dd>
          <dt>Город</dt><dd>{PLACES[master.place].name}</dd>
        </dl></aside><h3>Сведения</h3><p>Мастер из {PLACES[master.place].name}. Канцелярия учла профессию, но подробности пока не приложила.</p></>
        : <p>Мастер не найден.</p>}
    </EncyclopediaLayout>;
  }
  return <EncyclopediaLayout section={kind}>
    <p className="wiki-breadcrumb"><a href="#/tab/knowledge">Энциклопедия</a> › <a href={`#/tab/knowledge/${kind}`}>{LORE_LABELS[kind]}</a></p>
    {kind === "community" ? <CommunityArticle id={id} /> : <>
      <OfficialArticle kind={kind} id={id} />
      {/* notes on a faction are stored as notes on a people with the same id: the notes table allows only the old kinds */}
      <CommunityNotes kind={kind === "factions" ? "races" : kind} subject={id} signedIn={signedIn} />
    </>}
  </EncyclopediaLayout>;
}

function OfficialArticle({ kind, id }: { kind: LoreKind; id: string }) {
  const [entry, setEntry] = useState<Awaited<ReturnType<typeof loadLore>>[number] | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (kind === "races" || kind === "factions" || kind === "titles" || kind === "community") return;
    let active = true;
    loadLore(kind).then(rows => {
      if (active) setEntry(rows.find(row => row.name === id) ?? null);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [kind, id]);

  if (kind === "races") {
    const race = Object.prototype.hasOwnProperty.call(RACE_INFO, id) ? RACE_INFO[id] : undefined;
    return race ? <><h2>{race.many}</h2><p className="wiki-subtitle">Народ Янтарного Уступа</p>
      <aside className="wiki-infobox wiki-infobox--race"><strong>{race.many}</strong>
        <img src={`/art/profile/${id.toLowerCase()}-m.webp`} alt={`${race.one[0]} — иллюстрация`} loading="lazy" />
        <dl><dt>Варианты</dt><dd>{race.one.join(" · ")}</dd><dt>Поселения</dt><dd>{race.home}</dd></dl></aside>
      <div className="wiki-lead"><img className="wiki-lead-art" src={`/art/profile/${id.toLowerCase()}-f.webp`} alt={race.one[1]} /><p>{race.desc}</p></div><h3>Внешность</h3><p>{race.look}</p>
      <h3>Культура и образ жизни</h3><p>{race.culture}</p>
      <h3>Где живут</h3><p>{race.home}</p>
      <h3>Особенность</h3><p>{race.quirk}</p>
      <h3>Иллюстрации</h3><div className="race-plates">
        <figure><img src={`/art/profile/${id.toLowerCase()}-m.webp`} alt={`${race.one[0]} — иллюстрация`} loading="lazy" /><figcaption>{race.one[0]}</figcaption></figure>
        <figure><img src={`/art/profile/${id.toLowerCase()}-f.webp`} alt={`${race.one[1]} — иллюстрация`} loading="lazy" /><figcaption>{race.one[1]}</figcaption></figure>
      </div></> : <p>Народ не найден.</p>;
  }
  if (kind === "factions") {
    const f = Object.prototype.hasOwnProperty.call(FACTIONS, id) ? FACTIONS[id] : undefined;
    if (!f) return <p>Фракция не найдена.</p>;
    const places = factionPlaces(id);
    return <><h2>{f.name}</h2><p className="wiki-subtitle">Фракция Янтарного Уступа · {f.many}</p>
      <aside className="wiki-infobox"><strong>{f.name}</strong><dl>
        <dt>Кто</dt><dd>{f.one.join(" · ")}</dd>
        <dt>Девиз</dt><dd>{f.tagline}</dd>
        <dt>Города</dt><dd>{places.length ? places.map(p => PLACES[p].name).join(", ") : "ни одного"}</dd>
      </dl></aside>
      <p>{f.desc}</p><h3>Внешность</h3><p>{f.look}</p>
      <h3>Уклад</h3><p>{f.culture}</p>
      <h3>Где живут</h3><p>{f.home}</p>
      {f.mobs && <><h3>Кого встретит герой</h3><ul className="wiki-link-list">{f.mobs.map(m =>
        <li key={m}><EntityLink kind="mobs" id={m}>{m}</EntityLink></li>)}</ul></>}
      <h3>Особенность</h3><p>{f.quirk}</p>
      <p className="muted small">Фракция — не народ: героем из неё не сыграть, Мастеров и доли среди жителей города у неё нет.</p></>;
  }
  if (kind === "titles") {
    const title = titles.find(row => row.id === id);
    return title ? <><h2>{title.name}</h2><p className="wiki-subtitle">Титул или путь героя</p>
      <aside className="wiki-infobox"><strong>{title.name}</strong><dl><dt>Раздел</dt><dd>Титулы и классы</dd></dl></aside>
      <h3>Описание</h3><p>{title.desc}</p></> : <p>Титул не найден.</p>;
  }
  if (failed) return <p role="alert">Не удалось загрузить раздел.</p>;
  if (entry === undefined) return <p role="status">Загружаем статью…</p>;
  return entry ? <><h2>{entry.name}</h2><p className="wiki-subtitle">{LORE_LABELS[kind]} · Янтарный Уступ</p>
    <aside className="wiki-infobox"><strong>{entry.name}</strong><dl>
      <dt>Раздел</dt><dd>{LORE_LABELS[kind]}</dd>
      {entry.type && <><dt>Тип</dt><dd>{entry.type}</dd></>}
      {Number(entry.level) > 0 && <><dt>Уровень</dt><dd>{entry.level}</dd></>}
      {entry.rarity && <><dt>Редкость</dt><dd>{entry.rarity}</dd></>}
    </dl></aside><h3>Сведения</h3><LoreEntryBody kind={kind} entry={entry} /></>
    : <><h2>{id}</h2><p>Официального описания пока нет.</p></>;
}

function HeroProfile({ route, signedIn }: { route: EntityRoute; signedIn: boolean }) {
  const [profiles, setProfiles] = useState<PublicHero[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    const args = route.kind === "profile" ? { p_id: route.id } : { p_name: route.id };
    supabase.rpc("public_hero_dossier", args).then(({ data, error }) => {
      if (!active) return;
      if (error) setFailed(true);
      else setProfiles(data ?? []);
    });
    return () => { active = false; };
  }, [route, signedIn]);
  if (failed) return <section className="card"><p role="alert">Не удалось открыть страницу героя.</p></section>;
  if (!profiles) return <section className="card"><p role="status">Ищем героя…</p></section>;
  if (!profiles.length) return <section className="card"><p>Карточка недоступна. Если это ваш герой, войдите в игру.</p></section>;
  return <section className="card narrow wide hero-profile-page">
    {profiles.length > 1 && <p>В Уступе несколько героев с этим именем.</p>}
    {profiles.map(hero => <HeroDossier key={hero.id} hero={hero} permalink={route.kind === "profile"} signedIn={signedIn} />)}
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
  return note ? <><h2>{note.title}</h2><p className="wiki-subtitle">Статья игрока · {new Date(note.created_at).toLocaleDateString("ru-RU")}</p>
    <h3>Текст статьи</h3>{note.moderation_status !== "published" && <p className="muted">Статья ожидает проверки модератором.</p>}<p className="lore-text">{note.body}</p>
    {note.moderation_status === "published" && <ReportNote id={note.id} />}</> : <p>Запись не найдена.</p>;
}

function ReportNote({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    const { error } = await supabase.rpc("report_content", { p_kind: "note", p_id: id, p_reason: reason });
    setStatus(error ? "Войдите в игру, чтобы отправить жалобу." : "Жалоба передана модератору.");
    if (!error) setOpen(false);
  }
  return <div className="note-report"><button type="button" onClick={() => setOpen(value => !value)}>Пожаловаться</button>
    {open && <form className="form" onSubmit={submit}><label>Причина<textarea name="reason" minLength={10} maxLength={500} required /></label><button>Отправить</button></form>}
    {status && <p role="status">{status}</p>}</div>;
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
      setStatus("Запись отправлена на проверку модератору.");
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
        : <p className="lore-text">{note.body}</p>}
        {note.moderation_status === "pending" ? <small>На проверке</small> : note.moderation_status === "published" && !standalone ? <ReportNote id={note.id} /> : null}</li>)}</ul> : <p>Записей пока нет.</p>}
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
