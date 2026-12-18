import { DOCUMENT } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Auth, companyRoleLabels, type CompanyRole } from '../../core/services/auth';
import {
  OrderPayments,
  paymentMethods,
  type ConfirmPaymentReceiptLeg,
  type ConfirmPaymentReceiptResult,
  type OrderPaymentsSnapshot,
  type PaymentKind,
  type PaymentMethod,
} from '../../core/services/order-payments';
import { OrderQuotes, quoteMoney } from '../../core/services/order-quotes';
import {
  ServiceOrders,
  type OrderIntakeMember,
  type ServiceOrderStatus,
} from '../../core/services/service-orders';
import {
  calculateLegFeeCents,
  calculateReceiptTotals,
  combineBrasiliaDateTime,
  formatCentsInput,
  nowBrasiliaTime,
  parseMoneyToCents,
  todayBrasiliaDate,
  type DiscountType,
  type PickupStatus,
} from '../../core/utils/payment-receipt';
import { AlertBanner, type AlertMessage } from '../../shared/alert-banner';
import { AlertStack, DialogAlerts } from '../../shared/alert-stack';
import {
  WarrantyPostPaymentFlow,
  type PostPaymentStage,
} from '../warranties/warranty-post-payment-flow';

export interface PaymentReceiptOrderContext {
  id: string;
  number: number;
  status: ServiceOrderStatus;
  deviceModel: string | null;
  clientName: string | null;
  fallbackSubtotalCents?: number | null;
}

interface PaymentLegRow {
  id: string;
  method: PaymentMethod;
  kind: PaymentKind;
  amount: string;
  feePercent: string;
}

