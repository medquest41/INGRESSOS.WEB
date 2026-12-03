begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table public.event_sales_promoters
  add column if not exists commission_tiers jsonb not null default '[]'::jsonb;

create or replace function public.validate_event_sales_tiers(base_bps integer, tiers jsonb) returns void
language plpgsql immutable set search_path=pg_catalog as $$
declare
  tier jsonb;
  last_units integer := 0;
  last_rate integer := base_bps;
  units integer;
  rate integer;
begin
  if base_bps is null or base_bps < 1 or base_bps > 10000
     or jsonb_typeof(tiers) is distinct from 'array' then
    raise exception 'Informe a comissão inicial e as faixas de comissão';
  end if;
  if jsonb_array_length(tiers) not between 1 and (10000-base_bps) then
    raise exception 'Informe pelo menos uma faixa com percentual maior que a comissão inicial e até 100%%';
  end if;
  for tier in select value from jsonb_array_elements(tiers) loop
    if jsonb_typeof(tier->'units') is distinct from 'number'
       or jsonb_typeof(tier->'rateBps') is distinct from 'number'
       or (tier->>'units') !~ '^[0-9]{1,10}$'
       or (tier->>'rateBps') !~ '^[0-9]{1,5}$'
       or (tier->>'units')::bigint > 2147483647 then
      raise exception 'Informe quantidades inteiras e percentuais válidos em todas as faixas';
    end if;
    units := (tier->>'units')::integer;
    rate := (tier->>'rateBps')::integer;
    if units <= last_units or rate <= last_rate or rate > 10000 then
      raise exception 'As quantidades e os percentuais das faixas precisam subir em cada linha';
    end if;
    last_units := units;
    last_rate := rate;
  end loop;
end;
$$;
revoke all on function public.validate_event_sales_tiers(integer,jsonb) from public,anon,authenticated;

create or replace function public.event_sales_progressive_terms(base_bps integer, tiers jsonb) returns jsonb
language sql immutable set search_path=pg_catalog as $$
  select jsonb_build_object('mode','percent','value',base_bps,'tiers',tiers,'strategy','progressive');
$$;
revoke all on function public.event_sales_progressive_terms(integer,jsonb) from public,anon,authenticated;

create or replace function public.event_sales_invite_info(secret uuid) returns jsonb
language sql stable security definer set search_path=pg_catalog,public as $$
  select jsonb_build_object('name',p.invited_name,'eventTitle',e.title,'eventId',e.id,'mode',p.commission_mode,
    'value',p.commission_value,'available',p.active and not e.archived,'claimed',p.user_id is not null)
    || case when p.commission_tiers <> '[]'::jsonb then jsonb_build_object(
      'tiers',p.commission_tiers,'acceptanceTerms',public.event_sales_progressive_terms(p.commission_value,p.commission_tiers))
      else '{}'::jsonb end
  from public.event_sales_promoters p join public.events e on e.id=p.event_id where p.invite_secret=secret;
$$;
revoke all on function public.event_sales_invite_info(uuid) from public,anon,authenticated;
grant execute on function public.event_sales_invite_info(uuid) to anon,authenticated;

