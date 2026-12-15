begin;

alter table public.company_memberships add column enabled boolean not null default true;
revoke insert, update, delete on public.company_memberships from public, anon, authenticated;

create or replace function public.is_company_member(target_company_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.company_memberships m
    where m.company_id = target_company_id and m.user_id = auth.uid() and m.enabled
  );
$$;

create or replace function public.has_company_role(target_company_id uuid, allowed_roles public.company_role[])
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.company_memberships m
    where m.company_id = target_company_id and m.user_id = auth.uid()
      and m.enabled and m.role = any(allowed_roles)
  );
$$;

create table public.company_invites (
  token uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  email text not null,
  role public.company_role not null check (role <> 'owner'),
  expires_at timestamptz not null default now() + interval '7 days',
  unique (company_id, email)
);

alter table public.company_invites enable row level security;
revoke all on public.company_invites from public, anon, authenticated;

create function public.can_manage_team_role(target_company uuid, target_role public.company_role)
returns boolean language sql stable security definer set search_path = ''
as $$
  select target_role <> 'owner' and (
    public.has_company_role(target_company, array['owner']::public.company_role[])
    or (target_role in ('manager','employee')
        and public.has_company_role(target_company, array['admin']::public.company_role[]))
  );
$$;

create function public.list_company_team(target_company uuid)
returns table(user_id uuid, email text, role public.company_role, enabled boolean)
language sql stable security definer set search_path = ''
as $$
  select m.user_id, u.email::text, m.role, m.enabled
  from public.company_memberships m join auth.users u on u.id = m.user_id
  where m.company_id = target_company
    and public.has_company_role(target_company, array['owner','admin']::public.company_role[])
  order by m.role, u.email;
$$;

