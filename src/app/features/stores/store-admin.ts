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
    <main class="store-admin">
      <header class="page-header">
        <div><p class="eyebrow">ADMINISTRAÇÃO CENTRAL</p><h1>Gestão de lojas</h1><p>Cadastre unidades e mantenha os dados de cada ambiente.</p></div>
      </header>

      @if (feedback()) { <div class="notice" [class.error]="hasError()">{{ feedback() }}</div> }

      <section class="panel">
        <h2><i class="bi bi-plus-circle" aria-hidden="true"></i> Cadastrar nova loja</h2>
        <form [formGroup]="createForm" (ngSubmit)="create()">
          <label>Nome da loja<input formControlName="name" maxlength="120" placeholder="Ex.: Connect São Paulo" /></label>
          <label>Identificador (slug)<input formControlName="slug" maxlength="120" placeholder="connect-sao-paulo" /></label>
          <button class="primary" type="submit" [disabled]="busy() || createForm.invalid">Cadastrar loja</button>
        </form>
        <p class="hint">A loja será criada com um ambiente isolado e você será vinculado como proprietário inicial. Depois, use a página Equipe para convidar os responsáveis e colaboradores.</p>
      </section>

      <section class="panel">
        <div class="section-heading"><h2>Unidades cadastradas</h2><button type="button" (click)="load()">Atualizar</button></div>
        @if (loading()) { <p>Carregando unidades...</p> }
        @else if (!stores().length) { <p>Nenhuma loja cadastrada.</p> }
        @else {
          <div class="store-list">
            @for (store of stores(); track store.company_id) {
              <article class="store-item">
                @if (editingId() === store.company_id) {
                  <form [formGroup]="editForm" (ngSubmit)="save(store.company_id)">
                    <label>Nome<input formControlName="name" maxlength="120" /></label>
                    <label>Identificador<input formControlName="slug" maxlength="120" /></label>
                    <div class="actions"><button class="primary" type="submit" [disabled]="busy() || editForm.invalid">Salvar alterações</button><button type="button" (click)="cancelEdit()">Cancelar</button></div>
                  </form>
                } @else {
                  <div class="store-info"><span class="store-number">UNIDADE {{ store.slot_no }}</span><strong>{{ store.label }}</strong><small>ID: {{ store.company_id }}</small></div>
                  <button type="button" (click)="edit(store)">Editar</button>
                }
              </article>
            }
          </div>
        }
      </section>
    </main>
  `,
  styles: [`
    :host{display:block}.store-admin{max-width:1100px;margin:0 auto;padding:28px;color:var(--text-primary,#20242b)}
    .page-header{margin-bottom:24px}.eyebrow{font-size:11px;font-weight:800;letter-spacing:.13em;color:#64748b;margin:0 0 8px}
    h1{font-size:clamp(26px,4vw,34px);margin:0 0 8px}h2{font-size:18px;margin:0 0 18px}p{color:var(--text-secondary,#667085)}
    .panel{background:var(--surface,#fff);border:1px solid var(--border,#e5e7eb);border-radius:16px;padding:22px;margin:18px 0;box-shadow:0 4px 18px #1018280a}
    form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;align-items:end}label{display:grid;gap:7px;font-size:13px;font-weight:650}
    input{width:100%;box-sizing:border-box;border:1px solid var(--border,#d0d5dd);border-radius:9px;padding:11px 12px;background:var(--surface,#fff);color:inherit}
    button{border:1px solid var(--border,#d0d5dd);border-radius:9px;padding:10px 14px;background:var(--surface,#fff);color:inherit;font-weight:650;cursor:pointer}
    button.primary{background:#242a33;color:#fff;border-color:#242a33}button:disabled{opacity:.55;cursor:not-allowed}
    .hint{font-size:12px;margin:14px 0 0}.section-heading,.store-item,.actions{display:flex;align-items:center;justify-content:space-between;gap:12px}
    .section-heading h2{margin:0}.store-list{display:grid;gap:10px;margin-top:16px}.store-item{padding:15px;border:1px solid var(--border,#e5e7eb);border-radius:12px}
    .store-info{display:grid;gap:4px;min-width:0}.store-info strong{font-size:15px}.store-info small{font-size:11px;color:var(--text-secondary,#667085);overflow-wrap:anywhere}
    .store-number{font-size:10px;letter-spacing:.1em;font-weight:800;color:#64748b}.notice{padding:12px 14px;border-radius:10px;background:#e8f6ee;color:#17663b;margin:14px 0}.notice.error{background:#fff0ef;color:#a12d27}
    @media(max-width:650px){.store-admin{padding:18px 14px}form{grid-template-columns:1fr}.store-item{align-items:flex-start}.store-item form{width:100%}.actions{flex-wrap:wrap}}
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
