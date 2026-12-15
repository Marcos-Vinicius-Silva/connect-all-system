begin;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conrelid = 'public.service_orders'::regclass
      and conname = 'service_orders_company_id_id_unique'
  ) then
    alter table public.service_orders add constraint service_orders_company_id_id_unique unique (company_id, id);
  end if;
end;
$$;

create table public.service_order_warranty_returns (
  return_order_id uuid primary key,
  original_order_id uuid not null,
  company_id uuid not null,
  request_id uuid not null unique,
  check (return_order_id <> original_order_id),
  foreign key (company_id, original_order_id) references public.service_orders(company_id, id),
  foreign key (company_id, return_order_id) references public.service_orders(company_id, id) on delete cascade
);

create index warranty_returns_original_idx on public.service_order_warranty_returns(company_id, original_order_id);
alter table public.service_order_warranty_returns enable row level security;
revoke all on public.service_order_warranty_returns from public, anon, authenticated;

create function public.create_warranty_return(
  company uuid, original_ref uuid, complaint text, request_ref uuid
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  original public.service_orders;
  existing public.service_order_warranty_returns;
  return_id uuid;
  description text := btrim(complaint);
begin
  if auth.uid() is null or not public.is_company_member(company) then
    raise exception 'Acesso negado.';
  end if;
  if request_ref is null or coalesce(char_length(description), 0) not between 3 and 2000 then
    raise exception 'Informe o problema relatado no retorno.';
  end if;

  select * into original from public.service_orders where id = original_ref and company_id = company for update;
  if not found or original.status <> 'entregue' then
    raise exception 'O retorno precisa ser aberto a partir de uma OS entregue.';
  end if;
  if exists (select 1 from public.service_order_warranty_returns r where r.return_order_id = original_ref) then
    raise exception 'Abra o retorno a partir da OS original.';
  end if;

  select * into existing from public.service_order_warranty_returns r where r.request_id = request_ref;
  if found then
    if existing.company_id = company and existing.original_order_id = original_ref
      and exists (
        select 1 from public.service_orders o where o.id = existing.return_order_id
          and o.problem_description = description
      )
    then return existing.return_order_id; end if;
    raise exception 'Esta referência já pertence a outro retorno.';
  end if;

  return_id := public.create_service_order(company, original.client_id, description, null);
  update public.service_orders set device_model = original.device_model where id = return_id;
  insert into public.service_order_warranty_returns(return_order_id,original_order_id,company_id,request_id)
  values (return_id,original_ref,company,request_ref);

  return return_id;
end;
$$;

create function public.list_order_warranty_family(company uuid, order_ref uuid)
returns table (
  id uuid, number integer, status public.service_order_status, created_at timestamptz,
  original boolean, history jsonb
)
language sql stable security definer set search_path = ''
as $$
  with family_root as (
    select coalesce(r.original_order_id, o.id) as id
    from public.service_orders o
    left join public.service_order_warranty_returns r on r.return_order_id = o.id and r.company_id = company
    where o.id = order_ref and o.company_id = company and public.is_company_member(company)
  ), family as (
    select id, true as original from family_root
    union all
    select r.return_order_id, false from public.service_order_warranty_returns r
    join family_root root on root.id = r.original_order_id where r.company_id = company
  )
  select o.id, o.number, o.status, o.created_at, f.original,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', h.id, 'new_status', h.new_status, 'changed_at', h.changed_at,
        'previous_status', h.previous_status, 'observations', h.observations
      ) order by h.changed_at desc, h.id)
      from public.service_order_status_history h where h.service_order_id = o.id
    ), '[]'::jsonb)
  from family f join public.service_orders o on o.id = f.id and o.company_id = company
  order by f.original desc, o.created_at desc, o.number desc;
$$;

revoke all on function public.create_warranty_return(uuid,uuid,text,uuid),
  public.list_order_warranty_family(uuid,uuid) from public, anon, authenticated;
grant execute on function public.create_warranty_return(uuid,uuid,text,uuid),
  public.list_order_warranty_family(uuid,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
