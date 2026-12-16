# Proposta para aprovação: status fixos da OS

**Estado:** aprovada pelo usuário e implementada localmente em 16/12/2026. As migrations estão apenas no repositório; não foram aplicadas ao Supabase remoto.

## Objetivo

Manter as mesmas seis opções e os mesmos títulos em todos os lugares onde a equipe consulta ou altera o andamento da OS. A lista segue a ordem da referência enviada:

1. **Em Análise**
2. **Aguardando Peça**
3. **Em Serviço**
4. **Concluído**
5. **Pago**
6. **Interrompido**

Os títulos acima são fixos: interface, filtros, cartões, histórico, relatórios e acompanhamento não devem exibir variações como “Em reparo”, “Pronta” ou “Aguardando aprovação”. Identificadores internos do banco podem ser diferentes dos títulos apresentados.

## Significado proposto

| Título fixo | Regra de uso |
| --- | --- |
| **Em Análise** | Estado inicial da OS e estado usado enquanto a equipe avalia o aparelho, aguarda decisão do cliente ou precisa retomar o diagnóstico. |
| **Aguardando Peça** | A equipe identificou a necessidade de uma peça e aguarda sua disponibilidade. Não representa compra ou reserva automaticamente. |
| **Em Serviço** | O reparo está em execução. |
| **Concluído** | O reparo terminou e a OS aguarda pagamento, se houver saldo, e/ou retirada. |
| **Pago** | O saldo calculado da OS está zerado. A OS ainda pode aguardar retirada; pagamento não significa entrega. |
| **Interrompido** | O atendimento foi pausado temporariamente, mas a OS continua aberta. Não equivale a cancelamento nem a entrega. |

## Transições propostas

Qualquer uma das seis opções pode ser escolhida a qualquer momento, sem depender do status atual. A regra também vale quando a OS está **Entregue** ou **Cancelada**: selecionar uma das seis opções reabre a OS e registra a transição no histórico. Não há estados operacionais terminais.

| Status atual | Próximos status permitidos |
| --- | --- |
| Em Análise | Em Análise, Aguardando Peça, Em Serviço, Concluído, Pago*, Interrompido |
| Aguardando Peça | Em Análise, Aguardando Peça, Em Serviço, Concluído, Pago*, Interrompido |
| Em Serviço | Em Análise, Aguardando Peça, Em Serviço, Concluído, Pago*, Interrompido |
| Concluído | Em Análise, Aguardando Peça, Em Serviço, Concluído, Pago*, Interrompido |
| Pago | Em Análise, Aguardando Peça, Em Serviço, Concluído, Pago*, Interrompido |
| Interrompido | Em Análise, Aguardando Peça, Em Serviço, Concluído, Pago*, Interrompido |
| Entregue ou Cancelada | Em Análise, Aguardando Peça, Em Serviço, Concluído, Pago*, Interrompido |

As seis opções ficam sempre visíveis e habilitadas no seletor, mesmo quando uma delas já é o status atual; selecionar o status atual não gera uma nova alteração. As permissões do perfil continuam valendo: a regra remove bloqueios baseados na sequência de status, mas não concede a todos os perfis as mesmas permissões.

\* **Pago** só pode ser selecionado quando o total da OS estiver definido, o saldo for exatamente zero e não houver orçamento pendente. Estorno ou aumento do total retorna automaticamente a OS para **Concluído**, independentemente do status anterior.

**Entregue** e **Cancelada** continuam como ações de encerramento fora das seis opções do seletor. Cancelar exige motivo; entregar mantém as validações atuais de retirada e peças/reservas. A equipe pode reabrir a OS depois por qualquer uma das seis opções. A reabertura não desfaz pagamentos, entrega, estornos ou eventos já registrados: toda a sequência permanece no histórico. Credenciais de desbloqueio apagadas ao entregar/cancelar não podem ser restauradas; se necessário, uma nova credencial terá de ser registrada.

**Interrompido** continua sendo uma pausa operacional, não um bloqueio de transição: a OS pode sair dele para qualquer um dos outros status. A observação é registrada no histórico, mas a possibilidade de mudar de status não depende de preencher uma observação. Interromper não altera pagamentos, estoque nem prazo; o prazo continua sendo avaliado pelas regras atuais.

## Permissões propostas

- **Proprietário e administrador:** podem realizar todas as transições válidas, cancelar e entregar conforme as validações existentes.
- **Técnico:** pode mover a OS entre Em Análise, Aguardando Peça, Em Serviço, Concluído e Interrompido; não pode marcar Pago, cancelar ou entregar.
- **Atendente:** pode marcar Pago somente com saldo zero e registrar a entrega de uma OS Concluída ou Paga, conforme as validações atuais. Não pode mudar os estados de diagnóstico ou reparo.
- O banco valida perfil, empresa, estado de origem e saldo. A interface não é a única barreira de permissão.

## Compatibilidade com as OS existentes

Na implementação, os estados operacionais atuais seriam apresentados pelos títulos novos, sem apagar eventos do histórico:

- Aberta, Em diagnóstico e Aguardando aprovação → **Em Análise**.
- Em reparo → **Em Serviço**.
- Pronta → **Concluído**.
- Pago permanece **Pago**.
- Aguardando Peça e Interrompido passam a ser estados operacionais próprios.
- Entregue e Cancelada continuam como encerramentos e não aparecem entre as seis opções do seletor.

Os registros antigos do histórico permanecem preservados; a interface apresenta o título fixo correspondente. Os novos eventos são registrados com o estado canônico aprovado.

## Apresentação e filtros

- O seletor sempre lista os seis títulos, na ordem definida nesta proposta.
- Os seis status têm filtros próprios na lista de OS. “Todas” e “Lixeira” são controles da lista, não status.
- Cartões, detalhes, filtros, indicadores, relatórios, histórico e links públicos usam os mesmos títulos.
- Cada status tem cor própria e consistente no botão de status e na borda do cartão.
- Quando a escolha estiver bloqueada por transição, perfil ou saldo, ela continua visível, mas desabilitada com o motivo.

## Aprovação

O usuário aprovou que qualquer um dos seis status possa ser escolhido em qualquer momento, inclusive após Entregue ou Cancelada, mantendo pagamentos e histórico existentes. Também aprovou que Pago só seja permitido com total definido, saldo zero e sem orçamento pendente. Esta regra foi incorporada a `docs/BUSINESS_RULES.md`.
