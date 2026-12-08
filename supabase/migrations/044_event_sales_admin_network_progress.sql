begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- Collect the same two-level figures as the personal dashboard, once per event.
create or replace function public.event_sales_admin_monthly_members(target_event uuid,target_month date,targets uuid[])
returns table(payee_id uuid,members jsonb,monthly_accepted boolean)
language sql stable set search_path=pg_catalog as $$
  with payees as materialized (
    select p.id,p.user_id from public.event_sales_promoters p
    where p.event_id=target_event and p.id=any(targets)
  ), policy as materialized (
    select p.id,p.terms from public.event_sales_monthly_policy_for(target_event,target_month) p
    where p.id is not null
  ), direct_members as (
    select r.id as payee_id,p.id,p.user_id,p.recruited_by_id,p.invited_name,p.accepted_at
    from payees r join public.event_sales_promoters p on p.recruited_by_id=r.id and p.event_id=target_event
  ), network as (
    select p.payee_id,p.id,p.user_id,p.recruited_by_id,p.invited_name,1 as level
    from direct_members p where p.accepted_at is not null
    union all
    select p.payee_id,g.id,g.user_id,g.recruited_by_id,g.invited_name,2
    from direct_members p join public.event_sales_promoters g on g.recruited_by_id=p.id and g.event_id=target_event
    where g.accepted_at is not null
  ), earned as materialized (
    select e.* from public.event_sales_monthly_earned(target_event,target_month) e
    join payees p on p.id=e.payee_id
    where e.level in (1,2)
  ), first_thresholds as (
    select level.id,min((tier.value->>'units')::integer) as units
    from policy cross join (values (1,'first'),(2,'second')) level(id,term)
    cross join lateral jsonb_array_elements(policy.terms->level.term) tier(value)
    where (tier.value->>'units')::integer>0
    group by level.id
  )
  select p.id,coalesce(jsonb_agg(jsonb_build_object(
    'id',m.id,'parent_id',m.recruited_by_id,'name',m.invited_name,'level',m.level,
    'tickets',coalesce(e.tickets,0),'bonus_cents',coalesce(e.commission_cents,0),'rate_bps',coalesce(e.rate_bps,0),
    'next_units',coalesce(e.next_units,case when e.seller_id is null then first_thresholds.units end),
    'monthly_accepted',member_acceptance.promoter_id is not null
  ) order by m.level,m.invited_name,m.id) filter(where m.id is not null),'[]'::jsonb),
    payee_acceptance.promoter_id is not null
  from payees p cross join policy
  left join network m on m.payee_id=p.id
  left join earned e on e.payee_id=p.id and e.seller_id=m.id and e.level=m.level
  left join first_thresholds on first_thresholds.id=m.level
  left join public.event_sales_monthly_acceptances member_acceptance
    on member_acceptance.policy_id=policy.id and member_acceptance.promoter_id=m.id
    and member_acceptance.accepted_by=m.user_id
  left join public.event_sales_monthly_acceptances payee_acceptance
    on payee_acceptance.policy_id=policy.id and payee_acceptance.promoter_id=p.id
    and payee_acceptance.accepted_by=p.user_id
  group by p.id,payee_acceptance.promoter_id;
$$;
revoke all on function public.event_sales_admin_monthly_members(uuid,date,uuid[]) from public,anon,authenticated;

do $$begin
  if to_regprocedure('public.event_sales_promoters_api_v042(text,jsonb)') is null then
    alter function public.event_sales_promoters_api(text,jsonb) rename to event_sales_promoters_api_v042;
  end if;
end$$;
revoke all on function public.event_sales_promoters_api_v042(text,jsonb) from public,anon,authenticated;

create or replace function public.event_sales_promoters_api(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  result jsonb;
  target_month date;
begin
  -- The previous API authorizes and filters the set of rows before including any links or progress.
  result := public.event_sales_promoters_api_v042(action,payload);
  if action is null or action not in ('list','by_promoter','mine') then return result; end if;
  target_month := public.event_sales_month(payload->>'month');

  return (
    with visible as materialized (
      select listed.row_data,listed.list_index,p.id,p.event_id,p.user_id,p.network_token
      from jsonb_array_elements(result) with ordinality listed(row_data,list_index)
      join public.event_sales_promoters p on p.id=(listed.row_data->>'id')::uuid
    ), monthly_events as (
      select v.event_id,array_agg(v.id) as targets
      from visible v
      where action<>'mine' and jsonb_typeof(v.row_data->'monthly_terms')='object'
        and jsonb_typeof(v.row_data->'monthly_commissions')='object'
      group by v.event_id
    ), monthly as materialized (
      select members.* from monthly_events event
      cross join lateral public.event_sales_admin_monthly_members(event.event_id,target_month,event.targets) members
    ), personal as (
      select v.id as payee_id,
        coalesce((
          select jsonb_agg(entry.member || jsonb_build_object(
            'monthly_accepted',member_acceptance.promoter_id is not null
          ) order by entry.member_index)
          from jsonb_array_elements(v.row_data->'network_members') with ordinality entry(member,member_index)
          join public.event_sales_promoters member on member.id=(entry.member->>'id')::uuid and member.event_id=v.event_id
          left join public.event_sales_monthly_acceptances member_acceptance
            on member_acceptance.policy_id=policy.id and member_acceptance.promoter_id=member.id
            and member_acceptance.accepted_by=member.user_id
        ),'[]'::jsonb) as members,
        payee_acceptance.promoter_id is not null as monthly_accepted
      from visible v
      cross join lateral public.event_sales_monthly_policy_for(v.event_id,target_month) policy
      left join public.event_sales_monthly_acceptances payee_acceptance
        on payee_acceptance.policy_id=policy.id and payee_acceptance.promoter_id=v.id
        and payee_acceptance.accepted_by=v.user_id
      where action='mine' and v.user_id=auth.uid() and policy.id is not null
        and jsonb_typeof(v.row_data->'network_members')='array'
    ), rosters as (
      select * from monthly union all select * from personal
    )
    select coalesce(jsonb_agg(v.row_data ||
      case when action<>'mine' and public.event_sales_network_referrer_open(v.id)
        then jsonb_build_object('network_token',v.network_token) else '{}'::jsonb end ||
      case when roster.payee_id is not null then jsonb_build_object(
        'network_members',roster.members,'monthly_network_accepted',roster.monthly_accepted
      ) else '{}'::jsonb end order by v.list_index),'[]'::jsonb)
    from visible v left join rosters roster on roster.payee_id=v.id
  );
end$$;
revoke all on function public.event_sales_promoters_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_promoters_api(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
