begin;

alter table public.menu_items
  add column if not exists dietary_tags text[] not null default '{}',
  add column if not exists allergens text[] not null default '{}',
  add column if not exists servings integer not null default 1;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.menu_items'::regclass
       and conname = 'menu_items_dietary_tags_check'
  ) then
    alter table public.menu_items
      add constraint menu_items_dietary_tags_check
      check (dietary_tags <@ array['vegetarian', 'vegan', 'halal', 'gluten_free', 'dairy_free', 'keto', 'pescatarian']::text[]);
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.menu_items'::regclass
       and conname = 'menu_items_allergens_check'
  ) then
    alter table public.menu_items
      add constraint menu_items_allergens_check
      check (allergens <@ array['milk', 'eggs', 'fish', 'shellfish', 'peanuts', 'tree_nuts', 'wheat', 'soy', 'sesame']::text[]);
  end if;
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.menu_items'::regclass
       and conname = 'menu_items_servings_check'
  ) then
    alter table public.menu_items
      add constraint menu_items_servings_check
      check (servings between 1 and 100);
  end if;
end;
$$;

create table if not exists public.customer_food_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  dietary_tags text[] not null default '{}'
    check (dietary_tags <@ array['vegetarian', 'vegan', 'halal', 'gluten_free', 'dairy_free', 'keto', 'pescatarian']::text[]),
  excluded_allergens text[] not null default '{}'
    check (excluded_allergens <@ array['milk', 'eggs', 'fish', 'shellfish', 'peanuts', 'tree_nuts', 'wheat', 'soy', 'sesame']::text[]),
  updated_at timestamptz not null default now()
);

alter table public.customer_food_preferences enable row level security;
revoke all on public.customer_food_preferences from anon, authenticated;
grant all on public.customer_food_preferences to service_role;

create or replace function public.join_customer_order(p_invite_code text, p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  selected_order public.customer_orders%rowtype;
  collaborator_count integer;
begin
  select *
    into selected_order
    from public.customer_orders
   where invite_code = p_invite_code
   for update;

  if not found or selected_order.status <> 'draft' then
    raise exception 'This invite has expired or the order was already placed.';
  end if;

  if not exists (
    select 1
      from public.customer_order_collaborators
     where order_id = selected_order.id
       and user_id = p_user_id
  ) then
    select count(*)
      into collaborator_count
      from public.customer_order_collaborators
     where order_id = selected_order.id;
    if collaborator_count >= 25 then
      raise exception 'This shared cart is limited to 25 people.';
    end if;
  end if;

  insert into public.customer_order_collaborators (order_id, user_id, role)
  values (selected_order.id, p_user_id, 'collaborator')
  on conflict (order_id, user_id) do nothing;

  return selected_order.id;
end;
$$;

revoke all on function public.join_customer_order(text, uuid) from public, anon, authenticated;
grant execute on function public.join_customer_order(text, uuid) to service_role;

create or replace function public.add_customer_order_items(
  p_order_id uuid,
  p_user_id uuid,
  p_items jsonb,
  p_max_total numeric
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  selected_order public.customer_orders%rowtype;
  requested record;
  existing_quantity integer;
  item_count integer;
  cart_total numeric(10, 2);
begin
  if p_max_total is null or p_max_total <= 0 or p_max_total > 100000000 then
    raise exception 'Set a valid total budget before adding the feast.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'The feast contains invalid menu items.';
  end if;

  item_count := jsonb_array_length(p_items);
  if item_count < 1 or item_count > 100 then
    raise exception 'The feast must contain between 1 and 100 menu items.';
  end if;
  if exists (
    select 1
      from jsonb_to_recordset(p_items) as requested(item_id uuid, quantity integer)
     where requested.item_id is null
        or requested.quantity is null
        or requested.quantity < 1
        or requested.quantity > 1000000
  ) then
    raise exception 'The feast contains an invalid menu item or quantity.';
  end if;
  if exists (
    select requested.item_id
      from jsonb_to_recordset(p_items) as requested(item_id uuid, quantity integer)
     group by requested.item_id
    having count(*) > 1
  ) then
    raise exception 'The feast contains a duplicate menu item.';
  end if;

  select *
    into selected_order
    from public.customer_orders
   where id = p_order_id
   for update;
  if not found or selected_order.status <> 'draft' then
    raise exception 'This shared cart is no longer open.';
  end if;
  if not exists (
    select 1
      from public.customer_order_collaborators
     where order_id = p_order_id
       and user_id = p_user_id
  ) then
    raise exception 'You are not part of this shared cart.';
  end if;

  perform menu_item.id
    from public.menu_items as menu_item
   where menu_item.id in (
     select order_item.menu_item_id
       from public.customer_order_items as order_item
      where order_item.order_id = p_order_id
     union
     select requested.item_id
       from jsonb_to_recordset(p_items) as requested(item_id uuid, quantity integer)
   )
   order by menu_item.id
   for update of menu_item;

  for requested in
    select item_id, quantity
      from jsonb_to_recordset(p_items) as requested(item_id uuid, quantity integer)
     order by item_id
  loop
    select coalesce((
      select order_item.quantity
        from public.customer_order_items as order_item
       where order_item.order_id = p_order_id
         and order_item.menu_item_id = requested.item_id
    ), 0)
      into existing_quantity;

    perform public.update_customer_order_item(
      p_order_id,
      p_user_id,
      requested.item_id,
      existing_quantity + requested.quantity
    );
  end loop;

  if exists (
    select 1
      from public.customer_order_items as order_item
      left join public.menu_items as menu_item
        on menu_item.id = order_item.menu_item_id
     where order_item.order_id = p_order_id
       and (
         menu_item.id is null
         or not menu_item.is_active
         or not menu_item.is_available
         or order_item.quantity > menu_item.quantity
       )
  ) then
    raise exception 'A shared-cart item is no longer available in the required quantity.';
  end if;

  update public.customer_order_items as order_item
     set item_name = menu_item.name,
         unit_price = menu_item.price
    from public.menu_items as menu_item
   where order_item.order_id = p_order_id
     and order_item.menu_item_id = menu_item.id;

  select coalesce(sum(unit_price * quantity), 0)
    into cart_total
    from public.customer_order_items
   where order_id = p_order_id;
  if cart_total > p_max_total then
    raise exception 'Your shared cart changed and now exceeds the feast budget. Run the planner again.';
  end if;
end;
$$;

revoke all on function public.add_customer_order_items(uuid, uuid, jsonb, numeric) from public, anon, authenticated;
grant execute on function public.add_customer_order_items(uuid, uuid, jsonb, numeric) to service_role;

commit;
