# Arquitetura

O Angular 22 usa componentes standalone e carregamento sob demanda para o layout, o login e o dashboard. A organização divide infraestrutura compartilhada em `core`, estrutura de navegação em `layouts` e telas em `features`.

Signals controlam navegação e tema. Reactive Forms modela a tela de login. Os tokens SCSS e as classes compartilhadas ficam em `src/styles` e `src/styles.scss`. Bootstrap Icons fornece os ícones por fonte e CSS.

A configuração do SDK do Supabase fica centralizada no serviço de infraestrutura. Na fundação, as rotas são públicas e exibem apenas a estrutura visual, sem registros operacionais.
