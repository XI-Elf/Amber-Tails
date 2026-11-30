// Vercel Function: GET /api/world — public state of the shared world (cities, Masters' power, economy).
import { createClient } from "@supabase/supabase-js";
import { loadWorld } from "./_lib/worlddb.js";

const URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL!;
const ANON = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY!;
const SECRET = process.env.GAME_SERVER_SECRET || "";
const db = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });

export default async function handler(_req: any, res: any) {
  const { w } = await loadWorld(db, SECRET);
  res.setHeader("Cache-Control", "public, max-age=30, s-maxage=30");
  return res.json({ world: w });
}
