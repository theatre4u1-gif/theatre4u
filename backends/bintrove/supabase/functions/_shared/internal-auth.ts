// Shared caller-authorization helpers for the BinTrove email functions.
// No Deno- or network-specific imports, so the same file runs under Deno (deployed)
// and Node (unit tests).

/** Constant-time string comparison (avoids leaking how many leading characters matched). */
export function safeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** Returns the bearer token from the Authorization header, or '' when absent. */
export function bearerToken(req: Request): string {
  const h = req.headers.get('authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  return m ? m[1].trim() : '';
}

/**
 * True when the request carries the service-role key as its bearer token.
 * Used by function-to-function calls (scheduler -> send-sequence-email,
 * signup-notify -> send-sequence-email), which already send exactly this header.
 */
export function isServiceCaller(req: Request, serviceKey: string | undefined): boolean {
  if (!serviceKey) return false;
  const tok = bearerToken(req);
  return tok.length > 0 && safeEqual(tok, serviceKey);
}

/** Minimum length for the shared database-to-function secret. */
export const MIN_SECRET_LEN = 32;

/**
 * True when the request carries the shared internal secret in `x-internal-secret`.
 * Used by database callers (signup trigger, 5-minute sweep, daily cron), which read the
 * value from Supabase Vault. A missing or short configured secret always fails closed.
 */
export function hasInternalSecret(req: Request, secret: string | undefined): boolean {
  if (!secret || secret.length < MIN_SECRET_LEN) return false;
  const got = req.headers.get('x-internal-secret') || '';
  return got.length > 0 && safeEqual(got, secret);
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
