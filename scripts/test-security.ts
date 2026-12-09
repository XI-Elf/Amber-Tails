// Security: run with `npm test`. Plain assertions, no framework.
// Covers the server's fail-fast on missing variables and the admin «Безопасность» checks.
import { buildChecks, type DbStatus } from "../api/security.js";
import { missingServerEnv, requireServerEnv } from "../api/_lib/env.js";
import game from "../api/game.js";
import world from "../api/world.js";
import arena from "../api/arena.js";
import influence from "../api/influence.js";

let failed = 0, passed = 0;
function check(name: string, ok: boolean, info = "") {
  if (ok) passed++; else { failed++; console.error(`✗ ${name} ${info}`); }
}

// fail fast: the test process has no server variables, so every API handler must refuse with 503
const missing = missingServerEnv();
check("all four variables reported missing", missing.length === 4 && missing.some(m => m.startsWith("SUPABASE_SERVICE_ROLE_KEY")) && missing.includes("GAME_SERVER_SECRET"), missing.join("; "));
let status = 0, body: any = null;
const res = { status(code: number) { status = code; return this; }, json(v: unknown) { body = v; return this; }, setHeader() {} };
const origError = console.error; console.error = () => {};
const go = requireServerEnv(res);
check("requireServerEnv stops the request", go === false && status === 503 && body?.code === "server_not_configured");
check("503 answer names no variables", !JSON.stringify(body).includes("SERVICE_ROLE") && !JSON.stringify(body).includes("SECRET"));
const handlers: [string, (req: any, res: any) => Promise<unknown>, string][] = [["game", game, "POST"], ["world", world, "GET"], ["arena", arena, "POST"], ["influence", influence, "GET"]];
for (const [name, handler, method] of handlers) {
  status = 0; body = null;
  await handler({ method, headers: { authorization: "Bearer x" }, query: {}, body: "{}" }, res);
  check(`/api/${name} answers 503 without server variables`, status === 503 && body?.code === "server_not_configured", `${status} ${JSON.stringify(body)}`);
}
console.error = origError;

const goodDb: DbStatus = {
  admins: 1, moderators: 2, game_secret_set: true, tables_without_rls: [], open_server_rpcs: [], definer_without_search_path: [],
  anon_functions: ["leaderboard", "newspaper_issue"], public_buckets: ["newspaper-art"],
};
const good = buildChecks({ missingEnv: [], turnstileSiteKey: true, db: goodDb, dbError: null, signup: { version: 2, captcha: true, serviceRole: true, ready: true } });
check("healthy setup: every check ok", good.length === 11 && good.every(c => c.status === "ok"), JSON.stringify(good.filter(c => c.status !== "ok")));

const bad = buildChecks({
  missingEnv: ["GAME_SERVER_SECRET"], turnstileSiteKey: false,
  db: { ...goodDb, admins: 0, tables_without_rls: ["heroes"], open_server_rpcs: ["game_load"], anon_functions: ["leaderboard", "game_save"], public_buckets: ["hero-portraits"] },
  dbError: null, signup: { version: 2, captcha: false, serviceRole: true, ready: false },
});
const by = (id: string) => bad.find(c => c.id === id)?.status;
check("missing env fails", by("env") === "fail");
check("missing site key fails", by("turnstile-site") === "fail");
check("no admin fails", by("admins") === "fail");
check("table without RLS fails", by("rls") === "fail");
check("open server RPC fails", by("server-rpcs") === "fail");
check("unexpected anon function warns", by("anon") === "warn" && bad.find(c => c.id === "anon")!.detail.includes("game_save"));
check("unexpected public bucket warns", by("buckets") === "warn");
check("missing captcha secret fails", by("turnstile-secret") === "fail");
check("two admins warn", buildChecks({ missingEnv: [], turnstileSiteKey: true, db: { ...goodDb, admins: 2 }, dbError: null, signup: null })
  .find(c => c.id === "admins")?.status === "warn");

const unknown = buildChecks({ missingEnv: [], turnstileSiteKey: true, db: null, dbError: "Миграция не применена", signup: {} });
check("db error is unknown, not ok", unknown.find(c => c.id === "db")?.status === "unknown");
check("old signup function is unknown", unknown.find(c => c.id === "signup")?.status === "unknown");
check("checks never carry secret values", !JSON.stringify(good).match(/eyJ[A-Za-z0-9_-]{10,}/));

console.log(`security: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
