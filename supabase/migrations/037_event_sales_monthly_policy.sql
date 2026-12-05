begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table if not exists public.event_sales_monthly_policies (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  terms jsonb not null check (jsonb_typeof(terms)='object'),
  effective_from timestamptz not null,
  effective_month date not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null,
  superseded_at timestamptz,
  check (effective_month=date_trunc('month',effective_from at time zone 'America/Sao_Paulo')::date),
  check (effective_from>=created_at),
  check (superseded_at is null or (superseded_at>=created_at and superseded_at<effective_from))
);
create unique index if not exists event_sales_monthly_policies_event_month_key
  on public.event_sales_monthly_policies(event_id,effective_month desc) where superseded_at is null;
alter table public.event_sales_monthly_policies enable row level security;
revoke all on public.event_sales_monthly_policies from public,anon,authenticated;

create table if not exists public.event_sales_monthly_acceptances (
  policy_id uuid not null references public.event_sales_monthly_policies(id) on delete cascade,
  promoter_id uuid not null references public.event_sales_promoters(id),
  accepted_by uuid not null references auth.users(id),
  accepted_at timestamptz not null,
  primary key (policy_id,promoter_id)
);
alter table public.event_sales_monthly_acceptances enable row level security;
revoke all on public.event_sales_monthly_acceptances from public,anon,authenticated;

create or replace function public.event_sales_monthly_default_terms() returns jsonb
language sql immutable set search_path=pg_catalog as $$
  select '{
    "own":[{"units":0,"rateBps":1000},{"units":30,"rateBps":1500},{"units":50,"rateBps":2000},{"units":100,"rateBps":2500}],
    "first":[{"units":0,"rateBps":0},{"units":7,"rateBps":100},{"units":14,"rateBps":200},{"units":21,"rateBps":300},{"units":28,"rateBps":400},{"units":35,"rateBps":500}],
    "second":[{"units":0,"rateBps":0},{"units":10,"rateBps":100},{"units":20,"rateBps":200},{"units":30,"rateBps":300},{"units":40,"rateBps":400},{"units":50,"rateBps":500}],
    "rewards":[{"units":50,"title":"Combo de Jack"}]
  }'::jsonb;
$$;
revoke all on function public.event_sales_monthly_default_terms() from public,anon,authenticated;

create or replace function public.event_sales_validate_monthly_terms(terms jsonb) returns void
language plpgsql immutable set search_path=pg_catalog as $$
declare
  band record;
  item jsonb;
  units bigint;
  rate integer;
  last_units bigint;
  last_rate integer;
begin
  if jsonb_typeof(terms) is distinct from 'object' then
    raise exception 'Informe as regras de comissão mensal e de prêmios';
  end if;
  if (terms - array['own','first','second','rewards'])<>'{}'::jsonb
      or jsonb_typeof(terms->'rewards') is distinct from 'array' then
    raise exception 'Confira as faixas e a lista de prêmios';
  end if;

  for band in select * from (values ('own',2500),('first',500),('second',500)) as bands(key,max_rate) loop
    if jsonb_typeof(terms->band.key) is distinct from 'array' then
      raise exception 'Informe as três listas de faixas de comissão';
    end if;
    if jsonb_array_length(terms->band.key) not between 1 and band.max_rate+1 then
      raise exception 'Cada lista de faixas precisa começar em 0 unidades';
    end if;
    last_units := -1;
    last_rate := -1;
    for item in select value from jsonb_array_elements(terms->band.key) loop
      if jsonb_typeof(item->'units') is distinct from 'number'
          or jsonb_typeof(item->'rateBps') is distinct from 'number'
          or (item->>'units') !~ '^[0-9]{1,10}$'
          or (item->>'rateBps') !~ '^[0-9]{1,4}$' then
        raise exception 'Informe quantidades inteiras e percentuais válidos em todas as faixas';
      end if;
      if (item - array['units','rateBps'])<>'{}'::jsonb then
        raise exception 'Cada faixa precisa ter quantidade e percentual';
      end if;
      units := (item->>'units')::bigint;
      rate := (item->>'rateBps')::integer;
      if last_units=-1 and units<>0 then
        raise exception 'Cada lista de faixas precisa começar em 0 unidades';
      end if;
      if units<=last_units or units>2147483647 or rate<=last_rate or rate>band.max_rate then
        raise exception 'As quantidades e percentuais devem subir, com limites de 25%% nas vendas próprias e 5%% em cada nível';
      end if;
      last_units := units;
      last_rate := rate;
    end loop;
  end loop;

  if jsonb_array_length(terms->'rewards')>32 then
    raise exception 'Cadastre até 32 prêmios por mês';
  end if;
  last_units := 0;
  for item in select value from jsonb_array_elements(terms->'rewards') loop
    if jsonb_typeof(item->'units') is distinct from 'number'
        or (item->>'units') !~ '^[0-9]{1,10}$'
        or jsonb_typeof(item->'title') is distinct from 'string'
        or length(trim(item->>'title')) not between 1 and 120 then
      raise exception 'Informe a quantidade e o nome de cada prêmio, com até 120 caracteres';
    end if;
    if (item - array['units','title'])<>'{}'::jsonb then
      raise exception 'Cada prêmio precisa ter quantidade e nome';
    end if;
    units := (item->>'units')::bigint;
    if units<=last_units or units>2147483647 then
      raise exception 'As quantidades dos prêmios devem ser positivas e seguir uma ordem crescente';
    end if;
    last_units := units;
  end loop;
