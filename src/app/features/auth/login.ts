import { AlertBanner } from '../../shared/alert-banner';
import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Auth } from '../../core/services/auth';
import { Theme } from '../../core/services/theme';
import { orderLoginDestination } from '../../core/utils/order-login-destination';

@Component({
  imports: [AlertBanner, ReactiveFormsModule],
  template: `
    <main class="login">
      <section class="login-story">
        <div class="brand">
          <img
            src="brand-logo.svg"
            width="250"
            height="60"
            alt="Connect All System"
          />
        </div>
        <div class="story-copy">
          <p class="eyebrow">GESTÃO PARA ASSISTÊNCIAS TÉCNICAS</p>
          <h1>Sua bancada.<br />Seu negócio.</h1>
          <p class="story-lead">
            Gerencie o atendimento técnico da entrada à garantia digital com rastreabilidade por
            unidade.
          </p>
          <ul class="story-pillars" aria-label="Recursos da plataforma">
            <li><i class="bi bi-check2-circle" aria-hidden="true"></i> Fila e status em tempo real</li>
            <li><i class="bi bi-box-seam" aria-hidden="true"></i> Estoque e reservas integrados</li>
            <li><i class="bi bi-shield-check" aria-hidden="true"></i> Recebimento e garantia digital</li>
          </ul>
        </div>
      </section>

      <section class="login-main">
        <button
          type="button"
          class="icon-button theme-button"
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

        <div class="login-card">
          <button type="button" class="back-link" (click)="backToStores()">
            <i class="bi bi-arrow-left" aria-hidden="true"></i> Trocar unidade
          </button>

          <div class="store-badge">
            <i class="bi bi-shop" aria-hidden="true"></i>
            <span>{{ selectedStoreName }}</span>
          </div>

          <h2>Acesse sua conta</h2>
          <p class="muted">Entre com suas credenciais vinculadas a esta unidade.</p>

          <form [formGroup]="form" (ngSubmit)="submit()">
            <label for="email">E-mail</label>
            <input
              id="email"
              type="email"
              autocomplete="username"
              formControlName="email"
              placeholder="voce@empresa.com.br"
            />
            <label for="password">Senha</label>
            <input
              id="password"
              type="password"
              autocomplete="current-password"
              formControlName="password"
              placeholder="••••••••"
            />
            <button class="primary login-submit" type="submit" [disabled]="form.invalid || submitting()">
              {{ submitting() ? 'Entrando...' : 'Entrar' }}
            </button>
          </form>

          @if (error()) {
            <p class="login-error" role="alert">{{ error() }}</p>
            <app-alert-banner [message]="error()" />
          }
        </div>
      </section>
    </main>
  `,
  styleUrl: './login.scss',
})
export class Login {
  readonly theme = inject(Theme);
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly submitting = signal(false);
  readonly error = signal('');
  readonly selectedStoreId = this.route.snapshot.queryParamMap.get('loja') ?? '';
  readonly selectedStoreName =
    this.route.snapshot.queryParamMap.get('nome') ?? 'Unidade selecionada';
  readonly form = new FormGroup({
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  backToStores(): void {
    void this.router.navigate(['/lojas']);
  }

  async submit(): Promise<void> {
    if (!this.selectedStoreId) {
      await this.router.navigate(['/lojas']);
      return;
    }
    if (this.form.invalid || this.submitting()) {
      return;
    }

    this.submitting.set(true);
    this.error.set('');

    try {
      await this.auth.signIn(
        this.form.controls.email.value,
        this.form.controls.password.value,
        this.selectedStoreId,
      );
      const next = orderLoginDestination(this.route.snapshot.queryParamMap.get('next'));
      await this.router.navigateByUrl(
        this.auth.activeMembership() ? (next ?? '/dashboard') : '/lojas',
      );
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Não foi possível entrar.');
    } finally {
      this.submitting.set(false);
    }
  }
}
