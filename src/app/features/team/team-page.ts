import { AlertBanner, type AlertMessage } from '../../shared/alert-banner';
import { DOCUMENT, DatePipe, Location } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Auth, companyRoleLabels } from '../../core/services/auth';
import { Team, TeamInvite, TeamMember, TeamRole, InvitableCompany } from '../../core/services/team';

@Component({
  imports: [AlertBanner, ReactiveFormsModule, DatePipe],
  template: `
    <main class="team-page ui-page" aria-labelledby="team-title">
      <header class="ui-page-header">
        <div class="ui-page-title-group">
          <span class="ui-page-icon" aria-hidden="true">
            <i class="bi bi-person-badge"></i>
          </span>
          <div>
            <p class="ui-eyebrow">ACESSOS E PERMISSÕES</p>
            <h1 id="team-title">Equipe</h1>
            <p class="ui-page-subtitle">Gerencie vínculos, perfis de acesso e convites da unidade.</p>
          </div>
        </div>
      </header>
      @if (!canManageAnyTeam()) {
        <section class="team-card">
          <p class="muted">Seu perfil não permite gerenciar a equipe desta loja.</p>
        </section>
      } @else {
        <section class="team-card">
          <h2>Convidar pessoa</h2>
          <form [formGroup]="form" (ngSubmit)="invite()">
            <label>
              Unidade
              <select formControlName="companyId" (change)="selectCompany($event)" required>
                <option value="" disabled>Selecione a unidade</option>
                @for (company of companies(); track company.id) {
                  <option [value]="company.id">{{ company.name }}</option>
                }
              </select>
            </label>
            <label>Nome completo <input type="text" formControlName="fullName" maxlength="120" autocomplete="name" /></label>
            <label>E-mail <input type="email" formControlName="email" maxlength="254" /></label>
            <label>
              Perfil
              <select formControlName="role">
                @for (role of assignableRoles(); track role) {
                  <option [value]="role">{{ labels[role] }}</option>
                }
              </select>
            </label>
            <button class="primary" type="submit" [disabled]="busy() || form.invalid">
              Gerar convite
            </button>
          </form>
          <p class="muted">Compartilhe o link com a pessoa convidada. Ele vale por sete dias.</p>
        </section>
        @if (feedback(); as notice) {
          <app-alert-banner [message]="notice.text" [tone]="notice.tone" />
        }
        @if (loading()) {
          <p role="status">Carregando equipe.</p>
        } @else if (loadError()) {
          <button type="button" (click)="reload()">Tentar carregar novamente</button>
        } @else {
          <section class="team-card">
            <h2>Acessos da loja</h2>
            @for (member of members(); track member.user_id) {
              <article class="team-person">
                <strong>{{ member.full_name }}</strong>
                <span>{{ member.email }}</span>
                <span>{{ labels[member.role] }} · {{ member.enabled ? 'Ativo' : 'Suspenso' }}</span>
                @if (canEdit(member)) {
                  <label>
                    Alterar perfil
                    <select
                      [value]="member.role"
                      [disabled]="busy()"
                      (change)="changeRole(member, $event)"
                    >
                      @for (role of assignableRoles(); track role) {
                        <option [value]="role">{{ labels[role] }}</option>
                      }
                    </select>
                  </label>
                  <button type="button" [disabled]="busy()" (click)="toggleAccess(member)">
                    {{ member.enabled ? 'Suspender acesso' : 'Reativar acesso' }}
                  </button>
                }
              </article>
            } @empty {
              <p>Nenhuma pessoa vinculada.</p>
            }
          </section>
          <section class="team-card">
            <h2>Convites pendentes</h2>
            @for (item of invites(); track item.token) {
              <article class="team-person">
                <strong>{{ item.full_name }}</strong>
                <span>{{ item.email }}</span>
                <span
                  >{{ labels[item.role] }} · Expira em
                  {{ item.expires_at | date: 'dd/MM/yyyy HH:mm' }}</span
                >
                <label>Link de convite <input readonly [value]="inviteUrl(item.token)" /></label>
                <div class="team-actions">
                  <button type="button" (click)="copy(item.token)">Copiar link</button>
                  <button type="button" [disabled]="busy()" (click)="revoke(item)">
                    Cancelar convite
                  </button>
                </div>
              </article>
            } @empty {
              <p>Nenhum convite pendente.</p>
            }
          </section>
        }
      }
    </main>
  `,
  styleUrl: './team.scss',
})
export class TeamPage {
  readonly auth = inject(Auth);
  private readonly team = inject(Team);
  private readonly document = inject(DOCUMENT);
  private readonly location = inject(Location);
  private version = 0;

  readonly labels = companyRoleLabels;
  readonly companies = signal<InvitableCompany[]>([]);
  readonly selectedCompanyId = signal<string | null>(null);
  readonly members = signal<TeamMember[]>([]);
  readonly invites = signal<TeamInvite[]>([]);
  readonly loading = signal(false);
  readonly loadError = signal(false);
  readonly busy = signal(false);
  readonly feedback = signal<AlertMessage | null>(null);
  readonly assignableRoles = computed<TeamRole[]>(() =>
    this.auth.isPlatformAdmin() ? ['owner', 'admin', 'manager', 'employee'] : ['manager', 'employee'],
  );
  readonly form = inject(FormBuilder).nonNullable.group({
    companyId: ['', Validators.required],
    fullName: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    role: ['employee' as TeamRole, Validators.required],
  });

