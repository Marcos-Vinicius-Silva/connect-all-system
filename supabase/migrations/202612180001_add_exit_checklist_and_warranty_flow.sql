begin;

alter table public.service_order_photos
  drop constraint if exists service_order_photos_photo_type_check,
  add constraint service_order_photos_photo_type_check
    check (photo_type in ('antes', 'depois', 'entrega'));

create table public.company_exit_checklist_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  category text not null check (char_length(btrim(category)) between 2 and 60),
  label text not null check (char_length(btrim(label)) between 2 and 160),
  sort_order integer not null default 100,
  active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create unique index company_exit_checklist_items_unique_idx
  on public.company_exit_checklist_items(
    company_id,
    lower(btrim(category)),
    lower(btrim(label))
  );

create index company_exit_checklist_items_lookup_idx
  on public.company_exit_checklist_items(company_id, category, active, sort_order, created_at);

alter table public.company_exit_checklist_items enable row level security;
revoke all on public.company_exit_checklist_items from public, anon, authenticated;

create table public.service_order_exit_checklists (
  order_id uuid primary key references public.service_orders(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  category text not null check (char_length(btrim(category)) between 2 and 60),
  items jsonb not null default '[]'::jsonb,
  customer_signature_svg text check (
    customer_signature_svg is null or char_length(customer_signature_svg) <= 200000
  ),
  signed_at timestamptz,
  recorded_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  foreign key (company_id, order_id)
    references public.service_orders(company_id, id) on delete cascade
);

create index service_order_exit_checklists_company_idx
  on public.service_order_exit_checklists(company_id, updated_at desc);

alter table public.service_order_exit_checklists enable row level security;
revoke all on public.service_order_exit_checklists from public, anon, authenticated;

create or replace function public.save_order_warranty(
  company uuid,
  order_ref uuid,
  start_date date,
  end_date date,
  terms text
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  link_token uuid;
begin
  if auth.uid() is null or not public.is_company_member(company) then
    raise exception 'Acesso negado.';
  end if;

  if start_date is null or end_date is null or end_date < start_date then
    raise exception 'Confira as datas de vigência da garantia.';
  end if;

  if coalesce(char_length(btrim(terms)), 0) not between 1 and 1000 then
    raise exception 'Informe os termos de cobertura da garantia (até 1.000 caracteres).';
  end if;

  if not exists (
    select 1
    from public.service_orders
    where id = order_ref
      and company_id = company
      and status in ('pago', 'entregue')
  ) then
    raise exception 'A garantia pode ser emitida após o pagamento ou a entrega da OS.';
  end if;

  insert into public.service_order_warranties (order_id, starts_on, ends_on, coverage)
  values (order_ref, start_date, end_date, btrim(terms))
  on conflict (order_id) do update set
    starts_on = excluded.starts_on,
    ends_on = excluded.ends_on,
    coverage = excluded.coverage
  returning token into link_token;

  return link_token;
end;
$$;

create or replace function public.add_company_exit_checklist_item(
  company uuid,
  target_category text,
  item_label text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  clean_category text := btrim(coalesce(target_category, ''));
  clean_label text := btrim(coalesce(item_label, ''));
  saved_id uuid;
begin
  if actor_id is null or not public.is_company_member(company) then
    raise exception 'Acesso negado.';
  end if;
  if char_length(clean_category) not between 2 and 60 then
    raise exception 'Informe uma categoria válida.';
  end if;
  if char_length(clean_label) not between 2 and 160 then
    raise exception 'Informe um item entre 2 e 160 caracteres.';
  end if;

  select id into saved_id
  from public.company_exit_checklist_items
  where company_id = company
    and lower(btrim(category)) = lower(clean_category)
    and lower(btrim(label)) = lower(clean_label)
  limit 1;

  if saved_id is not null then
    update public.company_exit_checklist_items
    set active = true, label = clean_label, category = clean_category
    where id = saved_id;
  else
    insert into public.company_exit_checklist_items(
      company_id, category, label, created_by
    ) values (
      company, clean_category, clean_label, actor_id
    )
    returning id into saved_id;
  end if;

  return jsonb_build_object(
    'id', saved_id,
    'category', clean_category,
    'label', clean_label
  );
end;
$$;

create or replace function public.save_order_exit_checklist(
  company uuid,
  order_ref uuid,
  target_category text,
  target_items jsonb,
  target_signature_svg text default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  clean_category text := btrim(coalesce(target_category, ''));
  clean_signature text := nullif(btrim(coalesce(target_signature_svg, '')), '');
  order_status public.service_order_status;
  existing_signed_at timestamptz;
  existing_signature text;
  next_signed_at timestamptz;
begin
  if actor_id is null
    or not public.has_company_role(company, array['owner','admin','employee']::public.company_role[])
  then
    raise exception 'Seu perfil não pode registrar o checklist de saída.';
  end if;

  if char_length(clean_category) not between 2 and 60 then
    raise exception 'Informe uma categoria válida para o checklist.';
  end if;

  if target_items is null
    or jsonb_typeof(target_items) <> 'array'
    or jsonb_array_length(target_items) not between 1 and 60
  then
    raise exception 'Informe de 1 a 60 itens no checklist de saída.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(target_items) as i(label text, status text, notes text)
    where char_length(btrim(coalesce(i.label, ''))) not between 1 and 160
      or coalesce(i.status, '') not in ('checked', 'attention', 'untested')
      or char_length(coalesce(i.notes, '')) > 500
  ) then
    raise exception 'Confira os itens e situações do checklist de saída.';
  end if;

  if clean_signature is not null and char_length(clean_signature) > 200000 then
    raise exception 'A assinatura informada excede o tamanho permitido.';
  end if;

  select status into order_status
  from public.service_orders
  where id = order_ref and company_id = company
  for update;
  if not found then
    raise exception 'OS não encontrada nesta loja.';
  end if;
  if order_status = 'cancelada' then
    raise exception 'Não é possível registrar checklist de saída em OS cancelada.';
  end if;

  select signed_at, customer_signature_svg
  into existing_signed_at, existing_signature
  from public.service_order_exit_checklists
  where order_id = order_ref;

  if clean_signature is null then
    next_signed_at := null;
  elsif clean_signature = existing_signature and existing_signed_at is not null then
    next_signed_at := existing_signed_at;
  else
    next_signed_at := clock_timestamp();
  end if;

  insert into public.service_order_exit_checklists(
    order_id, company_id, category, items, customer_signature_svg,
    signed_at, recorded_by, updated_at
  ) values (
    order_ref,
    company,
    clean_category,
    (
      select jsonb_agg(
        jsonb_build_object(
          'label', btrim(i.label),
          'status', i.status,
          'notes', nullif(btrim(coalesce(i.notes, '')), '')
        )
      )
      from jsonb_to_recordset(target_items) as i(label text, status text, notes text)
    ),
    clean_signature,
    next_signed_at,
    actor_id,
    clock_timestamp()
  )
  on conflict (order_id) do update set
    category = excluded.category,
    items = excluded.items,
    customer_signature_svg = excluded.customer_signature_svg,
    signed_at = excluded.signed_at,
    recorded_by = excluded.recorded_by,
    updated_at = excluded.updated_at;
end;
$$;

create or replace function public.read_order_warranty_flow_context(
  company uuid,
  order_ref uuid,
  target_category text default 'Celular'
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  clean_category text := coalesce(nullif(btrim(coalesce(target_category, '')), ''), 'Celular');
  result jsonb;
begin
  if auth.uid() is null or not public.is_company_member(company) then
    raise exception 'Acesso negado.';
  end if;

  select jsonb_build_object(
    'company_name', comp.name,
    'order', jsonb_build_object(
      'id', so.id,
      'number', so.number,
      'status', so.status,
      'device_model', so.device_model,
      'problem_description', so.problem_description,
      'final_report', so.final_report,
      'received_accessories', so.received_accessories,
      'created_at', so.created_at,
      'picked_up_at', so.picked_up_at,
      'client_name', cl.name,
      'client_phone', cl.phone,
      'client_document', cl.document,
      'items', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'id', i.id,
            'item_type', i.item_type,
            'description', i.description,
            'quantity', i.quantity,
            'unit_price_cents', i.unit_price_cents
          )
          order by i.created_at, i.id
        )
        from public.service_order_items i
        where i.order_id = so.id and i.company_id = company
      ), '[]'::jsonb)
    ),
    'payment', jsonb_build_object(
      'subtotal', coalesce(q.approved_total, t.cents),
      'discount_cents', coalesce(d.discount_cents, 0),
      'total', b.total,
      'received', b.received,
      'gift_description', lr.gift_description,
      'responsible_name', lr.responsible_name
    ),
    'category_items', coalesce((
      select jsonb_agg(
        jsonb_build_object('id', ci.id, 'category', ci.category, 'label', ci.label)
        order by ci.sort_order, ci.created_at, ci.id
      )
      from public.company_exit_checklist_items ci
      where ci.company_id = company
        and ci.active
        and lower(btrim(ci.category)) = lower(clean_category)
    ), '[]'::jsonb),
    'exit_checklist', (
      select jsonb_build_object(
        'category', ec.category,
        'items', ec.items,
        'customer_signature_svg', ec.customer_signature_svg,
        'signed_at', ec.signed_at,
        'updated_at', ec.updated_at
      )
      from public.service_order_exit_checklists ec
      where ec.order_id = so.id and ec.company_id = company
    ),
    'photos', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', ph.id,
          'photo_type', ph.photo_type,
          'storage_path', ph.storage_path,
          'created_at', ph.created_at
        )
        order by ph.created_at, ph.id
      )
      from public.service_order_photos ph
      where ph.service_order_id = so.id and ph.company_id = company
    ), '[]'::jsonb),
    'warranty', (
      select jsonb_build_object(
        'token', w.token,
        'starts_on', w.starts_on,
        'ends_on', w.ends_on,
        'coverage', w.coverage
      )
      from public.service_order_warranties w
      where w.order_id = so.id
    ),
    'tracking', (
      select jsonb_build_object(
        'token', tr.token,
        'pickup_on', tr.pickup_on
      )
      from public.service_order_tracking tr
      where tr.order_id = so.id
    )
  )
  into result
  from public.service_orders so
  join public.companies comp on comp.id = so.company_id
  left join public.clients cl on cl.id = so.client_id
  cross join lateral public.order_payment_balance(so.id) b
  left join public.order_payment_totals t on t.order_id = so.id
  left join public.order_payment_discounts d on d.order_id = so.id
  left join lateral (
    select s.approved_total
    from public.service_order_quotes s
    where s.order_id = so.id and s.state = 'approved'
    order by s.revision desc
    limit 1
  ) q on true
  left join lateral (
    select
      r.gift_description,
      coalesce(
        nullif(btrim(pr.full_name), ''),
        u.email::text,
        'Usuário ' || left(r.responsible_user_id::text, 8)
      ) as responsible_name
    from public.order_payment_receipts r
    left join public.profiles pr on pr.id = r.responsible_user_id
    left join auth.users u on u.id = r.responsible_user_id
    where r.order_id = so.id and r.company_id = company
    order by r.created_at desc, r.id desc
    limit 1
  ) lr on true
  where so.id = order_ref and so.company_id = company;

  if result is null then
    raise exception 'OS não encontrada nesta loja.';
  end if;

  return result;
end;
$$;

revoke all on function
  public.save_order_warranty(uuid, uuid, date, date, text),
  public.add_company_exit_checklist_item(uuid, text, text),
  public.save_order_exit_checklist(uuid, uuid, text, jsonb, text),
  public.read_order_warranty_flow_context(uuid, uuid, text)
from public, anon, authenticated;

grant execute on function
  public.save_order_warranty(uuid, uuid, date, date, text),
  public.add_company_exit_checklist_item(uuid, text, text),
  public.save_order_exit_checklist(uuid, uuid, text, jsonb, text),
  public.read_order_warranty_flow_context(uuid, uuid, text)
to authenticated;

notify pgrst, 'reload schema';
commit;
