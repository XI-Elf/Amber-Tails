// Server load fixes (audit items 2–3): local JWT verification and the polling back-off.
import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import { resetJwksCache, verifyLocally } from "../api/_lib/jwt.js";
import { POLL_BACKOFF, pollRetryDelay } from "../src/polling.js";
import { loadHero, saveHero } from "../api/_lib/herodb.js";

let failed = 0;
const check = (ok: boolean, what: string) => { if (!ok) { failed++; console.error("FAIL", what); } };
const URL = "https://example.supabase.co";
const now = 1_800_000_000;
const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const claims = (over: Record<string, unknown> = {}) => ({
  sub: "11111111-2222-3333-4444-555555555555", role: "authenticated", aud: "authenticated",
  iss: URL + "/auth/v1", exp: now + 600, email: "a@b.c", ...over,
});
function token(header: object, payload: object, signer: (data: Buffer) => Buffer) {
  const data = b64u(JSON.stringify(header)) + "." + b64u(JSON.stringify(payload));
  return data + "." + b64u(signer(Buffer.from(data)));
}

// ES256 with a JWKS
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "ES256" };
let jwksCalls = 0;
const fetcher = (async (u: string) => {
  jwksCalls++;
  check(u === URL + "/auth/v1/.well-known/jwks.json", "jwks url");
  return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
}) as unknown as typeof fetch;
const es = (p: object, kid = "k1") => token({ alg: "ES256", kid, typ: "JWT" }, p, (d) => sign("sha256", d, { key: privateKey, dsaEncoding: "ieee-p1363" }));

const ok = await verifyLocally(es(claims()), { url: URL, fetcher, nowSec: now });
check(ok?.id === claims().sub, "ES256 token verified locally");
await verifyLocally(es(claims()), { url: URL, fetcher, nowSec: now });
check(jwksCalls === 1, "JWKS is cached between requests");
check((await verifyLocally(es(claims({ exp: now - 120 })), { url: URL, fetcher, nowSec: now })) === null, "expired token rejected");
check((await verifyLocally(es(claims({ role: "anon" })), { url: URL, fetcher, nowSec: now })) === null, "anon key is not a user");
check((await verifyLocally(es(claims({ iss: "https://evil.example/auth/v1" })), { url: URL, fetcher, nowSec: now })) === null, "foreign issuer rejected");
const forged = es(claims()).split("."); forged[1] = b64u(JSON.stringify(claims({ sub: "someone-else" })));
check((await verifyLocally(forged.join("."), { url: URL, fetcher, nowSec: now })) === null, "tampered payload rejected");
check((await verifyLocally(es(claims(), "unknown"), { url: URL, fetcher, nowSec: now })) === undefined, "unknown kid → ask Supabase Auth");
check(jwksCalls === 2, "unknown kid refreshes the JWKS once");
resetJwksCache();
const down = (async () => new Response("", { status: 503 })) as unknown as typeof fetch;
check((await verifyLocally(es(claims()), { url: URL, fetcher: down, nowSec: now })) === undefined, "JWKS outage → ask Supabase Auth");

// legacy HS256
const secret = "super-secret-jwt-token-with-at-least-32-characters";
const hs = (p: object, s = secret) => token({ alg: "HS256", typ: "JWT" }, p, (d) => createHmac("sha256", s).update(d).digest());
check((await verifyLocally(hs(claims()), { url: URL, jwtSecret: secret, nowSec: now }))?.id === claims().sub, "HS256 with secret verified");
check((await verifyLocally(hs(claims(), "wrong-secret-wrong-secret-wrong-secret"), { url: URL, jwtSecret: secret, nowSec: now })) === null, "HS256 wrong signature rejected");
check((await verifyLocally(hs(claims()), { url: URL, nowSec: now })) === undefined, "HS256 without secret → ask Supabase Auth");
check((await verifyLocally(token({ alg: "none" }, claims(), () => Buffer.alloc(0)), { url: URL, nowSec: now })) === undefined, "alg none is never trusted locally");
check((await verifyLocally("garbage", { url: URL, nowSec: now })) === null, "malformed token rejected");

