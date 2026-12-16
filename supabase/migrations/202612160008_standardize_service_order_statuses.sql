begin;

-- Keep old audit events intact while moving active OS records to the canonical state.
update public.service_orders
set status = 'em_diagnostico'
where status in ('aberta', 'aguardando_aprovacao');

alter table public.service_orders
  alter column status set default 'em_diagnostico';

create or replace function public.change_service_order_status(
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
  balance record;
  is_manager boolean;
  is_employee boolean;
begin
  if actor_id is null or not public.is_company_member(target_company_id) then
    raise exception 'Acesso negado à ordem de serviço.';
  end if;

  select status into current_status
  from public.service_orders
  where company_id = target_company_id and id = target_order_id
  for update;
  if not found then raise exception 'Ordem de serviço não encontrada.'; end if;
  if current_status is distinct from expected_status then
    raise exception 'A ordem foi atualizada por outra pessoa. Confira o status atual.';
  end if;
  if target_status is null then raise exception 'Status inválido.'; end if;
  if current_status = target_status then return; end if;

  is_manager := public.has_company_role(target_company_id, array['manager']::public.company_role[]);
  is_employee := public.has_company_role(target_company_id, array['employee']::public.company_role[]);

  if target_status in (
    'em_diagnostico', 'aguardando_peca', 'em_reparo', 'pronta', 'pago', 'interrompido'
  ) then
    if not public.has_company_role(target_company_id, array['owner','admin']::public.company_role[])
      and not (is_manager and target_status <> 'pago')
      and not (is_employee and target_status = 'pago') then
      raise exception 'Seu perfil não permite esta alteração de status.';
    end if;
  elsif target_status = 'entregue' then
    if not (
      public.has_company_role(target_company_id, array['owner','admin','employee']::public.company_role[])
    ) then
      raise exception 'Seu perfil não permite registrar a entrega.';
    end if;
    if current_status not in ('pronta','pago') then
      raise exception 'A entrega só pode ser registrada para uma OS concluída ou paga.';
    end if;
  elsif target_status = 'cancelada' then
    if not public.has_company_role(target_company_id, array['owner','admin']::public.company_role[]) then
      raise exception 'Seu perfil não permite cancelar a OS.';
    end if;
    if current_status = 'entregue' then
      raise exception 'Uma OS entregue não pode ser cancelada.';
    end if;
    if observations is null then raise exception 'Informe o motivo do cancelamento.'; end if;
  else
    raise exception 'Status inválido.';
  end if;

  if target_status = 'pago' then
    select * into balance from public.order_payment_balance(target_order_id);
    if balance.total is null or balance.received <> balance.total then
      raise exception 'O saldo da OS precisa estar zerado antes de marcar como paga.';
    end if;
    if exists (
      select 1 from public.service_order_quotes
      where order_id = target_order_id and state = 'pending'
    ) then
      raise exception 'Responda ou encerre o orçamento pendente antes de marcar a OS como paga.';
    end if;
  end if;
  if char_length(observations) > 2000 then
    raise exception 'A observação deve ter até 2.000 caracteres.';
  end if;

  changed_at := clock_timestamp();
  update public.service_orders
  set status = target_status, updated_at = changed_at
  where company_id = target_company_id and id = target_order_id;

  insert into public.service_order_status_history(
    service_order_id, previous_status, new_status, changed_by, observations, changed_at
  ) values (target_order_id, current_status, target_status, actor_id, observations, changed_at);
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
