import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Auth } from '../../core/services/auth';
import {
  Stock,
  availableUnits,
  type StockMovement,
  type StockPart,
  type StockPurchase,
} from '../../core/services/stock';
import { AlertBanner, type AlertMessage } from '../../shared/alert-banner';

@Component({
  imports: [AlertBanner, DatePipe, ReactiveFormsModule],
  styleUrl: './stock.scss',
  template: `
    <main class="stock-panel ui-page" aria-labelledby="stock-title">
      <header class="ui-page-header">
        <div class="ui-page-title-group">
          <span class="ui-page-icon" aria-hidden="true">
            <i class="bi bi-box-seam"></i>
          </span>
          <div>
            <p class="ui-eyebrow">INVENTÁRIO TÉCNICO</p>
            <h1 id="stock-title">Estoque de peças</h1>
            <p class="ui-page-subtitle">Acompanhe peças, disponibilidade e reposições da sua assistência.</p>
          </div>
        </div>
        @if (manage() && !loading() && !failed()) {
          <div class="ui-page-actions" aria-label="Ações de estoque">
            <button type="button" class="ui-btn" (click)="startPurchase()" [disabled]="!parts().length">
              <i class="bi bi-truck" aria-hidden="true"></i>
              Registrar pedido
            </button>
            <button type="button" class="ui-btn ui-btn-primary" (click)="edit()">
              <i class="bi bi-plus-lg" aria-hidden="true"></i>
              Cadastrar peça
            </button>
          </div>
        }
      </header>
      @if (message(); as notice) {
        <app-alert-banner [tone]="notice.tone" [message]="notice.text" />
      }
      @if (loading()) {
        <p role="status" class="muted">Carregando estoque.</p>
      } @else if (failed()) {
        <app-alert-banner message="Não foi possível consultar o estoque." />
        <button type="button" class="ui-btn" (click)="reload()">Tentar novamente</button>
      } @else {

        @if (manage() && mode() === 'part') {
          <form class="stock-form" [formGroup]="partForm" (ngSubmit)="savePart()">
            <h2>{{ selectedPart() ? 'Editar peça' : 'Cadastrar peça' }}</h2>
            <label>Código <input formControlName="sku" maxlength="60" required /></label>
            <label>Nome <input formControlName="name" maxlength="150" required /></label>
            <label
              >Estoque mínimo
              <input
                type="number"
                formControlName="minimum"
                min="0"
                max="1000000"
                step="1"
                required
            /></label>
            <div class="stock-actions">
              <button type="submit" class="primary" [disabled]="partForm.invalid || saving()">
                Salvar peça
              </button>
              <button type="button" (click)="mode.set(null)" [disabled]="saving()">Fechar</button>
            </div>
          </form>
        }

        @if (manage() && mode() === 'adjust') {
          <form class="stock-form" [formGroup]="adjustForm" (ngSubmit)="adjust()">
            <h2>Ajustar saldo de {{ selectedPart()?.name }}</h2>
            <label
              >Quantidade
              <input
                type="number"
                formControlName="difference"
                min="-1000000"
                max="1000000"
                step="1"
                required
            /></label>
            <p>Use um valor positivo para entrada e negativo para saída.</p>
            <label>Motivo <input formControlName="reason" maxlength="200" required /></label>
            <div class="stock-actions">
              <button
                type="submit"
                class="primary"
                [disabled]="adjustForm.invalid || !adjustForm.controls.difference.value || saving()"
              >
                Salvar ajuste
              </button>
              <button type="button" (click)="mode.set(null)" [disabled]="saving()">Fechar</button>
            </div>
          </form>
        }

        @if (manage() && mode() === 'purchase') {
          <form class="stock-form" [formGroup]="purchaseForm" (ngSubmit)="registerPurchase()">
            <h2>Registrar pedido ao fornecedor</h2>
            <label>Fornecedor <input formControlName="supplier" maxlength="150" required /></label>
            <label
              >Previsão de chegada <input type="date" formControlName="due" max="9999-12-31"
            /></label>
            <div class="stock-form" formArrayName="items">
              @for (row of purchaseItems.controls; track row; let index = $index) {
                <fieldset [formGroupName]="index">
                  <legend>Peça {{ index + 1 }}</legend>
                  <label
                    >Peça
                    <select formControlName="part_id" required>
                      <option value="">Selecione</option>
                      @for (part of parts(); track part.id) {
                        <option [value]="part.id">{{ part.name }} · {{ part.sku }}</option>
                      }
                    </select>
                  </label>
                  <label
                    >Quantidade
                    <input
                      type="number"
                      formControlName="quantity"
                      min="1"
                      max="1000000"
                      step="1"
                      required
                  /></label>
                  <button
                    type="button"
                    (click)="purchaseItems.removeAt(index)"
                    [disabled]="purchaseItems.length === 1 || saving()"
                  >
                    Remover peça
                  </button>
                </fieldset>
              }
            </div>
            <div class="stock-actions">
              <button
                type="button"
                (click)="addPurchaseItem()"
                [disabled]="purchaseItems.length >= 50 || saving()"
              >
                Adicionar peça
              </button>
              <button type="submit" class="primary" [disabled]="purchaseForm.invalid || saving()">
                Salvar pedido
              </button>
              <button type="button" (click)="mode.set(null)" [disabled]="saving()">Fechar</button>
            </div>
          </form>
        }

        <div class="stock-filter">
          <label for="stock-search">Buscar peça</label>
          <input
            id="stock-search"
            type="search"
            [value]="search()"
            (input)="search.set($any($event.target).value)"
            placeholder="Nome ou código"
          />
          <label
            ><input
              type="checkbox"
              [checked]="lowOnly()"
              (change)="lowOnly.set($any($event.target).checked)"
            />
            Somente estoque baixo ({{ lowCount() }})</label
          >
        </div>
        <div class="stock-list stock-parts">
          @for (part of visibleParts(); track part.id) {
            <article>
              <h2>{{ part.name }}</h2>
              <p>{{ part.sku }}</p>
              <p>Em estoque {{ part.on_hand }} · Reservado {{ part.reserved }}</p>
              <p>
                <strong>Disponível {{ available(part) }}</strong> · Mínimo {{ part.minimum }}
              </p>
              @if (available(part) <= part.minimum) {
                <p class="stock-low">Estoque baixo</p>
              }
              @if (manage()) {
                <div class="stock-actions">
                  <button type="button" (click)="edit(part)" [disabled]="saving()">Editar</button>
                  <button type="button" (click)="startAdjustment(part)" [disabled]="saving()">
                    Ajustar saldo
                  </button>
                  <button type="button" (click)="showHistory(part)" [disabled]="saving()">
                    Movimentações
                  </button>
                </div>
                @if (historyPart() === part.id) {
                  <ul>
                    @for (movement of history(); track movement.id) {
                      <li>
                        {{ movement.created_at | date: 'dd/MM/yyyy HH:mm' }} ·
                        {{ movement.reason }} · {{ movement.quantity > 0 ? '+' : ''
                        }}{{ movement.quantity }}
                      </li>
                    } @empty {
                      <li>Nenhuma movimentação carregada.</li>
                    }
                  </ul>
                }
              }
            </article>
          } @empty {
            <p>Nenhuma peça encontrada.</p>
          }
        </div>

        @if (manage()) {
          <section class="stock-list" aria-labelledby="purchases-title">
            <h2 id="purchases-title">Pedidos a fornecedores</h2>
            @for (purchase of purchases(); track purchase.id) {
              <article>
                <h3>{{ purchase.supplier }}</h3>
                <p>
                  {{ purchaseStatus[purchase.status] }} · Pedido em
                  {{ purchase.created_at | date: 'dd/MM/yyyy' }}
                </p>
                @if (purchase.expected_on && purchase.status === 'ordered') {
                  <p>Previsão de chegada {{ purchase.expected_on | date: 'dd/MM/yyyy' }}</p>
                }
                @if (purchase.finished_at) {
                  <p>Encerrado em {{ purchase.finished_at | date: 'dd/MM/yyyy' }}</p>
                }
                <ul>
                  @for (item of purchase.items; track item.part_id) {
                    <li>{{ item.quantity }} × {{ item.name }} · {{ item.sku }}</li>
                  }
                </ul>
                @if (purchase.status === 'ordered') {
                  <div class="stock-actions">
                    <button
                      type="button"
                      (click)="finish(purchase.id, 'received')"
                      [disabled]="saving()"
                    >
                      Registrar recebimento
                    </button>
                    <button
                      type="button"
                      (click)="finish(purchase.id, 'cancelled')"
                      [disabled]="saving()"
                    >
                      Cancelar pedido
                    </button>
                  </div>
                }
              </article>
            } @empty {
              <p>Nenhum pedido registrado.</p>
            }
          </section>
        }
      }
    </main>
  `,
})
export class StockPage {
  private readonly auth = inject(Auth);
  private readonly stock = inject(Stock);
  private readonly fb = inject(FormBuilder).nonNullable;
  private request = 0;
  private historyRequest = 0;

