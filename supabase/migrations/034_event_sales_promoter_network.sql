begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table public.event_sales_promoters
  add column if not exists network_token uuid not null default gen_random_uuid(),
  add column if not exists recruited_by_id uuid;
create unique index if not exists event_sales_promoters_network_token_key
  on public.event_sales_promoters(network_token);
create unique index if not exists event_sales_promoters_id_event_key
  on public.event_sales_promoters(id,event_id);
create index if not exists event_sales_promoters_recruited_by_idx
  on public.event_sales_promoters(recruited_by_id) where recruited_by_id is not null;

do $$begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid='public.event_sales_promoters'::regclass and conname='event_sales_promoters_same_event_referrer'
  ) then
    alter table public.event_sales_promoters add constraint event_sales_promoters_same_event_referrer
      foreign key (recruited_by_id,event_id) references public.event_sales_promoters(id,event_id);
    alter table public.event_sales_promoters add constraint event_sales_promoters_not_own_referrer
      check (recruited_by_id is distinct from id);
  end if;
end$$;

create or replace function public.protect_event_sales_network_lineage() returns trigger
language plpgsql set search_path=pg_catalog as $$
begin
  if new.network_token is distinct from old.network_token then
    raise exception 'O link de indicação deste promotor é permanente';
  end if;
  if new.recruited_by_id is distinct from old.recruited_by_id and (
      old.recruited_by_id is not null or old.user_id is not null or old.accepted_at is not null
  ) then
    raise exception 'A indicação de um promotor já vinculado não pode ser alterada';
  end if;
  return new;
end$$;
revoke all on function public.protect_event_sales_network_lineage() from public,anon,authenticated;
drop trigger if exists protect_event_sales_network_lineage on public.event_sales_promoters;
create trigger protect_event_sales_network_lineage
  before update of network_token,recruited_by_id on public.event_sales_promoters
  for each row execute function public.protect_event_sales_network_lineage();

create table if not exists public.event_sales_network_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id),
  referrer_id uuid not null,
  applicant_id uuid not null references auth.users(id),
  applicant_name text not null check(char_length(btrim(applicant_name)) between 2 and 120),
  created_at timestamptz not null default now(),
  approved_promoter_id uuid unique,
  unique(event_id,applicant_id),
  check(approved_promoter_id is distinct from referrer_id),
  foreign key (referrer_id,event_id) references public.event_sales_promoters(id,event_id),
  foreign key (approved_promoter_id,event_id) references public.event_sales_promoters(id,event_id)
);
alter table public.event_sales_network_requests enable row level security;
revoke all on public.event_sales_network_requests from public,anon,authenticated;
create index if not exists event_sales_network_pending_idx
  on public.event_sales_network_requests(event_id,created_at) where approved_promoter_id is null;

create or replace function public.event_sales_network_referrer_open(target uuid) returns boolean
language sql stable security definer set search_path=pg_catalog as $$
  select exists (
    select 1 from public.event_sales_promoters p
    join public.events e on e.id=p.event_id
    join public.profiles person on person.id=p.user_id
    join auth.users account on account.id=p.user_id
    where p.id=target and p.active and p.accepted_at is not null
      and e.published and not e.archived and person.active
      and account.email_confirmed_at is not null and not coalesce(account.is_anonymous,false)
  );
$$;
revoke all on function public.event_sales_network_referrer_open(uuid) from public,anon,authenticated;

create or replace function public.event_sales_network_info(token uuid) returns jsonb
language sql stable security definer set search_path=pg_catalog as $$
  select jsonb_build_object(
    'eventTitle',e.title,
    'promoterName',p.invited_name,
    'eventId',e.id,
    'available',public.event_sales_network_referrer_open(p.id)
  )
  from public.event_sales_promoters p
  join public.events e on e.id=p.event_id
  where p.network_token=token;
$$;
revoke all on function public.event_sales_network_info(uuid) from public,anon,authenticated;
grant execute on function public.event_sales_network_info(uuid) to anon,authenticated;

-- Reuse all released commission, consent and visibility checks underneath this feature.
do $$begin
  if to_regprocedure('public.event_sales_promoters_api_v033(text,jsonb)') is null then
    alter function public.event_sales_promoters_api(text,jsonb) rename to event_sales_promoters_api_v033;
  end if;
end$$;
revoke all on function public.event_sales_promoters_api_v033(text,jsonb) from public,anon,authenticated;

