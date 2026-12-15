import { Injectable, inject } from '@angular/core';
import { Supabase } from './supabase';

export interface OperationsReport {
  delivered_count: number;
  average_hours: number | null;
  with_due_date: number;
  on_time: number;
  on_time_percentage: number | null;
  warranty_returns: number;
  queue: {
    technician: string;
    active_orders: number;
    ready_orders: number;
    overdue_orders: number;
  }[];
}

export interface ReportPeriod {
  start: string;
  end: string;
}

@Injectable({ providedIn: 'root' })
export class OperationsReports {
  private readonly supabase = inject(Supabase);

  async read(company: string, period: ReportPeriod): Promise<OperationsReport> {
    const client = this.supabase.client;
    if (!client) throw new Error('Conexão indisponível.');
    const { data, error } = await client.rpc('read_operations_report', {
      company,
      starts_on: period.start,
      ends_on: period.end,
    });
    if (error)
      throw new Error(
        error.code === 'P0001' ? error.message : 'Não foi possível carregar o relatório.',
      );
    return data as OperationsReport;
  }
}
