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
          <img class="brand-icon" src="favicon.png" width="40" height="40" alt="" /> Connect All
          System
        </div>
        <div>
          <p class="eyebrow">GESTÃO PARA ASSISTÊNCIAS TÉCNICAS</p>
          <h1>Sua bancada.<br />Seu negócio.</h1>
          <p>Gerencie o atendimento do primeiro contato à entrega do aparelho.</p>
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
          <h2>Acesse sua conta</h2>
          <p class="muted">Entre no espaço da sua assistência técnica.</p>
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
            />
            <button class="primary" type="submit" [disabled]="form.invalid || submitting()">
              {{ submitting() ? 'Entrando...' : 'Entrar' }}
            </button>
          </form>
          @if (error()) {
            <app-alert-banner [message]="error()" />
          } @else {
            <p class="muted status">A autenticação é realizada pelo Supabase.</p>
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
  readonly form = new FormGroup({
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  async submit(): Promise<void> {
    if (this.form.invalid || this.submitting()) {
      return;
    }

    this.submitting.set(true);
    this.error.set('');

    try {
      await this.auth.signIn(this.form.controls.email.value, this.form.controls.password.value);
      const next = orderLoginDestination(this.route.snapshot.queryParamMap.get('next'));
      await this.router.navigateByUrl(
        this.auth.activeMembership() ? (next ?? '/dashboard') : '/criar-empresa',
      );
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Não foi possível entrar.');
    } finally {
      this.submitting.set(false);
    }
  }
}
