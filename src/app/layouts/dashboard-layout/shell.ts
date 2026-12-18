import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { Auth, companyRoleLabels } from '../../core/services/auth';
import { Theme } from '../../core/services/theme';
import { environment } from '../../../environments/environment';

@Component({
  imports: [RouterLink, RouterLinkActive, RouterOutlet, ReactiveFormsModule],
  host: {
    '(document:pointerdown)': 'closeAccountMenuOnOutside($event)',
  },
  template: `
    <div class="shell" [class.collapsed]="collapsed()">
      <aside id="navigation" class="sidebar">
        <a class="brand" routerLink="/dashboard" aria-label="Connect All System, painel inicial">
          <img
            class="brand-logo"
            src="brand-logo.svg"
            width="190"
            height="46"
            alt="Connect All System"
          />
          <img
            class="brand-compact"
            src="favicon.svg"
            width="36"
            height="36"
            alt=""
            aria-hidden="true"
          />
        </a>
        <nav
          aria-label="Menu principal"
          [class.has-team]="auth.canManageTeam()"
          [class.has-stores]="auth.isPlatformAdmin()"
        >
          <a
            class="nav-link"
            routerLink="/dashboard"
            routerLinkActive="active"
            ariaCurrentWhenActive="page"
            aria-label="Painel"
            ><i class="bi bi-grid-1x2" aria-hidden="true"></i
            ><span class="nav-text">Painel</span></a
          >
          <a
            class="nav-link"
            routerLink="/clientes"
            routerLinkActive="active"
            ariaCurrentWhenActive="page"
            aria-label="Clientes"
            ><i class="bi bi-person-vcard" aria-hidden="true"></i
            ><span class="nav-text">Clientes</span></a
          >
          <a
            class="nav-link"
            routerLink="/ordens"
            routerLinkActive="active"
            ariaCurrentWhenActive="page"
            aria-label="Ordens de serviço"
            ><i class="bi bi-clipboard2-check" aria-hidden="true"></i
            ><span class="nav-text">Ordens</span></a
          >
          <a
            class="nav-link"
            routerLink="/estoque"
            routerLinkActive="active"
            ariaCurrentWhenActive="page"
            aria-label="Estoque"
          >
            <i class="bi bi-box-seam" aria-hidden="true"></i><span class="nav-text">Estoque</span>
          </a>
          @if (auth.isPlatformAdmin()) {
            <a
              class="nav-link"
              routerLink="/gestao-lojas"
              routerLinkActive="active"
              ariaCurrentWhenActive="page"
              aria-label="Gestão de lojas"
            >
              <i class="bi bi-shop" aria-hidden="true"></i><span class="nav-text">Lojas</span>
            </a>
          }
          @if (auth.canManageTeam()) {
            <a
              class="nav-link"
              routerLink="/equipe"
              routerLinkActive="active"
              ariaCurrentWhenActive="page"
              aria-label="Equipe"
            >
              <i class="bi bi-people" aria-hidden="true"></i><span class="nav-text">Equipe</span>
            </a>
          }
        </nav>
        <p class="app-version" aria-label="Versão do sistema">Versão {{ appVersion }}</p>
      </aside>
      <div class="workspace">
        <header class="header">
          <a class="mobile-brand-badge" routerLink="/dashboard" aria-label="Painel inicial">
            <img class="brand-icon mobile-brand" src="favicon.svg" width="34" height="34" alt="" />
          </a>
          <button
            type="button"
            class="icon-button desktop-toggle"
            aria-controls="navigation"
            [attr.aria-expanded]="!collapsed()"
            [attr.aria-label]="collapsed() ? 'Expandir navegação' : 'Recolher navegação'"
            (click)="collapsed.update(toggle)"
          >
            <i class="bi bi-layout-sidebar" aria-hidden="true"></i>
          </button>
          <span class="header-label">{{ activeSectionLabel() }}</span>
          <div class="header-actions">
            <button
              type="button"
              class="icon-button theme-toggle"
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
            <details #accountDetails class="account-menu">
              <summary class="account" aria-label="Abrir menu da conta">
                <i class="bi bi-shop" aria-hidden="true"></i>
                <span class="unit-name">{{ auth.activeMembership()?.companyName ?? 'Conta' }}</span>
                <i class="bi bi-chevron-down account-chevron" aria-hidden="true"></i>
              </summary>
              <div class="popover account-popover">
                <div class="account-identity">
                  <strong>{{ auth.activeMembership()?.companyName ?? 'Unidade' }}</strong>
                  <small>
                    {{ activeRoleLabel() }}
                    @if (auth.user()?.email; as email) {
                      · {{ email }}
                    }
                  </small>
                </div>
                @if (auth.memberships().length > 1) {
                  <label for="company">Unidade ativa</label>
                  <select
                    id="company"
                    autocomplete="off"
                    [formControl]="companyControl"
                    (change)="selectCompany($event)"
                  >
                    @for (membership of auth.memberships(); track membership.companyId) {
                      <option [value]="membership.companyId">{{ membership.companyName }}</option>
                    }
                  </select>
                }
                <button type="button" class="signout-btn" (click)="signOut()">
                  <i class="bi bi-box-arrow-right" aria-hidden="true"></i> Sair da conta
                </button>
              </div>
            </details>
          </div>
        </header>
        <main id="main"><router-outlet /></main>
      </div>
    </div>
  `,
  styleUrl: './shell.scss',
})
export class Shell {
  readonly theme = inject(Theme);
  readonly auth = inject(Auth);
  readonly appVersion = environment.appVersion;
  private readonly router = inject(Router);
  private readonly accountDetails = viewChild<ElementRef<HTMLDetailsElement>>('accountDetails');
  readonly collapsed = signal(false);
  readonly companyControl = new FormControl('', { nonNullable: true });
  readonly toggle = (value: boolean): boolean => !value;

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  readonly activeSectionLabel = computed(() => {
    const url = this.currentUrl();
    if (url.startsWith('/ordens/')) return 'Detalhes da OS';
    if (url.startsWith('/ordens')) return 'Ordens de serviço';
    if (url.startsWith('/clientes')) return 'Clientes';
    if (url.startsWith('/estoque')) return 'Estoque e compras';
    if (url.startsWith('/equipe')) return 'Equipe da loja';
    if (url.startsWith('/gestao-lojas')) return 'Gestão de lojas';
    if (url.startsWith('/relatorios')) return 'Relatórios de operação';
    return 'Visão geral';
  });

