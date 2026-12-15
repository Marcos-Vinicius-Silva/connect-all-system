import { DatePipe, DOCUMENT, Location } from '@angular/common';
import { Component, effect, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  OrderQuotes,
  quoteMoney,
  quoteStates,
  quoteTotal,
  type OrderQuote,
} from '../../core/services/order-quotes';
import { whatsappUrl } from '../../core/utils/whatsapp';
import { AlertBanner, type AlertMessage } from '../../shared/alert-banner';

@Component({
  selector: 'app-order-quote',
  imports: [AlertBanner, DatePipe, ReactiveFormsModule],
  styleUrl: './quote.scss',
  template: `
    <section class="quote-card" aria-labelledby="order-quote-title">
      <h2 id="order-quote-title" tabindex="-1">Orçamento da OS</h2>
      @if (notice(); as message) {
        <app-alert-banner [tone]="message.tone" [message]="message.text" />
      }
      <button type="button" (click)="load()" [disabled]="loading() || saving()">
        Atualizar respostas
      </button>
      @if (loading()) {
        <p role="status">Carregando orçamentos.</p>
      } @else if (failed()) {
        <app-alert-banner message="Não foi possível carregar os orçamentos." />
      } @else {
        @for (quote of quotes(); track quote.revision) {
          <details [open]="quote.revision === quotes()[0]?.revision">
            <summary>Versão {{ quote.revision }} · {{ stateLabel(quote) }}</summary>
            @if (quote.answered_at) {
              <p>Resposta em {{ quote.answered_at | date: 'dd/MM/yyyy HH:mm' }}</p>
            }
            <ul>
              @for (item of quote.items; track $index) {
                <li>
                  {{ item.quantity }} × {{ item.description }} ({{
                    item.kind === 'part' ? 'Peça' : 'Mão de obra'
                  }}) · {{ money(item.cents) }} por unidade
                  @if (item.similar_cents !== null) {
                    (Original) · Similar {{ money(item.similar_cents) }} por unidade
                    @if (quote.state === 'approved') {
                      · Escolhida:
                      {{ quote.similar_items?.includes($index) ? 'Similar' : 'Original' }}
                    }
                  }
                </li>
              }
            </ul>
            @if (quote.approved_total !== null) {
              <p><strong>Total aprovado</strong> {{ money(quote.approved_total) }}</p>
            } @else {
              <p><strong>Total com opções padrão</strong> {{ money(total(quote.items)) }}</p>
            }
            <label>Link da versão <input [value]="link(quote.token)" readonly /></label>
            <div class="quote-actions">
              <button type="button" (click)="copy(quote.token)">Copiar link</button>
              <a [href]="link(quote.token)" target="_blank" rel="noopener noreferrer"
                >Abrir consulta</a
              >
              @if (stateLabel(quote) === states.pending) {
                @if (share(quote.token); as url) {
                  <a [href]="url" target="_blank" rel="noopener noreferrer"
                    >Compartilhar no WhatsApp</a
                  >
                }
              }
            </div>
          </details>
        } @empty {
          <p>Nenhum orçamento publicado.</p>
        }
        @if (editable()) {
          @if (editing()) {
            <form [formGroup]="form" (ngSubmit)="publish()">
              <h3>{{ quotes().length ? 'Nova revisão' : 'Novo orçamento' }}</h3>
              @if (quotes()[0]?.state === 'pending') {
                <p>A publicação substitui a versão que está aguardando resposta.</p>
              }
              <div formArrayName="items" class="quote-items">
                @for (row of items.controls; track row; let index = $index) {
                  <fieldset [formGroupName]="index" [disabled]="saving()">
                    <legend>Item {{ index + 1 }}</legend>
                    <label
                      >Tipo
                      <select formControlName="kind">
                        <option value="part">Peça</option>
                        <option value="labor">Mão de obra</option>
                      </select>
                    </label>
                    <label
                      >Descrição <input formControlName="description" maxlength="200" required
                    /></label>
                    <label
                      >Quantidade
                      <input
                        type="number"
                        formControlName="quantity"
                        min="1"
                        max="999"
                        step="1"
                        required
                    /></label>
                    <label
                      >{{
                        row.controls.kind.value === 'part'
                          ? 'Preço unitário da peça (R$; original se houver similar)'
                          : 'Preço unitário da mão de obra (R$)'
                      }}
                      <input
                        type="number"
                        formControlName="price"
                        min="0"
                        max="999999.99"
                        step="0.01"
                        required
                      />
                    </label>
                    @if (row.controls.kind.value === 'part') {
                      <label
                        >Preço unitário da peça similar (R$, opcional)
                        <input
                          type="number"
                          formControlName="similar"
                          min="0"
                          max="999999.99"
                          step="0.01"
                        />
                      </label>
                    }
                    <button
                      type="button"
                      (click)="items.removeAt(index)"
                      [disabled]="items.length === 1"
                    >
                      Remover item
                    </button>
                  </fieldset>
                }
              </div>
              <div class="quote-actions">
                <button
                  type="button"
                  (click)="addItem()"
                  [disabled]="items.length >= 50 || saving()"
                >
                  Adicionar item
                </button>
                <button type="submit" class="primary" [disabled]="form.invalid || saving()">
                  {{ saving() ? 'Publicando.' : 'Publicar orçamento' }}
                </button>
                <button type="button" (click)="editing.set(false)" [disabled]="saving()">
                  Cancelar edição
                </button>
              </div>
            </form>
          } @else {
            <button type="button" class="primary" (click)="start()">
              {{ quotes().length ? 'Criar revisão' : 'Montar orçamento' }}
            </button>
          }
        }
      }
    </section>
  `,
})
export class OrderQuotePanel {
  private readonly service = inject(OrderQuotes);
  private readonly fb = inject(FormBuilder);
  private readonly document = inject(DOCUMENT);
  private readonly location = inject(Location);
  private request = 0;

