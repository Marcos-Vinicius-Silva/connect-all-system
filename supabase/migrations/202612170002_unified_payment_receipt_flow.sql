begin;

create table public.order_payment_discounts (
  order_id uuid primary key references public.service_orders(id) on delete cascade,
  discount_type text not null check (discount_type in ('amount', 'percent')),
  discount_value numeric(12, 2) not null check (discount_value >= 0),
  discount_cents bigint not null check (discount_cents between 0 and 5000000000000),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now()
);

alter table public.order_payment_discounts enable row level security;
revoke all on public.order_payment_discounts from public, anon, authenticated;

create table public.order_payment_receipts (
  id uuid primary key,
  company_id uuid not null,
  order_id uuid not null,
  received_on date not null,
  responsible_user_id uuid not null,
  pass_fee_to_client boolean not null default false,
  gift_description text check (
    gift_description is null or char_length(btrim(gift_description)) between 1 and 200
  ),
  pickup_status text not null check (pickup_status in ('picked_up', 'pending')),
  picked_up_at timestamptz,
  cash_register_id uuid,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (company_id, order_id)
    references public.service_orders(company_id, id) on delete cascade,
  foreign key (company_id, responsible_user_id)
    references public.company_memberships(company_id, user_id) on delete restrict,
  check (
    (pickup_status = 'pending' and picked_up_at is null)
    or (pickup_status = 'picked_up' and picked_up_at is not null)
  )
);

create index order_payment_receipts_order_idx
  on public.order_payment_receipts(company_id, order_id, created_at desc);

alter table public.order_payment_receipts enable row level security;
revoke all on public.order_payment_receipts from public, anon, authenticated;

alter table public.order_payments
  add column if not exists receipt_id uuid references public.order_payment_receipts(id) on delete set null,
  add column if not exists fee_percent numeric(5, 2) not null default 0
    check (fee_percent between 0 and 100),
  add column if not exists fee_cents bigint not null default 0
    check (fee_cents between 0 and 5000000000000),
  add column if not exists pass_fee_to_client boolean not null default false,
  add column if not exists charged_cents bigint;

update public.order_payments
set charged_cents = cents
where charged_cents is null;

alter table public.order_payments
  alter column charged_cents set not null;

alter table public.order_payments
  drop constraint if exists order_payments_charged_cents_check,
  add constraint order_payments_charged_cents_check
    check (charged_cents between 1 and 10000000000000);

create index if not exists order_payments_receipt_idx
  on public.order_payments(receipt_id)
  where receipt_id is not null;

alter table public.service_orders
  add column if not exists picked_up_at timestamptz;

create or replace function public.order_payment_balance(order_ref uuid)
returns table(total bigint, quote_revision integer, received bigint)
language sql stable set search_path = ''
as $$
  select
    case
      when coalesce(q.approved_total, t.cents) is null then null
      else greatest(0, coalesce(q.approved_total, t.cents) - coalesce(d.discount_cents, 0))
    end,
    q.revision,
    coalesce((
      select sum(p.cents)
      from public.order_payments p
      where p.order_id = order_ref and p.reversed_at is null
    ), 0)::bigint
  from (values (order_ref)) as o(id)
  left join public.order_payment_totals t on t.order_id = o.id
  left join public.order_payment_discounts d on d.order_id = o.id
  left join lateral (
    select s.approved_total, s.revision
    from public.service_order_quotes s
    where s.order_id = o.id and s.state = 'approved'
    order by s.revision desc
    limit 1
  ) q on true;
$$;