  readonly manage = this.auth.canManageStock;
  readonly parts = signal<StockPart[]>([]);
  readonly purchases = signal<StockPurchase[]>([]);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly saving = signal(false);
  readonly message = signal<AlertMessage | null>(null);
  readonly mode = signal<'part' | 'adjust' | 'purchase' | null>(null);
  readonly selectedPart = signal<StockPart | null>(null);
  readonly historyPart = signal<string | null>(null);
  readonly history = signal<StockMovement[]>([]);
  readonly search = signal('');
  readonly lowOnly = signal(false);
  readonly available = availableUnits;
  readonly lowCount = computed(
    () => this.parts().filter((part) => availableUnits(part) <= part.minimum).length,
  );
  readonly visibleParts = computed(() => {
    const term = this.search().trim().toLocaleLowerCase('pt-BR');
    return this.parts().filter(
      (part) =>
        (!this.lowOnly() || availableUnits(part) <= part.minimum) &&
        `${part.name} ${part.sku}`.toLocaleLowerCase('pt-BR').includes(term),
    );
  });
  readonly purchaseStatus = {
    ordered: 'Aguardando recebimento',
    received: 'Recebido',
    cancelled: 'Cancelado',
  };
  private readonly requiredText = [Validators.required, Validators.pattern(/\S/)];
  private readonly integer = Validators.pattern(/^-?\d+$/);
  readonly partForm = this.fb.group({
    sku: ['', [...this.requiredText, Validators.maxLength(60)]],
    name: ['', [...this.requiredText, Validators.maxLength(150)]],
    minimum: [0, [Validators.required, this.integer, Validators.min(0), Validators.max(1000000)]],
  });
  readonly adjustForm = this.fb.group({
    difference: [
      0,
      [Validators.required, this.integer, Validators.min(-1000000), Validators.max(1000000)],
    ],
    reason: ['', [...this.requiredText, Validators.maxLength(200)]],
  });
  readonly purchaseItems = this.fb.array([this.purchaseRow()]);
  readonly purchaseForm = this.fb.group({
    supplier: ['', [...this.requiredText, Validators.maxLength(150)]],
    due: ['', Validators.pattern(/^(?!0000)\d{4}-\d{2}-\d{2}$/)],
    items: this.purchaseItems,
  });