// polling back-off: 2 s, 5 s, 15 s, then stays at 15 s
check([1, 2, 3, 4, 10].map(pollRetryDelay).join() === "2000,5000,15000,15000,15000", "retry delays 2/5/15 s");
check(POLL_BACKOFF[POLL_BACKOFF.length - 1] === 15000, "retries never stop, they settle at 15 s");

// hero diary in its own table (api/_lib/herodb.ts)
{
  const calls: { fn: string; args: any }[] = [];
  const fakeDb = (answers: Record<string, { data: any; error: any }>) => ({
    rpc: async (fn: string, args: any) => { calls.push({ fn, args }); return answers[fn] ?? { data: null, error: { code: "PGRST202" } }; },
  });
  const e1 = { t: 1, kind: "fight", text: "старое" }, e2 = { t: 2, kind: "level", text: "уровень: 1 → 2" };
  // before the migration: old RPCs, the whole state is written as before
  const old = fakeDb({ game_load: { data: [{ state: { name: "Бран", diary: [e1], chronicle: [] }, version: 3, last_tick: "2026-12-09T12:00:00Z" }], error: null }, game_save: { data: true, error: null } });
  const a = (await loadHero(old, "u", "s")).hero!;
  check(!a.table && a.row!.state.diary.length === 1, "without the migration the old game_load is used");
  await saveHero(old, "u", "s", a, a.row!.state, 0);
  check(calls.at(-1)!.fn === "game_save" && calls.at(-1)!.args.p_state.diary.length === 1, "without the migration the old game_save keeps the lists");
  // after the migration: lists come from the table, only new entries are sent
  const v2 = fakeDb({ game_load2: { data: [{ state: { name: "Бран" }, version: 4, last_tick: "2026-12-09T12:00:00Z", journal: [e1], chronicle: [e2] }], error: null }, game_save2: { data: true, error: null } });
  const b = (await loadHero(v2, "u", "s")).hero!;
  check(b.table && !b.replace && b.row!.state.diary[0].text === "старое" && b.row!.state.chronicle.length === 1, "lists are put back into the state");
  const st = b.row!.state;
  const e3 = { t: 3, kind: "level", text: "уровень: 2 → 3" };
  st.diary.push(e3); st.chronicle.push(e3);
  await saveHero(v2, "u", "s", b, st, 0);
  const s2 = calls.at(-1)!;
  check(s2.fn === "game_save2" && !("diary" in s2.args.p_state) && !("chronicle" in s2.args.p_state), "the hero JSON is saved without the lists");
  check(s2.args.p_journal.length === 1 && s2.args.p_journal[0] === e3 && s2.args.p_chronicle.length === 1 && s2.args.p_replace === false, "only the new entries are appended");
  check(st.diary.length === 2, "the response still carries the lists for the client");
  // a hero that still has the lists inside its JSON is healed: the table is rewritten from them
  const legacy = fakeDb({ game_load2: { data: [{ state: { name: "Хлюп", diary: [e1], chronicle: [e2] }, version: 1, last_tick: "2026-12-09T12:00:00Z", journal: [], chronicle: [] }], error: null }, game_save2: { data: true, error: null } });
  const c = (await loadHero(legacy, "u", "s")).hero!;
  await saveHero(legacy, "u", "s", c, c.row!.state, 0);
  const s3 = calls.at(-1)!.args;
  check(c.replace && s3.p_replace === true && s3.p_journal.length === 1 && s3.p_chronicle.length === 1, "lists left in the JSON replace the table rows");
  const broken = fakeDb({ game_load2: { data: null, error: { code: "57014", message: "timeout" } } });
  check(!!(await loadHero(broken, "u", "s")).error, "a real database error is not mistaken for a missing migration");
}

if (failed) { console.error(`load: ${failed} failed`); process.exit(1); }
console.log("load: all checks passed");