create or replace function public.read_order_payments(company uuid, order_ref uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null
    or not public.has_company_role(company, array['owner','admin','employee']::public.company_role[])
    or not exists (
      select 1 from public.service_orders where id = order_ref and company_id = company
    )
  then
    raise exception 'Acesso negado aos pagamentos da OS.';
  end if;

  return (
    select jsonb_build_object(
      'subtotal', coalesce(q.approved_total, t.cents),
      'discount_type', d.discount_type,
      'discount_value', coalesce(d.discount_value, 0),
      'discount_cents', coalesce(d.discount_cents, 0),
      'total', b.total,
      'quote_revision', b.quote_revision,
      'received', b.received,
      'picked_up_at', so.picked_up_at,
      'latest_receipt', (
        select jsonb_build_object(
          'id', r.id,
          'received_on', r.received_on,
          'responsible_user_id', r.responsible_user_id,
          'responsible_name', coalesce(
            nullif(btrim(pr.full_name), ''),
            u.email::text,
            'Usuário ' || left(r.responsible_user_id::text, 8)
          ),
          'pass_fee_to_client', r.pass_fee_to_client,
          'gift_description', r.gift_description,
          'pickup_status', r.pickup_status,
          'picked_up_at', r.picked_up_at
        )
        from public.order_payment_receipts r
        left join public.profiles pr on pr.id = r.responsible_user_id
        left join auth.users u on u.id = r.responsible_user_id
        where r.order_id = order_ref and r.company_id = company
        order by r.created_at desc, r.id desc
        limit 1
      ),
      'payments', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'id', p.id,
            'receipt_id', p.receipt_id,
            'cents', p.cents,
            'fee_percent', p.fee_percent,
            'fee_cents', p.fee_cents,
            'pass_fee_to_client', p.pass_fee_to_client,
            'charged_cents', p.charged_cents,
            'kind', p.kind,
            'method', p.method,
            'received_at', p.received_at,
            'reversed_at', p.reversed_at,
            'reversal_reason', p.reversal_reason
          )
          order by p.received_at desc, p.id
        )
        from public.order_payments p
        where p.order_id = order_ref
      ), '[]'::jsonb)
    )
    from public.service_orders so
    cross join lateral public.order_payment_balance(order_ref) b
    left join public.order_payment_totals t on t.order_id = so.id
    left join public.order_payment_discounts d on d.order_id = so.id
    left join lateral (
      select s.approved_total
      from public.service_order_quotes s
      where s.order_id = so.id and s.state = 'approved'
      order by s.revision desc
      limit 1
    ) q on true
    where so.id = order_ref and so.company_id = company
  );
end;
$$;