@Component({
  selector: 'app-payment-receipt-dialog',
  imports: [AlertBanner, AlertStack, DialogAlerts, WarrantyPostPaymentFlow],
  styleUrl: './payment-receipt-dialog.scss',
  template: `
    <dialog
      #dialogEl
      appDialogAlerts
      class="receipt-dialog"
      aria-labelledby="receipt-dialog-title"
      (cancel)="saving() && $event.preventDefault()"
      (close)="handleNativeClose()"
    >
      @if (viewMode() === 'warranty' && order(); as currentOrder) {
        <app-warranty-post-payment-flow
          [company]="company()"
          [orderId]="currentOrder.id"
          [orderNumber]="currentOrder.number"
          [initialStage]="initialWarrantyStage()"
          (backToPayment)="returnToPaymentView()"
          (closeFlow)="close()"
        />
      } @else {
      <div class="receipt-shell">
        <header class="receipt-header">
          <div class="receipt-title-group">
            <span class="receipt-icon" aria-hidden="true">
              <i class="bi bi-wallet2"></i>
            </span>
            <h2 id="receipt-dialog-title">Confirmar recebimento</h2>
          </div>
          <button
            type="button"
            class="receipt-close"
            aria-label="Fechar recebimento"
            [disabled]="saving()"
            (click)="close()"
          >
            <i class="bi bi-x-lg" aria-hidden="true"></i>
          </button>
        </header>

        <div class="receipt-body">
          @if (order(); as currentOrder) {
            <div class="order-pill">
              <strong>{{ currentOrder.deviceModel || 'OS #' + formatNumber(currentOrder.number) }}</strong>
              @if (currentOrder.clientName) {
                <span>• {{ currentOrder.clientName }}</span>
              }
              <span>• #{{ formatNumber(currentOrder.number) }}</span>
            </div>
          }

          @if (notice(); as message) {
            <p class="inline-alert" [attr.data-tone]="message.tone" role="alert">
              <i class="bi bi-exclamation-circle-fill" aria-hidden="true"></i>
              <span>{{ message.text }}</span>
            </p>
            <app-alert-banner [tone]="message.tone" [message]="message.text" />
          }

          @if (loading()) {
            <p class="loading-state" role="status">Carregando dados de recebimento…</p>
          } @else if (loadFailed()) {
            <app-alert-banner message="Não foi possível carregar os pagamentos desta OS." />
            <button type="button" class="cancel-btn" (click)="reload()">Tentar novamente</button>
          } @else if (snapshot(); as data) {
            @if (hasPendingQuote()) {
              <app-alert-banner
                tone="warning"
                [message]="
                  requireSettlement()
                    ? 'Há um orçamento pendente. Responda ou encerre o orçamento antes de marcar a OS como paga.'
                    : 'Há um orçamento pendente. Você pode registrar um sinal, mas o status não avançará para Pago até o orçamento ser respondido.'
                "
              />
            }

            <div class="field-group">
              <label class="field-label" for="receipt-subtotal">Subtotal</label>
              @if (canEditSubtotal()) {
                <div class="input-box">
                  <i class="bi bi-calculator" aria-hidden="true"></i>
                  <input
                    id="receipt-subtotal"
                    type="number"
                    inputmode="decimal"
                    min="0"
                    max="50000000000"
                    step="0.01"
                    [value]="subtotalInput()"
                    (input)="onSubtotalInput($event)"
                    placeholder="0,00"
                  />
                </div>
                <p class="field-hint">Defina ou ajuste o subtotal combinado desta OS.</p>
              } @else {
                <div class="input-box readonly">
                  <i class="bi bi-calculator" aria-hidden="true"></i>
                  <span>{{ effectiveSubtotalCents() === null ? 'A definir' : money(effectiveSubtotalCents()!) }}</span>
                </div>
                @if (data.quote_revision !== null) {
                  <p class="field-hint">Subtotal do orçamento aprovado (versão {{ data.quote_revision }}).</p>
                } @else if (effectiveSubtotalCents() === null) {
                  <p class="field-hint">Apenas proprietário ou administrador pode definir o subtotal.</p>
                }
              }
            </div>

            @if (effectiveSubtotalCents() !== null) {
              <div class="field-group">
                <label class="field-label" for="receipt-discount">Desconto</label>
                <div class="input-box" [class.readonly]="!canManage()">
                  <span class="currency-prefix" aria-hidden="true">{{ discountType() === 'amount' ? 'R$' : '%' }}</span>
                  <input
                    id="receipt-discount"
                    type="number"
                    inputmode="decimal"
                    min="0"
                    [attr.max]="discountType() === 'percent' ? 100 : null"
                    step="0.01"
                    [disabled]="!canManage()"
                    [value]="discountInput()"
                    (input)="onDiscountInput($event)"
                    placeholder="0,00"
                  />
                  <button
                    type="button"
                    class="mode-toggle"
                    [disabled]="!canManage()"
                    [attr.aria-label]="discountType() === 'amount' ? 'Alternar desconto para porcentagem' : 'Alternar desconto para reais'"
                    (click)="toggleDiscountType()"
                  >
                    {{ discountType() === 'amount' ? 'R$' : '%' }}
                  </button>
                </div>
                <div class="discount-presets" role="group" aria-label="Atalhos de desconto percentual">
                  @for (preset of discountPresets; track preset) {
                    <button
                      type="button"
                      [disabled]="!canManage()"
                      [class.active]="discountType() === 'percent' && discountValueNumber() === preset"
                      (click)="applyPercentPreset(preset)"
                    >
                      {{ preset }}%
                    </button>
                  }
                </div>
                @if (!canManage()) {
                  <p class="field-hint">Apenas proprietário ou administrador pode aplicar desconto.</p>
                } @else if (calc().discountCents > 0) {
                  <p class="field-hint">Desconto aplicado: {{ money(calc().discountCents) }}.</p>
                }
              </div>
            }

            <div class="field-group">
              <span class="field-label">Valor total / Saldo da OS</span>
              <div class="input-box highlight-total">
                <span class="currency-prefix" aria-hidden="true">$</span>
                <span class="total-display">
                  {{ calc().balanceBeforeCents === null ? 'A definir' : money(calc().balanceBeforeCents!) }}
                </span>
              </div>
              @if (data.received > 0 && calc().netTotalCents !== null) {
                <p class="field-hint">
                  Total líquido {{ money(calc().netTotalCents!) }} · Já recebido {{ money(data.received) }}
                </p>
              }
            </div>

            <div class="field-group">
              <label class="field-label" for="receipt-date">Data</label>
              <div class="input-box">
                <i class="bi bi-calendar3" aria-hidden="true"></i>
                <input
                  id="receipt-date"
                  type="date"
                  max="9999-12-31"
                  [value]="receivedOn()"
                  (input)="receivedOn.set(inputValue($event))"
                />
              </div>
            </div>

            @if (calc().balanceBeforeCents === null || calc().balanceBeforeCents! > 0) {
              <section class="receipt-card" aria-labelledby="payment-methods-title">
                <div class="card-heading">
                  <span id="payment-methods-title" class="card-title">
                    <i class="bi bi-cash-stack" aria-hidden="true"></i> Forma de pagamento
                  </span>
                  <button
                    type="button"
                    class="add-method-btn"
                    [disabled]="legs().length >= 10 || saving()"
                    (click)="addLeg()"
                  >
                    <i class="bi bi-plus-lg" aria-hidden="true"></i> Adicionar
                  </button>
                </div>

                @for (leg of legs(); track leg.id; let index = $index) {
                  <div class="payment-leg">
                    <div class="payment-leg-top">
                      <span class="field-label">
                        {{ legs().length > 1 ? 'Parcela ' + (index + 1) : 'Método' }}
                      </span>
                      @if (legs().length > 1) {
                        <button
                          type="button"
                          class="remove-leg-btn"
                          (click)="removeLeg(leg.id)"
                        >
                          <i class="bi bi-trash" aria-hidden="true"></i> Remover
                        </button>
                      }
                    </div>

                    <div class="field-group">
                      <label class="field-label" [for]="'leg-method-' + leg.id">Método</label>
                      <div class="input-box">
                        <select
                          [id]="'leg-method-' + leg.id"
                          [value]="leg.method"
                          (change)="updateLeg(leg.id, { method: selectMethod($event) })"
                        >
                          @for (method of methods; track method) {
                            <option [value]="method">{{ methodLabels[method] }}</option>
                          }
                        </select>
                      </div>
                    </div>

                    @if (!requireSettlement()) {
                      <div class="field-group">
                        <label class="field-label" [for]="'leg-kind-' + leg.id">Tipo</label>
                        <div class="input-box">
                          <select
                            [id]="'leg-kind-' + leg.id"
                            [value]="leg.kind"
                            (change)="updateLeg(leg.id, { kind: selectKind($event) })"
                          >
                            <option value="payment">Pagamento</option>
                            <option value="deposit">Sinal</option>
                          </select>
                        </div>
                      </div>
                    }

                    <div class="leg-grid">
                      <div class="field-group">
                        <label class="field-label" [for]="'leg-amount-' + leg.id">Valor (R$)</label>
                        <div class="input-box">
                          <span class="currency-prefix" aria-hidden="true">$</span>
                          <input
                            [id]="'leg-amount-' + leg.id"
                            type="number"
                            inputmode="decimal"
                            min="0.01"
                            step="0.01"
                            [value]="leg.amount"
                            (input)="onLegAmountInput(leg.id, $event)"
                            placeholder="0,00"
                          />
                        </div>
                      </div>

                      <div class="field-group">
                        <label class="field-label" [for]="'leg-fee-' + leg.id">Taxa (%)</label>
                        <div class="input-box">
                          <span class="currency-prefix" aria-hidden="true">%</span>
                          <input
                            [id]="'leg-fee-' + leg.id"
                            type="number"
                            inputmode="decimal"
                            min="0"
                            max="100"
                            step="0.01"
                            [value]="leg.feePercent"
                            (input)="updateLeg(leg.id, { feePercent: inputValue($event) })"
                            placeholder="0"
                          />
                        </div>
                      </div>
                    </div>

                    @if (legFeeCents(leg) > 0) {
                      <p class="field-hint">
                        Taxa desta forma: {{ money(legFeeCents(leg)) }}
                        @if (passFeeToClient()) {
                          · Cobrado do cliente: {{ money(parseMoney(leg.amount) + legFeeCents(leg)) }}
                        }
                      </p>
                    }
                  </div>
                }

                <label class="switch-card">
                  <span class="switch-copy">
                    <strong>% Repassar taxas ao cliente</strong>
                    <small>
                      A loja absorve a taxa como despesa. Ative para acrescentar a taxa ao preço cobrado.
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    class="switch-input"
                    [checked]="passFeeToClient()"
                    (change)="passFeeToClient.set(checkboxValue($event))"
                  />
                </label>

                <div class="totals-summary">
                  @if (calc().totalToPayCents !== null) {
                    <div class="summary-row">
                      <span>Total a pagar</span>
                      <strong>{{ money(calc().totalToPayCents!) }}</strong>
                    </div>
                  }
                  <div class="summary-row received">
                    <span>Recebido agora</span>
                    <strong>{{ money(calc().chargedNowCents) }}</strong>
                  </div>
                  @if (calc().feesTotalCents > 0) {
                    <div class="summary-row subtle">
                      <span>{{ passFeeToClient() ? 'Taxas repassadas ao cliente' : 'Taxas absorvidas pela loja' }}</span>
                      <strong>{{ money(calc().feesTotalCents) }}</strong>
                    </div>
                    @if (!passFeeToClient()) {
                      <div class="summary-row subtle">
                        <span>Líquido para a loja</span>
                        <strong>{{ money(calc().storeNetNowCents) }}</strong>
                      </div>
                    }
                  }
                  @if (calc().remainingAfterCents !== null && calc().remainingAfterCents! > 0) {
                    <div class="summary-row subtle">
                      <span>Saldo restante após este lançamento</span>
                      <strong>{{ money(calc().remainingAfterCents!) }}</strong>
                    </div>
                  }
                </div>
              </section>
            } @else {
              <app-alert-banner
                tone="success"
                message="O saldo desta OS já está zerado. Confirme o responsável e a retirada para concluir."
              />
            }

            <section class="receipt-card" aria-labelledby="receipt-responsible-title">
              <div class="responsible-header">
                <span class="responsible-icon" aria-hidden="true">
                  <i class="bi bi-person-badge"></i>
                </span>
                <div class="responsible-copy">
                  <strong id="receipt-responsible-title">Responsável pela etapa</strong>
                  <p>Identifica quem acompanhou o recebimento nesta etapa.</p>
                </div>
              </div>
              <div class="field-group">
                <label class="field-label" for="receipt-responsible">Responsável pela etapa</label>
                <div class="input-box">
                  <select
                    id="receipt-responsible"
                    [value]="responsibleUserId()"
                    (change)="responsibleUserId.set(inputValue($event))"
                  >
                    @for (member of members(); track member.user_id) {
                      <option [value]="member.user_id">
                        {{ member.display_name }} · {{ roleLabel(member.role) }}
                      </option>
                    }
                  </select>
                </div>
              </div>
            </section>

            <details class="gift-details" [open]="giftDescription().trim().length > 0">
              <summary>
                <i class="bi bi-gift" aria-hidden="true"></i>
                <span>Brinde</span>
                <small>opcional</small>
              </summary>
              <div class="field-group">
                <label class="field-label" for="receipt-gift">Descrição do brinde</label>
                <div class="input-box">
                  <input
                    id="receipt-gift"
                    type="text"
                    maxlength="200"
                    [value]="giftDescription()"
                    (input)="giftDescription.set(inputValue($event))"
                    placeholder="Ex.: Película 3D ou capa protetora"
                  />
                </div>
              </div>
            </details>

            @if (willSettleOrder()) {
              <section class="receipt-card" aria-labelledby="receipt-pickup-title">
                <div class="card-heading">
                  <span id="receipt-pickup-title" class="card-title">
                    <i class="bi bi-box-seam" aria-hidden="true"></i> Retirada do aparelho
                  </span>
                </div>

                <div class="pickup-options" role="radiogroup" aria-labelledby="receipt-pickup-title">
                  <label class="pickup-option" [class.selected]="pickupStatus() === 'picked_up'">
                    <input
                      type="radio"
                      name="receipt-pickup"
                      value="picked_up"
                      [checked]="pickupStatus() === 'picked_up'"
                      (change)="pickupStatus.set('picked_up')"
                    />
                    <span>
                      <strong>Já retirou</strong>
                      <small>
                        O cliente levou o aparelho. Dá baixa automática nas peças reservadas e conclui como Entregue.
                      </small>
                    </span>
                  </label>

                  <label class="pickup-option" [class.selected]="pickupStatus() === 'pending'">
                    <input
                      type="radio"
                      name="receipt-pickup"
                      value="pending"
                      [checked]="pickupStatus() === 'pending'"
                      (change)="pickupStatus.set('pending')"
                    />
                    <span>
                      <strong>O cliente ainda não retirou</strong>
                      <small>
                        Mantém a OS como Pago. Registre depois na OS, em "Registrar retirada".
                      </small>
                    </span>
                  </label>
                </div>

                @if (pickupStatus() === 'picked_up') {
                  <div class="pickup-datetime">
                    <div class="field-group">
                      <label class="field-label" for="receipt-pickup-date">Data da retirada</label>
                      <div class="input-box">
                        <i class="bi bi-calendar3" aria-hidden="true"></i>
                        <input
                          id="receipt-pickup-date"
                          type="date"
                          max="9999-12-31"
                          [value]="pickupDate()"
                          (input)="pickupDate.set(inputValue($event))"
                        />
                      </div>
                    </div>

                    <div class="field-group">
                      <label class="field-label" for="receipt-pickup-time">Hora</label>
                      <div class="input-box">
                        <i class="bi bi-clock" aria-hidden="true"></i>
                        <input
                          id="receipt-pickup-time"
                          type="time"
                          [value]="pickupTime()"
                          (input)="pickupTime.set(inputValue($event))"
                        />
                      </div>
                    </div>
                  </div>
                }
              </section>
            }

            @if (validationMessage(); as warning) {
              <p class="inline-alert" data-tone="warning" role="status">
                <i class="bi bi-exclamation-triangle-fill" aria-hidden="true"></i>
                <span>{{ warning }}</span>
              </p>
            }
          }
        </div>

        <footer class="receipt-footer">
          @if (settledAfterConfirm()) {
            <button
              type="button"
              class="confirm-btn"
              (click)="viewMode.set('warranty')"
            >
              <i class="bi bi-shield-check" aria-hidden="true"></i>
              <span>Continuar para garantia</span>
            </button>
          } @else {
            <button
              type="button"
              class="confirm-btn"
              [disabled]="loading() || loadFailed() || saving() || !!validationMessage()"
              (click)="confirm()"
            >
              <i class="bi bi-check-circle" aria-hidden="true"></i>
              <span>{{ saving() ? 'Confirmando…' : 'Confirmar recebimento' }}</span>
            </button>
          }
          <button type="button" class="cancel-btn" [disabled]="saving()" (click)="close()">
            {{ settledAfterConfirm() ? 'Fechar' : 'Cancelar' }}
          </button>
        </footer>
      </div>
      }
      <app-alert-stack />
    </dialog>
  `,
})
export class PaymentReceiptDialog {
  private readonly auth = inject(Auth);
  private readonly document = inject(DOCUMENT);
  private readonly payments = inject(OrderPayments);
  private readonly quotes = inject(OrderQuotes);
  private readonly orders = inject(ServiceOrders);
  private readonly dialogEl = viewChild.required<ElementRef<HTMLDialogElement>>('dialogEl');
  private loadVersion = 0;
  private previousBodyOverflow: string | null = null;
  private activeAttempt: { signature: string; receiptId: string; legIds: string[] } | null = null;
  private userEditedLegs = false;
  private loadedOrderId: string | null = null;

