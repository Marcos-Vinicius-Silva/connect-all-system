# Progresso

## Correção de visibilidade/filtro rápido de novas OS e exclusão permanente pelo administrador central

Investigada e corrigida a ausência das novas OS na listagem (como as OS `#00006` a `#00010` em Indaiatuba) e a divergência dos filtros rápidos, além de implementada a exclusão definitiva de OS para a conta administradora central:

- **Causa raiz e correção no banco (`202612180002_fix_canonical_open_status_and_admin_order_delete.sql`):** a função `create_service_order` ainda gravava o status legado `'aberta'` ao criar novas OS, enquanto `queueStatuses` na listagem verificava apenas os 6 status operacionais canônicos (`em_diagnostico`, `aguardando_peca`, `em_reparo`, `pronta`, `pago`, `interrompido`) + `entregue`/`cancelada`, ocultando as OS recém-abertas da lista embora os contadores dos chips as somassem em **Em Análise**. A função foi atualizada para criar novas OS diretamente em `'em_diagnostico'`, os registros existentes em `'aberta'`/`'aguardando_aprovacao'` foram normalizados no Supabase (`jcmsfcoztjsdsukfnihz`) e a filtragem no frontend (`service-orders.ts` e `service-orders.ts` / `countByStatus`) passou a tratar status legados de forma canônica, sincronizando também os contadores dos chips com a busca (incluindo defeito relatado) e filtros ativos.
- **Exclusão permanente pela administração central (`delete_service_order_permanently`):** adicionada função transacional restrita a `public.is_platform_admin()` que estorna reservas/baixas de peças no estoque, remove vínculos de garantia, apaga anexos do bucket `service-order-photos`, exclui o segredo do Supabase Vault em cascata e remove definitivamente a OS. Disponibilizada com confirmação em duas etapas no menu de status dos cartões, nas ações rápidas e nos detalhes da OS apenas para a conta que gerencia todas as lojas.

## Design System Connect Precision — Etapa 3 (Telas Operacionais e Limpeza de Estilos)

Implementada a Etapa 3 do Design System aprovado (`Connect Precision — Cobalt & Cyan`), padronizando todas as telas operacionais e eliminando os avisos de budget de estilos dos componentes:

- `src/styles/_primitives.scss`: expandidos os primitivos compartilhados com `.ui-page`, `.ui-page-subtitle`, `.ui-page-actions`, `.ui-back-link`, `.ui-btn-sm`, `.ui-btn-accent-outline`, `.ui-segmented`, `.ui-table-wrap` e `.ui-empty`.
- **Painel (`dashboard.ts` / `dashboard.scss`):** cabeçalho operacional padronizado com atalhos diretos, cartões KPI com faixa superior na cor canônica do status (`[data-status]`) e fila de prioridade com pílula de status colorida.
- **Detalhe da OS (`service-order-detail.ts` / `service-order-detail.scss`):** hero `.order-overview` com faixa superior dinâmica por status, cabeçalho alinhado ao seletor de status, grade de metadados estruturada, abas horizontais em estilo *segmented control* (`.ui-segmented` para `Resumo | Reparo | Cliente | Histórico`) e botão financeiro **Confirmar recebimento** destacado em `--money`.
- **Clientes, Estoque, Equipe, Relatórios e Lojas (`clients.*`, `stock-page.ts`, `stock.scss`, `team-page.ts`, `team.scss`, `operations-report.*`, `store-admin.ts`):** substituídos os banners pastel legados e cores fixas por `.ui-page-header` com ícone gradiente Cobalt/Cyan, tabelas `.ui-table-wrap`, cartões responsivos e estados vazios unificados.
- **Enxugamento de SCSS:** consolidados e higienizados `shell.scss`, `service-orders.scss`, `service-order-detail.scss`, `clients.scss`, `stock.scss`, `payment-receipt-dialog.scss` e `warranty-post-payment-flow.scss` abaixo do limite de aviso (`4.00 kB`) do Angular CLI, trocando cores literais pelos tokens semânticos de Light/Dark mode.

