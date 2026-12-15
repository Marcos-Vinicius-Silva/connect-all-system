begin;

alter table public.service_orders
  add column device_model text check (char_length(device_model) between 1 and 120),
  add column received_accessories text check (char_length(received_accessories) between 1 and 300),
  add column intake_checks jsonb not null default '{}'::jsonb
    check (
      jsonb_typeof(intake_checks) = 'object'
      and intake_checks - array['power', 'screen', 'charging'] = '{}'::jsonb
      and (not (intake_checks ? 'power') or coalesce(intake_checks ->> 'power' in ('ok', 'fault'), false))
      and (not (intake_checks ? 'screen') or coalesce(intake_checks ->> 'screen' in ('ok', 'fault'), false))
      and (not (intake_checks ? 'charging') or coalesce(intake_checks ->> 'charging' in ('ok', 'fault'), false))
    );

create function public.create_service_order_with_intake(
  target_company_id uuid,
  target_client_id uuid,
  target_problem_description text,
  target_internal_notes text,
  target_device_model text,
  target_received_accessories text,
  target_intake_checks jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  created_order_id uuid;
begin
  created_order_id := public.create_service_order(
    target_company_id, target_client_id, target_problem_description, target_internal_notes
  );

  update public.service_orders
  set device_model = nullif(btrim(target_device_model), ''),
      received_accessories = nullif(btrim(target_received_accessories), ''),
      intake_checks = coalesce(target_intake_checks, '{}'::jsonb)
  where id = created_order_id and company_id = target_company_id;

  return created_order_id;
end;
$$;

revoke all on function public.create_service_order_with_intake(uuid, uuid, text, text, text, text, jsonb)
  from public, anon;
grant execute on function public.create_service_order_with_intake(uuid, uuid, text, text, text, text, jsonb)
  to authenticated;

notify pgrst, 'reload schema';
commit;
