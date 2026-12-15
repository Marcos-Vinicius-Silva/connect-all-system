import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  serviceOrderStatusLabels,
  type ServiceOrderStatus,
} from '../../core/services/service-orders';
import { WarrantyReturns, type WarrantyFamilyOrder } from '../../core/services/warranty-returns';
import { AlertBanner, type AlertMessage } from '../../shared/alert-banner';

@Component({
  selector: 'app-warranty-returns',
  imports: [AlertBanner, DatePipe, ReactiveFormsModule, RouterLink],
  template: `
    @if (status() === 'entregue' || family().length > 1 || failed()) {
      <section class="tracking-card" aria-labelledby="warranty-returns-title">
        <h2 id="warranty-returns-title">Retornos em garantia</h2>
        @if (notice(); as message) {
          <app-alert-banner [message]="message.text" [tone]="message.tone" />
        }
        @if (loading()) {
          <p role="status">Carregando retornos.</p>
        } @else if (failed()) {
          <app-alert-banner message="Não foi possível consultar os retornos em garantia." />
          <button type="button" (click)="load()">Tentar novamente</button>
        } @else {
          @if (canCreate()) {
            @if (editing()) {
              <form [formGroup]="form" (ngSubmit)="create()">
                <label>
                  Problema relatado no retorno
                  <textarea
                    rows="3"
                    formControlName="complaint"
                    minlength="3"
                    maxlength="2000"
                    required
                  ></textarea>
                </label>
                <div class="tracking-actions">
                  <button type="submit" class="primary" [disabled]="form.invalid || saving()">
                    {{ saving() ? 'Abrindo ordem.' : 'Criar OS de retorno' }}
                  </button>
                  <button type="button" (click)="editing.set(false)" [disabled]="saving()">
                    Cancelar
                  </button>
                </div>
              </form>
            } @else {
              <div class="tracking-actions">
                <button type="button" (click)="editing.set(true)">Abrir retorno em garantia</button>
                @if (created(); as id) {
                  <a [routerLink]="['/ordens', id]" [state]="navigationState()">Abrir nova OS</a>
                }
              </div>
            }
          }
          @if (family().length > 1) {
            @for (entry of family(); track entry.id) {
              <section
                class="warranty-history"
                [attr.aria-label]="entry.original ? 'OS original' : 'OS de retorno'"
              >
                <h3>
                  {{ entry.original ? 'OS original' : 'OS de retorno' }}
                  @if (entry.id === order()) {
                    {{ formatNumber(entry.number) }}
                  } @else {
                    <a [routerLink]="['/ordens', entry.id]" [state]="navigationState()">{{
                      formatNumber(entry.number)
                    }}</a>
                  }
                </h3>
                <p>
                  {{ labels[entry.status] }} · Aberta em {{ entry.created_at | date: 'dd/MM/yyyy' }}
                </p>
                <details>
                  <summary>Histórico de status</summary>
                  <ol>
                    @for (movement of entry.history; track movement.id) {
                      <li>
                        @if (movement.previous_status; as previous) {
                          {{ labels[previous] }} →
                        }
                        <strong>{{ labels[movement.new_status] }}</strong>
                        · {{ movement.changed_at | date: 'dd/MM/yyyy HH:mm' }}
                        @if (movement.observations) {
                          <p>{{ movement.observations }}</p>
                        }
                      </li>
                    } @empty {
                      <li>Nenhuma movimentação registrada.</li>
                    }
                  </ol>
                </details>
              </section>
            }
          } @else {
            <p>Nenhum retorno registrado para esta OS.</p>
          }
        }
      </section>
    }
  `,
  styles: `
    .warranty-history {
      display: grid;
      gap: 0.5rem;
      min-width: 0;
      padding: 0.75rem;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      overflow-wrap: anywhere;
    }

    .warranty-history h3 {
      margin: 0;
    }
    .warranty-history summary {
      cursor: pointer;
      padding-block: 0.45rem;
    }
    .warranty-history li + li {
      margin-block-start: 0.5rem;
    }
    .warranty-history li p {
      white-space: pre-wrap;
    }
  `,
})
export class WarrantyReturnsPanel {
  private readonly service = inject(WarrantyReturns);
  private request = 0;
  private attempt: { complaint: string; id: string } | null = null;

  readonly company = input.required<string>();
  readonly order = input.required<string>();
  readonly status = input.required<ServiceOrderStatus>();
  readonly navigationState = input<Record<string, unknown>>({});
  readonly family = signal<WarrantyFamilyOrder[]>([]);
  readonly created = signal<string | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly failed = signal(false);
  readonly editing = signal(false);
  readonly notice = signal<AlertMessage | null>(null);
  readonly labels = serviceOrderStatusLabels;
  readonly canCreate = computed(
    () =>
      this.status() === 'entregue' &&
      this.family().some((entry) => entry.original && entry.id === this.order()),
  );
  readonly form = inject(FormBuilder).nonNullable.group({
    complaint: [
      '',
      [
        Validators.required,
        Validators.minLength(3),
        Validators.maxLength(2000),
        Validators.pattern(/\S/),
      ],
    ],
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request++);
    effect(() => {
      this.attempt = null;
      this.created.set(null);
      this.notice.set(null);
      this.editing.set(false);
      this.family.set([]);
      this.form.reset();
      void this.load();
    });
  }

  formatNumber(number: number): string {
    return String(number).padStart(5, '0');
  }

  async load(): Promise<void> {
    const company = this.company();
    const order = this.order();
    const request = ++this.request;
    this.loading.set(true);
    this.failed.set(false);
    try {
      const family = await this.service.list(company, order);
      if (request === this.request) this.family.set(family);
    } catch {
      if (request === this.request) this.failed.set(true);
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  async create(): Promise<void> {
    if (!this.canCreate() || this.loading() || this.saving() || this.form.invalid) return;
    const complaint = this.form.controls.complaint.value.trim();
    if (complaint.length < 3) {
      this.notice.set({
        text: 'Descreva o problema em pelo menos três caracteres.',
        tone: 'warning',
      });
      return;
    }
    if (this.attempt?.complaint !== complaint)
      this.attempt = { complaint, id: crypto.randomUUID() };

    const request = this.request;
    this.saving.set(true);
    this.notice.set(null);
    try {
      const id = await this.service.create(
        this.company(),
        this.order(),
        complaint,
        this.attempt.id,
      );
      if (request !== this.request) return;
      this.attempt = null;
      this.created.set(id);
      this.editing.set(false);
      this.form.reset();
      this.notice.set({ text: 'OS de retorno aberta e vinculada à original.', tone: 'success' });
      await this.load();
    } catch (error) {
      if (request === this.request)
        this.notice.set({
          text: error instanceof Error ? error.message : 'Não foi possível abrir o retorno.',
          tone: 'error',
        });
    } finally {
      this.saving.set(false);
    }
  }
}
