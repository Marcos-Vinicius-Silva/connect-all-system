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
    <section class="dashboard ui-page" aria-labelledby="dashboard-title">
      <header class="ui-page-header">
        <div class="ui-page-title-group">
          <span class="ui-page-icon" aria-hidden="true">
            <i class="bi bi-speedometer2"></i>
          </span>
          <div>
            <p class="ui-eyebrow">OPERAÇÃO EM TEMPO REAL</p>
            <h1 id="dashboard-title">Visão geral</h1>
            <p class="ui-page-subtitle">Acompanhe a fila de atendimento da empresa.</p>
          </div>
        </div>
        <div class="ui-page-actions">
          @if (canReadReports()) {
            <a class="ui-btn" routerLink="/relatorios">
              <i class="bi bi-bar-chart-line" aria-hidden="true"></i>
              Relatórios de operação
            </a>
          }
          <a class="ui-btn ui-btn-primary" routerLink="/ordens">
            <i class="bi bi-clipboard2-pulse" aria-hidden="true"></i>
            Ir para ordens
          </a>
        </div>
      </header>
      @if (loading()) {
        <p role="status" class="muted">Carregando indicadores…</p>
      }
      @if (failed()) {
        <app-alert-banner message="Alguns indicadores estão indisponíveis." />
        <button type="button" class="ui-btn" (click)="reload()">Tentar novamente</button>
      }
      <div class="metrics">
        @for (metric of metrics; track metric.status) {
          <a
            class="card metric"
            [attr.data-status]="metric.status"
            routerLink="/ordens"
            [queryParams]="{ status: metric.status }"
          >
            <div class="metric-top">
              <span class="metric-icon">
                <i class="bi" [class]="metric.icon" aria-hidden="true"></i>
              </span>
              <i class="bi bi-arrow-up-right metric-arrow" aria-hidden="true"></i>
            </div>
            <h2>{{ statusLabels[metric.status] }}</h2>
            <p>{{ counts()[metric.status] ?? '—' }}</p>
          </a>
        }
      </div>
      <section class="card oldest" aria-labelledby="oldest-title">
        <div class="queue-heading">
          <div>
            <p class="ui-eyebrow">PRIORIDADE DE BANCADA</p>
            <h2 id="oldest-title">Ordens em aberto há mais tempo</h2>
          </div>
          <a class="ui-btn ui-btn-sm" routerLink="/ordens" [queryParams]="{ fila: 'andamento' }">
            Ver fila em andamento
            <i class="bi bi-arrow-right" aria-hidden="true"></i>
          </a>
        </div>
        @if (oldestFailed()) {
          <app-alert-banner message="Não foi possível carregar a fila." />
          <button type="button" class="ui-btn" (click)="reload()">Tentar novamente</button>
        } @else if (oldest(); as orders) {
          <ul>
            @for (order of orders; track order.id) {
              <li>
                <a [routerLink]="['/ordens', order.id]" [attr.data-status]="order.status">
                  <div class="oldest-main">
                    <span class="order-number">OS {{ order.number.toString().padStart(5, '0') }}</span>
                    <strong>{{ order.device_model || 'Aparelho sem modelo informado' }}</strong>
                  </div>
                  <div class="oldest-meta">
                    <span class="status-pill">{{ statusLabels[order.status] }}</span>
                    <time [attr.datetime]="order.created_at">{{ order.created_at | date: 'dd/MM/yyyy' }}</time>
                  </div>
                </a>
              </li>
            } @empty {
              <li class="ui-empty">
                <i class="bi bi-check2-circle" aria-hidden="true"></i>
                <p>Nenhuma ordem em andamento.</p>
              </li>
            }
          </ul>
        } @else {
          <p role="status" class="muted">Carregando fila.</p>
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
