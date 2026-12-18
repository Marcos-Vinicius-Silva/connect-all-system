import { Injectable, inject } from '@angular/core';
import type { DiscountType, PickupStatus } from '../utils/payment-receipt';
import type { ServiceOrderStatus } from './service-orders';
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
  receipt_id?: string | null;
  cents: number;
  fee_percent?: number;
  fee_cents?: number;
  pass_fee_to_client?: boolean;
  charged_cents?: number;
  kind: PaymentKind;
  method: PaymentMethod;
  received_at: string;
  reversed_at: string | null;
  reversal_reason: string | null;
}

export interface OrderPaymentReceiptSummary {
  id: string;
  received_on: string;
  responsible_user_id: string;
  responsible_name: string;
  pass_fee_to_client: boolean;
  gift_description: string | null;
  pickup_status: PickupStatus;
  picked_up_at: string | null;
}

export interface OrderPaymentsSnapshot {
  subtotal: number | null;
  discount_type: DiscountType | null;
  discount_value: number;
  discount_cents: number;
  total: number | null;
  quote_revision: number | null;
  received: number;
  picked_up_at: string | null;
  latest_receipt: OrderPaymentReceiptSummary | null;
  payments: OrderPayment[];
}

export interface ConfirmPaymentReceiptLeg {
  id: string;
  method: PaymentMethod;
  kind: PaymentKind;
  cents: number;
  fee_percent: number;
}

export interface ConfirmPaymentReceiptInput {
  company: string;
  order_ref: string;
  receipt_ref: string;
  target_agreed_total: number | null;
  target_discount_type: DiscountType;
  target_discount_value: number;
  target_received_on: string;
  target_pass_fee_to_client: boolean;
  target_responsible_user_id: string;
  target_gift_description: string | null;
  target_pickup_status: PickupStatus;
  target_picked_up_at: string | null;
  target_require_settlement: boolean;
  target_payments: ConfirmPaymentReceiptLeg[];
}

export interface ConfirmPaymentReceiptResult {
  receipt_id: string;
  status: ServiceOrderStatus;
  subtotal: number | null;
  discount_cents: number;
  total: number | null;
  received: number;
  balance: number | null;
  consumed_reservations: number;
}

@Injectable({ providedIn: 'root' })
export class OrderPayments {
  private readonly supabase = inject(Supabase);

  async read(company: string, order_ref: string): Promise<OrderPaymentsSnapshot> {
    const raw = await this.call<Partial<OrderPaymentsSnapshot>>('read_order_payments', {
      company,
      order_ref,
    });
    const total = raw.total == null ? null : Number(raw.total);
    const subtotal = raw.subtotal === undefined ? total : raw.subtotal == null ? null : Number(raw.subtotal);
    return {
      subtotal,
      discount_type: raw.discount_type ?? null,
      discount_value: Number(raw.discount_value ?? 0),
      discount_cents: Number(raw.discount_cents ?? 0),
      total,
      quote_revision: raw.quote_revision ?? null,
      received: Number(raw.received ?? 0),
      picked_up_at: raw.picked_up_at ?? null,
      latest_receipt: raw.latest_receipt ?? null,
      payments: (raw.payments ?? []).map((payment) => ({
        ...payment,
        cents: Number(payment.cents),
        fee_percent: Number(payment.fee_percent ?? 0),
        fee_cents: Number(payment.fee_cents ?? 0),
        pass_fee_to_client: Boolean(payment.pass_fee_to_client),
        charged_cents: Number(payment.charged_cents ?? payment.cents),
      })),
    };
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

  confirmReceipt(input: ConfirmPaymentReceiptInput): Promise<ConfirmPaymentReceiptResult> {
    return this.call<ConfirmPaymentReceiptResult>(
      'confirm_order_payment_receipt',
      input as unknown as Record<string, unknown>,
    );
  }

  reverse(company: string, order_ref: string, payment_ref: string, reason: string): Promise<void> {
    return this.call('reverse_order_payment', { company, order_ref, payment_ref, reason });
  }

  private async call<T>(name: string, fields: Record<string, unknown>): Promise<T> {
    const client = this.supabase.client;
    if (!client) throw new Error('Conexão indisponível.');
    const { data, error } = await client.rpc(name, fields);
    if (error) {
      if (error.code === 'P0001') throw new Error(error.message);
      if (error.code === 'PGRST202' || error.code === '42883') {
        throw new Error('Função de recebimento ainda não disponível no banco de dados.');
      }
      throw new Error(error.message || 'Não foi possível concluir a operação.');
    }
    return data as T;
  }
}
