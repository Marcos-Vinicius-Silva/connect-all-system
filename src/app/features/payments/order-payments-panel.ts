import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  OrderPayments,
  paymentMethods,
  type ConfirmPaymentReceiptResult,
  type OrderPaymentsSnapshot,
  type PaymentMethod,
} from '../../core/services/order-payments';
import { quoteMoney } from '../../core/services/order-quotes';
import { AlertBanner, type AlertMessage } from '../../shared/alert-banner';
import {
  PaymentReceiptDialog,
  type PaymentReceiptOrderContext,
} from './payment-receipt-dialog';

@Component({
  selector: 'app-order-payments',
  imports: [AlertBanner, DatePipe, PaymentReceiptDialog, ReactiveFormsModule],
  styleUrl: './order-payments.scss',
  template: `
    <section class="payments-panel" aria-labelledby="order-payments-title">
      <h2 id="order-payments-title">Pagamentos da OS</h2>
      @if (notice(); as message) {
        <app-alert-banner [tone]="message.tone" [message]="message.text" />
      }
      @if (loading()) {
        <p role="status">Carregando pagamentos.</p>
      } @else if (snapshot(); as data) {
        <dl class="payment-summary">
          @if (data.discount_cents > 0 && data.subtotal !== null) {
            <div>
              <dt>Subtotal</dt>
              <dd>{{ money(data.subtotal) }}</dd>
            </div>
            <div>
              <dt>Desconto</dt>
              <dd>-{{ money(data.discount_cents) }}</dd>
            </div>
          }
          <div>
            <dt>Total da OS</dt>
            <dd>{{ data.total === null ? 'A definir' : money(data.total) }}</dd>
          </div>
          <div>
            <dt>Recebido</dt>
            <dd>{{ money(data.received) }}</dd>
          </div>
          <div>
            <dt>Saldo a receber</dt>
            <dd>{{ data.total === null ? 'A definir' : money(balance()) }}</dd>
          </div>
          @if (credit()) {
            <div>
              <dt>Recebido a maior</dt>
              <dd>{{ money(credit()) }}</dd>
            </div>
          }
        </dl>
        @if (data.quote_revision !== null) {
          <p class="payment-meta">Total base da versão {{ data.quote_revision }} do orçamento aprovado.</p>
        }
        @if (data.latest_receipt; as receipt) {
          <p class="payment-meta">
            Último recebimento acompanhado por <strong>{{ receipt.responsible_name }}</strong>
            @if (receipt.gift_description) {
              · Brinde: {{ receipt.gift_description }}
            }
            @if (receipt.picked_up_at) {
              · Retirado em {{ receipt.picked_up_at | date: 'dd/MM/yyyy HH:mm' }}
            }
          </p>
        }

        <div class="payment-actions">
          @if (!cancelled()) {
            <button
              type="button"
              class="primary"
              [disabled]="saving()"
              (click)="openReceiptDialog()"
            >
              <i class="bi bi-wallet2" aria-hidden="true"></i>
              {{ balance() === 0 && data.total !== null ? 'Confirmar recebimento / retirada' : 'Confirmar recebimento' }}
            </button>
          }
          <button type="button" (click)="load()" [disabled]="saving()">Atualizar pagamentos</button>
        </div>

        @if (manage() && !cancelled() && data.quote_revision === null) {
          <form [formGroup]="totalForm" (ngSubmit)="saveTotal()">
            <label
              >Subtotal combinado (R$)
              <input type="number" min="0" step="0.01" formControlName="total" required />
            </label>
            <button type="submit" [disabled]="totalForm.invalid || totalForm.pristine || saving()">
              Salvar subtotal
            </button>
          </form>
        }

        <h3>Histórico de recebimentos</h3>
        @for (payment of data.payments; track payment.id) {
          <article>
            <p>
              <strong>{{ money(payment.cents) }}</strong> ·
              {{ payment.kind === 'deposit' ? 'Sinal' : 'Pagamento' }} ·
              {{ methodLabels[payment.method] }}
            </p>
            @if ((payment.fee_cents ?? 0) > 0) {
              <p class="payment-meta">
                Taxa {{ payment.fee_percent }}% ({{ money(payment.fee_cents ?? 0) }}) ·
                @if (payment.pass_fee_to_client) {
                  Repassada ao cliente · Cobrado {{ money(payment.charged_cents ?? payment.cents) }}
                } @else {
                  Absorvida pela loja
                }
              </p>
            }
            <p>{{ payment.received_at | date: 'dd/MM/yyyy HH:mm' }}</p>
            @if (payment.reversed_at) {
              <p>
                Estornado em {{ payment.reversed_at | date: 'dd/MM/yyyy HH:mm' }} ·
                {{ payment.reversal_reason }}
              </p>
            } @else if (manage()) {
              @if (reversing() === payment.id) {
                <form [formGroup]="reverseForm" (ngSubmit)="reverse()">
                  <label
                    >Motivo do estorno <input formControlName="reason" maxlength="200" required
                  /></label>
                  <div class="payment-actions">
                    <button type="submit" [disabled]="reverseForm.invalid || saving()">
                      Confirmar estorno no sistema
                    </button>
                    <button type="button" (click)="reversing.set(null)" [disabled]="saving()">
                      Voltar
                    </button>
                  </div>
                </form>
              } @else {
                <button type="button" (click)="startReversal(payment.id)" [disabled]="saving()">
                  Registrar estorno
                </button>
              }
            }
          </article>
        } @empty {
          <p>Nenhum recebimento registrado.</p>
        }
      } @else {
        <app-alert-banner message="Não foi possível consultar os pagamentos da OS." />
        <button type="button" (click)="load()">Tentar novamente</button>
      }

      <app-payment-receipt-dialog
        [company]="company()"
        [order]="effectiveOrderContext()"
        [open]="receiptOpen()"
        [canManage]="manage()"
        [requireSettlement]="false"
        (closed)="receiptOpen.set(false)"
        (confirmed)="onReceiptConfirmed($event)"
      />
    </section>
  `,
})
export class OrderPaymentsPanel {
  private readonly service = inject(OrderPayments);
  private readonly fb = inject(FormBuilder).nonNullable;
  private request = 0;

