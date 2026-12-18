import { DOCUMENT, Location } from '@angular/common';
import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { OrderTracking } from '../../core/services/order-tracking';
import {
  Warranties,
  type WarrantyFlowContext,
  type WarrantyFlowPhoto,
} from '../../core/services/warranties';
import { todayBrasiliaDate } from '../../core/utils/payment-receipt';
import {
  buildWarrantyDocumentHtml,
  countExitChecklist,
  defaultWarrantyCoverage,
  defaultWarrantyWindow,
  exitChecklistCategories,
  mergeExitChecklistItems,
  type ExitChecklistItem,
  type ExitChecklistItemStatus,
} from '../../core/utils/warranty-print-templates';
import { whatsappUrl } from '../../core/utils/whatsapp';

export type PostPaymentStage = 'checklist' | 'print' | 'whatsapp';

@Component({
  selector: 'app-warranty-post-payment-flow',
  styleUrl: './warranty-post-payment-flow.scss',
  template: `
    <div class="wf-shell">
      <header class="wf-header">
        <div class="wf-title">
          <span class="wf-badge" [class.wa]="stage() === 'whatsapp'" aria-hidden="true">
            <i class="bi" [class.bi-printer]="stage() !== 'whatsapp'" [class.bi-whatsapp]="stage() === 'whatsapp'"></i>
          </span>
          <h2 id="receipt-dialog-title">
            {{ stage() === 'whatsapp' ? 'Enviar via WhatsApp' : 'Imprimir Garantia' }}
          </h2>
        </div>
        <button
          type="button"
          class="wf-close"
          aria-label="Fechar garantia"
          [disabled]="saving()"
          (click)="closeFlow.emit()"
        >
          <i class="bi bi-x-lg" aria-hidden="true"></i>
        </button>
      </header>

      <div class="wf-body">
        @if (errorMessage(); as err) {
          <p class="wf-alert err" role="alert">{{ err }}</p>
        }
        @if (infoMessage(); as info) {
          <p class="wf-alert" role="status">{{ info }}</p>
        }

        @if (loading()) {
          <p class="wf-copy" role="status">Preparando checklist e garantia…</p>
        } @else if (stage() === 'checklist') {
          <div class="wf-hero">
            <span class="wf-hero-icon" aria-hidden="true">
              <i class="bi bi-clipboard2-check"></i>
            </span>
            <h3>Realizar checklist de saída</h3>
            <p>
              Antes de emitir a garantia da OS #{{ paddedOrderNumber() }}, registre o estado do
              aparelho na retirada pelo cliente.
            </p>
          </div>

          <div class="wf-counters" aria-label="Resumo do checklist de saída">
            <div class="wf-counter ok">
              <strong>{{ counts().checked }}</strong>
              <span>CONFERIDOS</span>
            </div>
            <div class="wf-counter warn">
              <strong>{{ counts().attention }}</strong>
              <span>ATENÇÃO</span>
            </div>
            <div class="wf-counter idle">
              <strong>{{ counts().untested }}</strong>
              <span>NÃO TESTADOS</span>
            </div>
          </div>

          <section class="wf-card soft-blue" aria-label="Categoria do checklist">
            <div class="wf-row">
              <strong>
                <i class="bi bi-sliders" aria-hidden="true"></i>
                Checklist da categoria {{ category() }}
              </strong>
              <select
                class="wf-select"
                style="width:auto;min-height:2.1rem"
                aria-label="Categoria do aparelho"
                [value]="category()"
                (change)="changeCategory($event)"
              >
                @for (cat of categories; track cat) {
                  <option [value]="cat">{{ cat }}</option>
                }
              </select>
            </div>
            <p class="wf-copy">
              Os itens adicionados aqui entram no checklist de saída desta categoria na sua loja.
            </p>
          </section>

          <section class="wf-card" aria-label="Adicionar item ao checklist">
            <label class="wf-kicker" for="new-exit-item">Adicionar item nesta categoria</label>
            <input
              id="new-exit-item"
              class="wf-input"
              type="text"
              maxlength="160"
              [value]="newItemLabel()"
              (input)="newItemLabel.set(inputVal($event))"
              placeholder="Ex.: Cliente conferiu alto-falante"
            />
            <button
              type="button"
              class="wf-btn blue"
              [disabled]="newItemLabel().trim().length < 2 || saving()"
              (click)="addCustomItem()"
            >
              <i class="bi bi-plus-lg" aria-hidden="true"></i> Adicionar
            </button>
          </section>

          @for (item of checklistItems(); track item.label; let idx = $index) {
            <article
              class="wf-card"
              [class.item-ok]="item.status === 'checked'"
              [class.item-warn]="item.status === 'attention'"
            >
              <div>
                <strong>{{ item.label }}</strong>
                <p class="wf-copy">Confirme este ponto na retirada do aparelho.</p>
              </div>
              <div class="status-pills" role="group" [attr.aria-label]="'Situação de ' + item.label">
                <button
                  type="button"
                  [class.active-ok]="item.status === 'checked'"
                  (click)="setItemStatus(idx, 'checked')"
                >
                  CONFERIDO
                </button>
                <button
                  type="button"
                  [class.active-warn]="item.status === 'attention'"
                  (click)="setItemStatus(idx, 'attention')"
                >
                  ATENÇÃO
                </button>
                <button
                  type="button"
                  [class.active-idle]="item.status === 'untested'"
                  (click)="setItemStatus(idx, 'untested')"
                >
                  NÃO TESTADO
                </button>
              </div>
              @if (item.status === 'attention') {
                <input
                  class="wf-input"
                  type="text"
                  maxlength="500"
                  [value]="item.notes ?? ''"
                  (input)="setItemNotes(idx, inputVal($event))"
                  placeholder="Descreva o detalhe observado (opcional)"
                />
              }
            </article>
          }

          <section class="wf-card" aria-labelledby="exit-sig-title">
            <strong id="exit-sig-title" class="wf-kicker">
              <i class="bi bi-pen" aria-hidden="true"></i> Assinatura do checklist de saída
            </strong>
            <p class="wf-copy">
              Confirma que o cliente conferiu o aparelho e concorda com os itens e observações
              registrados na retirada.
            </p>
            @if (signaturePadOpen()) {
              <svg
                #sigSvg
                class="sig-canvas"
                viewBox="0 0 360 140"
                role="img"
                aria-label="Área de assinatura de saída"
                (pointerdown)="startStroke($event)"
                (pointermove)="moveStroke($event)"
                (pointerup)="endStroke()"
                (pointercancel)="endStroke()"
              >
                @for (stroke of strokes(); track $index) {
                  <polyline
                    [attr.points]="stroke"
                    fill="none"
                    stroke="#111827"
                    stroke-width="2.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                }
              </svg>
              <div class="wf-row">
                <button type="button" class="wf-btn inline" (click)="clearSignaturePad()">
                  Limpar
                </button>
                <button
                  type="button"
                  class="wf-btn blue inline"
                  [disabled]="!strokes().length"
                  (click)="applySignature()"
                >
                  Aplicar assinatura
                </button>
              </div>
            } @else if (signatureDataUrl(); as sig) {
              <img class="sig-preview" [src]="sig" alt="Assinatura coletada" />
              <div class="wf-row">
                <button type="button" class="wf-btn inline" (click)="openSignaturePad()">
                  Refazer assinatura
                </button>
                <button type="button" class="wf-btn inline" (click)="removeSignature()">
                  Remover
                </button>
              </div>
            } @else {
              <button type="button" class="dashed-btn" (click)="openSignaturePad()">
                Coletar assinatura de saída
              </button>
            }
          </section>

          <section class="wf-card" aria-labelledby="delivery-photos-title">
            <div class="wf-row">
              <strong id="delivery-photos-title" class="wf-kicker">
                <i class="bi bi-camera" aria-hidden="true"></i> Fotos da entrega
              </strong>
              <label class="wf-btn blue inline">
                <i class="bi bi-upload" aria-hidden="true"></i>
                {{ uploadingPhotos() ? 'Enviando…' : 'Adicionar' }}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  [disabled]="uploadingPhotos() || saving()"
                  (change)="onDeliveryPhotosSelected($event)"
                />
              </label>
            </div>
            <p class="wf-copy">
              Opcional. Registre o aparelho no momento da retirada para aparecer em uma seção
              própria no PDF de garantia.
            </p>
            @if (deliveryPhotoUrls().length) {
              <div class="photo-grid">
                @for (url of deliveryPhotoUrls(); track url) {
                  <img [src]="url" alt="Foto da entrega" />
                }
              </div>
            } @else {
              <div class="photo-empty">
                <i class="bi bi-camera" aria-hidden="true"></i>
                <span>Nenhuma foto da entrega anexada.</span>
              </div>
            }
          </section>
        } @else if (stage() === 'print') {
          <details class="wf-card soft-green">
            <summary class="wf-row" style="cursor:pointer">
              <span>
                <i class="bi bi-shield-check" aria-hidden="true"></i>
                <strong>PDF de garantia</strong> · {{ warrantyStartsOn() }} a {{ warrantyEndsOn() }}
              </span>
              <small>Editar termos</small>
            </summary>
            <div class="wf-row" style="margin-top:0.5rem">
              <label style="flex:1" class="wf-kicker">
                Início
                <input
                  class="wf-input"
                  type="date"
                  [value]="warrantyStartsOn()"
                  (input)="warrantyStartsOn.set(inputVal($event))"
                />
              </label>
              <label style="flex:1" class="wf-kicker">
                Fim
                <input
                  class="wf-input"
                  type="date"
                  [value]="warrantyEndsOn()"
                  (input)="warrantyEndsOn.set(inputVal($event))"
                />
              </label>
            </div>
            <label class="wf-kicker">
              Termos de cobertura
              <textarea
                class="wf-textarea"
                maxlength="1000"
                [value]="warrantyCoverage()"
                (input)="warrantyCoverage.set(inputVal($event))"
              ></textarea>
            </label>
            <button
              type="button"
              class="wf-btn green inline"
              [disabled]="saving()"
              (click)="persistWarranty()"
            >
              Salvar termos da garantia
            </button>
          </details>

          <button type="button" class="print-card" (click)="printDocument('a4', true)">
            <span class="print-card-icon" aria-hidden="true">
              <i class="bi bi-file-earmark-text"></i>
            </span>
            <strong>Padrão A4</strong>
            <small>PDF completo com termos detalhados</small>
          </button>

          <button type="button" class="print-card" (click)="printDocument('thermal', false)">
            <span class="print-card-icon thermal" aria-hidden="true">
              <i class="bi bi-receipt"></i>
            </span>
            <strong>Recibo Térmico</strong>
            <small>Cupom simplificado (80mm/58mm)</small>
          </button>

          <button type="button" class="print-card wa-card" (click)="stage.set('whatsapp')">
            <span class="print-card-icon wa" aria-hidden="true">
              <i class="bi bi-whatsapp"></i>
            </span>
            <strong>Enviar pelo WhatsApp</strong>
            <small>Enviar garantia e acompanhamento</small>
          </button>
        } @else {
          <section class="wf-card">
            <strong>{{ context()?.order?.client_name || 'Cliente' }}</strong>
            <p class="wf-copy">
              OS #{{ paddedOrderNumber() }}
              @if (context()?.order?.device_model; as model) {
                • {{ model }}
              }
            </p>
            @if (!context()?.order?.client_phone) {
              <label class="wf-kicker" for="wa-phone-override">
                WhatsApp do cliente
                <input
                  id="wa-phone-override"
                  class="wf-input"
                  type="tel"
                  [value]="phoneOverride()"
                  (input)="phoneOverride.set(inputVal($event))"
                  placeholder="(11) 99999-9999"
                />
              </label>
            }
          </section>

          <section class="wf-card">
            <span class="wf-kicker">
              <i class="bi bi-link-45deg" aria-hidden="true"></i> Link de acompanhamento em tempo real
            </span>
            @if (trackingUrl(); as tUrl) {
              <input class="wf-input" [value]="tUrl" readonly aria-label="Link de acompanhamento" />
              <div class="wf-row">
                <button type="button" class="wf-btn inline" (click)="copyText(tUrl)">
                  <i class="bi bi-copy" aria-hidden="true"></i> Copiar
                </button>
                <a class="wf-btn inline" [href]="tUrl" target="_blank" rel="noopener">
                  <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i> Abrir
                </a>
              </div>
            } @else {
              <button
                type="button"
                class="wf-btn blue"
                [disabled]="saving()"
                (click)="generateTrackingLink()"
              >
                <i class="bi bi-link-45deg" aria-hidden="true"></i> Gerar Link de Acompanhamento
              </button>
            }
          </section>

          <section class="wf-card">
            <span class="wf-kicker">
              <i class="bi bi-file-earmark-pdf" aria-hidden="true"></i> PDF da OS
            </span>
            <label class="wf-row" style="cursor:pointer">
              <span>
                <input
                  type="checkbox"
                  [checked]="includePhotosInPdf()"
                  (change)="includePhotosInPdf.set(checkVal($event))"
                />
                Incluir fotos anexadas no PDF
              </span>
              <small>{{ totalPhotosCount() }} foto(s)</small>
            </label>
            <button
              type="button"
              class="wf-btn purple"
              (click)="generatePdfForWhatsapp()"
            >
              <i class="bi bi-file-earmark-text" aria-hidden="true"></i> Gerar PDF da OS
            </button>
          </section>

          <section class="wf-card">
            <span class="wf-kicker">
              <i class="bi bi-shield-check" aria-hidden="true"></i> Link de garantia
            </span>
            @if (warrantyUrl(); as wUrl) {
              <input class="wf-input" [value]="wUrl" readonly aria-label="Link de garantia" />
              <div class="wf-row">
                <button type="button" class="wf-btn amber inline" (click)="copyText(wUrl)">
                  <i class="bi bi-copy" aria-hidden="true"></i> Copiar
                </button>
                @if (directWarrantyWhatsappUrl(); as directWa) {
                  <a class="wf-btn green inline" [href]="directWa" target="_blank" rel="noopener noreferrer">
                    <i class="bi bi-whatsapp" aria-hidden="true"></i> Enviar
                  </a>
                }
                <a class="wf-btn inline" [href]="wUrl" target="_blank" rel="noopener">
                  <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i>
                </a>
              </div>
            } @else {
              <button
                type="button"
                class="wf-btn amber"
                [disabled]="saving()"
                (click)="persistWarranty()"
              >
                <i class="bi bi-shield-check" aria-hidden="true"></i> Gerar Link de Garantia
              </button>
            }
          </section>

          <section class="wf-card">
            <div class="wf-row">
              <span class="wf-kicker">
                <i class="bi bi-chat-dots" aria-hidden="true"></i> Prévia da mensagem
              </span>
              <button type="button" class="wf-btn inline" (click)="copyText(whatsappMessage())">
                <i class="bi bi-copy" aria-hidden="true"></i> Copiar
              </button>
            </div>
            <p class="wf-copy" style="white-space:pre-line">{{ whatsappMessage() }}</p>
          </section>

          @if (!pdfGenerated()) {
            <p class="wf-alert">
              <i class="bi bi-shield-exclamation" aria-hidden="true"></i>
              Gere o PDF antes de enviar caso queira anexá-lo na conversa.
            </p>
          }
        }
      </div>

      @if (stage() === 'checklist') {
        <footer class="wf-footer">
          <button
            type="button"
            class="wf-btn blue"
            [disabled]="loading() || saving()"
            (click)="saveChecklistAndContinue()"
          >
            <i class="bi bi-shield-check" aria-hidden="true"></i>
            {{ saving() ? 'Salvando…' : 'Continuar para garantia' }}
          </button>
          <button
            type="button"
            class="wf-btn"
            [disabled]="saving()"
            (click)="backToPayment.emit()"
          >
            <i class="bi bi-arrow-left" aria-hidden="true"></i> Voltar ao pagamento
          </button>
          <button
            type="button"
            class="wf-btn"
            [disabled]="loading() || saving()"
            (click)="skipChecklist()"
          >
            Pular
          </button>
        </footer>
      } @else if (stage() === 'print') {
        <footer class="wf-footer">
          <button type="button" class="wf-btn" (click)="closeFlow.emit()">Fechar</button>
          <button type="button" class="wf-btn" (click)="stage.set('checklist')">
            <i class="bi bi-arrow-left" aria-hidden="true"></i> Voltar
          </button>
        </footer>
      } @else {
        <footer class="wf-footer wa-actions">
          <button type="button" class="wf-btn" (click)="stage.set('print')">Cancelar</button>
          @if (justContactWhatsappUrl(); as contactHref) {
            <a class="wf-btn" [href]="contactHref" target="_blank" rel="noopener noreferrer">
              Apenas Contatar
            </a>
          } @else {
            <button type="button" class="wf-btn" disabled>Apenas Contatar</button>
          }
          @if (fullWhatsappUrl(); as sendHref) {
            <a class="wf-btn green" [href]="sendHref" target="_blank" rel="noopener noreferrer">
              <i class="bi bi-whatsapp" aria-hidden="true"></i> Enviar no WhatsApp
            </a>
          } @else {
            <button type="button" class="wf-btn green" disabled>Enviar no WhatsApp</button>
          }
        </footer>
      }
    </div>
  `,
})
export class WarrantyPostPaymentFlow {
  private readonly document = inject(DOCUMENT);
  private readonly location = inject(Location);
  private readonly warranties = inject(Warranties);
  private readonly tracking = inject(OrderTracking);
  private readonly sigSvg = viewChild<ElementRef<SVGSVGElement>>('sigSvg');
  private loadVersion = 0;
  private drawing = false;

