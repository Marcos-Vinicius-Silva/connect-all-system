# Regras de negócio

O briefing fornecido na abertura do projeto é a fonte de verdade. Esta página registra as regras transversais e remete ao roadmap para a sequência de entregas.

- Cada empresa mantém registros próprios. Usuários acessam seus dados por vínculo e permissão, com validação também no banco.
- Clientes podem ter vários aparelhos. O nome é obrigatório; telefone, documento e e-mail podem ser completados depois. Quem cadastrou o cliente pode editar seus dados; o proprietário pode editar qualquer cliente da própria empresa. A edição preserva validação e unicidade de telefone/documento. Evite duplicidades de aparelho por cliente. A senha ou o desenho de desbloqueio podem ser informados opcionalmente na abertura da OS, armazenados criptografados no Supabase Vault e consultados apenas pelo proprietário/administrador ou pelo técnico que criou ou recebeu a OS. Não inclua a credencial em observações, laudos ou logs. Apague-a automaticamente quando a OS for entregue, cancelada ou excluída.
- A OS tem numeração única por empresa. Mudanças válidas de status registram responsável, data, status anterior, novo status e observações.
- A abertura da OS registra serviços do catálogo da loja, peças do estoque ou peças avulsas com valores e fornecedor opcional. As linhas e o total são preservados na OS; peças do estoque são reservadas na mesma transação. A equipe registra quem recebeu o aparelho e pode definir o executor do reparo. Proprietários, administradores e atendentes podem registrar um sinal no momento da abertura, limitado ao total informado.
- Orçamentos vinculam-se à OS. Aprovação gera uma versão preservada. Alterações posteriores exigem revisão rastreável.
- Acompanhamento público usa token seguro e apresenta apenas os campos autorizados. A comunicação inicial usa links wa.me.
- Estoque usa transações para entradas, saídas, reservas, ajustes, baixas e estornos.
- O financeiro suporta pagamentos parciais, controle de duplicidade e histórico de estornos.
- Garantias respeitam a legislação (padrão de 90 dias a partir do pagamento ou entrega, com termos editáveis), podem ser emitidas assim que a OS estiver **Pago** ou **Entregue**, incluem sequência pós-pagamento de checklist de saída configurável por categoria, assinatura de saída opcional, fotos da entrega opcionais, impressão **Padrão A4**, **Recibo Térmico (80mm/58mm)** e compartilhamento via WhatsApp, além de vincular retornos à OS original.
- Documentos e anexos contêm apenas informações necessárias ao atendimento.

A matriz de permissões, as transições válidas e os critérios de desconto serão detalhados antes da implementação dos respectivos módulos.

## Transições da ordem de serviço

Os status operacionais fixos são **Em Análise**, **Aguardando Peça**, **Em Serviço**, **Concluído**, **Pago** e **Interrompido**, nesta ordem. A qualquer momento, qualquer um dos seis pode ser escolhido, inclusive quando a OS estiver Entregue ou Cancelada. Reabrir não remove pagamentos, estornos, entrega, cancelamento ou eventos do histórico. Selecionar o status atual não cria um evento novo.

Aberta, Em diagnóstico e Aguardando aprovação são exibidos como **Em Análise**. Em reparo é exibido como **Em Serviço** e Pronta como **Concluído**. Entregue e Cancelada permanecem ações de encerramento separadas do seletor operacional; cancelamento exige motivo. O histórico preserva os valores gravados anteriormente.

**Pago** pode ser acionado por proprietário, administrador ou atendente sempre que não houver orçamento pendente. Ao escolher **Pago** na listagem ou no detalhe, abre o fluxo unificado **Confirmar recebimento** (o mesmo usado na seção Financeiro e nas ações rápidas). A OS só passa para **Pago** com total definido, saldo líquido exatamente zero e sem orçamento pendente, validado também no banco. Se na confirmação for indicado que o cliente **já retirou** o aparelho, o sistema registra data/hora de retirada, dá baixa automática nas peças reservadas no estoque e encerra a OS como **Entregue**; se **ainda não retirou**, mantém o status **Pago** aguardando retirada. Estornos e aumento do total seguem reabrindo uma OS **Pago** para **Concluído**.

