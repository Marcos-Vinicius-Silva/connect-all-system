begin;

create table public.order_payment_totals (
  order_id uuid primary key references public.service_orders(id) on delete cascade,
  cents bigint not null check (cents between 0 and 5000000000000),
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);

create table public.order_payments (
  id uuid primary key,
  order_id uuid not null references public.service_orders(id) on delete cascade,
  cents bigint not null check (cents between 1 and 5000000000000),
  kind text not null check (kind in ('deposit', 'payment')),
  method text not null check (method in ('pix','cash','debit','credit','transfer','other')),
  received_at timestamptz not null default now(),
  received_by uuid not null,
  reversed_at timestamptz,
  reversed_by uuid,
  reversal_reason text,
  check (
    (reversed_at is null and reversed_by is null and reversal_reason is null) or
    (reversed_at is not null and reversed_by is not null and reversal_reason is not null
      and char_length(btrim(reversal_reason)) between 1 and 200)
  )
);

create index order_payments_order_idx on public.order_payments(order_id, received_at desc);

alter table public.order_payment_totals enable row level security;
alter table public.order_payments enable row level security;
revoke all on public.order_payment_totals, public.order_payments from public, anon, authenticated;

create function public.order_payment_balance(order_ref uuid)
returns table(total bigint, quote_revision integer, received bigint)
language sql stable set search_path = ''
as $$
  select coalesce(q.approved_total, t.cents), q.revision,
    coalesce((select sum(p.cents) from public.order_payments p
      where p.order_id = order_ref and p.reversed_at is null), 0)::bigint
  from (values (order_ref)) as o(id)
  left join public.order_payment_totals t on t.order_id = o.id
  left join lateral (
    select s.approved_total, s.revision
    from public.service_order_quotes s where s.order_id = o.id and s.state = 'approved'
    order by s.revision desc limit 1
  ) q on true;
$$;

create function public.read_order_payments(company uuid, order_ref uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.has_company_role(company, array['owner','admin','employee']::public.company_role[])
    or not exists (select 1 from public.service_orders where id = order_ref and company_id = company)
  then raise exception 'Acesso negado aos pagamentos da OS.'; end if;

  return (
    select jsonb_build_object('total', b.total, 'quote_revision', b.quote_revision, 'received', b.received,
      'payments', coalesce((
        select jsonb_agg(jsonb_build_object('id', p.id, 'cents', p.cents, 'kind', p.kind,
          'method', p.method, 'received_at', p.received_at, 'reversed_at', p.reversed_at,
          'reversal_reason', p.reversal_reason) order by p.received_at desc, p.id)
        from public.order_payments p where p.order_id = order_ref
      ), '[]'::jsonb))
    from public.order_payment_balance(order_ref) b
  );
end;
$$;

create function public.set_order_payment_total(company uuid, order_ref uuid, agreed_total bigint)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  order_status public.service_order_status;
  balance record;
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
end;
$$;

create function public.record_order_payment(
  company uuid, order_ref uuid, payment_ref uuid, amount bigint, payment_kind text, payment_method text
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  order_status public.service_order_status;
  existing public.order_payments;
  balance record;
begin
  if not public.has_company_role(company, array['owner','admin','employee']::public.company_role[]) then
    raise exception 'Seu perfil não pode registrar pagamentos.';
  end if;
  if payment_ref is null or amount is null or amount not between 1 and 5000000000000
    or payment_kind is null or payment_kind not in ('deposit','payment')
    or payment_method is null or payment_method not in ('pix','cash','debit','credit','transfer','other')
  then raise exception 'Confira o valor, o tipo e a forma de pagamento.'; end if;

  select status into order_status from public.service_orders where id = order_ref and company_id = company for update;
  if not found then raise exception 'OS não encontrada nesta loja.'; end if;
  select * into existing from public.order_payments where id = payment_ref;
  if found then
    if existing.order_id = order_ref and existing.cents = amount
      and existing.kind = payment_kind and existing.method = payment_method then return; end if;
    raise exception 'Já existe outro recebimento com esta referência.';
  end if;
  if order_status = 'cancelada' then raise exception 'A OS cancelada não aceita novos recebimentos.'; end if;

  select * into balance from public.order_payment_balance(order_ref);
  if balance.received + amount > coalesce(balance.total, 5000000000000) then
    raise exception 'O valor informado excede o saldo a receber.';
  end if;
  insert into public.order_payments(id, order_id, cents, kind, method, received_by)
  values (payment_ref, order_ref, amount, payment_kind, payment_method, auth.uid());
end;
$$;

create function public.reverse_order_payment(company uuid, order_ref uuid, payment_ref uuid, reason text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_company_role(company, array['owner','admin']::public.company_role[]) then
    raise exception 'Seu perfil não pode estornar pagamentos.';
  end if;
  if coalesce(char_length(btrim(reason)), 0) not between 1 and 200 then
    raise exception 'Informe o motivo do estorno.';
  end if;
  perform 1 from public.service_orders where id = order_ref and company_id = company for update;
  if not found then raise exception 'OS não encontrada nesta loja.'; end if;
  update public.order_payments p
  set reversed_at = clock_timestamp(), reversed_by = auth.uid(), reversal_reason = btrim(reason)
  where p.id = payment_ref and p.order_id = order_ref and p.reversed_at is null;
  if not found then raise exception 'Pagamento indisponível para estorno.'; end if;
end;
$$;

revoke all on function public.order_payment_balance(uuid), public.read_order_payments(uuid,uuid),
  public.set_order_payment_total(uuid,uuid,bigint), public.record_order_payment(uuid,uuid,uuid,bigint,text,text),
  public.reverse_order_payment(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.read_order_payments(uuid,uuid), public.set_order_payment_total(uuid,uuid,bigint),
  public.record_order_payment(uuid,uuid,uuid,bigint,text,text), public.reverse_order_payment(uuid,uuid,uuid,text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
