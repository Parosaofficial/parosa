-- ============================================================
-- Parosa 0024 — the floor on the staff phone
--
-- • staff_floor: the halls and tables from Seat Reserve with each table's
--   live state (free · seated · cooking · ready · bill), its waiter and bill.
-- • staff_seat_table: "Seat guests" — opens the table (accepted, this waiter
--   looking after it), or returns the table that's already open.
-- • staff_order_to_table: a POS order taken from the floor joins that table,
--   so the owner's floor, the kitchen and the table bill all see it.
--
-- All three check the staff member's sign-in with today's code.
-- Safe to run more than once. Needs 0016 + 0019 + 0023.
-- ============================================================

create or replace function public.staff_floor(p_restaurant uuid, p_code text, p_staff uuid)
returns json language plpgsql security definer set search_path = public as $$
declare r restaurants%rowtype;
begin
  if not parosa_staff_ok(p_restaurant, p_code, p_staff) then return null; end if;
  select * into r from restaurants where id = p_restaurant;
  perform table_sessions_sweep(p_restaurant);
  return json_build_object(
    'halls', r.floor_halls,
    'tables', coalesce((
      select json_agg(json_build_object(
        'id', t.id, 'code', t.code, 'name', t.name, 'kind', t.kind, 'seats', t.seats, 'shape', t.shape,
        'area', t.area, 'slot', t.floor_slot,
        'session', (
          select json_build_object(
            'id', s.id, 'code', s.code,
            'waiter', (select split_part(trim(st.name), ' ', 1) from staff st where st.id = s.waiter_id),
            'mine', s.waiter_id = p_staff,
            'bill_asked', s.bill_asked_at is not null,
            'called', s.waiter_call_at is not null,
            'total', coalesce((select sum(o.total) from orders o where o.session_id = s.id), 0) + coalesce(s.booking_charge, 0),
            'stage', case
              when not exists (select 1 from orders o where o.session_id = s.id) then 'seated'
              when exists (select 1 from orders o where o.session_id = s.id and o.status in ('new', 'cooking')) then 'cooking'
              when exists (select 1 from orders o where o.session_id = s.id and o.status = 'ready') then 'ready'
              else 'bill' end
          )
          from table_sessions s where s.restaurant_id = r.id and s.table_code = t.code and s.status = 'open'
          limit 1)
      ) order by t.floor_slot, t.name)
      from restaurant_tables t where t.restaurant_id = r.id and t.active and t.on_floor
    ), '[]'::json)
  );
end $$;
grant execute on function public.staff_floor(uuid, text, uuid) to anon, authenticated;

create or replace function public.staff_seat_table(p_restaurant uuid, p_code text, p_staff uuid, p_table uuid)
returns json language plpgsql security definer set search_path = public as $$
declare t restaurant_tables%rowtype; s table_sessions%rowtype;
begin
  if not parosa_staff_ok(p_restaurant, p_code, p_staff) then raise exception 'Your staff sign-in has expired. Please log in again.'; end if;
  select * into t from restaurant_tables where id = p_table and restaurant_id = p_restaurant and active;
  if t.id is null then raise exception 'This table isn''t on the floor any more'; end if;
  select * into s from table_sessions where restaurant_id = p_restaurant and table_code = t.code and status = 'open';
  if s.id is null then
    begin
      insert into table_sessions (restaurant_id, table_id, table_code, code, phones, accepted, waiter_id)
      values (p_restaurant, t.id, t.code, 'S-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 4)), 0, true, p_staff)
      returning * into s;
    exception when unique_violation then
      select * into s from table_sessions where restaurant_id = p_restaurant and table_code = t.code and status = 'open';
    end;
  else
    update table_sessions set accepted = true, waiter_id = coalesce(waiter_id, p_staff), last_activity_at = now()
     where id = s.id returning * into s;
  end if;
  return json_build_object('session_id', s.id, 'code', s.code, 'table_code', t.code, 'table_name', t.name);
end $$;
grant execute on function public.staff_seat_table(uuid, text, uuid, uuid) to anon, authenticated;

create or replace function public.staff_order_to_table(p_restaurant uuid, p_code text, p_staff uuid, p_order uuid, p_session uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare s table_sessions%rowtype;
begin
  if not parosa_staff_ok(p_restaurant, p_code, p_staff) then return false; end if;
  select * into s from table_sessions where id = p_session and restaurant_id = p_restaurant and status = 'open';
  if s.id is null then return false; end if;
  -- only a POS order of this restaurant from the last few minutes, not already on a table
  update orders set session_id = s.id, table_number = s.table_code
   where id = p_order and restaurant_id = p_restaurant and session_id is null
     and staff_name is not null and created_at > now() - interval '10 minutes';
  if found then update table_sessions set last_activity_at = now() where id = s.id; end if;
  return found;
end $$;
grant execute on function public.staff_order_to_table(uuid, text, uuid, uuid, uuid) to anon, authenticated;

notify pgrst, 'reload schema';

select 'staff floor ok' as result;
