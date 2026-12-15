begin;

create extension if not exists "pgcrypto";

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create type public.company_role as enum ('owner', 'admin', 'manager', 'employee');

create table public.company_memberships (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.company_role not null default 'employee',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  primary key (company_id, user_id)
);

create index company_memberships_user_id_idx
  on public.company_memberships(user_id);

create or replace function public.is_company_member(target_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.company_memberships membership
    where membership.company_id = target_company_id
      and membership.user_id = auth.uid()
  );
$$;

create or replace function public.has_company_role(target_company_id uuid, allowed_roles public.company_role[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.company_memberships membership
    where membership.company_id = target_company_id
      and membership.user_id = auth.uid()
      and membership.role = any(allowed_roles)
  );
$$;

alter table public.companies enable row level security;
alter table public.profiles enable row level security;
alter table public.company_memberships enable row level security;

create policy companies_select_members
  on public.companies for select
  to authenticated
  using (public.is_company_member(id));

create policy companies_insert_owner
  on public.companies for insert
  to authenticated
  with check (created_by = auth.uid());

create policy companies_update_admin
  on public.companies for update
  to authenticated
  using (public.has_company_role(id, array['owner', 'admin']::public.company_role[]))
  with check (public.has_company_role(id, array['owner', 'admin']::public.company_role[]));

create policy profiles_select_own
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

create policy profiles_update_own
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

create policy memberships_select_own_companies
  on public.company_memberships for select
  to authenticated
  using (
    user_id = auth.uid()
    or public.has_company_role(company_id, array['owner', 'admin']::public.company_role[])
  );

create policy memberships_insert_initial_owner
  on public.company_memberships for insert
  to authenticated
  with check (
    (
      user_id = auth.uid()
      and role = 'owner'
      and exists (
        select 1 from public.companies company
        where company.id = company_memberships.company_id
          and company.created_by = auth.uid()
      )
    )
    or public.has_company_role(company_id, array['owner', 'admin']::public.company_role[])
  );

create policy memberships_update_admin
  on public.company_memberships for update
  to authenticated
  using (public.has_company_role(company_id, array['owner', 'admin']::public.company_role[]))
  with check (public.has_company_role(company_id, array['owner', 'admin']::public.company_role[]));

create policy memberships_delete_admin
  on public.company_memberships for delete
  to authenticated
  using (
    public.has_company_role(company_id, array['owner', 'admin']::public.company_role[])
    and not (company_id = company_memberships.company_id and user_id = auth.uid())
  );

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles(id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

create or replace function public.create_company(company_name text, company_slug text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_company_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado';
  end if;

  insert into public.companies(name, slug, created_by)
  values (trim(company_name), lower(trim(company_slug)), auth.uid())
  returning id into new_company_id;

  insert into public.company_memberships(company_id, user_id, role)
  values (new_company_id, auth.uid(), 'owner');

  return new_company_id;
end;
$$;

revoke all on function public.create_company(text, text) from public;
revoke all on function public.is_company_member(uuid) from public;
revoke all on function public.has_company_role(uuid, public.company_role[]) from public;
grant execute on function public.create_company(text, text) to authenticated;
grant execute on function public.is_company_member(uuid) to authenticated;
grant execute on function public.has_company_role(uuid, public.company_role[]) to authenticated;

commit;
