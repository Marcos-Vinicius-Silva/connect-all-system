# Histórico de alterações

## Correção da listagem/filtros rápidos de OS e exclusão permanente para administração central

- Corrigido `public.create_service_order` para gravar `'em_diagnostico'` (Em Análise) na abertura de novas OS e migradas as OS existentes com status `'aberta'` (como as OS recentes da unidade Connect Indaiatuba).
- Sincronizados `visibleOrders`, `statusCounts`, `quickStatusTotal`, `boardColumns` e `countByStatus` (Painel) para mapear status legados para **Em Análise**, refletir busca/filtros ativos nos contadores dos chips rápidos e pesquisar também pelo defeito relatado.
- Adicionado o RPC `public.delete_service_order_permanently` e o botão **Excluir OS permanentemente** (com confirmação) na listagem, ações rápidas e detalhe da OS, restrito exclusivamente à conta administradora central (`is_platform_admin`).

## Design System Connect Precision — Etapa 3 (Telas Operacionais e Budgets de CSS)

- Padronizados cabeçalhos (`.ui-page-header`), tabelas (`.ui-table-wrap`), estados vazios e botões em **Visão geral**, **Ordens de serviço**, **Clientes**, **Estoque de peças**, **Equipe**, **Relatórios de operação** e **Gestão de lojas**.
- Redesenhado o cabeçalho hero do **Detalhe da OS** com faixa superior na cor do status, grade de metadados, navegação por seções em *segmented control* (`.ui-segmented`) e ação financeira **Confirmar recebimento** em `--money`.
- Otimizados os arquivos `.scss` dos componentes com tokens semânticos (Light/Dark) e primitivos compartilhados para eliminar os avisos de budget de `4.00 kB` no `ng build`.

## Design System Connect Precision — Etapa 2 (Shell, Seleção de Unidade e Login)

- Modernizado o `Shell` (`shell.ts`, `shell.scss`) com sidebar Deep Navy (`#0f172a`), indicador lateral Ciano no item ativo, topbar translúcida com pílula de **Unidade ativa** em destaque e barra de navegação inferior mobile refinada.
- Redesenhada a seleção de loja `/lojas` (`store-selection.ts`, `store-selection.scss`) com cabeçalho Navy para contraste total do `brand-logo.svg` em Light/Dark mode, cartões interativos por unidade e seletor de tema.
- Redesenhado o `/login` (`login.ts`, `login.scss`) com identidade institucional Deep Navy & Cobalt/Cyan, layout responsivo mobile-first / split-screen desktop e alternância de tema.

## Design System Connect Precision — Etapa 1 (Tokens e Primitivos)

- Atualizada a paleta global em `src/styles/_tokens.scss` para **Precision Cobalt & Cyan**, alinhada ao logotipo oficial, com suporte completo a Light e Dark mode, tokens semânticos e cores canônicas dos 8 status da OS.
- Adicionado `src/styles/_primitives.scss` com componentes base (`.ui-card`, `.ui-page-header`, `.ui-btn`, `.ui-badge`), foco acessível, mapeamento global `[data-status]` e números tabulares (`tabular-nums`) para valores monetários, códigos de OS e indicadores.
- Corrigidas superfícies transparentes de `.card` no detalhe da OS e padronizados banners de alerta e `theme-color` (`#0f172a`).

## Sequência pós-pagamento de garantia (Checklist de saída, Impressão A4/Térmica e WhatsApp)

