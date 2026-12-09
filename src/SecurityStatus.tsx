import { useEffect, useState } from "react";
import { supabase } from "./supabase";

type Check = { id: string; group: string; title: string; status: "ok" | "warn" | "fail" | "unknown"; detail: string };
const LABEL: Record<Check["status"], string> = { ok: "В порядке", warn: "Проверь", fail: "Проблема", unknown: "Неизвестно" };
const MARK: Record<Check["status"], string> = { ok: "✓", warn: "!", fail: "✕", unknown: "?" };

/** Admin-only section «Безопасность»: what /api/security found. Shows names and yes/no, never secret values. */
export default function SecurityStatus() {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [checkedAt, setCheckedAt] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true); setError("");
    try {
      const { data } = await supabase.auth.getSession();
      const r = await fetch("/api/security", { headers: data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {} });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Проверка недоступна");
      setChecks(d.checks ?? []); setCheckedAt(d.checkedAt ?? "");
    } catch (e) { setError(e instanceof Error ? e.message : "Проверка недоступна"); }
    setBusy(false);
  }
  useEffect(() => { void load(); }, []);

  const groups = [...new Set((checks ?? []).map(c => c.group))];
  const problems = (checks ?? []).filter(c => c.status !== "ok").length;
  return <section className="security-status" aria-labelledby="security-title"><h3 id="security-title">Безопасность</h3>
    <p className="muted">Ключи и секреты здесь не показываются: только задано или нет. Чек-лист с объяснениями лежит в docs/SECURITY.md.</p>
    {error && <p role="alert">{error}</p>}
    {checks && <p role="status">{problems ? `Требуют внимания: ${problems} из ${checks.length}.` : `Все ${checks.length} проверок в порядке.`}
      {checkedAt && <> Проверено {new Date(checkedAt).toLocaleString("ru-RU")}.</>}</p>}
    {groups.map(group => <section key={group}><h4>{group}</h4><ul className="security-checks">
      {checks!.filter(c => c.group === group).map(c => <li key={c.id} className={`security-${c.status}`}>
        <span className="security-mark" aria-hidden>{MARK[c.status]}</span>
        <span><strong>{c.title}</strong> · {LABEL[c.status]}<br /><small>{c.detail}</small></span>
      </li>)}</ul></section>)}
    <button disabled={busy} onClick={() => void load()}>{busy ? "Проверяю…" : "Проверить ещё раз"}</button>
  </section>;
}