  readonly company = input.required<string>();
  readonly orderId = input.required<string>();
  readonly orderNumber = input.required<number>();
  readonly initialStage = input<PostPaymentStage>('checklist');

  readonly backToPayment = output<void>();
  readonly closeFlow = output<void>();

  readonly stage = signal<PostPaymentStage>('checklist');
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly uploadingPhotos = signal(false);
  readonly errorMessage = signal('');
  readonly infoMessage = signal('');

  readonly context = signal<WarrantyFlowContext | null>(null);
  readonly categories = exitChecklistCategories;
  readonly category = signal<string>('Celular');
  readonly checklistItems = signal<ExitChecklistItem[]>([]);
  readonly newItemLabel = signal('');

  readonly signaturePadOpen = signal(false);
  readonly strokes = signal<string[]>([]);
  readonly signatureDataUrl = signal<string | null>(null);

  readonly photos = signal<WarrantyFlowPhoto[]>([]);
  readonly signedPhotoMap = signal<Map<string, string>>(new Map());

  readonly warrantyToken = signal('');
  readonly warrantyStartsOn = signal(todayBrasiliaDate());
  readonly warrantyEndsOn = signal(todayBrasiliaDate());
  readonly warrantyCoverage = signal('');

  readonly trackingToken = signal('');
  readonly includePhotosInPdf = signal(true);
  readonly pdfGenerated = signal(false);
  readonly phoneOverride = signal('');

