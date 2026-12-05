begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create unique index if not exists ticket_types_id_event_key on public.ticket_types(id,event_id);

create table if not exists public.event_sales_ticket_permissions (
  event_id uuid not null,
  ticket_id uuid not null,
  allowed boolean not null,
  primary key (event_id,ticket_id),
  foreign key (ticket_id,event_id) references public.ticket_types(id,event_id) on delete cascade
);

create table if not exists public.event_sales_promoter_ticket_permissions (
  event_id uuid not null,
  promoter_id uuid not null,
  ticket_id uuid not null,
  allowed boolean not null,
  primary key (event_id,promoter_id,ticket_id),
  foreign key (promoter_id,event_id) references public.event_sales_promoters(id,event_id) on delete cascade,
  foreign key (ticket_id,event_id) references public.ticket_types(id,event_id) on delete cascade
);

alter table public.event_sales_ticket_permissions enable row level security;
alter table public.event_sales_promoter_ticket_permissions enable row level security;
revoke all on public.event_sales_ticket_permissions,public.event_sales_promoter_ticket_permissions from public,anon,authenticated;

create or replace function public.event_sales_ticket_allowed(target_event uuid,target_ticket uuid,target_promoter uuid)
returns boolean language sql stable set search_path=pg_catalog as $$
  select coalesce(
    (select p.allowed from public.event_sales_promoter_ticket_permissions p
      where p.event_id=target_event and p.ticket_id=target_ticket and p.promoter_id=target_promoter),
    (select e.allowed from public.event_sales_ticket_permissions e
      where e.event_id=target_event and e.ticket_id=target_ticket),
    true
  );
$$;
revoke all on function public.event_sales_ticket_allowed(uuid,uuid,uuid) from public,anon,authenticated;

