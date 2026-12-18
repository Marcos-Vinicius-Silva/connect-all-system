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
      <header class="store-topbar">
        <div class="store-topbar-inner">
          <div class="brand">
            <img
              src="brand-logo.svg"
              width="210"
              height="51"
              alt="Connect All System"
            />
          </div>
          <button
            type="button"
            class="icon-button store-theme-btn"
            (click)="theme.toggle()"
            [attr.aria-label]="theme.dark() ? 'Ativar tema claro' : 'Ativar tema escuro'"
          >
            <i
              class="bi"
              [class.bi-sun]="theme.dark()"
              [class.bi-moon-stars]="!theme.dark()"
              aria-hidden="true"
            ></i>
          </button>
        </div>
      </header>

      <section class="store-content">
        <div class="store-intro">
          <p class="eyebrow">AMBIENTE DE ACESSO</p>
          <h1>Selecione sua unidade</h1>
          <p class="description">
            Escolha a loja à qual seu cadastro está vinculado para acessar sua bancada.
          </p>
        </div>

        @if (loading()) {
          <div class="loading">Carregando unidades...</div>
        } @else if (error()) {
          <div class="message error" role="alert">{{ error() }}</div>
        } @else {
          <div class="store-grid">
            @for (store of stores(); track store.slot_no) {
              <button class="store-card" type="button" (click)="continueToLogin(store)">
                <div class="store-card-top">
                  <span class="store-icon">
                    <i class="bi bi-shop-window" aria-hidden="true"></i>
                  </span>
                  <span class="store-slot">Unidade 0{{ store.slot_no }}</span>
                </div>
                <span class="store-name">{{ store.label }}</span>
                <span class="store-action">
                  Acessar unidade <i class="bi bi-arrow-right" aria-hidden="true"></i>
                </span>
              </button>
            }
          </div>
        }

        <p class="footnote">
          <i class="bi bi-shield-lock" aria-hidden="true"></i>
          Cada unidade mantém equipe, estoque, clientes e ordens isolados com segurança.
        </p>

        @if (auth.isAuthenticated()) {
          <button type="button" class="sign-out" (click)="switchAccount()">
            <i class="bi bi-box-arrow-right" aria-hidden="true"></i>
            Sair da conta para usar outro acesso
          </button>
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
      this.error.set(
        'As unidades ainda não estão disponíveis. Entre em contato com o administrador.',
      );
    } else {
      this.stores.set(data as StoreOption[]);
    }
    this.loading.set(false);
  }

  continueToLogin(store: StoreOption): void {
    const next = this.route.snapshot.queryParamMap.get('next');
    if (this.auth.isAuthenticated()) {
      const membership = this.auth
        .memberships()
        .find((item) => item.companyId === store.company_id);
      if (membership) {
        this.auth.selectCompany(store.company_id);
        void this.router.navigateByUrl(next ?? '/dashboard');
      } else {
        this.error.set(
          'Sua conta não está vinculada a esta unidade. Saia da conta e entre com um usuário autorizado.',
        );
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