  readonly paddedOrderNumber = computed(() => String(this.orderNumber()).padStart(5, '0'));
  readonly counts = computed(() => countExitChecklist(this.checklistItems()));
  readonly totalPhotosCount = computed(() => this.photos().length);
  readonly deliveryPhotoUrls = computed(() => {
    const map = this.signedPhotoMap();
    return this.photos()
      .filter((photo) => photo.photo_type === 'entrega')
      .map((photo) => map.get(photo.storage_path) ?? '')
      .filter(Boolean);
  });

  readonly warrantyUrl = computed(() => {
    const token = this.warrantyToken();
    if (!token) return '';
    const path = this.location.prepareExternalUrl(`/garantia#${token}`);
    return new URL(path, this.document.baseURI).href;
  });

  readonly trackingUrl = computed(() => {
    const token = this.trackingToken();
    if (!token) return '';
    const path = this.location.prepareExternalUrl(`/acompanhar#${token}`);
    return new URL(path, this.document.baseURI).href;
  });

  readonly effectivePhone = computed(
    () => this.context()?.order?.client_phone || this.phoneOverride().trim() || null,
  );

  readonly whatsappMessage = computed(() => {
    const firstName = (this.context()?.order?.client_name || 'cliente').trim().split(/\s+/)[0];
    const parts = [
      `Olá *${firstName}*! 🎉 Pagamento confirmado! Obrigado pela confiança.`,
    ];
    if (this.warrantyUrl()) {
      parts.push(`🛡️ Sua garantia digital (OS #${this.paddedOrderNumber()}): ${this.warrantyUrl()}`);
    }
    if (this.trackingUrl()) {
      parts.push(`🔗 Acompanhamento da OS: ${this.trackingUrl()}`);
    }
    parts.push('Qualquer coisa, estamos à disposição!');
    return parts.join('\n');
  });

