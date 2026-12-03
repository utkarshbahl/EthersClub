begin;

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
  role text not null default 'manager' check (role = 'manager'),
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
  dietary_tags text[] not null default '{}',
  allergens text[] not null default '{}',
  servings integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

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

create table if not exists public.customer_favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, restaurant_id)
);

create table if not exists public.customer_food_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  dietary_tags text[] not null default '{}'
    check (dietary_tags <@ array['vegetarian', 'vegan', 'halal', 'gluten_free', 'dairy_free', 'keto', 'pescatarian']::text[]),
  excluded_allergens text[] not null default '{}'
    check (excluded_allergens <@ array['milk', 'eggs', 'fish', 'shellfish', 'peanuts', 'tree_nuts', 'wheat', 'soy', 'sesame']::text[]),
  updated_at timestamptz not null default now()
);

create index if not exists restaurant_memberships_user_id_idx
  on public.restaurant_memberships (user_id);
create index if not exists menu_items_restaurant_id_active_idx
  on public.menu_items (restaurant_id, is_active, category, name);
create index if not exists customer_favorites_restaurant_id_idx
  on public.customer_favorites (restaurant_id);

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
alter table public.customer_favorites enable row level security;
alter table public.customer_food_preferences enable row level security;

revoke all on public.restaurants from anon, authenticated;
revoke all on public.restaurant_memberships from anon, authenticated;
revoke all on public.menu_items from anon, authenticated;
revoke all on public.customer_favorites from anon, authenticated;
revoke all on public.customer_food_preferences from anon, authenticated;
grant all on public.restaurants to service_role;
grant all on public.restaurant_memberships to service_role;
grant all on public.menu_items to service_role;
grant all on public.customer_favorites to service_role;
grant all on public.customer_food_preferences to service_role;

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

create table if not exists public.customer_orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete restrict,
  created_by uuid references auth.users(id) on delete set null,
  invite_code text unique,
  status text not null default 'draft'
    check (status in ('draft', 'placed', 'accepted', 'preparing', 'ready', 'completed', 'cancelled')),
  total numeric(10, 2) not null default 0 check (total >= 0),
  delivery_address text not null default '' check (char_length(delivery_address) <= 500),
  customer_phone text not null default '' check (char_length(customer_phone) <= 40),
  customer_note text not null default '' check (char_length(customer_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  placed_at timestamptz
);

alter table public.customer_orders
  add column if not exists customer_phone text not null default ''
  check (char_length(customer_phone) <= 40);

create table if not exists public.customer_order_collaborators (
  order_id uuid not null references public.customer_orders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'collaborator')),
  joined_at timestamptz not null default now(),
  primary key (order_id, user_id)
);

create table if not exists public.customer_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.customer_orders(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  item_name text not null,
  unit_price numeric(10, 2) not null check (unit_price >= 0),
  quantity integer not null check (quantity between 1 and 1000000),
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, menu_item_id)
);

create index if not exists customer_orders_restaurant_created_idx
  on public.customer_orders (restaurant_id, created_at desc);
create index if not exists customer_order_collaborators_user_idx
  on public.customer_order_collaborators (user_id, order_id);
create index if not exists customer_order_items_order_idx
  on public.customer_order_items (order_id);

drop trigger if exists customer_orders_set_updated_at on public.customer_orders;
create trigger customer_orders_set_updated_at
  before update on public.customer_orders
  for each row execute function public.set_restaurant_updated_at();

drop trigger if exists customer_order_items_set_updated_at on public.customer_order_items;
create trigger customer_order_items_set_updated_at
  before update on public.customer_order_items
  for each row execute function public.set_restaurant_updated_at();

alter table public.customer_orders enable row level security;
alter table public.customer_order_collaborators enable row level security;
alter table public.customer_order_items enable row level security;

revoke all on public.customer_orders from anon, authenticated;
revoke all on public.customer_order_collaborators from anon, authenticated;
revoke all on public.customer_order_items from anon, authenticated;
grant all on public.customer_orders to service_role;
grant all on public.customer_order_collaborators to service_role;
grant all on public.customer_order_items to service_role;

