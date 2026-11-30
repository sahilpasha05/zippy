import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

// Rules for the database address the mobile app is told to use. The same rules run when an admin saves one
// (so a typo or a wrong key cannot be saved) and again in the app before it accepts one.

export type BackendInput = { url: string; key: string }

/** Decodes the role of a Supabase JWT key without verifying it (just to refuse a service-role key). */
function jwtRole(key: string): string | null {
  try {
    const payload = key.split('.')[1]
    if (!payload) return null
    const json = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
    return typeof json.role === 'string' ? json.role : null
  } catch {
    return null
  }
}

/** Returns a plain-English problem, or null when the address and key are acceptable. */
export function backendProblem({ url, key }: BackendInput): string | null {
  let u: URL
  try { u = new URL(url) } catch { return 'The project address is not a valid web address.' }
  if (u.protocol !== 'https:') return 'The project address must start with https://'
  const host = u.hostname
  const ok = host.endsWith('.supabase.co') || host === 'zippytarikere.com' || host.endsWith('.zippytarikere.com')
  if (!ok) return 'The address must be a Supabase project (…supabase.co) or a subdomain of zippytarikere.com.'
  if (u.pathname !== '/' && u.pathname !== '') return 'Use only the project address, without anything after the domain.'
  const k = key.trim()
  if (k.length < 20) return 'The public key is missing or too short.'
  if (k.startsWith('sb_secret_')) return 'That is a SECRET key. Paste the public (anon / publishable) key instead.'
  if (k.startsWith('eyJ')) {
    const role = jwtRole(k)
    if (role !== 'anon') return `That key has the "${role ?? 'unknown'}" role. Paste the public key, whose role is "anon".`
  } else if (!k.startsWith('sb_publishable_')) {
    return 'The key should start with eyJ… (anon key) or sb_publishable_…'
  }
  return null
}

export type BackendTest = { ok: boolean; checks: { name: string; ok: boolean; detail?: string }[] }

/** Calls the project the way the app will: its login service and a read of the restaurants table. */
export async function testBackend({ url, key }: BackendInput): Promise<BackendTest> {
  const base = url.replace(/\/+$/, '')
  const headers = { apikey: key.trim(), Authorization: `Bearer ${key.trim()}` }
  const call = async (path: string) => {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 7000)
    try { return await fetch(`${base}${path}`, { headers, signal: ctl.signal, cache: 'no-store' }) } finally { clearTimeout(t) }
  }
  const checks: BackendTest['checks'] = []
  try {
    const r = await call('/auth/v1/settings')
    checks.push({ name: 'The project answers and accepts this key', ok: r.ok, detail: r.ok ? undefined : `HTTP ${r.status}` })
  } catch {
    checks.push({ name: 'The project answers and accepts this key', ok: false, detail: 'No reply (wrong address, or the project is paused)' })
  }
  try {
    const r = await call('/rest/v1/restaurants?select=id&limit=1')
    checks.push({ name: 'The restaurants can be read with it', ok: r.ok, detail: r.ok ? undefined : `HTTP ${r.status}` })
  } catch {
    checks.push({ name: 'The restaurants can be read with it', ok: false, detail: 'No reply' })
  }
  return { ok: checks.every((c) => c.ok), checks }
}

/** For admin-only API routes: null when the caller is a signed-in admin, otherwise the error response to return. */
export async function adminOnly(): Promise<NextResponse | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Not authorised' }, { status: 401 })
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'admin') return NextResponse.json({ error: 'Admin access required' }, { status: 403 })
  return null
}