  readonly fullWhatsappUrl = computed(() => {
    const phone = this.effectivePhone();
    return phone ? whatsappUrl(phone, this.whatsappMessage()) : null;
  });

  readonly justContactWhatsappUrl = computed(() => {
    const phone = this.effectivePhone();
    const firstName = (this.context()?.order?.client_name || 'cliente').trim().split(/\s+/)[0];
    return phone ? whatsappUrl(phone, `Olá ${firstName}! Aqui é da ${this.context()?.company_name || 'assistência'}.`) : null;
  });

  readonly directWarrantyWhatsappUrl = computed(() => {
    const phone = this.effectivePhone();
    const link = this.warrantyUrl();
    return phone && link
      ? whatsappUrl(phone, `Olá! Consulte a garantia da sua OS #${this.paddedOrderNumber()}: ${link}`)
      : null;
  });

  constructor() {
    effect(() => {
      const company = this.company();
      const orderId = this.orderId();
      this.stage.set(this.initialStage());
      void this.loadContext(company, orderId, 'Celular', true);
    });
  }

  async changeCategory(event: Event): Promise<void> {
    const nextCategory = this.inputVal(event);
    this.category.set(nextCategory);
    await this.loadContext(this.company(), this.orderId(), nextCategory, false);
  }

  async addCustomItem(): Promise<void> {
    const label = this.newItemLabel().trim();
    if (label.length < 2 || this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set('');
    try {
      const added = await this.warranties.addCategoryChecklistItem(
        this.company(),
        this.category(),
        label,
      );
      this.newItemLabel.set('');
      this.checklistItems.update((items) => {
        if (items.some((item) => item.label.toLowerCase() === added.label.toLowerCase())) {
          return items;
        }
        return [...items, { label: added.label, status: 'checked', notes: null }];
      });
    } catch (error) {
      this.errorMessage.set(
        error instanceof Error ? error.message : 'Não foi possível adicionar o item.',
      );
    } finally {
      this.saving.set(false);
    }
  }

  setItemStatus(index: number, status: ExitChecklistItemStatus): void {
    this.checklistItems.update((items) =>
      items.map((item, idx) => (idx === index ? { ...item, status } : item)),
    );
  }

  setItemNotes(index: number, notes: string): void {
    this.checklistItems.update((items) =>
      items.map((item, idx) => (idx === index ? { ...item, notes } : item)),
    );
  }

  openSignaturePad(): void {
    this.strokes.set([]);
    this.signaturePadOpen.set(true);
  }

  clearSignaturePad(): void {
    this.strokes.set([]);
  }

  removeSignature(): void {
    this.signatureDataUrl.set(null);
    this.strokes.set([]);
    this.signaturePadOpen.set(false);
  }

  startStroke(event: PointerEvent): void {
    const svg = this.sigSvg()?.nativeElement;
    if (!svg) return;
    svg.setPointerCapture(event.pointerId);
    this.drawing = true;
    const pt = this.svgPoint(svg, event);
    this.strokes.update((list) => [...list, `${pt.x},${pt.y}`]);
  }

  moveStroke(event: PointerEvent): void {
    if (!this.drawing) return;
    const svg = this.sigSvg()?.nativeElement;
    if (!svg) return;
    const pt = this.svgPoint(svg, event);
    this.strokes.update((list) => {
      if (!list.length) return list;
      const copy = [...list];
      copy[copy.length - 1] = `${copy[copy.length - 1]} ${pt.x},${pt.y}`;
      return copy;
    });
  }

  endStroke(): void {
    this.drawing = false;
  }

  applySignature(): void {
    const lines = this.strokes();
    if (!lines.length) return;
    const polylines = lines
      .map(
        (pts) =>
          `<polyline points="${pts}" fill="none" stroke="#111827" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`,
      )
      .join('');
    const svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 140" width="360" height="140">${polylines}</svg>`;
    const encoded = btoa(unescape(encodeURIComponent(svgMarkup)));
    this.signatureDataUrl.set(`data:image/svg+xml;base64,${encoded}`);
    this.signaturePadOpen.set(false);
  }

  async onDeliveryPhotosSelected(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement;
    const files = Array.from(inputEl.files ?? []);
    inputEl.value = '';
    if (!files.length || this.uploadingPhotos()) return;

    this.uploadingPhotos.set(true);
    this.errorMessage.set('');
    try {
      const uploaded = await this.warranties.uploadDeliveryPhotos(
        this.company(),
        this.orderId(),
        files,
      );
      const nextPhotos = [...this.photos(), ...uploaded];
      this.photos.set(nextPhotos);
      const signed = await this.warranties.signPhotoUrls(nextPhotos.map((p) => p.storage_path));
      this.signedPhotoMap.set(signed);
    } catch (error) {
      this.errorMessage.set(
        error instanceof Error ? error.message : 'Não foi possível anexar as fotos.',
      );
    } finally {
      this.uploadingPhotos.set(false);
    }
  }

  async saveChecklistAndContinue(): Promise<void> {
    if (this.saving()) return;
    if (this.signaturePadOpen() && this.strokes().length) {
      this.applySignature();
    }
    this.saving.set(true);
    this.errorMessage.set('');
    try {
      await this.warranties.saveExitChecklist(
        this.company(),
        this.orderId(),
        this.category(),
        this.checklistItems(),
        this.signatureDataUrl(),
      );
      await this.ensureWarrantyExists();
      this.stage.set('print');
    } catch (error) {
      this.errorMessage.set(
        error instanceof Error ? error.message : 'Não foi possível salvar o checklist de saída.',
      );
    } finally {
      this.saving.set(false);
    }
  }

  async skipChecklist(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set('');
    try {
      await this.ensureWarrantyExists();
      this.stage.set('print');
    } catch (error) {
      this.errorMessage.set(
        error instanceof Error ? error.message : 'Não foi possível preparar a garantia.',
      );
    } finally {
      this.saving.set(false);
    }
  }

  async persistWarranty(): Promise<void> {
    if (this.saving()) return;
    const startsOn = this.warrantyStartsOn();
    const endsOn = this.warrantyEndsOn();
    const coverage = this.warrantyCoverage().trim();
    if (!startsOn || !endsOn || endsOn < startsOn || !coverage) {
      this.errorMessage.set('Confira as datas e os termos de cobertura da garantia.');
      return;
    }
    this.saving.set(true);
    this.errorMessage.set('');
    this.infoMessage.set('');
    try {
      const token = await this.warranties.save(this.company(), this.orderId(), {
        starts_on: startsOn,
        ends_on: endsOn,
        coverage,
      });
      this.warrantyToken.set(token);
      this.infoMessage.set('Garantia atualizada.');
    } catch (error) {
      this.errorMessage.set(
        error instanceof Error ? error.message : 'Não foi possível salvar a garantia.',
      );
    } finally {
      this.saving.set(false);
    }
  }

  async generateTrackingLink(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.errorMessage.set('');
    try {
      const token = await this.tracking.save(this.company(), this.orderId(), null);
      this.trackingToken.set(token);
    } catch (error) {
      this.errorMessage.set(
        error instanceof Error ? error.message : 'Não foi possível gerar o link de acompanhamento.',
      );
    } finally {
      this.saving.set(false);
    }
  }

  generatePdfForWhatsapp(): void {
    this.pdfGenerated.set(true);
    this.printDocument('a4', this.includePhotosInPdf());
  }

  printDocument(mode: 'a4' | 'thermal', includePhotos: boolean): void {
    const ctx = this.context();
    if (!ctx) return;

    const map = this.signedPhotoMap();
    const photoUrls = includePhotos
      ? this.photos()
          .map((photo) => ({
            label:
              photo.photo_type === 'entrega'
                ? 'Foto da entrega'
                : photo.photo_type === 'antes'
                  ? 'Foto de entrada'
                  : 'Foto pós-reparo',
            url: map.get(photo.storage_path) ?? '',
          }))
          .filter((item) => Boolean(item.url))
      : [];

    const html = buildWarrantyDocumentHtml(mode, {
      companyName: ctx.company_name,
      orderNumber: ctx.order.number,
      createdAt: ctx.order.created_at,
      pickedUpAt: ctx.order.picked_up_at,
      clientName: ctx.order.client_name,
      clientPhone: this.effectivePhone(),
      clientDocument: ctx.order.client_document,
      deviceModel: ctx.order.device_model,
      problemDescription: ctx.order.problem_description,
      finalReport: ctx.order.final_report,
      items: ctx.order.items,
      subtotalCents: ctx.payment.subtotal,
      discountCents: ctx.payment.discount_cents,
      totalCents: ctx.payment.total,
      receivedCents: ctx.payment.received,
      giftDescription: ctx.payment.gift_description,
      responsibleName: ctx.payment.responsible_name,
      warrantyStartsOn: this.warrantyStartsOn(),
      warrantyEndsOn: this.warrantyEndsOn(),
      warrantyCoverage: this.warrantyCoverage(),
      warrantyUrl: this.warrantyUrl() || null,
      checklistCategory: this.category(),
      checklistItems: this.checklistItems(),
      customerSignatureSvg: this.signatureDataUrl(),
      photoUrls,
    });

    const win = this.document.defaultView?.open('', '_blank', 'width=860,height=900');
    if (!win) {
      this.errorMessage.set('Permita pop-ups no navegador para abrir a impressão do PDF.');
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  }

  async copyText(value: string): Promise<void> {
    this.infoMessage.set('');
    try {
      const clipboard = this.document.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error();
      await clipboard.writeText(value);
      this.infoMessage.set('Copiado para a área de transferência.');
    } catch {
      this.infoMessage.set('Selecione o texto no campo para copiar.');
    }
  }

  inputVal(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
  }

  checkVal(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  private svgPoint(svg: SVGSVGElement, event: PointerEvent): { x: number; y: number } {
    const rect = svg.getBoundingClientRect();
    const x = Math.round(((event.clientX - rect.left) / Math.max(1, rect.width)) * 360);
    const y = Math.round(((event.clientY - rect.top) / Math.max(1, rect.height)) * 140);
    return { x, y };
  }

  private async ensureWarrantyExists(): Promise<void> {
    if (this.warrantyToken()) return;
    const token = await this.warranties.save(this.company(), this.orderId(), {
      starts_on: this.warrantyStartsOn(),
      ends_on: this.warrantyEndsOn(),
      coverage: this.warrantyCoverage(),
    });
    this.warrantyToken.set(token);
  }

  private async loadContext(
    company: string,
    orderId: string,
    requestedCategory: string,
    useSavedCategory: boolean,
  ): Promise<void> {
    const version = ++this.loadVersion;
    this.loading.set(true);
    this.errorMessage.set('');
    this.infoMessage.set('');
    try {
      let data = await this.warranties.readFlowContext(company, orderId, requestedCategory);
      if (version !== this.loadVersion) return;

      const savedCategory = data.exit_checklist?.category;
      const effectiveCategory =
        useSavedCategory && savedCategory ? savedCategory : requestedCategory;
      if (effectiveCategory.toLowerCase() !== requestedCategory.toLowerCase()) {
        data = await this.warranties.readFlowContext(company, orderId, effectiveCategory);
        if (version !== this.loadVersion) return;
      }

      this.context.set(data);
      this.category.set(effectiveCategory);
      this.checklistItems.set(
        mergeExitChecklistItems(
          effectiveCategory,
          data.category_items,
          useSavedCategory ? data.exit_checklist?.items : null,
        ),
      );

      if (useSavedCategory) {
        this.signatureDataUrl.set(data.exit_checklist?.customer_signature_svg ?? null);
        this.photos.set(data.photos ?? []);
        const signed = await this.warranties.signPhotoUrls(
          (data.photos ?? []).map((p) => p.storage_path),
        );
        if (version !== this.loadVersion) return;
        this.signedPhotoMap.set(signed);

        if (data.warranty) {
          this.warrantyToken.set(data.warranty.token);
          this.warrantyStartsOn.set(data.warranty.starts_on);
          this.warrantyEndsOn.set(data.warranty.ends_on);
          this.warrantyCoverage.set(data.warranty.coverage);
        } else {
          const defaultWindow = defaultWarrantyWindow(todayBrasiliaDate(), 90);
          this.warrantyToken.set('');
          this.warrantyStartsOn.set(defaultWindow.startsOn);
          this.warrantyEndsOn.set(defaultWindow.endsOn);
          this.warrantyCoverage.set(
            defaultWarrantyCoverage(data.order.items, data.order.problem_description),
          );
        }

        this.trackingToken.set(data.tracking?.token ?? '');
      }
    } catch (error) {
      if (version === this.loadVersion) {
        this.errorMessage.set(
          error instanceof Error ? error.message : 'Não foi possível carregar o fluxo de garantia.',
        );
      }
    } finally {
      if (version === this.loadVersion) this.loading.set(false);
    }
  }
}
