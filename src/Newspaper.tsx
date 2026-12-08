import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { EntityLink } from "./EntityLink";
import "./newspaper.css";

type Story = { id: number; occurred_at: string; source: "hero" | "world"; hero_id: string | null; hero_name: string | null; body: string; score: number };
type Day = { day: string; events: number };
const today = () => new Date().toISOString().slice(0, 10);
const validDay = (value?: string) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : today();

export default function Newspaper({ day: requested }: { day?: string }) {
  const day = validDay(requested);
  const [stories, setStories] = useState<Story[]>();
  const [days, setDays] = useState<Day[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    setStories(undefined); setError(false);
    Promise.all([supabase.rpc("newspaper_issue", { p_day: day }), supabase.rpc("newspaper_days")])
      .then(([issue, archive]) => {
        if (!active) return;
        if (issue.error || archive.error) { setError(true); return; }
        setStories(issue.data ?? []); setDays(archive.data ?? []);
      });
    return () => { active = false; };
  }, [day]);

  return <section className="card newspaper">
    <header className="newspaper-head"><p>Ежедневный листок Янтарного Уступа</p><h2>Амберская газета</h2>
      <time dateTime={day}>Выпуск за {new Date(`${day}T12:00:00Z`).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })}</time></header>
    <div className="newspaper-grid"><article>
      <h3>Главное за день</h3>
      {error ? <p role="alert">Редакция не смогла достать выпуск из шкафа.</p> : !stories ? <p role="status">Печатаем выпуск…</p>
        : stories.length ? <ol>{stories.map(story => <li key={story.id}>
          <span className="newspaper-source">{story.source === "world" ? "Мир" : "Герой"}</span>
          <p>{story.hero_id && story.hero_name ? <><EntityLink kind="profile" id={story.hero_id}>{story.hero_name}</EntityLink> · </> : null}{story.body}</p>
        </li>)}</ol> : <p>Сегодня значимых известий пока нет. Котёл уже потребовал оплату за пустую полосу.</p>}
      <p className="muted small">Редакция выбирает заметные события мира и героев с открытыми страницами. Текущий выпуск дополняется в течение дня; даты указаны по UTC.</p>
    </article><aside><h3>Архив выпусков</h3>
      <ul><li><a href="#/tab/newspaper">Сегодня</a></li>{days.map(item => <li key={item.day}>
        <a href={`#/tab/newspaper/${item.day}`}>{new Date(`${item.day}T12:00:00Z`).toLocaleDateString("ru-RU")}</a> <small>({item.events})</small>
      </li>)}</ul>
    </aside></div>
  </section>;
}
