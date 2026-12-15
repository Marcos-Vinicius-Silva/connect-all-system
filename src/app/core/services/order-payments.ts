import { Injectable, inject } from '@angular/core';
import { Supabase } from './supabase';

export const paymentMethods = {
  pix: 'Pix',
  cash: 'Dinheiro',
  debit: 'Cartão de débito',
  credit: 'Cartão de crédito',
  transfer: 'Transferência',
  other: 'Outra',
};

export type PaymentMethod = keyof typeof paymentMethods;
export type PaymentKind = 'deposit' | 'payment';

export interface OrderPayment {
  id: string;
  cents: number;
  kind: PaymentKind;
  method: PaymentMethod;
  received_at: string;
  reversed_at: string | null;
  reversal_reason: string | null;
}

export interface OrderPaymentsSnapshot {
  total: number | null;
  quote_revision: number | null;
  received: number;
  payments: OrderPayment[];
}

@Injectable({ providedIn: 'root' })
export class OrderPayments {
  private readonly supabase = inject(Supabase);

  read(company: string, order_ref: string): Promise<OrderPaymentsSnapshot> {
    return this.call('read_order_payments', { company, order_ref });
  }

  setTotal(company: string, order_ref: string, agreed_total: number): Promise<void> {
    return this.call('set_order_payment_total', { company, order_ref, agreed_total });
  }

  record(
    company: string,
    order_ref: string,
    payment_ref: string,
    amount: number,
    payment_kind: PaymentKind,
    payment_method: PaymentMethod,
  ): Promise<void> {
    return this.call('record_order_payment', {
      company,
      order_ref,
      payment_ref,
      amount,
      payment_kind,
      payment_method,
    });
  }

  reverse(company: string, order_ref: string, payment_ref: string, reason: string): Promise<void> {
    return this.call('reverse_order_payment', { company, order_ref, payment_ref, reason });
  }

  private async call<T>(name: string, fields: Record<string, unknown>): Promise<T> {
    const client = this.supabase.client;
    if (!client) throw new Error('Conexão indisponível.');
    const { data, error } = await client.rpc(name, fields);
    if (error) {
      throw new Error(
        error.code === 'P0001' ? error.message : 'Não foi possível concluir a operação.',
      );
    }
    return data as T;
  }
}
