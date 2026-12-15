import { AlertBanner } from '../../shared/alert-banner';
import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { Auth } from '../../core/services/auth';
import { Theme } from '../../core/services/theme';

@Component({
  imports: [AlertBanner, ReactiveFormsModule],
  template: `
    <main class="company-create">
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
      <section class="company-card">
        <img class="brand-icon" src="favicon.png" width="40" height="40" alt="" />
        <p class="eyebrow">CONFIGURAÇÃO INICIAL</p>
        <h1>Cadastre sua empresa</h1>
        <p class="muted">Você será registrado como proprietário desta empresa.</p>

        <form [formGroup]="form" (ngSubmit)="submit()">
          <label for="name">Nome da empresa</label>
          <input
            id="name"
            type="text"
            formControlName="name"
            autocomplete="organization"
            placeholder="Connect All Assistência"
          />

          <label for="slug">Identificador</label>
          <input
            id="slug"
            type="text"
            formControlName="slug"
            autocomplete="off"
            placeholder="connect-all"
          />
          <small class="muted">Será convertido para letras minúsculas e hífens.</small>

          <button class="primary" type="submit" [disabled]="form.invalid || submitting()">
            {{ submitting() ? 'Criando...' : 'Criar empresa' }}
          </button>
        </form>

        @if (error()) {
          <app-alert-banner [message]="error()" />
        }

        <button type="button" class="sign-out" (click)="signOut()">Sair da conta</button>
      </section>
    </main>
  `,
  styleUrl: './company-create.scss',
})
export class CompanyCreate {
  readonly theme = inject(Theme);
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  readonly submitting = signal(false);
  readonly error = signal('');

  readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2), Validators.maxLength(120)],
    }),
    slug: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^[a-zA-Z0-9]+(?:[ -][a-zA-Z0-9]+)*$/)],
    }),
  });

  async submit(): Promise<void> {
    if (this.form.invalid || this.submitting()) {
      return;
    }

    this.submitting.set(true);
    this.error.set('');

    try {
      await this.auth.createCompany(this.form.controls.name.value, this.form.controls.slug.value);
      await this.router.navigate(['/dashboard']);
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Não foi possível criar a empresa.');
    } finally {
      this.submitting.set(false);
    }
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
    await this.router.navigate(['/login']);
  }
}
