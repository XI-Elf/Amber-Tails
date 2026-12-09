// Hero row I/O for api/game.ts. The journal and the diary (chronicle) live in public.hero_diary
// (migration 20261209130000); the hero JSON in public.heroes no longer carries them.
// - load: game_load2 returns the state plus both lists; they are put back into the state for the engine.
// - save: game_save2 stores the state without the lists and appends only the entries added during this request.
// Until the migration is applied (game_load2 missing) the old game_load / game_save are used unchanged.
// A hero still carrying the lists in its JSON (created by game_create or saved by an older deployment)
// is saved in "replace" mode, which rewrites its lists from the state.
import type { DiaryEntry, HeroState } from "./engine.js";

type Rpc = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: any; error: any }> };

export interface LoadedHero {
  row: { state: any; version: number; last_tick: string } | null;
  /** the entries present at load time: anything else in the lists afterwards is new */
  known: Set<DiaryEntry>;
  /** the diary table is in use */
  table: boolean;
  /** the lists came from the hero JSON and must replace the table rows on save */
  replace: boolean;
}

/** PostgREST: the function does not exist (migration not applied yet) */
const missingFunction = (e: any) => e?.code === "PGRST202" || e?.code === "42883";

export async function loadHero(db: Rpc, user: string, secret: string): Promise<{ hero?: LoadedHero; error?: unknown }> {
  const r2 = await db.rpc("game_load2", { p_user: user, p_secret: secret });
  if (r2.error && !missingFunction(r2.error)) return { error: r2.error };
  const table = !r2.error;
  const r = table ? r2 : await db.rpc("game_load", { p_user: user, p_secret: secret });
  if (r.error) return { error: r.error };
  const raw = r.data?.[0];
  if (!raw) return { hero: { row: null, known: new Set(), table, replace: false } };
  const state = raw.state ?? {};
  const inJson = Array.isArray(state.diary) || Array.isArray(state.chronicle);
  if (table && !inJson) {
    state.diary = Array.isArray(raw.journal) ? raw.journal : [];
    state.chronicle = Array.isArray(raw.chronicle) ? raw.chronicle : [];
  }
  const known = new Set<DiaryEntry>([...(state.diary ?? []), ...(state.chronicle ?? [])]);
  return { hero: { row: { state, version: raw.version, last_tick: raw.last_tick }, known, table, replace: table && inJson } };
}

export async function saveHero(db: Rpc, user: string, secret: string, loaded: LoadedHero, state: HeroState, lastTick: number):
  Promise<{ data: any; error: any }> {
  const base = { p_user: user, p_level: state.level, p_last_tick: new Date(lastTick).toISOString(), p_version: loaded.row!.version, p_secret: secret };
  if (!loaded.table) return db.rpc("game_save", { ...base, p_state: state });
  const { diary, chronicle, ...rest } = state;
  const fresh = (list: DiaryEntry[] | undefined) => (list ?? []).filter((e) => loaded.replace || !loaded.known.has(e));
  return db.rpc("game_save2", { ...base, p_state: rest, p_journal: fresh(diary), p_chronicle: fresh(chronicle), p_replace: loaded.replace });
}
