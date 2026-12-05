begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create table if not exists public.event_sales_monthly_payments (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id),
  promoter_id uuid not null references public.event_sales_promoters(id),
  month date not null check (extract(day from month)=1),
  amount_cents bigint not null check (amount_cents>0),
  reference text not null check (length(reference) between 3 and 120),
  request_id uuid not null unique,
  recorded_by uuid not null references auth.users(id),
  recorded_at timestamptz not null default now()
);
create unique index if not exists event_sales_monthly_payments_reference_key on public.event_sales_monthly_payments(lower(reference));
create index if not exists event_sales_monthly_payments_promoter_idx on public.event_sales_monthly_payments(promoter_id,month);
alter table public.event_sales_monthly_payments enable row level security;
revoke all on public.event_sales_monthly_payments from public,anon,authenticated;

create or replace function public.event_sales_month(input text) returns date
language plpgsql stable set search_path=pg_catalog as $$
declare
  current_month date := date_trunc('month',now() at time zone 'America/Sao_Paulo')::date;
  target_month date;
begin
  if input is null or input='' then return current_month; end if;
  if input !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception 'Selecione um mês válido'; end if;
  target_month := (input||'-01')::date;
  if target_month>current_month then raise exception 'Selecione um mês que já começou'; end if;
  return target_month;
end$$;
revoke all on function public.event_sales_month(text) from public,anon,authenticated;

create or replace function public.event_sales_monthly_outstanding(event_key uuid,promoter_key uuid) returns bigint
language sql stable set search_path=pg_catalog as $$
  with start_month as (
    select min(effective_month) as month from public.event_sales_monthly_policies
    where event_id=event_key and superseded_at is null
  ), closed_periods as (
    select active_month::date as month from start_month
    cross join lateral generate_series(month::timestamp,
      date_trunc('month',now() at time zone 'America/Sao_Paulo')-interval '1 month',interval '1 month') active_month
  )
  select greatest(
    coalesce((select sum(e.commission_cents) from closed_periods p
      cross join lateral public.event_sales_monthly_earned(event_key,p.month) e where e.payee_id=promoter_key),0) -
    coalesce((select sum(amount_cents) from public.event_sales_monthly_payments
      where event_id=event_key and promoter_id=promoter_key),0),
    0
  )::bigint;
$$;
revoke all on function public.event_sales_monthly_outstanding(uuid,uuid) from public,anon,authenticated;

create or replace function public.event_sales_monthly_summaries(event_key uuid,target_month date,target_promoter uuid default null)
returns table(payee_id uuid,name text,parent_id uuid,tickets bigint,own_cents bigint,first_cents bigint,second_cents bigint,
  total_cents bigint,pending_cents bigint,available_cents bigint,paid_cents bigint,own_rate_bps integer,sales_cents bigint)
language sql stable set search_path=pg_catalog as $$
  with earned as (
    select p.id,p.invited_name,p.recruited_by_id,
      coalesce(sum(e.tickets) filter(where e.level=0),0)::bigint as tickets,
      coalesce(sum(e.commission_cents) filter(where e.level=0),0)::bigint as own_cents,
      coalesce(sum(e.commission_cents) filter(where e.level=1),0)::bigint as first_cents,
      coalesce(sum(e.commission_cents) filter(where e.level=2),0)::bigint as second_cents,
      coalesce(sum(e.commission_cents),0)::bigint as total_cents,
      coalesce(max(e.rate_bps) filter(where e.level=0),0) as own_rate_bps,
      coalesce(sum(e.sales_cents) filter(where e.level=0),0)::bigint as sales_cents
    from public.event_sales_promoters p
    left join public.event_sales_monthly_earned(event_key,target_month) e on e.payee_id=p.id
    where p.event_id=event_key and p.user_id is not null and p.accepted_at is not null
      and (target_promoter is null or p.id=target_promoter)
    group by p.id
  ), payments as (
    select p.promoter_id,sum(p.amount_cents)::bigint as paid_cents
    from public.event_sales_monthly_payments p
    where p.event_id=event_key and p.month=target_month
    group by p.promoter_id
  )
  select e.id,e.invited_name,e.recruited_by_id,e.tickets,e.own_cents,e.first_cents,e.second_cents,e.total_cents,
    case when target_month=public.event_sales_month(null) then e.total_cents else 0 end,
    case when target_month<public.event_sales_month(null) and e.total_cents>coalesce(p.paid_cents,0)
      then least(e.total_cents-coalesce(p.paid_cents,0),public.event_sales_monthly_outstanding(event_key,e.id)) else 0 end,
    coalesce(p.paid_cents,0),e.own_rate_bps,e.sales_cents
  from earned e left join payments p on p.promoter_id=e.id;