  readonly company = input.required<string>();
  readonly order = input.required<string>();
  readonly manage = input.required<boolean>();
  readonly cancelled = input.required<boolean>();
  readonly orderContext = input<PaymentReceiptOrderContext | null>(null);
  readonly receiptConfirmed = output<ConfirmPaymentReceiptResult>();

  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly notice = signal<AlertMessage | null>(null);
  readonly snapshot = signal<OrderPaymentsSnapshot | null>(null);
  readonly reversing = signal<string | null>(null);
  readonly receiptOpen = signal(false);
  readonly money = quoteMoney;
  readonly methodLabels = paymentMethods;
  readonly methods = Object.keys(paymentMethods) as PaymentMethod[];
  readonly effectiveOrderContext = computed<PaymentReceiptOrderContext>(() => {
    const provided = this.orderContext();
    if (provided) return provided;
    return {
      id: this.order(),
      number: 0,
      status: this.cancelled() ? 'cancelada' : 'em_diagnostico',
      deviceModel: null,
      clientName: null,
    };
  });
  private readonly difference = computed(() => {
    const data = this.snapshot();
    return data?.total == null ? 0 : data.total - data.received;
  });
  readonly balance = computed(() => Math.max(0, this.difference()));
  readonly credit = computed(() => Math.max(0, -this.difference()));
  private readonly moneyValidators = [
    Validators.required,
    Validators.pattern(/^\d+(?:\.\d{1,2})?$/),
    Validators.max(50000000000),
  ];
  readonly totalForm = this.fb.group({
    total: [0, [Validators.min(0), ...this.moneyValidators]],
  });
  readonly reverseForm = this.fb.group({
    reason: ['', [Validators.required, Validators.maxLength(200), Validators.pattern(/\S/)]],
  });

  constructor() {
    effect(() => {
      this.notice.set(null);
      this.reversing.set(null);
      this.receiptOpen.set(false);
      void this.load();
    });
  }

  async load(): Promise<void> {
    const company = this.company();
    const order = this.order();
    const request = ++this.request;
    this.loading.set(true);
    try {
      const data = await this.service.read(company, order);
      if (request !== this.request) return;
      this.snapshot.set(data);
      this.totalForm.reset({ total: (data.subtotal ?? data.total ?? 0) / 100 });
    } catch {
      if (request === this.request) this.snapshot.set(null);
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  openReceiptDialog(): void {
    if (this.cancelled() || this.saving() || this.loading()) return;
    this.notice.set(null);
    this.receiptOpen.set(true);
  }

  async onReceiptConfirmed(result: ConfirmPaymentReceiptResult): Promise<void> {
    this.receiptOpen.set(false);
    const text =
      result.status === 'entregue'
        ? result.consumed_reservations > 0
          ? `Recebimento confirmado, ${result.consumed_reservations} peça(s) baixada(s) do estoque e OS marcada como entregue.`
          : 'Recebimento confirmado e OS marcada como entregue.'
        : result.status === 'pago'
          ? 'Recebimento confirmado e OS marcada como paga.'
          : 'Recebimento registrado.';
    this.notice.set({ text, tone: 'success' });
    await this.load();
    this.receiptConfirmed.emit(result);
  }

  saveTotal(): void {
    if (!this.manage() || this.cancelled() || this.totalForm.invalid || this.totalForm.pristine)
      return;
    const cents = Math.round(this.totalForm.controls.total.value * 100);
    void this.commit(
      (company, order) => this.service.setTotal(company, order, cents),
      'Subtotal atualizado.',
    );
  }

  startReversal(id: string): void {
    this.reverseForm.reset();
    this.reversing.set(id);
  }

  reverse(): void {
    const id = this.reversing();
    if (!this.manage() || !id || this.reverseForm.invalid) return;
    const reason = this.reverseForm.controls.reason.value;
    void this.commit(
      (company, order) => this.service.reverse(company, order, id, reason),
      'Estorno registrado.',
      () => this.reversing.set(null),
    );
  }

  private async commit(
    operation: (company: string, order: string) => Promise<void>,
    success: string,
    onSuccess?: () => void,
  ): Promise<void> {
    if (this.saving() || this.loading()) return;
    const request = this.request;
    this.saving.set(true);
    this.notice.set(null);
    try {
      await operation(this.company(), this.order());
      if (request !== this.request) return;
      onSuccess?.();
      this.notice.set({ text: success, tone: 'success' });
      await this.load();
    } catch (error) {
      if (request === this.request)
        this.notice.set({
          text: error instanceof Error ? error.message : 'Não foi possível salvar.',
          tone: 'error',
        });
    } finally {
      this.saving.set(false);
    }
  }
}
