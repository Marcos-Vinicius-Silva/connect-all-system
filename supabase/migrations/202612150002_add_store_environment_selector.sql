begin;

-- Quatro unidades fixas. As duas empresas já existentes são reaproveitadas
-- para preservar clientes, OS, equipe, estoque e histórico.
create table if not exists public.store_environments (
  slot_no smallint primary key check (slot_no between 1 and 4),
  label text not null,
  company_id uuid unique references public.companies(id) on delete restrict,
  created_at timestamptz not null default now()
);

alter table public.store_environments enable row level security;
revoke all on public.store_environments from anon, authenticated;
grant select on public.store_environments to anon, authenticated;
drop policy if exists store_environments_public_read on public.store_environments;
create policy store_environments_public_read
  on public.store_environments for select
  to anon, authenticated
  using (true);

do $$
declare
  owner_id uuid;
  paulista_id uuid;
  indaiatuba_id uuid;
  monte_mor_id uuid;
  hortolandia_id uuid;
begin
  select c.id, c.created_by into paulista_id, owner_id
  from public.companies c order by c.created_at, c.id limit 1;

  if owner_id is null then
    raise exception 'Não foi possível identificar o proprietário das lojas existentes.';
  end if;

  select c.id into indaiatuba_id
  from public.companies c
  where c.id <> paulista_id
  order by c.created_at, c.id limit 1;

  update public.companies set name = 'Connect Paulista', slug = 'connect-paulista'
    where id = paulista_id;

  if indaiatuba_id is null then
    insert into public.companies(name, slug, created_by)
    values ('Connect Indaiatuba', 'connect-indaiatuba', owner_id)
    returning id into indaiatuba_id;
  else
    update public.companies
      set name = 'Connect Indaiatuba', slug = 'connect-indaiatuba'
      where id = indaiatuba_id;
  end if;

  insert into public.companies(name, slug, created_by)
  values ('Connect Centro Monte Mor', 'connect-centro-monte-mor', owner_id)
  on conflict (slug) do update set name = excluded.name
  returning id into monte_mor_id;

  insert into public.companies(name, slug, created_by)
  values ('Connect Hortolândia', 'connect-hortolandia', owner_id)
  on conflict (slug) do update set name = excluded.name
  returning id into hortolandia_id;

  insert into public.company_memberships(company_id, user_id, role)
  values
    (monte_mor_id, owner_id, 'owner'),
    (hortolandia_id, owner_id, 'owner')
  on conflict (company_id, user_id) do nothing;

  insert into public.store_environments(slot_no, label, company_id)
  values
    (1, 'Connect Paulista', paulista_id),
    (2, 'Connect Indaiatuba', indaiatuba_id),
    (3, 'Connect Centro Monte Mor', monte_mor_id),
    (4, 'Connect Hortolândia', hortolandia_id)
  on conflict (slot_no) do update
    set label = excluded.label,
        company_id = excluded.company_id;
end;
$$;

commit;
