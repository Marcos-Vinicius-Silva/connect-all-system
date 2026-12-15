begin;

create table public.order_acceptances (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  order_id uuid not null references public.service_orders(id) on delete cascade,
  stage text not null check (stage in ('intake','pickup')),
  ready_event uuid references public.service_order_status_history(id) on delete cascade,
  device_model text,
  accessories text,
  checks jsonb not null,
  terms text not null,
  issued_at timestamptz not null default now(),
  issued_by uuid not null,
  confirmed_at timestamptz,
  confirmed_name text check (char_length(btrim(confirmed_name)) between 2 and 150),
  check ((stage = 'pickup') = (ready_event is not null)),
  check ((confirmed_at is null) = (confirmed_name is null)),
  unique (order_id, ready_event)
);

create unique index order_acceptances_intake_idx on public.order_acceptances(order_id) where stage = 'intake';

alter table public.order_acceptances enable row level security;
revoke all on public.order_acceptances from public, anon, authenticated;

create function public.order_latest_ready_event(order_ref uuid)
returns uuid language sql stable set search_path = ''
as $$
  select h.id from public.service_order_status_history h
  where h.service_order_id = order_ref and h.new_status = 'pronta'
  order by h.changed_at desc, h.id desc limit 1;
$$;

create function public.order_acceptance_is_open(
  stage text, ready_event uuid, order_ref uuid, order_status public.service_order_status
)
returns boolean language sql stable set search_path = ''
as $$
  select case stage
    when 'intake' then order_status not in ('entregue','cancelada')
    when 'pickup' then order_status in ('pronta','entregue')
      and ready_event = public.order_latest_ready_event(order_ref)
    else false
  end;
$$;

create function public.issue_order_acceptance(company uuid, order_ref uuid, target_stage text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  work_order public.service_orders;
  event_ref uuid;
begin
  if not public.is_company_member(company) then raise exception 'Acesso negado.'; end if;
  select * into work_order from public.service_orders where id = order_ref and company_id = company for update;
  if not found then raise exception 'OS não encontrada nesta loja.'; end if;
  if target_stage = 'pickup' then
    event_ref := public.order_latest_ready_event(order_ref);
  end if;
  if public.order_acceptance_is_open(target_stage,event_ref,order_ref,work_order.status) is not true then
    raise exception 'O aceite não está disponível nesta etapa da OS.';
  end if;

  insert into public.order_acceptances
    (order_id, stage, ready_event, device_model, accessories, checks, terms, issued_by)
  values (
    order_ref, target_stage, event_ref, work_order.device_model,
    case when target_stage = 'intake' then work_order.received_accessories end,
    case when target_stage = 'intake' then work_order.intake_checks else '{}'::jsonb end,
    case when target_stage = 'intake'
      then 'Confirmo os dados do aparelho, os acessórios e os resultados dos testes de entrada registrados nesta ordem de serviço.'
      else 'Confirmo que retirei o aparelho identificado nesta ordem de serviço.' end,
    auth.uid()
  ) on conflict do nothing;
end;
$$;

create function public.list_order_acceptances(company uuid, order_ref uuid)
returns table (
  id uuid, token uuid, stage text, issued_at timestamptz, confirmed_at timestamptz,
  confirmed_name text, is_open boolean, current_cycle boolean
)
language sql stable security definer set search_path = ''
as $$
  select a.id,a.token,a.stage,a.issued_at,a.confirmed_at,a.confirmed_name,
    a.confirmed_at is null and coalesce(public.order_acceptance_is_open(a.stage,a.ready_event,o.id,o.status),false),
    a.stage = 'intake' or a.ready_event = public.order_latest_ready_event(o.id)
  from public.order_acceptances a join public.service_orders o on o.id = a.order_id
  where o.id = order_ref and o.company_id = company and public.is_company_member(company)
  order by a.issued_at desc, a.id;
$$;

create function public.read_public_order_acceptance(link_token uuid)
returns table (
  company_name text, order_number integer, stage text, device_model text,
  accessories text, checks jsonb, terms text, confirmed_at timestamptz, is_open boolean
)
language sql stable security definer set search_path = ''
as $$
  select c.name,o.number,a.stage,a.device_model,a.accessories,a.checks,a.terms,a.confirmed_at,
    a.confirmed_at is null and coalesce(public.order_acceptance_is_open(a.stage,a.ready_event,o.id,o.status),false)
  from public.order_acceptances a join public.service_orders o on o.id = a.order_id
  join public.companies c on c.id = o.company_id
  where a.token = link_token
    and (a.confirmed_at is not null or public.order_acceptance_is_open(a.stage,a.ready_event,o.id,o.status));
$$;

create function public.confirm_order_acceptance(link_token uuid, signer text, agreed boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  acceptance public.order_acceptances;
  target_order uuid;
  order_status public.service_order_status;
  signer_name text := btrim(regexp_replace(signer, '[[:space:]]+', ' ', 'g'));
begin
  if agreed is not true or coalesce(char_length(signer_name),0) not between 2 and 150 then
    raise exception 'Informe seu nome e marque a confirmação.';
  end if;
  select order_id into target_order from public.order_acceptances where token = link_token;
  select status into order_status from public.service_orders where id = target_order for update;
  if not found then raise exception 'Link de confirmação indisponível.'; end if;
  select * into acceptance from public.order_acceptances where token = link_token;
  if not found then raise exception 'Link de confirmação indisponível.'; end if;
  if acceptance.confirmed_at is not null then return; end if;
  if public.order_acceptance_is_open(acceptance.stage,acceptance.ready_event,target_order,order_status) is not true then
    raise exception 'Link de confirmação indisponível.';
  end if;
  update public.order_acceptances
  set confirmed_name = signer_name, confirmed_at = clock_timestamp()
  where id = acceptance.id;
end;
$$;

revoke all on function public.order_latest_ready_event(uuid),
  public.order_acceptance_is_open(text,uuid,uuid,public.service_order_status),
  public.issue_order_acceptance(uuid,uuid,text), public.list_order_acceptances(uuid,uuid),
  public.read_public_order_acceptance(uuid), public.confirm_order_acceptance(uuid,text,boolean)
  from public, anon, authenticated;
grant execute on function public.issue_order_acceptance(uuid,uuid,text),
  public.list_order_acceptances(uuid,uuid) to authenticated;
grant execute on function public.read_public_order_acceptance(uuid),
  public.confirm_order_acceptance(uuid,text,boolean) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
