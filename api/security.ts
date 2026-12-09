// Vercel Function: GET /api/security — security status for the admin page (Модерация → Безопасность).
// Admins only. Answers with checks (ok / warn / fail / unknown) and never with secret values:
// for variables it only says whether they are set.
import { withMonitoring } from "./_lib/monitoring.js";
import {
  authDb, GAME_SECRET, missingServerEnv, SERVICE_ROLE_KEY, serviceDb, SUPABASE_ANON_KEY, SUPABASE_URL, userDb,
} from "./_lib/env.js";

export type CheckStatus = "ok" | "warn" | "fail" | "unknown";
export type Check = { id: string; group: string; title: string; status: CheckStatus; detail: string };

// Functions a visitor without an account may call: read-only public pages (rating, newspaper, dossier).
export const ANON_FUNCTIONS = new Set([
  "can_read_hero_portrait", "hero_public_activity", "leaderboard", "leaderboard_stats", "newspaper_days",
  "newspaper_hero_mentions", "newspaper_issue", "public_hero_dossier", "public_hero_profiles",
]);
export const PUBLIC_BUCKETS = new Set(["newspaper-art"]);

export type DbStatus = {
  admins: number; moderators: number; game_secret_set: boolean; tables_without_rls: string[]; anon_functions: string[];
  open_server_rpcs: string[]; definer_without_search_path: string[]; public_buckets: string[];
};
export type SignupStatus = { version?: number; captcha?: boolean; serviceRole?: boolean; ready?: boolean };

const list = (items: string[]) => items.join(", ");

/** Turns raw facts into checks. Pure: tested in scripts/test-security.ts. */
export function buildChecks(input: {
  missingEnv: string[]; turnstileSiteKey: boolean; db: DbStatus | null; dbError: string | null; signup: SignupStatus | null;
}): Check[] {
  const checks: Check[] = [];
  const add = (group: string, id: string, title: string, status: CheckStatus, detail: string) => checks.push({ id, group, title, status, detail });
  const G1 = "Сервер (Vercel)", G2 = "База данных (Supabase)", G3 = "Регистрация";

  add(G1, "env", "Переменные сервера", input.missingEnv.length ? "fail" : "ok",
    input.missingEnv.length ? `Не заданы: ${list(input.missingEnv)}. API отвечает 503, пока их нет.` :
      "SUPABASE_URL, ключ anon, SUPABASE_SERVICE_ROLE_KEY и GAME_SERVER_SECRET заданы.");
  add(G1, "turnstile-site", "Публичный ключ капчи", input.turnstileSiteKey ? "ok" : "fail",
    input.turnstileSiteKey ? "VITE_TURNSTILE_SITE_KEY задан." : "VITE_TURNSTILE_SITE_KEY не задан: форма регистрации не покажет капчу, а сервер без неё никого не пустит.");

  const db = input.db;
  if (!db) add(G2, "db", "Проверка базы", "unknown", input.dbError ?? "Нет данных.");
  else {
    add(G2, "game-secret", "Секрет игрового сервера", db.game_secret_set ? "ok" : "fail",
      db.game_secret_set ? "Секрет в private.config есть и совпадает с GAME_SERVER_SECRET." : "Секрет в private.config короче 32 символов.");
    add(G2, "admins", "Администраторы", db.admins === 1 ? "ok" : db.admins === 0 ? "fail" : "warn",
      db.admins === 1 ? `Один администратор, модераторов: ${db.moderators}.` : db.admins === 0 ?
        "Администратора нет: назначь его SQL-запросом из docs/SECURITY.md." : `Администраторов: ${db.admins}. Проверь, что все они твои.`);
    add(G2, "rls", "RLS на всех таблицах", db.tables_without_rls.length ? "fail" : "ok",
      db.tables_without_rls.length ? `Без RLS: ${list(db.tables_without_rls)}.` : "Row level security включена на каждой таблице public.");
    add(G2, "server-rpcs", "Серверные RPC закрыты", db.open_server_rpcs.length ? "fail" : "ok",
      db.open_server_rpcs.length ? `Игроки или гости могут вызвать: ${list(db.open_server_rpcs)}.` : "Функции с p_secret доступны только service_role.");
    const extra = db.anon_functions.filter((name) => !ANON_FUNCTIONS.has(name));
    add(G2, "anon", "Функции для гостей", extra.length ? "warn" : "ok",
      extra.length ? `Гостям открыты лишние функции: ${list(extra)}. Если это намеренно, добавь их в список в api/security.ts.` :
        `Гостям открыто только публичное чтение (${db.anon_functions.length}).`);
    add(G2, "search-path", "search_path у security definer", db.definer_without_search_path.length ? "fail" : "ok",
      db.definer_without_search_path.length ? `Без фиксированного search_path: ${list(db.definer_without_search_path)}.` : "У всех функций search_path задан.");
    const buckets = db.public_buckets.filter((id) => !PUBLIC_BUCKETS.has(id));
    add(G2, "buckets", "Публичные хранилища", buckets.length ? "warn" : "ok",
      buckets.length ? `Неожиданно публичные: ${list(buckets)}.` : "Публичны только иллюстрации газеты.");
  }

  const s = input.signup;
  if (!s || s.version !== 2) add(G3, "signup", "Функция регистрации", "unknown",
    s ? "Задеплоена старая версия функции signup: она не умеет сообщать статус. Задеплой её заново." : "Функция signup не ответила.");
  else {
    add(G3, "turnstile-secret", "Секретный ключ капчи", s.captcha ? "ok" : "fail",
      s.captcha ? "TURNSTILE_SECRET_KEY задан, регистрация требует капчу." : "TURNSTILE_SECRET_KEY не задан: регистрация закрыта (503).");
    add(G3, "signup-service", "Ключ service role у регистрации", s.serviceRole ? "ok" : "fail",
      s.serviceRole ? "SUPABASE_SERVICE_ROLE_KEY доступен функции." : "SUPABASE_SERVICE_ROLE_KEY не доступен: регистрация закрыта (503).");
  }
  return checks;
}

