import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { ADMIN_PROOF_COOKIE, ADMIN_PROOF_TTL_SEC, isAdminProofValid, makeAdminProof } from '@/lib/adminProof'

// Next.js 16 renamed middleware.ts -> proxy.ts (exports `proxy`, runs on Node.js runtime).
export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname

  // Checkout used to be rewritten to a "coming soon" splash before launch.
  // Ordering is open now, so the only thing this proxy still guards is /admin.

  if (!path.startsWith('/admin') || path === '/admin/login') {
    return NextResponse.next()
  }

  // Checked as an admin in the last few minutes with this same login: let it through without asking Supabase again.
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (isAdminProofValid(req.cookies.getAll(), req.cookies.get(ADMIN_PROOF_COOKIE)?.value, secret)) {
    return NextResponse.next({ request: req })
  }

  let response = NextResponse.next({ request: req })
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return req.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => req.cookies.set(name, value))
          response = NextResponse.next({ request: req })
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    const redirect = NextResponse.redirect(new URL('/admin/login', req.url))
    response.cookies.getAll().forEach(({ name, value }) => redirect.cookies.set(name, value))
    return redirect
  }

  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
  if (profile?.role !== 'admin') {
    const redirect = NextResponse.redirect(new URL('/admin/login', req.url))
    response.cookies.getAll().forEach(({ name, value }) => redirect.cookies.set(name, value))
    return redirect
  }

  // Remember this check for a few minutes (see lib/adminProof.ts). Cookies are read after getUser(), which may have
  // refreshed the login cookies, so the proof matches what the browser will send next.
  const proof = makeAdminProof(req.cookies.getAll(), secret)
  if (proof) {
    response.cookies.set(ADMIN_PROOF_COOKIE, proof, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: ADMIN_PROOF_TTL_SEC,
    })
  }
  return response
}

export const config = {
  matcher: ['/admin/:path*', '/checkout/:path*'],
}
