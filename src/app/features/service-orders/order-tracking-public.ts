import { DatePipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { OrderTracking, type PublicOrderTracking } from '../../core/services/order-tracking';
import { serviceOrderStatusLabels } from '../../core/services/service-orders';
import { AlertBanner } from '../../shared/alert-banner';

@Component({
  imports: [AlertBanner, DatePipe],
  template: `
    <main class="tracking-public">
      <section class="tracking-card" aria-labelledby="tracking-title">
        <h1 id="tracking-title">Acompanhe seu reparo</h1>
        @if (loading()) {
          <p role="status">Consultando ordem de serviço.</p>
        } @else if (failed()) {
          <app-alert-banner message="Não foi possível consultar a ordem de serviço agora." />
          <button type="button" (click)="load()">Tentar novamente</button>
        } @else if (result(); as order) {
          <p>{{ order.company_name }} · OS {{ order.order_number.toString().padStart(5, '0') }}</p>
          <h2>Etapa atual</h2>
          <p>{{ order.status === 'pronta' ? 'Pronta para retirada' : labels[order.status] }}</p>
          @if (
            order.status !== 'entregue' &&
            order.status !== 'cancelada' &&
            (!(order.status === 'pronta' || order.status === 'pago') || order.pickup_on)
          ) {
            <h2>Previsão de retirada</h2>
            @if (order.pickup_on; as date) {
              <p>
                <time [attr.datetime]="date">{{ date | date: 'dd/MM/yyyy' }}</time>
              </p>
            } @else {
              <p>Aguardando previsão da assistência.</p>
            }
          }
          <button type="button" (click)="load()">Atualizar consulta</button>
        } @else {
          <app-alert-banner
            tone="warning"
            message="Ordem de serviço não encontrada. Confira o link recebido da assistência."
          />
        }
      </section>
    </main>
  `,
})
export class OrderTrackingPublic {
  private readonly service = inject(OrderTracking);
  private readonly fragment = toSignal(inject(ActivatedRoute).fragment);
  private request = 0;

  readonly labels = serviceOrderStatusLabels;
  readonly result = signal<PublicOrderTracking | null>(null);
  readonly loading = signal(true);
  readonly failed = signal(false);

  constructor() {
    effect(() => void this.load());
  }

  async load(): Promise<void> {
    const token = this.fragment();
    const request = ++this.request;
    this.result.set(null);
    this.failed.set(false);
    this.loading.set(true);
    try {
      if (!token || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(token)) return;
      const result = await this.service.lookup(token);
      if (request === this.request) this.result.set(result);
    } catch {
      if (request === this.request) this.failed.set(true);
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }
}