  readonly company = input.required<string>();
  readonly order = input<PaymentReceiptOrderContext | null>(null);
  readonly open = input<boolean>(false);
  readonly canManage = input.required<boolean>();
  readonly requireSettlement = input<boolean>(false);
  readonly initialView = input<'payment' | 'warranty'>('payment');
  readonly initialWarrantyStage = input<PostPaymentStage>('checklist');

  readonly closed = output<void>();
  readonly confirmed = output<ConfirmPaymentReceiptResult>();

  readonly viewMode = signal<'payment' | 'warranty'>('payment');
  readonly settledAfterConfirm = signal(false);

  readonly loading = signal(false);
  readonly loadFailed = signal(false);
  readonly saving = signal(false);
  readonly notice = signal<AlertMessage | null>(null);
  readonly snapshot = signal<OrderPaymentsSnapshot | null>(null);
  readonly hasPendingQuote = signal(false);
  readonly members = signal<OrderIntakeMember[]>([]);

  readonly subtotalInput = signal('');
  readonly discountType = signal<DiscountType>('amount');
  readonly discountInput = signal('0');
  readonly receivedOn = signal(todayBrasiliaDate());
  readonly legs = signal<PaymentLegRow[]>([]);
  readonly passFeeToClient = signal(false);
  readonly responsibleUserId = signal('');
  readonly giftDescription = signal('');
  readonly pickupStatus = signal<PickupStatus>('picked_up');
  readonly pickupDate = signal(todayBrasiliaDate());
  readonly pickupTime = signal(nowBrasiliaTime());

