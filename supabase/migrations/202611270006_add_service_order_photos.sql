begin;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'service_orders_company_id_id_unique'
      and conrelid = 'public.service_orders'::regclass
  ) then
    alter table public.service_orders
      add constraint service_orders_company_id_id_unique unique (company_id, id);
  end if;
end;
$$;

create table public.service_order_photos (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  service_order_id uuid not null,
  photo_type text not null check (photo_type in ('antes', 'depois')),
  storage_path text not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default timezone('utc', now()),
  foreign key (company_id, service_order_id)
    references public.service_orders(company_id, id)
    on delete cascade
);

create index service_order_photos_order_idx
  on public.service_order_photos(service_order_id, photo_type);

alter table public.service_order_photos enable row level security;

create policy service_order_photos_select_members
  on public.service_order_photos for select
  to authenticated
  using (public.is_company_member(company_id));

create policy service_order_photos_insert_members
  on public.service_order_photos for insert
  to authenticated
  with check (
    created_by = auth.uid()
    and public.is_company_member(company_id)
  );

create policy service_order_photos_delete_members
  on public.service_order_photos for delete
  to authenticated
  using (
    created_by = auth.uid()
    and public.is_company_member(company_id)
  );

revoke all on table public.service_order_photos from public;
grant select, insert, delete on table public.service_order_photos to authenticated;

insert into storage.buckets (id, name, public)
values ('service-order-photos', 'service-order-photos', false)
on conflict (id) do update set public = false;

create policy "service_order_photos_storage_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'service-order-photos'
    and public.is_company_member(split_part(name, '/', 1)::uuid)
  );

create policy "service_order_photos_storage_insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'service-order-photos'
    and public.is_company_member(split_part(name, '/', 1)::uuid)
  );

create policy "service_order_photos_storage_delete"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'service-order-photos'
    and public.is_company_member(split_part(name, '/', 1)::uuid)
  );

notify pgrst, 'reload schema';

commit;
