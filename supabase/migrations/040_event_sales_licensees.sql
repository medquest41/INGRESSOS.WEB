begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- The legacy roster breaks down the existing 034 bonus by enrolled member.
create or replace function public.event_sales_legacy_network_members(target uuid)
returns jsonb language sql stable set search_path=pg_catalog as $$
  with payee as (
    select p.id,p.event_id,p.user_id
    from public.event_sales_promoters p
    where p.id=target and p.user_id is not null and p.accepted_at is not null
  ), first_level as (
    select p.id,p.recruited_by_id,p.invited_name,p.accepted_at,p.event_id
    from payee join public.event_sales_promoters p on p.recruited_by_id=payee.id and p.event_id=payee.event_id
    where p.user_id is not null and p.accepted_at is not null
  ), members as (
    select p.id,p.recruited_by_id,p.invited_name,p.accepted_at,1 as level from first_level p
    union all
    select g.id,g.recruited_by_id,g.invited_name,g.accepted_at,2
    from first_level p join public.event_sales_promoters g on g.recruited_by_id=p.id and g.event_id=p.event_id
    where g.user_id is not null and g.accepted_at is not null and g.id<>target
  ), totals as (
    select m.id,sum(o.quantity) as tickets,
      sum(round((o.subtotal_cents-o.discount_cents)::numeric*50/10000)) as bonus_cents
    from members m
    join public.event_sales_attributions a on a.promoter_id=m.id and a.created_at>=m.accepted_at
    join public.orders o on o.id=a.order_id
    join payee on payee.event_id=o.event_id
    where o.user_id is distinct from payee.user_id
      and o.status='approved' and not o.payment_review and o.test_archived_at is null
      and o.quantity>0 and o.total_cents>0 and o.subtotal_cents>o.discount_cents
      and exists (
        select 1 from public.payments p where p.order_id=o.id and p.provider='mercadopago'
          and p.provider_id=o.payment_id and p.status='approved' and p.amount_cents=o.total_cents and p.currency='BRL'
      )
      and exists (
        select 1 from public.order_status_history h where h.order_id=o.id and h.to_status='approved'
      )
      and not exists (
        select 1 from public.refunds r where r.order_id=o.id and r.status='approved' and r.amount_cents>0
      )
    group by m.id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',m.id,'parent_id',m.recruited_by_id,'name',m.invited_name,'level',m.level,
    'tickets',coalesce(t.tickets,0),'bonus_cents',coalesce(t.bonus_cents,0),'rate_bps',50
  ) order by m.level,m.invited_name,m.id),'[]'::jsonb)
  from members m left join totals t on t.id=m.id;
$$;
revoke all on function public.event_sales_legacy_network_members(uuid) from public,anon,authenticated;

do $$begin
  if to_regprocedure('public.event_sales_promoters_api_v039(text,jsonb)') is null then
    alter function public.event_sales_promoters_api(text,jsonb) rename to event_sales_promoters_api_v039;
  end if;
end$$;
revoke all on function public.event_sales_promoters_api_v039(text,jsonb) from public,anon,authenticated;

create or replace function public.event_sales_promoters_api(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  result jsonb;
begin
  result := public.event_sales_promoters_api_v039(action,payload);
  if action is distinct from 'mine' then return result; end if;

  return (
    select coalesce(jsonb_agg(
      case when p.id is not null and not (listed.row_data ? 'network_members')
        then listed.row_data || jsonb_build_object('network_members',public.event_sales_legacy_network_members(p.id))
        else listed.row_data
      end order by listed.list_index
    ),'[]'::jsonb)
    from jsonb_array_elements(result) with ordinality as listed(row_data,list_index)
    left join public.event_sales_promoters p on p.id=(listed.row_data->>'id')::uuid and p.user_id=auth.uid()
  );
end$$;
revoke all on function public.event_sales_promoters_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_promoters_api(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