  constructor() {
    effect(() => {
      const company = this.auth.activeCompanyId();
      const manage = this.manage();
      this.mode.set(null);
      this.message.set(null);
      this.search.set('');
      this.lowOnly.set(false);
      this.historyPart.set(null);
      this.historyRequest++;
      this.parts.set([]);
      this.purchases.set([]);
      if (company) void this.load(company, manage);
      else this.request++;
    });
  }

  reload(): void {
    const company = this.auth.activeCompanyId();
    if (company) void this.load(company, this.manage());
  }

  edit(part?: StockPart): void {
    this.selectedPart.set(part ?? null);
    this.partForm.reset({
      sku: part?.sku ?? '',
      name: part?.name ?? '',
      minimum: part?.minimum ?? 0,
    });
    this.mode.set('part');
  }

  startAdjustment(part: StockPart): void {
    this.selectedPart.set(part);
    this.adjustForm.reset();
    this.mode.set('adjust');
  }

  startPurchase(): void {
    this.purchaseForm.reset();
    this.purchaseItems.clear();
    this.addPurchaseItem();
    this.mode.set('purchase');
  }

  addPurchaseItem(): void {
    this.purchaseItems.push(this.purchaseRow());
  }

  savePart(): void {
    if (this.partForm.invalid) return;
    const { sku, name, minimum } = this.partForm.getRawValue();
    const part = this.selectedPart()?.id ?? null;
    void this.commit(
      (company) => this.stock.savePart(company, part, sku, name, minimum),
      'Peça salva.',
    );
  }

