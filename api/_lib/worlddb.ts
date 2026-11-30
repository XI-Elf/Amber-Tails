// Shared world persistence (stage 2): load the world row, catch it up hour by hour, apply heroes' outboxes.
// Used by api/game.ts and api/world.ts. See supabase/migrations/0005_world.sql.
import { applyWorldAction, initialWorld, setWorld, syncWorld, type WorldState } from "./world.js";

type Rpc = { rpc: (fn: string, args?: any) => PromiseLike<{ data: any; error: any }> };
let cached: { w: WorldState; version: number; at: number } | null = null;
const CACHE_MS = 30_000;

/** Load the world (cached per function instance for 30 s), sync elapsed hours, make it current for the engine. */
export async function loadWorld(db: Rpc, secret: string, now = Date.now(), fresh = false): Promise<{ w: WorldState; version: number }> {
  if (!fresh && cached && now - cached.at < CACHE_MS) { setWorld(cached.w); return cached; }
  const { data, error } = await db.rpc("world_load");
  let row = !error ? data?.[0] : null;
  if (error) { // table not migrated yet: run on the static initial world
    const w = cached?.w ?? initialWorld(now);
    setWorld(w); return { w, version: -2 };
  }
  if (!row) {
    const w = initialWorld(now);
    await db.rpc("world_save", { p_state: w, p_version: -1, p_secret: secret });
    const again = await db.rpc("world_load");
    row = again.data?.[0] ?? { state: w, version: 0 };
  }
  const w = row.state as WorldState;
  setWorld(w);
  let version = row.version as number;
  if (syncWorld(w, now) && secret) {
    const { data: ok } = await db.rpc("world_save", { p_state: w, p_version: version, p_secret: secret });
    if (ok) version += 1; else return loadWorld(db, secret, now, true);
  }
  cached = { w, version, at: now };
  return cached;
}

/** Apply actions from a hero's outbox to the shared world with optimistic locking (3 tries). */
export async function flushWorldActions(db: Rpc, secret: string, actions: any[] | undefined, now = Date.now()) {
  if (!actions?.length) return;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { w, version } = await loadWorld(db, secret, now, attempt > 0);
    if (version < 0) return; // not migrated
    for (const a of actions) applyWorldAction(w, a, now);
    const { data: ok } = await db.rpc("world_save", { p_state: w, p_version: version, p_secret: secret });
    if (ok) { cached = { w, version: version + 1, at: now }; return; }
  }
}
