import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { adminOnly } from '@/lib/appBackend'

// Admin-only. The newest and the oldest-allowed app version, shown to phones as an update notice.
// Version numbers are Android "version codes" (the number after the version in the Expo build page, e.g. 1.0.0 (9) -> 9).

export async function GET() {
  const denied = await adminOnly()
  if (denied) return denied
  const { data, error } = await createAdminClient().from('app_releases').select('*').eq('platform', 'android').maybeSingle()
  if (error) return NextResponse.json({ error: 'Could not read it. Has supabase-migration-app-releases.sql been run?' }, { status: 502 })
  return NextResponse.json({ release: data ?? null })
}

export async function POST(req: NextRequest) {
  const denied = await adminOnly()
  if (denied) return denied
  let b: { latestVersionCode?: number | string | null; minVersionCode?: number | string | null; message?: string; storeUrl?: string }
  try { b = await req.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }) }
  const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))
  const latest = num(b.latestVersionCode)
  const min = num(b.minVersionCode)
  for (const [label, v] of [['newest', latest], ['oldest allowed', min]] as const) {
    if (v !== null && (!Number.isInteger(v) || v < 1 || v > 100000)) return NextResponse.json({ error: `The ${label} version must be a whole number, like 10.` }, { status: 400 })
  }
  if (latest !== null && min !== null && min > latest) return NextResponse.json({ error: 'The oldest allowed version cannot be newer than the newest version.' }, { status: 400 })
  const message = (b.message ?? '').trim().slice(0, 300) || null
  const storeUrl = (b.storeUrl ?? '').trim() || null
  if (storeUrl && !/^https:\/\/play\.google\.com\/store\/apps\/details\?id=[A-Za-z0-9._]+/.test(storeUrl)) {
    return NextResponse.json({ error: 'The store link must be your Play Store page, like https://play.google.com/store/apps/details?id=com.zippy.mobile' }, { status: 400 })
  }
  const { error } = await createAdminClient().from('app_releases').upsert(
    { platform: 'android', latest_version_code: latest, min_version_code: min, message, store_url: storeUrl, updated_at: new Date().toISOString() },
    { onConflict: 'platform' },
  )
  if (error) return NextResponse.json({ error: 'Could not save.' }, { status: 502 })
  return NextResponse.json({ ok: true })
}
