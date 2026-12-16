import { Component, effect, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Auth } from '../../core/services/auth';
import { Theme } from '../../core/services/theme';
import { environment } from '../../../environments/environment';

@Component({
  imports: [RouterLink, RouterLinkActive, RouterOutlet, ReactiveFormsModule],
  template: `
    <div class="shell" [class.collapsed]="collapsed()">
      <aside id="navigation" class="sidebar">
        <a class="brand" routerLink="/dashboard" aria-label="Connect All System, painel inicial">
          <img
            class="brand-logo"
            src="brand-logo.svg"
            width="190"
            height="46"
            style="width: 190px; height: auto; max-width: 100%;"
            alt="Connect All System"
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
          <img class="brand-icon mobile-brand" src="favicon.svg" width="40" height="40" alt="" />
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
          <span class="header-label">Área de trabalho</span>
          <div class="header-actions">
            <button
              type="button"
              class="icon-button"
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
            <details class="account-menu">
              <summary class="account" aria-label="Abrir menu da conta">
                <i class="bi bi-person-circle" aria-hidden="true"></i
                ><span>{{ auth.activeMembership()?.companyName ?? 'Conta' }}</span>
              </summary>
              <div class="popover account-popover">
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
                <button type="button" (click)="signOut()">Sair</button>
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
  readonly collapsed = signal(false);
  readonly companyControl = new FormControl('', { nonNullable: true });
  readonly toggle = (value: boolean): boolean => !value;

  constructor() {
    this.refreshForNewVersion();
    effect(() => {
      const activeCompanyId = this.auth.activeMembership()?.companyId ?? '';
      if (this.companyControl.value !== activeCompanyId) {
        this.companyControl.setValue(activeCompanyId, { emitEvent: false });
      }
    });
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
    this.companyControl.setValue(this.auth.activeMembership()?.companyId ?? '', { emitEvent: false });
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigate(['/login']);
  }

}
