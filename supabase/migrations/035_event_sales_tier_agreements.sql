begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table if not exists public.event_sales_tier_agreements (
  id uuid primary key default gen_random_uuid(),
  promoter_id uuid not null references public.event_sales_promoters(id),
  tiers jsonb not null check(jsonb_typeof(tiers)='array'),
  proposed_by uuid not null references auth.users(id),
  proposed_at timestamptz not null default clock_timestamp(),
  accepted_by uuid references auth.users(id),
  accepted_at timestamptz,
  withdrawn_at timestamptz,
  check ((accepted_at is null)=(accepted_by is null)),
  check (accepted_at is null or withdrawn_at is null)
);
create unique index if not exists event_sales_tier_agreements_pending_key
  on public.event_sales_tier_agreements(promoter_id) where accepted_at is null and withdrawn_at is null;
create index if not exists event_sales_tier_agreements_accepted_idx
  on public.event_sales_tier_agreements(promoter_id,accepted_at desc,id desc) where accepted_at is not null;
alter table public.event_sales_tier_agreements enable row level security;
revoke all on public.event_sales_tier_agreements from public,anon,authenticated;

create table if not exists public.event_sales_frozen_commissions (
  order_id uuid primary key references public.event_sales_attributions(order_id),
  revision_id uuid not null references public.event_sales_tier_agreements(id),
  commission_cents bigint not null check(commission_cents>=0),
  legacy_credit boolean not null
);
alter table public.event_sales_frozen_commissions enable row level security;
revoke all on public.event_sales_frozen_commissions from public,anon,authenticated;

-- Use the same verified-payment and reversal gates as progressive commissions in 033.
create or replace function public.event_sales_tier_order_state(target uuid)
returns table(
  order_id uuid,created_at timestamptz,status text,quantity integer,net_cents bigint,
  creditable boolean,confirmed_at timestamptz
)
language sql stable set search_path=pg_catalog as $$
  with purchases as (
    select o.id,o.created_at,o.status,o.quantity,greatest(o.subtotal_cents-o.discount_cents,0)::bigint as net_cents,
      coalesce(o.status='approved' and not o.payment_review and o.test_archived_at is null
        and not exists (select 1 from public.refunds r where r.order_id=o.id and r.status='approved' and r.amount_cents>0),
        false) as creditable,
      o.total_cents,o.payment_id
    from public.event_sales_attributions a join public.orders o on o.id=a.order_id
    where a.promoter_id=target
  )
  select q.id,q.created_at,q.status,q.quantity,q.net_cents,q.creditable,
    case when q.creditable and q.quantity>0 and q.total_cents>0 and q.net_cents>0 and exists (
      select 1 from public.payments p where p.order_id=q.id and p.provider='mercadopago'
        and p.provider_id=q.payment_id and p.status='approved' and p.amount_cents=q.total_cents and p.currency='BRL'
    ) then (
      select max(h.created_at) from public.order_status_history h where h.order_id=q.id and h.to_status='approved'
    ) end
  from purchases q;
$$;
revoke all on function public.event_sales_tier_order_state(uuid) from public,anon,authenticated;

create or replace function public.event_sales_agreed_tier_totals(target uuid,base_bps integer,tiers jsonb) returns jsonb
language sql stable set search_path=pg_catalog as $$
  with purchases as materialized (
    select * from public.event_sales_tier_order_state(target)
  ), milestones as (
    select (tier->>'units')::integer as units,(tier->>'rateBps')::integer as rate
    from jsonb_array_elements(tiers) as t(tier)
  ), increases as (
    select units,rate-lag(rate,1,base_bps) over(order by units) as delta from milestones
  ), ranked as (
    select p.*,sum(p.quantity) over(order by coalesce(p.confirmed_at,p.created_at),p.order_id rows unbounded preceding) as last_unit
    from purchases p
    left join public.event_sales_frozen_commissions f on f.order_id=p.order_id
    where p.creditable and (p.confirmed_at is not null or f.legacy_credit)
  ), earned as (
    select r.order_id,round(r.net_cents::numeric*(base_bps::numeric*r.quantity+coalesce((
      select sum(i.delta::numeric * greatest(r.last_unit-greatest(i.units-1,r.last_unit-r.quantity),0))
      from increases i where i.units<=r.last_unit
    ),0))/(r.quantity::numeric*10000))::bigint as cents
    from ranked r
    where not exists (select 1 from public.event_sales_frozen_commissions f where f.order_id=r.order_id)
  ), accounted as (
    select p.*,
      p.creditable and (p.confirmed_at is not null or coalesce(f.legacy_credit,false)) as counted,
      case when p.creditable and (p.confirmed_at is not null or coalesce(f.legacy_credit,false))
        then coalesce(f.commission_cents,e.cents,0) else 0 end as cents
    from purchases p
    left join public.event_sales_frozen_commissions f on f.order_id=p.order_id
    left join earned e on e.order_id=p.order_id
  )
  select jsonb_build_object(
    'tickets',coalesce(sum(p.quantity) filter(where p.counted),0),
    'sales_cents',coalesce(sum(p.net_cents) filter(where p.counted),0),
    'commission_cents',coalesce(sum(p.cents),0),
    'orders',coalesce(jsonb_agg(jsonb_build_object('id',p.order_id,'createdAt',p.created_at,'status',p.status,
      'quantity',p.quantity,'salesCents',p.net_cents,'commissionCents',p.cents)
      order by p.created_at desc,p.order_id),'[]'::jsonb))
  from accounted p;
