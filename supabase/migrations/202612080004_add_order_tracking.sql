begin;

create table public.service_order_tracking (
  order_id uuid primary key references public.service_orders(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  pickup_on date check (pickup_on between date '0001-01-01' and date '9999-12-31')
);

alter table public.service_order_tracking enable row level security;
revoke all on public.service_order_tracking from public, anon, authenticated;

create function public.save_order_tracking(company uuid, order_ref uuid, pickup_date date)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  current_status public.service_order_status;
  link_token uuid;
begin
  if auth.uid() is null or not public.is_company_member(company) then
    raise exception 'Acesso negado.';
  end if;

  select status into current_status
  from public.service_orders
  where id = order_ref and company_id = company
  for update;

  if not found or current_status in ('entregue', 'cancelada') then
    raise exception 'O acompanhamento só pode ser configurado em uma OS em andamento.';
  end if;

  insert into public.service_order_tracking (order_id, pickup_on)
  values (order_ref, pickup_date)
  on conflict (order_id) do update set pickup_on = excluded.pickup_on
  returning token into link_token;

  return link_token;
end;
$$;

create function public.read_order_tracking(company uuid, order_ref uuid)
returns table(token uuid, pickup_on date)
language sql stable security definer set search_path = ''
as $$
  select t.token, t.pickup_on
  from public.service_order_tracking t
  join public.service_orders o on o.id = t.order_id
  where o.id = order_ref and o.company_id = company
    and auth.uid() is not null and public.is_company_member(company);
$$;

create function public.read_public_order_tracking(link_token uuid)
returns table(
  order_number integer, company_name text, status public.service_order_status, pickup_on date
)
language sql stable security definer set search_path = ''
as $$
  select o.number, c.name, o.status,
    case when o.status not in ('entregue', 'cancelada') then t.pickup_on end
  from public.service_order_tracking t
  join public.service_orders o on o.id = t.order_id
  join public.companies c on c.id = o.company_id
  where t.token = link_token;
$$;

revoke all on function public.save_order_tracking(uuid, uuid, date),
  public.read_order_tracking(uuid, uuid) from public, anon, authenticated;
revoke all on function public.read_public_order_tracking(uuid) from public;
grant execute on function public.save_order_tracking(uuid, uuid, date),
  public.read_order_tracking(uuid, uuid) to authenticated;
grant execute on function public.read_public_order_tracking(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
