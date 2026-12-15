import { Injectable, inject } from '@angular/core';
import type { IntakeChecks } from './service-orders';
import { Supabase } from './supabase';

export type AcceptanceStage = 'intake' | 'pickup';

export const acceptanceStages = {
  intake: 'Aceite de entrada',
  pickup: 'Confirmação de retirada',
};

export interface OrderAcceptance {
  id: string;
  token: string;
  stage: AcceptanceStage;
  issued_at: string;
  confirmed_at: string | null;
  confirmed_name: string | null;
  is_open: boolean;
  current_cycle: boolean;
}

export interface PublicAcceptance {
  company_name: string;
  order_number: number;
  stage: AcceptanceStage;
  device_model: string | null;
  accessories: string | null;
  checks: IntakeChecks;
  terms: string;
  confirmed_at: string | null;
  is_open: boolean;
}

@Injectable({ providedIn: 'root' })
export class OrderAcceptances {
  private readonly supabase = inject(Supabase);

  list(company: string, order_ref: string): Promise<OrderAcceptance[]> {
    return this.call('list_order_acceptances', { company, order_ref });
  }

  issue(company: string, order_ref: string, target_stage: AcceptanceStage): Promise<void> {
    return this.call('issue_order_acceptance', { company, order_ref, target_stage });
  }

  async lookup(link_token: string): Promise<PublicAcceptance | null> {
    const { data, error } = await this.client
      .rpc('read_public_order_acceptance', { link_token })
      .maybeSingle<PublicAcceptance>();
    if (error) throw error;
    return data;
  }

  confirm(link_token: string, signer: string, agreed: boolean): Promise<void> {
    return this.call('confirm_order_acceptance', { link_token, signer, agreed });
  }

  private async call<T>(name: string, fields: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.rpc(name, fields);
    if (error)
      throw new Error(
        error.code === 'P0001' ? error.message : 'Não foi possível concluir a confirmação.',
      );
    return data as T;
  }

  private get client() {
    const client = this.supabase.client;
    if (!client) throw new Error('Conexão indisponível.');
    return client;
  }
}