create or replace function public.create_customer_order(
  p_restaurant_id uuid,
  p_user_id uuid,
  p_invite_code text,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  item_count integer;
  locked_count integer;
  new_order_id uuid;
begin
  if p_restaurant_id is null or p_user_id is null then
    raise exception 'Restaurant and customer are required.';
  end if;
  if p_invite_code is null or p_invite_code !~ '^[a-f0-9-]{72}$' then
    raise exception 'The shared order invite code is invalid.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Add between 1 and 100 items before continuing.';
  end if;

  item_count := jsonb_array_length(p_items);
  if item_count < 1 or item_count > 100 then
    raise exception 'Add between 1 and 100 items before continuing.';
  end if;
  if exists (
    select 1
      from jsonb_to_recordset(p_items) as requested(item_id uuid, quantity integer)
     where requested.item_id is null
        or requested.quantity is null
        or requested.quantity < 1
        or requested.quantity > 1000000
  ) then
    raise exception 'The order contains an invalid item.';
  end if;
  if exists (
    select requested.item_id
      from jsonb_to_recordset(p_items) as requested(item_id uuid, quantity integer)
     group by requested.item_id
    having count(*) > 1
  ) then
    raise exception 'The order contains a duplicate item.';
  end if;
  if not exists (
    select 1
      from public.restaurants
     where id = p_restaurant_id
       and is_active
  ) then
    raise exception 'This restaurant is not available.';
  end if;

  perform menu_item.id
    from public.menu_items as menu_item
    join jsonb_to_recordset(p_items) as requested(item_id uuid, quantity integer)
      on requested.item_id = menu_item.id
   where menu_item.restaurant_id = p_restaurant_id
     and menu_item.is_active
     and menu_item.is_available
     and menu_item.quantity >= requested.quantity
   order by menu_item.id
   for update of menu_item;
  get diagnostics locked_count = row_count;
  if locked_count <> item_count then
    raise exception 'An item is unavailable or no longer has enough stock.';
  end if;

  insert into public.customer_orders (restaurant_id, created_by, invite_code)
  values (p_restaurant_id, p_user_id, p_invite_code)
  returning id into new_order_id;

  insert into public.customer_order_collaborators (order_id, user_id, role)
  values (new_order_id, p_user_id, 'owner');

  insert into public.customer_order_items (
    order_id, menu_item_id, item_name, unit_price, quantity, added_by
  )
  select new_order_id, menu_item.id, menu_item.name, menu_item.price,
         requested.quantity, p_user_id
    from public.menu_items as menu_item
    join jsonb_to_recordset(p_items) as requested(item_id uuid, quantity integer)
      on requested.item_id = menu_item.id
   where menu_item.restaurant_id = p_restaurant_id;

  return new_order_id;
end;
$$;

revoke all on function public.create_customer_order(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.create_customer_order(uuid, uuid, text, jsonb) to service_role;

create or replace function public.update_customer_order_item(
  p_order_id uuid,
  p_user_id uuid,
  p_menu_item_id uuid,
  p_quantity integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  selected_order public.customer_orders%rowtype;
  selected_item public.menu_items%rowtype;
begin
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

  if p_quantity < 0 or p_quantity > 1000000 then
    raise exception 'Item quantity is invalid.';
  end if;

  if p_quantity = 0 then
    delete from public.customer_order_items
     where order_id = p_order_id
       and menu_item_id = p_menu_item_id;
    return;
  end if;

  select *
    into selected_item
    from public.menu_items
   where id = p_menu_item_id
     and restaurant_id = selected_order.restaurant_id
     and is_active
     and is_available
   for update;

  if not found or p_quantity > selected_item.quantity then
    raise exception 'This item is unavailable or there is not enough stock.';
  end if;

  insert into public.customer_order_items (
    order_id, menu_item_id, item_name, unit_price, quantity, added_by
  )
  values (
    p_order_id, selected_item.id, selected_item.name, selected_item.price, p_quantity, p_user_id
  )
  on conflict (order_id, menu_item_id) do update
    set item_name = excluded.item_name,
        unit_price = excluded.unit_price,
        quantity = excluded.quantity,
        added_by = excluded.added_by;
end;
$$;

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

create or replace function public.place_customer_order(
  p_order_id uuid,
  p_user_id uuid,
  p_delivery_address text,
  p_customer_phone text,
  p_customer_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  selected_order public.customer_orders%rowtype;
  order_total numeric(10, 2);
begin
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

  if not exists (
    select 1
      from public.customer_order_items
     where order_id = p_order_id
  ) then
    raise exception 'Add items before placing the order.';
  end if;

  perform menu_item.id
    from public.menu_items as menu_item
    join public.customer_order_items as order_item
      on order_item.menu_item_id = menu_item.id
   where order_item.order_id = p_order_id
   order by menu_item.id
   for update of menu_item;

  if exists (
    select 1
      from public.customer_order_items as order_item
      left join public.menu_items as menu_item
        on menu_item.id = order_item.menu_item_id
       and menu_item.restaurant_id = selected_order.restaurant_id
     where order_item.order_id = p_order_id
       and (
         menu_item.id is null
         or not menu_item.is_active
         or not menu_item.is_available
         or menu_item.quantity < order_item.quantity
       )
  ) then
    raise exception 'An item is unavailable or no longer has enough stock. Refresh the cart and try again.';
  end if;

  update public.customer_order_items as order_item
     set item_name = menu_item.name,
         unit_price = menu_item.price
    from public.menu_items as menu_item
   where order_item.order_id = p_order_id
     and menu_item.id = order_item.menu_item_id;

  select coalesce(sum(unit_price * quantity), 0)
    into order_total
    from public.customer_order_items
   where order_id = p_order_id;

  update public.menu_items as menu_item
     set quantity = menu_item.quantity - order_item.quantity
    from public.customer_order_items as order_item
   where order_item.order_id = p_order_id
     and menu_item.id = order_item.menu_item_id;

  update public.customer_orders
     set status = 'placed',
         total = order_total,
         delivery_address = trim(p_delivery_address),
         customer_phone = trim(p_customer_phone),
         customer_note = trim(p_customer_note),
         placed_at = now(),
         invite_code = null
   where id = p_order_id;

  return jsonb_build_object(
    'id', p_order_id,
    'status', 'placed',
    'total', order_total
  );
end;
$$;

create or replace function public.update_customer_order_status(
  p_order_id uuid,
  p_user_id uuid,
  p_status text,
  p_actor text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  selected_order public.customer_orders%rowtype;
begin
  if p_actor is null or p_actor not in ('manager', 'customer') then
    raise exception 'The order actor is invalid.';
  end if;

  select *
    into selected_order
    from public.customer_orders
   where id = p_order_id
   for update;

  if not found then
    raise exception 'Order not found.';
  end if;

  if p_actor = 'customer' then
    if p_status is distinct from 'cancelled'
       or selected_order.created_by is distinct from p_user_id
       or selected_order.status <> 'placed' then
      raise exception 'Only the customer who placed an order can cancel it before the restaurant accepts it.';
    end if;
  else
    if not exists (
      select 1
        from public.restaurant_memberships
       where restaurant_id = selected_order.restaurant_id
         and user_id = p_user_id
         and role = 'manager'
    ) then
      raise exception 'You are not a manager of this restaurant.';
    end if;

    if not (
      (selected_order.status = 'placed' and p_status in ('accepted', 'preparing', 'cancelled'))
      or (selected_order.status = 'accepted' and p_status in ('preparing', 'cancelled'))
      or (selected_order.status = 'preparing' and p_status in ('ready', 'cancelled'))
      or (selected_order.status = 'ready' and p_status = 'completed')
    ) then
      raise exception 'This order cannot move to that status.';
    end if;
  end if;

  if p_status = 'cancelled' then
    update public.menu_items as menu_item
       set quantity = least(1000000, menu_item.quantity + order_item.quantity)
      from public.customer_order_items as order_item
     where order_item.order_id = p_order_id
       and order_item.menu_item_id = menu_item.id;
  end if;

  update public.customer_orders
     set status = p_status,
         invite_code = case when p_status = 'cancelled' then null else invite_code end
   where id = p_order_id;
end;
$$;

revoke all on function public.update_customer_order_status(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.update_customer_order_status(uuid, uuid, text, text) to service_role;

drop function if exists public.place_customer_order(uuid, uuid, text, text);
revoke all on function public.place_customer_order(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.place_customer_order(uuid, uuid, text, text, text) to service_role;
revoke all on function public.update_customer_order_item(uuid, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.update_customer_order_item(uuid, uuid, uuid, integer) to service_role;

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

commit;
