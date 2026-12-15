begin;

-- Client writes must use the creation and transition functions.
revoke insert, update, delete, truncate on public.service_orders from anon, authenticated;
revoke insert, update, delete, truncate on public.service_order_status_history from anon, authenticated;
drop policy service_orders_insert_members on public.service_orders;
drop policy service_orders_update_members on public.service_orders;
drop trigger service_orders_status_change on public.service_orders;
drop function public.record_service_order_status_change();

create function public.change_service_order_status(
  target_company_id uuid,
  target_order_id uuid,
  expected_status public.service_order_status,
  target_status public.service_order_status,
  target_observations text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  current_status public.service_order_status;
  observations text := nullif(regexp_replace(target_observations, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  changed_at timestamptz;
begin
  if actor_id is null or not public.is_company_member(target_company_id) then
    raise exception 'Acesso negado à ordem de serviço.';
  end if;

  select status into current_status
  from public.service_orders
  where company_id = target_company_id and id = target_order_id
  for update;

  if not found then
    raise exception 'Ordem de serviço não encontrada.';
  end if;

  if current_status is distinct from expected_status then
    raise exception 'A ordem foi atualizada por outra pessoa. Confira o status atual.';
  end if;

  if target_status is null or not (case current_status
    when 'aberta' then target_status in ('em_diagnostico', 'cancelada')
    when 'em_diagnostico' then target_status in ('aguardando_aprovacao', 'em_reparo', 'cancelada')
    when 'aguardando_aprovacao' then target_status in ('em_diagnostico', 'em_reparo', 'cancelada')
    when 'em_reparo' then target_status in ('pronta', 'cancelada')
    when 'pronta' then target_status in ('em_reparo', 'entregue', 'cancelada')
    else false
  end) then
    raise exception 'Mudança de status inválida.';
  end if;

  if target_status = 'cancelada' and observations is null then
    raise exception 'Informe o motivo do cancelamento.';
  end if;

  if char_length(observations) > 2000 then
    raise exception 'A observação deve ter até 2.000 caracteres.';
  end if;

  changed_at := clock_timestamp();

  update public.service_orders set status = target_status, updated_at = changed_at
  where company_id = target_company_id and id = target_order_id;

  insert into public.service_order_status_history(
    service_order_id, previous_status, new_status, changed_by, observations, changed_at
  )
  values (target_order_id, current_status, target_status, actor_id, observations, changed_at);
end;
$$;

revoke all on function public.change_service_order_status(
  uuid, uuid, public.service_order_status, public.service_order_status, text
) from public, anon;
grant execute on function public.change_service_order_status(
  uuid, uuid, public.service_order_status, public.service_order_status, text
) to authenticated;

notify pgrst, 'reload schema';

commit;
