begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
set local search_path = pg_catalog;

-- Preserve the production definitions and their access for a safe rollback.
insert into ingressos_migration_audit.function_snapshots(version, signature, definition, acl)
select '031_unit_sold_in_person', p.oid::regprocedure::text, pg_get_functiondef(p.oid), p.proacl::text
from pg_proc p
where p.oid in (
 'public.batch_remaining(uuid)'::regprocedure,
 'public.batch_open(uuid)'::regprocedure,
 'public.camarote_availability(uuid)'::regprocedure
)
on conflict do nothing;

alter table public.ticket_types
 add column if not exists sold_in_person boolean not null default false;

do $$begin
 if not exists (
  select 1 from pg_constraint
  where conrelid = 'public.ticket_types'::regclass and conname = 'sold_in_person_exclusive_unit'
 ) then
  alter table public.ticket_types add constraint sold_in_person_exclusive_unit
   check (not sold_in_person or (type in ('camarote', 'table') and capacity = 1 and details->>'numberedCategoryId' is null));
 end if;
end$$;

create or replace function public.batch_remaining(batch_id uuid) returns integer
language sql stable security definer set search_path = '' as $$
 select case when t.sold_in_person then 0 else greatest(0, t.capacity - coalesce((
  select sum(o.quantity) from public.orders o where o.ticket_type_id = t.id
   and (o.status = 'approved' or o.status = 'pending' and o.expires_at > now())
 ), 0))::integer end
 from public.ticket_types t
 join public.events e on e.id = t.event_id
 join public.organizations org on org.id = e.organization_id
 where t.id = batch_id and ((e.published and not e.archived and org.active)
  or public.can_access_event(e.id, array['admin','organizador','financeiro','checkin']));
$$;

create or replace function public.batch_open(batch_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select t.active and not t.sold_in_person
  and (t.starts_at is null or t.starts_at <= now()) and (t.ends_at is null or t.ends_at > now())
  and (not t.sequential or not exists (
   select 1 from public.ticket_types prev where prev.event_id = t.event_id and prev.sector = t.sector
    and prev.position < t.position and prev.active
    and (prev.starts_at is null or prev.starts_at <= now()) and (prev.ends_at is null or prev.ends_at > now())
    and public.batch_remaining(prev.id) > 0
  ))
 from public.ticket_types t where t.id = batch_id and public.batch_remaining(t.id) is not null;
$$;

create or replace function public.camarote_availability(target uuid) returns table(id uuid, status text)
language sql stable security definer set search_path = '' as $$
 select t.id, case
  when t.sold_in_person then 'sold'
  when not t.active then 'blocked'
  when exists (select 1 from public.orders o where o.ticket_type_id = t.id and o.status = 'approved') then 'sold'
  when exists (select 1 from public.orders o where o.ticket_type_id = t.id and o.status = 'pending' and o.expires_at > now()) then 'reserved'
  when not public.batch_open(t.id) then 'unavailable'
  else 'available'
 end
 from public.ticket_types t
 join public.events e on e.id = t.event_id
 join public.organizations org on org.id = e.organization_id
 where t.event_id = target and t.type = 'camarote' and
  ((e.published and not e.archived and org.active) or public.can_access_event(e.id, array['admin','organizador']));
$$;

-- A delayed checkout may have started before expiry and waited for the event
-- lock. Recheck the committed unit before reserving or issuing its tickets.
create or replace function public.guard_unit_sold_in_person_order() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  sold boolean;
begin
  if new.status not in ('pending','approved') then return new; end if;
  if tg_op = 'UPDATE' and new.ticket_type_id = old.ticket_type_id and new.status = old.status
   and not (new.status = 'pending' and new.expires_at > old.expires_at) then
   return new;
  end if;

  select t.sold_in_person into sold from public.ticket_types t where t.id = new.ticket_type_id for share;
  if sold then raise exception 'Esta unidade já foi vendida presencialmente.'; end if;
  return new;
end$$;

revoke all on function public.guard_unit_sold_in_person_order() from public, anon, authenticated;
drop trigger if exists guard_unit_sold_in_person_order on public.orders;
create trigger guard_unit_sold_in_person_order before insert or update of status, ticket_type_id, expires_at
 on public.orders for each row execute function public.guard_unit_sold_in_person_order();

create or replace function public.set_unit_sold_in_person(target uuid, batch_id uuid, sold boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  unit public.ticket_types%rowtype;
begin
  if sold is null then raise exception 'Informe se a unidade foi vendida presencialmente.'; end if;
  if not public.can_access_event(target, array['admin','organizador']) or not exists (
   select 1 from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null and not coalesce(u.is_anonymous, false)
  ) then raise exception 'Sem permissão para alterar a venda desta unidade.'; end if;

  -- Match the event-then-unit lock order used by online and local sales.
  perform 1 from public.events where id = target for update;
  if not public.can_access_event(target, array['admin','organizador']) then
   raise exception 'Sem permissão para alterar a venda desta unidade.';
  end if;
  select * into unit from public.ticket_types where id = batch_id and event_id = target for update;
  if unit.id is null or unit.type not in ('camarote','table') or unit.capacity <> 1
   or unit.details->>'numberedCategoryId' is not null or unit.details->>'retiredForSales' = 'true' then
   raise exception 'Escolha uma mesa ou camarote exclusivo cadastrado neste evento.';
  end if;
  if unit.sold_in_person = sold then return sold; end if;

  if sold and exists (
   select 1 from public.orders o where o.ticket_type_id = unit.id and
    (o.status = 'approved' or o.status = 'pending' and (o.expires_at > clock_timestamp() or o.payment_review))
  ) then
   raise exception 'Esta unidade já tem uma venda ou reserva em andamento.';
  end if;

  update public.ticket_types set sold_in_person = sold where id = unit.id;
  insert into public.audit_log(event_id, actor, action)
  values(target, auth.uid(), 'unit.sold_in_person.' || case when sold then 'set:' else 'cleared:' end || unit.id);
  return sold;
end$$;

revoke all on function public.set_unit_sold_in_person(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.set_unit_sold_in_person(uuid,uuid,boolean) to authenticated;
notify pgrst, 'reload schema';

commit;