  readonly discountPresets = [5, 10, 20, 30] as const;
  readonly methodLabels = paymentMethods;
  readonly methods = Object.keys(paymentMethods) as PaymentMethod[];
  readonly money = quoteMoney;
  readonly parseMoney = parseMoneyToCents;

  readonly canEditSubtotal = computed(() => {
    const data = this.snapshot();
    return this.canManage() && !!data && data.quote_revision === null;
  });

  readonly effectiveSubtotalCents = computed(() => {
    const data = this.snapshot();
    if (!data) return null;
    if (!this.canEditSubtotal()) return data.subtotal;
    const raw = this.subtotalInput().trim();
    if (!raw) return null;
    return parseMoneyToCents(raw);
  });

  readonly discountValueNumber = computed(() => {
    const raw = this.discountInput().trim().replace(',', '.');
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0;
  });

  readonly calc = computed(() =>
    calculateReceiptTotals({
      subtotalCents: this.effectiveSubtotalCents(),
      alreadyReceivedCents: this.snapshot()?.received ?? 0,
      discountType: this.discountType(),
      discountValue: this.discountValueNumber(),
      legs: this.legs().map((leg) => ({
        amountCents: parseMoneyToCents(leg.amount),
        feePercent: this.parsePercent(leg.feePercent),
      })),
      passFeeToClient: this.passFeeToClient(),
    }),
  );

