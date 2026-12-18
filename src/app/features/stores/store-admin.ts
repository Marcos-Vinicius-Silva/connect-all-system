import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Supabase } from '../../core/services/supabase';

interface StoreOption {
  slot_no: number;
  label: string;
  company_id: string;
}

@Component({
  imports: [ReactiveFormsModule],
  template: `
    <main class="store-admin ui-page">
      <header class="ui-page-header">
        <div class="ui-page-title-group">
          <span class="ui-page-icon" aria-hidden="true">
            <i class="bi bi-buildings"></i>
          </span>
          <div>
            <p class="ui-eyebrow">ADMINISTRAÇÃO CENTRAL</p>
            <h1>Gestão de lojas</h1>
            <p class="ui-page-subtitle">Cadastre unidades e mantenha os dados de cada ambiente.</p>
          </div>
        </div>
      </header>

      @if (feedback()) { <div class="notice" [class.error]="hasError()">{{ feedback() }}</div> }

      <section class="card panel">
        <h2><i class="bi bi-plus-circle" aria-hidden="true"></i> Cadastrar nova loja</h2>
        <form [formGroup]="createForm" (ngSubmit)="create()">
          <label>Nome da loja<input formControlName="name" maxlength="120" placeholder="Ex.: Connect São Paulo" /></label>
          <label>Identificador (slug)<input formControlName="slug" maxlength="120" placeholder="connect-sao-paulo" /></label>
          <button class="ui-btn ui-btn-primary" type="submit" [disabled]="busy() || createForm.invalid">Cadastrar loja</button>
        </form>
        <p class="hint">A loja será criada com um ambiente isolado e você será vinculado como proprietário inicial. Depois, use a página Equipe para convidar os responsáveis e colaboradores.</p>
      </section>

      <section class="card panel">
        <div class="section-heading"><h2>Unidades cadastradas</h2><button type="button" class="ui-btn ui-btn-sm" (click)="load()">Atualizar</button></div>
        @if (loading()) { <p class="muted">Carregando unidades...</p> }
        @else if (!stores().length) { <p class="muted">Nenhuma loja cadastrada.</p> }
        @else {
          <div class="store-list">
            @for (store of stores(); track store.company_id) {
              <article class="store-item">
                @if (editingId() === store.company_id) {
                  <form [formGroup]="editForm" (ngSubmit)="save(store.company_id)">
                    <label>Nome<input formControlName="name" maxlength="120" /></label>
                    <label>Identificador<input formControlName="slug" maxlength="120" /></label>
                    <div class="actions"><button class="ui-btn ui-btn-primary" type="submit" [disabled]="busy() || editForm.invalid">Salvar alterações</button><button type="button" class="ui-btn" (click)="cancelEdit()">Cancelar</button></div>
                  </form>
                } @else {
                  <div class="store-info"><span class="store-number">UNIDADE {{ store.slot_no }}</span><strong>{{ store.label }}</strong><small>ID: {{ store.company_id }}</small></div>
                  <button type="button" class="ui-btn ui-btn-sm" (click)="edit(store)">Editar</button>
                }
              </article>
            }
          </div>
        }
      </section>
    </main>
  `,
  styles: [`
    :host{display:block}.store-admin{display:grid;gap:1.15rem;max-width:72rem}
    h2{display:flex;align-items:center;gap:.45rem;font-size:1.08rem;margin:0 0 1rem}h2 i{color:var(--accent)}p{color:var(--muted)}
    .panel{padding:clamp(1rem,3vw,1.5rem)}
    form{display:grid;grid-template-columns:1fr;gap:.85rem;align-items:end}
    label{display:grid;gap:.35rem;font-size:.82rem;font-weight:700;color:var(--muted)}
    input{width:100%;min-height:2.85rem;border:1px solid var(--border);border-radius:var(--radius-sm);padding:.6rem .75rem;background:var(--surface-subtle);color:var(--text)}
    .hint{font-size:.8rem;margin:.85rem 0 0}.section-heading,.store-item,.actions{display:flex;align-items:center;justify-content:space-between;gap:.75rem}
    .section-heading h2{margin:0}.store-list{display:grid;gap:.65rem;margin-top:1rem}
    .store-item{padding:1rem;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--surface-subtle)}
    .store-info{display:grid;gap:.2rem;min-width:0}.store-info strong{font-size:.96rem}.store-info small{font-size:.75rem;color:var(--muted);overflow-wrap:anywhere}
    .store-number{font-size:.68rem;letter-spacing:.08em;font-weight:800;color:var(--accent)}
    .notice{padding:.75rem .9rem;border-radius:var(--radius-sm);border:1px solid var(--success-border);background:var(--success-bg);color:var(--success-text);font-weight:650}
    .notice.error{border-color:var(--danger-border);background:var(--danger-bg);color:var(--danger-text)}
    @media(min-width:42rem){form{grid-template-columns:repeat(2,minmax(0,1fr)) auto}}
    @media(max-width:41.999rem){.store-item{align-items:flex-start;flex-wrap:wrap}.store-item form{width:100%}.actions{flex-wrap:wrap}}
  `],
})
export class StoreAdminPage {
  private readonly supabase = inject(Supabase);
  private readonly fb = inject(FormBuilder);
  readonly stores = signal<StoreOption[]>([]);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly feedback = signal('');
  readonly hasError = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly createForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    slug: ['', [Validators.required, Validators.pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), Validators.maxLength(120)]],
  });
  readonly editForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    slug: ['', [Validators.required, Validators.pattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), Validators.maxLength(120)]],
  });

  constructor() { void this.load(); }

  private get client() {
    const client = this.supabase.client;
    if (!client) throw new Error('Conexão com o sistema indisponível.');
    return client;
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      const { data, error } = await this.client.from('store_environments').select('slot_no,label,company_id').order('slot_no');
      if (error) throw error;
      this.stores.set((data ?? []) as StoreOption[]);
    } catch {
      this.notify('Não foi possível carregar as lojas.', true);
    } finally { this.loading.set(false); }
  }

  async create(): Promise<void> {
    if (this.createForm.invalid || this.busy()) return;
    this.busy.set(true);
    try {
      const { name, slug } = this.createForm.getRawValue();
      const { error } = await this.client.rpc('create_company', { company_name: name, company_slug: slug });
      if (error) throw error;
      this.createForm.reset();
      this.notify('Loja cadastrada com sucesso.');
      await this.load();
    } catch (error) {
      this.notify(this.errorMessage(error, 'Não foi possível cadastrar a loja.'), true);
    } finally { this.busy.set(false); }
  }

  async edit(store: StoreOption): Promise<void> {
    try {
      const { data, error } = await this.client.from('companies').select('slug').eq('id', store.company_id).single();
      if (error) throw error;
      this.editingId.set(store.company_id);
      this.editForm.setValue({ name: store.label, slug: data.slug });
    } catch {
      this.notify('Não foi possível carregar os dados atuais da loja.', true);
    }
  }

  cancelEdit(): void { this.editingId.set(null); this.editForm.reset(); }

  async save(companyId: string): Promise<void> {
    if (this.editForm.invalid || this.busy()) return;
    this.busy.set(true);
    try {
      const { name, slug } = this.editForm.getRawValue();
      const { error } = await this.client.rpc('update_store_environment', {
        target_company_id: companyId, new_name: name, new_slug: slug,
      });
      if (error) throw error;
      this.cancelEdit();
      this.notify('Dados da loja atualizados.');
      await this.load();
    } catch (error) {
      this.notify(this.errorMessage(error, 'Não foi possível editar a loja.'), true);
    } finally { this.busy.set(false); }
  }

  private slugFromLabel(label: string): string {
    return label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  private errorMessage(error: unknown, fallback: string): string {
    const message = (error as { message?: string })?.message;
    return message?.includes('duplicate key') ? 'Este identificador já está sendo usado por outra loja.' : message || fallback;
  }

  private notify(message: string, error = false): void {
    this.feedback.set(message);
    this.hasError.set(error);
  }
}