  readonly company = input.required<string>();
  readonly order = input.required<string>();
  readonly phone = input<string | null>(null);
  readonly editable = input.required<boolean>();
  readonly closed = input.required<boolean>();
  readonly quotes = signal<OrderQuote[]>([]);
  readonly notice = signal<AlertMessage | null>(null);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly saving = signal(false);
  readonly editing = signal(false);
  readonly money = quoteMoney;
  readonly states = quoteStates;
  readonly total = quoteTotal;
  readonly items = this.fb.array([this.makeItem()]);
  readonly form = this.fb.group({ items: this.items });

  constructor() {
    effect(() => {
      this.editing.set(false);
      this.notice.set(null);
      this.quotes.set([]);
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
      const quotes = await this.service.list(company, order);
      if (request === this.request) this.quotes.set(quotes);
    } catch {
      if (request === this.request) this.failed.set(true);
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  stateLabel(quote: OrderQuote): string {
    return quoteStates[quote.state === 'pending' && this.closed() ? 'closed' : quote.state];
  }

  start(): void {
    this.items.clear();
    for (const item of this.quotes()[0]?.items ?? []) {
      const row = this.makeItem();
      row.setValue({
        kind: item.kind,
        description: item.description,
        quantity: item.quantity,
        price: item.cents / 100,
        similar: item.similar_cents === null ? null : item.similar_cents / 100,
      });
      this.items.push(row);
    }
    if (!this.items.length) this.addItem();
    this.editing.set(true);
  }

  addItem(): void {
    this.items.push(this.makeItem());
  }

  async publish(): Promise<void> {
    if (!this.editable() || this.form.invalid || this.saving() || this.loading()) return;
    const items = this.items
      .getRawValue()
      .map(({ kind, description, quantity, price, similar }) => ({
        kind,
        description: description.trim(),
        quantity: quantity!,
        cents: Math.round(price! * 100),
        similar_cents: kind === 'part' && similar !== null ? Math.round(similar * 100) : null,
      }));
    const request = this.request;
    this.saving.set(true);
    this.notice.set(null);
    try {
      await this.service.publish(this.company(), this.order(), items);
      if (request !== this.request) return;
      this.editing.set(false);
      this.notice.set({
        text: 'Orçamento publicado. O link está disponível na nova versão.',
        tone: 'success',
      });
      await this.load();
    } catch {
      if (request === this.request)
        this.notice.set({ text: 'Não foi possível publicar o orçamento.', tone: 'error' });
    } finally {
      this.saving.set(false);
    }
  }

  link(token: string): string {
    return new URL(this.location.prepareExternalUrl(`/orcamento#${token}`), this.document.baseURI)
      .href;
  }

  share(token: string): string | null {
    const url = this.link(token);
    const phone = this.phone();
    return phone && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)
      ? whatsappUrl(
          phone,
          `Olá! Confira o orçamento do reparo e envie sua resposta por este link: ${url}`,
        )
      : null;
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

  private makeItem() {
    const amount = [
      Validators.min(0),
      Validators.max(999999.99),
      Validators.pattern(/^\d+(?:\.\d{1,2})?$/),
    ];
    return this.fb.group({
      kind: this.fb.nonNullable.control<'part' | 'labor'>('part'),
      description: this.fb.nonNullable.control('', [
        Validators.required,
        Validators.maxLength(200),
        Validators.pattern(/\S/),
      ]),
      quantity: this.fb.control<number | null>(1, [
        Validators.required,
        Validators.min(1),
        Validators.max(999),
        Validators.pattern(/^\d+$/),
      ]),
      price: this.fb.control<number | null>(null, [Validators.required, ...amount]),
      similar: this.fb.control<number | null>(null, amount),
    });
  }
}
