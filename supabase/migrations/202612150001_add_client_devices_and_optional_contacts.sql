begin;

alter table public.clients
  alter column phone drop not null,
  alter column phone_normalized drop not null;

alter table public.clients drop constraint if exists clients_phone_check;
alter table public.clients
  add constraint clients_phone_check
  check (phone is null or phone ~ '^([0-9+(). -]){8,30}$');
alter table public.clients drop constraint if exists clients_company_id_phone_normalized_key;
create unique index if not exists clients_company_phone_normalized_unique_idx
  on public.clients(company_id, phone_normalized)
  where phone_normalized is not null;

create or replace function public.create_client(
  target_company_id uuid,
  client_name text,
  client_phone text default null,
  client_email text default null,
  client_person_type text default 'fisica',
  client_document text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_client_id uuid;
  normalized_phone text;
  normalized_document text;
  formatted_document text;
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  if not public.is_company_member(target_company_id) then
    raise exception 'Usuário não pertence a esta empresa';
  end if;
  if char_length(btrim(coalesce(client_name, ''))) < 2 then
    raise exception 'Informe o nome do cliente';
  end if;

  normalized_phone := nullif(public.normalize_client_phone(coalesce(client_phone, '')), '');
  if normalized_phone is not null and char_length(normalized_phone) < 8 then
    raise exception 'Telefone inválido';
  end if;
  if client_person_type not in ('fisica', 'juridica') then
    raise exception 'Tipo de pessoa inválido';
  end if;

  normalized_document := nullif(public.normalize_document(coalesce(client_document, '')), '');
  if normalized_document is not null then
    if client_person_type = 'fisica' and not public.is_valid_cpf(normalized_document) then
      raise exception 'CPF inválido';
    end if;
    if client_person_type = 'juridica' and not public.is_valid_cnpj(normalized_document) then
      raise exception 'CNPJ inválido';
    end if;
    formatted_document := case
      when client_person_type = 'fisica' then
        substring(normalized_document from 1 for 3) || '.' || substring(normalized_document from 4 for 3)
        || '.' || substring(normalized_document from 7 for 3) || '-' || substring(normalized_document from 10 for 2)
      else
        substring(normalized_document from 1 for 2) || '.' || substring(normalized_document from 3 for 3)
        || '.' || substring(normalized_document from 6 for 3) || '/' || substring(normalized_document from 9 for 4)
        || '-' || substring(normalized_document from 13 for 2)
    end;
  end if;

  insert into public.clients(
    company_id, name, phone, phone_normalized, email, person_type, document, document_normalized, created_by
  ) values (
    target_company_id, btrim(client_name), nullif(btrim(coalesce(client_phone, '')), ''), normalized_phone,
    nullif(btrim(coalesce(client_email, '')), ''), client_person_type, formatted_document,
    normalized_document, auth.uid()
  ) returning id into new_client_id;
  return new_client_id;
end;
$$;

create table public.client_devices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  client_id uuid not null,
  model text not null check (char_length(btrim(model)) between 2 and 120),
  model_normalized text not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default timezone('utc', now()),
  unique (company_id, client_id, model_normalized),
  unique (company_id, client_id, id),
  foreign key (company_id, client_id) references public.clients(company_id, id) on delete cascade
);

create index client_devices_company_client_idx on public.client_devices(company_id, client_id, model);
alter table public.client_devices enable row level security;
create policy client_devices_select_members on public.client_devices
  for select to authenticated using (public.is_company_member(company_id));
revoke all on table public.client_devices from public, anon, authenticated;
grant select on table public.client_devices to authenticated;