$$;
revoke all on function public.event_sales_monthly_summaries(uuid,date,uuid) from public,anon,authenticated;

create or replace function public.event_sales_monthly_members(target uuid,target_month date) returns jsonb
language sql stable set search_path=pg_catalog as $$
  with member as (
    select p.id,p.invited_name,p.recruited_by_id,p.event_id,1 as level
    from public.event_sales_promoters p
    where p.recruited_by_id=target and p.accepted_at is not null
    union all
    select g.id,g.invited_name,g.recruited_by_id,g.event_id,2
    from public.event_sales_promoters p join public.event_sales_promoters g on g.recruited_by_id=p.id
    where p.recruited_by_id=target and g.accepted_at is not null
  ), event_context as (
    select p.event_id from public.event_sales_promoters p where p.id=target
  ), earned as (
    select e.* from event_context c cross join lateral public.event_sales_monthly_earned(c.event_id,target_month) e
    where e.payee_id=target and e.level in (1,2)
  ), context as (
    select selected.terms from event_context c
    cross join lateral public.event_sales_monthly_policy_for(c.event_id,target_month) selected
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'parent_id',m.recruited_by_id,'name',m.invited_name,'level',m.level,
    'tickets',coalesce(e.tickets,0),'bonus_cents',coalesce(e.commission_cents,0),'rate_bps',coalesce(e.rate_bps,0),
    'next_units',coalesce(e.next_units,case when e.seller_id is null then (
      select min((t->>'units')::integer) from context c
      cross join lateral jsonb_array_elements(c.terms->case when m.level=1 then 'first' else 'second' end) t
      where (t->>'units')::integer>0
    ) end)) order by m.level,m.invited_name,m.id),'[]'::jsonb)
  from member m left join earned e on e.seller_id=m.id and e.level=m.level;
$$;
revoke all on function public.event_sales_monthly_members(uuid,date) from public,anon,authenticated;

create or replace function public.event_sales_order_uses_monthly(order_key uuid,seller_key uuid,payee_key uuid) returns boolean
language sql stable set search_path=pg_catalog as $$
  select exists(
    select 1 from public.orders o
    cross join lateral (
      select max(h.created_at) as paid_at from public.order_status_history h
      where h.order_id=o.id and h.to_status='approved'
    ) approval
    cross join lateral (
      select p.id from public.event_sales_monthly_policies p
      where p.event_id=o.event_id and p.superseded_at is null and p.effective_from<=approval.paid_at
      order by p.effective_month desc limit 1
    ) policy
    join public.event_sales_monthly_acceptances seller on seller.policy_id=policy.id
      and seller.promoter_id=seller_key and seller.accepted_at<=approval.paid_at
    join public.event_sales_monthly_acceptances payee on payee.policy_id=policy.id
      and payee.promoter_id=payee_key and payee.accepted_at<=approval.paid_at
    where o.id=order_key
  );
$$;
revoke all on function public.event_sales_order_uses_monthly(uuid,uuid,uuid) from public,anon,authenticated;

