begin;

grant usage on schema public to authenticated;
grant usage on type public.company_role to authenticated;

grant select, insert, update, delete on table public.companies to authenticated;
grant select, insert, update, delete on table public.profiles to authenticated;
grant select, insert, update, delete on table public.company_memberships to authenticated;

notify pgrst, 'reload schema';

commit;
