begin;

create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from public, anon, authenticated;

insert into public.platform_admins(user_id)
select id from auth.users where lower(email) = 'marcos1998souza@hotmail.com'
on conflict (user_id) do nothing;

create or replace function public.is_platform_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.platform_admins a where a.user_id = auth.uid()
  );
$$;
revoke all on function public.is_platform_admin() from public, anon, authenticated;
grant execute on function public.is_platform_admin() to authenticated;

drop policy if exists companies_insert_owner on public.companies;
drop policy if exists companies_update_admin on public.companies;
create policy companies_update_platform_admin
  on public.companies for update to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

create or replace function public.can_manage_team_role(
  target_company uuid, target_role public.company_role
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    public.is_platform_admin()
    or (
      target_role in ('manager', 'employee')
      and public.has_company_role(
        target_company, array['owner', 'admin']::public.company_role[]
      )
    ),
    false
  );
$$;

alter table public.company_invites drop constraint if exists company_invites_role_check;

create or replace function public.create_company(company_name text, company_slug text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  new_company_id uuid;
  next_slot integer;
  normalized_name text := nullif(btrim(company_name), '');
  normalized_slug text := lower(btrim(company_slug));
begin
  if auth.uid() is null or not public.is_platform_admin() then
    raise exception 'Somente a administração central pode cadastrar lojas.';
  end if;
  if normalized_name is null or char_length(normalized_name) not between 2 and 120 then
    raise exception 'Informe um nome de loja entre 2 e 120 caracteres.';
  end if;
  if normalized_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception 'Identificador da loja inválido.';
  end if;

  insert into public.companies(name, slug, created_by)
  values (normalized_name, normalized_slug, auth.uid())
  returning id into new_company_id;

  insert into public.company_memberships(company_id, user_id, role)
  values (new_company_id, auth.uid(), 'owner');

  select coalesce(max(slot_no), 0) + 1 into next_slot
  from public.store_environments;

  insert into public.store_environments(slot_no, label, company_id)
  values (next_slot, normalized_name, new_company_id);

  return new_company_id;
end;
$$;

create or replace function public.update_store_environment(
  target_company_id uuid, new_name text, new_slug text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  normalized_name text := nullif(btrim(new_name), '');
  normalized_slug text := lower(btrim(new_slug));
begin
  if auth.uid() is null or not public.is_platform_admin() then
    raise exception 'Somente a administração central pode editar lojas.';
  end if;
  if normalized_name is null or char_length(normalized_name) not between 2 and 120 then
    raise exception 'Informe um nome de loja entre 2 e 120 caracteres.';
  end if;
  if normalized_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception 'Identificador da loja inválido.';
  end if;

  update public.companies
  set name = normalized_name, slug = normalized_slug, updated_at = now()
  where id = target_company_id;
  if not found then raise exception 'Loja não encontrada.'; end if;

  update public.store_environments
  set label = normalized_name
  where company_id = target_company_id;
end;
$$;

create or replace function public.set_company_member_access(
  target_company uuid, target_user uuid, new_role public.company_role, access_enabled boolean
)
returns void language plpgsql security definer set search_path = ''
as $$
declare old_role public.company_role;
begin
  perform 1 from public.companies where id = target_company for update;
  select m.role into old_role from public.company_memberships m
  where m.company_id = target_company and m.user_id = target_user;
  if not found or target_user = auth.uid()
    or not coalesce(public.can_manage_team_role(target_company, old_role), false)
    or not coalesce(public.can_manage_team_role(target_company, coalesce(new_role, old_role)), false) then
    raise exception 'Sem permissão para alterar este acesso.';
  end if;
  update public.company_memberships
  set role = coalesce(new_role, role), enabled = coalesce(access_enabled, enabled), updated_at = now()
  where company_id = target_company and user_id = target_user;
end;
$$;

revoke all on function public.can_manage_team_role(uuid, public.company_role),
  public.create_company(text, text),
  public.update_store_environment(uuid, text, text),
  public.set_company_member_access(uuid, uuid, public.company_role, boolean)
  from public, anon, authenticated;
grant execute on function public.create_company(text, text),
  public.update_store_environment(uuid, text, text),
  public.set_company_member_access(uuid, uuid, public.company_role, boolean)
  to authenticated;

notify pgrst, 'reload schema';
commit;