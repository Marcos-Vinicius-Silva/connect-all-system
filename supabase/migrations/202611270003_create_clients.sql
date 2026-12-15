begin;

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  phone text not null check (phone ~ '^([0-9+(). -]){8,30}$'),
  phone_normalized text not null,
  email text check (email is null or email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (company_id, phone_normalized)
);

create index clients_company_name_idx
  on public.clients(company_id, name);

create index clients_company_phone_idx
  on public.clients(company_id, phone_normalized);

create or replace function public.normalize_client_phone(phone_value text)
returns text
language sql
immutable
strict
set search_path = public
as $$
  select regexp_replace(phone_value, '[^0-9]', '', 'g');
$$;

create or replace function public.create_client(
  target_company_id uuid,
  client_name text,
  client_phone text,
  client_email text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_client_id uuid;
  normalized_phone text;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;

  if not public.is_company_member(target_company_id) then
    raise exception 'Usuário não pertence a esta empresa';
  end if;

  normalized_phone := public.normalize_client_phone(client_phone);

  if char_length(normalized_phone) < 8 then
    raise exception 'Telefone inválido';
  end if;

  insert into public.clients(
    company_id,
    name,
    phone,
    phone_normalized,
    email,
    created_by
  ) values (
    target_company_id,
    btrim(client_name),
    btrim(client_phone),
    normalized_phone,
    nullif(btrim(client_email), ''),
    auth.uid()
  )
  returning id into new_client_id;

  return new_client_id;
end;
$$;

alter table public.clients enable row level security;

create policy clients_select_members
  on public.clients for select
  to authenticated
  using (public.is_company_member(company_id));

create policy clients_insert_members
  on public.clients for insert
  to authenticated
  with check (
    created_by = auth.uid()
    and public.is_company_member(company_id)
  );

create policy clients_update_members
  on public.clients for update
  to authenticated
  using (public.is_company_member(company_id))
  with check (
    created_by = auth.uid()
    and public.is_company_member(company_id)
  );

create policy clients_delete_members
  on public.clients for delete
  to authenticated
  using (public.is_company_member(company_id));

revoke all on table public.clients from public;
grant select, insert, update, delete on table public.clients to authenticated;
revoke all on function public.normalize_client_phone(text) from public;
grant execute on function public.normalize_client_phone(text) to authenticated;
revoke all on function public.create_client(uuid, text, text, text) from public;
grant execute on function public.create_client(uuid, text, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;