## Design System Connect Precision — Etapa 2 (Shell, Seleção de Unidade e Login)

Implementada a Etapa 2 do Design System aprovado (`Connect Precision — Cobalt & Cyan`):

- `src/app/layouts/dashboard-layout/shell.ts` e `shell.scss`: modernizada a navegação lateral em Deep Navy (`--surface-nav: #0f172a`) com contraste nativo para o logotipo `brand-logo.svg`, item ativo com barra lateral Ciano (`--brand-cyan`) e fundo translúcido, barra superior leve com desfoque (`backdrop-filter: blur(12px)`), pílula destacada de **Unidade ativa** (com acesso rápido à troca de loja e perfil no popover) e navegação inferior mobile de 6 itens refinada.
- `src/app/features/auth/store-selection.ts` e `store-selection.scss`: corrigida a legibilidade do `brand-logo.svg` no tema claro (enquadrando o cabeçalho da marca em `--surface-nav`), padronizados os cartões de seleção de unidade com hover Cobalt, avatar de iniciais, selo de papel (`Proprietário`, `Administrador`, `Técnico`) e botão de alternância de tema.
- `src/app/features/auth/login.ts` e `login.scss`: redesenhada a tela de acesso em layout split-screen (painel institucional Deep Navy com marca oficial e destaques operacionais no desktop; cabeçalho compacto Navy + formulário limpo no mobile) com alternância de tema Claro/Escuro integrada.

## Design System Connect Precision — Etapa 1 (Fundação, Tokens e Primitivos)

Implementada a Etapa 1 do Design System aprovado (`Connect Precision — Cobalt & Cyan`):

- `src/styles/_tokens.scss`: substituída a paleta roxa/lavanda pela identidade oficial alinhada ao `brand-logo.svg` (Azul Cobalto `#175CD3` / `#60A5FA`, Ciano Técnico `#06AED4` / `#22D3EE`, superfícies neutras Slate `#F4F6FA` / `#0B1120`, verde financeiro exclusivo `--money` `#0D7A4F` / `#34D399`), além de tokens semânticos (`success`, `warning`, `danger`, `info`) e tokens canônicos dos 8 status da OS para tema claro e escuro.
- `src/styles/_primitives.scss` e `src/styles.scss`: criados primitivos reutilizáveis (`.ui-card`, `.ui-page-header`, `.ui-btn`, `.ui-badge`), mapeamento global `[data-status]` para `--order-status-color`, anel de foco padronizado e `font-variant-numeric: tabular-nums` em números de OS, valores monetários, contadores, datas e indicadores.
- Corrigida a superfície dos cartões em `service-order-detail.scss` e atualizados `alert-banner.scss`, `index.html` e `manifest.webmanifest` (`theme-color: #0f172a`).

## Sequência pós-pagamento: Checklist de saída, Imprimir Garantia e Enviar via WhatsApp (Fases 2 e 3)

Concluída a sequência pós-pagamento integrada ao modal **Confirmar recebimento** (e acessível pelo atalho **Imprimir garantia** nos detalhes de OS pagas ou entregues):

1. **Realizar checklist de saída:** contadores em tempo real (`Conferidos`, `Atenção`, `Não testados`), categorias (`Celular`, `Tablet`, `Notebook`, `Outro`) com 7 itens padrão e adição de novos itens por loja (`company_exit_checklist_items`), coleta de assinatura de saída em tela (`SVG` vetorial), upload de fotos da entrega no bucket privado `service-order-photos` (`photo_type = 'entrega'`) e opções **Continuar para garantia**, **Voltar ao pagamento** e **Pular**.
2. **Imprimir Garantia:** emissão automática da garantia de 90 dias (editável) liberada para OS com status **Pago** ou **Entregue**, com impressão **Padrão A4** (termo completo com itens, financeiro, checklist, fotos e assinaturas), **Recibo Térmico (80mm/58mm)** e atalho **Enviar pelo WhatsApp**.
3. **Enviar via WhatsApp:** geração/cópia do link de acompanhamento em tempo real, geração do PDF A4 com opção de incluir fotos anexadas, link público de garantia e prévia da mensagem pronta para envio via `wa.me`.

