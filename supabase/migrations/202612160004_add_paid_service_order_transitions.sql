begin;

create or replace function public.change_service_order_status(
  target_company_id uuid,
  target_order_id uuid,
  expected_status public.service_order_status,
  target_status public.service_order_status,
  target_observations text default null
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  current_status public.service_order_status;
  observations text := nullif(regexp_replace(target_observations, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  changed_at timestamptz;
  balance record;
begin
  if actor_id is null or not public.is_company_member(target_company_id) then
    raise exception 'Acesso negado à ordem de serviço.';
  end if;
  if not public.has_company_role(target_company_id, array['owner','admin']::public.company_role[])
    and not coalesce(case
      when target_status in ('entregue','pago') then public.has_company_role(target_company_id, array['employee']::public.company_role[])
      when target_status in ('em_diagnostico','aguardando_aprovacao','em_reparo','pronta') then public.has_company_role(target_company_id, array['manager']::public.company_role[])
      else false end, false) then
    raise exception 'Seu perfil não permite esta alteração de status.';
  end if;

  select status into current_status from public.service_orders
  where company_id = target_company_id and id = target_order_id for update;
  if not found then raise exception 'Ordem de serviço não encontrada.'; end if;
  if current_status is distinct from expected_status then
    raise exception 'A ordem foi atualizada por outra pessoa. Confira o status atual.';
  end if;
  if target_status is null or not (case current_status
    when 'aberta' then target_status in ('em_diagnostico','cancelada')
    when 'em_diagnostico' then target_status in ('aguardando_aprovacao','em_reparo','cancelada')
    when 'aguardando_aprovacao' then target_status in ('em_diagnostico','em_reparo','cancelada')
    when 'em_reparo' then target_status in ('pronta','cancelada')
    when 'pronta' then target_status in ('em_reparo','pago','entregue','cancelada')
    when 'pago' then target_status in ('entregue','cancelada')
    else false end) then
    raise exception 'Mudança de status inválida.';
  end if;
  if target_status = 'pago' then
    select * into balance from public.order_payment_balance(target_order_id);
    if balance.total is null or balance.received <> balance.total then
      raise exception 'O saldo da OS precisa estar zerado antes de marcar como paga.';
    end if;
    if exists (select 1 from public.service_order_quotes where order_id = target_order_id and state = 'pending') then
      raise exception 'Responda ou encerre o orçamento pendente antes de marcar a OS como paga.';
    end if;
  end if;
  if target_status = 'cancelada' and observations is null then
    raise exception 'Informe o motivo do cancelamento.';
  end if;
  if char_length(observations) > 2000 then raise exception 'A observação deve ter até 2.000 caracteres.'; end if;

  changed_at := clock_timestamp();
  update public.service_orders set status = target_status, updated_at = changed_at
  where company_id = target_company_id and id = target_order_id;
  insert into public.service_order_status_history(service_order_id, previous_status, new_status, changed_by, observations, changed_at)
  values (target_order_id, current_status, target_status, actor_id, observations, changed_at);
end;
$$;

create function public.prevent_quote_change_for_paid_order()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if exists (select 1 from public.service_orders where id = new.order_id and status = 'pago') then
    raise exception 'A OS paga não permite alterar orçamentos.';
  end if;
  return new;
end;
$$;
create trigger service_order_quotes_not_paid
  before insert or update on public.service_order_quotes
  for each row execute function public.prevent_quote_change_for_paid_order();

create or replace function public.set_order_payment_total(company uuid, order_ref uuid, agreed_total bigint)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  order_status public.service_order_status;
  balance record;
  changed_at timestamptz;
begin
  if not public.has_company_role(company, array['owner','admin']::public.company_role[]) then
    raise exception 'Seu perfil não pode definir o total da OS.';
  end if;
  select status into order_status from public.service_orders where id = order_ref and company_id = company for update;
  if not found or order_status = 'cancelada' then raise exception 'A OS não pode receber um total.'; end if;
  select * into balance from public.order_payment_balance(order_ref);
  if balance.quote_revision is not null then raise exception 'O total vem do orçamento aprovado.'; end if;
  if agreed_total is null or agreed_total < balance.received or agreed_total > 5000000000000 then
    raise exception 'O total deve ser válido e cobrir o valor já recebido.';
  end if;
  insert into public.order_payment_totals(order_id, cents, updated_by)
  values (order_ref, agreed_total, auth.uid())
  on conflict (order_id) do update set cents = excluded.cents,
    updated_by = excluded.updated_by, updated_at = clock_timestamp();
  if order_status = 'pago' and agreed_total <> balance.received then
    changed_at := clock_timestamp();
    update public.service_orders set status = 'pronta', updated_at = changed_at where id = order_ref and company_id = company;
    insert into public.service_order_status_history(service_order_id, previous_status, new_status, changed_by, observations, changed_at)
    values (order_ref, 'pago', 'pronta', auth.uid(), 'Saldo reaberto após alteração do total.', changed_at);
  end if;
end;
$$;

create or replace function public.reverse_order_payment(company uuid, order_ref uuid, payment_ref uuid, reason text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  order_status public.service_order_status;
  balance record;
  changed_at timestamptz;
begin
  if not public.has_company_role(company, array['owner','admin']::public.company_role[]) then
    raise exception 'Seu perfil não pode estornar pagamentos.';
  end if;
  if coalesce(char_length(btrim(reason)), 0) not between 1 and 200 then
    raise exception 'Informe o motivo do estorno.';
  end if;
  select status into order_status from public.service_orders where id = order_ref and company_id = company for update;
  if not found then raise exception 'OS não encontrada nesta loja.'; end if;
  update public.order_payments p
  set reversed_at = clock_timestamp(), reversed_by = auth.uid(), reversal_reason = btrim(reason)
  where p.id = payment_ref and p.order_id = order_ref and p.reversed_at is null;
  if not found then raise exception 'Pagamento indisponível para estorno.'; end if;
  select * into balance from public.order_payment_balance(order_ref);
  if order_status = 'pago' and (balance.total is null or balance.received <> balance.total) then
    changed_at := clock_timestamp();
    update public.service_orders set status = 'pronta', updated_at = changed_at where id = order_ref and company_id = company;
    insert into public.service_order_status_history(service_order_id, previous_status, new_status, changed_by, observations, changed_at)
    values (order_ref, 'pago', 'pronta', auth.uid(), 'Saldo reaberto após estorno de pagamento.', changed_at);
  end if;
end;
$$;

create or replace function public.order_acceptance_is_open(
  stage text, ready_event uuid, order_ref uuid, order_status public.service_order_status
)
returns boolean language sql stable set search_path = ''
as $$
  select case stage
    when 'intake' then order_status not in ('entregue','cancelada')
    when 'pickup' then order_status in ('pronta','pago','entregue')
      and ready_event = public.order_latest_ready_event(order_ref)
    else false end;
$$;

create or replace function public.read_operations_report(company uuid, starts_on date, ends_on date)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  starts_at timestamptz;
  ends_before timestamptz;
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  result jsonb;
begin
  if not public.has_company_role(company, array['owner','admin']::public.company_role[]) then
    raise exception 'Seu perfil não pode consultar relatórios operacionais.';
  end if;
  if starts_on is null or ends_on is null
    or starts_on not between date '0001-01-01' and date '9999-12-31'
    or ends_on not between date '0001-01-01' and date '9999-12-31'
    or ends_on < starts_on then raise exception 'Informe um período válido.'; end if;
  starts_at := starts_on::timestamp at time zone 'America/Sao_Paulo';
  ends_before := (ends_on + 1)::timestamp at time zone 'America/Sao_Paulo';
  with deliveries as (
    select o.created_at, o.completion_due_on, min(h.changed_at) as delivered_at
    from public.service_orders o join public.service_order_status_history h on h.service_order_id = o.id
    where o.company_id = company and o.status = 'entregue' and h.new_status = 'entregue'
      and h.changed_at >= starts_at and h.changed_at < ends_before group by o.id
  ), delivery_totals as (
    select count(*) as delivered_count,
      round(avg(extract(epoch from delivered_at - created_at) / 3600), 2) as average_hours,
      count(completion_due_on) as with_due_date,
      count(*) filter (where (delivered_at at time zone 'America/Sao_Paulo')::date <= completion_due_on) as on_time
    from deliveries
  ), queue as (
    select o.assigned_to, count(*) as active_orders,
      count(*) filter (where o.status in ('pronta','pago')) as ready_orders,
      count(*) filter (where o.status not in ('pronta','pago') and o.completion_due_on < today) as overdue_orders
    from public.service_orders o where o.company_id = company and o.created_at >= starts_at and o.created_at < ends_before
      and o.status not in ('entregue','cancelada') group by o.assigned_to
  ), named_queue as (
    select q.*, case when q.assigned_to is null then 'Sem responsável'
      else coalesce(nullif(btrim(p.full_name), ''), 'Usuário ' || left(q.assigned_to::text, 8)) end as technician
    from queue q left join public.profiles p on p.id = q.assigned_to
  )
  select jsonb_build_object(
    'delivered_count', d.delivered_count, 'average_hours', d.average_hours,
    'with_due_date', d.with_due_date, 'on_time', d.on_time,
    'on_time_percentage', round(100.0 * d.on_time / nullif(d.with_due_date, 0), 2),
    'warranty_returns', (select count(*) from public.service_order_warranty_returns r
      join public.service_orders o on o.company_id = r.company_id and o.id = r.return_order_id
      where r.company_id = company and o.created_at >= starts_at and o.created_at < ends_before),
    'queue', coalesce((select jsonb_agg(jsonb_build_object('technician', q.technician,
      'active_orders', q.active_orders, 'ready_orders', q.ready_orders, 'overdue_orders', q.overdue_orders)
      order by q.assigned_to is null, q.active_orders desc, q.technician, q.assigned_to) from named_queue q), '[]'::jsonb)
  ) into result from delivery_totals d;
  return result;
end;
$$;

notify pgrst, 'reload schema';
commit;