create or replace function public.event_sales_legacy_totals(target uuid,previous_orders jsonb) returns jsonb
language sql stable set search_path=pg_catalog as $$
  with direct as (
    select coalesce(sum((row_data->>'commissionCents')::bigint),0) as cents
    from jsonb_array_elements(previous_orders) row_data
    where (row_data->>'commissionCents')::bigint>0
      and not public.event_sales_order_uses_monthly((row_data->>'id')::uuid,target,target)
  ), descendants as (
    select p.id,p.accepted_at,p.event_id from public.event_sales_promoters p
      where p.recruited_by_id=target
    union all
    select g.id,g.accepted_at,g.event_id from public.event_sales_promoters d
      join public.event_sales_promoters g on g.recruited_by_id=d.id where d.recruited_by_id=target
  ), team as (
    select coalesce(sum(round(greatest(o.subtotal_cents-o.discount_cents,0)::numeric*50/10000)),0) as cents
    from descendants d
    join public.event_sales_attributions a on a.promoter_id=d.id and a.created_at>=d.accepted_at
    join public.orders o on o.id=a.order_id and o.event_id=d.event_id
    join public.event_sales_promoters recipient on recipient.id=target
    where o.user_id is distinct from recipient.user_id
      and o.status='approved' and not o.payment_review and o.test_archived_at is null
      and o.quantity>0 and o.total_cents>0 and o.subtotal_cents>o.discount_cents
      and exists (select 1 from public.payments p where p.order_id=o.id and p.provider='mercadopago'
        and p.provider_id=o.payment_id and p.status='approved' and p.amount_cents=o.total_cents and p.currency='BRL')
      and exists (select 1 from public.order_status_history h where h.order_id=o.id and h.to_status='approved')
      and not exists (select 1 from public.refunds r where r.order_id=o.id and r.status='approved' and r.amount_cents>0)
      and not public.event_sales_order_uses_monthly(o.id,d.id,target)
  )
  select jsonb_build_object('own_cents',direct.cents,'bonus_cents',team.cents) from direct cross join team;
$$;
revoke all on function public.event_sales_legacy_totals(uuid,jsonb) from public,anon,authenticated;

create or replace function public.event_sales_monthly_report(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  event_key uuid := (payload->>'eventId')::uuid;
  promoter_key uuid := (payload->>'promoterId')::uuid;
  target_month date := public.event_sales_month(payload->>'month');
  level_filter integer := (payload->>'level')::integer;
  recorded public.event_sales_monthly_payments;
  payment_request uuid;
  available bigint;
  payment_amount bigint;
  payment_reference text;
  selected public.event_sales_monthly_policies;
  result jsonb;
begin
  perform public.promoter_require_owner();
  if not exists(select 1 from public.events where id=event_key) then raise exception 'Evento não encontrado'; end if;
  if action='record_payment' then
    if target_month>=public.event_sales_month(null) then raise exception 'O saldo fica disponível após o mês encerrar'; end if;
    if coalesce(payload->>'amountCents','') !~ '^[1-9][0-9]{0,11}$' then raise exception 'Informe o valor do pagamento em centavos'; end if;
    payment_amount := (payload->>'amountCents')::bigint;
    payment_request := (payload->>'requestId')::uuid;
    payment_reference := btrim(payload->>'reference');
    if payment_reference is null or length(payment_reference) not between 3 and 120 or payment_request is null
      then raise exception 'Informe a referência do comprovante'; end if;
    perform 1 from public.events where id=event_key for update;
    select * into recorded from public.event_sales_monthly_payments where request_id=payment_request;
    if found then
      if recorded.event_id<>event_key or recorded.promoter_id is distinct from promoter_key or recorded.month<>target_month
        or recorded.amount_cents<>payment_amount or recorded.reference<>payment_reference then
        raise exception 'Este registro já foi usado para outro pagamento';
      end if;
      return jsonb_build_object('id',recorded.id,'ok',true);
    end if;
    select s.available_cents into available from public.event_sales_monthly_summaries(event_key,target_month,promoter_key) s
      where s.payee_id=promoter_key;
    if coalesce(available,0)<payment_amount then raise exception 'O pagamento excede o saldo disponível'; end if;
    if exists (select 1 from public.event_sales_monthly_payments where lower(reference)=lower(payment_reference))
      then raise exception 'Este comprovante já está registrado'; end if;
    insert into public.event_sales_monthly_payments(event_id,promoter_id,month,amount_cents,reference,request_id,recorded_by)
      values(event_key,promoter_key,target_month,payment_amount,payment_reference,payment_request,auth.uid())
      returning * into recorded;
    return jsonb_build_object('id',recorded.id,'ok',true);
  end if;
  if action is distinct from 'report' then raise exception 'Ação inválida'; end if;
  if level_filter is not null and level_filter not between 0 and 2 then raise exception 'Selecione um nível válido'; end if;
  selected := public.event_sales_monthly_policy_for(event_key,target_month);
  with summary as materialized (
    select * from public.event_sales_monthly_summaries(event_key,target_month)
  ), receipts as (
    select public.event_sales_monthly_receipts(event_key,target_month) as data
  )
  select r.data || jsonb_build_object(
    'month',to_char(target_month,'YYYY-MM'),'current',to_jsonb(selected),'closed',target_month<public.event_sales_month(null),
    'commission_cents',coalesce((select sum(total_cents) from summary),0),
    'revenue_cents',coalesce((r.data->>'net_ticket_cents')::bigint,0)-coalesce((select sum(total_cents) from summary),0),
    'registered',coalesce((select jsonb_agg(jsonb_build_object('id',s.payee_id,'name',s.name,'parent_id',s.parent_id)
      order by s.name,s.payee_id) from summary s),'[]'::jsonb),
    'rows',coalesce((select jsonb_agg(to_jsonb(s) order by s.total_cents desc,s.name,s.payee_id)
      from summary s where (promoter_key is null or s.payee_id=promoter_key)
        and (level_filter is null or (case level_filter when 0 then s.own_cents when 1 then s.first_cents else s.second_cents end)>0)),'[]'::jsonb),
    'history',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'promoter_id',p.promoter_id,'name',s.name,
      'amount_cents',p.amount_cents,'recorded_at',p.recorded_at,'reference',p.reference) order by p.recorded_at desc,p.id)
      from public.event_sales_monthly_payments p join summary s on s.payee_id=p.promoter_id
      where p.event_id=event_key and p.month=target_month and (promoter_key is null or p.promoter_id=promoter_key)),'[]'::jsonb),
    'rewards',coalesce((select jsonb_agg(jsonb_build_object('payee_id',s.payee_id,'name',s.name,
      'units',(reward->>'units')::integer,'title',reward->>'title') order by s.name,(reward->>'units')::integer)
      from summary s cross join lateral jsonb_array_elements(selected.terms->'rewards') reward
      where s.tickets>=(reward->>'units')::integer and (promoter_key is null or s.payee_id=promoter_key)),'[]'::jsonb)
  ) into result from receipts r;
  return result;
