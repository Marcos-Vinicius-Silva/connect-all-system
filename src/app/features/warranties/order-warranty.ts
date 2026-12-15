import { AlertBanner, type AlertMessage } from '../../shared/alert-banner';
import { DOCUMENT, Location } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Warranties } from '../../core/services/warranties';
import { whatsappUrl } from '../../core/utils/whatsapp';

@Component({
  selector: 'app-order-warranty',
  imports: [AlertBanner, ReactiveFormsModule],
  template: `
    <section class="warranty-card" aria-labelledby="warranty-title">
      <h2 id="warranty-title">Garantia da OS</h2>
      @if (loading()) {
        <p role="status">Carregando garantia…</p>
      } @else if (loadFailed()) {
        <app-alert-banner message="Não foi possível carregar a garantia." />
        <button type="button" (click)="load()">Tentar novamente</button>
      } @else {
        <form [formGroup]="form" (ngSubmit)="save()">
          <div class="warranty-dates">
            <label>Início <input type="date" formControlName="starts_on" required /></label>
            <label>Fim <input type="date" formControlName="ends_on" required /></label>
          </div>
          <label>
            Cobertura visível para o cliente
            <textarea rows="3" maxlength="1000" formControlName="coverage" required></textarea>
          </label>
          <button class="primary" type="submit" [disabled]="form.invalid || saving()">
            {{ saving() ? 'Salvando…' : 'Salvar garantia' }}
          </button>
        </form>
        @if (url(); as link) {
          <label>Link para o cliente <input [value]="link" readonly /></label>
          <div class="warranty-actions">
            <button type="button" (click)="copy(link)">Copiar link</button>
            <a [href]="link" target="_blank" rel="noopener">Abrir consulta</a>
            @if (shareUrl(); as share) {
              <a [href]="share" target="_blank" rel="noopener noreferrer">
                <i class="bi bi-whatsapp" aria-hidden="true"></i> Compartilhar no WhatsApp
              </a>
            }
          </div>
          @if (localLink()) {
            <p class="muted">
              Este endereço é local. Use a versão publicada para compartilhar a garantia.
            </p>
          }
        }
      }
      @if (message(); as notice) {
        <app-alert-banner [message]="notice.text" [tone]="notice.tone" />
      }
    </section>
  `,
})
export class OrderWarranty {
  private readonly warranties = inject(Warranties);
  private readonly document = inject(DOCUMENT);
  private readonly location = inject(Location);
  private request = 0;

  readonly company = input.required<string>();
  readonly order = input.required<string>();
  readonly form = inject(FormBuilder).nonNullable.group({
    starts_on: ['', Validators.required],
    ends_on: ['', Validators.required],
    coverage: ['', [Validators.required, Validators.maxLength(1000)]],
  });
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly loadFailed = signal(false);
  readonly message = signal<AlertMessage | null>(null);
  readonly url = signal('');
  readonly phone = input<string | null>(null);
  readonly localLink = computed(() => {
    const link = this.url();
    return link ? ['localhost', '127.0.0.1', '[::1]'].includes(new URL(link).hostname) : false;
  });
  readonly shareUrl = computed(() => {
    const link = this.url();
    const phone = this.phone();
    return link && phone && !this.localLink()
      ? whatsappUrl(phone, `Olá! Consulte a garantia do seu serviço neste link: ${link}`)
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
    this.loadFailed.set(false);
    this.message.set(null);
    this.url.set('');
    this.form.reset();
    try {
      const warranty = await this.warranties.read(company, order);
      if (request !== this.request || !warranty) return;
      this.form.patchValue(warranty);
      this.showLink(warranty.token);
    } catch {
      if (request === this.request) this.loadFailed.set(true);
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  async save(): Promise<void> {
    if (this.form.invalid || this.saving()) return;
    const terms = this.form.getRawValue();
    if (terms.ends_on < terms.starts_on || !terms.coverage.trim()) {
      this.message.set({
        text: 'Confira as datas e informe o que a garantia cobre.',
        tone: 'warning',
      });
      return;
    }

    const request = this.request;
    this.saving.set(true);
    this.message.set(null);
    try {
      const token = await this.warranties.save(this.company(), this.order(), terms);
      if (request === this.request) {
        this.showLink(token);
        this.message.set({ text: 'Garantia salva.', tone: 'success' });
      }
    } catch {
      if (request === this.request)
        this.message.set({ text: 'Não foi possível salvar a garantia.', tone: 'error' });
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
    const path = this.location.prepareExternalUrl(`/garantia#${token}`);
    this.url.set(new URL(path, this.document.baseURI).href);
  }
}
