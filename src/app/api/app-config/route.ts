import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { backendProblem } from '@/lib/appBackend'

// Which backend the mobile app should talk to. The app asks this address on start-up
// (https://www.zippytarikere.com/api/app-config), keeps the answer for offline use, and builds its
// Supabase client from it, so moving a database never needs a new app release.
//
// 1. If an admin saved a city in Admin -> App Database, that city's address is used (the default one).
// 2. Otherwise the app follows this website's own Supabase settings (the Vercel variables).
//
// Only public values are returned (project address and anon key, which already ship in every browser page).
// The service-role key must never be added here.
export async function GET() {
  const fallback = {
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  }
  let chosen: { supabaseUrl: string; supabaseAnonKey: string; city?: string; siteUrl?: string | null } | null = null
  let cities: { slug: string; name: string; supabaseUrl: string; supabaseAnonKey: string; siteUrl: string | null }[] = []

  try {
    const { data } = await createAdminClient()
      .from('app_cities')
      .select('slug, name, supabase_url, supabase_anon_key, site_url, is_default')
      .eq('is_active', true)
    // A row that breaks the rules is ignored, so a bad entry can never take the app down.
    const good = (data ?? []).filter((r) => !backendProblem({ url: r.supabase_url, key: r.supabase_anon_key }))
    cities = good.map((r) => ({ slug: r.slug, name: r.name, supabaseUrl: r.supabase_url, supabaseAnonKey: r.supabase_anon_key, siteUrl: r.site_url }))
    const def = good.find((r) => r.is_default) ?? good[0]
    if (def) chosen = { supabaseUrl: def.supabase_url, supabaseAnonKey: def.supabase_anon_key, city: def.slug, siteUrl: def.site_url }
  } catch {
    // table missing or database unreachable: fall back to the website's own settings
  }

  // Update notice for the app: the newest version, the oldest still allowed, and the message. All empty = no notice.
  let update: { latestVersionCode: number | null; minVersionCode: number | null; message: string | null; storeUrl: string | null } | null = null
  try {
    const { data } = await createAdminClient().from('app_releases').select('latest_version_code, min_version_code, message, store_url').eq('platform', 'android').maybeSingle()
    if (data && (data.latest_version_code || data.min_version_code)) {
      update = { latestVersionCode: data.latest_version_code, minVersionCode: data.min_version_code, message: data.message, storeUrl: data.store_url }
    }
  } catch {
    // table missing or unreachable: no notice
  }

  const out = chosen ?? { ...fallback, city: undefined, siteUrl: undefined }
  if (!out.supabaseUrl || !out.supabaseAnonKey) {
    return NextResponse.json({ error: 'App config is not set up' }, { status: 503 })
  }
  return NextResponse.json(
    { supabaseUrl: out.supabaseUrl, supabaseAnonKey: out.supabaseAnonKey, city: out.city ?? null, source: chosen ? 'admin' : 'website', cities, update },
    { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=60' } },
  )
}