create or replace function public.event_sales_network_api(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  actor uuid := auth.uid();
  target_event uuid;
  requested_name text;
  referrer public.event_sales_promoters;
  applicant public.event_sales_network_requests;
  approved public.event_sales_promoters;
  terms jsonb;
  result jsonb;
begin
  if actor is null or not exists (
    select 1 from public.profiles p where p.id=actor and p.active
  ) then raise exception 'Entre em uma conta ativa'; end if;

  if action in ('list_requests','approve_request') then
    target_event := (payload->>'eventId')::uuid;
    if not public.event_sales_owner(target_event) then
      raise exception 'Sem permissão para gerenciar indicações deste evento';
    end if;
    if action='list_requests' then
      return (
        select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'name',r.applicant_name,
          'referrer_name',p.invited_name,'created_at',r.created_at)
          order by r.created_at,r.id),'[]'::jsonb)
        from public.event_sales_network_requests r
        join public.event_sales_promoters p on p.id=r.referrer_id
        where r.event_id=target_event and r.approved_promoter_id is null
      );
    end if;

    perform 1 from public.events e where e.id=target_event for share;
    if not public.event_sales_owner(target_event) then
      raise exception 'Sem permissão para gerenciar indicações deste evento';
    end if;
    select * into applicant from public.event_sales_network_requests r
      where r.id=(payload->>'requestId')::uuid and r.event_id=target_event for update;
    if applicant.id is null then raise exception 'Pedido de indicação não encontrado'; end if;
    if applicant.approved_promoter_id is not null then
      select * into approved from public.event_sales_promoters p where p.id=applicant.approved_promoter_id;
      return jsonb_build_object('id',approved.id,'invite',approved.invite_secret);
    end if;
    perform 1 from public.event_sales_promoters p where p.id=applicant.referrer_id for share;
    if not public.event_sales_network_referrer_open(applicant.referrer_id) then
      raise exception 'O evento ou o link do promotor que indicou está indisponível';
    end if;
    if not exists (
      select 1 from public.profiles p join auth.users u on u.id=p.id
      join public.events e on e.id=target_event
      where p.id=applicant.applicant_id and p.active and u.email is not null
        and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
        and p.role<>'admin' and (p.role<>'organizador' or p.organization_id is distinct from e.organization_id)
    ) then raise exception 'A conta indicada está indisponível para este evento'; end if;
    if exists (
      select 1 from public.event_sales_promoters p where p.event_id=target_event and p.user_id=applicant.applicant_id
    ) then raise exception 'Esta conta já é promotora deste evento'; end if;

    if payload->>'mode' is null or payload->>'mode' not in ('fixed','percent')
       or jsonb_typeof(payload->'value') is distinct from 'number'
       or (payload->>'value') !~ '^[1-9][0-9]{0,9}$' then
      raise exception 'Confira o tipo e o valor da comissão';
    end if;
    if (payload->>'value')::bigint > 2147483647 then raise exception 'Confira o valor da comissão'; end if;
    terms := jsonb_build_object('eventId',target_event,'name',applicant.applicant_name,
      'mode',payload->'mode','value',payload->'value');
    if coalesce(payload->'tiers','[]'::jsonb)<>'[]'::jsonb then
      result := public.event_sales_promoters_api_v033('create_tiered',terms||jsonb_build_object('tiers',payload->'tiers'));
    else
      result := public.event_sales_promoters_api_v033('create',terms);
    end if;
    update public.event_sales_promoters
      set recruited_by_id=applicant.referrer_id where id=(result->>'id')::uuid;
    update public.event_sales_network_requests
      set approved_promoter_id=(result->>'id')::uuid where id=applicant.id;
    return result;
  end if;

  if action is null or action not in ('request','status') then raise exception 'Ação inválida'; end if;
  if not exists (
    select 1 from auth.users u where u.id=actor and u.email is not null
      and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
  ) then raise exception 'Confirme o e-mail da sua conta antes de continuar'; end if;
  select * into referrer from public.event_sales_promoters p where p.network_token=(payload->>'token')::uuid;
  if referrer.id is null then
    if action='status' then return jsonb_build_object('status','none'); end if;
    raise exception 'Link de indicação indisponível';
  end if;
  target_event := referrer.event_id;
  if action='request' then
    perform 1 from public.events e where e.id=target_event for share;
    select * into referrer from public.event_sales_promoters p where p.id=referrer.id for share;
    if actor=referrer.user_id or public.event_sales_owner(target_event) then
      raise exception 'Você não pode solicitar indicação para si no próprio evento';
    end if;
  end if;
  select * into applicant from public.event_sales_network_requests r
    where r.event_id=target_event and r.applicant_id=actor;

  if applicant.id is not null and applicant.referrer_id<>referrer.id then
    if action='status' then return jsonb_build_object('status','none'); end if;
    raise exception 'Sua conta já tem uma indicação para este evento';
  end if;
  if applicant.approved_promoter_id is not null then
    select * into approved from public.event_sales_promoters p where p.id=applicant.approved_promoter_id;
    if approved.user_id=actor then return jsonb_build_object('status','registered'); end if;
    return jsonb_build_object('status','approved','invite',approved.invite_secret);
  end if;
  if exists (
    select 1 from public.event_sales_promoters p where p.event_id=target_event and p.user_id=actor
  ) then
    if action='status' then return jsonb_build_object('status','registered'); end if;
    raise exception 'Sua conta já é promotora deste evento';
  end if;
  if applicant.id is not null then return jsonb_build_object('status','pending'); end if;
  if action='status' then return jsonb_build_object('status','none'); end if;
  if not public.event_sales_network_referrer_open(referrer.id) then
    raise exception 'Link de indicação indisponível';
  end if;
  requested_name := btrim(payload->>'name');
  if jsonb_typeof(payload->'name') is distinct from 'string'
     or char_length(requested_name) not between 2 and 120 then
    raise exception 'Informe um nome de 2 a 120 caracteres';
  end if;
  insert into public.event_sales_network_requests(event_id,referrer_id,applicant_id,applicant_name)
    values(target_event,referrer.id,actor,requested_name)
    on conflict (event_id,applicant_id) do nothing;
  select * into applicant from public.event_sales_network_requests r
    where r.event_id=target_event and r.applicant_id=actor;
  if applicant.referrer_id is distinct from referrer.id then
    raise exception 'Sua conta já tem uma indicação para este evento';
  end if;
  return jsonb_build_object('status','pending');
