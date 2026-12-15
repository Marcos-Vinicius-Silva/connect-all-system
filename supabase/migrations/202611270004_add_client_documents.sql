begin;

alter table public.clients
  add column if not exists person_type text,
  add column if not exists document text,
  add column if not exists document_normalized text;

alter table public.clients
  alter column person_type set default 'fisica';

update public.clients
set person_type = 'fisica'
where person_type is null;

alter table public.clients
  alter column person_type set not null;

alter table public.clients
  add constraint clients_person_type_check
  check (person_type in ('fisica', 'juridica'));

alter table public.clients
  add constraint clients_document_check
  check (
    document_normalized is null
    or (person_type = 'fisica' and char_length(document_normalized) = 11)
    or (person_type = 'juridica' and char_length(document_normalized) = 14)
  );

create unique index if not exists clients_company_document_unique_idx
  on public.clients(company_id, document_normalized)
  where document_normalized is not null;

create or replace function public.normalize_document(document_value text)
returns text
language sql
immutable
strict
set search_path = public
as $$
  select regexp_replace(document_value, '[^0-9]', '', 'g');
$$;

create or replace function public.is_valid_cpf(cpf_value text)
returns boolean
language plpgsql
immutable
strict
set search_path = public
as $$
declare
  digit text;
  total integer;
  remainder integer;
  first_digit integer;
  second_digit integer;
  index integer;
begin
  if cpf_value !~ '^\d{11}$' or cpf_value ~ '^([0-9])\1{10}$' then
    return false;
  end if;

  total := 0;
  for index in 1..9 loop
    total := total + substring(cpf_value from index for 1)::integer * (11 - index);
  end loop;
  remainder := (total * 10) % 11;
  first_digit := case when remainder = 10 then 0 else remainder end;

  if substring(cpf_value from 10 for 1)::integer <> first_digit then
    return false;
  end if;

  total := 0;
  for index in 1..10 loop
    total := total + substring(cpf_value from index for 1)::integer * (12 - index);
  end loop;
  remainder := (total * 10) % 11;
  second_digit := case when remainder = 10 then 0 else remainder end;

  return substring(cpf_value from 11 for 1)::integer = second_digit;
end;
$$;

create or replace function public.is_valid_cnpj(cnpj_value text)
returns boolean
language plpgsql
immutable
strict
set search_path = public
as $$
declare
  weights integer[];
  total integer;
  remainder integer;
  digit integer;
  index integer;
begin
  if cnpj_value !~ '^\d{14}$' or cnpj_value ~ '^([0-9])\1{13}$' then
    return false;
  end if;

  weights := array[5,4,3,2,9,8,7,6,5,4,3,2];
  total := 0;
  for index in 1..12 loop
    total := total + substring(cnpj_value from index for 1)::integer * weights[index];
  end loop;
  remainder := total % 11;
  digit := case when remainder < 2 then 0 else 11 - remainder end;
  if substring(cnpj_value from 13 for 1)::integer <> digit then
    return false;
  end if;

  weights := array[6,5,4,3,2,9,8,7,6,5,4,3,2];
  total := 0;
  for index in 1..13 loop
    total := total + substring(cnpj_value from index for 1)::integer * weights[index];
  end loop;
  remainder := total % 11;
  digit := case when remainder < 2 then 0 else 11 - remainder end;

  return substring(cnpj_value from 14 for 1)::integer = digit;
end;
$$;

drop function if exists public.create_client(uuid, text, text, text);

create or replace function public.create_client(
  target_company_id uuid,
  client_name text,
  client_phone text,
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

  if client_person_type not in ('fisica', 'juridica') then
    raise exception 'Tipo de pessoa inválido';
  end if;

  normalized_document := case
    when client_document is null then null
    else public.normalize_document(client_document)
  end;

  if normalized_document is not null then
    if client_person_type = 'fisica' and not public.is_valid_cpf(normalized_document) then
      raise exception 'CPF inválido';
    end if;
    if client_person_type = 'juridica' and not public.is_valid_cnpj(normalized_document) then
      raise exception 'CNPJ inválido';
    end if;

    formatted_document := case
      when client_person_type = 'fisica' then
        substring(normalized_document from 1 for 3) || '.'
        || substring(normalized_document from 4 for 3) || '.'
        || substring(normalized_document from 7 for 3) || '-'
        || substring(normalized_document from 10 for 2)
      else
        substring(normalized_document from 1 for 2) || '.'
        || substring(normalized_document from 3 for 3) || '.'
        || substring(normalized_document from 6 for 3) || '/'
        || substring(normalized_document from 9 for 4) || '-'
        || substring(normalized_document from 13 for 2)
    end;
  end if;

  insert into public.clients(
    company_id,
    name,
    phone,
    phone_normalized,
    email,
    person_type,
    document,
    document_normalized,
    created_by
  ) values (
    target_company_id,
    btrim(client_name),
    btrim(client_phone),
    normalized_phone,
    nullif(btrim(client_email), ''),
    client_person_type,
    formatted_document,
    normalized_document,
    auth.uid()
  )
  returning id into new_client_id;

  return new_client_id;
end;
$$;

revoke all on function public.normalize_document(text) from public;
revoke all on function public.is_valid_cpf(text) from public;
revoke all on function public.is_valid_cnpj(text) from public;
revoke all on function public.create_client(uuid, text, text, text, text, text) from public;
grant execute on function public.normalize_document(text) to authenticated;
grant execute on function public.is_valid_cpf(text) to authenticated;
grant execute on function public.is_valid_cnpj(text) to authenticated;
grant execute on function public.create_client(uuid, text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;
