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
