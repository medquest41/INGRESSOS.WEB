begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- A month is a São Paulo calendar month. Use the recorded approval, not reservation time.
create or replace function public.event_sales_monthly_verified_orders(target_event uuid,target_month date)
returns table(
  order_id uuid,buyer_id uuid,confirmed_at timestamptz,quantity integer,gross_total_cents bigint,net_ticket_cents bigint
)
language sql stable set search_path=pg_catalog as $$
  with month_bounds as (
    select date_trunc('month',target_month::timestamp) at time zone 'America/Sao_Paulo' as starts_at,
      (date_trunc('month',target_month::timestamp)+interval '1 month') at time zone 'America/Sao_Paulo' as ends_at
  )
  select o.id,o.user_id,h.confirmed_at,o.quantity,o.total_cents::bigint,greatest(o.subtotal_cents-o.discount_cents,0)::bigint
  from public.orders o
  cross join month_bounds m
  cross join lateral (
    select max(history.created_at) as confirmed_at
    from public.order_status_history history where history.order_id=o.id and history.to_status='approved'
  ) h
  where o.event_id=target_event and o.status='approved' and not o.payment_review and o.test_archived_at is null
    and o.quantity>0 and o.total_cents>0
    and h.confirmed_at>=m.starts_at and h.confirmed_at<m.ends_at
    and exists (
      select 1 from public.payments p where p.order_id=o.id and p.provider='mercadopago'
        and p.provider_id=o.payment_id and p.status='approved' and p.amount_cents=o.total_cents and p.currency='BRL'
    )
    and not exists (
      select 1 from public.refunds r where r.order_id=o.id and r.status='approved' and r.amount_cents>0
    );
$$;
revoke all on function public.event_sales_monthly_verified_orders(uuid,date) from public,anon,authenticated;

create or replace function public.event_sales_monthly_receipts(target_event uuid,target_month date)
returns jsonb language sql stable set search_path=pg_catalog as $$
  select jsonb_build_object(
    'gross_total_cents',coalesce(sum(o.gross_total_cents),0),
    'net_ticket_cents',coalesce(sum(o.net_ticket_cents),0)
  )
  from public.event_sales_monthly_verified_orders(target_event,target_month) o;
$$;
revoke all on function public.event_sales_monthly_receipts(uuid,date) from public,anon,authenticated;

create or replace function public.event_sales_monthly_earned(target_event uuid,target_month date)
returns table(
  payee_id uuid,seller_id uuid,parent_id uuid,seller_name text,level integer,tickets bigint,
  sales_cents bigint,commission_cents bigint,rate_bps integer,next_units integer
)
language sql stable set search_path=pg_catalog as $$
  with policy as materialized (
    select p.id,p.effective_from,p.terms
    from public.event_sales_monthly_policy_for(target_event,target_month) p
    where p.id is not null
  ), eligible as (
    select recipient.id as payee_id,seller.id as seller_id,seller.recruited_by_id as parent_id,
      seller.invited_name as seller_name,path.level,o.quantity,o.net_ticket_cents
    from public.event_sales_monthly_verified_orders(target_event,target_month) o
    join policy on o.confirmed_at>=policy.effective_from
    join public.event_sales_attributions a on a.order_id=o.order_id
    join public.event_sales_promoters seller on seller.id=a.promoter_id and seller.event_id=target_event
    join public.event_sales_monthly_acceptances seller_acceptance
      on seller_acceptance.policy_id=policy.id and seller_acceptance.promoter_id=seller.id
      and seller_acceptance.accepted_by=seller.user_id and o.confirmed_at>=seller_acceptance.accepted_at
    left join public.event_sales_promoters parent on parent.id=seller.recruited_by_id
      and parent.event_id=target_event and parent.id<>seller.id
    left join public.event_sales_promoters grandparent on grandparent.id=parent.recruited_by_id
      and grandparent.event_id=target_event and grandparent.id not in (seller.id,parent.id)
    cross join lateral (values (seller.id,0),(parent.id,1),(grandparent.id,2)) path(id,level)
    join public.event_sales_promoters recipient on recipient.id=path.id and recipient.event_id=target_event
    join public.event_sales_monthly_acceptances recipient_acceptance
      on recipient_acceptance.policy_id=policy.id and recipient_acceptance.promoter_id=recipient.id
      and recipient_acceptance.accepted_by=recipient.user_id and o.confirmed_at>=recipient_acceptance.accepted_at
    where o.net_ticket_cents>0 and o.buyer_id is distinct from recipient.user_id
  ), milestones as (
    select term.level,(tier.value->>'units')::integer as units,
      least(term.cap_bps,greatest((tier.value->>'rateBps')::integer,0)) as rate_bps
    from policy
    cross join (values ('own',0,2500),('first',1,500),('second',2,500)) term(key,level,cap_bps)
    cross join lateral jsonb_array_elements(policy.terms->term.key) tier(value)
  ), volumes as (
    select e.payee_id,e.seller_id,e.parent_id,e.seller_name,e.level,sum(e.quantity) as tickets,
      sum(e.net_ticket_cents)::bigint as sales_cents
    from eligible e
    group by e.payee_id,e.seller_id,e.parent_id,e.seller_name,e.level
  ), rates as (
    select v.*,
      coalesce((select m.rate_bps from milestones m where m.level=v.level and m.units<=v.tickets order by m.units desc limit 1),0) as rate_bps,
      (select min(m.units) from milestones m where m.level=v.level and m.units>v.tickets) as next_units
    from volumes v
  )
  -- The highest rate reached applies to each of that seller's eligible orders that month.
  select r.payee_id,r.seller_id,r.parent_id,r.seller_name,r.level,r.tickets,r.sales_cents,
    sum(floor(e.net_ticket_cents::numeric*r.rate_bps/10000))::bigint as commission_cents,r.rate_bps,r.next_units
  from rates r join eligible e on e.payee_id=r.payee_id and e.seller_id=r.seller_id and e.level=r.level
  group by r.payee_id,r.seller_id,r.parent_id,r.seller_name,r.level,r.tickets,r.sales_cents,r.rate_bps,r.next_units
  order by r.payee_id,r.level,r.seller_name,r.seller_id;
$$;
revoke all on function public.event_sales_monthly_earned(uuid,date) from public,anon,authenticated;

commit;
