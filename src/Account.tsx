// Account settings: change password, delete account; and the "set a new password" form
// shown after the user follows a password-reset link.
import { useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { Chapter } from "./ui/Ornament";

function usePasswordForm(onDone?: () => void) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg(null);
    if (pw !== pw2) return setMsg({ ok: false, text: "Пароли не совпадают" });
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setMsg({ ok: false, text: /different from the old/i.test(error.message) ? "Новый пароль совпадает со старым" : error.message });
    setPw(""); setPw2(""); setMsg({ ok: true, text: "Пароль изменён." });
    onDone?.();
  }
  const fields = (
    <>
      <label>Новый пароль<input type="password" required minLength={6} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></label>
      <label>Ещё раз<input type="password" required minLength={6} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" /></label>
      {msg && <p className={msg.ok ? "ok" : "err"}>{msg.text}</p>}
    </>
  );
  return { submit, fields, busy };
}

export function NewPassword({ onDone }: { onDone: () => void }) {
  const f = usePasswordForm(onDone);
  return (
    <section className="card narrow recovery">
      <h2>Новый пароль</h2>
      <p className="muted">Вы перешли по ссылке для восстановления. Задайте новый пароль.</p>
      <form className="form" onSubmit={f.submit}>
        {f.fields}
        <button className="primary" disabled={f.busy}>Сохранить</button>
      </form>
    </section>
  );
}

export default function Account({ session }: { session: Session }) {
  const f = usePasswordForm();
  const [confirm, setConfirm] = useState("");
  const [delErr, setDelErr] = useState("");
  const [deleting, setDeleting] = useState(false);
  const email = session.user.email || "";

  async function del(e: React.FormEvent) {
    e.preventDefault(); setDelErr("");
    if (confirm.trim().toLowerCase() !== email.toLowerCase()) return setDelErr("Введите свой email, чтобы подтвердить");
    setDeleting(true);
    const { error } = await supabase.rpc("delete_my_account");
    setDeleting(false);
    if (error) return setDelErr(/function|schema cache/i.test(error.message) ? "Удаление пока не включено на сервере" : error.message);
    await supabase.auth.signOut();
  }

  return (
    <section className="card narrow">
      <Chapter num={10} kicker="Печать духа" title="Аккаунт" lead={<>Вы вошли как <b>{email}</b>.</>} />

      <h3>Сменить пароль</h3>
      <form className="form" onSubmit={f.submit}>
        {f.fields}
        <button className="primary" disabled={f.busy}>Сменить пароль</button>
      </form>

      <h3>Выйти на всех устройствах</h3>
      <button onClick={() => supabase.auth.signOut({ scope: "global" })}>Выйти везде</button>

      <h3 className="danger-title">Удалить аккаунт</h3>
      <p className="muted small">Герой, его дневник, карты и коллекция удаляются навсегда. Восстановить их будет нельзя.</p>
      <form className="form" onSubmit={del}>
        <label>Для подтверждения введите {email}<input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" /></label>
        {delErr && <p className="err">{delErr}</p>}
        <button className="danger" disabled={deleting || confirm.trim().toLowerCase() !== email.toLowerCase()}>{deleting ? "…" : "Удалить навсегда"}</button>
      </form>
    </section>
  );
}
