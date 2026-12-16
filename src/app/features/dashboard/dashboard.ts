import { AlertBanner } from '../../shared/alert-banner';
import { DatePipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Auth } from '../../core/services/auth';
import {
  ServiceOrderStatus,
  ServiceOrders,
  serviceOrderStatusLabels,
  serviceOrderWorkflowStatuses,
} from '../../core/services/service-orders';

@Component({
  imports: [AlertBanner, RouterLink, DatePipe],
  template: `
    <section class="dashboard" aria-labelledby="dashboard-title">
      <header class="heading">
        <h1 id="dashboard-title">Visão geral</h1>
        <p class="muted">Acompanhe a fila de atendimento da empresa.</p>
        @if (canReadReports()) {
          <a routerLink="/relatorios">Relatórios de operação</a>
        }
      </header>
      @if (loading()) {
        <p role="status">Carregando indicadores…</p>
      }
      @if (failed()) {
        <app-alert-banner message="Alguns indicadores estão indisponíveis." />
        <button type="button" (click)="reload()">Tentar novamente</button>
      }
      <div class="metrics">
        @for (metric of metrics; track metric.status) {
          <a class="card metric" routerLink="/ordens" [queryParams]="{ status: metric.status }">
            <span class="metric-icon">
              <i class="bi" [class]="metric.icon" aria-hidden="true"></i>
            </span>
            <h2>{{ statusLabels[metric.status] }}</h2>
            <p>{{ counts()[metric.status] ?? '—' }}</p>
          </a>
        }
      </div>
      <section class="card oldest" aria-labelledby="oldest-title">
        <div class="queue-heading">
          <h2 id="oldest-title">Ordens em aberto há mais tempo</h2>
          <a routerLink="/ordens" [queryParams]="{ fila: 'andamento' }">Ver fila em andamento</a>
        </div>
        @if (oldestFailed()) {
          <app-alert-banner message="Não foi possível carregar a fila." />
          <button type="button" (click)="reload()">Tentar novamente</button>
        } @else if (oldest(); as orders) {
          <ul>
            @for (order of orders; track order.id) {
              <li>
                <a [routerLink]="['/ordens', order.id]">
                  <strong>OS {{ order.number.toString().padStart(5, '0') }}</strong>
                  <span>{{ order.device_model || 'Aparelho sem modelo informado' }}</span>
                  <span class="muted"
                    >{{ statusLabels[order.status] }} ·
                    {{ order.created_at | date: 'dd/MM/yyyy' }}</span
                  >
                </a>
              </li>
            } @empty {
              <li class="muted">Nenhuma ordem em andamento.</li>
            }
          </ul>
        } @else {
          <p role="status">Carregando fila.</p>
        }
      </section>
    </section>
  `,
  styleUrl: './dashboard.scss',
})
export class Dashboard {
  private readonly auth = inject(Auth);
  readonly canReadReports = this.auth.canManageTeam;
  private readonly orders = inject(ServiceOrders);
  private request = 0;

  readonly oldest = signal<Awaited<ReturnType<ServiceOrders['oldestActive']>> | null>(null);
  readonly oldestFailed = signal(false);
  readonly statusLabels = serviceOrderStatusLabels;
  readonly counts = signal<Partial<Record<ServiceOrderStatus, number>>>({});
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly metrics = [
    { status: serviceOrderWorkflowStatuses[0], icon: 'bi-search' },
    { status: serviceOrderWorkflowStatuses[1], icon: 'bi-box-seam' },
    { status: serviceOrderWorkflowStatuses[2], icon: 'bi-tools' },
    { status: serviceOrderWorkflowStatuses[3], icon: 'bi-check-circle' },
    { status: serviceOrderWorkflowStatuses[4], icon: 'bi-currency-dollar' },
    { status: serviceOrderWorkflowStatuses[5], icon: 'bi-pause-circle' },
  ] as const;

  constructor() {
    effect(() => {
      const companyId = this.auth.activeCompanyId();
      if (companyId) void this.load(companyId);
    });
  }

  reload(): void {
    const companyId = this.auth.activeCompanyId();
    if (companyId) void this.load(companyId);
  }

  private async load(companyId: string): Promise<void> {
    const request = ++this.request;
    this.counts.set({});
    this.failed.set(false);
    this.loading.set(true);
    this.oldest.set(null);
    this.oldestFailed.set(false);
    const queue = this.orders.oldestActive(companyId).then(
      (orders) => {
        if (request === this.request && this.auth.activeCompanyId() === companyId) {
          this.oldest.set(orders);
        }
      },
      () => {
        if (request === this.request && this.auth.activeCompanyId() === companyId) {
          this.oldestFailed.set(true);
        }
      },
    );
    const results = await Promise.allSettled(
      this.metrics.map(
        async ({ status }) => [status, await this.orders.countByStatus(companyId, status)] as const,
      ),
    );
    if (request !== this.request || this.auth.activeCompanyId() !== companyId) return;

    this.counts.set(
      Object.fromEntries(
        results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : [])),
      ),
    );
    this.failed.set(results.some((result) => result.status === 'rejected'));
    this.loading.set(false);
    await queue;
  }
}