  readonly activeRoleLabel = computed(() => {
    const role = this.auth.activeMembership()?.role;
    return role ? companyRoleLabels[role] : 'Membro';
  });

  constructor() {
    this.refreshForNewVersion();
    effect(() => {
      const activeCompanyId = this.auth.activeMembership()?.companyId ?? '';
      if (this.companyControl.value !== activeCompanyId) {
        this.companyControl.setValue(activeCompanyId, { emitEvent: false });
      }
    });
  }

  closeAccountMenuOnOutside(event: PointerEvent): void {
    const details = this.accountDetails()?.nativeElement;
    if (!details?.open) return;
    const target = event.target;
    if (target instanceof Node && details.contains(target)) return;
    details.open = false;
  }

  private refreshForNewVersion(): void {
    const versionKey = 'connect-all-app-version';
    const previousVersion = localStorage.getItem(versionKey);
    localStorage.setItem(versionKey, this.appVersion);
    if (!previousVersion || previousVersion === this.appVersion) return;

    void caches.keys().then(async (cacheNames) => {
      await Promise.all(cacheNames.map((cacheName) => caches.delete(cacheName)));
      const url = new URL(window.location.href);
      url.searchParams.set('app-version', this.appVersion);
      window.location.replace(url.toString());
    });
  }

  selectCompany(event: Event): void {
    const companyId = (event.target as HTMLSelectElement).value;
    this.auth.selectCompany(companyId);
    this.companyControl.setValue(this.auth.activeMembership()?.companyId ?? '', {
      emitEvent: false,
    });
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigate(['/login']);
  }
}
