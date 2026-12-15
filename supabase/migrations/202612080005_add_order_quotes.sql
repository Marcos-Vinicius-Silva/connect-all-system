begin;

create table public.service_order_quotes (
  order_id uuid not null references public.service_orders(id) on delete cascade,
  revision integer not null,
  token uuid not null unique default gen_random_uuid(),
  items jsonb not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  state text not null default 'pending' check (state in ('pending','approved','declined','superseded')),
  answered_at timestamptz,
  similar_items integer[],
  approved_total bigint,
  primary key (order_id, revision)
);

alter table public.service_order_quotes enable row level security;
revoke all on public.service_order_quotes from public, anon, authenticated;

create function public.publish_order_quote(company uuid, order_ref uuid, quote_items jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  current_status public.service_order_status;
  clean_items jsonb;
  next_revision integer;
begin
  if not coalesce(public.has_company_role(company, array['owner','admin','manager']::public.company_role[]), false) then
    raise exception 'Acesso negado.';
  end if;

  select status into current_status from public.service_orders
  where id = order_ref and company_id = company for update;
  if not found or current_status in ('entregue','cancelada') then
    raise exception 'A OS precisa estar em andamento.';
  end if;

  if jsonb_typeof(quote_items) is distinct from 'array' then
    raise exception 'Informe os itens do orçamento.';
  end if;
  if jsonb_array_length(quote_items) not between 1 and 50 then
    raise exception 'Informe de 1 a 50 itens.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(quote_items)
      as i(kind text, description text, quantity integer, cents integer, similar_cents integer)
    where i.kind is null or i.kind not in ('part','labor')
      or i.description is null or char_length(btrim(i.description)) not between 1 and 200
      or i.quantity is null or i.quantity not between 1 and 999
      or i.cents is null or i.cents not between 0 and 99999999
      or (i.similar_cents is not null and (i.kind <> 'part' or i.similar_cents not between 0 and 99999999))
  ) then
    raise exception 'Confira a descrição, quantidade e preço dos itens.';
  end if;
  select jsonb_agg(jsonb_build_object(
    'kind', i.kind, 'description', btrim(i.description), 'quantity', i.quantity,
    'cents', i.cents, 'similar_cents', i.similar_cents
  ) order by entry.position) into clean_items
  from jsonb_array_elements(quote_items) with ordinality as entry(item, position)
  cross join lateral jsonb_to_record(entry.item)
    as i(kind text, description text, quantity integer, cents integer, similar_cents integer);

  select coalesce(max(revision), 0) + 1 into next_revision
  from public.service_order_quotes where order_id = order_ref;
  update public.service_order_quotes set state = 'superseded'
  where order_id = order_ref and state = 'pending';
  insert into public.service_order_quotes (order_id, revision, items, created_by)
  values (order_ref, next_revision, clean_items, auth.uid());
end;
$$;

create function public.read_order_quotes(company uuid, order_ref uuid)
returns setof public.service_order_quotes
language sql stable security definer set search_path = ''
as $$
  select q.* from public.service_order_quotes q
  join public.service_orders o on o.id = q.order_id
  where o.id = order_ref and o.company_id = company
    and auth.uid() is not null and public.is_company_member(company)
  order by q.revision desc;
$$;

create function public.read_public_order_quote(link_token uuid)
returns table (
  company_name text, order_number integer, revision integer, items jsonb, state text,
  answered_at timestamptz, similar_items integer[], approved_total bigint
)
language sql stable security definer set search_path = ''
as $$
  select c.name, o.number, q.revision, q.items,
    case when q.state = 'pending' and o.status in ('entregue','cancelada')
      then 'closed' else q.state end,
    q.answered_at, q.similar_items, q.approved_total
  from public.service_order_quotes q
  join public.service_orders o on o.id = q.order_id
  join public.companies c on c.id = o.company_id
  where q.token = link_token;
$$;

create function public.answer_order_quote(link_token uuid, decision text, chosen_similar integer[])
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target_order uuid;
  current_status public.service_order_status;
  quote public.service_order_quotes;
  total bigint;
begin
  if decision is null or decision not in ('approved','declined') then
    raise exception 'Resposta inválida.';
  end if;
  select order_id into target_order from public.service_order_quotes where token = link_token;
  select status into current_status from public.service_orders where id = target_order for update;
  if not found or current_status in ('entregue','cancelada') then
    raise exception 'Este orçamento não está disponível para resposta.';
  end if;

  select * into quote from public.service_order_quotes where token = link_token;
  if not found or quote.state <> 'pending' then
    raise exception 'Este orçamento não está disponível para resposta.';
  end if;

  if decision = 'approved' then
    if chosen_similar is null or exists (
      select 1 from unnest(chosen_similar) as selection(idx)
      where idx is null or idx < 0 or idx >= jsonb_array_length(quote.items)
        or quote.items -> idx ->> 'similar_cents' is null
    ) then
      raise exception 'Opção de peça inválida.';
    end if;
    select sum((entry.item ->> 'quantity')::bigint * (
      case when (entry.position - 1) = any(chosen_similar)
        then entry.item ->> 'similar_cents' else entry.item ->> 'cents' end
    )::integer) into total
    from jsonb_array_elements(quote.items) with ordinality as entry(item, position);
  end if;

  update public.service_order_quotes
  set state = decision, answered_at = clock_timestamp(), approved_total = total,
      similar_items = case when decision = 'approved' then chosen_similar end
  where token = link_token;
end;
$$;

revoke all on function public.publish_order_quote(uuid,uuid,jsonb),
  public.read_order_quotes(uuid,uuid), public.read_public_order_quote(uuid),
  public.answer_order_quote(uuid,text,integer[]) from public, anon, authenticated;
grant execute on function public.publish_order_quote(uuid,uuid,jsonb),
  public.read_order_quotes(uuid,uuid) to authenticated;
grant execute on function public.read_public_order_quote(uuid),
  public.answer_order_quote(uuid,text,integer[]) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
