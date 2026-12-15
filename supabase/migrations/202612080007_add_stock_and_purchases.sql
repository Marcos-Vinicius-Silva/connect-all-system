begin;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conrelid = 'public.service_orders'::regclass
      and conname = 'service_orders_company_id_id_unique'
  ) then
    alter table public.service_orders add constraint service_orders_company_id_id_unique unique (company_id, id);
  end if;
end;
$$;

create table public.stock_parts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  sku text not null check (char_length(sku) between 1 and 60),
  name text not null check (char_length(name) between 1 and 150),
  minimum integer not null check (minimum between 0 and 1000000),
  on_hand integer not null default 0 check (on_hand between 0 and 1000000),
  reserved integer not null default 0 check (reserved between 0 and on_hand),
  unique (company_id, id),
  unique (company_id, sku)
);

create table public.stock_purchases (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  supplier text not null check (char_length(supplier) between 1 and 150),
  expected_on date check (expected_on between date '0001-01-01' and date '9999-12-31'),
  items jsonb not null,
  status text not null default 'ordered' check (status in ('ordered', 'received', 'cancelled')),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  order_id uuid not null,
  part_id uuid not null,
  quantity integer not null check (quantity between 1 and 1000000),
  status text not null default 'reserved' check (status in ('reserved', 'consumed', 'released', 'reversed')),
  created_at timestamptz not null default now(),
  foreign key (company_id, order_id) references public.service_orders(company_id, id) on delete cascade,
  foreign key (company_id, part_id) references public.stock_parts(company_id, id) on delete cascade
);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  part_id uuid not null,
  quantity integer not null check (quantity <> 0),
  reason text not null check (char_length(reason) between 1 and 200),
  reference_id uuid,
  actor uuid not null,
  created_at timestamptz not null default now(),
  foreign key (company_id, part_id) references public.stock_parts(company_id, id) on delete cascade
);

create index stock_reservations_order_idx on public.stock_reservations(company_id, order_id, created_at);
create index stock_purchases_company_idx on public.stock_purchases(company_id, created_at desc);
create index stock_movements_part_idx on public.stock_movements(company_id, part_id, created_at desc);

alter table public.stock_parts enable row level security;
alter table public.stock_purchases enable row level security;
alter table public.stock_reservations enable row level security;
alter table public.stock_movements enable row level security;

revoke all on public.stock_parts, public.stock_purchases, public.stock_reservations, public.stock_movements
  from public, anon, authenticated;
grant select on public.stock_parts, public.stock_purchases, public.stock_reservations, public.stock_movements
  to authenticated;

create policy stock_parts_read on public.stock_parts for select to authenticated
  using (public.is_company_member(company_id));
create policy stock_purchases_read on public.stock_purchases for select to authenticated
  using (public.has_company_role(company_id, array['owner','admin']::public.company_role[]));
create policy stock_reservations_read on public.stock_reservations for select to authenticated
  using (public.is_company_member(company_id));
create policy stock_movements_read on public.stock_movements for select to authenticated
  using (public.has_company_role(company_id, array['owner','admin']::public.company_role[]));

