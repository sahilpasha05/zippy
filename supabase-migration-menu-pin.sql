-- Lets a restaurant pin dishes to the top of their category (restaurant panel -> Menu).
alter table public.restaurant_products add column if not exists is_pinned boolean not null default false;
