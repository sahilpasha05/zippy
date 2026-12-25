import { createHash, timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

// Passcode-protected download of the delivery partners' (or restaurants') APK. The passcode is only stored as a hash in the
// database (never in the code), and the file sits in a private bucket: a correct passcode gets a short-lived link.
const fails = new Map<string, { n: number; t: number }>()
const WINDOW_MS = 10 * 60 * 1000
const MAX_FAILS = 8

export async function POST(req: NextRequest) {
  const ip = (req.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim()
  const rec = fails.get(ip)
  if (rec && Date.now() - rec.t < WINDOW_MS && rec.n >= MAX_FAILS) {
    return NextResponse.json({ error: 'Too many wrong tries. Wait a few minutes and try again.' }, { status: 429 })
  }

  let code = ''
  let app: 'delivery' | 'restaurant' = 'delivery'
  try {
    const body = await req.json()
    code = String(body.code ?? '').trim()
    if (body.app === 'restaurant') app = 'restaurant'
  } catch {}

  const admin = createAdminClient()
  const { data: row } = await admin.from('apk_downloads').select('code_hash, storage_path, version, size_bytes').eq('key', app).maybeSingle()
  const given = createHash('sha256').update(`zippy-apk:${code}`).digest()
  const ok = !!row && given.length === Buffer.from(row.code_hash, 'hex').length && timingSafeEqual(given, Buffer.from(row.code_hash, 'hex'))

  if (!ok) {
    const cur = rec && Date.now() - rec.t < WINDOW_MS ? rec : { n: 0, t: Date.now() }
    fails.set(ip, { n: cur.n + 1, t: cur.t })
    await new Promise((r) => setTimeout(r, 700))
    return NextResponse.json({ error: 'Wrong passcode' }, { status: 401 })
  }
  fails.delete(ip)

  if (!row?.storage_path) return NextResponse.json({ error: 'The app is not uploaded yet. Please ask the manager.' }, { status: 404 })
  const sizeMb = row.size_bytes ? Math.round(Number(row.size_bytes) / 1048576) : null
  // A full web address (the file is hosted elsewhere, e.g. on Expo) is handed over as it is.
  if (/^https:\/\//.test(row.storage_path)) return NextResponse.json({ url: row.storage_path, version: row.version, sizeMb })
  const { data, error } = await admin.storage.from('delivery-apk').createSignedUrl(row.storage_path, 600, { download: `zippy-${app}.apk` })
  if (error || !data?.signedUrl) return NextResponse.json({ error: 'Could not prepare the download. Try again.' }, { status: 500 })
  return NextResponse.json({ url: data.signedUrl, version: row.version, sizeMb })
}
