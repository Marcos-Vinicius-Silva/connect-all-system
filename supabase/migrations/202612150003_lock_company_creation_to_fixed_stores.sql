begin;

-- As unidades agora são administradas como quatro ambientes fixos.
-- Impede a criação de empresas extras diretamente pela API pública.
revoke execute on function public.create_company(text, text) from public, anon, authenticated;
revoke insert on table public.companies from anon, authenticated;

commit;