  constructor() {
    void this.loadCompanies();
    effect(() => {
      const company = this.selectedCompanyId();
      this.version++;
      this.members.set([]);
      this.invites.set([]);
      this.feedback.set(null);
      this.form.reset({ companyId: company ?? '', fullName: '', email: '', role: 'employee' });
      if (company && this.canManageAnyTeam()) void this.load(company);
    });
  }

  canManageAnyTeam(): boolean {
    return this.auth.isPlatformAdmin() || this.companies().length > 0;
  }

  async loadCompanies(): Promise<void> {
    try {
      const companies = await this.team.listInvitableCompanies();
      this.companies.set(companies);
      const active = this.auth.activeCompanyId();
      const preferred = companies.find((company) => company.id === active)?.id ?? companies[0]?.id ?? null;
      if (preferred) {
        this.selectedCompanyId.set(preferred);
        this.form.controls.companyId.setValue(preferred);
        await this.load(preferred);
      }
    } catch {
      this.feedback.set({ text: 'Não foi possível carregar as unidades disponíveis.', tone: 'error' });
    }
  }

  selectCompany(event: Event): void {
    const companyId = (event.target as HTMLSelectElement).value;
    if (!this.companies().some((company) => company.id === companyId)) return;
    this.selectedCompanyId.set(companyId);
    void this.load(companyId);
  }

  canEdit(member: TeamMember): boolean {
    return (
      member.user_id !== this.auth.user()?.id &&
      this.assignableRoles().includes(member.role)
    );
  }

  reload(): void {
    const company = this.selectedCompanyId();
    if (company && this.canManageAnyTeam()) void this.load(company);
  }

  async invite(): Promise<void> {
    const { companyId, fullName, email, role } = this.form.getRawValue();
    if (this.form.invalid || !this.assignableRoles().includes(role) || companyId !== this.selectedCompanyId()) return;
    await this.change(async (company) => {
      await this.team.invite(company, fullName, email, role);
      if (company === this.selectedCompanyId()) this.form.patchValue({ fullName: '', email: '', role: 'employee' });
    }, 'Convite gerado. Copie o link na lista de convites.');
  }

  async changeRole(member: TeamMember, event: Event): Promise<void> {
    const input = event.target as HTMLSelectElement;
    const role = this.assignableRoles().find((value) => value === input.value);
    input.value = member.role;
    if (!role || !this.canEdit(member) || role === member.role) return;
    await this.change(
      (company) => this.team.update(company, member, role, null),
      'Perfil atualizado.',
    );
  }

  async toggleAccess(member: TeamMember): Promise<void> {
    if (!this.canEdit(member)) return;
    await this.change(
      (company) => this.team.update(company, member, null, !member.enabled),
      member.enabled ? 'Acesso suspenso.' : 'Acesso reativado.',
    );
  }

  async revoke(item: TeamInvite): Promise<void> {
    await this.change((company) => this.team.revoke(company, item.token), 'Convite cancelado.');
  }

  inviteUrl(token: string): string {
    const url = new URL(this.location.prepareExternalUrl('/convite'), this.document.baseURI);
    url.searchParams.set('invite', token);
    return url.href;
  }

  async copy(token: string): Promise<void> {
    try {
      const clipboard = this.document.defaultView?.navigator.clipboard;
      if (!clipboard) throw new Error();
      await clipboard.writeText(this.inviteUrl(token));
      this.feedback.set({ text: 'Link copiado.', tone: 'success' });
    } catch {
      this.feedback.set({ text: 'Selecione e copie o endereço no campo do link.', tone: 'info' });
    }
  }

  private async change(action: (company: string) => Promise<void>, success: string): Promise<void> {
    const company = this.selectedCompanyId();
    if (!company || !this.canManageAnyTeam() || this.busy()) return;
    this.busy.set(true);
    this.feedback.set(null);
    try {
      await action(company);
      if (this.selectedCompanyId() !== company) return;
      this.feedback.set({ text: success, tone: 'success' });
      await this.load(company);
    } catch (error) {
      if (this.selectedCompanyId() === company) {
        const message = error as { code?: string; message?: string };
        this.feedback.set({
          text:
            message.code === 'P0001' && message.message
              ? message.message
              : 'Não foi possível alterar a equipe.',
          tone: 'error',
        });
      }
    } finally {
      this.busy.set(false);
    }
  }

  private async load(company: string): Promise<void> {
    const version = ++this.version;
    this.loading.set(true);
    this.loadError.set(false);
    try {
      const { members, invites } = await this.team.list(company);
      if (version !== this.version) return;
      this.members.set(members);
      this.invites.set(invites);
    } catch {
      if (version !== this.version) return;
      this.loadError.set(true);
      this.feedback.set({ text: 'Não foi possível carregar a equipe da loja.', tone: 'error' });
    } finally {
      if (version === this.version) this.loading.set(false);
    }
  }
}
