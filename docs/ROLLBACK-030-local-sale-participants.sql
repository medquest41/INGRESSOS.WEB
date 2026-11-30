-- Roll back the website first so forms stop submitting individual names.
-- Existing orders, ticket holders, audit records and QR Codes are preserved.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';
set local search_path = pg_catalog;

do $$
declare
 function_signature text;
 saved_definition text;
begin
 for function_signature in
  select function_id::regprocedure::text
  from unnest(array[
   'public.local_sale_capabilities(uuid)'::regprocedure,
   'public.create_local_sale(uuid,integer,jsonb,uuid,boolean,boolean,integer,jsonb)'::regprocedure
  ]) as existing(function_id)
 loop
  select s.definition into saved_definition
  from ingressos_migration_audit.function_snapshots s
  where s.version = '030_local_sale_participants' and s.signature = function_signature;
  if saved_definition is null then
   raise exception 'Definição anterior da venda local não encontrada para %.', function_signature;
  end if;
  -- CREATE OR REPLACE retains the existing grants.
  execute saved_definition;
 end loop;
end
$$;

commit;