A migration `202612180001_add_exit_checklist_and_warranty_flow.sql` foi aplicada ao Supabase Connect All System (`jcmsfcoztjsdsukfnihz`), com RLS ativo e permissões conferidas.

## Filtro rápido por status na listagem de OS

Substituída a barra superior `Todas / Em andamento / Lixeira` pelos chips de filtro rápido por status (`Todos`, `Em Análise`, `Aguardando Peça`, `Em Serviço`, `Concluído`, `Pago`, `Interrompido` e `Entregue` conforme a fila selecionada), com ícones, cores do status e contadores em tempo real. As filas (`Em andamento`, `Lixeira`, `Finalizadas`, `Minhas OS`, etc.) continuam acessíveis pelo botão `Filtros`, contabilizadas no indicador de filtros ativos.

## Fluxo unificado de recebimento e status Pago (Fase 1)

Implementada a Fase 1 do fluxo unificado de recebimento (`docs/proposals/PROPOSTA_FLUXO_PAGAMENTO_PAGO.md`). Removida a aba `Financeiro` dos detalhes da OS (mantendo o orçamento online na aba `Reparo`), centralizando o recebimento ao selecionar o status **Pago** na lista ou no detalhe da OS, no atalho do resumo da OS e nas ações rápidas. O modal **Confirmar recebimento** inclui `<app-alert-stack />` e avisos inline visíveis no corpo do diálogo, pré-preenchimento do subtotal a partir dos itens quando necessário, desconto em `R$` ou `%` com atalhos (`5%`, `10%`, `20%`, `30%`, restrito a proprietário/administrador, preservando o valor original de orçamentos aprovados), data de recebimento, múltiplas formas de pagamento com `% Taxa` e repasse opcional ao cliente, responsável pela etapa, brinde opcional e retirada do aparelho (com baixa automática das peças reservadas no estoque e encerramento como **Entregue** quando *Já retirou*, ou manutenção em **Pago** quando *Ainda não retirou*). A migration `202612170002_unified_payment_receipt_flow.sql` foi aplicada ao projeto Supabase Connect All System (`jcmsfcoztjsdsukfnihz`), com RLS habilitado e permissão de execução confirmada para `authenticated` e negada a `anon`. Build, lint, 18 testes unitários e os cenários Playwright em Chromium desktop/mobile passaram.

## Valor da OS na lista

Os cartões da lista e do quadro mostram o total em BRL no canto superior direito. A consulta `list_service_order_totals` usa o mesmo total do financeiro: orçamento aprovado ou valor combinado. Membros da empresa podem ler esses totais; o detalhe dos pagamentos continua restrito. Enquanto a migration `202612170001_list_service_order_totals.sql` não estiver aplicada no Supabase, a lista soma os itens já gravados na OS.

## Prévia do WhatsApp e status no detalhe (publicado)

Adicionada imagem PNG do ícone em 512×512 e metadados Open Graph com o endereço `connect-all-system.vercel.app`, para o WhatsApp montar a prévia do link. O seletor de status no detalhe usa o mesmo botão colorido e o mesmo menu de seis estados da listagem. O menu e os diálogos fecham ao clicar fora. Versão 1.0.8 publicada em https://connect-all-system.vercel.app/ pelo commit `449ff14`. A página e a imagem OG responderam HTTP 200. Build, lint e 13 testes unitários passaram; Playwright confirmou os novos fluxos em desktop e mobile (7 passaram, 1 ignorado por o modal ocupar a tela inteira no mobile).