As permissões de perfil permanecem aplicáveis: proprietário e administrador podem definir os seis status; gerente pode definir todos exceto Pago; atendente pode definir Pago quando elegível e registrar entrega conforme as validações vigentes. Cancelar continua restrito a proprietário e administrador. A exclusão permanente de uma OS (incluindo pagamentos, histórico, segredo de desbloqueio no Vault, anexos e recomposição de peças reservadas/baixadas no estoque) é exclusiva da conta administradora central (`platform_admins`). A entrega continua sujeita às validações vigentes de retirada e estoque. Cada mudança registra responsável, data, status anterior, novo status e observações na mesma transação.

Os seis títulos devem ser usados de modo consistente na lista, filtros, cartões, detalhe, histórico, indicadores, relatórios e acompanhamento público. As migrations correspondentes devem ser aplicadas ao banco antes de disponibilizar a funcionalidade em ambiente publicado.

“Em serviço” e “Concluído” são os rótulos de “Em reparo” e “Pronta” já existentes. “Pago” só pode ser definido por proprietário, administrador ou atendente quando o total conhecido estiver totalmente recebido. A OS paga continua aguardando a retirada; estorno ou aumento do total reabre o status como Concluído.

O cadastro da OS pode registrar o defeito informado, a conferência de acessórios e testes na entrada, fotos e um laudo final opcional. Proprietários, administradores e técnicos podem revisar o laudo na OS. A OS referencia um aparelho cadastrado para o mesmo cliente e loja.

## Perfis de acesso por loja

| Perfil        | Movimentação de OS                               | Gestão da equipe                                  |
| ------------- | ------------------------------------------------ | ------------------------------------------------- |
| Proprietário  | Todas as transições válidas                      | Administra administradores, técnicos e atendentes |
| Administrador | Todas as transições válidas                      | Administra técnicos e atendentes                  |
| Técnico       | Diagnóstico, aprovação pendente, reparo e pronta | —                                                 |
| Atendente     | Registra a entrega de uma OS pronta              | —                                                 |

Todos os perfis ativos podem consultar clientes e ordens da própria loja. A suspensão bloqueia o acesso àquela loja. O primeiro usuário que cadastra uma loja torna-se proprietário. Convites são de uso único, vinculados a um e-mail confirmado e válidos por sete dias.

## Acompanhamento da OS pelo cliente

Qualquer membro ativo da loja pode gerar o link de uma OS em andamento e definir, alterar ou limpar a data estimada de retirada. Atualizar a data mantém o mesmo link. A consulta pública por token mostra a loja, o número, o status atual e a previsão quando aplicável. Para OS entregues ou canceladas, um link já emitido continua exibindo o status final.

## Orçamento com aprovação online

Proprietários, administradores e técnicos podem publicar orçamentos para OS em andamento. Atendentes podem consultar as versões e compartilhar o link. Cada item registra descrição, quantidade e preço unitário em centavos. Uma peça pode incluir um segundo preço unitário para a opção similar. O cliente escolhe a opção por item e aprova ou recusa a versão pelo link. A aprovação registra as escolhas, o total calculado no banco e a data da resposta.

Uma nova publicação cria uma revisão e substitui links ainda pendentes. Versões respondidas preservam os itens e a resposta. Uma OS entregue ou cancelada encerra a possibilidade de responder. A equipe controla o status operacional da OS pelas transições já previstas.

## Responsável e prazo de conclusão

Proprietários e administradores podem definir ou limpar o responsável e o prazo de uma OS em andamento. Podem assumir a ordem proprietários, administradores e técnicos ativos da loja. Uma atribuição existente continua visível quando o responsável fica indisponível. Os membros ativos da loja podem consultar os dados e filtrar a fila.

A previsão de conclusão é interna e usa uma data. Uma ordem está em atraso a partir do dia seguinte ao prazo, no horário de Brasília, enquanto o reparo ainda estiver em aberto. OS prontas, entregues e canceladas ficam fora do filtro de atraso. A previsão de retirada segue o fluxo de acompanhamento do cliente.

## Estoque, reservas e compras