  readonly willSettleOrder = computed(() => !this.hasPendingQuote() && this.calc().willSettle);

  readonly validationMessage = computed(() => {
    const data = this.snapshot();
    if (!data) return null;
    const result = this.calc();

    if (this.requireSettlement() && this.hasPendingQuote()) {
      return 'Responda ou encerre o orçamento pendente antes de marcar a OS como paga.';
    }
    if (result.discountExceedsSubtotal) {
      return this.discountType() === 'percent'
        ? 'O desconto percentual deve estar entre 0% e 100%.'
        : 'O desconto não pode ser maior que o subtotal da OS.';
    }
    if (result.discountBelowReceived) {
      return 'O desconto não pode deixar o total abaixo do valor já recebido.';
    }
    if (!this.receivedOn()) {
      return 'Informe a data do recebimento.';
    }
    if (!this.responsibleUserId()) {
      return 'Selecione o responsável pela etapa.';
    }
    if (result.exceedsBalance) {
      return 'A soma das formas de pagamento excede o saldo a receber.';
    }

    const needsPayments = result.balanceBeforeCents === null || result.balanceBeforeCents > 0;
    if (needsPayments) {
      const hasInvalidLeg = this.legs().some((leg) => {
        const cents = parseMoneyToCents(leg.amount);
        const fee = this.parsePercent(leg.feePercent);
        return cents <= 0 || fee < 0 || fee > 100;
      });
      if (!this.legs().length || hasInvalidLeg) {
        return 'Informe um valor válido em todas as formas de pagamento.';
      }
    }

    if (this.requireSettlement()) {
      if (result.netTotalCents === null) {
        return 'Defina o subtotal da OS antes de marcar como paga.';
      }
      if (!result.willSettle) {
        return 'O valor recebido precisa quitar o saldo restante da OS para marcar como paga.';
      }
    }

    if (this.willSettleOrder() && this.pickupStatus() === 'picked_up') {
      if (!this.pickupDate() || !this.pickupTime()) {
        return 'Informe a data e a hora da retirada do aparelho.';
      }
    }

    return null;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.restoreBodyScroll());

    effect(() => {
      const shouldOpen = this.open();
      const targetOrder = this.order();
      const company = this.company();
      const dialog = this.dialogEl().nativeElement;

      if (shouldOpen && targetOrder) {
        const wasClosed = !dialog.open;
        if (wasClosed) {
          this.lockBodyScroll();
          dialog.showModal();
        }
        if (wasClosed || this.loadedOrderId !== targetOrder.id) {
          this.loadedOrderId = targetOrder.id;
          this.settledAfterConfirm.set(false);
          this.viewMode.set(this.initialView());
          if (this.initialView() === 'payment') {
            void this.loadOrderData(company, targetOrder);
          }
        }
      } else {
        this.loadedOrderId = null;
        if (dialog.open) dialog.close();
      }
    });
  }

