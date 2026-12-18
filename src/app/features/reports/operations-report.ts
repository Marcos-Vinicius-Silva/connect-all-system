import { Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Auth } from '../../core/services/auth';
import {
  OperationsReports,
  type OperationsReport,
  type ReportPeriod,
} from '../../core/services/operations-reports';
import { completionDateToday, formatCompletionDate } from '../../core/utils/order-completion';
import { AlertBanner } from '../../shared/alert-banner';

const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2, useGrouping: false });

function csvCell(text: string): string {
  const safe = /^[\s\uFEFF]*[=+\-@]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

@Component({
  imports: [AlertBanner, ReactiveFormsModule, RouterLink],
  styleUrl: './operations-report.scss',
  template: `
    <section class="report ui-page" aria-labelledby="report-title">
      <a class="ui-back-link" routerLink="/dashboard">
        <i class="bi bi-arrow-left" aria-hidden="true"></i>
        Voltar ao painel
      </a>
      <header class="ui-page-header">
        <div class="ui-page-title-group">
          <span class="ui-page-icon" aria-hidden="true">
            <i class="bi bi-bar-chart-line"></i>
          </span>
          <div>
            <p class="ui-eyebrow">INDICADORES DE DESEMPENHO</p>
            <h1 id="report-title">Relatórios de operação</h1>
            <p class="ui-page-subtitle">Acompanhe entregas, SLA, garantias e fila ativa por técnico.</p>
          </div>
        </div>
      </header>

      <form class="card report-filters" [formGroup]="form" (ngSubmit)="search()">
        <label>De <input type="date" formControlName="start" max="9999-12-31" required /></label>
        <label>Até <input type="date" formControlName="end" max="9999-12-31" required /></label>
        <button class="ui-btn ui-btn-primary" type="submit" [disabled]="form.invalid || loading()">
          <i class="bi bi-funnel" aria-hidden="true"></i>
          Consultar
        </button>
      </form>

      @if (error(); as message) {
        <app-alert-banner [message]="message" />
      }
      @if (loading()) {
        <p role="status" class="muted">Carregando relatório.</p>
      } @else if (result(); as current) {
        <div class="results-header">
          <p class="period-pill">
            <i class="bi bi-calendar3" aria-hidden="true"></i>
            {{ date(current.period.start) }} a {{ date(current.period.end) }}
          </p>
          <button type="button" class="ui-btn" (click)="exportCsv()">
            <i class="bi bi-download" aria-hidden="true"></i> Exportar CSV
          </button>
        </div>
        <dl class="metrics">
          <div class="card report-metric">
            <dt>OS entregues</dt>
            <dd>{{ current.report.delivered_count }}</dd>
          </div>
          <div class="card report-metric">
            <dt>Tempo médio até a entrega</dt>
            <dd>{{ numeric(current.report.average_hours, ' h') }}</dd>
          </div>
          <div class="card report-metric">
            <dt>Entregues no prazo</dt>
            <dd>{{ numeric(current.report.on_time_percentage, '%') }}</dd>
            <small
              >{{ current.report.on_time }} de {{ current.report.with_due_date }} entregues com
              prazo</small
            >
          </div>
          <div class="card report-metric">
            <dt>Retornos em garantia abertos</dt>
            <dd>{{ current.report.warranty_returns }}</dd>
          </div>
        </dl>
        <p class="muted report-note">
          O tempo médio vai da abertura à entrega, em horas corridas. A pontualidade considera as OS
          entregues no período que tinham prazo registrado.
        </p>

        <section class="card queue-card" aria-labelledby="technician-queue-title">
          <div class="queue-card-header">
            <h2 id="technician-queue-title">Fila atual por técnico</h2>
            <p class="muted">OS abertas no período e ainda ativas no momento da consulta.</p>
          </div>
          @if (current.report.queue.length) {
            <div class="ui-table-wrap table-scroll" tabindex="0" role="region" aria-label="Fila por técnico">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Técnico</th>
                    <th scope="col">Ativas</th>
                    <th scope="col">Prontas</th>
                    <th scope="col">Atrasadas</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of current.report.queue; track $index) {
                    <tr>
                      <th scope="row">{{ row.technician }}</th>
                      <td>{{ row.active_orders }}</td>
                      <td>{{ row.ready_orders }}</td>
                      <td>{{ row.overdue_orders }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="ui-empty">Nenhuma OS ativa aberta no período.</p>
          }
        </section>
      }
    </section>
  `,
})
export class OperationsReportPage {
  private readonly service = inject(OperationsReports);
  private readonly auth = inject(Auth);
  private request = 0;
  private readonly defaultPeriod = this.currentMonth();
  readonly form = inject(FormBuilder).nonNullable.group({
    start: [this.defaultPeriod.start, Validators.required],
    end: [this.defaultPeriod.end, Validators.required],
  });
  readonly loading = signal(false);
  readonly error = signal('');
  readonly result = signal<{ period: ReportPeriod; report: OperationsReport } | null>(null);
  readonly date = formatCompletionDate;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request++);
    effect(() => {
      const company = this.auth.activeCompanyId();
      const canRead = this.auth.canManageTeam();
      ++this.request;
      this.result.set(null);
      this.error.set('');
      this.loading.set(false);
      if (company && canRead) void this.load(company, this.form.getRawValue());
    });
  }

  search(): void {
    const company = this.auth.activeCompanyId();
    if (!company || !this.auth.canManageTeam() || this.form.invalid || this.loading()) return;
    void this.load(company, this.form.getRawValue());
  }

  numeric(value: number | null, suffix = ''): string {
    return value === null ? 'Sem dados' : number.format(value) + suffix;
  }

  exportCsv(): void {
    const current = this.result();
    if (!current) return;
    const { period, report } = current;
    const rows = [
      ['Início', 'Fim', 'Seção', 'Indicador', 'Técnico', 'Valor'],
      [period.start, period.end, 'Entregas', 'OS entregues', '', String(report.delivered_count)],
      [
        period.start,
        period.end,
        'Entregas',
        'Tempo médio até a entrega (horas)',
        '',
        report.average_hours === null ? '' : this.numeric(report.average_hours),
      ],
      [
        period.start,
        period.end,
        'Entregas',
        'Entregues com prazo',
        '',
        String(report.with_due_date),
      ],
      [period.start, period.end, 'Entregas', 'Entregues no prazo', '', String(report.on_time)],
      [
        period.start,
        period.end,
        'Entregas',
        'Entregues no prazo (%)',
        '',
        report.on_time_percentage === null ? '' : this.numeric(report.on_time_percentage),
      ],
      [
        period.start,
        period.end,
        'Garantia',
        'Retornos abertos',
        '',
        String(report.warranty_returns),
      ],
    ];
    for (const row of report.queue) {
      rows.push(
        [
          period.start,
          period.end,
          'Fila atual',
          'Ativas',
          row.technician,
          String(row.active_orders),
        ],
        [
          period.start,
          period.end,
          'Fila atual',
          'Prontas',
          row.technician,
          String(row.ready_orders),
        ],
        [
          period.start,
          period.end,
          'Fila atual',
          'Atrasadas',
          row.technician,
          String(row.overdue_orders),
        ],
      );
    }
    const contents = '\uFEFF' + rows.map((row) => row.map(csvCell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `relatorio-operacional-${period.start}-a-${period.end}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private currentMonth(): ReportPeriod {
    const end = completionDateToday();
    return { start: end.slice(0, 8) + '01', end };
  }

  private async load(company: string, period: ReportPeriod): Promise<void> {
    this.error.set('');
    if (
      ![period.start, period.end].every((date) => /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(date)) ||
      period.start > period.end
    ) {
      this.error.set('Informe um período válido.');
      return;
    }
    const request = ++this.request;
    this.loading.set(true);
    this.result.set(null);
    try {
      const report = await this.service.read(company, period);
      if (request === this.request) this.result.set({ period, report });
    } catch (error) {
      if (request === this.request)
        this.error.set(
          error instanceof Error ? error.message : 'Não foi possível carregar o relatório.',
        );
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }
}
