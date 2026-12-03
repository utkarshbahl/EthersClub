begin;

create table if not exists public.customer_favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, restaurant_id)
);

create index if not exists customer_favorites_restaurant_id_idx
  on public.customer_favorites (restaurant_id);

alter table public.customer_favorites enable row level security;
revoke all on public.customer_favorites from anon, authenticated;
grant all on public.customer_favorites to service_role;

create or replace function public.set_customer_favorite(
  p_user_id uuid,
  p_restaurant_id uuid,
  p_is_favorite boolean
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_user_id is null or p_restaurant_id is null or p_is_favorite is null then
    raise exception 'Customer, restaurant, and favorite status are required.';
  end if;

  if p_is_favorite then
    if not exists (
      select 1
        from public.restaurants
       where id = p_restaurant_id
         and is_active
    ) then
      raise exception 'This restaurant is not available.';
    end if;
    insert into public.customer_favorites (user_id, restaurant_id)
    values (p_user_id, p_restaurant_id)
    on conflict (user_id, restaurant_id) do nothing;
  else
    delete from public.customer_favorites
     where user_id = p_user_id
       and restaurant_id = p_restaurant_id;
  end if;

  return p_is_favorite;
end;
$$;

revoke all on function public.set_customer_favorite(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_customer_favorite(uuid, uuid, boolean) to service_role;

commit;
