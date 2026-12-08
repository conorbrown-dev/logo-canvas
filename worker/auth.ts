// Cloudflare Access sign-in check, ported from the whiteboard app.
// Access sits in front of the whole site; this re-checks its signed token on every API call,
// so a request that somehow skipped Access still gets nothing.

export interface AuthEnv {
  AUTH_MODE?: string;
  TEAM_DOMAIN: string;
  POLICY_AUD: string;
  ALLOWED_EMAILS?: string;
}

interface Jwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
}

function b64urlToBytes(s: string): Uint8Array {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlToJson(s: string): any {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));
}

let certCache: { keys: Jwk[] | null; at: number } = { keys: null, at: 0 };

async function getCerts(teamDomain: string, force: boolean): Promise<Jwk[]> {
  const now = Date.now();
  if (!force && certCache.keys && now - certCache.at < 3600000) return certCache.keys;
  const res = await fetch("https://" + teamDomain + "/cdn-cgi/access/certs");
  if (!res.ok) throw new Error("certs " + res.status);
  const body = (await res.json()) as { keys?: Jwk[] };
  certCache = { keys: body.keys || [], at: now };
  return certCache.keys!;
}

export function allowedEmails(env: AuthEnv): string[] {
  return String(env.ALLOWED_EMAILS || "")
    .toLowerCase()
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Returns the signed-in family member's email, or null. */
export async function verifyAccess(request: Request, env: AuthEnv): Promise<string | null> {
  // Local testing only: no sign-in, and a header picks who you are.
  if (env.AUTH_MODE === "off") return (request.headers.get("X-Test-Email") || "test@local").toLowerCase();
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let header: any, payload: any;
  try {
    header = b64urlToJson(parts[0]);
    payload = b64urlToJson(parts[1]);
  } catch {
    return null;
  }
  if (header.alg !== "RS256") return null;
  let keys = await getCerts(env.TEAM_DOMAIN, false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await getCerts(env.TEAM_DOMAIN, true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) return null;
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlToBytes(parts[2]),
    new TextEncoder().encode(parts[0] + "." + parts[1]),
  );
  if (!ok) return null;
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp < now) return null;
  if (payload.iss !== "https://" + env.TEAM_DOMAIN) return null;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (aud.indexOf(env.POLICY_AUD) === -1) return null;
  const email = String(payload.email || "").toLowerCase();
  if (!email || email.indexOf("@") < 1) return null;
  // Family only: the address must also be on the Worker's own list.
  if (allowedEmails(env).indexOf(email) === -1) return null;
  return email;
}
