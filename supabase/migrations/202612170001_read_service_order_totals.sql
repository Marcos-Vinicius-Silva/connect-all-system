begin;

create function public.read_service_order_totals(company uuid)
returns table(service_order_id uuid, total bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.has_company_role(
    company,
    array['owner','admin','manager','employee']::public.company_role[]
  ) then
    raise exception 'Acesso negado aos valores das ordens desta loja.';
  end if;

  return query
    select orders.id, balance.total
    from public.service_orders as orders
    cross join lateral public.order_payment_balance(orders.id) as balance
    where orders.company_id = company
      and balance.total is not null;
end;
$$;

revoke all on function public.read_service_order_totals(uuid) from public, anon, authenticated;
grant execute on function public.read_service_order_totals(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
