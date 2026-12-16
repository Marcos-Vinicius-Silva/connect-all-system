import { Injectable, computed, inject, signal } from '@angular/core';
import type { Session, User } from '@supabase/supabase-js';
import { Supabase } from './supabase';

export type CompanyRole = 'owner' | 'admin' | 'manager' | 'employee';

export const companyRoleLabels: Record<CompanyRole, string> = {
  owner: 'Proprietário',
  admin: 'Administrador',
  manager: 'Técnico',
  employee: 'Atendente',
};

export interface CompanyMembership {
  companyId: string;
  companyName: string;
  role: CompanyRole;
}

interface MembershipRow {
  role: CompanyMembership['role'];
  companies: { id: string; name: string } | Array<{ id: string; name: string }> | null;
}

@Injectable({ providedIn: 'root' })
export class Auth {
  private readonly supabase = inject(Supabase);
  private readonly activeCompanyKey = 'connect-all-active-company';
  private membershipLoadVersion = 0;

  readonly session = signal<Session | null>(null);
  readonly user = signal<User | null>(null);
  readonly memberships = signal<CompanyMembership[]>([]);
  readonly activeCompanyId = signal<string | null>(null);
  readonly initialized = signal(false);
  readonly isPlatformAdmin = signal(false);
  readonly isAuthenticated = computed(() => this.session() !== null);
  readonly activeMembership = computed(
    () =>
      this.memberships().find((membership) => membership.companyId === this.activeCompanyId()) ??
      null,
  );

  readonly canManageTeam = computed(() => {
    const role = this.activeMembership()?.role;
    return role === 'owner' || role === 'admin';
  });
  readonly canManageStock = computed(() => {
    const role = this.activeMembership()?.role;
    return role === 'owner' || role === 'admin';
  });
  readonly canReserveStock = computed(
    () => this.canManageStock() || this.activeMembership()?.role === 'manager',
  );

  private initialization: Promise<void>;

  constructor() {
    this.initialization = this.initialize();
    window.addEventListener('storage', (event) => {
      if (event.key !== this.activeCompanyKey) return;
      if (!event.newValue) {
        this.activeCompanyId.set(null);
        return;
      }
      if (this.memberships().some((membership) => membership.companyId === event.newValue)) {
        this.activeCompanyId.set(event.newValue);
      }
    });
  }

  waitForInitialization(): Promise<void> {
    return this.initialization;
  }

  async signIn(email: string, password: string, companyId?: string): Promise<void> {
    const client = this.supabase.client;
    if (!client) {
      throw new Error('Configure a URL e a chave publicável do Supabase.');
    }

    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) {
      throw new Error(this.translateAuthError(error.message));
    }

    this.session.set(data.session);
    this.user.set(data.user);
    await this.loadMemberships();
    if (companyId) {
      const selectedMembership = this.memberships().find((membership) => membership.companyId === companyId);
      if (!selectedMembership) {
        await client.auth.signOut();
        this.clearSession();
        throw new Error('Esta conta não está vinculada à loja selecionada. Escolha a loja correta ou solicite acesso ao administrador.');
      }
      this.selectCompany(companyId);
    }
  }

  async signOut(): Promise<void> {
    await this.supabase.client?.auth.signOut();
    this.clearSession();
  }

  selectCompany(companyId: string): void {
    if (!this.memberships().some((membership) => membership.companyId === companyId)) {
      return;
    }

    this.activeCompanyId.set(companyId);
    localStorage.setItem(this.activeCompanyKey, companyId);
  }

  private async initialize(): Promise<void> {
    const client = this.supabase.client;
    if (!client) {
      this.initialized.set(true);
      return;
    }

    const { data } = await client.auth.getSession();
    this.applySession(data.session);

    client.auth.onAuthStateChange((event, session) => {
      this.applySession(session);
      if (session && event !== 'INITIAL_SESSION') {
        void this.loadMemberships();
      } else {
        if (!session) this.clearSession();
      }
    });

    if (data.session) {
      await this.loadMemberships();
    }

    this.initialized.set(true);
  }

  private applySession(session: Session | null): void {
    this.session.set(session);
    this.user.set(session?.user ?? null);
  }

  private clearSession(): void {
    this.session.set(null);
    this.user.set(null);
    this.memberships.set([]);
    this.activeCompanyId.set(null);
    this.isPlatformAdmin.set(false);
    localStorage.removeItem(this.activeCompanyKey);
  }

  async loadMemberships(): Promise<void> {
    const client = this.supabase.client;
    const userId = this.user()?.id;
    if (!client || !userId) {
      return;
    }
    const request = ++this.membershipLoadVersion;

    const { data, error } = await client
      .from('company_memberships')
      .select('role, company_id, companies(id, name)')
      .eq('user_id', userId)
      .order('company_id');

    if (this.user()?.id !== userId || request !== this.membershipLoadVersion) return;
    if (error) {
      this.memberships.set([]);
      this.activeCompanyId.set(null);
      return;
    }

    const memberships = ((data ?? []) as MembershipRow[]).flatMap((row) => {
      const company = Array.isArray(row.companies) ? row.companies[0] : row.companies;
      if (!company?.id || !company?.name) {
        return [];
      }

      return [{ companyId: company.id, companyName: company.name, role: row.role }];
    });

    this.memberships.set(memberships);
    const { data: platformAdmin, error: platformAdminError } = await client.rpc('is_platform_admin');
    if (this.user()?.id !== userId || request !== this.membershipLoadVersion) return;
    this.isPlatformAdmin.set(!platformAdminError && platformAdmin === true);

    const storedCompanyId = localStorage.getItem(this.activeCompanyKey);
    const selected =
      memberships.find((membership) => membership.companyId === this.activeCompanyId()) ??
      memberships.find((membership) => membership.companyId === storedCompanyId);
    this.activeCompanyId.set(selected?.companyId ?? null);
    if (selected) localStorage.setItem(this.activeCompanyKey, selected.companyId);
    else localStorage.removeItem(this.activeCompanyKey);
  }

  private translateAuthError(message: string): string {
    if (message.includes('Invalid login credentials')) {
      return 'E-mail ou senha inválidos.';
    }
    if (message.includes('Email not confirmed')) {
      return 'Confirme o e-mail antes de entrar.';
    }
    return 'Não foi possível entrar. Tente novamente.';
  }
}
