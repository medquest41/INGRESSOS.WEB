begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table if not exists public.event_sales_next_event_goals (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  goals jsonb not null check (jsonb_typeof(goals)='array'),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.event_sales_next_event_goals enable row level security;
revoke all on table public.event_sales_next_event_goals from public,anon,authenticated;

create table if not exists public.event_sales_next_event_awards (
  promoter_id uuid primary key references public.event_sales_promoters(id) on delete restrict,
  user_id uuid not null references auth.users(id),
  source_event_id uuid not null references public.events(id),
  bonus_bps integer not null check (bonus_bps between 1 and 2500),
  level_name text,
  unique (user_id,source_event_id)
);
alter table public.event_sales_next_event_awards enable row level security;
revoke all on table public.event_sales_next_event_awards from public,anon,authenticated;

create or replace function public.event_sales_validate_next_event_goals(goals jsonb) returns jsonb
language plpgsql immutable set search_path=pg_catalog as $$
declare
  goal jsonb;
  units bigint;
  bonus integer;
  last_units bigint := 0;
  last_bonus integer := 0;
begin
  if jsonb_typeof(goals) is distinct from 'array' then
    raise exception 'Informe a lista de metas de próximo evento';
  end if;
  if jsonb_array_length(goals)>2500 then
    raise exception 'Confira a quantidade de faixas cadastradas';
  end if;
  for goal in select value from jsonb_array_elements(goals) loop
    if jsonb_typeof(goal->'units') is distinct from 'number'
        or jsonb_typeof(goal->'bonusBps') is distinct from 'number'
        or (goal->>'units') !~ '^[0-9]{1,10}$'
        or (goal->>'bonusBps') !~ '^[0-9]{1,4}$' then
      raise exception 'Informe quantidades inteiras e bônus válidos nas metas';
    end if;
    if (goal - array['units','bonusBps','levelName'])<>'{}'::jsonb then
      raise exception 'Cada meta precisa ter quantidade e bônus, com nome opcional';
    end if;
    if jsonb_typeof(goal->'levelName') not in ('string','null')
        or length(btrim(goal->>'levelName',E' \t\r\n'))>60 then
      raise exception 'O nome da faixa deve ter até 60 caracteres';
    end if;
    units := (goal->>'units')::bigint;
    bonus := (goal->>'bonusBps')::integer;
    if units<=last_units or units>2147483647 or bonus<=last_bonus or bonus>2500 then
      raise exception 'As quantidades e os bônus das metas devem ser positivos e crescentes, com acréscimo de até 25 pontos percentuais';
    end if;
    last_units := units;
    last_bonus := bonus;
  end loop;

  return (
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'units',item.value->'units','bonusBps',item.value->'bonusBps',
      'levelName',nullif(btrim(item.value->>'levelName',E' \t\r\n'),'')
    )) order by item.position),'[]'::jsonb)
    from jsonb_array_elements(goals) with ordinality item(value,position)
  );
end;
$$;
revoke all on function public.event_sales_validate_next_event_goals(jsonb) from public,anon,authenticated;

-- Legacy event dates are editable text. Ignore invalid dates without blocking other events.
create or replace function public.event_sales_goal_date(date_value text) returns date
language plpgsql immutable set search_path=pg_catalog as $$
begin
  return public.promoter_event_date(date_value);
exception
  when datetime_field_overflow or invalid_datetime_format then return null;
end;
$$;
revoke all on function public.event_sales_goal_date(text) from public,anon,authenticated;