- Adicionado o componente `WarrantyPostPaymentFlow` integrado ao modal **Confirmar recebimento**, abrindo automaticamente após quitar a OS (e disponível em **Imprimir garantia** nos detalhes de OS pagas/entregues).
- Implementada a etapa **Realizar checklist de saída** com contadores, itens por categoria configuráveis pela loja, coleta de assinatura de saída em SVG e upload de fotos da entrega no bucket `service-order-photos`.
- Implementada a etapa **Imprimir Garantia** com vigência padrão de 90 dias editável, **Padrão A4**, **Recibo Térmico (80mm/58mm)** e **Enviar pelo WhatsApp** (com link de acompanhamento, PDF com opção de fotos, link público de garantia e prévia da mensagem).
- Aplicada no Supabase (`jcmsfcoztjsdsukfnihz`) a migration `202612180001_add_exit_checklist_and_warranty_flow.sql` liberando garantia também para status **Pago** e criando `company_exit_checklist_items`, `service_order_exit_checklists` e RPCs seguros.

## Filtro rápido por status na lista de OS

- Substituídas as abas superiores `Todas / Em andamento / Lixeira` pela barra de chips de filtro rápido por status com contadores e cores consistentes.
- Mantido o filtro de filas (incluindo `Em andamento` e `Lixeira`) no painel `Filtros`, sincronizado com o contador de filtros ativos e com a paginação.

## Fluxo unificado de recebimento e status Pago (Fase 1)

- Documentada a regra unificada das 3 fases em `docs/proposals/PROPOSTA_FLUXO_PAGAMENTO_PAGO.md` e atualizada em `docs/BUSINESS_RULES.md`.
- Removida a aba `Financeiro` do detalhe da OS, mantendo o orçamento online na aba `Reparo` e centralizando o pagamento pelo modal unificado **Confirmar recebimento** (no seletor de status **Pago**, no resumo do detalhe e nas ações rápidas).
- Criado o modal unificado **Confirmar recebimento** (`PaymentReceiptDialog`) com pilha de alertas e feedback inline visível, subtotal, desconto em `R$` ou `%` (atalhos `5%`, `10%`, `20%`, `30%`, restrito a proprietário/administrador), data, múltiplas formas de pagamento, taxa percentual com repasse opcional ao cliente, responsável pela etapa, brinde opcional e retirada do aparelho.
- Aplicada no Supabase (`jcmsfcoztjsdsukfnihz`) a migration `202612170002_unified_payment_receipt_flow.sql` com `order_payment_discounts`, `order_payment_receipts`, colunas de taxa/valor cobrado em `order_payments`, `picked_up_at` em `service_orders` e o RPC idempotente `confirm_order_payment_receipt` (com baixa automática das peças reservadas quando marcado *Já retirou*).
- Adicionados testes unitários em `payment-receipt.spec.ts` e cenários Playwright desktop/mobile para recebimento pelo status **Pago** na lista e no detalhe da OS.

## Valor da OS no cartão

- O cartão da lista e o quadro por status exibem o total da OS no canto superior direito, em reais.
- O valor vem do saldo financeiro da loja no Supabase (orçamento aprovado ou total combinado). Se essa consulta ainda não estiver publicada, a lista usa a soma dos itens gravados na OS.
- Migration `202612170001_list_service_order_totals.sql` libera a consulta apenas para membros da empresa.

## Prévia do WhatsApp e controles de status

- Adicionadas metatags Open Graph com imagem PNG do ícone para prévias de links compartilhados.
- O seletor de status no detalhe da OS agora usa o mesmo botão e menu colorido da listagem.
- Menus de status e diálogos fecham ao clicar fora; versão local atualizada para 1.0.8.
- Adicionados testes Playwright para prévia de links, fechamento ao clicar fora e troca de status no detalhe. Publicado em produção em https://connect-all-system.vercel.app/.

## Status fixos da OS (local)

- Padronizados os seis títulos Em Análise, Aguardando Peça, Em Serviço, Concluído, Pago e Interrompido na lista, filtros, cartões, detalhe, indicadores e acompanhamento público.
- Todas as seis opções podem ser selecionadas a qualquer momento, inclusive para reabrir uma OS Entregue ou Cancelada, preservando os eventos anteriores.
- Pago exige total definido, saldo zerado e nenhum orçamento pendente; a regra também é validada no banco.
- Adicionadas as migrations de status, aplicadas ao Supabase Connect All System. Versão 1.0.8 publicada em produção.