-- This read-only calculation uses settlement order and ignores sales removed by reversals or review.
create or replace function public.event_sales_progressive_totals(target uuid, base_bps integer, tiers jsonb) returns jsonb
language sql stable set search_path=pg_catalog,public as $$
  with purchases as materialized (
    select o.id,o.created_at,o.status,o.quantity,greatest(o.subtotal_cents-o.discount_cents,0) as net_cents,
      case when o.status='approved' and not o.payment_review and o.test_archived_at is null
        and o.quantity>0 and o.total_cents>0 and o.subtotal_cents>o.discount_cents
        and exists(select 1 from public.payments p where p.order_id=o.id and p.provider='mercadopago'
          and p.provider_id=o.payment_id and p.status='approved' and p.amount_cents=o.total_cents and p.currency='BRL')
        and not exists(select 1 from public.refunds r where r.order_id=o.id and r.status='approved' and r.amount_cents>0)
      then (select max(h.created_at) from public.order_status_history h where h.order_id=o.id and h.to_status='approved')
      end as confirmed_at
    from public.event_sales_attributions a join public.orders o on o.id=a.order_id
    where a.promoter_id=target
  ), milestones as (
    select (tier->>'units')::integer as units,(tier->>'rateBps')::integer as rate
    from jsonb_array_elements(tiers) as t(tier)
  ), increases as (
    select units,rate-lag(rate,1,base_bps) over(order by units) as delta from milestones
  ), ranked as (
    select p.*,sum(p.quantity) over(order by p.confirmed_at,p.id rows unbounded preceding) as last_unit
    from purchases p where p.confirmed_at is not null
  ), earned as (
    select r.id,round(r.net_cents::numeric*(base_bps::numeric*r.quantity+coalesce((
      select sum(i.delta::numeric * greatest(r.last_unit-greatest(i.units-1,r.last_unit-r.quantity),0))
      from increases i where i.units<=r.last_unit
    ),0))/(r.quantity::numeric*10000))::bigint as cents
    from ranked r
  )
  select jsonb_build_object(
    'tickets',coalesce(sum(p.quantity) filter(where e.id is not null),0),
    'sales_cents',coalesce(sum(p.net_cents) filter(where e.id is not null),0),
    'commission_cents',coalesce(sum(e.cents),0),
    'orders',coalesce(jsonb_agg(jsonb_build_object('id',p.id,'createdAt',p.created_at,'status',p.status,
      'quantity',p.quantity,'salesCents',p.net_cents,'commissionCents',coalesce(e.cents,0))
      order by p.created_at desc,p.id),'[]'::jsonb))
  from purchases p left join earned e on e.id=p.id;
$$;
revoke all on function public.event_sales_progressive_totals(uuid,integer,jsonb) from public,anon,authenticated;

-- Retain the released API and its authorization checks for existing contracts and attribution.
do $$ begin
  if to_regprocedure('public.event_sales_promoters_api_v032(text,jsonb)') is null then
    alter function public.event_sales_promoters_api(text,jsonb) rename to event_sales_promoters_api_v032;
  end if;
end $$;
revoke all on function public.event_sales_promoters_api_v032(text,jsonb) from public,anon,authenticated;

create or replace function public.event_sales_promoters_api(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  response jsonb;
  terms jsonb;
  base_bps integer;
  person public.event_sales_promoters;
begin
  if action='create_tiered' then
    if payload->>'mode' is distinct from 'percent' then raise exception 'As faixas usam comissão percentual'; end if;
    base_bps := (payload->>'value')::integer;
    perform public.validate_event_sales_tiers(base_bps,payload->'tiers');
    response := public.event_sales_promoters_api_v032('create',payload);
    -- The organizer's agreed tiers are set at invitation creation; no client action updates them.
    update public.event_sales_promoters set commission_tiers=payload->'tiers' where id=(response->>'id')::uuid;
    return response;
  end if;

  if action='join' and (payload->>'accepted')::boolean is true and auth.uid() is not null then
    select * into person from public.event_sales_promoters where invite_secret=(payload->>'secret')::uuid for update;
    if person.active and (person.user_id is null or person.user_id=auth.uid()) and person.commission_tiers<>'[]'::jsonb then
      terms := public.event_sales_progressive_terms(person.commission_value,person.commission_tiers);
      if payload->'acceptanceTerms' is distinct from terms then raise exception 'Atualize o convite e confira as faixas de comissão antes de aceitar'; end if;
    end if;
  end if;

  response := public.event_sales_promoters_api_v032(action,payload);
  if action not in ('list','mine','by_promoter') then return response; end if;

  select coalesce(jsonb_agg(row_data || case when p.commission_tiers<>'[]'::jsonb then
      public.event_sales_progressive_totals(p.id,p.commission_value,p.commission_tiers) ||
      jsonb_build_object('commission_tiers',p.commission_tiers,'commission_strategy','progressive')
      else '{}'::jsonb end order by list_index),'[]'::jsonb) into response
  from jsonb_array_elements(response) with ordinality as listed(row_data,list_index)
  join public.event_sales_promoters p on p.id=(row_data->>'id')::uuid;
  return response;
end;
$$;
revoke all on function public.event_sales_promoters_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_promoters_api(text,jsonb) to authenticated;
commit;
