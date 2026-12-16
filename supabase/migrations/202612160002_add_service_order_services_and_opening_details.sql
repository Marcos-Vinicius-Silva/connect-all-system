begin;

create table public.company_service_catalog (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  price_cents bigint not null check (price_cents between 0 and 5000000000000),
  active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (company_id, id)
);
create unique index company_service_catalog_name_idx
  on public.company_service_catalog(company_id, lower(btrim(name)));
create index company_service_catalog_active_idx
  on public.company_service_catalog(company_id, active, name);
alter table public.company_service_catalog enable row level security;
revoke all on public.company_service_catalog from public, anon, authenticated;
grant select on public.company_service_catalog to authenticated;
create policy company_service_catalog_read on public.company_service_catalog
  for select to authenticated using (public.is_company_member(company_id));

create function public.save_company_service_catalog_item(company uuid, service_name text, price_cents bigint)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare service_id uuid;
begin
  if not public.is_company_member(company) then
    raise exception 'Você não pertence a esta loja.';
  end if;
  if char_length(btrim(coalesce(service_name, ''))) not between 2 and 120
    or price_cents is null or price_cents not between 0 and 5000000000000 then
    raise exception 'Informe a descrição e um valor válidos para o serviço.';
  end if;
  insert into public.company_service_catalog(company_id, name, price_cents, created_by)
  values (company, btrim(service_name), price_cents, auth.uid()) returning id into service_id;
  return service_id;
exception when unique_violation then
  raise exception 'Já existe um serviço com esse nome no catálogo.';
end;
$$;
revoke all on function public.save_company_service_catalog_item(uuid,text,bigint) from public, anon;
grant execute on function public.save_company_service_catalog_item(uuid,text,bigint) to authenticated;

create table public.service_order_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  order_id uuid not null,
  item_type text not null check (item_type in ('service','part','part_manual')),
  catalog_service_id uuid,
  part_id uuid,
  description text not null check (char_length(btrim(description)) between 1 and 150),
  quantity integer not null check (quantity between 1 and 1000000),
  unit_price_cents bigint not null check (unit_price_cents between 0 and 5000000000000),
  supplier text check (supplier is null or char_length(btrim(supplier)) between 1 and 150),
  created_at timestamptz not null default now(),
  foreign key (company_id, order_id) references public.service_orders(company_id, id) on delete cascade,
  foreign key (company_id, catalog_service_id) references public.company_service_catalog(company_id, id) on delete restrict,
  foreign key (company_id, part_id) references public.stock_parts(company_id, id) on delete restrict,
  check ((item_type = 'service' and catalog_service_id is not null and part_id is null)
    or (item_type = 'part' and catalog_service_id is null and part_id is not null)
    or (item_type = 'part_manual' and catalog_service_id is null and part_id is null))
);
create index service_order_items_order_idx on public.service_order_items(company_id, order_id, created_at);
alter table public.service_order_items enable row level security;
revoke all on public.service_order_items from public, anon, authenticated;
grant select on public.service_order_items to authenticated;
create policy service_order_items_read on public.service_order_items
  for select to authenticated using (public.is_company_member(company_id));

alter table public.service_orders add column received_by uuid;
alter table public.service_orders add constraint service_orders_received_by_membership_fk
  foreign key (company_id, received_by) references public.company_memberships(company_id, user_id)
  on delete set null (received_by);

create function public.list_order_intake_members(company uuid)
returns table(user_id uuid, display_name text, role public.company_role)
language sql stable security definer set search_path = ''
as $$
  select m.user_id,
    coalesce(nullif(btrim(p.full_name), ''), u.email::text, 'Usuário ' || left(m.user_id::text, 8)),
    m.role
  from public.company_memberships m
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  where m.company_id = company and coalesce((to_jsonb(m) ->> 'enabled')::boolean, true)
    and public.is_company_member(company)
  order by m.role, 2, m.user_id;
$$;
revoke all on function public.list_order_intake_members(uuid) from public, anon;
grant execute on function public.list_order_intake_members(uuid) to authenticated;

