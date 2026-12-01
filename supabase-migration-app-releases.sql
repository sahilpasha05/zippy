-- The newest app version, and the oldest one still allowed, per platform. Managed in Admin -> App Database.
-- The mobile app compares its own version code with these (via /api/app-config) and shows an update notice.
create table if not exists public.app_releases (
  platform text primary key default 'android' check (platform in ('android')),
  latest_version_code integer check (latest_version_code is null or latest_version_code > 0),
  min_version_code integer check (min_version_code is null or min_version_code > 0),
  message text,
  store_url text,
  updated_at timestamptz not null default now()
);
alter table public.app_releases enable row level security;
drop policy if exists "Admins manage app releases" on public.app_releases;
create policy "Admins manage app releases" on public.app_releases for all to authenticated using (public.is_admin()) with check (public.is_admin());
