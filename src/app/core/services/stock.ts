import { Injectable, inject } from '@angular/core';
import { Supabase } from './supabase';

export interface StockPart {
  id: string;
  sku: string;
  name: string;
  minimum: number;
  on_hand: number;
  reserved: number;
}

export interface PurchaseItem {
  part_id: string;
  quantity: number;
}

export interface StockPurchase {
  id: string;
  supplier: string;
  expected_on: string | null;
  created_at: string;
  finished_at: string | null;
  status: 'ordered' | 'received' | 'cancelled';
  items: (PurchaseItem & Pick<StockPart, 'name' | 'sku'>)[];
}

export interface StockReservation {
  id: string;
  quantity: number;
  status: 'reserved' | 'consumed' | 'released' | 'reversed';
  stock_parts: Pick<StockPart, 'name' | 'sku'> | null;
}

export interface StockMovement {
  id: string;
  quantity: number;
  reason: string;
  created_at: string;
}

export function availableUnits(part: StockPart): number {
  return part.on_hand - part.reserved;
}

@Injectable({ providedIn: 'root' })
export class Stock {
  private readonly supabase = inject(Supabase);

  async parts(company: string): Promise<StockPart[]> {
    const { data, error } = await this.client
      .from('stock_parts')
      .select('id, sku, name, minimum, on_hand, reserved')
      .eq('company_id', company)
      .order('name');
    if (error) throw error;
    return data ?? [];
  }

  async purchases(company: string): Promise<StockPurchase[]> {
    const { data, error } = await this.client
      .from('stock_purchases')
      .select('id, supplier, expected_on, created_at, finished_at, status, items')
      .eq('company_id', company)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data ?? [];
  }

  async movements(company: string, part: string): Promise<StockMovement[]> {
    const { data, error } = await this.client
      .from('stock_movements')
      .select('id, quantity, reason, created_at')
      .eq('company_id', company)
      .eq('part_id', part)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    return data ?? [];
  }

  async reservations(company: string, order: string): Promise<StockReservation[]> {
    const { data, error } = await this.client
      .from('stock_reservations')
      .select('id, quantity, status, stock_parts(name, sku)')
      .eq('company_id', company)
      .eq('order_id', order)
      .order('created_at', { ascending: false })
      .overrideTypes<StockReservation[]>();
    if (error) throw error;
    return data ?? [];
  }

  savePart(company: string, part: string | null, sku: string, name: string, minimum: number) {
    return this.mutate('save_stock_part', {
      company,
      part_ref: part,
      part_sku: sku,
      part_name: name,
      part_minimum: minimum,
    });
  }

  adjust(company: string, part: string, difference: number, reason: string) {
    return this.mutate('adjust_stock_part', {
      company,
      part_ref: part,
      difference,
      adjustment_reason: reason,
    });
  }

  createPurchase(company: string, supplier: string, due: string | null, items: PurchaseItem[]) {
    return this.mutate('create_stock_purchase', {
      company,
      supplier_name: supplier,
      expected_date: due,
      purchase_items: items,
    });
  }

  finishPurchase(company: string, purchase: string, decision: 'received' | 'cancelled') {
    return this.mutate('finish_stock_purchase', { company, purchase_ref: purchase, decision });
  }

  reserve(company: string, order: string, part: string, units: number) {
    return this.mutate('reserve_stock_part', { company, order_ref: order, part_ref: part, units });
  }

  finishReservation(
    company: string,
    order: string,
    reservation: string,
    decision: 'released' | 'consumed' | 'reversed',
  ) {
    return this.mutate('finish_stock_reservation', {
      company,
      order_ref: order,
      reservation_ref: reservation,
      decision,
    });
  }

  private async mutate(name: string, args: Record<string, unknown>): Promise<void> {
    const { error } = await this.client.rpc(name, args);
    if (error) {
      throw new Error(
        error.code === 'P0001' ? error.message : 'Não foi possível concluir a movimentação.',
      );
    }
  }

  private get client() {
    const client = this.supabase.client;
    if (!client) throw new Error('Conexão indisponível.');
    return client;
  }
}