async function fetchSignup(): Promise<SignupStatus | null> {
  try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/signup`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` }, signal: AbortSignal.timeout(5000),
    });
    return (await r.json().catch(() => ({}))) as SignupStatus;
  } catch { return null; }
}

async function handler(req: any, res: any) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "GET only" });
  // without the URL and the anon key nobody can be recognised as admin
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return res.status(503).json({ error: "Сервер не настроен: нет адреса Supabase или ключа anon" });
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token || token === "undefined") return res.status(401).json({ error: "Нужно войти" });
  const { data: auth } = await authDb.auth.getUser(token);
  if (!auth?.user) return res.status(401).json({ error: "Нужно войти" });
  const { data: role } = await userDb(token).rpc("site_role");
  if (role !== "admin") return res.status(403).json({ error: "Только для администратора" });

  let db: DbStatus | null = null, dbError: string | null = null;
  if (!SERVICE_ROLE_KEY || !GAME_SECRET) dbError = "Не проверено: серверу не хватает ключа service role или GAME_SERVER_SECRET.";
  else {
    const { data, error } = await serviceDb.rpc("security_status", { p_secret: GAME_SECRET });
    if (error) {
      console.error("security_status", error);
      dbError = error.code === "42501" ? "GAME_SERVER_SECRET не совпадает с секретом в базе." :
        error.code === "PGRST202" ? "Миграция 20261209120000_security_status.sql ещё не применена." : "База не ответила на проверку.";
    } else db = data as DbStatus;
  }
  const checks = buildChecks({
    missingEnv: missingServerEnv(), turnstileSiteKey: Boolean(process.env.VITE_TURNSTILE_SITE_KEY), db, dbError, signup: await fetchSignup(),
  });
  return res.json({ checkedAt: new Date().toISOString(), checks });
}

export default withMonitoring("security", handler);