## Status fixos da OS (implementação publicada)

Implementados os seis títulos fixos e seus filtros, cores, indicadores e apresentação pública. Qualquer status pode ser selecionado a qualquer momento, inclusive após Entregue ou Cancelada, sem apagar registros financeiros ou histórico. Pago exige total definido, saldo zerado e ausência de orçamento pendente; essa regra é validada na interface e no RPC. Migrations aplicadas ao Supabase Connect All System em 16/12/2026 (versões remotas `20261216234920` e `20261216234949`). Build, lint, 13 testes unitários e Playwright desktop/mobile passaram; 10 cenários autenticados foram ignorados por não haver credenciais E2E configuradas.

## Edição de clientes pelo proprietário

O proprietário da loja pode editar qualquer cliente da empresa na lista, durante a abertura da OS e nos detalhes da OS. Os demais usuários seguem limitados aos clientes que cadastraram. A autorização é validada pelo RPC no Supabase e pela interface. O conteúdo da etapa de edição ganhou sua própria rolagem para não ficar coberto pelo rodapé. Migration `202612160006_allow_owner_client_updates.sql` aplicada no projeto Supabase Connect All System em 16/12/2026 e registrada remotamente como `20261216221138` (`allow_owner_client_updates`). Foi conferido que o RPC está disponível a usuários autenticados e negado a `anon`.

## Status e cartões de cliente

Corrigido o layout dos clientes no modal de nova OS: avatar e dados ficam lado a lado e a lista tem rolagem maior. Na lista e no menu de mudança de status, “Em reparo” aparece como “Em serviço” e “Pronta” como “Concluído”. “Pago” é um status disponível apenas com saldo zerado, validado no servidor; estorno ou mudança do total reabre a OS como Concluído. O status Pago aparece nos filtros e na fila de retirada. Migrations `202612160003_add_paid_service_order_status.sql` e `202612160004_add_paid_service_order_transitions.sql` aplicadas ao Supabase. Build, lint, 13 testes unitários e 16 cenários Playwright em Chromium desktop/mobile passaram.

## Serviços, peças e responsáveis na abertura da OS

A nova OS inclui seleção de serviços do catálogo da loja, criação de serviço com valor, peças do estoque ou avulsas, fornecedor opcional, pagamento inicial opcional, recebedor e executor. O total e os itens são preservados no atendimento, e peças de estoque são reservadas junto com a criação da OS. Foi ajustada a apresentação do diálogo para ocupar toda a largura e altura do celular em todas as etapas. Migration `202612160002_add_service_order_services_and_opening_details.sql` aplicada e registrada no Supabase. Verificação concluída: build, lint, 13 testes unitários e 14 cenários Playwright em Chromium desktop e mobile.

## Segurança do dispositivo na abertura da OS

O fluxo de nova OS agora inclui uma etapa opcional de senha numérica/alfanumérica ou desenho de desbloqueio entre a seleção do aparelho e o diagnóstico. A credencial segue para uma função transacional e fica criptografada no Supabase Vault, separada dos dados normais da OS. Proprietários e administradores podem consultá-la; técnicos apenas quando criaram ou receberam a OS. O banco apaga o segredo quando a OS é entregue, cancelada ou excluída. A migration `202612160001_add_service_order_unlock_credentials.sql` foi aplicada no Supabase; RLS, privilégios e exclusão automática foram conferidos. Os cenários Playwright desktop/mobile passaram (12/12), os testes unitários passaram (13/13), e build e lint concluíram.

## Etapa 1

Implementados o scaffold Angular, a arquitetura inicial, o layout responsivo, os temas, a tela de login, o dashboard com estados de dados indisponíveis, a configuração do Supabase e os testes de navegação.

## Etapa 2

Implementadas autenticação por sessão do Supabase, proteção das rotas internas, seleção de empresa ativa, logout e vínculo obrigatório para acessar o painel.

