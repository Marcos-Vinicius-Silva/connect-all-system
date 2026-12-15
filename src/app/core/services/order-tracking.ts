import { Injectable, inject } from '@angular/core';
import type { ServiceOrderStatus } from './service-orders';
import { Supabase } from './supabase';

interface OrderTrackingSettings {
  token: string;
  pickup_on: string | null;
}

export interface PublicOrderTracking {
  order_number: number;
  company_name: string;
  status: ServiceOrderStatus;
  pickup_on: string | null;
}

@Injectable({ providedIn: 'root' })
export class OrderTracking {
  private readonly supabase = inject(Supabase);

  async read(company: string, order: string): Promise<OrderTrackingSettings | null> {
    const { data, error } = await this.client
      .rpc('read_order_tracking', { company, order_ref: order })
      .maybeSingle<OrderTrackingSettings>();
    if (error) throw error;
    return data;
  }

  async save(company: string, order: string, pickupDate: string | null): Promise<string> {
    const { data, error } = await this.client.rpc('save_order_tracking', {
      company,
      order_ref: order,
      pickup_date: pickupDate,
    });
    if (error || typeof data !== 'string') throw new Error('Falha ao salvar o acompanhamento.');
    return data;
  }

  async lookup(token: string): Promise<PublicOrderTracking | null> {
    const { data, error } = await this.client
      .rpc('read_public_order_tracking', { link_token: token })
      .maybeSingle<PublicOrderTracking>();
    if (error) throw error;
    return data;
  }

  private get client() {
    const client = this.supabase.client;
    if (!client) throw new Error('Conexão indisponível.');
    return client;
  }
}
