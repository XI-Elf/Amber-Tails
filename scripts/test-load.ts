// Server load fixes (audit items 2–3): local JWT verification and the polling back-off.
import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import { resetJwksCache, verifyLocally } from "../api/_lib/jwt.js";
import { POLL_BACKOFF, pollRetryDelay } from "../src/polling.js";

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

if (failed) { console.error(`load: ${failed} failed`); process.exit(1); }
console.log("load: all checks passed");
