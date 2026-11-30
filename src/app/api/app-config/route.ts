import { NextResponse } from 'next/server'

// Which backend the mobile app should talk to. The app asks this address on start-up
// (https://www.zippytarikere.com/api/app-config), keeps the answer for offline use, and builds its
// Supabase client from it. So moving the database is just changing the Supabase settings in Vercel and
// redeploying: the website and the app follow together, with no new app release.
//
// Only the public values are returned (the project address and the anon key, which already ship inside
// every browser page). The service-role key must never be added here.
export async function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json({ error: 'App config is not set up' }, { status: 503 })
  }
  return NextResponse.json(
    { supabaseUrl, supabaseAnonKey },
    { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=60' } },
  )
}
