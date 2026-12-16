begin;

create or replace function public.update_client(
  target_company_id uuid,
  target_client_id uuid,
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
  updated_client_id uuid;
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
  if client_person_type not in ('fisica', 'juridica') then
    raise exception 'Tipo de pessoa inválido';
  end if;

  normalized_phone := nullif(public.normalize_client_phone(coalesce(client_phone, '')), '');
  if normalized_phone is not null and char_length(normalized_phone) < 8 then
    raise exception 'Telefone inválido';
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

  update public.clients
  set name = btrim(client_name),
      phone = nullif(btrim(coalesce(client_phone, '')), ''),
      phone_normalized = normalized_phone,
      email = nullif(btrim(coalesce(client_email, '')), ''),
      person_type = client_person_type,
      document = formatted_document,
      document_normalized = normalized_document,
      updated_at = timezone('utc', now())
  where id = target_client_id
    and company_id = target_company_id
    and (
      created_by = auth.uid()
      or public.has_company_role(target_company_id, array['owner']::public.company_role[])
    )
  returning id into updated_client_id;

  if updated_client_id is null then
    raise exception 'Cliente não encontrado ou sem permissão para editar';
  end if;

  return updated_client_id;
end;
$$;

revoke all on function public.update_client(uuid, uuid, text, text, text, text, text) from public, anon;
grant execute on function public.update_client(uuid, uuid, text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
