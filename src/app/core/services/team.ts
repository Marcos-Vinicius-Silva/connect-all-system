import { Injectable, inject } from '@angular/core';
import { CompanyRole } from './auth';
import { Supabase } from './supabase';

export type TeamRole = CompanyRole;

export interface InvitableCompany {\n  id: string;\n  name: string;\n}\n\nexport interface TeamMember {
  user_id: string;
  full_name: string;
  email: string;
  role: CompanyRole;
  enabled: boolean;
}

export interface TeamInvite {
  token: string;
  full_name: string;
  email: string;
  role: TeamRole;
  expires_at: string;
}

@Injectable({ providedIn: 'root' })
export class Team {
  private readonly supabase = inject(Supabase);

  async listInvitableCompanies(): Promise<InvitableCompany[]> {\n    const { data, error } = await this.client.rpc('list_invitable_companies');\n    if (error) throw error;\n    return (data ?? []) as InvitableCompany[];\n  }\n\n  async list(company: string): Promise<{ members: TeamMember[]; invites: TeamInvite[] }> {
    const [members, invites] = await Promise.all([
      this.client.rpc('list_company_team', { target_company: company }),
      this.client.rpc('list_company_invites', { target_company: company }),
    ]);
    if (members.error) throw members.error;
    if (invites.error) throw invites.error;
    return { members: members.data ?? [], invites: invites.data ?? [] };
  }

  async invite(company: string, fullName: string, email: string, role: TeamRole): Promise<void> {
    const { error } = await this.client.rpc('create_company_invite', {
      target_company: company,
      invite_email: email,
      invite_full_name: fullName,
      invite_role: role,
    });
    if (error) throw error;
  }

  async revoke(company: string, token: string): Promise<void> {
    const { error } = await this.client.rpc('revoke_company_invite', {
      target_company: company,
      invite_token: token,
    });
    if (error) throw error;
  }

  async update(
    company: string,
    member: TeamMember,
    role: CompanyRole | null,
    enabled: boolean | null,
  ): Promise<void> {
    const { error } = await this.client.rpc('set_company_member_access', {
      target_company: company,
      target_user: member.user_id,
      new_role: role,
      access_enabled: enabled,
    });
    if (error) throw error;
  }

  async accept(token: string): Promise<string> {
    const { data, error } = await this.client.rpc('accept_company_invite', { invite_token: token });
    if (error) throw error;
    return data as string;
  }

  async register(email: string, password: string, emailRedirectTo: string): Promise<boolean> {
    const { data, error } = await this.client.auth.signUp({
      email,
      password,
      options: { emailRedirectTo },
    });
    if (error)
      throw new Error(
        'Não foi possível criar a conta. Confira os dados ou entre se já tem cadastro.',
      );
    return !!data.session;
  }

  private get client() {
    const client = this.supabase.client;
    if (!client) throw new Error('Conexão indisponível.');
    return client;
  }
}
