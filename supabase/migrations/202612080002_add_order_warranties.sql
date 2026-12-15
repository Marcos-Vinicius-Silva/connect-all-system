begin;

create table public.service_order_warranties (
  order_id uuid primary key references public.service_orders(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on),
  coverage text not null check (char_length(btrim(coverage)) between 1 and 1000)
);

alter table public.service_order_warranties enable row level security;
revoke all on public.service_order_warranties from public, anon, authenticated;

create function public.save_order_warranty(
  company uuid, order_ref uuid, start_date date, end_date date, terms text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  link_token uuid;
begin
  if auth.uid() is null or not public.is_company_member(company) then
    raise exception 'Acesso negado.';
  end if;

  if not exists (
    select 1 from public.service_orders
    where id = order_ref and company_id = company and status = 'entregue'
  ) then
    raise exception 'A garantia pode ser emitida após a entrega da OS.';
  end if;

  insert into public.service_order_warranties (order_id, starts_on, ends_on, coverage)
  values (order_ref, start_date, end_date, btrim(terms))
  on conflict (order_id) do update set
    starts_on = excluded.starts_on, ends_on = excluded.ends_on, coverage = excluded.coverage
  returning token into link_token;

  return link_token;
end;
$$;

create function public.read_order_warranty(company uuid, order_ref uuid)
returns table(token uuid, starts_on date, ends_on date, coverage text)
language sql stable security definer set search_path = ''
as $$
  select w.token, w.starts_on, w.ends_on, w.coverage
  from public.service_order_warranties w
  join public.service_orders o on o.id = w.order_id
  where o.id = order_ref and o.company_id = company
    and auth.uid() is not null and public.is_company_member(company);
$$;

create function public.read_public_warranty(link_token uuid)
returns table(order_number integer, company_name text, starts_on date, ends_on date, coverage text)
language sql stable security definer set search_path = ''
as $$
  select o.number, c.name, w.starts_on, w.ends_on, w.coverage
  from public.service_order_warranties w
  join public.service_orders o on o.id = w.order_id
  join public.companies c on c.id = o.company_id
  where w.token = link_token;
$$;

revoke all on function public.save_order_warranty(uuid, uuid, date, date, text) from public, anon;
revoke all on function public.read_order_warranty(uuid, uuid) from public, anon;
revoke all on function public.read_public_warranty(uuid) from public;
grant execute on function public.save_order_warranty(uuid, uuid, date, date, text) to authenticated;
grant execute on function public.read_order_warranty(uuid, uuid) to authenticated;
grant execute on function public.read_public_warranty(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