  adjust(): void {
    const part = this.selectedPart();
    const { difference, reason } = this.adjustForm.getRawValue();
    if (!part || !difference || this.adjustForm.invalid) return;
    void this.commit(
      (company) => this.stock.adjust(company, part.id, difference, reason),
      'Saldo ajustado.',
    );
  }

  registerPurchase(): void {
    if (this.purchaseForm.invalid) return;
    const { supplier, due, items } = this.purchaseForm.getRawValue();
    if (new Set(items.map((item) => item.part_id)).size !== items.length) {
      this.message.set({ text: 'Use uma linha por peça no pedido.', tone: 'warning' });
      return;
    }
    void this.commit(
      (company) => this.stock.createPurchase(company, supplier, due || null, items),
      'Pedido registrado.',
    );
  }

  finish(id: string, decision: 'received' | 'cancelled'): void {
    void this.commit(
      (company) => this.stock.finishPurchase(company, id, decision),
      decision === 'received' ? 'Recebimento registrado. Estoque atualizado.' : 'Pedido cancelado.',
    );
  }

  async showHistory(part: StockPart): Promise<void> {
    const company = this.auth.activeCompanyId();
    if (!company || !this.manage()) return;
    const request = ++this.historyRequest;
    this.historyPart.set(part.id);
    this.history.set([]);
    try {
      const history = await this.stock.movements(company, part.id);
      if (request === this.historyRequest) this.history.set(history);
    } catch {
      if (request === this.historyRequest)
        this.message.set({ text: 'Não foi possível consultar as movimentações.', tone: 'error' });
    }
  }

  private purchaseRow() {
    return this.fb.group({
      part_id: ['', Validators.required],
      quantity: [
        1,
        [Validators.required, this.integer, Validators.min(1), Validators.max(1000000)],
      ],
    });
  }

  private async load(company: string, manage: boolean): Promise<void> {
    const request = ++this.request;
    this.loading.set(true);
    this.failed.set(false);
    try {
      const [parts, purchases] = await Promise.all([
        this.stock.parts(company),
        manage ? this.stock.purchases(company) : [],
      ]);
      if (request !== this.request) return;
      this.parts.set(parts);
      this.purchases.set(purchases);
    } catch {
      if (request === this.request) this.failed.set(true);
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  private async commit(
    operation: (company: string) => Promise<void>,
    success: string,
  ): Promise<void> {
    const company = this.auth.activeCompanyId();
    if (!company || !this.manage() || this.saving() || this.loading()) return;
    const request = this.request;
    this.saving.set(true);
    this.message.set(null);
    try {
      await operation(company);
      if (request !== this.request) return;
      this.mode.set(null);
      this.historyPart.set(null);
      this.historyRequest++;
      this.message.set({ text: success, tone: 'success' });
      await this.load(company, this.manage());
    } catch (error) {
      if (request === this.request)
        this.message.set({
          text: error instanceof Error ? error.message : 'Não foi possível salvar.',
          tone: 'error',
        });
    } finally {
      this.saving.set(false);
    }
  }
}