Criados o esquema de empresas, perfis e vínculos, com RLS e função segura para criação da empresa inicial. O usuário autenticado sem vínculo é dirigido ao cadastro da primeira empresa, que cria o vínculo como proprietário.

A URL e a chave publicável estão configuradas. É necessário aplicar todas as migrations do diretório `supabase/migrations/` no projeto Supabase.

## Etapa 3

Implementado o cadastro essencial de clientes, com nome, telefone, pessoa física ou jurídica, CPF/CNPJ válido, e-mail opcional, busca rápida e link para WhatsApp. A relação pertence à empresa ativa; telefone e documento são únicos dentro da empresa.

## Etapa 4

Implementada a criação inicial de ordens de serviço vinculadas a um único cliente da empresa ativa. Cada OS recebe número único da empresa, começa com status aberto e registra sua criação no histórico.

O cadastro de cliente oferece abertura direta da OS já vinculada. Na OS, o cliente pode ser encontrado por escrita em nome, telefone, CPF ou CNPJ. Fotos privadas antes e depois podem ser anexadas à OS.

A listagem abre os detalhes da OS, com dados do cliente, fotos, transições de status e histórico. A migration `202612070001_change_service_order_status.sql` valida o vínculo com a empresa, protege contra alterações concorrentes de status e mantém a atualização e o histórico na mesma transação.

A migration de status foi aplicada ao projeto Connect All System no Supabase pelo editor SQL. Foram verificadas a execução da função por usuários autenticados, o bloqueio de acesso anônimo e de atualização direta, a leitura do histórico e a privacidade do bucket de fotos.

Na criação da OS, as fotos de antes e depois podem ser escolhidas no dispositivo ou capturadas pela câmera nativa em navegadores compatíveis.

O painel inicial exibe contagens de ordens abertas, em diagnóstico, em reparo e prontas para retirada, com atalhos para a lista filtrada. Na lista, a busca por número da OS, nome ou telefone pode ser combinada com o status.

Os detalhes da OS oferecem mensagem de status para WhatsApp e comprovante para impressão ou PDF. O comprovante mostra empresa, OS, cliente, abertura, status e problema informado. As observações internas, fotos e histórico ficam fora do comprovante.

As ordens também podem ser consultadas em um quadro por status. O quadro reaproveita busca e filtros, conta os resultados por etapa, apresenta as mais antigas primeiro e abre os detalhes da OS pelo cartão.

A lista e o quadro permitem ordenar as OS por antiguidade. O link de retorno dos detalhes restaura a visualização, a busca, o status e a ordenação da mesma empresa sem incluir o termo de busca na URL.

A abertura da OS permite registrar marca e modelo, acessórios entregues e testes de alimentação, tela/toque e carregamento. A migration de conferência foi aplicada no Supabase. As três colunas e as permissões de execução da função foram verificadas.
Os formulários de novo cliente e nova OS abrem em modais. O cadastro de cliente mantém o atalho para abrir uma OS com o cliente selecionado.

Os detalhes da OS permitem imprimir uma etiqueta de bancada com empresa, número da ordem e modelo do aparelho, quando informado. A lista e o quadro exibem o modelo e aceitam a busca por marca e modelo.

O tema claro e escuro usa tons neutros, com cor reservada a estados que pedem atenção. A navegação fixa no celular dá acesso direto a Painel, Clientes e Ordens. O painel mostra a contagem de OS aguardando aprovação e abre a fila filtrada.

## Acompanhamento da OS pelo cliente

Os detalhes da OS permitem gerar e copiar o link de acompanhamento, compartilhá-lo pelo WhatsApp e salvar uma previsão opcional de retirada. A consulta pública fica em `/acompanhar` e usa um token no fragmento da URL. A migration `202612080004_add_order_tracking.sql` foi aplicada no Supabase em 08/12/2026. Foram verificados o RLS, a privacidade da tabela, as permissões de consulta e gravação e o retorno vazio para um token inválido.

