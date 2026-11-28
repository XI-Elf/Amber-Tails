// Vercel Function: GET /api/world — public state of the shared world (cities, Masters, power).
// Stage 1: the world is static (initial state); stage 2 loads it from the database.
import { initialWorld } from "./_lib/world.js";

export default async function handler(_req: any, res: any) {
  res.setHeader("Cache-Control", "public, max-age=60, s-maxage=60");
  return res.json({ world: initialWorld(Date.now()) });
}
