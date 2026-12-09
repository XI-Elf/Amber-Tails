// Edge Function "signup": creates an email+password account that is confirmed
// immediately, so players can start without an email round-trip.
// Anti-bot: allowed origins only, honeypot field, per-IP and global rate limits
// (public.signup_rate) and a required Cloudflare Turnstile check.
// Fail closed: without SUPABASE_SERVICE_ROLE_KEY or TURNSTILE_SECRET_KEY the function creates no
// accounts and answers 503, so a lost secret can never silently switch the captcha off.
// GET answers which parts are configured (true/false only, no values) for the admin security page.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ??
  "https://amber-tails.vercel.app,http://localhost:5173,http://localhost:4173").split(",").map((s) => s.trim());
const TURNSTILE_SECRET = Deno.env.get("TURNSTILE_SECRET_KEY") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const MISSING = [
  ...(SUPABASE_URL ? [] : ["SUPABASE_URL"]),
  ...(SERVICE_ROLE_KEY ? [] : ["SUPABASE_SERVICE_ROLE_KEY"]),
  ...(TURNSTILE_SECRET ? [] : ["TURNSTILE_SECRET_KEY"]),
];
if (MISSING.length) console.error(`[config] signup is disabled, missing secrets: ${MISSING.join(", ")}`);

function cors(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    Vary: "Origin",
  };
}

// createClient throws on an empty URL; the handler refuses before the client is ever used.
const admin = createClient(SUPABASE_URL || "http://missing-supabase-url.invalid", SERVICE_ROLE_KEY || "missing", {
  auth: { persistSession: false },
});

async function turnstileOk(token: string, ip: string) {
  if (!TURNSTILE_SECRET || !token) return false;
  const form = new FormData();
  form.append("secret", TURNSTILE_SECRET);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  const j = await r.json().catch(() => ({}));
  return j.success === true;
}

Deno.serve(async (req) => {
  const h = cors(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...h, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method === "GET") return json({ version: 2, captcha: !!TURNSTILE_SECRET, serviceRole: !!SERVICE_ROLE_KEY, ready: !MISSING.length });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (MISSING.length) {
    console.error(`[config] signup refused, missing secrets: ${MISSING.join(", ")}`);
    return json({ error: "Регистрация временно закрыта: сервер не настроен", code: "server_not_configured" }, 503);
  }
  const origin = req.headers.get("origin");
  if (origin && !ORIGINS.includes(origin)) return json({ error: "Forbidden" }, 403);

  const raw = await req.text();
  if (raw.length > 4096) return json({ error: "Слишком большой запрос" }, 413);
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(raw || "{}"); } catch { return json({ error: "Некорректный запрос" }, 400); }

  // Honeypot: a hidden field real people never fill in.
  if (String(body.website ?? "") !== "") return json({ error: "Не удалось зарегистрироваться" }, 400);

  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: "Некорректный email" }, 400);
  if (password.length < 8 || password.length > 72) return json({ error: "Пароль: от 8 до 72 символов" }, 400);

  const ip = (req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "").trim();
  if (!(await turnstileOk(String(body.captcha ?? ""), ip))) return json({ error: "Пройди проверку «я не робот»" }, 400);

  const { data: allowed, error: rateErr } = await admin.rpc("signup_rate", { p_ip: ip || "?" });
  if (rateErr) { console.error("signup_rate", rateErr); return json({ error: "Ошибка сервера" }, 500); }
  if (!allowed) return json({ error: "Слишком много регистраций, попробуй через час" }, 429);

  const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) {
    const msg = /already/i.test(error.message) ? "Такой email уже зарегистрирован" : "Не удалось зарегистрироваться";
    if (!/already/i.test(error.message)) console.error("createUser", error);
    return json({ error: msg }, 400);
  }
  return json({ ok: true });
});