create or replace function public.set_order_payment_total(
  company uuid,
  order_ref uuid,
  agreed_total bigint
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  order_status public.service_order_status;
  balance record;
  current_discount_cents bigint := 0;
  net_total bigint;
  changed_at timestamptz;
begin
  if auth.uid() is null
    or not public.has_company_role(company, array['owner','admin']::public.company_role[])
  then
    raise exception 'Seu perfil não pode definir o total da OS.';
  end if;

  select status into order_status
  from public.service_orders
  where id = order_ref and company_id = company
  for update;
  if not found or order_status = 'cancelada' then
    raise exception 'A OS não pode receber um total.';
  end if;

  select * into balance from public.order_payment_balance(order_ref);
  if balance.quote_revision is not null then
    raise exception 'O total vem do orçamento aprovado.';
  end if;

  select coalesce(d.discount_cents, 0) into current_discount_cents
  from public.order_payment_discounts d
  where d.order_id = order_ref;

  if agreed_total is null or agreed_total < 0 or agreed_total > 5000000000000 then
    raise exception 'Informe um valor total válido.';
  end if;
  if agreed_total < current_discount_cents then
    raise exception 'O subtotal não pode ser menor que o desconto aplicado.';
  end if;
  net_total := agreed_total - current_discount_cents;
  if net_total < balance.received then
    raise exception 'O total deve ser válido e cobrir o valor já recebido.';
  end if;

  insert into public.order_payment_totals(order_id, cents, updated_by)
  values (order_ref, agreed_total, auth.uid())
  on conflict (order_id) do update set
    cents = excluded.cents,
    updated_by = excluded.updated_by,
    updated_at = clock_timestamp();

  if order_status = 'pago' and net_total <> balance.received then
    changed_at := clock_timestamp();
    update public.service_orders
    set status = 'pronta', updated_at = changed_at
    where id = order_ref and company_id = company;
    insert into public.service_order_status_history(
      service_order_id, previous_status, new_status, changed_by, observations, changed_at
    ) values (
      order_ref, 'pago', 'pronta', auth.uid(), 'Saldo reaberto após alteração do total.', changed_at
    );
  end if;
end;
$$;

create or replace function public.record_order_payment(
  company uuid,
  order_ref uuid,
  payment_ref uuid,
  amount bigint,
  payment_kind text,
  payment_method text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  order_status public.service_order_status;
  existing public.order_payments;
  balance record;
begin
  if auth.uid() is null
    or not public.has_company_role(company, array['owner','admin','employee']::public.company_role[])
  then
    raise exception 'Seu perfil não pode registrar pagamentos.';
  end if;
  if payment_ref is null or amount is null or amount not between 1 and 5000000000000
    or payment_kind is null or payment_kind not in ('deposit','payment')
    or payment_method is null or payment_method not in ('pix','cash','debit','credit','transfer','other')
  then
    raise exception 'Confira o valor, o tipo e a forma de pagamento.';
  end if;

  select status into order_status
  from public.service_orders
  where id = order_ref and company_id = company
  for update;
  if not found then raise exception 'OS não encontrada nesta loja.'; end if;

  select * into existing from public.order_payments where id = payment_ref;
  if found then
    if existing.order_id = order_ref and existing.cents = amount
      and existing.kind = payment_kind and existing.method = payment_method then
      return;
    end if;
    raise exception 'Já existe outro recebimento com esta referência.';
  end if;

  if order_status = 'cancelada' then
    raise exception 'A OS cancelada não aceita novos recebimentos.';
  end if;

  select * into balance from public.order_payment_balance(order_ref);
  if balance.received + amount > coalesce(balance.total, 5000000000000) then
    raise exception 'O valor informado excede o saldo a receber.';
  end if;

  insert into public.order_payments(
    id, order_id, cents, fee_percent, fee_cents, pass_fee_to_client, charged_cents,
    kind, method, received_by
  ) values (
    payment_ref, order_ref, amount, 0, 0, false, amount,
    payment_kind, payment_method, auth.uid()
  );
end;
$$;

create or replace function public.confirm_order_payment_receipt(
  company uuid,
  order_ref uuid,
  receipt_ref uuid,
  target_agreed_total bigint default null,
  target_discount_type text default null,
  target_discount_value numeric default 0,
  target_received_on date default null,
  target_pass_fee_to_client boolean default false,
  target_responsible_user_id uuid default null,
  target_gift_description text default null,
  target_pickup_status text default 'pending',
  target_picked_up_at timestamptz default null,
  target_require_settlement boolean default false,
  target_payments jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  can_manage_money boolean;
  current_status public.service_order_status;
  final_status public.service_order_status;
  existing_receipt public.order_payment_receipts;
  has_pending_quote boolean;
  quote_revision integer;
  current_subtotal bigint;
  current_discount_type text;
  current_discount_value numeric(12, 2) := 0;
  current_discount_cents bigint := 0;
  already_received bigint := 0;
  effective_discount_type text;
  effective_discount_value numeric(12, 2);
  new_discount_cents bigint := 0;
  discount_changed boolean := false;
  net_total bigint;
  remaining_before bigint;
  incoming_principal bigint := 0;
  payment_count integer := 0;
  will_settle boolean := false;
  effective_responsible uuid;
  effective_received_on date;
  effective_gift text;
  effective_pickup_status text;
  effective_picked_up_at timestamptz;
  payment_timestamp timestamptz;
  event_ts timestamptz;
  consumed_count integer := 0;
  leg record;
  res record;
  leg_fee_cents bigint;
  leg_charged_cents bigint;
  final_balance record;
  payment_note text;
  pickup_note text;
begin
  if actor_id is null
    or not public.has_company_role(company, array['owner','admin','employee']::public.company_role[])
  then
    raise exception 'Seu perfil não pode confirmar recebimentos.';
  end if;
  if receipt_ref is null then
    raise exception 'Referência do recebimento inválida.';
  end if;

  can_manage_money := public.has_company_role(company, array['owner','admin']::public.company_role[]);

  select status into current_status
  from public.service_orders
  where id = order_ref and company_id = company
  for update;
  if not found then
    raise exception 'OS não encontrada nesta loja.';
  end if;

  select * into existing_receipt
  from public.order_payment_receipts
  where id = receipt_ref;
  if found then
    if existing_receipt.company_id = company and existing_receipt.order_id = order_ref then
      select * into final_balance from public.order_payment_balance(order_ref);
      return jsonb_build_object(
        'receipt_id', existing_receipt.id,
        'status', current_status,
        'total', final_balance.total,
        'received', final_balance.received,
        'balance', case when final_balance.total is null then null else greatest(0, final_balance.total - final_balance.received) end,
        'consumed_reservations', 0
      );
    end if;
    raise exception 'Já existe outro recebimento com esta referência.';
  end if;

  if current_status = 'cancelada' then
    raise exception 'A OS cancelada não aceita novos recebimentos.';
  end if;

  has_pending_quote := exists (
    select 1 from public.service_order_quotes
    where order_id = order_ref and state = 'pending'
  );
  if coalesce(target_require_settlement, false) and has_pending_quote then
    raise exception 'Responda ou encerre o orçamento pendente antes de marcar a OS como paga.';
  end if;

  effective_responsible := coalesce(target_responsible_user_id, actor_id);
  if not exists (
    select 1 from public.company_memberships m
    where m.company_id = company
      and m.user_id = effective_responsible
      and coalesce((to_jsonb(m) ->> 'enabled')::boolean, true)
  ) then
    raise exception 'Selecione um responsável ativo desta loja.';
  end if;

  effective_received_on := coalesce(target_received_on, (now() at time zone 'America/Sao_Paulo')::date);
  if effective_received_on not between date '2000-01-01' and date '9999-12-31' then
    raise exception 'Informe uma data de recebimento válida.';
  end if;

  effective_gift := nullif(btrim(coalesce(target_gift_description, '')), '');
  if effective_gift is not null and char_length(effective_gift) > 200 then
    raise exception 'A descrição do brinde deve ter até 200 caracteres.';
  end if;

  select
    coalesce(q.approved_total, t.cents),
    q.revision,
    d.discount_type,
    coalesce(d.discount_value, 0),
    coalesce(d.discount_cents, 0),
    coalesce((
      select sum(p.cents)
      from public.order_payments p
      where p.order_id = order_ref and p.reversed_at is null
    ), 0)::bigint
  into
    current_subtotal,
    quote_revision,
    current_discount_type,
    current_discount_value,
    current_discount_cents,
    already_received
  from (values (order_ref)) as o(id)
  left join public.order_payment_totals t on t.order_id = o.id
  left join public.order_payment_discounts d on d.order_id = o.id
  left join lateral (
    select s.approved_total, s.revision
    from public.service_order_quotes s
    where s.order_id = o.id and s.state = 'approved'
    order by s.revision desc
    limit 1
  ) q on true;

  if target_agreed_total is not null then
    if quote_revision is not null then
      if target_agreed_total <> current_subtotal then
        raise exception 'O subtotal vem do orçamento aprovado.';
      end if;
    elsif target_agreed_total is distinct from current_subtotal then
      if not can_manage_money then
        raise exception 'Apenas proprietário ou administrador pode definir o total da OS.';
      end if;
      if target_agreed_total not between 0 and 5000000000000 then
        raise exception 'Informe um subtotal válido.';
      end if;
      insert into public.order_payment_totals(order_id, cents, updated_by)
      values (order_ref, target_agreed_total, actor_id)
      on conflict (order_id) do update set
        cents = excluded.cents,
        updated_by = excluded.updated_by,
        updated_at = clock_timestamp();
      current_subtotal := target_agreed_total;
    end if;
  end if;

  effective_discount_type := coalesce(nullif(btrim(coalesce(target_discount_type, '')), ''), 'amount');
  if effective_discount_type not in ('amount', 'percent') then
    raise exception 'Tipo de desconto inválido.';
  end if;
  effective_discount_value := round(coalesce(target_discount_value, 0), 2);
  if effective_discount_value < 0 then
    raise exception 'O desconto não pode ser negativo.';
  end if;

  if effective_discount_value = 0 then
    new_discount_cents := 0;
  else
    if current_subtotal is null then
      raise exception 'Defina o subtotal da OS antes de aplicar desconto.';
    end if;
    if effective_discount_type = 'percent' then
      if effective_discount_value > 100 then
        raise exception 'O desconto percentual deve estar entre 0%% e 100%%.';
      end if;
      new_discount_cents := round(current_subtotal::numeric * effective_discount_value / 100.0)::bigint;
    else
      new_discount_cents := round(effective_discount_value * 100.0)::bigint;
      if new_discount_cents > current_subtotal then
        raise exception 'O desconto não pode ser maior que o subtotal da OS.';
      end if;
    end if;
  end if;

  discount_changed := (new_discount_cents is distinct from current_discount_cents)
    or (
      new_discount_cents > 0
      and (
        effective_discount_type is distinct from current_discount_type
        or effective_discount_value is distinct from current_discount_value
      )
    );

  if discount_changed and not can_manage_money then
    raise exception 'Apenas proprietário ou administrador pode aplicar ou alterar desconto.';
  end if;

  net_total := case
    when current_subtotal is null then null
    else greatest(0, current_subtotal - new_discount_cents)
  end;

  if net_total is not null and net_total < already_received then
    raise exception 'O desconto não pode deixar o total abaixo do valor já recebido.';
  end if;

  if discount_changed then
    if new_discount_cents = 0 then
      delete from public.order_payment_discounts where order_id = order_ref;
    else
      insert into public.order_payment_discounts(
        order_id, discount_type, discount_value, discount_cents, updated_by, updated_at
      ) values (
        order_ref, effective_discount_type, effective_discount_value, new_discount_cents, actor_id, clock_timestamp()
      )
      on conflict (order_id) do update set
        discount_type = excluded.discount_type,
        discount_value = excluded.discount_value,
        discount_cents = excluded.discount_cents,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at;
    end if;
  end if;

  if target_payments is null or jsonb_typeof(target_payments) <> 'array' then
    raise exception 'Informe a lista de formas de pagamento.';
  end if;
  payment_count := jsonb_array_length(target_payments);
  if payment_count > 10 then
    raise exception 'Informe no máximo 10 formas de pagamento por recebimento.';
  end if;

  if payment_count > 0 then
    if exists (
      select 1
      from jsonb_to_recordset(target_payments) as p(
        id uuid,
        method text,
        kind text,
        cents bigint,
        fee_percent numeric
      )
      where p.method is null or p.method not in ('pix','cash','debit','credit','transfer','other')
        or coalesce(p.kind, 'payment') not in ('deposit','payment')
        or p.cents is null or p.cents not between 1 and 5000000000000
        or coalesce(p.fee_percent, 0) < 0 or coalesce(p.fee_percent, 0) > 100
    ) then
      raise exception 'Confira os valores, métodos e taxas das formas de pagamento.';
    end if;

    select coalesce(sum(p.cents), 0)::bigint
    into incoming_principal
    from jsonb_to_recordset(target_payments) as p(cents bigint);
  end if;

  remaining_before := case
    when net_total is null then null
    else net_total - already_received
  end;

  if remaining_before is not null and incoming_principal > remaining_before then
    raise exception 'O valor informado excede o saldo a receber.';
  end if;

  if coalesce(target_require_settlement, false) then
    if net_total is null then
      raise exception 'Defina o total da OS antes de marcar como paga.';
    end if;
    if already_received + incoming_principal <> net_total then
      raise exception 'O valor recebido precisa quitar o saldo restante da OS.';
    end if;
  elsif payment_count = 0 and (net_total is null or already_received <> net_total) then
    raise exception 'Informe ao menos uma forma de pagamento com valor maior que zero.';
  end if;

  will_settle := (
    net_total is not null
    and not has_pending_quote
    and already_received + incoming_principal = net_total
  );

  effective_pickup_status := case
    when will_settle then coalesce(nullif(btrim(coalesce(target_pickup_status, '')), ''), 'pending')
    else 'pending'
  end;
  if effective_pickup_status not in ('picked_up', 'pending') then
    raise exception 'Informe a situação de retirada do aparelho.';
  end if;

  if effective_pickup_status = 'picked_up' then
    effective_picked_up_at := coalesce(target_picked_up_at, clock_timestamp());
  else
    effective_picked_up_at := null;
  end if;

  insert into public.order_payment_receipts(
    id, company_id, order_id, received_on, responsible_user_id,
    pass_fee_to_client, gift_description, pickup_status, picked_up_at, created_by
  ) values (
    receipt_ref, company, order_ref, effective_received_on, effective_responsible,
    coalesce(target_pass_fee_to_client, false), effective_gift, effective_pickup_status,
    effective_picked_up_at, actor_id
  );

  if effective_received_on = (clock_timestamp() at time zone 'America/Sao_Paulo')::date then
    payment_timestamp := clock_timestamp();
  else
    payment_timestamp := (
      effective_received_on::timestamp + (clock_timestamp() at time zone 'America/Sao_Paulo')::time
    ) at time zone 'America/Sao_Paulo';
  end if;

  for leg in
    select
      coalesce(p.id, gen_random_uuid()) as id,
      p.method,
      coalesce(p.kind, 'payment') as kind,
      p.cents,
      round(coalesce(p.fee_percent, 0), 2) as fee_percent
    from jsonb_to_recordset(target_payments) as p(
      id uuid,
      method text,
      kind text,
      cents bigint,
      fee_percent numeric
    )
  loop
    leg_fee_cents := round(leg.cents::numeric * leg.fee_percent / 100.0)::bigint;
    leg_charged_cents := case
      when coalesce(target_pass_fee_to_client, false) then leg.cents + leg_fee_cents
      else leg.cents
    end;

    insert into public.order_payments(
      id, order_id, receipt_id, cents, fee_percent, fee_cents,
      pass_fee_to_client, charged_cents, kind, method, received_at, received_by
    ) values (
      leg.id, order_ref, receipt_ref, leg.cents, leg.fee_percent, leg_fee_cents,
      coalesce(target_pass_fee_to_client, false), leg_charged_cents,
      leg.kind, leg.method, payment_timestamp, effective_responsible
    );
  end loop;

  final_status := current_status;

  if will_settle then
    event_ts := clock_timestamp();
    payment_note := case
      when effective_gift is not null then 'Recebimento confirmado. Brinde: ' || effective_gift
      else 'Recebimento confirmado.'
    end;

    if effective_pickup_status = 'picked_up' then
      for res in
        select id, part_id, quantity
        from public.stock_reservations
        where order_id = order_ref and company_id = company and status = 'reserved'
        order by part_id, id
        for update
      loop
        update public.stock_parts
        set on_hand = on_hand - res.quantity,
            reserved = reserved - res.quantity
        where company_id = company
          and id = res.part_id
          and on_hand >= res.quantity
          and reserved >= res.quantity;
        if not found then
          raise exception 'Estoque insuficiente para dar baixa automática nas peças reservadas.';
        end if;

        update public.stock_reservations
        set status = 'consumed'
        where id = res.id;

        insert into public.stock_movements(
          company_id, part_id, quantity, reason, reference_id, actor
        ) values (
          company, res.part_id, -res.quantity,
          'Baixa automática na retirada da OS', res.id, actor_id
        );

        consumed_count := consumed_count + 1;
      end loop;

      if current_status <> 'entregue' then
        if current_status <> 'pago' then
          insert into public.service_order_status_history(
            service_order_id, previous_status, new_status, changed_by, observations, changed_at
          ) values (
            order_ref, current_status, 'pago', actor_id, payment_note, event_ts
          );
          event_ts := event_ts + interval '1 millisecond';
        end if;

        pickup_note := case
          when consumed_count > 0 then
            'Aparelho retirado na confirmação do pagamento com baixa automática de ' || consumed_count || ' reserva(s) de estoque.'
          else
            'Aparelho retirado na confirmação do pagamento.'
        end;

        update public.service_orders
        set status = 'entregue',
            picked_up_at = effective_picked_up_at,
            updated_at = event_ts
        where id = order_ref and company_id = company;

        insert into public.service_order_status_history(
          service_order_id, previous_status, new_status, changed_by, observations, changed_at
        ) values (
          order_ref, 'pago', 'entregue', actor_id, pickup_note, event_ts
        );
        final_status := 'entregue';
      else
        update public.service_orders
        set picked_up_at = coalesce(picked_up_at, effective_picked_up_at),
            updated_at = event_ts
        where id = order_ref and company_id = company;
      end if;
    else
      if current_status <> 'pago'
        and (current_status <> 'entregue' or coalesce(target_require_settlement, false))
      then
        update public.service_orders
        set status = 'pago',
            updated_at = event_ts
        where id = order_ref and company_id = company;

        insert into public.service_order_status_history(
          service_order_id, previous_status, new_status, changed_by, observations, changed_at
        ) values (
          order_ref, current_status, 'pago', actor_id,
          payment_note || ' Aguardando retirada.', event_ts
        );
        final_status := 'pago';
      end if;
    end if;
  end if;

  select * into final_balance from public.order_payment_balance(order_ref);

  return jsonb_build_object(
    'receipt_id', receipt_ref,
    'status', final_status,
    'subtotal', current_subtotal,
    'discount_cents', new_discount_cents,
    'total', final_balance.total,
    'received', final_balance.received,
    'balance', case when final_balance.total is null then null else greatest(0, final_balance.total - final_balance.received) end,
    'consumed_reservations', consumed_count
  );
end;
$$;

revoke all on function public.order_payment_balance(uuid),
  public.read_order_payments(uuid, uuid),
  public.set_order_payment_total(uuid, uuid, bigint),
  public.record_order_payment(uuid, uuid, uuid, bigint, text, text),
  public.confirm_order_payment_receipt(
    uuid, uuid, uuid, bigint, text, numeric, date, boolean, uuid, text, text, timestamptz, boolean, jsonb
  ) from public, anon, authenticated;

grant execute on function
  public.read_order_payments(uuid, uuid),
  public.set_order_payment_total(uuid, uuid, bigint),
  public.record_order_payment(uuid, uuid, uuid, bigint, text, text),
  public.confirm_order_payment_receipt(
    uuid, uuid, uuid, bigint, text, numeric, date, boolean, uuid, text, text, timestamptz, boolean, jsonb
  ) to authenticated;

notify pgrst, 'reload schema';
commit;