## Orçamento com aprovação online

Adicionada a publicação de orçamentos versionados nos detalhes da OS, com peças, mão de obra e opção de peça similar. O cliente responde em `/orcamento` pelo link compartilhado no WhatsApp. A equipe acompanha as respostas na OS. A migration `202612080005_add_order_quotes.sql` foi aplicada no Supabase em 08/12/2026. O banco confirmou o RLS, a privacidade da tabela, as permissões das funções públicas e de publicação e o retorno vazio para token inválido.

## Posição das notificações

Os alertas compartilhados aparecem empilhados no canto inferior esquerdo da tela. No celular, o painel mantém os avisos acima da navegação fixa. Os formulários em diálogo exibem os próprios alertas sobre o modal.

## Responsável e prazo de conclusão

Os detalhes da OS permitem definir o responsável e a data prevista de conclusão. A lista e o quadro exibem esses dados e oferecem filtros por responsável, sem responsável e atraso. A migration `202612080006_add_order_assignment.sql` foi aplicada ao Supabase em 08/12/2026. Foram confirmados os campos, o vínculo com a equipe da loja e o bloqueio de acesso anônimo e de atualização direta. A migration é compatível com bancos que ainda não receberam a coluna de suspensão de membros.

## Estoque de peças e compras

Adicionada a área Estoque para cadastro, saldo disponível, estoque baixo, movimentações e pedidos com várias peças. Os detalhes da OS permitem reservar, baixar, liberar e estornar peças conforme o perfil. A migration `202612080007_add_stock_and_purchases.sql` foi aplicada no Supabase em 08/12/2026. Foram confirmados o RLS das quatro tabelas, os bloqueios de acesso anônimo e escrita direta, as permissões de reserva e o gatilho de encerramento da OS. A página de estoque e compras carregou com a sessão autenticada.

## Pagamentos e saldo a receber

Os detalhes da OS exibem total, recebido, saldo pendente e histórico. A migration `202612080008_add_order_payments.sql` foi aplicada no Supabase em 08/12/2026 e a consulta funcionou na interface autenticada. Os testes no banco local cobriram sinal, duplicidade, parcelas, limite de saldo, orçamento aprovado, estorno, acesso entre lojas e recebimento após entrega.

## Aceite na entrada e na retirada

A seção Aceites do cliente permite emitir links e consultar confirmações por OS. A migration `202612080009_add_order_acceptances.sql` foi aplicada no Supabase em 08/12/2026. A seção carregou em uma OS no sistema autenticado. Os testes em banco local validaram isolamento por loja, preservação do checklist, resposta única, invalidação de link anterior de retirada e confirmação após a entrega.

## Retorno em garantia

A seção Retornos em garantia permite abrir uma nova OS e consultar o histórico das ordens vinculadas. A migration `202612080010_add_warranty_returns.sql` foi aplicada no Supabase em 09/12/2026. Foram confirmadas as permissões e as chaves estrangeiras. O teste local validou criação, reenvio, vínculo, histórico e isolamento por loja.

## Relatórios de operação

O painel oferece o atalho Relatórios de operação para consultar entregas, pontualidade, retornos em garantia e fila atual por técnico. A página exporta o resultado do período consultado em CSV. A migration `202612090001_add_operations_report.sql` foi aplicada no Supabase em 09/12/2026. As permissões foram verificadas em produção e os cálculos foram validados em banco local.

## Leitura da etiqueta na bancada

A etiqueta impressa inclui um QR code gerado na aplicação. Para uso no celular, o endereço do sistema usado na impressão precisa estar acessível pelo aparelho. O acesso à OS continua autenticado.

## Apresentação da fila de OS

A lista de ordens recebeu cabeçalho com chamada para nova OS, resumo responsivo de ordens em andamento, prontas, atrasadas e sem responsável, além de navegação horizontal nas filas em telas estreitas. Os indicadores são calculados com os dados já carregados e respeitam as regras existentes de prazo.

