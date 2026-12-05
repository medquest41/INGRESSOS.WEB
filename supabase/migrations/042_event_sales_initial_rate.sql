begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table public.event_sales_monthly_acceptances
  add column if not exists event_bonus_bps integer not null default 0
    check (event_bonus_bps between 0 and 2500),
  add column if not exists event_bonus_level_name text
    check (event_bonus_level_name is null or length(btrim(event_bonus_level_name)) between 1 and 60);

create or replace function public.event_sales_monthly_bonus_terms(commission_terms jsonb,bonus_bps integer,level_name text)
returns jsonb language sql immutable set search_path=pg_catalog as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'startingRateBps',least(2500,coalesce((commission_terms#>>'{own,0,rateBps}')::integer,0)+bonus.bps),
    'bonusBps',bonus.bps,
    'levelName',nullif(btrim(level_name),'')
  ))
  from (select least(2500,greatest(0,coalesce(bonus_bps,0))) as bps) bonus;
$$;
revoke all on function public.event_sales_monthly_bonus_terms(jsonb,integer,text) from public,anon,authenticated;

create or replace function public.event_sales_accept_monthly(
  target uuid,policy uuid,accepted_terms jsonb,expected_starting_rate jsonb,expected_bonus jsonb
) returns public.event_sales_monthly_acceptances
language plpgsql security definer set search_path=pg_catalog as $$
declare
  actor uuid := auth.uid();
  target_event uuid;
  active_policy public.event_sales_monthly_policies;
  recorded public.event_sales_monthly_acceptances;
  goal jsonb;
  preview_terms jsonb;
  event_bonus integer;
  as_of timestamptz;
begin
  if not exists(select 1 from public.profiles p join auth.users u on u.id=p.id
      where p.id=actor and p.active and u.email is not null and u.email_confirmed_at is not null
      and not coalesce(u.is_anonymous,false)) then
    raise exception 'Entre com uma conta ativa e confirme seu e-mail antes de aceitar';
  end if;
  select p.event_id into target_event from public.event_sales_promoters p
    where p.id=target and p.user_id=actor and p.active and p.accepted_at is not null;
  if not found then raise exception 'Apenas o promotor da conta pode aceitar estas regras'; end if;
  perform 1 from public.events e where e.id=target_event and not e.archived for update;
  if not found then raise exception 'Evento indisponível'; end if;
  perform 1 from public.event_sales_promoters p where p.id=target and p.event_id=target_event
    and p.user_id=actor and p.active and p.accepted_at is not null for update;
  if not found then raise exception 'Apenas o promotor da conta pode aceitar estas regras'; end if;
  perform 1 from public.profiles p where p.id=actor for update;

  as_of := clock_timestamp();
  select * into active_policy from public.event_sales_monthly_policies p
    where p.event_id=target_event and p.superseded_at is null and p.effective_from<=as_of
    order by p.effective_month desc limit 1;
  if active_policy.id is null or active_policy.id is distinct from policy
      or active_policy.terms is distinct from accepted_terms then
    raise exception 'As condições deste evento mudaram. Confira a versão vigente antes de aceitar';
  end if;

  select * into recorded from public.event_sales_monthly_acceptances a
    where a.policy_id=policy and a.promoter_id=target;
  if found and recorded.event_bonus_bps>0 then return recorded; end if;

  goal := public.event_sales_next_event_goal(target_event,actor);
  preview_terms := public.event_sales_monthly_bonus_terms(active_policy.terms,(goal->>'bonusBps')::integer,goal->>'levelName');
  event_bonus := (preview_terms->>'bonusBps')::integer;
  if recorded.policy_id is not null and event_bonus=0 then return recorded; end if;
  if ((event_bonus>0 or expected_starting_rate is not null)
      and expected_starting_rate is distinct from preview_terms->'startingRateBps')
    or ((event_bonus>0 or expected_bonus is not null) and expected_bonus is distinct from preview_terms->'bonusBps') then
    raise exception 'A comissão inicial ou o bônus mudou. Atualize a página e confira os valores antes de aceitar';
  end if;
  if event_bonus>0 then
    insert into public.event_sales_next_event_awards(promoter_id,user_id,source_event_id,bonus_bps,level_name)
      values(target,actor,(goal->>'sourceEventId')::uuid,event_bonus,preview_terms->>'levelName')
      on conflict(promoter_id) do nothing;
  end if;

  insert into public.event_sales_monthly_acceptances(policy_id,promoter_id,accepted_by,accepted_at,event_bonus_bps,event_bonus_level_name)
    values(policy,target,actor,as_of,event_bonus,preview_terms->>'levelName')
    on conflict(policy_id,promoter_id) do update
      set event_bonus_bps=excluded.event_bonus_bps,event_bonus_level_name=excluded.event_bonus_level_name
    returning * into recorded;
  return recorded;
end;
$$;
revoke all on function public.event_sales_accept_monthly(uuid,uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;

create or replace function public.event_sales_accept_monthly(target uuid,policy uuid,accepted_terms jsonb)
returns public.event_sales_monthly_acceptances
language sql security definer set search_path=pg_catalog as $$
  select * from public.event_sales_accept_monthly(target,policy,accepted_terms,null::jsonb,null::jsonb);
$$;
revoke all on function public.event_sales_accept_monthly(uuid,uuid,jsonb) from public,anon,authenticated;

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
      seller.invited_name as seller_name,path.level,o.quantity,o.net_ticket_cents,
      case when path.level=0 then coalesce(award.bonus_bps,recipient_acceptance.event_bonus_bps) else 0 end as event_bonus_bps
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
    left join public.event_sales_next_event_awards award on path.level=0 and award.promoter_id=recipient.id
    where o.net_ticket_cents>0 and o.buyer_id is distinct from recipient.user_id
  ), milestones as (
    select term.level,(tier.value->>'units')::integer as units,
      least(term.cap_bps,greatest((tier.value->>'rateBps')::integer,0)) as rate_bps
    from policy
    cross join (values ('own',0,2500),('first',1,500),('second',2,500)) term(key,level,cap_bps)
    cross join lateral jsonb_array_elements(policy.terms->term.key) tier(value)
  ), volumes as (
    select e.payee_id,e.seller_id,e.parent_id,e.seller_name,e.level,sum(e.quantity) as tickets,
      sum(e.net_ticket_cents)::bigint as sales_cents,max(e.event_bonus_bps) as event_bonus_bps
    from eligible e
    group by e.payee_id,e.seller_id,e.parent_id,e.seller_name,e.level
  ), rates as (
    select v.*,least(case when v.level=0 then 2500 else 500 end,v.event_bonus_bps+coalesce((
      select m.rate_bps from milestones m where m.level=v.level and m.units<=v.tickets order by m.units desc limit 1
    ),0)) as rate_bps
    from volumes v
  )
  -- The accepted bonus adds percentage points to the reached monthly rate for own sales.
  select r.payee_id,r.seller_id,r.parent_id,r.seller_name,r.level,r.tickets,r.sales_cents,
    sum(floor(e.net_ticket_cents::numeric*r.rate_bps/10000))::bigint as commission_cents,r.rate_bps,
    (select min(m.units) from milestones m where m.level=r.level and m.units>r.tickets
      and least(case when r.level=0 then 2500 else 500 end,m.rate_bps+r.event_bonus_bps)>r.rate_bps)
  from rates r join eligible e on e.payee_id=r.payee_id and e.seller_id=r.seller_id and e.level=r.level
  group by r.payee_id,r.seller_id,r.parent_id,r.seller_name,r.level,r.tickets,r.sales_cents,r.rate_bps,r.event_bonus_bps
  order by r.payee_id,r.level,r.seller_name,r.seller_id;
$$;
revoke all on function public.event_sales_monthly_earned(uuid,date) from public,anon,authenticated;

do $$begin
  if to_regprocedure('public.event_sales_promoters_api_v040(text,jsonb)') is null then
    alter function public.event_sales_promoters_api(text,jsonb) rename to event_sales_promoters_api_v040;
  end if;
  if to_regprocedure('public.event_sales_invite_info_v039(uuid)') is null then
    alter function public.event_sales_invite_info(uuid) rename to event_sales_invite_info_v039;
  end if;
end$$;
revoke all on function public.event_sales_promoters_api_v040(text,jsonb) from public,anon,authenticated;
revoke all on function public.event_sales_invite_info_v039(uuid) from public,anon,authenticated;

create or replace function public.event_sales_invite_info(secret uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog as $$
declare
  result jsonb := public.event_sales_invite_info_v039(secret);
  actor uuid := auth.uid();
  goal jsonb;
begin
  if actor is not null and jsonb_typeof(result->'monthlyAgreement')='object' then
    goal := public.event_sales_next_event_goal((result->>'eventId')::uuid,actor);
    result := jsonb_set(result,'{monthlyAgreement}',(result->'monthlyAgreement') ||
      public.event_sales_monthly_bonus_terms(result#>'{monthlyAgreement,terms}',(goal->>'bonusBps')::integer,goal->>'levelName'));
  end if;
  return result;
end;
$$;
revoke all on function public.event_sales_invite_info(uuid) from public,anon,authenticated;
grant execute on function public.event_sales_invite_info(uuid) to anon,authenticated;

create or replace function public.event_sales_promoters_api(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  actor uuid := auth.uid();
  target_month date;
  as_of timestamptz;
  result jsonb;
  person public.event_sales_promoters;
  policy public.event_sales_monthly_policies;
begin
  if action='accept_monthly' then
    if payload->'accepted' is distinct from 'true'::jsonb then raise exception 'Confirme o aceite das regras mensais'; end if;
    perform public.event_sales_accept_monthly(
      (payload->>'id')::uuid,(payload->>'policyId')::uuid,payload->'terms',
      payload->'expectedStartingRateBps',payload->'expectedBonusBps'
    );
    return jsonb_build_object('ok',true);
  end if;

  if action='join' and actor is not null then
    select * into person from public.event_sales_promoters p where p.invite_secret=(payload->>'secret')::uuid;
    if person.id is not null and person.user_id is null then
      perform 1 from public.events e where e.id=person.event_id for update;
      select * into person from public.event_sales_promoters p where p.id=person.id for update;
      if person.id is not null and person.user_id is null then
        as_of := clock_timestamp();
        select * into policy from public.event_sales_monthly_policies p
          where p.event_id=person.event_id and p.superseded_at is null and p.effective_from<=as_of
          order by p.effective_month desc limit 1;
        if policy.id is null then return public.event_sales_promoters_api_v035(action,payload); end if;
        if payload->'accepted' is distinct from 'true'::jsonb
            or (payload->>'monthlyPolicyId')::uuid is distinct from policy.id
            or payload->'monthlyTerms' is distinct from policy.terms then
          raise exception 'Confira e aceite as regras mensais do convite atualizado';
        end if;
        result := public.event_sales_promoters_api_v035(action,payload);
        perform public.event_sales_accept_monthly(
          person.id,policy.id,policy.terms,payload->'expectedStartingRateBps',payload->'expectedBonusBps'
        );
        return result;
      end if;
    end if;
  end if;

  result := public.event_sales_promoters_api_v040(action,payload);
  if action is distinct from 'mine' then return result; end if;
  target_month := public.event_sales_month(payload->>'month');

  return (
    select coalesce(jsonb_agg(
      (case when p.id is not null and jsonb_typeof(listed.row_data->'monthly_agreement')='object' then
        listed.row_data || jsonb_build_object('monthly_agreement',(listed.row_data->'monthly_agreement') ||
          public.event_sales_monthly_bonus_terms(listed.row_data#>'{monthly_agreement,terms}',
            coalesce((offer.goal->>'bonusBps')::integer,active_acceptance.event_bonus_bps),
            coalesce(offer.goal->>'levelName',active_acceptance.event_bonus_level_name)) ||
          jsonb_build_object('bonusAvailable',active_acceptance.policy_id is not null and active_acceptance.event_bonus_bps=0
            and award.promoter_id is null and coalesce((offer.goal->>'bonusBps')::integer,0)>0)) ||
        case when jsonb_typeof(listed.row_data->'monthly_commissions')='object' then
          jsonb_build_object('monthly_commissions',(listed.row_data->'monthly_commissions') ||
            jsonb_strip_nulls(jsonb_build_object(
              'starting_rate_bps',least(2500,coalesce((selected.terms#>>'{own,0,rateBps}')::integer,0)
                +coalesce(award.bonus_bps,selected_acceptance.event_bonus_bps,0)),
              'bonus_bps',coalesce(award.bonus_bps,selected_acceptance.event_bonus_bps,0),
              'level_name',coalesce(award.level_name,selected_acceptance.event_bonus_level_name)
            )))
          else '{}'::jsonb end
        else listed.row_data
      end) || case when jsonb_array_length(next_levels.schedule)>0 then
        jsonb_build_object('next_event_levels',next_levels.schedule,
          'next_event_progress_units',public.event_sales_goal_count(p.event_id,actor))
      else '{}'::jsonb end order by listed.list_index
    ),'[]'::jsonb)
    from jsonb_array_elements(result) with ordinality as listed(row_data,list_index)
    left join public.event_sales_promoters p on p.id=(listed.row_data->>'id')::uuid and p.user_id=actor
    left join public.event_sales_next_event_awards award on award.promoter_id=p.id and award.user_id=actor
    left join public.event_sales_monthly_acceptances active_acceptance
      on active_acceptance.policy_id=(listed.row_data#>>'{monthly_agreement,id}')::uuid
      and active_acceptance.promoter_id=p.id and active_acceptance.accepted_by=actor
    left join lateral (
      select public.event_sales_next_event_goal(p.event_id,actor) as goal
      where p.id is not null and coalesce(active_acceptance.event_bonus_bps,0)=0
        and jsonb_typeof(listed.row_data->'monthly_agreement')='object'
    ) offer on true
    left join lateral (
      select public.event_sales_goal_schedule(p.event_id) as schedule where p.id is not null
    ) next_levels on true
    left join lateral public.event_sales_monthly_policy_for(p.event_id,target_month) selected
      on jsonb_typeof(listed.row_data->'monthly_agreement')='object'
    left join public.event_sales_monthly_acceptances selected_acceptance
      on selected_acceptance.policy_id=selected.id and selected_acceptance.promoter_id=p.id and selected_acceptance.accepted_by=actor
  );
end$$;
revoke all on function public.event_sales_promoters_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_promoters_api(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
