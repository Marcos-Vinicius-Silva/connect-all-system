import { Component, effect, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  Stock,
  availableUnits,
  type StockPart,
  type StockReservation,
} from '../../core/services/stock';
import { AlertBanner, type AlertMessage } from '../../shared/alert-banner';

@Component({
  selector: 'app-order-stock',
  imports: [AlertBanner, ReactiveFormsModule],
  styleUrl: './stock.scss',
  template: `
    <section class="stock-panel" aria-labelledby="stock-order-title">
      <h2 id="stock-order-title">Peças da OS</h2>
      @if (message(); as notice) {
        <app-alert-banner [message]="notice.text" [tone]="notice.tone" />
      }
      @if (loading()) {
        <p role="status">Carregando reservas.</p>
      } @else if (failed()) {
        <app-alert-banner message="Não foi possível carregar as reservas da OS." />
        <button type="button" (click)="load()">Tentar novamente</button>
      } @else {
        @if (canReserve() && !closed()) {
          @if (choices().length) {
            <form class="stock-form" [formGroup]="form" (ngSubmit)="reserve()">
              <label
                >Peça
                <select formControlName="part" required>
                  <option value="">Selecione uma peça</option>
                  @for (part of choices(); track part.id) {
                    <option [value]="part.id">
                      {{ part.name }} · {{ part.sku }} · {{ available(part) }} disponíveis
                    </option>
                  }
                </select>
              </label>
              <label
                >Quantidade
                <input
                  type="number"
                  min="1"
                  max="1000000"
                  step="1"
                  formControlName="units"
                  required
              /></label>
              <div class="stock-actions">
                <button type="submit" class="primary" [disabled]="form.invalid || saving()">
                  Reservar peça
                </button>
              </div>
            </form>
          } @else {
            <p>Nenhuma peça disponível para reserva.</p>
          }
        }
        <div class="stock-list">
          @for (reservation of reservations(); track reservation.id) {
            <article>
              <h3>{{ reservation.stock_parts?.name ?? 'Peça' }}</h3>
              <p>
                {{ reservation.stock_parts?.sku }} · {{ reservation.quantity }} un. ·
                {{ labels[reservation.status] }}
              </p>
              @if (reservation.status === 'reserved' && canReserve() && !closed()) {
                <div class="stock-actions">
                  <button
                    type="button"
                    (click)="finish(reservation.id, 'consumed')"
                    [disabled]="saving()"
                  >
                    Dar baixa
                  </button>
                  <button
                    type="button"
                    (click)="finish(reservation.id, 'released')"
                    [disabled]="saving()"
                  >
                    Liberar reserva
                  </button>
                </div>
              }
              @if (reservation.status === 'consumed' && canReverse()) {
                <div class="stock-actions">
                  <button
                    type="button"
                    (click)="finish(reservation.id, 'reversed')"
                    [disabled]="saving()"
                  >
                    Estornar baixa
                  </button>
                </div>
              }
            </article>
          } @empty {
            <p>Nenhuma peça vinculada à OS.</p>
          }
        </div>
      }
    </section>
  `,
})
export class OrderStockPanel {
  private readonly stock = inject(Stock);
  private readonly fb = inject(FormBuilder).nonNullable;
  private request = 0;

  readonly company = input.required<string>();
  readonly order = input.required<string>();
  readonly closed = input.required<boolean>();
  readonly canReserve = input.required<boolean>();
  readonly canReverse = input.required<boolean>();
  readonly choices = signal<StockPart[]>([]);
  readonly reservations = signal<StockReservation[]>([]);
  readonly message = signal<AlertMessage | null>(null);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly saving = signal(false);
  readonly available = availableUnits;
  readonly labels = {
    reserved: 'Reservada',
    consumed: 'Baixada',
    released: 'Reserva liberada',
    reversed: 'Baixa estornada',
  };
  readonly form = this.fb.group({
    part: ['', Validators.required],
    units: [
      1,
      [
        Validators.required,
        Validators.min(1),
        Validators.max(1000000),
        Validators.pattern(/^\d+$/),
      ],
    ],
  });

  constructor() {
    effect(() => {
      this.message.set(null);
      this.form.reset();
      void this.load();
    });
  }

  async load(): Promise<void> {
    const company = this.company();
    const order = this.order();
    const needsParts = this.canReserve() && !this.closed();
    const request = ++this.request;
    this.loading.set(true);
    this.failed.set(false);
    try {
      const [parts, reservations] = await Promise.all([
        needsParts ? this.stock.parts(company) : [],
        this.stock.reservations(company, order),
      ]);
      if (request !== this.request) return;
      this.choices.set(parts.filter((part) => availableUnits(part) > 0));
      this.reservations.set(reservations);
    } catch {
      if (request === this.request) this.failed.set(true);
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  reserve(): void {
    if (this.form.invalid || !this.canReserve() || this.closed()) return;
    const { part, units } = this.form.getRawValue();
    void this.commit(
      (company, order) => this.stock.reserve(company, order, part, units),
      'Peça reservada.',
    );
  }

  finish(id: string, decision: 'consumed' | 'released' | 'reversed'): void {
    if (decision === 'reversed' ? !this.canReverse() : !this.canReserve() || this.closed()) return;
    const messages = {
      consumed: 'Baixa registrada.',
      released: 'Reserva liberada.',
      reversed: 'Baixa estornada.',
    };
    void this.commit(
      (company, order) => this.stock.finishReservation(company, order, id, decision),
      messages[decision],
    );
  }

  private async commit(
    operation: (company: string, order: string) => Promise<void>,
    success: string,
  ): Promise<void> {
    if (this.loading() || this.saving()) return;
    const request = this.request;
    this.saving.set(true);
    this.message.set(null);
    try {
      await operation(this.company(), this.order());
      if (request !== this.request) return;
      this.form.reset();
      this.message.set({ text: success, tone: 'success' });
      await this.load();
    } catch (error) {
      if (request === this.request)
        this.message.set({
          text: error instanceof Error ? error.message : 'Não foi possível atualizar as reservas.',
          tone: 'error',
        });
    } finally {
      this.saving.set(false);
    }
  }
}
