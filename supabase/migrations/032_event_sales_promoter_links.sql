-- Reuse event sales attribution and commission totals in the owner directory.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create or replace function public.event_sales_promoters_api(action text,payload jsonb default '{}') returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 ev uuid;
 target_user uuid;
 person public.event_sales_promoters;
 answer jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and active) then raise exception 'Entre em uma conta ativa';end if;
 if action in ('create','list','toggle') then
  ev:=nullif(payload->>'eventId','')::uuid;
  if not public.event_sales_owner(ev) then raise exception 'Sem permissao para gerenciar este evento';end if;
 elsif action='by_promoter' then
  perform public.promoter_require_owner();
  target_user:=nullif(payload->>'userId','')::uuid;
  if target_user is null then raise exception 'Selecione o promotor';end if;
 end if;
 if action='create' then
  if exists(select 1 from public.events where id=ev and archived) then raise exception 'Evento arquivado';end if;
  insert into public.event_sales_promoters(event_id,invited_name,commission_mode,commission_value,created_by)
  values(ev,trim(payload->>'name'),payload->>'mode',(payload->>'value')::integer,auth.uid()) returning * into person;
  return jsonb_build_object('id',person.id,'invite',person.invite_secret);
 elsif action='toggle' then
  update public.event_sales_promoters set active=(payload->>'active')::boolean where id=(payload->>'id')::uuid and event_id=ev;
  return jsonb_build_object('ok',true);
 elsif action='join' then
  if coalesce((payload->>'accepted')::boolean,false) is not true then raise exception 'Aceite as condicoes da divulgacao';end if;
  if not exists(select 1 from auth.users where id=auth.uid() and email_confirmed_at is not null and email is not null and not coalesce(is_anonymous,false)) then raise exception 'Confirme o e-mail da sua conta antes de aceitar';end if;
  select * into person from public.event_sales_promoters where invite_secret=(payload->>'secret')::uuid for update;
  if not found or not person.active then raise exception 'Convite indisponivel';end if;
  if person.user_id is not null and person.user_id<>auth.uid() then raise exception 'Este convite ja pertence a outra conta';end if;
  if public.event_sales_owner(person.event_id) then raise exception 'O responsavel pelo evento nao pode aceitar o proprio convite';end if;
  update public.event_sales_promoters set user_id=auth.uid(),accepted_at=coalesce(accepted_at,now()) where id=person.id;
  return jsonb_build_object('ok',true);
 elsif action not in ('list','mine','by_promoter') then raise exception 'Acao invalida';end if;

 select coalesce(jsonb_agg(row_to_json(x) order by x.created_at desc),'[]') into answer from (
  select p.id,p.event_id,p.invited_name,p.commission_mode,p.commission_value,p.active,p.created_at,p.accepted_at,
   case when action='list' then p.invite_secret end as invite_secret,
   case when p.active and p.user_id is not null and e.published and not e.archived then p.referral_secret end as referral_secret,
   e.title as event_title,e.slug as event_slug,e.published as event_published,e.archived as event_archived,
   p.user_id is not null as registered,
   coalesce(s.tickets,0) as tickets,coalesce(s.sales_cents,0) as sales_cents,coalesce(s.commission_cents,0) as commission_cents,
   coalesce(s.orders,'[]') as orders
  from public.event_sales_promoters p join public.events e on e.id=p.event_id
  left join lateral(
   select sum(case when o.status='approved' and not o.payment_review then o.quantity else 0 end) as tickets,
    sum(case when o.status='approved' and not o.payment_review then greatest(o.subtotal_cents-o.discount_cents,0) else 0 end) as sales_cents,
    sum(case when o.status='approved' and not o.payment_review then least(greatest(o.subtotal_cents-o.discount_cents,0),case when a.commission_mode='percent' then round(greatest(o.subtotal_cents-o.discount_cents,0)::numeric*a.commission_value/10000)::bigint else o.quantity::bigint*a.commission_value end) else 0 end) as commission_cents,
    jsonb_agg(jsonb_build_object('id',o.id,'createdAt',o.created_at,'status',o.status,'quantity',o.quantity,'salesCents',greatest(o.subtotal_cents-o.discount_cents,0),'commissionCents',case when o.status='approved' and not o.payment_review then least(greatest(o.subtotal_cents-o.discount_cents,0),case when a.commission_mode='percent' then round(greatest(o.subtotal_cents-o.discount_cents,0)::numeric*a.commission_value/10000)::bigint else o.quantity::bigint*a.commission_value end) else 0 end) order by o.created_at desc) as orders
   from public.event_sales_attributions a join public.orders o on o.id=a.order_id where a.promoter_id=p.id
  ) s on true
  where case
   when action='list' then p.event_id=ev
   when action='by_promoter' then p.user_id=target_user
   else p.user_id=auth.uid()
  end
 ) x;
 return answer;
end $$;
revoke all on function public.event_sales_promoters_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_promoters_api(text,jsonb) to authenticated;
commit;