## Edição de clientes pelo proprietário

- Proprietários podem editar todos os clientes da própria loja na lista e nos fluxos de OS.
- Incluída validação no banco para permitir a atualização por RPC, preservando o limite da empresa e a regra atual para quem cadastrou o cliente.
- Adicionado cenário Playwright para edição de cliente de outro membro.
- Corrigida a rolagem da etapa de edição de cliente para manter todos os campos acima dos botões do rodapé.

## Status e layout da abertura de OS

- Corrigidos os cartões de cliente que empilhavam avatar e dados e cortavam a lista no modal móvel.
- Atualizados os rótulos para Em serviço e Concluído; adicionado Pago com habilitação condicionada ao saldo zerado.
- Adicionado o filtro Pago na lista e atualizados fila de retirada, previsão e indicadores.
- Estorno ou aumento do total retorna uma OS paga para Concluído.

## Etapas adicionais na abertura da OS

- Adicionadas seleção de serviços do catálogo da loja, peças do estoque e peças avulsas com fornecedor opcional.
- Adicionados sinal opcional, pessoa que recebeu o aparelho e executor do reparo.
- Itens, total, recebimento inicial e reserva de estoque são gravados de forma transacional.
- Ajustado o modal de OS para ocupar 100% da tela no celular em todas as etapas.

## Segurança do dispositivo na abertura da OS

- Adicionada etapa opcional para senha ou desenho de desbloqueio ao abrir uma OS.
- Credenciais isoladas no Supabase Vault, com consulta por perfil e exclusão automática ao encerrar ou excluir a OS.
- Incluída migration e cenários Playwright para a etapa de senha e para o desenho.

## Fundação

- Criação da aplicação Connect All System com Angular e SCSS.
- Adição do painel inicial, do login visual e do layout administrativo.
- Configuração de temas, SDK Supabase, ESLint, Prettier e testes de rotas.

## Etapa 2

- Implementação de login real, sessão persistida e logout pelo Supabase.
- Proteção das rotas administrativas e seleção da empresa ativa pelo usuário.
- Criação da migration de empresas, perfis, vínculos, RLS e criação segura da empresa inicial.
- Fluxo de cadastro da primeira empresa para usuários autenticados sem vínculo.
- Migration corretiva dos privilégios das tabelas para o role autenticado e recarga do cache do PostgREST.

## Etapa 3

- Cadastro rápido de clientes com nome, telefone e e-mail opcional.
- Busca por nome ou telefone e link direto para WhatsApp.
- Migration de clientes com isolamento por empresa, RLS e duplicidade de telefone por empresa.
- CPF ou CNPJ com máscara, validação algorítmica e documento único por empresa.

## Etapa 4

- Criação de ordens de serviço vinculadas a um cliente da empresa ativa.
- Numeração única por empresa, status inicial aberto e histórico de criação.
- Migration com contadores, RLS e vínculo composto entre empresa e cliente.
- Cadastro de cliente com abertura direta da OS vinculada.
- Busca escrita de cliente por nome, telefone, CPF ou CNPJ.
- Fotos antes/depois em bucket privado e registro vinculado à OS.

- Adicionada tela de detalhes da ordem de serviço, com mudança de status e histórico auditável.
- Aplicada e verificada no Supabase a migration de status da ordem de serviço.
- Adicionadas opções de escolher imagem ou tirar foto na criação da OS.
- Adicionados indicadores de ordens no painel, atalhos por status e busca combinada na listagem de OS.
- Adicionados mensagem de status para WhatsApp e comprovante imprimível nos detalhes da OS.
- Adicionado quadro responsivo de ordens por status, com contagem por etapa e acesso aos detalhes.
- Adicionados ordenação por antiguidade e retorno à consulta anterior dos detalhes da OS.
- Adicionada conferência opcional do aparelho na abertura da OS.
- Movidos os formulários de novo cliente e nova OS para modais. Migration de conferência aplicada no Supabase.
- Adicionadas etiqueta de bancada e busca de OS pelo aparelho.
- Atualizados o tema neutro, a navegação para celular e o atalho para OS aguardando aprovação.

