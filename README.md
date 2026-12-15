# Connect All System

Sistema web em português do Brasil para assistência técnica de celulares e eletrônicos. Esta versão entrega a Etapa 2, com autenticação e isolamento multiempresa.

## Executar localmente

Requer Node.js 24.15 ou superior na série 24 e npm.

```sh
npm ci
npm start
```

Abra http://localhost:4200/login para entrar. A conta sem empresa é direcionada ao cadastro da primeira empresa. As rotas internas exigem uma sessão válida e vínculo ativo. Clientes podem ser cadastrados em `/clientes` com nome, telefone, CPF ou CNPJ e e-mail opcional. Ao finalizar o cadastro, o sistema abre diretamente uma OS vinculada ao cliente. Ordens também podem ser criadas em `/ordens`, com busca escrita por nome, telefone ou documento e fotos antes/depois.

## Verificar

```sh
npm run build
npm test -- --watch=false
npm run lint
npm run format:check
npm run test:e2e
```

Os testes E2E usam Playwright com Chromium em dois perfis: desktop (1440px) e mobile (iPhone 13). Na primeira execução, instale o navegador com `npx playwright install chromium`. Para abrir a interface interativa dos testes, use `npm run test:e2e:ui`. O relatório HTML é salvo em `playwright-report/` e pode ser aberto com `npx playwright show-report`.

O cliente Supabase usa a configuração em `src/environments/environment.ts`. Preencha com a URL e a chave publicável de um projeto. Aplique a migration em `supabase/migrations/202611270001_create_companies_profiles_memberships.sql` e crie vínculos reais antes de acessar o painel.

Documentação em [docs](docs/). As orientações para desenvolvimento estão em [AGENTS.md](AGENTS.md).

### Testes autenticados E2E

Os testes autenticados em `e2e/authenticated.spec.ts` validam dashboard, clientes, ordens de serviço e estoque sem gravar registros. Para habilitá-los no GitHub Actions, configure os secrets `E2E_EMAIL`, `E2E_PASSWORD` e `E2E_STORE_ID` com uma conta exclusiva e uma unidade isolada de testes no Supabase. Opcionalmente, configure a variável `E2E_STORE_NAME`. Sem esses valores, o Playwright marca apenas essa suíte como ignorada; os testes públicos continuam sendo executados. Não use credenciais de produção nem cadastre dados reais para automação.
