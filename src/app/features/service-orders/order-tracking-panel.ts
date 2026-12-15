import { DOCUMENT, Location } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { OrderTracking } from '../../core/services/order-tracking';
import { whatsappUrl } from '../../core/utils/whatsapp';
import { AlertBanner, type AlertMessage } from '../../shared/alert-banner';

@Component({
  selector: 'app-order-tracking',
  imports: [AlertBanner, ReactiveFormsModule],
  template: `
    <section class="tracking-card" aria-labelledby="order-tracking-title">
      <h2 id="order-tracking-title">Acompanhamento pelo cliente</h2>
      @if (loading()) {
        <p role="status">Carregando acompanhamento.</p>
      } @else if (failed()) {
        <app-alert-banner message="Não foi possível carregar o acompanhamento." />
        <button type="button" (click)="load()">Tentar novamente</button>
      } @else {
        @if (editable()) {
          <form (ngSubmit)="save()">
            <label>
              Previsão de retirada (opcional)
              <input type="date" [formControl]="pickupDate" max="9999-12-31" />
            </label>
            <button class="primary" type="submit" [disabled]="saving() || pickupDate.invalid">
              {{
                saving() ? 'Salvando.' : url() ? 'Salvar previsão' : 'Gerar link de acompanhamento'
              }}
            </button>
          </form>
        } @else if (!url()) {
          <p>Nenhum link de acompanhamento foi gerado para esta OS.</p>
        }

        @if (url(); as link) {
          <label>Link para o cliente <input [value]="link" readonly /></label>
          <div class="tracking-actions">
            <button type="button" (click)="copy(link)">Copiar link</button>
            <a [href]="link" target="_blank" rel="noopener noreferrer">Abrir consulta</a>
            @if (shareUrl(); as share) {
              <a [href]="share" target="_blank" rel="noopener noreferrer">
                <i class="bi bi-whatsapp" aria-hidden="true"></i> Compartilhar no WhatsApp
              </a>
            }
          </div>
          @if (localLink()) {
            <p>Use a versão publicada do sistema para compartilhar o link com o cliente.</p>
          }
        }
      }
      @if (message(); as notice) {
        <app-alert-banner [message]="notice.text" [tone]="notice.tone" />
      }
    </section>
  `,
})
export class OrderTrackingPanel {
  private readonly service = inject(OrderTracking);
  private readonly document = inject(DOCUMENT);
  private readonly location = inject(Location);
  private request = 0;

  readonly company = input.required<string>();
  readonly order = input.required<string>();
  readonly phone = input<string | null>(null);
  readonly editable = input.required<boolean>();
  readonly pickupDate = new FormControl('', {
    nonNullable: true,
    validators: [Validators.pattern(/^(?!0000)\d{4}-\d{2}-\d{2}$/)],
  });
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly saving = signal(false);
  readonly message = signal<AlertMessage | null>(null);
  readonly url = signal('');
  readonly localLink = computed(() => {
    const url = this.url();
    return url ? ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) : false;
  });
  readonly shareUrl = computed(() => {
    const link = this.url();
    const phone = this.phone();
    return link && phone && !this.localLink()
      ? whatsappUrl(phone, `Olá! Acompanhe sua ordem de serviço por este link: ${link}`)
      : null;
  });

  constructor() {
    effect(() => void this.load());
  }

  async load(): Promise<void> {
    const company = this.company();
    const order = this.order();
    const request = ++this.request;
    this.loading.set(true);
    this.failed.set(false);
    this.message.set(null);
    this.url.set('');
    this.pickupDate.reset();
    try {
      const settings = await this.service.read(company, order);
      if (request !== this.request || !settings) return;
      this.pickupDate.setValue(settings.pickup_on ?? '');
      this.showLink(settings.token);
    } catch {
      if (request === this.request) this.failed.set(true);
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  async save(): Promise<void> {
    if (
      !this.editable() ||
      this.loading() ||
      this.failed() ||
      this.saving() ||
      this.pickupDate.invalid
    )
      return;
    const request = this.request;
    this.saving.set(true);
    this.message.set(null);
    try {
      const token = await this.service.save(
        this.company(),
        this.order(),
        this.pickupDate.value || null,
      );
      if (request !== this.request) return;
      this.showLink(token);
      this.message.set({ text: 'Acompanhamento salvo.', tone: 'success' });
    } catch {
      if (request === this.request) {
        this.message.set({ text: 'Não foi possível salvar o acompanhamento.', tone: 'error' });
      }
    } finally {
      this.saving.set(false);
    }
  }

  async copy(link: string): Promise<void> {
    try {
      const clipboard = this.document.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error();
      await clipboard.writeText(link);
      this.message.set({ text: 'Link copiado.', tone: 'success' });
    } catch {
      this.message.set({ text: 'Selecione e copie o endereço no campo do link.', tone: 'info' });
    }
  }

  private showLink(token: string): void {
    const path = this.location.prepareExternalUrl(`/acompanhar#${token}`);
    this.url.set(new URL(path, this.document.baseURI).href);
  }
}
