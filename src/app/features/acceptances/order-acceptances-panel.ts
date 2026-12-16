import { DatePipe, DOCUMENT, Location } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import {
  OrderAcceptances,
  acceptanceStages,
  type AcceptanceStage,
  type OrderAcceptance,
} from '../../core/services/order-acceptances';
import type { ServiceOrderStatus } from '../../core/services/service-orders';
import { whatsappUrl } from '../../core/utils/whatsapp';
import { AlertBanner, type AlertMessage } from '../../shared/alert-banner';

@Component({
  selector: 'app-order-acceptances',
  imports: [AlertBanner, DatePipe],
  template: `
    <section class="tracking-card" aria-labelledby="order-acceptances-title">
      <h2 id="order-acceptances-title">Aceites do cliente</h2>
      @if (notice(); as message) {
        <app-alert-banner [message]="message.text" [tone]="message.tone" />
      }
      @if (loading()) {
        <p role="status">Carregando aceites.</p>
      } @else if (failed()) {
        <app-alert-banner message="Não foi possível consultar os aceites da OS." />
        <button type="button" (click)="load()">Tentar novamente</button>
      } @else {
        <div class="tracking-actions">
          @if (canIssueIntake()) {
            <button type="button" (click)="issue('intake')" [disabled]="saving()">
              Gerar link de entrada
            </button>
          }
          @if (canIssuePickup()) {
            <button type="button" (click)="issue('pickup')" [disabled]="saving()">
              Gerar link de retirada
            </button>
          }
          @if (entries().length) {
            <button type="button" (click)="load()" [disabled]="saving()">
              Atualizar confirmações
            </button>
          }
        </div>
        @for (entry of entries(); track entry.id) {
          <section class="tracking-card" [attr.aria-label]="labels[entry.stage]">
            <h3>{{ labels[entry.stage] }}</h3>
            @if (entry.confirmed_at) {
              <p>
                <strong>Confirmado por {{ entry.confirmed_name }}</strong> ·
                {{ entry.confirmed_at | date: 'dd/MM/yyyy HH:mm' }}
              </p>
            } @else {
              <p>
                {{ entry.is_open ? 'Aguardando confirmação' : 'Link indisponível' }} · Emitido em
                {{ entry.issued_at | date: 'dd/MM/yyyy HH:mm' }}
              </p>
            }
            @if (entry.stage === 'pickup' && !entry.current_cycle) {
              <p>Retirada de uma etapa anterior do reparo.</p>
            }
            @if (entry.is_open) {
              <label>Link para o cliente <input [value]="link(entry.token)" readonly /></label>
              <div class="tracking-actions">
                <button type="button" (click)="copy(entry.token)">Copiar link</button>
                <a [href]="link(entry.token)" target="_blank" rel="noopener noreferrer"
                  >Abrir link</a
                >
                @if (share(entry); as url) {
                  <a [href]="url" target="_blank" rel="noopener noreferrer"
                    >Compartilhar no WhatsApp</a
                  >
                }
              </div>
            }
          </section>
        } @empty {
          <p>Nenhum aceite emitido.</p>
          @if (!canIssuePickup() && status() !== 'cancelada' && status() !== 'entregue') {
            <p>O aceite de retirada fica disponível quando a OS estiver pronta.</p>
          }
        }
      }
    </section>
  `,
})
export class OrderAcceptancesPanel {
  private readonly service = inject(OrderAcceptances);
  private readonly document = inject(DOCUMENT);
  private readonly location = inject(Location);
  private request = 0;

  readonly company = input.required<string>();
  readonly order = input.required<string>();
  readonly status = input.required<ServiceOrderStatus>();
  readonly phone = input<string | null>(null);
  readonly entries = signal<OrderAcceptance[]>([]);
  readonly notice = signal<AlertMessage | null>(null);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly saving = signal(false);
  readonly labels = acceptanceStages;
  readonly canIssueIntake = computed(
    () =>
      !['entregue', 'cancelada'].includes(this.status()) &&
      !this.entries().some((entry) => entry.stage === 'intake'),
  );
  readonly canIssuePickup = computed(
    () =>
      ['pronta', 'pago', 'entregue'].includes(this.status()) &&
      !this.entries().some((entry) => entry.stage === 'pickup' && entry.current_cycle),
  );

  constructor() {
    effect(() => {
      this.entries.set([]);
      this.notice.set(null);
      void this.load();
    });
  }

  async load(): Promise<void> {
    const company = this.company();
    const order = this.order();
    const request = ++this.request;
    this.loading.set(true);
    this.failed.set(false);
    try {
      const entries = await this.service.list(company, order);
      if (request === this.request) this.entries.set(entries);
    } catch {
      if (request === this.request) this.failed.set(true);
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  async issue(stage: AcceptanceStage): Promise<void> {
    if (
      this.saving() ||
      this.loading() ||
      !(stage === 'pickup' ? this.canIssuePickup() : this.canIssueIntake())
    )
      return;
    const request = this.request;
    this.saving.set(true);
    this.notice.set(null);
    try {
      await this.service.issue(this.company(), this.order(), stage);
      if (request !== this.request) return;
      this.notice.set({ text: 'Link de confirmação gerado.', tone: 'success' });
      await this.load();
    } catch (error) {
      if (request === this.request)
        this.notice.set({
          text: error instanceof Error ? error.message : 'Não foi possível gerar o link.',
          tone: 'error',
        });
    } finally {
      this.saving.set(false);
    }
  }

  link(token: string): string {
    return new URL(this.location.prepareExternalUrl(`/aceite#${token}`), this.document.baseURI)
      .href;
  }

  share(entry: OrderAcceptance): string | null {
    const link = this.link(entry.token);
    const phone = this.phone();
    if (!phone || ['localhost', '127.0.0.1', '[::1]'].includes(new URL(link).hostname)) return null;
    const action =
      entry.stage === 'intake'
        ? 'confirme a conferência de entrada do aparelho'
        : 'confirme a retirada do aparelho';
    return whatsappUrl(phone, `Olá! Por favor, ${action} neste link: ${link}`);
  }

  async copy(token: string): Promise<void> {
    try {
      const clipboard = this.document.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error();
      await clipboard.writeText(this.link(token));
      this.notice.set({ text: 'Link copiado.', tone: 'success' });
    } catch {
      this.notice.set({ text: 'Selecione e copie o endereço no campo do link.', tone: 'info' });
    }
  }
}
