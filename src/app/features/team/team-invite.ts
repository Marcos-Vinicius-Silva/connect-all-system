import { AlertBanner, type AlertMessage } from '../../shared/alert-banner';
import { DOCUMENT } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/services/auth';
import { Team } from '../../core/services/team';

@Component({
  imports: [AlertBanner, ReactiveFormsModule, RouterLink],
  styleUrl: './team.scss',
  template: `
    <main class="team-page">
      <section class="team-card">
        <h1>Convite para a equipe</h1>
        @if (!token()) {
          <app-alert-banner
            tone="warning"
            message="Convite inválido. Confira o link enviado pela loja."
          />
          <a routerLink="/login">Ir para o login</a>
        } @else if (auth.user(); as user) {
          <p>Conta conectada {{ user.email }}</p>
          <div class="team-actions">
            <button class="primary" type="button" [disabled]="busy()" (click)="accept()">
              Aceitar convite
            </button>
            <button type="button" [disabled]="busy()" (click)="auth.signOut()">
              Usar outra conta
            </button>
          </div>
        } @else {
          <p>Use o e-mail que recebeu o convite.</p>
          <form [formGroup]="form" (ngSubmit)="submit()">
            <label
              >E-mail <input type="email" formControlName="email" autocomplete="username"
            /></label>
            <label
              >Senha
              <input
                type="password"
                formControlName="password"
                [attr.autocomplete]="registering() ? 'new-password' : 'current-password'"
            /></label>
            <button class="primary" type="submit" [disabled]="busy() || form.invalid">
              {{ registering() ? 'Criar conta' : 'Entrar e aceitar convite' }}
            </button>
          </form>
          <button type="button" [disabled]="busy()" (click)="switchMode()">
            {{ registering() ? 'Já tenho conta' : 'Criar minha conta' }}
          </button>
        }
        @if (feedback(); as notice) {
          <app-alert-banner [message]="notice.text" [tone]="notice.tone" />
        }
      </section>
    </main>
  `,
})
export class TeamInvitePage {
  readonly auth = inject(Auth);
  private readonly team = inject(Team);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly route = inject(ActivatedRoute);
  private readonly fragment = toSignal(this.route.fragment);
  private readonly query = toSignal(this.route.queryParamMap);
  readonly token = computed(() => {
    const value = this.query()?.get('invite') ?? this.fragment();
    return value && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value) ? value : null;
  });
  readonly registering = signal(false);
  readonly busy = signal(false);
  readonly feedback = signal<AlertMessage | null>(null);
  readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  switchMode(): void {
    this.registering.update((value) => !value);
    this.feedback.set(null);
  }

  async submit(): Promise<void> {
    if (this.form.invalid || this.busy() || !this.token()) return;
    const { email, password } = this.form.getRawValue();
    this.busy.set(true);
    this.feedback.set(null);
    try {
      if (
        this.registering() &&
        !(await this.team.register(email.trim(), password, this.emailConfirmationUrl()))
      ) {
        this.registering.set(false);
        this.form.controls.password.reset();
        this.feedback.set({
          text: 'Confirme seu e-mail, reabra este link e entre com a sua conta.',
          tone: 'info',
        });
        return;
      }
      await this.auth.signIn(email.trim(), password);
    } catch (error) {
      this.feedback.set({
        text: error instanceof Error ? error.message : 'Não foi possível entrar.',
        tone: 'error',
      });
      return;
    } finally {
      this.busy.set(false);
    }
    await this.accept();
  }

  private emailConfirmationUrl(): string {
    const origin = this.document.defaultView?.location.origin ?? this.document.baseURI;
    const url = new URL('/convite', origin);
    const token = this.token();
    if (token) url.searchParams.set('invite', token);
    return url.toString();
  }

  async accept(): Promise<void> {
    const token = this.token();
    if (!token || this.busy()) return;
    this.busy.set(true);
    this.feedback.set(null);
    try {
      const company = await this.team.accept(token);
      await this.auth.loadMemberships();
      this.auth.selectCompany(company);
      await this.router.navigate(['/dashboard'], { replaceUrl: true });
    } catch {
      this.feedback.set({
        text: 'Não foi possível aceitar. Use o e-mail confirmado do convite e confira se o link ainda está válido.',
        tone: 'error',
      });
    } finally {
      this.busy.set(false);
    }
  }
}
