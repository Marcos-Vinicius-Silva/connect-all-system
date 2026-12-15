# Segurança

O aplicativo de navegador recebe somente a URL e a chave publicável do Supabase. As telas desta etapa não consultam dados privados nem enviam credenciais.

Na Etapa 2, a autenticação e o isolamento são validados com sessões e papéis distintos. Use RLS em tabelas privadas. As etapas de anexos e portal público usam buckets privados com URLs assinadas e endpoint dedicado com campos públicos autorizados, respectivamente.
