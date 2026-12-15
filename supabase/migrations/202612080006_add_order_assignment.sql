begin;

alter table public.service_orders
  add column assigned_to uuid,
  add column completion_due_on date
    check (completion_due_on between date '0001-01-01' and date '9999-12-31'),
  add constraint service_orders_assignee_membership_fk
    foreign key (company_id, assigned_to)
    references public.company_memberships(company_id, user_id)
    on delete set null (assigned_to);

create index service_orders_assignee_idx on public.service_orders(company_id, assigned_to);

-- Memberships were always active before the team suspension migration.
create function public.list_order_assignees(company uuid)
returns table(user_id uuid, display_name text, assignable boolean)
language sql stable security definer set search_path = ''
as $$
  select m.user_id,
    coalesce(nullif(btrim(p.full_name), ''), u.email::text, 'Usuário ' || left(m.user_id::text, 8)),
    coalesce((to_jsonb(m) ->> 'enabled')::boolean, true) and m.role in ('owner', 'admin', 'manager')
  from public.company_memberships m
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.id = m.user_id
  where m.company_id = company and public.is_company_member(company)
    and (
      (coalesce((to_jsonb(m) ->> 'enabled')::boolean, true) and m.role in ('owner', 'admin', 'manager'))
      or exists (
        select 1 from public.service_orders o
        where o.company_id = company and o.assigned_to = m.user_id
      )
    )
  order by 2, 1;
$$;

create function public.save_order_assignment(
  company uuid, order_ref uuid, assignee uuid, due_on date,
  expected_assignee uuid, expected_due_on date
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  current_order public.service_orders;
begin
  if not public.has_company_role(company, array['owner','admin']::public.company_role[]) then
    raise exception 'Acesso negado.';
  end if;

  select * into current_order from public.service_orders
  where id = order_ref and company_id = company for update;
  if not found or current_order.status in ('entregue', 'cancelada') then
    raise exception 'A OS precisa estar em andamento.';
  end if;
  if current_order.assigned_to is distinct from expected_assignee
    or current_order.completion_due_on is distinct from expected_due_on then
    raise exception 'O responsável ou o prazo mudou. Atualize a OS e tente novamente.';
  end if;

  if assignee is not null and assignee is distinct from current_order.assigned_to then
    perform 1 from public.company_memberships m
    where m.company_id = company and m.user_id = assignee
      and coalesce((to_jsonb(m) ->> 'enabled')::boolean, true)
      and m.role in ('owner', 'admin', 'manager')
    for share;
    if not found then
      raise exception 'Selecione um responsável ativo da sua loja com permissão de reparo.';
    end if;
  end if;

  update public.service_orders
  set assigned_to = assignee, completion_due_on = due_on, updated_at = clock_timestamp()
  where id = order_ref and company_id = company;
end;
$$;

revoke all on function public.list_order_assignees(uuid),
  public.save_order_assignment(uuid,uuid,uuid,date,uuid,date) from public, anon, authenticated;
grant execute on function public.list_order_assignees(uuid),
  public.save_order_assignment(uuid,uuid,uuid,date,uuid,date) to authenticated;

notify pgrst, 'reload schema';
commit;