end;
$$;
revoke all on function public.event_sales_validate_monthly_terms(jsonb) from public,anon,authenticated;

create or replace function public.event_sales_monthly_policy_for(target_event uuid,target_month date)
returns public.event_sales_monthly_policies
language sql stable set search_path=pg_catalog as $$
  select p.* from public.event_sales_monthly_policies p
  where p.event_id=target_event and p.superseded_at is null
    and isfinite(target_month) and extract(day from target_month)=1
    and target_month<=date_trunc('month',statement_timestamp() at time zone 'America/Sao_Paulo')::date
    and p.effective_month<=target_month and p.effective_from<=statement_timestamp()
  order by p.effective_month desc
  limit 1;
$$;
revoke all on function public.event_sales_monthly_policy_for(uuid,date) from public,anon,authenticated;

create or replace function public.event_sales_monthly_config(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  target_event uuid;
  event_row public.events;
  current_policy public.event_sales_monthly_policies;
  future_policy public.event_sales_monthly_policies;
  new_policy public.event_sales_monthly_policies;
  requested_terms jsonb;
  as_of timestamptz;
  event_month date;
  next_month date;
  effective_time timestamptz;
begin
  perform public.promoter_require_owner();
  if action is null or action not in ('get','save') then raise exception 'Ação inválida'; end if;
  target_event := nullif(payload->>'eventId','')::uuid;
  if action='save' then
    requested_terms := payload->'terms';
    perform public.event_sales_validate_monthly_terms(requested_terms);
    select * into event_row from public.events e where e.id=target_event for update;
  else
    select * into event_row from public.events e where e.id=target_event;
  end if;
  if not found then raise exception 'Evento não encontrado'; end if;
  if action='save' and event_row.archived then raise exception 'Evento arquivado'; end if;

  as_of := clock_timestamp();
  event_month := date_trunc('month',as_of at time zone 'America/Sao_Paulo')::date;
  select * into current_policy from public.event_sales_monthly_policies p
    where p.event_id=target_event and p.superseded_at is null and p.effective_from<=as_of
    order by p.effective_month desc limit 1;
  select * into future_policy from public.event_sales_monthly_policies p
    where p.event_id=target_event and p.superseded_at is null and p.effective_from>as_of
    order by p.effective_month limit 1;

  if action='save' and requested_terms is distinct from
      (case when future_policy.id is not null then future_policy.terms else current_policy.terms end) then
    if future_policy.id is not null then
      update public.event_sales_monthly_policies set superseded_at=as_of where id=future_policy.id;
    end if;
    if current_policy.id is null then
      next_month := event_month;
      effective_time := as_of;
    else
      next_month := (event_month+interval '1 month')::date;
      effective_time := next_month::timestamp at time zone 'America/Sao_Paulo';
    end if;
    insert into public.event_sales_monthly_policies(event_id,terms,effective_from,effective_month,created_by,created_at)
      values(target_event,requested_terms,effective_time,next_month,auth.uid(),as_of)
      returning * into new_policy;
    if current_policy.id is null then
      current_policy := new_policy;
    else
      future_policy := new_policy;
    end if;
  end if;

  return jsonb_build_object(
    'current',case when current_policy.id is not null then to_jsonb(current_policy) end,
    'future',case when future_policy.id is not null then to_jsonb(future_policy) end,
    'defaultTerms',public.event_sales_monthly_default_terms()
  );
end;
$$;
revoke all on function public.event_sales_monthly_config(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_monthly_config(text,jsonb) to authenticated;

create or replace function public.event_sales_accept_monthly(target uuid,policy uuid,accepted_terms jsonb)
returns public.event_sales_monthly_acceptances
language plpgsql security definer set search_path=pg_catalog as $$
declare
  actor uuid := auth.uid();
  target_event uuid;
  active_policy public.event_sales_monthly_policies;
  recorded public.event_sales_monthly_acceptances;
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

  as_of := clock_timestamp();
  select * into active_policy from public.event_sales_monthly_policies p
    where p.event_id=target_event and p.superseded_at is null and p.effective_from<=as_of
    order by p.effective_month desc limit 1;
  if active_policy.id is null or active_policy.id is distinct from policy
      or active_policy.terms is distinct from accepted_terms then
    raise exception 'As condições deste evento mudaram. Confira a versão vigente antes de aceitar';
  end if;

  insert into public.event_sales_monthly_acceptances(policy_id,promoter_id,accepted_by,accepted_at)
    values(policy,target,actor,as_of)
    on conflict(policy_id,promoter_id) do nothing
    returning * into recorded;
  if not found then
    select * into recorded from public.event_sales_monthly_acceptances a
      where a.policy_id=policy and a.promoter_id=target;
  end if;
  return recorded;
end;
$$;
revoke all on function public.event_sales_accept_monthly(uuid,uuid,jsonb) from public,anon,authenticated;

commit;