$$;
revoke all on function public.event_sales_agreed_tier_totals(uuid,integer,jsonb) from public,anon,authenticated;

do $$begin
  if to_regprocedure('public.event_sales_promoters_api_v034(text,jsonb)') is null then
    alter function public.event_sales_promoters_api(text,jsonb) rename to event_sales_promoters_api_v034;
  end if;
end$$;
revoke all on function public.event_sales_promoters_api_v034(text,jsonb) from public,anon,authenticated;

create or replace function public.event_sales_promoters_api(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  actor uuid := auth.uid();
  promoter_id uuid;
  target_event uuid;
  requested_tiers jsonb;
  person public.event_sales_promoters;
  proposal public.event_sales_tier_agreements;
  current_agreement public.event_sales_tier_agreements;
  result jsonb;
begin
  if action in ('propose_tiers','withdraw_tier_change','accept_tiers') then
    if actor is null or not exists (
      select 1 from public.profiles p where p.id=actor and p.active
    ) then raise exception 'Entre em uma conta ativa'; end if;
    promoter_id := (payload->>'id')::uuid;
    if action='accept_tiers' then
      select p.event_id into target_event from public.event_sales_promoters p where p.id=promoter_id and p.user_id=actor;
      if target_event is null or not exists (
        select 1 from auth.users u where u.id=actor and u.email is not null
          and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
      ) then raise exception 'Entre com a conta confirmada do promotor para aceitar'; end if;
      if payload->'accepted' is distinct from 'true'::jsonb then raise exception 'Confirme o aceite das novas faixas'; end if;
      -- Serialize agreement acceptance with order creation and payment confirmation.
      perform 1 from public.events e where e.id=target_event for update;
    else
      target_event := (payload->>'eventId')::uuid;
      if not public.event_sales_owner(target_event) then raise exception 'Sem permissão para editar estas faixas'; end if;
      perform 1 from public.events e where e.id=target_event for share;
      if not public.event_sales_owner(target_event) then raise exception 'Sem permissão para editar estas faixas'; end if;
    end if;

    select * into person from public.event_sales_promoters p
      where p.id=promoter_id and p.event_id=target_event for update;
    if person.id is null or person.user_id is null or person.accepted_at is null or person.commission_mode<>'percent' then
      raise exception 'Selecione um promotor cadastrado com comissão percentual';
    end if;
    select * into current_agreement from public.event_sales_tier_agreements v
      where v.promoter_id=person.id and v.accepted_at is not null
      order by v.accepted_at desc,v.id desc limit 1;

    if action='propose_tiers' then
      if exists (select 1 from public.events e where e.id=target_event and e.archived) then
        raise exception 'O evento está arquivado';
      end if;
      requested_tiers := payload->'tiers';
      if requested_tiers is distinct from '[]'::jsonb then
        perform public.validate_event_sales_tiers(person.commission_value,requested_tiers);
      end if;
      select * into proposal from public.event_sales_tier_agreements v
        where v.promoter_id=person.id and v.accepted_at is null and v.withdrawn_at is null;
      if current_agreement.id is distinct from (payload->>'expectedRevision')::uuid then
        raise exception 'As faixas foram atualizadas. Recarregue o cadastro para continuar';
      end if;
      -- A retry after a lost response can return the identical proposal without changing it.
      if proposal.id is not null and proposal.tiers=requested_tiers then
        return jsonb_build_object('id',proposal.id,'tiers',proposal.tiers);
      end if;
      if proposal.id is distinct from (payload->>'expectedProposal')::uuid then
        raise exception 'A proposta pendente mudou. Recarregue o cadastro para continuar';
      end if;
      if requested_tiers=coalesce(current_agreement.tiers,person.commission_tiers) then
        raise exception 'A proposta é igual às faixas já em vigor';
      end if;
      update public.event_sales_tier_agreements v set withdrawn_at=clock_timestamp() where v.id=proposal.id;
      insert into public.event_sales_tier_agreements(promoter_id,tiers,proposed_by)
        values(person.id,requested_tiers,actor) returning * into proposal;
      return jsonb_build_object('id',proposal.id,'tiers',proposal.tiers);
    end if;

    select * into proposal from public.event_sales_tier_agreements v
      where v.id=(payload->>'revisionId')::uuid and v.promoter_id=person.id for update;
    if proposal.id is null then raise exception 'Proposta de alteração não encontrada'; end if;
    if action='withdraw_tier_change' then
      if proposal.accepted_at is not null then raise exception 'Esta proposta já foi aceita'; end if;
      if proposal.withdrawn_at is null then
        update public.event_sales_tier_agreements v set withdrawn_at=clock_timestamp() where v.id=proposal.id;
      end if;
      return jsonb_build_object('ok',true);
    end if;

    if person.user_id is distinct from actor then raise exception 'Somente o promotor pode aceitar estas faixas'; end if;
    if proposal.tiers is distinct from payload->'tiers' or proposal.withdrawn_at is not null then
      raise exception 'A proposta mudou. Recarregue e confira as novas faixas antes de aceitar';
    end if;
    if proposal.accepted_at is not null then return jsonb_build_object('ok',true); end if;
    if exists (select 1 from public.events e where e.id=target_event and e.archived) then
      raise exception 'O evento está arquivado';
    end if;
    perform o.id from public.event_sales_attributions a join public.orders o on o.id=a.order_id
      where a.promoter_id=person.id order by o.id for update of o;

    if current_agreement.id is null then
      select row_data into result
      from jsonb_array_elements(public.event_sales_promoters_api_v034('mine','{}')) rows(row_data)
      where row_data->>'id'=person.id::text;
    else
      result := public.event_sales_agreed_tier_totals(person.id,person.commission_value,current_agreement.tiers);
    end if;
    insert into public.event_sales_frozen_commissions(order_id,revision_id,commission_cents,legacy_credit)
    select s.order_id,proposal.id,(r.row_data->>'commissionCents')::bigint,
      current_agreement.id is null and person.commission_tiers='[]'::jsonb and s.creditable and s.confirmed_at is null
    from jsonb_array_elements(result->'orders') r(row_data)
    join public.event_sales_tier_order_state(person.id) s on s.order_id=(r.row_data->>'id')::uuid
    where s.confirmed_at is not null or (
      current_agreement.id is null and person.commission_tiers='[]'::jsonb
      and s.creditable and s.quantity>0 and s.net_cents>0
    )
    on conflict (order_id) do nothing;
    update public.event_sales_tier_agreements v set accepted_at=clock_timestamp(),accepted_by=actor where v.id=proposal.id;
    return jsonb_build_object('ok',true);
  end if;

  result := public.event_sales_promoters_api_v034(action,payload);
  if action not in ('list','mine','by_promoter') then return result; end if;
  return (
    select coalesce(jsonb_agg(row_data || jsonb_build_object('tier_revision',accepted.id) ||
      case when accepted.id is not null then
        public.event_sales_agreed_tier_totals(p.id,p.commission_value,accepted.tiers) ||
        jsonb_build_object('commission_tiers',accepted.tiers,
          'commission_strategy',case when accepted.tiers<>'[]'::jsonb then 'progressive' end)
        else '{}'::jsonb end ||
      case when action in ('list','mine') and pending.id is not null then
        jsonb_build_object('pending_tier_change',jsonb_build_object('id',pending.id,'tiers',pending.tiers))
        else '{}'::jsonb end order by list_index),'[]'::jsonb)
    from jsonb_array_elements(result) with ordinality as listed(row_data,list_index)
    join public.event_sales_promoters p on p.id=(row_data->>'id')::uuid
    left join lateral (
      select v.id,v.tiers from public.event_sales_tier_agreements v
      where v.promoter_id=p.id and v.accepted_at is not null order by v.accepted_at desc,v.id desc limit 1
    ) accepted on true
    left join lateral (
      select v.id,v.tiers from public.event_sales_tier_agreements v
      where v.promoter_id=p.id and v.accepted_at is null and v.withdrawn_at is null
    ) pending on true
  );
end$$;
revoke all on function public.event_sales_promoters_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_promoters_api(text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
