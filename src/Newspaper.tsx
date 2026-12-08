import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { EntityLink } from "./EntityLink";
import "./newspaper.css";

type Story = { id: number; occurred_at: string; source: "hero" | "world"; hero_id: string | null; hero_name: string | null; body: string; score: number };
type Issue = { day: string; events: number };
const dayFormat = (day: string, full = false) => new Date(`${day}T12:00:00Z`).toLocaleDateString("ru-RU", full
  ? { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }
  : { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function latestIssue(day: string) {
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return latestIssue(new Date().toISOString().slice(0, 10));
  while (date.getUTCDay() !== 2 && date.getUTCDay() !== 5) date.setUTCDate(date.getUTCDate() - 1);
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

export default function Newspaper({ day: requested }: { day?: string }) {
  const today = new Date().toISOString().slice(0, 10);
  const current = latestIssue(today);
  const day = requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) && requested <= current && latestIssue(requested) === requested ? requested : current;
  const [stories, setStories] = useState<Story[]>();
  const [issues, setIssues] = useState<Issue[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    setStories(undefined); setError(false);
    Promise.all([supabase.rpc("newspaper_issue", { p_day: day }), supabase.rpc("newspaper_days")])
      .then(([issue, archive]) => {
        if (!active) return;
        if (issue.error || archive.error) { setError(true); return; }
        setStories(issue.data ?? []); setIssues(archive.data ?? []);
      });
    return () => { active = false; };
  }, [day]);

  const lead = stories?.[0];
  return <section className="card newspaper">
    <header className="newspaper-head">
      <div className="newspaper-topline"><span>Вторник · пятница</span><span>Янтарный Уступ</span><span>Выпуск {dayFormat(day)}</span></div>
      <div className="newspaper-masthead"><span className="newspaper-seal" aria-hidden="true">✦</span><h2>АМБЕРСКАЯ <em>ГАЗЕТА</em></h2><span className="newspaper-seal" aria-hidden="true">✦</span></div>
      <div className="newspaper-ribbon"><span>Издаётся дважды в неделю</span><time dateTime={day}>{dayFormat(day, true)}</time><span>Цена: один слух</span></div>
    </header>
    <div className="newspaper-banner">{day === current ? "Свежий номер" : "Из архива редакции"} <span>◆</span> Кратко о заметном в мире и среди героев</div>
    <div className="newspaper-layout"><main className="newspaper-main">
      <p className="newspaper-kicker">На первой полосе · {lead?.source === "hero" ? "герои" : "мир"}</p>
      <h3 className="newspaper-headline">{error ? "НАБОРНАЯ МАШИНА ЗАЕЛА" : !stories ? "ГОТОВИМ НОМЕР" : headline(lead)}</h3>
      {error ? <p role="alert">Редакция не смогла достать выпуск из шкафа.</p> : !stories ? <p role="status">Печатаем выпуск…</p>
        : <><div className="newspaper-feature">
          <figure><img src={lead?.source === "hero" ? "/art/menu/hero.webp" : "/art/menu/world.webp"} alt={lead?.source === "hero" ? "Иллюстрация героя" : "Иллюстрация Янтарного Уступа"} /><figcaption>Из иллюстрированного архива редакции</figcaption></figure>
          <div><p className="newspaper-byline">{lead ? (lead.source === "world" ? "Вести мира" : "Имена Уступа") : "Редакционная полоса"}</p>
            <p className="newspaper-lead">{lead ? <StoryText story={lead} /> : "В этом номере значимых известий нет. Котёл уже потребовал оплату за пустую полосу."}</p></div>
        </div>
        {stories.length > 1 && <section className="newspaper-briefs"><h4>В этом номере</h4><div className="newspaper-columns">{stories.slice(1).map(story => <article key={story.id}>
          <span className="newspaper-source">{story.source === "world" ? "В мире" : "Герои"}</span>
          <p><StoryText story={story} /></p>
        </article>)}</div></section>}</>}
    </main><aside className="newspaper-archive"><h3>Архив номеров</h3><p>Каждый вторник и пятницу редакция собирает события предыдущих дней.</p>
      <ul>{issues.map(issue => <li key={issue.day} className={issue.day === day ? "selected" : ""}>
        <a href={`#/tab/newspaper/${issue.day}`} aria-current={issue.day === day ? "page" : undefined}>{dayFormat(issue.day)}</a><small>{issue.events} заметок</small>
      </li>)}</ul>
      <p className="newspaper-note">Выпуск закрывается в 00:00 UTC. Более поздние события попадут в следующий номер. Публикуются только значимые события мира и героев с открытыми страницами.</p>
    </aside></div>
  </section>;
}
