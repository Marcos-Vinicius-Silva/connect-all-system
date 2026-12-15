import { Injectable, inject } from '@angular/core';
import type { ServiceOrderHistoryEntry, ServiceOrderStatus } from './service-orders';
import { Supabase } from './supabase';

export interface WarrantyFamilyOrder {
  id: string;
  number: number;
  status: ServiceOrderStatus;
  created_at: string;
  original: boolean;
  history: Omit<ServiceOrderHistoryEntry, 'changed_by'>[];
}

@Injectable({ providedIn: 'root' })
export class WarrantyReturns {
  private readonly supabase = inject(Supabase);

  list(company: string, order_ref: string): Promise<WarrantyFamilyOrder[]> {
    return this.call('list_order_warranty_family', { company, order_ref });
  }

  create(company: string, original_ref: string, complaint: string, request_ref: string): Promise<string> {
    return this.call('create_warranty_return', { company, original_ref, complaint, request_ref });
  }

  private async call<T>(name: string, fields: Record<string, unknown>): Promise<T> {
    const client = this.supabase.client;
    if (!client) throw new Error('Conexão indisponível.');
    const { data, error } = await client.rpc(name, fields);
    if (error) throw new Error(error.code === 'P0001' ? error.message : 'Não foi possível acessar os retornos.');
    return data as T;
  }
}