O formulário de nova OS agora abre na etapa de seleção do cliente, com busca, cartões de seleção, atalho para cadastro de cliente e botão de continuação. A etapa seguinte reúne problema relatado, conferência do aparelho, fotos e observações internas.

O fluxo foi ampliado com cadastro rápido de cliente (somente o nome obrigatório), seleção ou cadastro de aparelhos por cliente, registro do defeito e acessórios, checklist de entrada, fotos e laudo final opcional. O laudo pode ser revisado na tela de detalhes por proprietário, administrador ou técnico. A migration `202612150001_add_client_devices_and_optional_contacts.sql` cria o catálogo de aparelhos, associa os modelos já existentes nas OS, permite contatos opcionais e armazena o laudo final. Ela ainda precisa ser aplicada no Supabase.

Proprietários e administradores podem abrir a auditoria de OS, escolher períodos rápidos ou datas personalizadas, incluir todas as OS do período ou aplicar a seleção corrente da lista, agrupar por status e/ou responsável e exportar CSV ou imprimir/salvar em PDF. A consulta percorre as páginas do período e omite telefone, documento, observações internas e anexos.

## Ambientes das quatro unidades

Criada a seleção de unidade antes do login, com os ambientes Connect Paulista, Connect Indaiatuba, Connect Centro Monte Mor e Connect Hortolândia. A autenticação continua no Supabase Auth; o texto de identificação do provedor foi removido da tela. O login valida o vínculo do usuário com a unidade selecionada e bloqueia contas sem vínculo. A migration `202612150002_add_store_environment_selector.sql` foi aplicada ao projeto Connect All System. As duas empresas existentes foram reaproveitadas, preservando seus registros e vínculos; as duas novas unidades foram criadas. A tabela de seleção tem RLS habilitado e leitura pública limitada aos nomes e identificadores das unidades. A consulta confirmou as quatro unidades e o isolamento dos dados permanece baseado nas políticas RLS por vínculo de empresa.

A migration `202612150003_lock_company_creation_to_fixed_stores.sql` também foi aplicada: a criação de novas empresas fora das quatro unidades foi bloqueada pela API e a rota antiga de cadastro livre foi desativada. O acesso às lojas é concedido pelo fluxo de convite e vínculo da equipe.

## Administração central e convites por unidade

A conta `marcos1998souza@hotmail.com` foi cadastrada como administradora central protegida no banco. Ela pode cadastrar e editar lojas e convidar usuários com os perfis Proprietário, Administrador, Técnico e Atendente. Proprietários e administradores locais continuam podendo convidar apenas Técnicos e Atendentes; não podem promover usuários a Proprietário ou Administrador nem administrar outras lojas. A migration `202612150004_platform_admin_and_store_management.sql` foi aplicada no Supabase e a consulta confirmou a conta central e os quatro vínculos de proprietário existentes. A tela Gestão de lojas foi adicionada ao painel, com cadastro e edição das unidades. A tela Equipe passou a oferecer os perfis superiores exclusivamente à conta central. Os convites seguem vinculados a uma loja específica e a aceitação confere o e-mail autenticado.

## Identidade visual

Atualizada a marca Connect All System com logotipo vetorial em SVG no menu lateral, na tela de login e na seleção de unidades. Criado favicon SVG com o símbolo de smartphone, engrenagem e chave; o ícone anterior em PNG permanece como fallback.

## Validação Playwright do aceite

Incluído cenário Playwright para link público de aceite com token inválido, em desktop e celular; confirma mensagem de indisponibilidade e ausência do botão de confirmação.

Adicionado cenário Playwright com respostas simuladas para aceite válido de entrada: verifica os dados preservados, a exigência de nome e aceite expresso e a confirmação registrada após o envio. Passou em Chromium desktop e mobile.

