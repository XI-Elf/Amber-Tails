// Vercel Function: GET /api/world — public state of the shared world (cities, Masters' power, economy).
import { withMonitoring } from "./_lib/monitoring.js";
import { GAME_SECRET as SECRET, requireServerEnv, serviceDb as db } from "./_lib/env.js";
import { loadWorld } from "./_lib/worlddb.js";

// The world RPCs are closed to anon/authenticated (migration 0006): only the service role calls them.
async function handler(_req: any, res: any) {
  if (!requireServerEnv(res)) return;
  const { w } = await loadWorld(db, SECRET);
  res.setHeader("Cache-Control", "public, max-age=30, s-maxage=30");
  return res.json({ world: w });
}

export default withMonitoring("world", handler);
