// Arena persistence: one private row (supabase/migrations/0007_arena.sql), service_role only, optimistic locking.
import { emptyArena, type ArenaState } from "./arena.js";

type Rpc = { rpc: (fn: string, args?: any) => PromiseLike<{ data: any; error: any }> };
let cached: { w: ArenaState; version: number; at: number } | null = null;
const CACHE_MS = 30_000;

/** version -2: the table is not migrated yet (arena is off); -1: no row yet (created on the first save). */
export async function loadArena(db: Rpc, secret: string, now = Date.now(), fresh = false): Promise<{ w: ArenaState; version: number }> {
  if (!fresh && cached && now - cached.at < CACHE_MS) return cached;
  const { data, error } = await db.rpc("arena_load", { p_secret: secret });
  if (error) { cached = { w: emptyArena(), version: -2, at: now }; return cached; }
  const row = data?.[0];
  cached = row ? { w: row.state as ArenaState, version: row.version as number, at: now } : { w: emptyArena(), version: -1, at: now };
  return cached;
}

export async function saveArena(db: Rpc, secret: string, w: ArenaState, version: number, now = Date.now()): Promise<boolean> {
  const { data: ok, error } = await db.rpc("arena_save", { p_state: w, p_version: version, p_secret: secret });
  if (error || !ok) { cached = null; return false; }
  cached = { w, version: version === -1 ? 0 : version + 1, at: now };
  return true;
}
