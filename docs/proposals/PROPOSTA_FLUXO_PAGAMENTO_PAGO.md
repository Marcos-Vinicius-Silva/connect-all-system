# Proposta aprovada: fluxo unificado de recebimento e status Pago

**Estado:** aprovada pelo usuário em 17/12/2026 para implementação em 3 fases.

## Objetivo

Unificar a regra de recebimento de pagamentos e a transição para o status **Pago** em todos os pontos de entrada do sistema:

1. Seletor de status (**Pago**) na listagem de OS.
2. Seletor de status (**Pago**) no detalhe da OS.
3. Painel de pagamentos (**Financeiro** no detalhe da OS e **Ações da OS → Pagamentos** na listagem).

Os três pontos acionam o mesmo fluxo **Confirmar recebimento** e a mesma transação no banco de dados.

## Decisões aprovadas

1. **Retirada do aparelho e estoque:**
   - **Já retirou:** após quitar o saldo, registra a data/hora da retirada, dá **baixa automática** nas peças ainda reservadas no estoque para a OS e conclui o status da OS como **Entregue** (acionando também a remoção automática da credencial de desbloqueio).
   - **O cliente ainda não retirou:** mantém o status da OS como **Pago**, aguardando retirada posterior em "Registrar retirada".
2. **Desconto e taxas:**
   - Permite desconto em **R$** ou **%** (com atalhos rápidos de `5%`, `10%`, `20%` e `30%`), inclusive sobre **orçamento aprovado**, preservando o valor original aprovado no orçamento e calculando o total líquido (`subtotal - desconto`).
   - Apenas **Proprietário** e **Administrador** podem aplicar ou alterar descontos (e definir o total combinado quando não houver orçamento aprovado). **Atendente** pode registrar recebimentos, formas de pagamento, taxas e retirada, sem conceder desconto.
   - Permite dividir o recebimento em múltiplas formas de pagamento na mesma operação, cada parcela com `% Taxa` opcional e opção global **Repassar taxas ao cliente** (desligada = loja absorve como despesa; ligada = taxa somada ao valor cobrado do cliente, quitando o principal da OS).
3. **Caixa (Fluxo de Caixa):**
   - O aviso de caixa aberto fica omitido enquanto o módulo de abertura/fechamento de caixa não existir. A tabela de recibos inclui referência opcional (`cash_register_id`) pronta para integração na etapa de Fluxo de Caixa.
4. **Entrega em 3 fases:**
   - **Fase 1 (em implementação):** Modal unificado **Confirmar recebimento** (subtotal, desconto, saldo, data, múltiplas formas de pagamento, taxas e repasse, responsável pela etapa, brinde opcional, retirada com baixa automática de estoque) + gatilho único no status **Pago** e no painel de pagamentos.
   - **Fase 2 (próxima etapa):** Checklist de saída configurável por categoria, assinatura técnica salva por membro, assinatura do cliente/checklist de saída e fotos da entrega.
   - **Fase 3 (etapa final):** Emissão de garantia a partir de **Pago**/**Entregue**, impressão Padrão A4 e Recibo Térmico (80mm/58mm), geração de PDF da OS (com opção de fotos) e modal unificado **Enviar via WhatsApp**.

## Regras detalhadas da Fase 1

- **Orçamento pendente:** continua bloqueando a marcação como **Pago** ou **Entregue** até ser respondido ou encerrado.
- **Total indefinido:** proprietário e administrador podem informar o subtotal diretamente no modal de recebimento quando não houver orçamento aprovado; atendentes ainda podem registrar sinal pelo painel de pagamentos, mas não podem marcar **Pago** sem total definido.
- **Pagamento parcial vs. quitação:**
  - Pelo seletor de status (**Pago**), o modal exige quitação integral do saldo líquido restante (ou confirmação direta quando o saldo já está zerado).
  - Pelo painel de pagamentos (**Financeiro** / **Ações rápidas**), o usuário pode registrar sinal/pagamento parcial ou quitar o saldo total; quando o recebimento zera o saldo (sem orçamento pendente), o status avança automaticamente para **Pago** (ou **Entregue** se marcado *Já retirou*).
- **Idempotência e atomicidade:** cada confirmação usa um identificador único (`receipt_ref`) para evitar duplicidade em reenvios e grava desconto, parcelas, recibo, baixa de estoque e histórico de status na mesma transação no banco.
- **Estorno e alteração de total:** preservam a regra atual — estornar um pagamento ou aumentar o total de uma OS com status **Pago** reabre o status automaticamente para **Concluído**.