end$$;
revoke all on function public.event_sales_monthly_report(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_monthly_report(text,jsonb) to authenticated;

do $$begin
  if to_regprocedure('public.event_sales_promoters_api_v035(text,jsonb)') is null then
    alter function public.event_sales_promoters_api(text,jsonb) rename to event_sales_promoters_api_v035;
  end if;
  if to_regprocedure('public.event_sales_invite_info_v035(uuid)') is null then
    alter function public.event_sales_invite_info(uuid) rename to event_sales_invite_info_v035;
  end if;
end$$;
revoke all on function public.event_sales_promoters_api_v035(text,jsonb) from public,anon,authenticated;
revoke all on function public.event_sales_invite_info_v035(uuid) from public,anon,authenticated;

create or replace function public.event_sales_invite_info(secret uuid) returns jsonb
language sql stable security definer set search_path=pg_catalog as $$
  select public.event_sales_invite_info_v035(secret) ||
    coalesce(jsonb_build_object('monthlyAgreement',case when active.id is not null and p.user_id is null
      then jsonb_build_object('id',active.id,'terms',active.terms,'effectiveFrom',active.effective_from) end),'{}'::jsonb)
  from public.event_sales_promoters p
  left join lateral public.event_sales_monthly_policy_for(p.event_id,public.event_sales_month(null)) active on true
  where p.invite_secret=secret;
$$;
revoke all on function public.event_sales_invite_info(uuid) from public,anon,authenticated;
grant execute on function public.event_sales_invite_info(uuid) to anon,authenticated;

create or replace function public.event_sales_promoters_api(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  target_month date;
  current_month date := public.event_sales_month(null);
  as_of timestamptz;
  result jsonb;
  person public.event_sales_promoters;
  policy public.event_sales_monthly_policies;
begin
  if action='accept_monthly' then
    if payload->'accepted' is distinct from 'true'::jsonb then raise exception 'Confirme o aceite das regras mensais'; end if;
    perform public.event_sales_accept_monthly((payload->>'id')::uuid,(payload->>'policyId')::uuid,payload->'terms');
    return jsonb_build_object('ok',true);
  end if;
  if action='join' and payload->'accepted'='true'::jsonb and auth.uid() is not null then
    select * into person from public.event_sales_promoters p where p.invite_secret=(payload->>'secret')::uuid;
    if person.id is not null and person.user_id is null then
      perform 1 from public.events where id=person.event_id for update;
      as_of := clock_timestamp();
      select p.* into policy from public.event_sales_monthly_policies p
      where p.event_id=person.event_id and p.superseded_at is null and p.effective_from<=as_of
      order by p.effective_month desc limit 1;
      if policy.id is not null and (
        (payload->>'monthlyPolicyId')::uuid is distinct from policy.id
        or payload->'monthlyTerms' is distinct from policy.terms
      ) then raise exception 'Confira e aceite as regras mensais do convite atualizado'; end if;
    end if;
    result := public.event_sales_promoters_api_v035(action,payload);
    if policy.id is not null then perform public.event_sales_accept_monthly(person.id,policy.id,policy.terms); end if;
    return result;
  end if;

  result := public.event_sales_promoters_api_v035(action,payload);
  if action not in ('mine','list','by_promoter') then return result; end if;
  target_month := public.event_sales_month(payload->>'month');
  return (
    with visible as materialized (
      select row_data,list_index,p.id,p.event_id,p.user_id from
        jsonb_array_elements(result) with ordinality as listed(row_data,list_index)
        join public.event_sales_promoters p on p.id=(row_data->>'id')::uuid
    ), involved_events as (
      select distinct event_id from visible where user_id is not null
    ), monthly as materialized (
      select c.event_id,s.* from involved_events c
      cross join lateral public.event_sales_monthly_policy_for(c.event_id,current_month) a
      cross join lateral public.event_sales_monthly_summaries(c.event_id,target_month,null) s
      where a.id is not null and (action<>'mine' or exists(select 1 from visible v where v.id=s.payee_id))
    )
    select coalesce(jsonb_agg(p.row_data ||
      case when active.id is not null and p.user_id is not null then jsonb_build_object(
        'monthly_agreement',jsonb_build_object('id',active.id,'terms',active.terms,'effectiveFrom',active.effective_from,
          'accepted',exists(select 1 from public.event_sales_monthly_acceptances a where a.policy_id=active.id and a.promoter_id=p.id)),
        'monthly_terms',selected.terms,'commission_month',to_char(target_month,'YYYY-MM'),
        'monthly_commissions',to_jsonb(s)||jsonb_build_object('month',to_char(target_month,'YYYY-MM')),
        'legacy_commissions',public.event_sales_legacy_totals(p.id,p.row_data->'orders'),
        'network_members',case when action='mine' then public.event_sales_monthly_members(p.id,target_month) end
      ) || case when selected.id is not null then jsonb_build_object(
        'tickets',s.tickets,'monthly_own_sales_cents',s.sales_cents,'sales_cents',s.sales_cents,'commission_cents',s.own_cents,
        'network_bonus_cents',s.first_cents+s.second_cents,
        'network_levels',jsonb_build_array(jsonb_build_object('level',1,'bonus_cents',s.first_cents),
                                        jsonb_build_object('level',2,'bonus_cents',s.second_cents)),
        'orders',coalesce((select jsonb_agg(order_entry-'commissionCents' order by entry_index)
          from jsonb_array_elements(p.row_data->'orders') with ordinality entries(order_entry,entry_index)),'[]'::jsonb)
      ) else '{}'::jsonb end
      else '{}'::jsonb end order by p.list_index),'[]'::jsonb)
    from visible p
    left join lateral public.event_sales_monthly_policy_for(p.event_id,current_month) active on true
    left join lateral public.event_sales_monthly_policy_for(p.event_id,target_month) selected on true
    left join monthly s on s.event_id=p.event_id and s.payee_id=p.id
  );
end$$;
revoke all on function public.event_sales_promoters_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_promoters_api(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
