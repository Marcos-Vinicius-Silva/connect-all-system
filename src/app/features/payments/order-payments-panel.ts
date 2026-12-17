import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  OrderPayments,
  paymentMethods,
  type OrderPaymentsSnapshot,
  type PaymentKind,
  type PaymentMethod,
} from '../../core/services/order-payments';
import { quoteMoney } from '../../core/services/order-quotes';
import { AlertBanner, type AlertMessage } from '../../shared/alert-banner';

@Component({
  selector: 'app-order-payments',
  imports: [AlertBanner, DatePipe, ReactiveFormsModule],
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
          <p>Total da versão {{ data.quote_revision }} do orçamento aprovado.</p>
        }
        <button type="button" (click)="load()" [disabled]="saving()">Atualizar pagamentos</button>

        @if (manage() && !cancelled() && data.quote_revision === null) {
          <form [formGroup]="totalForm" (ngSubmit)="saveTotal()">
            <label
              >Total combinado (R$)
              <input type="number" min="0" step="0.01" formControlName="total" required />
            </label>
            <button type="submit" [disabled]="totalForm.invalid || totalForm.pristine || saving()">
              Salvar total
            </button>
          </form>
        }

        @if (!cancelled() && (data.total === null || balance() > 0)) {
          <form [formGroup]="paymentForm" (ngSubmit)="record()">
            <h3>Registrar recebimento</h3>
            <label
              >Tipo
              <select formControlName="kind">
                <option value="deposit">Sinal</option>
                <option value="payment">Pagamento</option>
              </select>
            </label>
            <label
              >Forma de pagamento
              <select formControlName="method">
                @for (method of methods; track method) {
                  <option [value]="method">{{ methodLabels[method] }}</option>
                }
              </select>
            </label>
            <label
              >Valor recebido (R$)
              <input type="number" min="0.01" step="0.01" formControlName="amount" required />
            </label>
            <button type="submit" class="primary" [disabled]="paymentForm.invalid || saving()">
              {{ saving() ? 'Salvando.' : 'Registrar valor recebido' }}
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
    </section>
  `,
})
export class OrderPaymentsPanel {
  private readonly service = inject(OrderPayments);
  private readonly fb = inject(FormBuilder).nonNullable;
  private request = 0;
  private paymentAttempt: { signature: string; id: string } | null = null;

  readonly company = input.required<string>();
  readonly order = input.required<string>();
  readonly manage = input.required<boolean>();
  readonly cancelled = input.required<boolean>();
  readonly changed = output<void>();
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly notice = signal<AlertMessage | null>(null);
  readonly snapshot = signal<OrderPaymentsSnapshot | null>(null);
  readonly reversing = signal<string | null>(null);
  readonly money = quoteMoney;
  readonly methodLabels = paymentMethods;
  readonly methods = Object.keys(paymentMethods) as PaymentMethod[];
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
  readonly paymentForm = this.fb.group({
    amount: [0, [Validators.min(0.01), ...this.moneyValidators]],
    kind: this.fb.control<PaymentKind>('payment'),
    method: this.fb.control<PaymentMethod>('pix'),
  });
  readonly reverseForm = this.fb.group({
    reason: ['', [Validators.required, Validators.maxLength(200), Validators.pattern(/\S/)]],
  });

  constructor() {
    effect(() => {
      this.notice.set(null);
      this.reversing.set(null);
      this.paymentAttempt = null;
      this.paymentForm.reset();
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
      this.totalForm.reset({ total: (data.total ?? 0) / 100 });
    } catch {
      if (request === this.request) this.snapshot.set(null);
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  saveTotal(): void {
    if (!this.manage() || this.cancelled() || this.totalForm.invalid || this.totalForm.pristine)
      return;
    const cents = Math.round(this.totalForm.controls.total.value * 100);
    void this.commit(
      (company, order) => this.service.setTotal(company, order, cents),
      'Total atualizado.',
    );
  }

  record(): void {
    if (this.cancelled() || this.paymentForm.invalid || this.saving() || this.loading()) return;
    const { amount, kind, method } = this.paymentForm.getRawValue();
    const cents = Math.round(amount * 100);
    const signature = `${cents}:${kind}:${method}`;
    if (this.paymentAttempt?.signature !== signature)
      this.paymentAttempt = { signature, id: crypto.randomUUID() };
    const id = this.paymentAttempt.id;
    void this.commit(
      async (company, order) => {
        await this.service.record(company, order, id, cents, kind, method);
      },
      'Recebimento registrado.',
      () => {
        this.paymentAttempt = null;
        this.paymentForm.reset();
      },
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
      this.changed.emit();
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
