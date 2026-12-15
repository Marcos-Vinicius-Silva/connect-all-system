import { Injectable, inject } from '@angular/core';
import { Supabase } from './supabase';

export interface QuoteItem {
  kind: 'part' | 'labor';
  description: string;
  quantity: number;
  cents: number;
  similar_cents: number | null;
}

export type QuoteDecision = 'approved' | 'declined';

export interface QuoteSnapshot {
  revision: number;
  items: QuoteItem[];
  state: 'pending' | QuoteDecision | 'superseded' | 'closed';
  answered_at: string | null;
  similar_items: number[] | null;
  approved_total: number | null;
}

export interface OrderQuote extends QuoteSnapshot {
  token: string;
}

export interface PublicQuote extends QuoteSnapshot {
  company_name: string;
  order_number: number;
}

export const quoteStates: Record<QuoteSnapshot['state'], string> = {
  pending: 'Aguardando resposta',
  approved: 'Aprovado',
  declined: 'Recusado',
  superseded: 'Substituído por uma revisão',
  closed: 'Encerrado',
};

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function quoteMoney(cents: number): string {
  return brl.format(cents / 100);
}

export function quoteTotal(items: QuoteItem[], similar: readonly number[] = []): number {
  return items.reduce((total, item, index) => {
    const price = similar.includes(index) ? (item.similar_cents ?? item.cents) : item.cents;
    return total + item.quantity * price;
  }, 0);
}

@Injectable({ providedIn: 'root' })
export class OrderQuotes {
  private readonly supabase = inject(Supabase);

  async list(company: string, order_ref: string): Promise<OrderQuote[]> {
    const { data, error } = await this.client.rpc('read_order_quotes', { company, order_ref });
    if (error) throw error;
    return data ?? [];
  }

  async publish(company: string, order_ref: string, quote_items: QuoteItem[]): Promise<void> {
    const { error } = await this.client.rpc('publish_order_quote', {
      company,
      order_ref,
      quote_items,
    });
    if (error) throw error;
  }

  async lookup(link_token: string): Promise<PublicQuote | null> {
    const { data, error } = await this.client
      .rpc('read_public_order_quote', { link_token })
      .maybeSingle<PublicQuote>();
    if (error) throw error;
    return data;
  }

  async answer(
    link_token: string,
    decision: QuoteDecision,
    chosen_similar: number[],
  ): Promise<void> {
    const { error } = await this.client.rpc('answer_order_quote', {
      link_token,
      decision,
      chosen_similar,
    });
    if (error) throw error;
  }

  private get client() {
    const client = this.supabase.client;
    if (!client) throw new Error('Conexão indisponível.');
    return client;
  }
}
