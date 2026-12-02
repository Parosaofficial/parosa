-- ============================================================
-- Parosa 0023 — waiters are assigned automatically
--
-- • The first order on a table with no waiter picks one: an active staff
--   member whose phone (POS / waiter alerts) checked in during the last
--   15 minutes, with the fewest open tables. Nobody on duty → the table
--   stays "Assign waiter" on the owner's floor, as before.
-- • Whenever a table gets a waiter (automatically or by the owner), that
--   waiter's phone shows "You're assigned to T5 · order #123" until they
--   tap Got it. A waiter who takes a table with "On my way" isn't alerted.
-- • The guest's menu, the owner's floor and the staff phones all refresh
--   through the 0021 live signal that every table_sessions update sends.
--
-- Safe to run more than once. Needs 0017 + 0021.
-- ============================================================

alter table public.staff add column if not exists last_seen_at timestamptz;

create table if not exists public.staff_alerts (
  id            uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  staff_id      uuid not null references public.staff(id) on delete cascade,
  session_id    uuid references public.table_sessions(id) on delete cascade,
  table_name    text,
  order_no      text,
  created_at    timestamptz not null default now(),
  seen_at       timestamptz
);
create index if not exists staff_alerts_open on public.staff_alerts (staff_id, created_at) where seen_at is null;
-- only the checked functions below read or write it
alter table public.staff_alerts enable row level security;
revoke all on public.staff_alerts from anon, authenticated;

-- the on-duty waiter with the fewest open tables (ties: random)
create or replace function public.parosa_pick_waiter(p_restaurant uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select st.id from staff st
   where st.restaurant_id = p_restaurant and coalesce(st.active, true)
     and st.last_seen_at > now() - interval '15 minutes'
   order by (select count(*) from table_sessions s where s.waiter_id = st.id and s.status = 'open'), random()
   limit 1;
$$;
revoke all on function public.parosa_pick_waiter(uuid) from public;

-- an order on a table nobody is looking after → give it a waiter
create or replace function public.parosa_auto_waiter() returns trigger
language plpgsql security definer set search_path = public as $$
declare w uuid;
begin
  if new.session_id is null then return null; end if;
  if exists (select 1 from table_sessions where id = new.session_id and waiter_id is null and status = 'open') then
    w := parosa_pick_waiter(new.restaurant_id);
    if w is not null then
      update table_sessions set waiter_id = w where id = new.session_id and waiter_id is null;
    end if;
  end if;
  return null;
exception when others then
  return null; -- never block an order
end $$;
drop trigger if exists trg_auto_waiter on public.orders;
create trigger trg_auto_waiter after insert on public.orders
  for each row execute function public.parosa_auto_waiter();

-- a table got a (new) waiter → alert that waiter's phone
create or replace function public.parosa_waiter_alert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.waiter_id is null or new.waiter_id is not distinct from old.waiter_id or new.status <> 'open' then return null; end if;
  -- "On my way" on a call: the waiter took the table themselves
  if old.waiter_call_at is not null and new.waiter_call_at is null then return null; end if;
  insert into staff_alerts (restaurant_id, staff_id, session_id, table_name, order_no)
  values (
    new.restaurant_id, new.waiter_id, new.id,
    coalesce((select t.name from restaurant_tables t where t.id = new.table_id), new.table_code),
    (select o.order_no from orders o where o.session_id = new.id order by o.created_at desc limit 1)
  );
  return null;
exception when others then
  return null;
end $$;
drop trigger if exists trg_waiter_alert on public.table_sessions;
create trigger trg_waiter_alert after update of waiter_id on public.table_sessions
  for each row execute function public.parosa_waiter_alert();

-- the waiter's phone: "I'm on duty" + new tables assigned to me
create or replace function public.staff_assignments(p_restaurant uuid, p_code text, p_staff uuid)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not parosa_staff_ok(p_restaurant, p_code, p_staff) then return '[]'::json; end if;
  update staff set last_seen_at = now()
   where id = p_staff and (last_seen_at is null or last_seen_at < now() - interval '1 minute');
  return coalesce((
    select json_agg(json_build_object(
      'id', a.id, 'session_id', a.session_id, 'table_name', a.table_name,
      'order_no', a.order_no, 'at', a.created_at
    ) order by a.created_at)
    from staff_alerts a join table_sessions s on s.id = a.session_id
    where a.staff_id = p_staff and a.seen_at is null and s.status = 'open' and s.waiter_id = p_staff
      and a.created_at > now() - interval '12 hours'
  ), '[]'::json);
end $$;
grant execute on function public.staff_assignments(uuid, text, uuid) to anon, authenticated;

create or replace function public.staff_assignment_seen(p_restaurant uuid, p_code text, p_staff uuid, p_alert uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not parosa_staff_ok(p_restaurant, p_code, p_staff) then return false; end if;
  update staff_alerts set seen_at = now() where id = p_alert and staff_id = p_staff and seen_at is null;
  return found;
end $$;
grant execute on function public.staff_assignment_seen(uuid, text, uuid, uuid) to anon, authenticated;

notify pgrst, 'reload schema';

select 'auto waiter ok' as result;