create function public.list_company_invites(target_company uuid)
returns table(token uuid, email text, role public.company_role, expires_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select i.token, i.email, i.role, i.expires_at from public.company_invites i
  where i.company_id = target_company and public.can_manage_team_role(target_company, i.role)
  order by i.email;
$$;

create function public.create_company_invite(target_company uuid, invite_email text, invite_role public.company_role)
returns void language plpgsql security definer set search_path = ''
as $$
declare normalized_email text := lower(btrim(invite_email));
begin
  perform 1 from public.companies where id = target_company for update;
  if not coalesce(public.can_manage_team_role(target_company, invite_role), false) then
    raise exception 'Sem permissão para convidar este perfil.';
  end if;
  if normalized_email is null or length(normalized_email) > 254
    or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Informe um e-mail válido.';
  end if;
  if exists (select 1 from public.company_memberships m join auth.users u on u.id = m.user_id
    where m.company_id = target_company and lower(u.email) = normalized_email) then
    raise exception 'Este e-mail já está vinculado à loja. Controle o acesso na lista da equipe.';
  end if;
  if exists (select 1 from public.company_invites i where i.company_id = target_company
    and i.email = normalized_email and not public.can_manage_team_role(target_company, i.role)) then
    raise exception 'Sem permissão para substituir este convite.';
  end if;

  insert into public.company_invites(company_id, email, role)
  values (target_company, normalized_email, invite_role)
  on conflict (company_id, email) do update
    set token = gen_random_uuid(), role = excluded.role, expires_at = now() + interval '7 days';
end;
$$;

create function public.revoke_company_invite(target_company uuid, invite_token uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.companies where id = target_company for update;
  delete from public.company_invites i
  where i.company_id = target_company and i.token = invite_token
    and public.can_manage_team_role(target_company, i.role);
  if not found then raise exception 'Convite indisponível ou acesso negado.'; end if;
end;
$$;

create function public.accept_company_invite(invite_token uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare invitation public.company_invites%rowtype;
begin
  select * into invitation from public.company_invites where token = invite_token;
  if not found then raise exception 'Convite inválido ou indisponível.'; end if;
  perform 1 from public.companies where id = invitation.company_id for update;
  select * into invitation from public.company_invites where token = invite_token for update;
  if not found or invitation.expires_at <= now() or not exists (
    select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null
      and lower(email) = invitation.email
  ) then
    raise exception 'Use a conta confirmada que recebeu o convite. Verifique também a validade do link.';
  end if;

  insert into public.company_memberships(company_id, user_id, role)
  values (invitation.company_id, auth.uid(), invitation.role)
  on conflict (company_id, user_id) do nothing;
  if not found then raise exception 'Sua conta já está vinculada a esta loja.'; end if;

  delete from public.company_invites where token = invite_token;
  return invitation.company_id;
end;
$$;

create function public.set_company_member_access(
  target_company uuid, target_user uuid, new_role public.company_role, access_enabled boolean
) returns void language plpgsql security definer set search_path = ''
as $$
declare old_role public.company_role;
begin
  perform 1 from public.companies where id = target_company for update;
  select m.role into old_role from public.company_memberships m
  where m.company_id = target_company and m.user_id = target_user;
  if not found or target_user = auth.uid()
    or not coalesce(public.can_manage_team_role(target_company, old_role), false)
    or not coalesce(public.can_manage_team_role(target_company, coalesce(new_role, old_role)), false) then
    raise exception 'Sem permissão para alterar este acesso.';
  end if;
  update public.company_memberships
  set role = coalesce(new_role, role), enabled = coalesce(access_enabled, enabled), updated_at = now()
  where company_id = target_company and user_id = target_user;
end;
$$;

revoke all on function public.can_manage_team_role(uuid, public.company_role),
  public.list_company_team(uuid), public.list_company_invites(uuid),
  public.create_company_invite(uuid, text, public.company_role),
  public.revoke_company_invite(uuid, uuid), public.accept_company_invite(uuid),
  public.set_company_member_access(uuid, uuid, public.company_role, boolean)
  from public, anon, authenticated;

grant execute on function public.list_company_team(uuid), public.list_company_invites(uuid),
  public.create_company_invite(uuid, text, public.company_role), public.revoke_company_invite(uuid, uuid),
  public.accept_company_invite(uuid), public.set_company_member_access(uuid, uuid, public.company_role, boolean)
  to authenticated;

drop policy memberships_select_own_companies on public.company_memberships;
create policy memberships_select_enabled_self on public.company_memberships
for select to authenticated using (user_id = auth.uid() and enabled);

create or replace function public.change_service_order_status(
  target_company_id uuid,
  target_order_id uuid,
  expected_status public.service_order_status,
  target_status public.service_order_status,
  target_observations text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  current_status public.service_order_status;
  observations text := nullif(regexp_replace(target_observations, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '');
  changed_at timestamptz;
begin
  if actor_id is null or not public.is_company_member(target_company_id) then
    raise exception 'Acesso negado à ordem de serviço.';
  end if;

  if not public.has_company_role(target_company_id, array['owner', 'admin']::public.company_role[])
    and not coalesce(
      case
        when target_status = 'entregue' then
          public.has_company_role(target_company_id, array['employee']::public.company_role[])
        when target_status in ('em_diagnostico', 'aguardando_aprovacao', 'em_reparo', 'pronta') then
          public.has_company_role(target_company_id, array['manager']::public.company_role[])
        else false
      end,
      false
    ) then
    raise exception 'Seu perfil não permite esta alteração de status.';
  end if;

  select status into current_status
  from public.service_orders
  where company_id = target_company_id and id = target_order_id
  for update;

  if not found then
    raise exception 'Ordem de serviço não encontrada.';
  end if;

  if current_status is distinct from expected_status then
    raise exception 'A ordem foi atualizada por outra pessoa. Confira o status atual.';
  end if;

  if target_status is null or not (case current_status
    when 'aberta' then target_status in ('em_diagnostico', 'cancelada')
    when 'em_diagnostico' then target_status in ('aguardando_aprovacao', 'em_reparo', 'cancelada')
    when 'aguardando_aprovacao' then target_status in ('em_diagnostico', 'em_reparo', 'cancelada')
    when 'em_reparo' then target_status in ('pronta', 'cancelada')
    when 'pronta' then target_status in ('em_reparo', 'entregue', 'cancelada')
    else false
  end) then
    raise exception 'Mudança de status inválida.';
  end if;

  if target_status = 'cancelada' and observations is null then
    raise exception 'Informe o motivo do cancelamento.';
  end if;

  if char_length(observations) > 2000 then
    raise exception 'A observação deve ter até 2.000 caracteres.';
  end if;

  changed_at := clock_timestamp();

  update public.service_orders set status = target_status, updated_at = changed_at
  where company_id = target_company_id and id = target_order_id;

  insert into public.service_order_status_history(
    service_order_id, previous_status, new_status, changed_by, observations, changed_at
  )
  values (target_order_id, current_status, target_status, actor_id, observations, changed_at);
end;
$$;

notify pgrst, 'reload schema';
commit;
