// withMonitoring: a crashing handler answers 500 instead of taking the function down; a normal one is untouched.
// Runs without SENTRY_DSN, so nothing is sent anywhere.
import { withMonitoring } from "../api/_lib/monitoring.js";

let failed = 0;
const check = (ok: boolean, what: string) => { if (!ok) { failed++; console.error("FAIL", what); } };
function fakeRes() {
  const r: any = { code: 200, body: undefined, headersSent: false };
  r.status = (c: number) => { r.code = c; return r; };
  r.json = (b: unknown) => { r.body = b; r.headersSent = true; return r; };
  return r;
}

const ok = fakeRes();
await withMonitoring("ok", (_q, s) => s.status(201).json({ fine: true }))({ method: "POST" }, ok);
check(ok.code === 201 && ok.body?.fine === true, "normal handler passes through");

const boom = fakeRes();
await withMonitoring("boom", async () => { throw new Error("boom"); })({ method: "POST", body: { action: "state" } }, boom);
check(boom.code === 500 && typeof boom.body?.error === "string", "crash becomes a 500 with an error message");

let rethrown = false;
const late = fakeRes();
try { await withMonitoring("late", async (_q, s) => { s.json({}); throw new Error("after send"); })({}, late); } catch { rethrown = true; }
check(rethrown, "a crash after the answer was sent is rethrown, not answered twice");

console.log(`monitoring: ${3 - failed} passed, ${failed} failed`);
if (failed) process.exit(1);
