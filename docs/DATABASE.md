# Banco de dados

O modelo planejado usa Supabase PostgreSQL, UUIDs, vínculos multiempresa e controle de acesso por RLS. A Etapa 2 inicia pelo esquema de empresas, perfis e vínculos. Os módulos seguintes adicionam as tabelas de domínio conforme o roadmap.

Cada migration deve registrar constraints, índices, políticas e funções relevantes. Referências de entidades privadas devem preservar o vínculo com a mesma empresa. Valores monetários devem usar tipos numéricos exatos. Migrations, seeds e tipos gerados entram com o primeiro esquema validado.
