begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.service_order_unlock_credentials (
  service_order_id uuid primary key references public.service_orders(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  credential_type text not null check (credential_type in ('password', 'pattern')),
  vault_secret_id uuid not null unique,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
alter table private.service_order_unlock_credentials enable row level security;
revoke all on private.service_order_unlock_credentials from public, anon, authenticated;

create function private.purge_service_order_unlock_secret()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from vault.secrets where id = old.vault_secret_id;
  return old;
end;
$$;
revoke all on function private.purge_service_order_unlock_secret() from public, anon, authenticated;

create trigger purge_service_order_unlock_secret
after delete on private.service_order_unlock_credentials
for each row execute function private.purge_service_order_unlock_secret();

create function private.purge_closed_service_order_unlock_secret()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status in ('entregue', 'cancelada') and old.status is distinct from new.status then
    delete from private.service_order_unlock_credentials where service_order_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function private.purge_closed_service_order_unlock_secret() from public, anon, authenticated;

create trigger purge_closed_service_order_unlock_secret
after update of status on public.service_orders
for each row execute function private.purge_closed_service_order_unlock_secret();

create function private.store_service_order_unlock_credential(
  target_company_id uuid,
  target_order_id uuid,
  target_type text,
  target_secret text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  secret_id uuid;
begin
  if target_secret is null or target_secret = '' then return; end if;
  if target_type not in ('password', 'pattern') or char_length(target_secret) > 128 then
    raise exception 'Credencial inválida';
  end if;
  if target_type = 'pattern' and target_secret !~ '^[1-9](\-[1-9]){3,8}$' then
    raise exception 'Desenho de desbloqueio inválido';
  end if;
  if target_type = 'pattern' and (select count(distinct point) from unnest(string_to_array(target_secret, '-')) as points(point)) <> cardinality(string_to_array(target_secret, '-')) then
    raise exception 'O desenho não pode repetir pontos';
  end if;

  select vault.create_secret(
    target_secret,
    pg_catalog.format('service-order-unlock-%s', target_order_id),
    'Credencial de desbloqueio da OS; exclusão automática no encerramento'
  ) into secret_id;

  insert into private.service_order_unlock_credentials(service_order_id, company_id, credential_type, vault_secret_id, created_by)
  values (target_order_id, target_company_id, target_type, secret_id, auth.uid());
end;
$$;
revoke all on function private.store_service_order_unlock_credential(uuid, uuid, text, text) from public, anon, authenticated;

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
  target_unlock_secret text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  created_order_id uuid;
begin
  if target_unlock_secret is not null and char_length(target_unlock_secret) > 128 then
    raise exception 'Senha excede o limite de 128 caracteres';
  end if;
  created_order_id := public.create_service_order_with_details(
    target_company_id, target_client_id, target_problem_description, target_internal_notes,
    target_device_id, target_device_model, target_received_accessories, target_intake_checks, target_final_report
  );
  if target_unlock_secret is not null and target_unlock_secret <> '' then
    perform private.store_service_order_unlock_credential(
      target_company_id, created_order_id, target_unlock_type, target_unlock_secret
    );
  end if;
  return created_order_id;
end;
$$;
revoke all on function public.create_service_order_with_details(uuid, uuid, text, text, uuid, text, text, jsonb, text, text, text) from public, anon;
grant execute on function public.create_service_order_with_details(uuid, uuid, text, text, uuid, text, text, jsonb, text, text, text) to authenticated;

create function public.get_service_order_unlock_credential(target_company_id uuid, target_order_id uuid)
returns table(credential_type text, credential_secret text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_company_member(target_company_id) then
    raise exception 'Usuário não pertence a esta empresa';
  end if;
  if not exists (
    select 1 from public.company_memberships m
    join public.service_orders o on o.company_id = m.company_id
    where m.company_id = target_company_id and m.user_id = auth.uid() and m.enabled
      and o.id = target_order_id
      and (m.role in ('owner', 'admin') or (m.role = 'manager' and (o.created_by = auth.uid() or o.assigned_to = auth.uid())))
  ) then raise exception 'Você não tem permissão para consultar esta credencial'; end if;

  return query
  select c.credential_type, d.decrypted_secret
  from private.service_order_unlock_credentials c
  join vault.decrypted_secrets d on d.id = c.vault_secret_id
  where c.company_id = target_company_id and c.service_order_id = target_order_id;
end;
$$;
revoke all on function public.get_service_order_unlock_credential(uuid, uuid) from public, anon;
grant execute on function public.get_service_order_unlock_credential(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
