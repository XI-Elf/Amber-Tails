import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "./supabase";
import { EntityLink } from "./EntityLink";
import NewspaperDesk from "./NewspaperDesk";
import SecurityStatus from "./SecurityStatus";

type Note = { id: string; kind: string; subject: string; title: string; body: string; created_at: string; moderation_status: string };
type Report = { id: string; target_kind: "hero" | "note"; target_id: string; reason: string; created_at: string };
type Moderator = { email: string; granted_at: string };

export default function Moderation({ role }: { role: string }) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [moderators, setModerators] = useState<Moderator[]>([]);
  const [message, setMessage] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (role !== "admin" && role !== "moderator") return;
    supabase.from("encyclopedia_notes").select("id,kind,subject,title,body,created_at,moderation_status")
      .eq("moderation_status", "pending").order("created_at", { ascending: true }).limit(50)
      .then(({ data, error }) => { if (error) setMessage("Не удалось загрузить статьи."); else setNotes(data ?? []); });
    supabase.from("content_reports").select("id,target_kind,target_id,reason,created_at")
      .eq("status", "open").order("created_at", { ascending: true }).limit(50)
      .then(({ data, error }) => { if (error) setMessage("Не удалось загрузить жалобы."); else setReports(data ?? []); });
    if (role === "admin") supabase.rpc("list_moderators")
      .then(({ data }) => setModerators(data ?? []));
  }, [role, refresh]);

  async function action(kind: string, id: string, operation: string) {
    setBusy(true); setMessage("");
    const { error } = await supabase.rpc("moderate_content", { p_kind: kind, p_id: id, p_action: operation });
    setBusy(false);
    setMessage(error ? `Не удалось выполнить действие: ${error.message}` : "Решение сохранено.");
    if (!error) setRefresh(value => value + 1);
  }

  async function changeRole(email: string, enabled: boolean) {
    setBusy(true); setMessage("");
    const { error } = await supabase.rpc("manage_moderator", { p_email: email, p_enabled: enabled });
    setBusy(false);
    setMessage(error ? `Права не изменены: ${error.message}` : enabled ? "Модератор назначен." : "Права модератора сняты.");
    if (!error) setRefresh(value => value + 1);
  }

  if (role !== "admin" && role !== "moderator") return <section className="card"><p>Доступен только модераторам.</p></section>;
  return <section className="card narrow wide moderation"><h2>Модерация</h2>
    <p>Редакция проверяет новые статьи и жалобы. Печати по-прежнему настоящие, насколько это известно печатям.</p>
    {message && <p role="status">{message}</p>}
    {role === "admin" && <SecurityStatus />}
    <NewspaperDesk />
    {role === "admin" && <section><h3>Права модераторов</h3>
      <form className="form" onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault(); const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
        void changeRole(email, true); event.currentTarget.reset();
      }}><label>Почта существующего аккаунта<input type="email" name="email" required /></label>
        <button disabled={busy}>Выдать права модератора</button></form>
      <ul>{moderators.map(mod => <li key={mod.email}>{mod.email} <button disabled={busy} onClick={() => changeRole(mod.email, false)}>Снять права</button></li>)}</ul>
    </section>}
    <section><h3>Статьи на проверке ({notes.length})</h3>{notes.length ? <ul>{notes.map(note => <li key={note.id}>
      <strong>{note.title || note.subject}</strong> · {note.kind}<p className="lore-text">{note.body}</p>
      <button disabled={busy} onClick={() => action("note", note.id, "publish")}>Опубликовать</button>{" "}
      <button disabled={busy} onClick={() => action("note", note.id, "reject")}>Отклонить</button>
    </li>)}</ul> : <p>Статей на проверке нет.</p>}</section>
    <section><h3>Жалобы ({reports.length})</h3>{reports.length ? <ul>{reports.map(report => <li key={report.id}>
      <p>{report.target_kind === "hero" ? <EntityLink kind="profile" id={report.target_id}>Страница героя</EntityLink> : "Запись игрока"} · {report.reason}</p>
      {report.target_kind === "hero" ? <><button disabled={busy} onClick={() => action("hero", report.target_id, "hide")}>Скрыть оформление профиля</button>{" "}
        <button disabled={busy} onClick={() => action("hero", report.target_id, "restore")}>Восстановить оформление</button>{" "}</> :
        <><button disabled={busy} onClick={() => action("note", report.target_id, "reject")}>Снять запись</button>{" "}</>}
      <button disabled={busy} onClick={() => action("report", report.id, "close")}>Закрыть жалобу</button>
    </li>)}</ul> : <p>Открытых жалоб нет.</p>}</section>
  </section>;
}
