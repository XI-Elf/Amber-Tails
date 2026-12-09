// Server configuration for the Vercel functions in api/*.
// Every function needs all four values: without the service role key the RPCs would run with a
// player's or anonymous rights, and without GAME_SERVER_SECRET they refuse to work. Instead of
// half-working, a function with a missing value answers 503 and names the variable in the log.
// Values never leave the server; only the names of missing variables are logged.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
export const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || "";
export const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
export const GAME_SECRET = process.env.GAME_SERVER_SECRET || "";

/** Names of required server variables that are not set. */
export function missingServerEnv(): string[] {
  const missing: string[] = [];
  if (!SUPABASE_URL) missing.push("SUPABASE_URL (or VITE_SUPABASE_URL)");
  if (!SUPABASE_ANON_KEY) missing.push("SUPABASE_ANON_KEY (or VITE_SUPABASE_ANON_KEY)");
  if (!SERVICE_ROLE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!GAME_SECRET) missing.push("GAME_SERVER_SECRET");
  return missing;
}

const MISSING = missingServerEnv();
if (MISSING.length) console.error(`[config] Server is not configured, missing: ${MISSING.join(", ")}`);

// createClient throws on an empty URL at import time, which would hide the real cause behind a crash.
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const url = SUPABASE_URL || "http://missing-supabase-url.invalid";
/** Client for checking player tokens (auth.getUser). */
export const authDb: SupabaseClient = createClient(url, SUPABASE_ANON_KEY || "missing", opts);
/** Client with the service role: the only one allowed to call the game RPCs (migration 0006). */
export const serviceDb: SupabaseClient = createClient(url, SERVICE_ROLE_KEY || "missing", opts);
/** Client that acts with the rights of the given player token. */
export const userDb = (token: string): SupabaseClient =>
  createClient(url, SUPABASE_ANON_KEY || "missing", { ...opts, global: { headers: { Authorization: `Bearer ${token}` } } });

/**
 * Stops the request with 503 when the server is misconfigured. Returns true when the handler may go on.
 * The answer names no variables: the list is in the function log and on the admin «Безопасность» page.
 */
export function requireServerEnv(res: any): boolean {
  const missing = missingServerEnv();
  if (!missing.length) return true;
  console.error(`[config] Request refused, missing: ${missing.join(", ")}`);
  res.status(503).json({ error: "Сервер не настроен: администратору нужно проверить переменные окружения", code: "server_not_configured" });
  return false;
}
