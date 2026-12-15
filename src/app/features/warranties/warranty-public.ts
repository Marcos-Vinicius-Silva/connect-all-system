import { AlertBanner } from '../../shared/alert-banner';
import { DatePipe, DOCUMENT } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { PublicWarranty, Warranties } from '../../core/services/warranties';

@Component({
  imports: [AlertBanner, DatePipe],
  template: `
    <main class="warranty-public">
      <section class="warranty-card" aria-labelledby="public-warranty-title">
        <h1 id="public-warranty-title">Garantia do serviço</h1>
        @if (loading()) {
          <p role="status">Consultando garantia…</p>
        } @else if (failed()) {
          <app-alert-banner message="Não foi possível consultar a garantia agora." />
          <button class="primary" type="button" (click)="load()">Tentar novamente</button>
        } @else if (warranty(); as item) {
          <p>{{ item.company_name }} · OS {{ item.order_number.toString().padStart(5, '0') }}</p>
          <p>
            <strong>Período informado pela assistência</strong><br />
            {{ item.starts_on | date: 'dd/MM/yyyy' }} a {{ item.ends_on | date: 'dd/MM/yyyy' }}
          </p>
          <h2>Cobertura</h2>
          <p class="warranty-coverage">{{ item.coverage }}</p>
          <div class="warranty-actions">
            <button class="primary" type="button" (click)="print()">
              <i class="bi bi-printer" aria-hidden="true"></i> Imprimir ou salvar PDF
            </button>
          </div>
        } @else {
          <app-alert-banner
            tone="warning"
            message="Garantia não encontrada. Confira o link recebido da assistência."
          />
        }
      </section>
    </main>
  `,
})
export class WarrantyPublic {
  private readonly service = inject(Warranties);
  private readonly document = inject(DOCUMENT);
  private readonly fragment = toSignal(inject(ActivatedRoute).fragment);
  private request = 0;

  readonly warranty = signal<PublicWarranty | null>(null);
  readonly loading = signal(true);
  readonly failed = signal(false);

  constructor() {
    effect(() => void this.load());
  }

  print(): void {
    this.document.defaultView?.print();
  }

  async load(): Promise<void> {
    const token = this.fragment();
    const request = ++this.request;
    this.warranty.set(null);
    this.failed.set(false);
    this.loading.set(true);
    try {
      if (!token || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(token)) return;
      const warranty = await this.service.lookup(token);
      if (request === this.request) this.warranty.set(warranty);
    } catch {
      if (request === this.request) this.failed.set(true);
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }
}