create function public.save_stock_part(company uuid, part_ref uuid, part_sku text, part_name text, part_minimum integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_company_role(company, array['owner','admin']::public.company_role[]) then
    raise exception 'Seu perfil não pode cadastrar ou editar peças.';
  end if;
  if part_ref is null then
    insert into public.stock_parts (company_id, sku, name, minimum)
    values (company, upper(btrim(part_sku)), btrim(part_name), part_minimum);
  else
    update public.stock_parts set sku = upper(btrim(part_sku)), name = btrim(part_name), minimum = part_minimum
    where company_id = company and id = part_ref;
    if not found then raise exception 'Peça não encontrada nesta loja.'; end if;
  end if;
exception when unique_violation then
  raise exception 'Já existe uma peça com esse código na loja.';
end;
$$;

create function public.adjust_stock_part(company uuid, part_ref uuid, difference integer, adjustment_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.has_company_role(company, array['owner','admin']::public.company_role[]) then
    raise exception 'Seu perfil não pode ajustar o estoque.';
  end if;
  if difference is null or difference = 0 or difference not between -1000000 and 1000000
    or coalesce(char_length(btrim(adjustment_reason)), 0) not between 1 and 200 then
    raise exception 'Informe a quantidade e o motivo do ajuste.';
  end if;
  update public.stock_parts set on_hand = on_hand + difference
  where company_id = company and id = part_ref and on_hand + difference between reserved and 1000000;
  if not found then raise exception 'O ajuste excede o limite ou compromete a quantidade reservada.'; end if;
  insert into public.stock_movements(company_id, part_id, quantity, reason, actor)
  values (company, part_ref, difference, btrim(adjustment_reason), auth.uid());
end;
$$;

create function public.create_stock_purchase(company uuid, supplier_name text, expected_date date, purchase_items jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  validated_items jsonb;
begin
  if not public.has_company_role(company, array['owner','admin']::public.company_role[]) then
    raise exception 'Seu perfil não pode registrar pedidos.';
  end if;
  if jsonb_typeof(purchase_items) is distinct from 'array' then raise exception 'Informe os itens do pedido.'; end if;
  if jsonb_array_length(purchase_items) not between 1 and 50 then raise exception 'Informe de 1 a 50 itens.'; end if;
  select jsonb_agg(jsonb_build_object('part_id', p.id, 'name', p.name, 'sku', p.sku, 'quantity', i.quantity) order by p.sku)
  into validated_items
  from jsonb_to_recordset(purchase_items) as i(part_id uuid, quantity integer)
  join public.stock_parts p on p.id = i.part_id and p.company_id = company
  where i.quantity between 1 and 1000000;
  if jsonb_array_length(validated_items) is distinct from jsonb_array_length(purchase_items)
    or exists (select 1 from jsonb_array_elements(validated_items) as item group by item ->> 'part_id' having count(*) > 1) then
    raise exception 'Selecione peças distintas da loja e informe as quantidades.';
  end if;

  insert into public.stock_purchases(company_id, supplier, expected_on, items)
  values (company, btrim(supplier_name), expected_date, validated_items);
end;
$$;

create function public.finish_stock_purchase(company uuid, purchase_ref uuid, decision text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  purchase public.stock_purchases;
  item record;
begin
  if not public.has_company_role(company, array['owner','admin']::public.company_role[]) then
    raise exception 'Seu perfil não pode atualizar pedidos.';
  end if;
  if decision is null or decision not in ('received','cancelled') then raise exception 'Operação inválida.'; end if;
  select * into purchase from public.stock_purchases where id = purchase_ref and company_id = company for update;
  if not found or purchase.status <> 'ordered' then raise exception 'Este pedido já foi encerrado ou não existe.'; end if;
  if decision = 'received' then
    for item in
      select * from jsonb_to_recordset(purchase.items) as i(part_id uuid, quantity integer) order by part_id
    loop
      update public.stock_parts set on_hand = on_hand + item.quantity
      where company_id = company and id = item.part_id and on_hand + item.quantity <= 1000000;
      if not found then raise exception 'O recebimento excede o limite de saldo de uma peça.'; end if;
      insert into public.stock_movements(company_id, part_id, quantity, reason, reference_id, actor)
      values (company, item.part_id, item.quantity, 'Recebimento de compra', purchase_ref, auth.uid());
    end loop;
  end if;
  update public.stock_purchases set status = decision, finished_at = clock_timestamp()
  where id = purchase_ref;
end;
$$;

create function public.reserve_stock_part(company uuid, order_ref uuid, part_ref uuid, units integer)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  order_status public.service_order_status;
begin
  if not public.has_company_role(company, array['owner','admin','manager']::public.company_role[]) then
    raise exception 'Seu perfil não pode reservar peças.';
  end if;
  if units is null or units not between 1 and 1000000 then raise exception 'Informe uma quantidade válida.'; end if;
  select status into order_status from public.service_orders where id = order_ref and company_id = company for update;
  if not found or order_status in ('entregue','cancelada') then raise exception 'A OS precisa estar em andamento.'; end if;
  update public.stock_parts set reserved = reserved + units
  where company_id = company and id = part_ref and on_hand - reserved >= units;
  if not found then raise exception 'Saldo disponível insuficiente para esta reserva.'; end if;
  insert into public.stock_reservations(company_id, order_id, part_id, quantity)
  values (company, order_ref, part_ref, units);
end;
$$;

create function public.finish_stock_reservation(company uuid, order_ref uuid, reservation_ref uuid, decision text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  reservation public.stock_reservations;
  order_status public.service_order_status;
  quantity_change integer := 0;
begin
  if not public.has_company_role(company, array['owner','admin','manager']::public.company_role[]) then
    raise exception 'Seu perfil não pode movimentar reservas.';
  end if;
  select status into order_status from public.service_orders where id = order_ref and company_id = company for update;
  if not found then raise exception 'OS não encontrada.'; end if;
  select * into reservation from public.stock_reservations
  where id = reservation_ref and order_id = order_ref and company_id = company for update;
  if not found or decision is null or not (
    (reservation.status = 'reserved' and decision in ('released','consumed') and order_status not in ('entregue','cancelada'))
    or (reservation.status = 'consumed' and decision = 'reversed'
      and public.has_company_role(company, array['owner','admin']::public.company_role[]))
  ) then raise exception 'A reserva não admite esta operação.'; end if;

  quantity_change := case decision when 'consumed' then -reservation.quantity when 'reversed' then reservation.quantity else 0 end;
  update public.stock_parts
  set on_hand = on_hand + quantity_change,
      reserved = reserved - case when reservation.status = 'reserved' then reservation.quantity else 0 end
  where company_id = company and id = reservation.part_id and on_hand + quantity_change <= 1000000;
  if not found then raise exception 'O estorno excede o limite de saldo da peça.'; end if;
  update public.stock_reservations set status = decision where id = reservation_ref;
  if quantity_change <> 0 then
    insert into public.stock_movements(company_id, part_id, quantity, reason, reference_id, actor)
    values (company, reservation.part_id, quantity_change,
      case when decision = 'consumed' then 'Baixa em OS' else 'Estorno de baixa em OS' end,
      reservation_ref, auth.uid());
  end if;
end;
$$;

create function public.resolve_order_stock_on_close()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  affected record;
begin
  if new.status = 'entregue' and exists (
    select 1 from public.stock_reservations where order_id = old.id and status = 'reserved'
  ) then
    raise exception 'Dê baixa ou libere as peças reservadas antes de entregar a OS.';
  end if;
  if new.status = 'cancelada' then
    for affected in
      select part_id, sum(quantity)::integer as units from public.stock_reservations
      where order_id = old.id and status = 'reserved' group by part_id order by part_id
    loop
      update public.stock_parts set reserved = reserved - affected.units
      where company_id = old.company_id and id = affected.part_id;
    end loop;
    update public.stock_reservations set status = 'released'
    where order_id = old.id and status = 'reserved';
  end if;
  return new;
end;
$$;

create trigger service_order_stock_on_close before update of status on public.service_orders
  for each row when (old.status is distinct from new.status and new.status in ('entregue','cancelada'))
  execute function public.resolve_order_stock_on_close();

revoke all on function public.save_stock_part(uuid,uuid,text,text,integer),
  public.adjust_stock_part(uuid,uuid,integer,text), public.create_stock_purchase(uuid,text,date,jsonb),
  public.finish_stock_purchase(uuid,uuid,text), public.reserve_stock_part(uuid,uuid,uuid,integer),
  public.finish_stock_reservation(uuid,uuid,uuid,text), public.resolve_order_stock_on_close()
  from public, anon, authenticated;
grant execute on function public.save_stock_part(uuid,uuid,text,text,integer),
  public.adjust_stock_part(uuid,uuid,integer,text), public.create_stock_purchase(uuid,text,date,jsonb),
  public.finish_stock_purchase(uuid,uuid,text), public.reserve_stock_part(uuid,uuid,uuid,integer),
  public.finish_stock_reservation(uuid,uuid,uuid,text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
