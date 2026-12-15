import { Injectable, inject } from '@angular/core';
import { Supabase } from './supabase';

export interface WarrantyTerms {
  starts_on: string;
  ends_on: string;
  coverage: string;
}

export interface PublicWarranty extends WarrantyTerms {
  order_number: number;
  company_name: string;
}

interface OrderWarranty extends WarrantyTerms {
  token: string;
}

@Injectable({ providedIn: 'root' })
export class Warranties {
  private readonly supabase = inject(Supabase);

  async read(company: string, order: string): Promise<OrderWarranty | null> {
    const { data, error } = await this.client
      .rpc('read_order_warranty', { company, order_ref: order })
      .maybeSingle<OrderWarranty>();
    if (error) throw error;
    return data;
  }

  async save(company: string, order: string, terms: WarrantyTerms): Promise<string> {
    const { data, error } = await this.client.rpc('save_order_warranty', {
      company,
      order_ref: order,
      start_date: terms.starts_on,
      end_date: terms.ends_on,
      terms: terms.coverage,
    });
    if (error || typeof data !== 'string') throw new Error('Não foi possível salvar a garantia.');
    return data;
  }

  async lookup(token: string): Promise<PublicWarranty | null> {
    const { data, error } = await this.client
      .rpc('read_public_warranty', { link_token: token })
      .maybeSingle<PublicWarranty>();
    if (error) throw error;
    return data;
  }

  private get client() {
    const client = this.supabase.client;
    if (!client) throw new Error('Conexão indisponível.');
    return client;
  }
}