end$$;
revoke all on function public.event_sales_network_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_network_api(text,jsonb) to authenticated;

create or replace function public.event_sales_network_totals(target uuid) returns jsonb
language sql stable set search_path=pg_catalog as $$
  with descendants as (
    select p.id,p.accepted_at,1 as level from public.event_sales_promoters p where p.recruited_by_id=target
    union all
    select g.id,g.accepted_at,2 as level from public.event_sales_promoters d
    join public.event_sales_promoters g on g.recruited_by_id=d.id
    where d.recruited_by_id=target
  ), eligible as (
    select d.level,greatest(o.subtotal_cents-o.discount_cents,0) as net_cents
    from descendants d
    join public.event_sales_attributions a on a.promoter_id=d.id
    join public.orders o on o.id=a.order_id
    join public.event_sales_promoters recipient on recipient.id=target and recipient.event_id=o.event_id
    where d.accepted_at is not null and a.created_at>=d.accepted_at
      and o.user_id is distinct from recipient.user_id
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
  ), levels as (
    select n.level,coalesce(sum(eligible.net_cents),0) as sales_cents,
      coalesce(sum(round(eligible.net_cents::numeric*50/10000)),0) as bonus_cents
    from generate_series(1,2) as n(level)
    left join eligible on eligible.level=n.level
    group by n.level
  )
  select jsonb_build_object(
    'network_bonus_cents',sum(levels.bonus_cents),
    'network_levels',jsonb_agg(jsonb_build_object(
      'level',levels.level,'bonus_cents',levels.bonus_cents,'sales_cents',levels.sales_cents
    ) order by levels.level)
  )
  from levels;
$$;
revoke all on function public.event_sales_network_totals(uuid) from public,anon,authenticated;

create or replace function public.event_sales_promoters_api(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  result jsonb;
  person public.event_sales_promoters;
  applicant uuid;
begin
  if action='join' and (payload->>'accepted')::boolean is true and auth.uid() is not null then
    select p.* into person from public.event_sales_promoters p where p.invite_secret=(payload->>'secret')::uuid;
    select r.applicant_id into applicant
      from public.event_sales_network_requests r where r.approved_promoter_id=person.id;
    if found then
      if applicant is distinct from auth.uid() then raise exception 'Este convite pertence a outra conta'; end if;
      if person.user_id is null then
        perform 1 from public.events e where e.id=person.event_id and not e.archived for share;
        if not found then raise exception 'Evento arquivado'; end if;
      end if;
    end if;
  end if;
  result := public.event_sales_promoters_api_v033(action,payload);
  if action not in ('list','mine','by_promoter') then return result; end if;
  return (
    select coalesce(jsonb_agg(row_data || public.event_sales_network_totals(p.id) ||
      case when action='mine' and p.user_id=auth.uid() and public.event_sales_network_referrer_open(p.id)
        then jsonb_build_object('network_token',p.network_token)
        else '{}'::jsonb end order by list_index),'[]'::jsonb)
    from jsonb_array_elements(result) with ordinality as listed(row_data,list_index)
    join public.event_sales_promoters p on p.id=(row_data->>'id')::uuid
  );
end$$;
revoke all on function public.event_sales_promoters_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_promoters_api(text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
