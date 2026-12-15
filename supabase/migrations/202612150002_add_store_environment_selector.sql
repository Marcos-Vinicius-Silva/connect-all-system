begin;

create table if not exists public.store_environments (
  slot_no smallint primary key check (slot_no between 1 and 4),
  label text not null,
  company_id uuid unique references public.companies(id) on delete restrict,
  created_at timestamptz not null default now()
);

alter table public.store_environments enable row level security;
revoke all on public.store_environments from anon, authenticated;
grant select on public.store_environments to anon, authenticated;
create policy store_environments_public_read
  on public.store_environments for select
  to anon, authenticated
  using (true);

do $$
declare
  first_owner uuid;
  first_company uuid;
  second_company uuid;
  third_company uuid;
  fourth_company uuid;
begin
  select id, created_by into first_company, first_owner
  from public.companies order by created_at, id limit 1;

  if first_owner is null then
    raise exception 'Não foi possível identificar o proprietário inicial das lojas.';
  end if;

  select id into second_company
  from public.companies
  where id <> first_company
  order by created_at, id limit 1;

  insert into public.companies(name, slug, created_by)
  values ('Connect All 3', 'connect-all-3', first_owner)
  on conflict (slug) do update set name = excluded.name
  returning id into third_company;

  insert into public.companies(name, slug, created_by)
  values ('Connect All 4', 'connect-all-4', first_owner)
  on conflict (slug) do update set name = excluded.name
  returning id into fourth_company;

  insert into public.company_memberships(company_id, user_id, role)
  values (third_company, first_owner, 'owner'), (fourth_company, first_owner, 'owner')
  on conflict (company_id, user_id) do nothing;

  insert into public.store_environments(slot_no, label, company_id)
  values
    (1, 'Connect All 1', first_company),
    (2, 'Connect All 2', second_company),
    (3, 'Connect All 3', third_company),
    (4, 'Connect All 4', fourth_company)
  on conflict (slot_no) do update
    set label = excluded.label,
        company_id = coalesce(public.store_environments.company_id, excluded.company_id);
end;
$$;

commit;
