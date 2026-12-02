create table if not exists public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text not null default '' check (char_length(description) <= 2000),
  category text not null default '' check (char_length(category) <= 80),
  address text not null default '' check (char_length(address) <= 500),
  phone text not null default '' check (char_length(phone) <= 40),
  email text not null default '' check (char_length(email) <= 254),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.restaurant_memberships (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'manager' check (role in ('manager', 'staff')),
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (restaurant_id, user_id)
);

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  category text not null default '' check (char_length(category) <= 80),
  price numeric(10, 2) not null default 0 check (price >= 0),
  quantity integer not null default 0 check (quantity between 0 and 1000000),
  is_available boolean not null default true,
  is_active boolean not null default true,
  image_url text not null default '' check (char_length(image_url) <= 2048),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists restaurant_memberships_user_id_idx
  on public.restaurant_memberships (user_id);
create index if not exists menu_items_restaurant_id_active_idx
  on public.menu_items (restaurant_id, is_active, category, name);

create or replace function public.set_restaurant_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists restaurants_set_updated_at on public.restaurants;
create trigger restaurants_set_updated_at
  before update on public.restaurants
  for each row execute function public.set_restaurant_updated_at();

drop trigger if exists menu_items_set_updated_at on public.menu_items;
create trigger menu_items_set_updated_at
  before update on public.menu_items
  for each row execute function public.set_restaurant_updated_at();

alter table public.restaurants enable row level security;
alter table public.restaurant_memberships enable row level security;
alter table public.menu_items enable row level security;

revoke all on public.restaurants from anon, authenticated;
revoke all on public.restaurant_memberships from anon, authenticated;
revoke all on public.menu_items from anon, authenticated;
grant all on public.restaurants to service_role;
grant all on public.restaurant_memberships to service_role;
grant all on public.menu_items to service_role;