## Acompanhamento da OS pelo cliente

- Adicionada consulta pública do status da OS e da previsão opcional de retirada, com link próprio para compartilhamento pelo WhatsApp.
- Adicionada migration com token por OS, controle de acesso por loja e retorno público limitado à loja, ao número da OS, ao status e à previsão.
- Migration de acompanhamento aplicada no Supabase em 08/12/2026, com validação das permissões e do retorno para token inválido.

## Orçamento com aprovação online

- Orçamento da OS com itens em BRL, alternativa de peça similar, consulta pública com token e compartilhamento pelo WhatsApp.
- Histórico de revisões e registro de aprovação ou recusa, com escolhas e total aprovado calculado no banco.
- Migration de orçamentos aplicada no Supabase em 08/12/2026, com validação das permissões e do retorno para token inválido.

## Posição das notificações

- Alertas do sistema agora aparecem no canto inferior esquerdo, inclusive nos formulários em diálogo.

## Responsável e prazo de conclusão

- Adicionados responsável, prazo interno de conclusão e filtros de fila por responsável e atraso.
- Criada migration com vínculo do responsável à própria loja, validação de permissões e proteção contra sobrescrita de alterações concorrentes.
- Migration de responsável e prazo aplicada ao Supabase em 08/12/2026, com validação do vínculo com a loja e das permissões.

## Estoque de peças e compras

- Cadastro de peças com saldo físico, reservado e disponível, nível mínimo e filtro de estoque baixo.
- Pedidos de fornecedor com vários itens, previsão de chegada e registro de recebimento ou cancelamento.
- Reservas por OS e movimentações transacionais de ajuste, baixa, liberação e estorno.
- Migration de estoque e compras aplicada ao Supabase em 08/12/2026, com validação das permissões, do gatilho da OS e da abertura da página de estoque.

## Pagamentos e saldo a receber

- Adicionados sinal, pagamentos parciais, saldo pendente e histórico de recebimentos e estornos por OS.
- Migration aplicada ao Supabase em 08/12/2026 com leitura conferida na interface.

## Aceite na entrada e na retirada

- Adicionados links independentes de aceite de entrada e retirada, com confirmação por nome e data.
- Migration aplicada no Supabase em 08/12/2026 e leitura conferida na tela de detalhes da OS.

## Retorno em garantia

- Adicionada a abertura de OS de retorno com vínculo à original e consulta aos históricos das ordens.
- Migration aplicada no Supabase em 09/12/2026 com validação das permissões e dos vínculos.

## Relatórios de operação

- Adicionada consulta por período com indicadores de entrega, garantia e fila técnica, com exportação em CSV.
- Migration de relatórios aplicada ao Supabase em 09/12/2026.

## Leitura da etiqueta na bancada

- Adicionado QR code à etiqueta de bancada com abertura da OS após login.

## Apresentação da fila de OS

- Atualizado o cabeçalho da lista de ordens com descrição da tela e atalho destacado para nova OS.
- Incluído resumo responsivo de ordens em andamento, prontas para retirada, atrasadas e sem responsável.
- Melhorada a navegação horizontal pelas filas em telas pequenas.
- Reorganizado o cadastro de OS em uma etapa inicial de seleção de cliente e uma etapa de dados do atendimento, com navegação para frente e para trás.
- Adicionada auditoria de OS por período, escopo da listagem e agrupamento por status/responsável, com exportação CSV e impressão para PDF restrita a proprietários e administradores.
- Ampliado o fluxo de abertura da OS com cadastro rápido de cliente e aparelhos vinculados, conferência física, fotos e laudo final editável.
- Tornados opcionais telefone, documento e e-mail no cadastro; migration criada para aparelhos, vínculo com OS e laudo final (pendente de aplicação no Supabase).

