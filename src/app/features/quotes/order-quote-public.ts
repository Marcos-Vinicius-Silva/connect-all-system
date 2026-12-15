import { DatePipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import {
  OrderQuotes,
  quoteMoney,
  quoteStates,
  quoteTotal,
  type PublicQuote,
  type QuoteDecision,
} from '../../core/services/order-quotes';
import { AlertBanner } from '../../shared/alert-banner';

@Component({
  imports: [AlertBanner, DatePipe, ReactiveFormsModule],
  styleUrl: './quote.scss',
  template: `
    <main class="quote-public">
      <section class="quote-card" aria-labelledby="public-quote-title">
        <h1 id="public-quote-title">Orçamento do reparo</h1>
        @if (loading()) {
          <p role="status">Consultando orçamento.</p>
        } @else if (failed()) {
          <app-alert-banner message="Não foi possível consultar o orçamento." />
          <button type="button" (click)="load()">Tentar novamente</button>
        } @else if (result(); as quote) {
          <p>
            {{ quote.company_name }} · OS {{ quote.order_number.toString().padStart(5, '0') }} ·
            Versão {{ quote.revision }}
          </p>
          <p>
            <strong>{{ states[quote.state] }}</strong>
            @if (quote.answered_at) {
              · {{ quote.answered_at | date: 'dd/MM/yyyy HH:mm' }}
            }
          </p>
          @if (answerFailed()) {
            <app-alert-banner
              message="Não foi possível confirmar o envio. Confira o status e tente novamente se o orçamento ainda estiver aguardando resposta."
            />
          }
          <form [formGroup]="form" (ngSubmit)="answer('approved')">
            <div formArrayName="choices" class="quote-items">
              @for (item of quote.items; track $index) {
                <fieldset [disabled]="sending()">
                  <legend>{{ item.description }}</legend>
                  <p>
                    {{ item.kind === 'part' ? 'Peça' : 'Mão de obra' }} · {{ item.quantity }} un.
                  </p>
                  @if (item.similar_cents !== null) {
                    @if (quote.state === 'pending') {
                      <label
                        >Opção de peça
                        <select [formControlName]="$index">
                          <option value="original">
                            Original · {{ money(item.cents) }} por un.
                          </option>
                          <option value="similar">
                            Similar · {{ money(item.similar_cents) }} por un.
                          </option>
                        </select>
                      </label>
                    } @else if (quote.state === 'approved') {
                      @if (quote.similar_items?.includes($index)) {
                        <p>Similar · {{ money(item.similar_cents) }} por un.</p>
                      } @else {
                        <p>Original · {{ money(item.cents) }} por un.</p>
                      }
                    } @else {
                      <p>Original · {{ money(item.cents) }} por un.</p>
                      <p>Similar · {{ money(item.similar_cents) }} por un.</p>
                    }
                  } @else {
                    <p>{{ money(item.cents) }} por un.</p>
                  }
                </fieldset>
              }
            </div>
            @if (quote.state === 'pending') {
              <p aria-live="polite">
                <strong>Total do orçamento</strong> {{ money(total(quote.items, selected())) }}
              </p>
              @if (confirmDecline()) {
                <p>Confirma a recusa deste orçamento?</p>
                <div class="quote-actions">
                  <button type="button" (click)="answer('declined')" [disabled]="sending()">
                    Confirmar recusa
                  </button>
                  <button type="button" (click)="confirmDecline.set(false)" [disabled]="sending()">
                    Voltar
                  </button>
                </div>
              } @else {
                <div class="quote-actions">
                  <button type="submit" class="primary" [disabled]="sending()">
                    Aprovar orçamento
                  </button>
                  <button type="button" (click)="confirmDecline.set(true)" [disabled]="sending()">
                    Recusar orçamento
                  </button>
                </div>
              }
              @if (sending()) {
                <p role="status">Registrando resposta.</p>
              }
            } @else if (quote.approved_total !== null) {
              <p><strong>Total aprovado</strong> {{ money(quote.approved_total) }}</p>
            }
          </form>
        } @else {
          <app-alert-banner
            tone="warning"
            message="Orçamento não encontrado. Confira o link recebido da assistência."
          />
        }
      </section>
    </main>
  `,
})
export class OrderQuotePublic {
  private readonly service = inject(OrderQuotes);
  private readonly fragment = toSignal(inject(ActivatedRoute).fragment);
  private readonly fb = inject(FormBuilder).nonNullable;
  private request = 0;

  readonly choices = this.fb.array<string>([]);
  readonly form = this.fb.group({ choices: this.choices });
  readonly result = signal<PublicQuote | null>(null);
  readonly failed = signal(false);
  readonly answerFailed = signal(false);
  readonly loading = signal(true);
  readonly sending = signal(false);
  readonly confirmDecline = signal(false);
  readonly states = quoteStates;
  readonly total = quoteTotal;
  readonly money = quoteMoney;

  constructor() {
    effect(() => {
      this.answerFailed.set(false);
      void this.load();
    });
  }

  selected(): number[] {
    return this.choices
      .getRawValue()
      .flatMap((value, index) => (value === 'similar' ? [index] : []));
  }

  async load(): Promise<void> {
    const token = this.fragment();
    const request = ++this.request;
    this.result.set(null);
    this.failed.set(false);
    this.confirmDecline.set(false);
    this.loading.set(true);
    try {
      if (!token || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(token)) return;
      const result = await this.service.lookup(token);
      if (request !== this.request) return;
      this.choices.clear();
      for (const item of result?.items ?? []) {
        this.choices.push(this.fb.control(item.similar_cents === null ? '' : 'original'));
      }
      this.result.set(result);
    } catch {
      if (request === this.request) this.failed.set(true);
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  async answer(decision: QuoteDecision): Promise<void> {
    const token = this.fragment();
    if (
      !token ||
      this.sending() ||
      this.result()?.state !== 'pending' ||
      (decision === 'approved' && this.confirmDecline())
    )
      return;
    const request = this.request;
    this.sending.set(true);
    this.answerFailed.set(false);
    try {
      await this.service.answer(token, decision, decision === 'approved' ? this.selected() : []);
    } catch {
      if (request === this.request) this.answerFailed.set(true);
    } finally {
      if (request === this.request) await this.load();
      this.sending.set(false);
    }
  }
}