Membros ativos consultam o estoque da própria loja. Proprietários e administradores cadastram e ajustam peças, registram pedidos e recebem ou cancelam compras. Técnicos também podem reservar, baixar e liberar peças de uma OS em andamento. O estorno de uma baixa cabe a proprietários e administradores.

O saldo disponível é o saldo físico menos as reservas. A peça fica com estoque baixo quando o disponível é igual ou inferior ao mínimo. Ajustes exigem motivo e preservam as reservas. O recebimento dá entrada em todos os itens do pedido uma única vez. O cancelamento da OS libera suas reservas abertas. A entrega exige que cada reserva seja baixada ou liberada.

## Pagamentos e saldo a receber

Proprietários, administradores e atendentes registram e consultam sinais e pagamentos da própria loja pelo fluxo unificado **Confirmar recebimento** (tanto na seção Financeiro quanto ao mudar o status para **Pago**). Proprietários e administradores definem o valor combinado se ainda não houver orçamento aprovado, podem aplicar desconto em R$ ou % (inclusive sobre orçamento aprovado, preservando o valor original do orçamento) e podem registrar estornos com motivo. O orçamento aprovado mais recente determina o subtotal; o total líquido da OS é o subtotal menos o desconto aplicado. A OS aceita sinal antes da definição do total e recebimentos após a entrega. Uma OS cancelada só permite consulta e estorno.

O registro usa centavos, suporta múltiplas formas de pagamento na mesma operação com taxa percentual opcional e repasse configurável ao cliente (quando desligado, a loja absorve a taxa; quando ligado, a taxa é somada ao valor cobrado sem alterar o saldo principal da OS), registra responsável pela etapa, data de recebimento e brinde opcional, bloqueia duplicidade no reenvio da mesma operação e impede um novo pagamento acima do saldo conhecido. Quando o recebimento zera o saldo da OS sem orçamento pendente, atualiza automaticamente o status para **Pago** ou, quando marcada a retirada imediata, dá baixa automática nas peças reservadas do estoque e conclui como **Entregue**. Estornos preservam o lançamento original e retiram seu valor do recebido. Se uma revisão aprovada reduzir o total abaixo do recebido, a diferença aparece como valor recebido a maior.

## Aceite na entrada e na retirada

A equipe gera links independentes nos detalhes da OS. O aceite de entrada preserva os dados do modelo, dos acessórios e dos testes exibidos quando o link foi emitido. A confirmação de retirada é habilitada após a OS ficar pronta e pode ser registrada após a entrega. Se o reparo reabrir, o link pendente fica indisponível e uma nova etapa pronta permite emitir outro. A confirmação exige nome informado e aceite expresso, com data registrada pelo banco. A consulta pública apresenta somente os dados do termo e o horário da confirmação.

## Retorno em garantia

Membros ativos da loja podem abrir um retorno a partir da OS original entregue. A nova OS recebe numeração própria e reaproveita o cliente e o modelo do aparelho. O problema relatado é informado novamente para registrar o novo atendimento. As ordens vinculadas exibem seus históricos de status na seção de retornos.

## Relatórios de operação

Proprietários e administradores consultam e exportam indicadores da própria loja por período, com datas inclusivas no horário de Brasília. O tempo médio em horas corridas considera as entregas do período. A pontualidade considera apenas as entregas com prazo registrado. Retornos são contabilizados pela abertura da OS de retorno. A fila agrupa pelo responsável atual as OS abertas no período que continuam ativas no momento da consulta.

## Auditoria de ordens de serviço

Proprietários e administradores podem gerar auditorias das OS da própria loja por data de entrada, com período inclusivo no horário de Brasília. O escopo completo ignora os filtros da listagem; o escopo da tela aplica a fila, a busca e os filtros atuais. O documento pode ser separado por status e responsável e exportado em CSV ou impresso/salvo como PDF. A auditoria inclui número, entrada, cliente, aparelho, status, responsável, prazo e problema informado; não inclui telefone, documento, observações internas ou anexos.

## Leitura da etiqueta na bancada

A etiqueta de bancada inclui um QR code que aponta para a OS e identifica sua loja. A leitura pelo celular usa a mesma autenticação da aplicação. O destino da OS é preservado durante o login. A troca para a loja da etiqueta só ocorre quando o usuário possui vínculo com ela.