Os testes unitários de rota foram atualizados para refletir a seleção obrigatória de unidade antes do login. Validação local: 13 testes unitários passaram; Playwright passou em desktop e mobile para os fluxos públicos. Os cenários autenticados dependem de credenciais E2E configuradas.

## Apresentação da lista de OS

Redesenhada a lista de ordens com indicadores em grade no celular, abas Todas/Em andamento/Lixeira, busca compacta com filtros avançados recolhidos e cartões com status acionável. A lista mostra até 50 ordens por página por padrão e preserva a página ao abrir e retornar dos detalhes. O quadro por status continua disponível em Filtros. Cenários Playwright com dados simulados validam a paginação, a aba de OS canceladas e a ausência de sobreposição/rolagem horizontal em Chromium desktop e mobile.

Ação de status movida para um menu no cartão, com as transições permitidas para o perfil da loja. Cancelamentos solicitam e enviam o motivo pelo fluxo transacional existente. Teste Playwright cobre a visibilidade das transições, a validação do motivo e os dados enviados para a função RPC, em Chromium desktop e mobile.

Corrigida a barra inferior para lojas com menu de Equipe e Gestão de lojas: seis atalhos agora cabem em uma única linha no celular, mantendo livre a área dos cartões. O teste móvel confirma a posição em linha dos seis itens.

O menu de mudança de status agora se posiciona dentro da área livre da tela e respeita a barra inferior fixa. O teste Playwright valida os limites visíveis do menu em telas móveis.

## Consistência da unidade ativa

Corrigida a inicialização concorrente dos vínculos da conta: o evento inicial do Supabase não dispara uma segunda carga durante a leitura aguardada pela inicialização. Leituras concorrentes posteriores são descartadas se obsoletas. O seletor “Unidade ativa” acompanha o vínculo efetivo via formulário reativo, e alterações entre abas sincronizam a unidade quando o vínculo está disponível. Playwright desktop confirma a correspondência entre seletor e cabeçalho ao trocar de Connect Hortolândia para Connect Indaiatuba e ao sincronizar a volta por armazenamento.

## Cores de status nos cartões de OS

Os cartões da lista agora destacam o status atual com uma borda lateral de 5 px e o mesmo tom no botão de alteração. Cada situação tem uma cor própria, incluindo aberta, diagnóstico, aguardando aprovação, em serviço, concluída, paga, entregue e cancelada. O cenário Playwright de cancelamento confirma os atributos e a espessura da borda.

## Identificação de versão e atualização do app

O submenu da navegação mostra a versão carregada (`1.0.3`) para facilitar a confirmação de atualização. A publicação usa arquivos com nomes hashados e o HTML revalida no Vercel (`max-age=0, must-revalidate`), então a implantação aponta o app para os novos arquivos e versões anteriores deixam de ser referenciadas. A limpeza física do cache HTTP já armazenado em cada navegador não pode ser acionada remotamente pelo app.

Quando o sistema detecta que o navegador carregou um build mais recente que o último usado, remove as entradas da Cache API da origem e reabre a rota com o identificador novo na URL. As respostas HTTP antigas continuam sob controle do navegador e do CDN; o app não tenta apagar cache HTTP privado do dispositivo.

## Scroll do modal e edição de cliente

A rolagem da abertura de OS fica confinada à etapa visível do modal; o documento de fundo fica bloqueado enquanto o diálogo estiver aberto. Clientes podem editar os próprios cadastros. A atualização usa a função `update_client`, que valida documento e atualiza os valores normalizados dentro da empresa. Migration `202612160005_add_secure_client_updates.sql` criada e precisa ser aplicada ao Supabase para habilitar a edição no ambiente publicado.

A edição de clientes cadastrados pelo usuário também está disponível na seleção do cliente durante a abertura da OS e na seção Cliente dos detalhes da OS, usando a mesma validação restrita.

O resumo superior da OS agora também exibe o atalho de edição junto ao nome do cliente, além do acesso já presente na seção Cliente.
