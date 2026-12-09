// Vercel Function: GET /api/world — public state of the shared world (cities, Masters' power, economy).
import { withMonitoring } from "./_lib/monitoring.js";
import { createClient } from "@supabase/supabase-js";
import { loadWorld } from "./_lib/worlddb.js";

const URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL!;
const ANON = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY!;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const SECRET = process.env.GAME_SERVER_SECRET || "";
// With the service role key the world RPCs can be closed to anon/authenticated (migration 0006).
const db = createClient(URL, SERVICE || ANON, { auth: { persistSession: false, autoRefreshToken: false } });

async function handler(_req: any, res: any) {
  const { w } = await loadWorld(db, SECRET);
  res.setHeader("Cache-Control", "public, max-age=30, s-maxage=30");
  return res.json({ world: w });
}

export default withMonitoring("world", handler);