## Ambientes das unidades

- Adicionada a tela de seleção das quatro unidades antes do login.
- Renomeadas as duas empresas existentes para Connect Paulista e Connect Indaiatuba, preservando os dados e os vínculos.
- Criadas Connect Centro Monte Mor e Connect Hortolândia como empresas independentes.
- Login agora exige que a conta possua vínculo com a unidade escolhida; o Supabase Auth continua como provedor, sem exibir sua identificação na tela.
- Migration aplicada no projeto Connect All System e consulta de verificação confirmou as quatro unidades.

- Bloqueada a criação de novas empresas fora das quatro unidades provisionadas; novos acessos devem ser concedidos por convite da equipe.

## Administração central e controle de perfis

- Criada a permissão de administração central vinculada à conta `marcos1998souza@hotmail.com` no banco, sem confiar em metadados editáveis pelo usuário.
- Adicionada a tela Gestão de lojas para cadastrar e editar unidades.
- Restrita a criação de lojas e a edição dos dados comerciais à conta central.
- Restrita a atribuição dos perfis Proprietário e Administrador à conta central.
- Proprietários e administradores locais podem convidar somente Técnicos e Atendentes da própria loja.
- Convites para Proprietário também passaram a ser aceitos de forma controlada, sempre conferindo o e-mail da conta autenticada.
- Migration `202612150004_platform_admin_and_store_management.sql` aplicada e verificada no Supabase.

## Identidade visual

- Adicionado logotipo vetorial Connect All System às telas de acesso e navegação.
- Substituído o ícone principal do navegador por favicon SVG, mantendo PNG como fallback.

## Validação automatizada

- Adicionado cenário Playwright para a rota pública de aceite com token inválido, cobrindo desktop e celular.
- Adicionado cenário Playwright de confirmação de aceite de entrada com respostas simuladas, cobrindo desktop e celular.
- Atualizados testes de rota para o fluxo atual de seleção de unidade; suíte unitária passou com 13 testes.

## Lista de ordens de serviço

- Reorganizados filtros, abas e cartões da lista de OS para celular, com paginação de 50 registros e acesso ao quadro dentro dos filtros avançados.
- Adicionados testes Playwright de paginação, filtro de canceladas e responsividade com dados simulados.
- Adicionado menu de status no cartão com transições válidas por perfil e confirmação de cancelamento com motivo.
- Ajustada a navegação móvel para seis atalhos sem quebra de linha nem sobreposição do conteúdo.
- Corrigida a posição do menu de status para caber no espaço livre acima ou abaixo do botão.

## Unidade ativa

- Eliminada a corrida de carregamento que podia deixar a sessão sem unidade ativa durante a inicialização.
- Seletor de unidade sincronizado com a associação ativa e com atualizações feitas em outras abas.
- Teste Playwright cobre as duas unidades simuladas, a troca e a sincronização entre abas.

## Cartões de OS

- Adicionadas cores por status ao botão de mudança e à borda lateral espessa de cada cartão.
- O teste Playwright do fluxo de alteração verifica a cor aplicada ao status e os 5 px da borda.

## Versão e atualização

- Mostrada a versão 1.0.5 no submenu inferior da navegação.
- A publicação no Vercel fornece novo HTML e novos nomes hashados; o HTML revalida a versão antes de ser reutilizado.

## Modal de OS e edição de clientes

- Bloqueada a rolagem de fundo enquanto um modal está aberto e contido o gesto de scroll na etapa do modal de nova OS.
- Adicionada edição de clientes criados pela conta atual, nas listas móvel e desktop.
- Criada a migration `202612160005_add_secure_client_updates.sql` para validar e salvar os dados normalizados com acesso restrito ao autor.
- Disponibilizada a edição do cliente também na seleção inicial e nos detalhes da OS.
- Adicionado atalho de edição do cliente no resumo superior dos detalhes da OS.