create function public.create_client_device(target_company_id uuid, target_client_id uuid, target_model text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  created_device_id uuid;
  clean_model text := btrim(coalesce(target_model, ''));
  normalized_model text;
begin
  if auth.uid() is null then raise exception 'Não autenticado'; end if;
  if not public.is_company_member(target_company_id) then
    raise exception 'Usuário não pertence a esta empresa';
  end if;
  if char_length(clean_model) < 2 or char_length(clean_model) > 120 then
    raise exception 'Informe marca e modelo do aparelho';
  end if;
  if not exists (
    select 1 from public.clients c where c.id = target_client_id and c.company_id = target_company_id
  ) then raise exception 'Cliente não pertence a esta empresa'; end if;

  normalized_model := lower(regexp_replace(clean_model, '\s+', ' ', 'g'));
  insert into public.client_devices(company_id, client_id, model, model_normalized, created_by)
  values (target_company_id, target_client_id, clean_model, normalized_model, auth.uid())
  on conflict (company_id, client_id, model_normalized) do nothing
  returning id into created_device_id;
  if created_device_id is null then
    select d.id into created_device_id from public.client_devices d
    where d.company_id = target_company_id and d.client_id = target_client_id
      and d.model_normalized = normalized_model;
  end if;
  return created_device_id;
end;
$$;

alter table public.service_orders
  add column device_id uuid,
  add column final_report text check (final_report is null or char_length(final_report) <= 10000);

insert into public.client_devices(company_id, client_id, model, model_normalized, created_by)
select distinct on (o.company_id, o.client_id, lower(regexp_replace(btrim(o.device_model), '\s+', ' ', 'g')))
  o.company_id,
  o.client_id,
  btrim(o.device_model),
  lower(regexp_replace(btrim(o.device_model), '\s+', ' ', 'g')),
  o.created_by
from public.service_orders o
where o.device_model is not null and char_length(btrim(o.device_model)) between 2 and 120
order by o.company_id, o.client_id,
  lower(regexp_replace(btrim(o.device_model), '\s+', ' ', 'g')),
  o.created_at, o.id;

update public.service_orders o
set device_id = d.id
from public.client_devices d
where o.company_id = d.company_id
  and o.client_id = d.client_id
  and o.device_model is not null
  and lower(regexp_replace(btrim(o.device_model), '\s+', ' ', 'g')) = d.model_normalized;

alter table public.service_orders
  add constraint service_orders_device_client_fk
    foreign key (company_id, client_id, device_id)
    references public.client_devices(company_id, client_id, id)
    on delete restrict;
create index service_orders_device_idx on public.service_orders(company_id, device_id)
  where device_id is not null;

create function public.create_service_order_with_details(
  target_company_id uuid,
  target_client_id uuid,
  target_problem_description text,
  target_internal_notes text,
  target_device_id uuid,
  target_device_model text,
  target_received_accessories text,
  target_intake_checks jsonb,
  target_final_report text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  created_order_id uuid;
begin
  if char_length(coalesce(target_final_report, '')) > 10000 then
    raise exception 'O laudo final excede o limite permitido';
  end if;
  if target_device_id is not null and not exists (
    select 1 from public.client_devices d
    where d.id = target_device_id and d.company_id = target_company_id and d.client_id = target_client_id
  ) then raise exception 'Aparelho não pertence ao cliente desta OS'; end if;

  created_order_id := public.create_service_order_with_intake(
    target_company_id, target_client_id, target_problem_description, target_internal_notes,
    target_device_model, target_received_accessories, target_intake_checks
  );
  update public.service_orders
  set device_id = target_device_id, final_report = nullif(btrim(coalesce(target_final_report, '')), '')
  where id = created_order_id and company_id = target_company_id and client_id = target_client_id;
  return created_order_id;
end;
$$;

create function public.save_order_final_report(
  target_company_id uuid,
  target_order_id uuid,
  expected_report text,
  target_report text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  changed_rows integer;
begin
  if auth.uid() is null or not public.is_company_member(target_company_id) then
    raise exception 'Usuário não pertence a esta empresa';
  end if;
  if char_length(coalesce(target_report, '')) > 10000 then
    raise exception 'O laudo final excede o limite permitido';
  end if;
  update public.service_orders o
  set final_report = nullif(btrim(coalesce(target_report, '')), '')
  where o.id = target_order_id
    and o.company_id = target_company_id
    and o.final_report is not distinct from expected_report
    and exists (
      select 1 from public.company_memberships m
      where m.company_id = target_company_id and m.user_id = auth.uid()
        and m.enabled and m.role in ('owner', 'admin', 'manager')
    );
  get diagnostics changed_rows = row_count;
  if changed_rows = 0 then
    raise exception 'O laudo foi alterado ou você não tem permissão para editá-lo';
  end if;
end;
$$;

revoke all on function public.create_client(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.create_client(uuid, text, text, text, text, text) to authenticated;
revoke all on function public.create_client_device(uuid, uuid, text) from public, anon;
grant execute on function public.create_client_device(uuid, uuid, text) to authenticated;
revoke all on function public.create_service_order_with_details(uuid, uuid, text, text, uuid, text, text, jsonb, text)
  from public, anon;
grant execute on function public.create_service_order_with_details(uuid, uuid, text, text, uuid, text, text, jsonb, text)
  to authenticated;
revoke all on function public.save_order_final_report(uuid, uuid, text, text) from public, anon;
grant execute on function public.save_order_final_report(uuid, uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