  reload(): void {
    const targetOrder = this.order();
    if (!targetOrder) return;
    void this.loadOrderData(this.company(), targetOrder);
  }

  close(): void {
    if (this.saving()) return;
    const dialog = this.dialogEl().nativeElement;
    if (dialog.open) dialog.close();
    else this.closed.emit();
  }

  handleNativeClose(): void {
    this.restoreBodyScroll();
    this.loadedOrderId = null;
    this.activeAttempt = null;
    this.settledAfterConfirm.set(false);
    this.viewMode.set('payment');
    this.notice.set(null);
    this.closed.emit();
  }

  returnToPaymentView(): void {
    this.viewMode.set('payment');
    const targetOrder = this.order();
    if (targetOrder) {
      void this.loadOrderData(this.company(), targetOrder);
    }
  }

  onSubtotalInput(event: Event): void {
    this.subtotalInput.set(this.inputValue(event));
    this.syncSingleLegWithBalance();
  }

  onDiscountInput(event: Event): void {
    this.discountInput.set(this.inputValue(event));
    this.syncSingleLegWithBalance();
  }

  toggleDiscountType(): void {
    if (!this.canManage()) return;
    this.discountType.update((current) => (current === 'amount' ? 'percent' : 'amount'));
    this.discountInput.set('0');
    this.syncSingleLegWithBalance();
  }