create or replace function public.event_sales_restricted_tickets(target_event uuid,token uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare
  target_promoter uuid;
  blocked jsonb;
begin
  select p.id into target_promoter
  from public.event_sales_promoters p join public.events e on e.id=p.event_id
  where p.event_id=target_event and p.referral_secret=token and p.active
    and p.user_id is not null and p.accepted_at is not null and e.published and not e.archived;
  if target_promoter is null then
    return jsonb_build_object('available',false,'blocked_ticket_ids','[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(t.id order by t.id),'[]'::jsonb) into blocked
  from public.ticket_types t
  where t.event_id=target_event and not public.event_sales_ticket_allowed(target_event,t.id,target_promoter);
  return jsonb_build_object('available',true,'blocked_ticket_ids',blocked);
end;
$$;
revoke all on function public.event_sales_restricted_tickets(uuid,uuid) from public,anon,authenticated;
grant execute on function public.event_sales_restricted_tickets(uuid,uuid) to anon,authenticated;

create or replace function public.event_sales_ticket_permissions_api(action text,payload jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
  target_event uuid;
  target_tickets uuid[];
  target_promoter uuid;
  requested_tickets jsonb;
  requested_allowed jsonb;
  allowed_value boolean;
begin
  perform public.promoter_require_owner();
  target_event := (payload->>'eventId')::uuid;
  if action='list' then
    if not exists(select 1 from public.events e where e.id=target_event) then
      raise exception 'Evento não encontrado';
    end if;
    return jsonb_build_object(
      'event_rules',coalesce((
        select jsonb_agg(jsonb_build_object('ticket_id',e.ticket_id,'allowed',e.allowed) order by e.ticket_id)
        from public.event_sales_ticket_permissions e where e.event_id=target_event
      ),'[]'::jsonb),
      'promoter_rules',coalesce((
        select jsonb_agg(jsonb_build_object('ticket_id',p.ticket_id,'promoter_id',p.promoter_id,'allowed',p.allowed)
          order by p.promoter_id,p.ticket_id)
        from public.event_sales_promoter_ticket_permissions p where p.event_id=target_event
      ),'[]'::jsonb)
    );
  end if;

  if action is null or action not in ('set_event_rule','set_promoter_rule') then
    raise exception 'Ação inválida';
  end if;
  requested_allowed := payload->'allowed';
  if jsonb_typeof(requested_allowed) is distinct from 'boolean'
    and (action='set_event_rule' or requested_allowed is distinct from 'null'::jsonb) then
    raise exception 'Informe se o ingresso deve ser permitido, bloqueado ou seguir a regra do evento';
  end if;
  requested_tickets := coalesce(payload->'ticketIds',jsonb_build_array(payload->'ticketId'));
  if jsonb_typeof(requested_tickets) is distinct from 'array' then
    raise exception 'Selecione os ingressos para configurar';
  end if;
  if jsonb_array_length(requested_tickets)=0 or exists (
    select 1 from jsonb_array_elements(requested_tickets) as items(ticket)
    where jsonb_typeof(items.ticket) is distinct from 'string'
      or (items.ticket #>> '{}') !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$'
  ) then
    raise exception 'Selecione ingressos válidos para configurar';
  end if;
  select array_agg(distinct value::uuid order by value::uuid) into target_tickets
  from jsonb_array_elements_text(requested_tickets);

  -- Take the same event lock as create_order so new orders see a complete rule change.
  perform 1 from public.events e where e.id=target_event for update;
  if not found then raise exception 'Evento não encontrado'; end if;
  if (select count(*) from public.ticket_types t where t.event_id=target_event and t.id=any(target_tickets))
    <> cardinality(target_tickets) then
    raise exception 'Um ingresso não pertence a este evento';
  end if;
  allowed_value := (payload->>'allowed')::boolean;

  if action='set_event_rule' then
    insert into public.event_sales_ticket_permissions(event_id,ticket_id,allowed)
      select target_event,id,allowed_value from unnest(target_tickets) as tickets(id)
      on conflict (event_id,ticket_id) do update set allowed=excluded.allowed;
  else
    target_promoter := (payload->>'promoterId')::uuid;
    if not exists(select 1 from public.event_sales_promoters p where p.event_id=target_event and p.id=target_promoter) then
      raise exception 'O promotor não pertence a este evento';
    end if;

    if requested_allowed='null'::jsonb then
      delete from public.event_sales_promoter_ticket_permissions p
      where p.event_id=target_event and p.ticket_id=any(target_tickets) and p.promoter_id=target_promoter;
    else
      insert into public.event_sales_promoter_ticket_permissions(event_id,promoter_id,ticket_id,allowed)
        select target_event,target_promoter,id,allowed_value from unnest(target_tickets) as tickets(id)
        on conflict (event_id,promoter_id,ticket_id) do update set allowed=excluded.allowed;
    end if;
  end if;
  return jsonb_build_object('ok',true);
end;
$$;
revoke all on function public.event_sales_ticket_permissions_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_ticket_permissions_api(text,jsonb) to authenticated;

create or replace function public.capture_event_sales_promoter() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  person public.event_sales_promoters;
  secret text;
begin
  if coalesce(new.source,'') not like 'event-promoter:%' then return new; end if;
  secret := substr(new.source,16);
  if secret !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then
    raise exception 'Link de divulgacao invalido';
  end if;

  perform 1 from public.events e where e.id=new.event_id for share;
  select * into person from public.event_sales_promoters p
  where p.referral_secret=secret::uuid and p.event_id=new.event_id and p.active and p.user_id is not null for share;
  if not found then raise exception 'Link de divulgacao indisponivel para este evento'; end if;

  if not public.event_sales_ticket_allowed(person.event_id,new.ticket_type_id,person.id) then
    raise exception 'Este ingresso não está disponível pelo link deste promotor';
  end if;
  if person.user_id=new.user_id then return new; end if;
  insert into public.event_sales_attributions(order_id,promoter_id,commission_mode,commission_value)
    values (new.id,person.id,person.commission_mode,person.commission_value);
  return new;
end;
$$;
revoke all on function public.capture_event_sales_promoter() from public,anon,authenticated;

notify pgrst, 'reload schema';
commit;
