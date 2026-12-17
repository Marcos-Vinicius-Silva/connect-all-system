begin;

create or replace function public.list_service_order_totals(company uuid)
returns table(order_id uuid, total bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_company_member(company) then
    raise exception 'Acesso negado aos valores das ordens.';
  end if;

  return query
  select o.id, b.total
  from public.service_orders o
  cross join lateral public.order_payment_balance(o.id) b
  where o.company_id = company;
end;
$$;

revoke all on function public.list_service_order_totals(uuid) from public, anon;
grant execute on function public.list_service_order_totals(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
