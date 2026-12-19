begin;

-- 1) Normalize any OS created with legacy 'aberta'/'aguardando_aprovacao' to 'em_diagnostico'.
update public.service_orders
set status = 'em_diagnostico'
where status in ('aberta', 'aguardando_aprovacao');

-- 2) Update create_service_order so new OS start directly in canonical 'em_diagnostico' (Em Análise).
create or replace function public.create_service_order(
  target_company_id uuid,
  target_client_id uuid,
  target_problem_description text,
  target_internal_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_order_id uuid;
  new_order_number integer;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;

  if not public.is_company_member(target_company_id) then
    raise exception 'Usuário não pertence a esta empresa';
  end if;

  if not exists (
    select 1
    from public.clients client
    where client.id = target_client_id
      and client.company_id = target_company_id
  ) then
    raise exception 'Cliente não pertence a esta empresa';
  end if;

  if char_length(btrim(target_problem_description)) < 3 then
    raise exception 'Descrição do problema inválida';
  end if;

  insert into public.service_order_counters(company_id, next_number)
  values (target_company_id, 1)
  on conflict (company_id) do nothing;

  select counter.next_number into new_order_number
  from public.service_order_counters counter
  where counter.company_id = target_company_id
  for update;

  update public.service_order_counters
  set next_number = new_order_number + 1
  where company_id = target_company_id;

  insert into public.service_orders(
    company_id,
    client_id,
    number,
    status,
    problem_description,
    internal_notes,
    created_by
  ) values (
    target_company_id,
    target_client_id,
    new_order_number,
    'em_diagnostico',
    btrim(target_problem_description),
    nullif(btrim(coalesce(target_internal_notes, '')), ''),
    auth.uid()
  )
  returning id into new_order_id;

  insert into public.service_order_status_history(
    service_order_id,
    previous_status,
    new_status,
    changed_by,
    observations
  ) values (
    new_order_id,
    null,
    'em_diagnostico',
    auth.uid(),
    'Ordem de serviço criada'
  );

  return new_order_id;
end;
$$;

revoke all on function public.create_service_order(uuid, uuid, text, text) from public, anon;
grant execute on function public.create_service_order(uuid, uuid, text, text) to authenticated;

-- 3) Guard capture_service_order_activity on DELETE so cascading deletes from service_orders
--    never insert into service_order_activity after the parent row is deleted.
create or replace function public.capture_service_order_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  actor_label text;
  cid uuid;
  oid uuid;
  act text;
  detail jsonb := '{}'::jsonb;
begin
  if actor is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  if tg_table_name = 'service_orders' and tg_op = 'DELETE' then
    return old;
  end if;

  select coalesce(nullif(p.full_name, ''), u.email, 'Usuário')
  into actor_label
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = actor;

  if tg_table_name = 'service_orders' then
    if tg_op = 'INSERT' then
      cid := new.company_id;
      oid := new.id;
      act := 'OS criada';
      detail := jsonb_build_object('numero', new.number, 'status', new.status);
    else
      cid := new.company_id;
      oid := new.id;
      act := case when old.status is distinct from new.status then 'Status alterado' else 'OS atualizada' end;
      detail := jsonb_build_object('status_anterior', old.status, 'status_novo', new.status);
    end if;
  elsif tg_table_name = 'order_payments' then
    oid := case when tg_op = 'DELETE' then old.order_id else new.order_id end;
    select company_id into cid from public.service_orders where id = oid;
    act := case when tg_op = 'INSERT' then 'Pagamento registrado' else 'Pagamento alterado ou estornado' end;
    detail := jsonb_build_object('valor_centavos', case when tg_op = 'DELETE' then old.cents else new.cents end);
  elsif tg_table_name = 'order_payment_totals' then
    oid := case when tg_op = 'DELETE' then old.order_id else new.order_id end;
    select company_id into cid from public.service_orders where id = oid;
    act := 'Total da OS atualizado';
    detail := jsonb_build_object('total_centavos', case when tg_op = 'DELETE' then old.cents else new.cents end);
  elsif tg_table_name = 'service_order_quotes' then
    oid := case when tg_op = 'DELETE' then old.order_id else new.order_id end;
    select company_id into cid from public.service_orders where id = oid;
    act := case when tg_op = 'INSERT' then 'Orçamento criado' else 'Orçamento atualizado' end;
  elsif tg_table_name = 'service_order_photos' then
    oid := case when tg_op = 'DELETE' then old.service_order_id else new.service_order_id end;
    if tg_op = 'DELETE' then
      select company_id into cid from public.service_orders where id = oid;
    else
      cid := new.company_id;
    end if;
    act := case when tg_op = 'INSERT' then 'Foto adicionada' else 'Foto removida' end;
  end if;

  if cid is not null and oid is not null and exists (
    select 1 from public.service_orders where id = oid
  ) then
    insert into public.service_order_activity(company_id, service_order_id, actor_id, actor_name, action, details)
    values (cid, oid, actor, coalesce(actor_label, 'Usuário'), act, detail);
  end if;

  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

-- 4) Permanent OS deletion restricted exclusively to platform_admins.
--    Restores reserved/consumed stock, unlinks warranty return references,
--    returns photo paths for Storage cleanup, and cascades all child rows + Vault secret.
create or replace function public.delete_service_order_permanently(
  target_company_id uuid,
  target_order_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  order_row record;
  res record;
  photo_paths text[];
begin
  if actor_id is null or not public.is_platform_admin() then
    raise exception 'Apenas a conta administradora central pode excluir ordens permanentemente.';
  end if;

  select id, number, status
  into order_row
  from public.service_orders
  where id = target_order_id
    and company_id = target_company_id
  for update;

  if not found then
    raise exception 'Ordem de serviço não encontrada nesta unidade.';
  end if;

  -- Restore stock parts held or consumed by this OS
  for res in
    select id, part_id, quantity, status
    from public.stock_reservations
    where company_id = target_company_id
      and order_id = target_order_id
    order by part_id, id
    for update
  loop
    if res.status = 'reserved' then
      update public.stock_parts
      set reserved = greatest(0, reserved - res.quantity)
      where company_id = target_company_id
        and id = res.part_id;
    elsif res.status = 'consumed' then
      update public.stock_parts
      set on_hand = on_hand + res.quantity
      where company_id = target_company_id
        and id = res.part_id;

      insert into public.stock_movements(company_id, part_id, quantity, reason, reference_id, actor)
      values (
        target_company_id,
        res.part_id,
        res.quantity,
        pg_catalog.format('Estorno por exclusão permanente da OS #%s', lpad(order_row.number::text, 5, '0')),
        res.id,
        actor_id
      );
    end if;
  end loop;

  -- Collect storage paths before cascading delete of service_order_photos
  select coalesce(array_agg(storage_path), array[]::text[])
  into photo_paths
  from public.service_order_photos
  where company_id = target_company_id
    and service_order_id = target_order_id;

  -- Remove warranty return link rows where this OS is referenced as original_order_id (NO ACTION FK)
  delete from public.service_order_warranty_returns
  where company_id = target_company_id
    and original_order_id = target_order_id;

  -- Delete the OS (cascades items, payments, receipts, quotes, history, activity, tracking, warranties, photos, unlock credentials -> Vault secret)
  delete from public.service_orders
  where company_id = target_company_id
    and id = target_order_id;

  return jsonb_build_object(
    'deleted_order_id', order_row.id,
    'number', order_row.number,
    'photo_paths', to_jsonb(photo_paths)
  );
end;
$$;

revoke all on function public.delete_service_order_permanently(uuid, uuid) from public, anon;
grant execute on function public.delete_service_order_permanently(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
