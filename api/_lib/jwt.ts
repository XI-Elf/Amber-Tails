// Local verification of Supabase access tokens, so most requests skip the network call to Auth.
// - Asymmetric signing keys (ES256 / RS256 / EdDSA): public keys from the project's JWKS, cached for 10 minutes.
// - Legacy HS256: verified with SUPABASE_JWT_SECRET when it is set.
// Anything else (unknown alg, missing key, no secret) falls back to auth.getUser(), the old behaviour.
// Trade-off: a token is trusted until it expires (Supabase default 1 h), even after sign-out.
import { createHmac, createPublicKey, timingSafeEqual, verify as cryptoVerify, type KeyObject } from "node:crypto";

export interface VerifiedUser { id: string; email?: string }
type Jwk = { kid?: string; kty: string; alg?: string; [k: string]: unknown };

const JWKS_TTL = 10 * 60_000;
const LEEWAY_SEC = 30;
let jwksCache: { url: string; at: number; keys: Map<string, KeyObject> } | null = null;
let jwksInflight: Promise<Map<string, KeyObject>> | null = null;

const b64 = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
function parsePart(s: string): any { try { return JSON.parse(b64(s).toString("utf8")); } catch { return null; } }

/** test hook */
export function resetJwksCache() { jwksCache = null; jwksInflight = null; }

async function loadJwks(baseUrl: string, fetcher: typeof fetch, force = false): Promise<Map<string, KeyObject>> {
  const url = baseUrl.replace(/\/+$/, "") + "/auth/v1/.well-known/jwks.json";
  if (!force && jwksCache && jwksCache.url === url && Date.now() - jwksCache.at < JWKS_TTL) return jwksCache.keys;
  if (jwksInflight) return jwksInflight;
  jwksInflight = (async () => {
    try {
      const r = await fetcher(url);
      if (!r.ok) throw new Error(`jwks ${r.status}`);
      const j = (await r.json()) as { keys?: Jwk[] };
      const keys = new Map<string, KeyObject>();
      for (const k of j.keys ?? []) {
        if (!k.kid) continue;
        try { keys.set(k.kid, createPublicKey({ key: k as any, format: "jwk" })); } catch { /* unsupported key type */ }
      }
      jwksCache = { url, at: Date.now(), keys };
      return keys;
    } finally { jwksInflight = null; }
  })();
  return jwksInflight;
}

function checkSignature(alg: string, key: KeyObject, data: Buffer, sig: Buffer): boolean {
  if (alg === "ES256") return cryptoVerify("sha256", data, { key, dsaEncoding: "ieee-p1363" }, sig);
  if (alg === "RS256") return cryptoVerify("sha256", data, key, sig);
  if (alg === "EdDSA") return cryptoVerify(null, data, key, sig);
  return false;
}

function checkClaims(p: any, baseUrl: string, nowSec: number): VerifiedUser | null {
  if (!p || typeof p.sub !== "string" || !p.sub) return null;
  if (typeof p.exp !== "number" || p.exp + LEEWAY_SEC < nowSec) return null;
  if (typeof p.nbf === "number" && p.nbf - LEEWAY_SEC > nowSec) return null;
  if (p.role !== "authenticated") return null;
  const aud = Array.isArray(p.aud) ? p.aud : [p.aud];
  if (!aud.includes("authenticated")) return null;
  const iss = baseUrl.replace(/\/+$/, "") + "/auth/v1";
  if (p.iss !== undefined && p.iss !== iss) return null;
  return { id: p.sub, email: typeof p.email === "string" ? p.email : undefined };
}

/**
 * Verifies the token locally. Returns the user, `null` when the token is definitely invalid,
 * or `undefined` when it cannot be decided locally (the caller should ask Supabase Auth).
 */
export async function verifyLocally(token: string, opts: { url: string; jwtSecret?: string; fetcher?: typeof fetch; nowSec?: number }):
  Promise<VerifiedUser | null | undefined> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const header = parsePart(parts[0]);
  const payload = parsePart(parts[1]);
  if (!header || !payload) return null;
  const data = Buffer.from(parts[0] + "." + parts[1]);
  const sig = b64(parts[2]);
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const alg = String(header.alg || "");

  if (alg === "HS256") {
    if (!opts.jwtSecret) return undefined;
    const expect = createHmac("sha256", opts.jwtSecret).update(data).digest();
    if (expect.length !== sig.length || !timingSafeEqual(expect, sig)) return null;
    return checkClaims(payload, opts.url, nowSec);
  }
  if (alg !== "ES256" && alg !== "RS256" && alg !== "EdDSA") return undefined;
  if (!header.kid) return undefined;
  const fetcher = opts.fetcher ?? fetch;
  let key: KeyObject | undefined;
  try {
    key = (await loadJwks(opts.url, fetcher)).get(header.kid);
    // a key rotated a moment ago: refresh once
    if (!key) key = (await loadJwks(opts.url, fetcher, true)).get(header.kid);
  } catch { return undefined; }
  if (!key) return undefined;
  if (!checkSignature(alg, key, data, sig)) return null;
  return checkClaims(payload, opts.url, nowSec);
}

/** Local check first, Supabase Auth (`getUser`) only when the local check cannot decide. */
export async function verifyUser(token: string, url: string, authDb: { auth: { getUser(t: string): Promise<{ data: { user: any } }> } }):
  Promise<VerifiedUser | null> {
  const local = await verifyLocally(token, { url, jwtSecret: process.env.SUPABASE_JWT_SECRET || undefined });
  if (local !== undefined) return local;
  const { data } = await authDb.auth.getUser(token);
  return data?.user ? { id: data.user.id, email: data.user.email ?? undefined } : null;
}
