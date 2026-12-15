import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Supabase } from '../../core/services/supabase';
import { Auth } from '../../core/services/auth';
import { Theme } from '../../core/services/theme';

interface StoreOption {
  slot_no: number;
  label: string;
  company_id: string;
}

@Component({
  template: `
    <main class="store-page">
      <header class="store-header">
        <div class="brand"><img src="brand-logo.svg" width="230" height="56" style="width: min(230px, 70vw); height: auto;" alt="Connect All System" /></div>
        <button type="button" class="icon-button" (click)="theme.toggle()" [attr.aria-label]="theme.dark() ? 'Ativar tema claro' : 'Ativar tema escuro'">
          <i class="bi" [class.bi-sun]="theme.dark()" [class.bi-moon-stars]="!theme.dark()" aria-hidden="true"></i>
        </button>
      </header>
      <section class="store-content">
        <p class="eyebrow">AMBIENTE DE ACESSO</p>
        <h1>Selecione sua unidade</h1>
        <p class="description">Escolha a loja à qual seu cadastro está vinculado para continuar.</p>

        @if (loading()) {
          <div class="loading">Carregando unidades...</div>
        } @else if (error()) {
          <div class="message error">{{ error() }}</div>
        } @else {
          <div class="store-grid">
            @for (store of stores(); track store.slot_no) {
              <button class="store-card" type="button" (click)="continueToLogin(store)">
                <span class="store-icon"><i class="bi bi-shop-window" aria-hidden="true"></i></span>
                <span class="store-name">{{ store.label }}</span>
                <span class="store-action">Acessar unidade <i class="bi bi-arrow-right" aria-hidden="true"></i></span>
              </button>
            }
          </div>
        }
        <p class="footnote">Cada unidade possui seus próprios usuários, clientes e ordens de serviço.</p>
      @if (auth.isAuthenticated()) {
        <button type="button" class="sign-out" (click)="switchAccount()">Sair da conta para usar outro acesso</button>
      }
      </section>
    </main>
  `,
  styleUrl: './store-selection.scss',
})
export class StoreSelectionPage {
  readonly theme = inject(Theme);
  readonly auth = inject(Auth);
  private readonly supabase = inject(Supabase);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly stores = signal<StoreOption[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');

  constructor() {
    void this.loadStores();
  }

  private async loadStores(): Promise<void> {
    const client = this.supabase.client;
    if (!client) {
      this.error.set('Não foi possível carregar as unidades. Tente novamente mais tarde.');
      this.loading.set(false);
      return;
    }
    const { data, error } = await client
      .from('store_environments')
      .select('slot_no, label, company_id')
      .order('slot_no');
    if (error || !data?.length) {
      this.error.set('As unidades ainda não estão disponíveis. Entre em contato com o administrador.');
    } else {
      this.stores.set(data as StoreOption[]);
    }
    this.loading.set(false);
  }

  continueToLogin(store: StoreOption): void {
    const next = this.route.snapshot.queryParamMap.get('next');
    if (this.auth.isAuthenticated()) {
      const membership = this.auth.memberships().find((item) => item.companyId === store.company_id);
      if (membership) {
        this.auth.selectCompany(store.company_id);
        void this.router.navigateByUrl(next ?? '/dashboard');
      } else {
        this.error.set('Sua conta não está vinculada a esta unidade. Saia da conta e entre com um usuário autorizado.');
      }
      return;
    }
    void this.router.navigate(['/login'], {
      queryParams: { loja: store.company_id, nome: store.label, ...(next ? { next } : {}) },
    });
  }

  async switchAccount(): Promise<void> {
    await this.auth.signOut();
    this.error.set('');
  }
}
