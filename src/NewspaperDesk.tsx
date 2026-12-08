import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "./supabase";

type Candidate = { day: string; events: number };
type Story = { id: number; source: string; hero_name: string | null; body: string; occurred_at: string };
type Edition = { day: string; headline: string; lead: string; image_path: string | null; image_caption: string; monochrome: boolean; status: string };

function promptFor(day: string, events: Story[]) {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() - 7);
  return `Составь выпуск еженедельной «Амберской газеты» за ${date.toISOString().slice(0, 10)} — ${day}.
Работай в обычном чате. Используй только факты ниже; не придумывай результаты боёв, имена, цитаты и смерти.
Стиль игры: воздушные пираты, сатира, сюрреализм, утильбиопанк (жесть, хрящ, живые котлы) и ирония. Пиши по-русски.
Верни: 1) короткий газетный заголовок, 2) связную сводку недели на 2–4 абзаца,
3) описание одной иллюстрации к главной новости в книжной средневековой манере.
Иллюстрация цветная. Если главная новость о смерти или катастрофе — чёрно-белая.
Факты недели (только общедоступные события):
${events.map(e => `- [${e.source === "hero" ? "герой" : "мир"}; ${e.occurred_at}] ${e.hero_name ? e.hero_name + ": " : ""}${e.body}`).join("\n")}`;
}

export default function NewspaperDesk() {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [day, setDay] = useState("");
  const [events, setEvents] = useState<Story[]>([]);
  const [edition, setEdition] = useState<Edition | null>(null);
  const [headline, setHeadline] = useState("");
  const [lead, setLead] = useState("");
  const [caption, setCaption] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [mono, setMono] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    supabase.rpc("newspaper_candidates").then(({ data, error }) => {
      if (error) setMessage(error.message);
      else { setCandidates(data ?? []); setDay(data?.[0]?.day ?? ""); }
    });
  }, []);
  useEffect(() => {
    if (!day) return;
    let active = true;
    Promise.all([
      supabase.rpc("newspaper_issue", { p_day: day }),
      supabase.from("newspaper_editions").select("day,headline,lead,image_path,image_caption,monochrome,status").eq("day", day).maybeSingle(),
    ]).then(([stories, draft]) => {
      if (!active) return;
      if (stories.error || draft.error) { setMessage(stories.error?.message ?? draft.error?.message ?? "Ошибка загрузки"); return; }
      const item = draft.data as Edition | null;
      const facts = (stories.data ?? []) as Story[];
      setEvents(facts); setEdition(item);
      setHeadline(item?.headline ?? ""); setLead(item?.lead ?? "");
      setCaption(item?.image_caption ?? ""); setImage(item?.image_path ?? null);
      setMono(item?.monochrome ?? facts.some(e => /катастроф|погиб|смерт|умер|гибел/i.test(e.body)));
      setMessage("");
    });
    return () => { active = false; };
  }, [day]);

  async function copyPrompt() {
    try { await navigator.clipboard.writeText(promptFor(day, events)); setMessage("Факты и редакционное задание скопированы. Вставьте их в обычный чат ChatGPT."); }
    catch { setMessage("Не удалось скопировать текст. Выделите его вручную ниже."); }
  }
  async function upload(file: File) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 4 * 1024 * 1024) {
      setMessage("Нужен JPG, PNG или WebP до 4 МБ."); return;
    }
    setBusy(true);
    const ext = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
    const path = `${day}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from("newspaper-art").upload(path, file, { contentType: file.type });
    setBusy(false);
    if (error) setMessage(error.message); else { setImage(path); setMessage("Иллюстрация загружена. Сохраните черновик."); }
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    const { error } = await supabase.rpc("save_newspaper_edition", {
      p_day: day, p_headline: headline, p_lead: lead, p_image_path: image,
      p_image_caption: caption, p_monochrome: mono,
    });
    setBusy(false);
    if (error) setMessage(error.message); else { setEdition({ day, headline, lead, image_path: image, image_caption: caption, monochrome: mono, status: "draft" }); setMessage("Черновик сохранён."); }
  }
  async function publish() {
    if (!edition || edition.status !== "draft") return;
    setBusy(true); setMessage("");
    const { error } = await supabase.rpc("publish_newspaper_edition", { p_day: day });
    setBusy(false);
    if (error) setMessage(error.message);
    else { setEdition({ ...edition, status: "published" }); setMessage("Номер опубликован."); }
  }

  return <section className="newspaper-desk">
    <h3>Редакция газеты</h3>
    <p>Номер выходит в среду и подводит итоги семи завершённых дней. Архив показывает только опубликованные недели с событиями.</p>
    {message && <p role="status">{message}</p>}
    {!candidates.length ? <p>Пока нет закрытой недели с событиями.</p> : <>
      <label>Неделя <select value={day} onChange={e => setDay(e.target.value)}>
        {candidates.map(c => <option key={c.day} value={c.day}>{c.day} · {c.events} событий</option>)}
      </select></label>
      <p>Открытых событий для номера: {events.length}. Копируйте задание в обычный чат ChatGPT. Готовые текст и картинку перенесите сюда после проверки фактов.</p>
      <button type="button" onClick={copyPrompt}>Скопировать задание для ChatGPT</button>{" "}
      <a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">Открыть чат ChatGPT</a>
      <details><summary>Текст задания и факты недели</summary><textarea readOnly rows={14} value={promptFor(day, events)} aria-label="Задание для ChatGPT" /></details>
      <form className="form" onSubmit={save}>
        <label>Заголовок<input value={headline} onChange={e => setHeadline(e.target.value)} minLength={8} maxLength={140} required disabled={edition?.status === "published"} /></label>
        <label>Сводка недели<textarea value={lead} onChange={e => setLead(e.target.value)} minLength={40} maxLength={4000} required rows={8} disabled={edition?.status === "published"} /></label>
        <label>Иллюстрация из ChatGPT (JPG, PNG, WebP, до 4 МБ)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { const file = e.target.files?.[0]; if (file) void upload(file); }} disabled={busy || edition?.status === "published"} /></label>
        {image && <p>Загружена: {image}</p>}
        <label>Подпись к иллюстрации<input value={caption} onChange={e => setCaption(e.target.value)} maxLength={220} disabled={edition?.status === "published"} /></label>
        <label><input type="checkbox" checked={mono} onChange={e => setMono(e.target.checked)} disabled={edition?.status === "published"} /> Чёрно-белая печать (смерть или катастрофа)</label>
        {edition?.status !== "published" && <button disabled={busy || !events.length}>Сохранить черновик</button>}
      </form>
      {edition?.status === "draft" && <button type="button" disabled={busy} onClick={publish}>Опубликовать номер</button>}
      {edition?.status === "published" && <p>Выпуск опубликован: <a href={`#/tab/newspaper/${day}`}>открыть газету</a>.</p>}
    </>}
  </section>;
}