  applyPercentPreset(percent: number): void {
    if (!this.canManage()) return;
    this.discountType.set('percent');
    this.discountInput.set(String(percent));
    this.syncSingleLegWithBalance();
  }

  addLeg(): void {
    if (this.legs().length >= 10) return;
    const remaining = this.calc().remainingAfterCents;
    const defaultAmount = remaining && remaining > 0 ? formatCentsInput(remaining) : '';
    this.userEditedLegs = true;
    this.legs.update((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        method: 'pix',
        kind: 'payment',
        amount: defaultAmount,
        feePercent: '',
      },
    ]);
  }

  removeLeg(id: string): void {
    this.legs.update((current) => (current.length > 1 ? current.filter((item) => item.id !== id) : current));
  }

  onLegAmountInput(id: string, event: Event): void {
    this.userEditedLegs = true;
    this.updateLeg(id, { amount: this.inputValue(event) });
  }

  updateLeg(id: string, patch: Partial<PaymentLegRow>): void {
    this.legs.update((current) =>
      current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  legFeeCents(leg: PaymentLegRow): number {
    return calculateLegFeeCents(parseMoneyToCents(leg.amount), this.parsePercent(leg.feePercent));
  }

  async confirm(): Promise<void> {
    const targetOrder = this.order();
    const data = this.snapshot();
    if (!targetOrder || !data || this.saving() || this.loading() || this.validationMessage()) return;

    const needsPayments = this.calc().balanceBeforeCents === null || this.calc().balanceBeforeCents! > 0;
    const rawLegs = needsPayments ? this.legs() : [];
    const willSettle = this.willSettleOrder();
    const effectivePickup: PickupStatus = willSettle ? this.pickupStatus() : 'pending';
    const pickedUpAt =
      willSettle && effectivePickup === 'picked_up'
        ? combineBrasiliaDateTime(this.pickupDate(), this.pickupTime())
        : null;

    const payloadSignature = JSON.stringify({
      orderId: targetOrder.id,
      subtotal: this.canEditSubtotal() ? this.effectiveSubtotalCents() : null,
      discountType: this.discountType(),
      discountValue: this.discountValueNumber(),
      receivedOn: this.receivedOn(),
      passFee: this.passFeeToClient(),
      responsible: this.responsibleUserId(),
      gift: this.giftDescription().trim() || null,
      pickupStatus: effectivePickup,
      pickedUpAt,
      requireSettlement: this.requireSettlement(),
      legs: rawLegs.map((leg) => ({
        method: leg.method,
        kind: this.requireSettlement() ? 'payment' : leg.kind,
        cents: parseMoneyToCents(leg.amount),
        fee: this.parsePercent(leg.feePercent),
      })),
    });

    if (this.activeAttempt?.signature !== payloadSignature) {
      this.activeAttempt = {
        signature: payloadSignature,
        receiptId: crypto.randomUUID(),
        legIds: rawLegs.map(() => crypto.randomUUID()),
      };
    }

    const attempt = this.activeAttempt;
    const paymentLegs: ConfirmPaymentReceiptLeg[] = rawLegs.map((leg, index) => ({
      id: attempt.legIds[index] ?? crypto.randomUUID(),
      method: leg.method,
      kind: this.requireSettlement() ? 'payment' : leg.kind,
      cents: parseMoneyToCents(leg.amount),
      fee_percent: this.parsePercent(leg.feePercent),
    }));

    this.saving.set(true);
    this.notice.set(null);
    try {
      const result = await this.payments.confirmReceipt({
        company: this.company(),
        order_ref: targetOrder.id,
        receipt_ref: attempt.receiptId,
        target_agreed_total: this.canEditSubtotal() ? this.effectiveSubtotalCents() : null,
        target_discount_type: this.discountType(),
        target_discount_value: this.discountValueNumber(),
        target_received_on: this.receivedOn(),
        target_pass_fee_to_client: this.passFeeToClient(),
        target_responsible_user_id: this.responsibleUserId(),
        target_gift_description: this.giftDescription().trim() || null,
        target_pickup_status: effectivePickup,
        target_picked_up_at: pickedUpAt,
        target_require_settlement: this.requireSettlement(),
        target_payments: paymentLegs,
      });

      this.activeAttempt = null;
      this.confirmed.emit(result);
      if (result.balance === 0 && (result.status === 'pago' || result.status === 'entregue')) {
        this.settledAfterConfirm.set(true);
        this.viewMode.set('warranty');
      } else {
        const dialog = this.dialogEl().nativeElement;
        if (dialog.open) dialog.close();
      }
    } catch (error) {
      this.notice.set({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível confirmar o recebimento.',
      });
    } finally {
      this.saving.set(false);
    }
  }

  formatNumber(number: number): string {
    return String(number).padStart(5, '0');
  }

  roleLabel(role: CompanyRole): string {
    return companyRoleLabels[role] ?? role;
  }

  inputValue(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  checkboxValue(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  selectMethod(event: Event): PaymentMethod {
    return (event.target as HTMLSelectElement).value as PaymentMethod;
  }

  selectKind(event: Event): PaymentKind {
    return (event.target as HTMLSelectElement).value as PaymentKind;
  }

  private parsePercent(raw: string): number {
    const normalized = raw.trim().replace(',', '.');
    if (!normalized) return 0;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : -1;
  }

  private syncSingleLegWithBalance(): void {
    if (this.userEditedLegs) return;
    const balance = this.calc().balanceBeforeCents;
    if (balance === null) return;
    if (balance === 0) {
      this.legs.set([]);
      return;
    }
    const current = this.legs();
    if (current.length <= 1) {
      this.legs.set([
        {
          id: current[0]?.id ?? crypto.randomUUID(),
          method: current[0]?.method ?? 'pix',
          kind: current[0]?.kind ?? 'payment',
          amount: formatCentsInput(balance),
          feePercent: current[0]?.feePercent ?? '',
        },
      ]);
    }
  }

  private async loadOrderData(
    company: string,
    targetOrder: PaymentReceiptOrderContext,
  ): Promise<void> {
    const orderId = targetOrder.id;
    const version = ++this.loadVersion;
    this.loading.set(true);
    this.loadFailed.set(false);
    this.notice.set(null);
    this.activeAttempt = null;
    this.userEditedLegs = false;

    try {
      const [snapshot, quotes, members] = await Promise.all([
        this.payments.read(company, orderId),
        this.quotes.list(company, orderId),
        this.orders.listIntakeMembers(company),
      ]);
      if (version !== this.loadVersion) return;

      this.snapshot.set(snapshot);
      this.hasPendingQuote.set(quotes.some((quote) => quote.state === 'pending'));
      this.members.set(members);

      const initialSubtotal =
        snapshot.subtotal ??
        (snapshot.quote_revision === null && this.canManage()
          ? (targetOrder.fallbackSubtotalCents ?? null)
          : null);
      this.subtotalInput.set(initialSubtotal !== null ? formatCentsInput(initialSubtotal) : '');
      this.discountType.set(snapshot.discount_type ?? 'amount');
      this.discountInput.set(
        snapshot.discount_cents > 0 ? String(snapshot.discount_value) : '0',
      );
      this.receivedOn.set(todayBrasiliaDate());
      this.passFeeToClient.set(snapshot.latest_receipt?.pass_fee_to_client ?? false);
      this.giftDescription.set(snapshot.latest_receipt?.gift_description ?? '');
      this.pickupDate.set(todayBrasiliaDate());
      this.pickupTime.set(nowBrasiliaTime());
      this.pickupStatus.set('picked_up');

      const currentUserId = this.auth.user()?.id;
      const defaultResponsible =
        members.find((member) => member.user_id === currentUserId)?.user_id ??
        members[0]?.user_id ??
        '';
      this.responsibleUserId.set(defaultResponsible);

      const netTotal =
        snapshot.total ??
        (initialSubtotal !== null ? Math.max(0, initialSubtotal - snapshot.discount_cents) : null);
      const remaining = netTotal === null ? null : Math.max(0, netTotal - snapshot.received);
      if (remaining === 0) {
        this.legs.set([]);
      } else {
        this.legs.set([
          {
            id: crypto.randomUUID(),
            method: 'pix',
            kind: remaining === null ? 'deposit' : 'payment',
            amount: remaining !== null ? formatCentsInput(remaining) : '',
            feePercent: '',
          },
        ]);
      }
    } catch {
      if (version === this.loadVersion) this.loadFailed.set(true);
    } finally {
      if (version === this.loadVersion) this.loading.set(false);
    }
  }

  private lockBodyScroll(): void {
    const body = this.document.body;
    if (this.previousBodyOverflow === null) {
      this.previousBodyOverflow = body.style.overflow;
      body.style.overflow = 'hidden';
    }
  }

  private restoreBodyScroll(): void {
    if (this.previousBodyOverflow !== null) {
      this.document.body.style.overflow = this.previousBodyOverflow;
      this.previousBodyOverflow = null;
    }
  }
}
