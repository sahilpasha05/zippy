import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

// Short-lived proof that this browser session was just checked as an admin, so /admin pages don't ask Supabase
// "who is this?" and "what is their role?" on every single page load and prefetch (about 40% of the project's log
// lines). The proof is a signed cookie tied to the exact Supabase login cookies of the session, so it stops working
// when the person logs out, logs in as someone else, or their login token refreshes - the full check then runs again.
// The pages' data is still protected by the database's own rules, which are checked on every request.

export const ADMIN_PROOF_COOKIE = 'zippy_admin_ok'
export const ADMIN_PROOF_TTL_SEC = 5 * 60

type Cookie = { name: string; value: string }

/** Fingerprint of the session's Supabase auth cookies, or null when there is no login cookie at all. */
export function sessionFingerprint(cookies: Cookie[]): string | null {
  const auth = cookies
    .filter((c) => c.name.startsWith('sb-') && c.name.includes('-auth-token'))
    .sort((a, b) => a.name.localeCompare(b.name))
  if (auth.length === 0) return null
  return createHash('sha256').update(auth.map((c) => `${c.name}=${c.value}`).join(';')).digest('hex')
}

function sign(exp: number, fingerprint: string, secret: string): string {
  return createHmac('sha256', secret).update(`${exp}.${fingerprint}`).digest('hex')
}

/** Cookie value to hand out after a full admin check, or null when proofs are not possible (no secret / no login). */
export function makeAdminProof(cookies: Cookie[], secret: string | undefined, nowMs = Date.now()): string | null {
  const fp = sessionFingerprint(cookies)
  if (!secret || !fp) return null
  const exp = Math.floor(nowMs / 1000) + ADMIN_PROOF_TTL_SEC
  return `${exp}.${sign(exp, fp, secret)}`
}

/** True when `proof` was made for exactly these login cookies and has not expired. */
export function isAdminProofValid(cookies: Cookie[], proof: string | undefined, secret: string | undefined, nowMs = Date.now()): boolean {
  if (!proof || !secret) return false
  const fp = sessionFingerprint(cookies)
  if (!fp) return false
  const dot = proof.indexOf('.')
  if (dot < 1) return false
  const exp = Number(proof.slice(0, dot))
  const given = proof.slice(dot + 1)
  if (!Number.isFinite(exp) || exp * 1000 <= nowMs) return false
  const want = sign(exp, fp, secret)
  if (given.length !== want.length) return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(want))
}
