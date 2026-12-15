begin;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'clients_company_id_id_unique'
      and conrelid = 'public.clients'::regclass
  ) then
    alter table public.clients
      add constraint clients_company_id_id_unique unique (company_id, id);
  end if;
end;
$$;

create type public.service_order_status as enum (
  'aberta',
  'em_diagnostico',
  'aguardando_aprovacao',
  'em_reparo',
  'pronta',
  'entregue',
  'cancelada'
);

create table public.service_order_counters (
  company_id uuid primary key references public.companies(id) on delete cascade,
  next_number integer not null default 1 check (next_number > 0)
);

create table public.service_orders (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  client_id uuid not null,
  number integer not null check (number > 0),
  status public.service_order_status not null default 'aberta',
  problem_description text not null check (char_length(btrim(problem_description)) between 3 and 2000),
  internal_notes text check (internal_notes is null or char_length(internal_notes) <= 4000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (company_id, number),
  foreign key (company_id, client_id)
    references public.clients(company_id, id)
    on delete restrict
);

create table public.service_order_status_history (
  id uuid primary key default gen_random_uuid(),
  service_order_id uuid not null references public.service_orders(id) on delete cascade,
  previous_status public.service_order_status,
  new_status public.service_order_status not null,
  changed_by uuid not null references auth.users(id),
  observations text,
  changed_at timestamptz not null default timezone('utc', now())
);

create index service_orders_company_created_idx
  on public.service_orders(company_id, created_at desc);
create index service_orders_company_client_idx
  on public.service_orders(company_id, client_id);
create index service_order_status_history_order_idx
  on public.service_order_status_history(service_order_id, changed_at desc);

create or replace function public.create_service_order(
  target_company_id uuid,
  target_client_id uuid,
  target_problem_description text,
  target_internal_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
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
    'aberta',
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
    'aberta',
    auth.uid(),
    'Ordem de serviço criada'
  );

  return new_order_id;
end;
$$;

create or replace function public.record_service_order_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status is distinct from new.status then
    insert into public.service_order_status_history(
      service_order_id,
      previous_status,
      new_status,
      changed_by
    ) values (
      new.id,
      old.status,
      new.status,
      auth.uid()
    );
  end if;

  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

create trigger service_orders_status_change
  before update of status on public.service_orders
  for each row execute function public.record_service_order_status_change();

alter table public.service_order_counters enable row level security;
alter table public.service_orders enable row level security;
alter table public.service_order_status_history enable row level security;

create policy service_orders_select_members
  on public.service_orders for select
  to authenticated
  using (public.is_company_member(company_id));

create policy service_orders_insert_members
  on public.service_orders for insert
  to authenticated
  with check (
    created_by = auth.uid()
    and public.is_company_member(company_id)
  );

create policy service_orders_update_members
  on public.service_orders for update
  to authenticated
  using (public.is_company_member(company_id))
  with check (public.is_company_member(company_id));

create policy service_order_history_select_members
  on public.service_order_status_history for select
  to authenticated
  using (
    exists (
      select 1
      from public.service_orders service_order
      where service_order.id = service_order_status_history.service_order_id
        and public.is_company_member(service_order.company_id)
    )
  );

revoke all on table public.service_orders from public;
revoke all on table public.service_order_status_history from public;
revoke all on table public.service_order_counters from public;
grant select, update on table public.service_orders to authenticated;
grant select on table public.service_order_status_history to authenticated;
revoke all on function public.create_service_order(uuid, uuid, text, text) from public;
revoke all on function public.record_service_order_status_change() from public;
grant execute on function public.create_service_order(uuid, uuid, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;
