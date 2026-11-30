-- Which database the mobile app should use, per city. Managed in Admin -> App Database.
-- The app asks the website (/api/app-config); with no active row the website answers with its own Supabase
-- settings (the Vercel environment variables), so the app follows the website by default.
create table if not exists public.app_cities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name text not null,
  supabase_url text not null,
  supabase_anon_key text not null,        -- the PUBLIC anon key only, never a service/secret key
  site_url text,
  is_default boolean not null default false,
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);
create unique index if not exists app_cities_one_default on public.app_cities (is_default) where is_default;
alter table public.app_cities enable row level security;
drop policy if exists "Admins manage app cities" on public.app_cities;
create policy "Admins manage app cities" on public.app_cities for all to authenticated using (public.is_admin()) with check (public.is_admin());