create or replace function public.event_sales_next_event_goals_api(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  target_event uuid;
  target_organization uuid;
  requested_goals jsonb;
begin
  perform public.promoter_require_owner();
  if action is null or action not in ('get','save') then raise exception 'Ação inválida'; end if;
  target_event := nullif(payload->>'eventId','')::uuid;
  if action='save' then
    requested_goals := public.event_sales_validate_next_event_goals(payload->'goals');
    select e.organization_id into target_organization
      from public.events e join public.organizations org on org.id=e.organization_id and org.active
      where e.id=target_event for share of e,org;
  else
    select e.organization_id into target_organization
      from public.events e join public.organizations org on org.id=e.organization_id and org.active
      where e.id=target_event;
  end if;
  if not found then raise exception 'Evento ou organização indisponível'; end if;

  if action='save' then
    insert into public.event_sales_next_event_goals(organization_id,goals,updated_by)
      values(target_organization,requested_goals,auth.uid())
      on conflict(organization_id) do update
      set goals=excluded.goals,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
    return jsonb_build_object('goals',requested_goals);
  end if;

  return jsonb_build_object('goals',coalesce((
    select config.goals from public.event_sales_next_event_goals config where config.organization_id=target_organization
  ),'[]'::jsonb));
end;
$$;
revoke all on function public.event_sales_next_event_goals_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_next_event_goals_api(text,jsonb) to authenticated;

create or replace function public.event_sales_goal_schedule(target_event uuid) returns jsonb
language sql stable set search_path=pg_catalog as $$
  select coalesce((
    select config.goals
    from public.events e
    join public.organizations org on org.id=e.organization_id and org.active
    join public.event_sales_next_event_goals config on config.organization_id=org.id
    where e.id=target_event
  ),'[]'::jsonb);
$$;
revoke all on function public.event_sales_goal_schedule(uuid) from public,anon,authenticated;

create or replace function public.event_sales_goal_count(target_event uuid,candidate uuid) returns bigint
language sql stable set search_path=pg_catalog as $$
  select coalesce(sum(o.quantity),0)
  from public.event_sales_promoters seller
  join public.event_sales_attributions a on a.promoter_id=seller.id and a.created_at>=seller.accepted_at
  join public.orders o on o.id=a.order_id and o.event_id=seller.event_id
  where seller.event_id=target_event and seller.user_id=candidate
    and o.status='approved' and not o.payment_review and o.test_archived_at is null
    and o.quantity>0 and o.total_cents>0 and o.subtotal_cents>o.discount_cents
    and o.user_id is distinct from candidate
    and exists (
      select 1 from public.payments p where p.order_id=o.id and p.provider='mercadopago'
        and p.provider_id=o.payment_id and p.status='approved' and p.amount_cents=o.total_cents and p.currency='BRL'
    )
    and exists (
      select 1 from public.order_status_history h where h.order_id=o.id and h.to_status='approved'
        and h.created_at<=statement_timestamp()
    )
    and not exists (
      select 1 from public.refunds r where r.order_id=o.id and r.status='approved' and r.amount_cents>0
    );
$$;
revoke all on function public.event_sales_goal_count(uuid,uuid) from public,anon,authenticated;

create or replace function public.event_sales_next_event_goal(target_event uuid,candidate uuid) returns jsonb
language sql stable set search_path=pg_catalog as $$
  with existing_award as materialized (
    select jsonb_build_object('bonusBps',a.bonus_bps,'levelName',a.level_name,'sourceEventId',a.source_event_id) as goal
    from public.event_sales_promoters p
    join public.event_sales_next_event_awards a on a.promoter_id=p.id and a.user_id=candidate
    where p.event_id=target_event and p.user_id=candidate
  ), target as materialized (
    select e.organization_id,public.event_sales_goal_date(e.details->>'date') as scheduled,
      (statement_timestamp() at time zone 'America/Sao_Paulo')::date as today,config.goals
    from public.events e
    join public.organizations org on org.id=e.organization_id and org.active
    join public.event_sales_next_event_goals config on config.organization_id=org.id and config.goals<>'[]'::jsonb
    where e.id=target_event
  ), previous_event as materialized (
    select e.id,previous.scheduled,target.today
    from target
    join public.event_sales_promoters seller on seller.user_id=candidate and seller.accepted_at is not null
    join public.events e on e.id=seller.event_id and e.organization_id=target.organization_id
    cross join lateral (select public.event_sales_goal_date(e.details->>'date') as scheduled) previous
    where e.id<>target_event and (e.published or e.archived)
      and previous.scheduled<target.scheduled
    order by previous.scheduled desc,case
      when (e.details->>'time') ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then (e.details->>'time')::time
      end desc nulls last,e.id
    limit 1
  ), eligible_count as materialized (
    select e.id,public.event_sales_goal_count(e.id,candidate) as units
    from previous_event e
    where e.scheduled<e.today
      and not exists (select 1 from public.event_sales_next_event_awards a where a.source_event_id=e.id and a.user_id=candidate)
  ), qualified as (
    select goal.value || jsonb_build_object('sourceEventId',eligible_count.id) as goal
    from target
    cross join eligible_count
    cross join lateral jsonb_array_elements(target.goals) goal(value)
    where (goal.value->>'units')::integer<=eligible_count.units
    order by (goal.value->>'units')::integer desc
    limit 1
  )
  select coalesce((select goal from existing_award),(select goal from qualified));
$$;
revoke all on function public.event_sales_next_event_goal(uuid,uuid) from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
