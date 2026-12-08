import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { EntityLink } from "./EntityLink";
import "./newspaper.css";

type Story = { id: number; occurred_at: string; source: "hero" | "world"; hero_id: string | null; hero_name: string | null; body: string; score: number };
type Issue = { day: string; events: number };
type Editorial = { headline: string; lead: string; image_path: string | null; image_caption: string; monochrome: boolean };
const dayFormat = (day: string, full = false) => new Date(`${day}T12:00:00Z`).toLocaleDateString("ru-RU", full
  ? { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }
  : { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function latestIssue(day: string) {
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return latestIssue(new Date().toISOString().slice(0, 10));
  while (date.getUTCDay() !== 3) date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function headline(story?: Story) {
  if (!story) return "ТИШИНА НА УСТУПЕ";
  if (story.source === "hero") return /уровень/i.test(story.body) ? "ГЕРОЙ ВЗЯЛ НОВУЮ ВЫСОТУ" : "ИМЯ ГЕРОЯ В ГАЗЕТЕ";
  if (/открыли|открыт|границы известного мира/i.test(story.body)) return "ОТКРЫТЫ НОВЫЕ ЗЕМЛИ";
  if (/легенда/i.test(story.body)) return "У ЗЕМЛИ ПОЯВИЛАСЬ ЛЕГЕНДА";
  if (/разрастается/i.test(story.body)) return "ГОРОД СНОВА РАСТЁТ";
  return "ВЕСТИ ЯНТАРНОГО УСТУПА";
}

function StoryText({ story }: { story: Story }) {
  return <>{story.hero_id && story.hero_name ? <><EntityLink kind="profile" id={story.hero_id}>{story.hero_name}</EntityLink> · </> : null}{story.body}</>;
}

function EditorialText({ text, stories }: { text: string; stories: Story[] }) {
  const heroes = new Map(stories.filter(s => s.hero_id && s.hero_name).map(s => [s.hero_name!, s.hero_id!]));
  if (!heroes.size) return <>{text}</>;
  const names = [...heroes.keys()].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`(${names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return <>{text.split(pattern).map((part, index) => heroes.has(part)
    ? <EntityLink key={index} kind="profile" id={heroes.get(part)!}>{part}</EntityLink>
    : <span key={index}>{part}</span>)}</>;
}

export default function Newspaper({ day: requested }: { day?: string }) {
  const today = new Date().toISOString().slice(0, 10);
  const current = latestIssue(today);
  const [issues, setIssues] = useState<Issue[]>();
  const day = requested && issues?.some(issue => issue.day === requested) ? requested : issues?.[0]?.day;
  const [stories, setStories] = useState<Story[]>();
  const [editorial, setEditorial] = useState<Editorial | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    supabase.rpc("newspaper_days").then(({ data, error }) => {
      if (!active) return;
      if (error) setError(true); else setIssues(data ?? []);
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!day) return;
    let active = true;
    setStories(undefined); setEditorial(null); setError(false);
    Promise.all([supabase.rpc("newspaper_issue", { p_day: day }),
      supabase.from("newspaper_editions").select("headline,lead,image_path,image_caption,monochrome").eq("day", day).eq("status", "published").maybeSingle()])
      .then(([{ data, error }, edition]) => {
      if (!active) return;
      if (error || edition.error) setError(true);
      else { setStories(data ?? []); setEditorial(edition.data); }
    });
    return () => { active = false; };
  }, [day]);

  const lead = stories?.[0];
  const next = new Date(`${current}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 7);
  const displayDay = day ?? next.toISOString().slice(0, 10);
  return <section className="card newspaper">
    <header className="newspaper-head">
      <div className="newspaper-topline"><span>Среда</span><span>Янтарный Уступ</span><span>{day ? `Выпуск ${dayFormat(day)}` : "Первый выпуск готовится"}</span></div>
      <div className="newspaper-masthead"><span className="newspaper-seal" aria-hidden="true">✦</span><h2>АМБЕРСКАЯ <em>ГАЗЕТА</em></h2><span className="newspaper-seal" aria-hidden="true">✦</span></div>
      <div className="newspaper-ribbon"><span>Еженедельная сводка</span><time dateTime={displayDay}>{dayFormat(displayDay, true)}</time><span>Цена: один слух</span></div>
    </header>
    <div className="newspaper-banner">{!day ? "Ожидаем первый номер" : day === issues?.[0]?.day ? "Свежий номер" : "Из архива редакции"} <span>◆</span> События недели в мире и среди героев</div>
    <div className="newspaper-layout"><main className="newspaper-main">
      <p className="newspaper-kicker">На первой полосе · {lead?.source === "hero" ? "герои" : "мир"}</p>
      <h3 className="newspaper-headline">{error ? "НАБОРНАЯ МАШИНА ЗАЕЛА" : !issues || (day && !stories) ? "ГОТОВИМ НОМЕР" : day ? editorial?.headline ?? headline(lead) : "ПЕРВЫЙ НОМЕР ВПЕРЕДИ"}</h3>
      {error ? <p role="alert">Редакция не смогла достать выпуск из шкафа.</p> : !issues || (day && !stories) ? <p role="status">Печатаем выпуск…</p>
        : !day ? <p>Газета начнёт выходить по средам после первой недели событий. Пустых номеров до появления игры в архиве нет.</p>
        : <><div className="newspaper-feature">
          <figure><img className={editorial?.monochrome ? "monochrome" : ""} src={editorial?.image_path
            ? editorial.image_path.startsWith("/") ? editorial.image_path : supabase.storage.from("newspaper-art").getPublicUrl(editorial.image_path).data.publicUrl
            : lead?.source === "hero" ? "/art/menu/hero.webp" : "/art/menu/world.webp"}
            alt={editorial?.image_caption || (lead?.source === "hero" ? "Иллюстрация героя" : "Иллюстрация Янтарного Уступа")} />
            <figcaption>{editorial?.image_caption || "Из иллюстрированного архива редакции"}</figcaption></figure>
          <div><p className="newspaper-byline">{lead ? (lead.source === "world" ? "Вести мира" : "Имена Уступа") : "Редакционная полоса"}</p>
            <p className="newspaper-lead">{editorial?.lead ? <EditorialText text={editorial.lead} stories={stories ?? []} /> : lead ? <StoryText story={lead} /> : "В этом номере значимых известий нет. Котёл уже потребовал оплату за пустую полосу."}</p></div>
        </div>
        {stories && stories.length > (editorial ? 0 : 1) && <section className="newspaper-briefs"><h4>В этом номере</h4><div className="newspaper-columns">{stories.slice(editorial ? 0 : 1).map(story => <article key={story.id}>
          <span className="newspaper-source">{story.source === "world" ? "В мире" : "Герои"}</span>
          <p><StoryText story={story} /></p>
        </article>)}</div></section>}</>}
    </main><aside className="newspaper-archive"><h3>Архив номеров</h3><p>Каждую среду редакция собирает важные события за прошедшую неделю.</p>
      <ul>{(issues ?? []).map(issue => <li key={issue.day} className={issue.day === day ? "selected" : ""}>
        <a href={`#/tab/newspaper/${issue.day}`} aria-current={issue.day === day ? "page" : undefined}>{dayFormat(issue.day)}</a><small>{issue.events} заметок</small>
      </li>)}</ul>
      <p className="newspaper-note">Неделя завершается в среду в 00:00 UTC. Более поздние события попадут в следующий номер. Публикуются только значимые события мира и героев с открытыми страницами.</p>
    </aside></div>
  </section>;
}
