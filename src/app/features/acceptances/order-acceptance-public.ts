import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  OrderAcceptances,
  acceptanceStages,
  type PublicAcceptance,
} from '../../core/services/order-acceptances';
import { intakeItems } from '../../core/services/service-orders';
import { AlertBanner } from '../../shared/alert-banner';

@Component({
  imports: [AlertBanner, DatePipe, ReactiveFormsModule],
  template: `
    <main class="tracking-public">
      <section class="tracking-card" aria-labelledby="acceptance-title">
        <h1 id="acceptance-title">
          {{ acceptance() ? labels[acceptance()!.stage] : 'Confirmação da OS' }}
        </h1>
        @if (loading()) {
          <p role="status">Carregando confirmação.</p>
        } @else if (failed()) {
          <app-alert-banner message="Não foi possível consultar a confirmação." />
          <button type="button" (click)="load()">Tentar novamente</button>
        } @else if (acceptance(); as entry) {
          <p>{{ entry.company_name }} · OS {{ entry.order_number.toString().padStart(5, '0') }}</p>
          @if (entry.device_model) {
            <p><strong>Aparelho</strong> {{ entry.device_model }}</p>
          }
          @if (entry.stage === 'intake') {
            <p>
              <strong>Acessórios registrados</strong> {{ entry.accessories ?? 'Nenhum informado' }}
            </p>
            <h2>Testes de entrada</h2>
            <ul>
              @for (item of checks(); track item.label) {
                <li>{{ item.label }} · {{ item.result }}</li>
              }
            </ul>
          }
          @if (entry.confirmed_at) {
            <p>{{ entry.terms }}</p>
            <p role="status">
              <strong>Confirmação registrada</strong> em
              {{ entry.confirmed_at | date: 'dd/MM/yyyy HH:mm' }}.
            </p>
          } @else if (entry.is_open) {
            @if (submitError(); as error) {
              <app-alert-banner [message]="error" />
            }
            <form [formGroup]="form" (ngSubmit)="confirm()">
              <label
                >Nome completo
                <input formControlName="name" autocomplete="name" maxlength="150" required
              /></label>
              <label class="acknowledgment">
                <input type="checkbox" formControlName="agreed" required />
                <span>{{ entry.terms }}</span>
              </label>
              <button type="submit" class="primary" [disabled]="form.invalid || saving()">
                {{ saving() ? 'Registrando confirmação.' : 'Confirmar' }}
              </button>
            </form>
          }
        } @else {
          <app-alert-banner
            tone="warning"
            message="Link de confirmação indisponível. Confira o endereço recebido da assistência."
          />
        }
      </section>
    </main>
  `,
  styles: `
    .tracking-card label.acknowledgment {
      display: flex;
      align-items: center;
    }
    .tracking-card .acknowledgment input {
      width: 1.25rem;
      min-height: 1.25rem;
      flex: none;
    }
  `,
})
export class OrderAcceptancePublic {
  private readonly service = inject(OrderAcceptances);
  private readonly fragment = toSignal(inject(ActivatedRoute).fragment);
  private readonly fb = inject(FormBuilder).nonNullable;
  private request = 0;

  readonly labels = acceptanceStages;
  readonly acceptance = signal<PublicAcceptance | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly failed = signal(false);
  readonly submitError = signal('');
  readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(150), Validators.pattern(/\S.*\S/)]],
    agreed: [false, Validators.requiredTrue],
  });
  readonly checks = computed(() =>
    intakeItems.map(({ key, label }) => {
      const value = this.acceptance()?.checks[key];
      return {
        label,
        result: value === 'ok' ? 'Funcionando' : value === 'fault' ? 'Com falha' : 'Não testado',
      };
    }),
  );

  constructor() {
    effect(() => {
      this.form.reset();
      this.submitError.set('');
      void this.load();
    });
  }

  async load(): Promise<void> {
    const token = this.fragment();
    const request = ++this.request;
    this.acceptance.set(null);
    this.failed.set(false);
    this.loading.set(true);
    try {
      if (!token || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(token)) return;
      const acceptance = await this.service.lookup(token);
      if (request === this.request) this.acceptance.set(acceptance);
    } catch {
      if (request === this.request) this.failed.set(true);
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  async confirm(): Promise<void> {
    const token = this.fragment();
    if (!token || !this.acceptance()?.is_open || this.form.invalid || this.saving()) return;
    const { name, agreed } = this.form.getRawValue();
    const request = this.request;
    this.saving.set(true);
    this.submitError.set('');
    try {
      await this.service.confirm(token, name, agreed);
      if (request === this.request) await this.load();
    } catch (error) {
      if (request === this.request)
        this.submitError.set(
          error instanceof Error ? error.message : 'Não foi possível confirmar.',
        );
    } finally {
      this.saving.set(false);
    }
  }
}
