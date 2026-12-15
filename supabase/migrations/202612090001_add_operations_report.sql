begin;

create function public.read_operations_report(company uuid, starts_on date, ends_on date)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  starts_at timestamptz;
  ends_before timestamptz;
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  result jsonb;
begin
  if not public.has_company_role(company, array['owner','admin']::public.company_role[]) then
    raise exception 'Seu perfil não pode consultar relatórios operacionais.';
  end if;
  if starts_on is null or ends_on is null
    or starts_on not between date '0001-01-01' and date '9999-12-31'
    or ends_on not between date '0001-01-01' and date '9999-12-31'
    or ends_on < starts_on then
    raise exception 'Informe um período válido.';
  end if;

  starts_at := starts_on::timestamp at time zone 'America/Sao_Paulo';
  ends_before := (ends_on + 1)::timestamp at time zone 'America/Sao_Paulo';

  with deliveries as (
    select o.created_at, o.completion_due_on, min(h.changed_at) as delivered_at
    from public.service_orders o
    join public.service_order_status_history h on h.service_order_id = o.id
    where o.company_id = company and o.status = 'entregue' and h.new_status = 'entregue'
      and h.changed_at >= starts_at and h.changed_at < ends_before
    group by o.id
  ), delivery_totals as (
    select count(*) as delivered_count,
      round(avg(extract(epoch from delivered_at - created_at) / 3600), 2) as average_hours,
      count(completion_due_on) as with_due_date,
      count(*) filter (where (delivered_at at time zone 'America/Sao_Paulo')::date <= completion_due_on) as on_time
    from deliveries
  ), queue as (
    select o.assigned_to, count(*) as active_orders,
      count(*) filter (where o.status = 'pronta') as ready_orders,
      count(*) filter (where o.status <> 'pronta' and o.completion_due_on < today) as overdue_orders
    from public.service_orders o
    where o.company_id = company and o.created_at >= starts_at and o.created_at < ends_before
      and o.status not in ('entregue','cancelada')
    group by o.assigned_to
  ), named_queue as (
    select q.*,
      case when q.assigned_to is null then 'Sem responsável'
      else coalesce(nullif(btrim(p.full_name), ''), 'Usuário ' || left(q.assigned_to::text, 8)) end as technician
    from queue q left join public.profiles p on p.id = q.assigned_to
  )
  select jsonb_build_object(
    'delivered_count', d.delivered_count,
    'average_hours', d.average_hours,
    'with_due_date', d.with_due_date,
    'on_time', d.on_time,
    'on_time_percentage', round(100.0 * d.on_time / nullif(d.with_due_date, 0), 2),
    'warranty_returns', (
      select count(*) from public.service_order_warranty_returns r
      join public.service_orders o on o.company_id = r.company_id and o.id = r.return_order_id
      where r.company_id = company and o.created_at >= starts_at and o.created_at < ends_before
    ),
    'queue', coalesce((
      select jsonb_agg(jsonb_build_object(
        'technician', q.technician, 'active_orders', q.active_orders,
        'ready_orders', q.ready_orders, 'overdue_orders', q.overdue_orders
      ) order by q.assigned_to is null, q.active_orders desc, q.technician, q.assigned_to)
      from named_queue q
    ), '[]'::jsonb)
  ) into result from delivery_totals d;

  return result;
end;
$$;

revoke all on function public.read_operations_report(uuid,date,date) from public, anon, authenticated;
grant execute on function public.read_operations_report(uuid,date,date) to authenticated;
notify pgrst, 'reload schema';
commit;
