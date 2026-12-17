begin;

create or replace function public.resolve_order_stock_on_close()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  affected record;
begin
  if new.status in ('pronta', 'pago') then
    for affected in
      select id, part_id, quantity
      from public.stock_reservations
      where order_id = old.id and company_id = old.company_id and status = 'reserved'
      order by part_id, id
      for update
    loop
      update public.stock_parts
      set on_hand = on_hand - affected.quantity,
          reserved = reserved - affected.quantity
      where company_id = old.company_id
        and id = affected.part_id
        and on_hand >= affected.quantity
        and reserved >= affected.quantity;
      if not found then
        raise exception 'Não foi possível baixar a peça reservada da OS.';
      end if;

      update public.stock_reservations
      set status = 'consumed'
      where id = affected.id and status = 'reserved';

      insert into public.stock_movements(company_id, part_id, quantity, reason, reference_id, actor)
      values (
        old.company_id,
        affected.part_id,
        -affected.quantity,
        'Baixa automática ao concluir/pagar OS',
        affected.id,
        auth.uid()
      );
    end loop;
  end if;

  if new.status = 'entregue' and exists (
    select 1 from public.stock_reservations where order_id = old.id and status = 'reserved'
  ) then
    raise exception 'Conclua ou libere as peças reservadas antes de entregar a OS.';
  end if;

  if new.status = 'cancelada' then
    for affected in
      select part_id, sum(quantity)::integer as units
      from public.stock_reservations
      where order_id = old.id and company_id = old.company_id and status = 'reserved'
      group by part_id
      order by part_id
    loop
      update public.stock_parts
      set reserved = reserved - affected.units
      where company_id = old.company_id and id = affected.part_id;
    end loop;
    update public.stock_reservations
    set status = 'released'
    where order_id = old.id and company_id = old.company_id and status = 'reserved';
  end if;

  return new;
end;
$$;

drop trigger if exists service_order_stock_on_close on public.service_orders;
create trigger service_order_stock_on_close
before update of status on public.service_orders
for each row
when (
  old.status is distinct from new.status
  and new.status in ('pronta', 'pago', 'entregue', 'cancelada')
)
execute function public.resolve_order_stock_on_close();

notify pgrst, 'reload schema';
commit;
