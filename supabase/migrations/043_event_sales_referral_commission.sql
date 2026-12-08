begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create or replace function public.event_sales_referral_commission(target uuid) returns jsonb
language sql stable set search_path=pg_catalog as $$
  select jsonb_build_object('mode',p.commission_mode,'value',p.commission_value,
    'tiers',coalesce((
      select a.tiers from public.event_sales_tier_agreements a
      where a.promoter_id=p.id and a.accepted_at is not null
      order by a.accepted_at desc,a.id desc limit 1
    ),p.commission_tiers))
  from public.event_sales_promoters p where p.id=target;
$$;
revoke all on function public.event_sales_referral_commission(uuid) from public,anon,authenticated;

do $$begin
  if to_regprocedure('public.event_sales_network_api_v042(text,jsonb)') is null then
    alter function public.event_sales_network_api(text,jsonb) rename to event_sales_network_api_v042;
  end if;
end$$;
revoke all on function public.event_sales_network_api_v042(text,jsonb) from public,anon,authenticated;

create or replace function public.event_sales_network_api(action text,payload jsonb default '{}') returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  target_event uuid;
  applicant public.event_sales_network_requests;
  inherited jsonb;
  requests jsonb;
begin
  if action='list_requests' then
    requests := public.event_sales_network_api_v042(action,payload);
    return (
      select coalesce(jsonb_agg(listed.item || jsonb_build_object('inherited_commission',
        public.event_sales_referral_commission(r.referrer_id)) order by listed.position),'[]'::jsonb)
      from jsonb_array_elements(requests) with ordinality as listed(item,position)
      join public.event_sales_network_requests r on r.id=(listed.item->>'id')::uuid
    );
  end if;

  -- Approvals with explicit conditions continue to use the organizer's entries.
  if action='approve_request' and not (payload ?| array['mode','value','tiers']) then
    target_event := (payload->>'eventId')::uuid;
    if not public.event_sales_owner(target_event) then
      raise exception 'Sem permissão para gerenciar indicações deste evento';
    end if;
    perform 1 from public.events e where e.id=target_event for share;
    select * into applicant from public.event_sales_network_requests r
      where r.id=(payload->>'requestId')::uuid and r.event_id=target_event for update;
    if found and applicant.approved_promoter_id is null then
      perform 1 from public.event_sales_promoters p where p.id=applicant.referrer_id for share;
      inherited := public.event_sales_referral_commission(applicant.referrer_id);
      if payload ? 'expectedCommission' and payload->'expectedCommission' is distinct from inherited then
        raise exception 'As faixas de quem indicou mudaram. Atualize a página e confira antes de liberar o convite.';
      end if;
      payload := payload || inherited;
    end if;
  end if;

  return public.event_sales_network_api_v042(action,payload);
end$$;
revoke all on function public.event_sales_network_api(text,jsonb) from public,anon,authenticated;
grant execute on function public.event_sales_network_api(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