create function public.create_service_order_with_details(
  target_company_id uuid,
  target_client_id uuid,
  target_problem_description text,
  target_internal_notes text,
  target_device_id uuid,
  target_device_model text,
  target_received_accessories text,
  target_intake_checks jsonb,
  target_final_report text,
  target_unlock_type text,
  target_unlock_secret text,
  target_items jsonb,
  target_received_by uuid,
  target_assigned_to uuid,
  target_initial_payment_cents bigint,
  target_initial_payment_method text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  created_order_id uuid;
  item_count integer;
  total_cents bigint;
  total_value numeric;
  payment_cents bigint := coalesce(target_initial_payment_cents, 0);
  part record;
begin
  if jsonb_typeof(target_items) is distinct from 'array' or jsonb_array_length(target_items) not between 1 and 50 then
    raise exception 'Selecione de 1 a 50 serviços ou peças.';
  end if;
  select count(*) into item_count
  from jsonb_to_recordset(target_items) as i(item_type text, catalog_service_id uuid, part_id uuid,
    description text, quantity integer, unit_price_cents bigint, supplier text);
  if item_count <> jsonb_array_length(target_items) or exists (
    select 1 from jsonb_to_recordset(target_items) as i(item_type text, catalog_service_id uuid, part_id uuid,
      description text, quantity integer, unit_price_cents bigint, supplier text)
    where item_type not in ('service','part','part_manual')
      or char_length(btrim(coalesce(description,''))) not between 1 and 150
      or quantity is null or quantity not between 1 and 1000000
      or unit_price_cents is null or unit_price_cents not between 0 and 5000000000000
      or (supplier is not null and char_length(btrim(supplier)) not between 1 and 150)
      or (item_type = 'service' and (catalog_service_id is null or part_id is not null))
      or (item_type = 'part' and (part_id is null or catalog_service_id is not null))
      or (item_type = 'part_manual' and (part_id is not null or catalog_service_id is not null))
      or (item_type = 'service' and not exists (
        select 1 from public.company_service_catalog s where s.id = i.catalog_service_id
          and s.company_id = target_company_id and s.active and s.name = btrim(i.description)
          and s.price_cents = i.unit_price_cents))
      or (item_type = 'part' and not exists (
        select 1 from public.stock_parts p where p.id = i.part_id and p.company_id = target_company_id
          and p.name = btrim(i.description)))
  ) then raise exception 'Confira os serviços e peças da OS.'; end if;
  if exists (
    select 1 from jsonb_to_recordset(target_items) as i(item_type text, part_id uuid)
    where i.item_type = 'part' group by i.part_id having count(*) > 1
  ) or exists (
    select 1 from jsonb_to_recordset(target_items) as i(item_type text, catalog_service_id uuid)
    where i.item_type = 'service' group by i.catalog_service_id having count(*) > 1
  ) then raise exception 'Não repita serviços ou peças na seleção.'; end if;

  select sum(i.quantity::numeric * i.unit_price_cents::numeric) into total_value
  from jsonb_to_recordset(target_items) as i(quantity integer, unit_price_cents bigint);
  if total_value > 5000000000000 then raise exception 'O valor total excede o limite permitido.'; end if;
  total_cents := total_value::bigint;
  if not exists (select 1 from public.company_memberships m where m.company_id = target_company_id
      and m.user_id = target_received_by and coalesce((to_jsonb(m) ->> 'enabled')::boolean, true)) then
    raise exception 'Selecione uma pessoa ativa desta loja para receber o aparelho.';
  end if;
  if target_assigned_to is not null and not exists (
    select 1 from public.company_memberships m where m.company_id = target_company_id
      and m.user_id = target_assigned_to and coalesce((to_jsonb(m) ->> 'enabled')::boolean, true)
      and m.role in ('owner','admin','manager')
  ) then raise exception 'Selecione um executor ativo com permissão de reparo.'; end if;
  if payment_cents < 0 or payment_cents > total_cents then
    raise exception 'O sinal deve ser válido e não pode exceder o total informado.';
  end if;
  if payment_cents > 0 and (target_initial_payment_method is null or target_initial_payment_method not in ('pix','cash','debit','credit','transfer','other')
    or not public.has_company_role(target_company_id, array['owner','admin','employee']::public.company_role[])) then
    raise exception 'Seu perfil não pode registrar o sinal ou a forma de pagamento é inválida.';
  end if;

  created_order_id := public.create_service_order_with_details(
    target_company_id, target_client_id, target_problem_description, target_internal_notes,
    target_device_id, target_device_model, target_received_accessories, target_intake_checks,
    target_final_report, target_unlock_type, target_unlock_secret
  );
  update public.service_orders set received_by = target_received_by, assigned_to = target_assigned_to
  where id = created_order_id and company_id = target_company_id;

  insert into public.service_order_items(company_id, order_id, item_type, catalog_service_id, part_id,
    description, quantity, unit_price_cents, supplier)
  select target_company_id, created_order_id, i.item_type, i.catalog_service_id, i.part_id,
    btrim(i.description), i.quantity, i.unit_price_cents, nullif(btrim(i.supplier),'')
  from jsonb_to_recordset(target_items) as i(item_type text, catalog_service_id uuid, part_id uuid,
    description text, quantity integer, unit_price_cents bigint, supplier text);

  for part in
    select i.part_id, i.quantity from jsonb_to_recordset(target_items) as i(item_type text, part_id uuid, quantity integer)
    where i.item_type = 'part' order by i.part_id
  loop
    update public.stock_parts set reserved = reserved + part.quantity
    where id = part.part_id and company_id = target_company_id and on_hand - reserved >= part.quantity;
    if not found then raise exception 'Estoque insuficiente para uma das peças selecionadas.'; end if;
    insert into public.stock_reservations(company_id, order_id, part_id, quantity)
    values (target_company_id, created_order_id, part.part_id, part.quantity);
  end loop;

  insert into public.order_payment_totals(order_id, cents, updated_by)
  values (created_order_id, total_cents, auth.uid());
  if payment_cents > 0 then
    insert into public.order_payments(id, order_id, cents, kind, method, received_by)
    values (gen_random_uuid(), created_order_id, payment_cents, 'deposit', target_initial_payment_method, auth.uid());
  end if;
  return created_order_id;
end;
$$;
revoke all on function public.create_service_order_with_details(uuid,uuid,text,text,uuid,text,text,jsonb,text,text,text,jsonb,uuid,uuid,bigint,text) from public, anon;
grant execute on function public.create_service_order_with_details(uuid,uuid,text,text,uuid,text,text,jsonb,text,text,text,jsonb,uuid,uuid,bigint,text) to authenticated;

notify pgrst, 'reload schema';
commit;
