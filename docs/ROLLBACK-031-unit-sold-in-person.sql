-- Revert the website before running this transaction.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
set local search_path = pg_catalog;

drop function if exists public.set_unit_sold_in_person(uuid,uuid,boolean);

-- Preserve stock guards and public status if any sale is still marked.
-- Restore the exact pre-migration functions only when this is safe.
lock table public.ticket_types in share row exclusive mode;
do $$
declare
 function_signature text;
 saved_definition text;
begin
 if exists (select 1 from public.ticket_types where sold_in_person) then return; end if;
 for function_signature in
  select function_id::regprocedure::text
  from unnest(array[
   'public.batch_remaining(uuid)'::regprocedure,
   'public.batch_open(uuid)'::regprocedure,
   'public.camarote_availability(uuid)'::regprocedure
  ]) as existing(function_id)
 loop
  select s.definition into saved_definition
  from ingressos_migration_audit.function_snapshots s
  where s.version = '031_unit_sold_in_person' and s.signature = function_signature;
  if saved_definition is null then
   raise exception 'Definição anterior não encontrada para %.', function_signature;
  end if;
  execute saved_definition;
 end loop;
 drop trigger if exists guard_unit_sold_in_person_order on public.orders;
 drop function if exists public.guard_unit_sold_in_person_order();
end$$;

notify pgrst, 'reload schema';
commit;
