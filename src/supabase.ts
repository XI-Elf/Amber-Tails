import { createClient } from "@supabase/supabase-js";
// Public values (safe to ship to the browser). Override with VITE_* env vars.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "https://jxmkpocjihvasyubftlk.supabase.co";
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp4bWtwb2NqaWh2YXN5dWJmdGxrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4MTMzNzMsImV4cCI6MjExMTM4OTM3M30.EDt7Gwgh8w-Jr5stR9HfqMRlSOzbrHAXsxHscs0EZBQ";
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export async function signUp(email: string, password: string, captcha = "", website = "") {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify({ email, password, captcha, website }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Не удалось зарегистрироваться");
}

export async function gameCall(action: string, extra: Record<string, unknown> = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const r = await fetch("/api/game", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action, ...extra }),
  });
  const j = await r.json().catch(() => ({ error: "Сервер недоступен" }));
  if (!r.ok) throw new Error(j.error || "Ошибка сервера");
  return j;
}

export async function arenaCall(op: string, extra: Record<string, unknown> = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const r = await fetch("/api/arena", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ op, ...extra }),
  });
  const j = await r.json().catch(() => ({ error: "Сервер недоступен" }));
  if (!r.ok) throw new Error(j.error || "Ошибка сервера");
  return j;
}
