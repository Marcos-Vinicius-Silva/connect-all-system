import { Injectable, inject } from '@angular/core';
import type { CompanyRole } from './auth';
import { Supabase } from './supabase';

export type ServiceOrderStatus =
  | 'aberta'
  | 'em_diagnostico'
  | 'aguardando_aprovacao'
  | 'aguardando_peca'
  | 'em_reparo'
  | 'pronta'
  | 'pago'
  | 'interrompido'
  | 'entregue'
  | 'cancelada';

export const serviceOrderWorkflowStatuses = [
  'em_diagnostico',
  'aguardando_peca',
  'em_reparo',
  'pronta',
  'pago',
  'interrompido',
] as const satisfies readonly ServiceOrderStatus[];

export type ServiceOrderWorkflowStatus = (typeof serviceOrderWorkflowStatuses)[number];

export const serviceOrderStatusLabels: Record<ServiceOrderStatus, string> = {
  aberta: 'Em Análise',
  em_diagnostico: 'Em Análise',
  aguardando_aprovacao: 'Em Análise',
  aguardando_peca: 'Aguardando Peça',
  em_reparo: 'Em Serviço',
  pronta: 'Concluído',
  pago: 'Pago',
  interrompido: 'Interrompido',
  entregue: 'Entregue',
  cancelada: 'Cancelada',
};

const everyWorkflowStatus = [...serviceOrderWorkflowStatuses] as const;

export const serviceOrderTransitions: Record<ServiceOrderStatus, readonly ServiceOrderWorkflowStatus[]> = {
  aberta: everyWorkflowStatus,
  em_diagnostico: everyWorkflowStatus,
  aguardando_aprovacao: everyWorkflowStatus,
  aguardando_peca: everyWorkflowStatus,
  em_reparo: everyWorkflowStatus,
  pronta: everyWorkflowStatus,
  pago: everyWorkflowStatus,
  interrompido: everyWorkflowStatus,
  entregue: everyWorkflowStatus,
  cancelada: everyWorkflowStatus,
};

export interface ServiceOrderHistoryEntry {
  id: string;
  previous_status: ServiceOrderStatus | null;
  new_status: ServiceOrderStatus;
  changed_by: string;
  changed_at: string;
  observations: string | null;
}

export interface ServiceOrderActivityEntry {
  id: string;
  actor_name: string;
  action: string;
  details: Record<string, unknown>;
  occurred_at: string;
}

export interface ServiceOrderItem {
  id: string;
  item_type: OpeningItemType;
  description: string;
  quantity: number;
  unit_price_cents: number;
  supplier: string | null;
}

export interface OrderAssignee {
  user_id: string;
  display_name: string;
  assignable: boolean;
}

export interface OrderAssignment {
  assigned_to: string | null;
  completion_due_on: string | null;
}

export interface ServiceOrderDetails {
  order: ServiceOrder;
  history: ServiceOrderHistoryEntry[];
  activity: ServiceOrderActivityEntry[];
}

export const intakeItems = [
  { key: 'power', label: 'Liga normalmente' },
  { key: 'screen', label: 'Tela e toque' },
  { key: 'charging', label: 'Carregamento' },
] as const;

export type IntakeCheck = 'ok' | 'fault';
export type IntakeChecks = Partial<Record<(typeof intakeItems)[number]['key'], IntakeCheck>>;

export interface OrderIntake {
  deviceModel: string;
  deviceId: string | null;
  accessories: string;
  checks: IntakeChecks;
  finalReport: string;
  unlockType: 'password' | 'pattern' | null;
  unlockSecret: string | null;
}

export interface OrderUnlockCredential {
  credential_type: 'password' | 'pattern';
  credential_secret: string;
}

export interface ServiceCatalogItem {
  id: string;
  company_id: string;
  name: string;
  price_cents: number;
  active: boolean;
}

export interface OrderIntakeMember {
  user_id: string;
  display_name: string;
  role: CompanyRole;
}

export type OpeningItemType = 'service' | 'part' | 'part_manual';
export interface OpeningOrderItem {
  item_type: OpeningItemType;
  catalog_service_id: string | null;
  part_id: string | null;
  description: string;
  quantity: number;
  unit_price_cents: number;
  supplier: string | null;
}

export interface OrderOpeningDetails {
  items: OpeningOrderItem[];
  receivedBy: string;
  assignedTo: string | null;
  initialPaymentCents: number;
  initialPaymentMethod: string | null;
}

interface ServiceOrderPhotoRow {
  photo_type: 'antes' | 'depois';
  storage_path: string;
}

interface ServiceOrderRow extends OrderAssignment {
  id: string;
  number: number;
  status: ServiceOrderStatus;
  problem_description: string;
  internal_notes: string | null;
  device_model?: string | null;
  device_id?: string | null;
  final_report?: string | null;
  received_accessories?: string | null;
  intake_checks?: IntakeChecks;
  created_at: string;
  picked_up_at?: string | null;
  created_by?: string;
  received_by?: string | null;
  service_order_items?: ServiceOrderItem[];
  service_order_photos?: ServiceOrderPhotoRow[];
  clients:
    | { id: string; name: string; phone: string | null; email?: string | null; person_type?: 'fisica' | 'juridica'; document?: string | null; created_by?: string }
    | Array<{ id: string; name: string; phone: string | null; email?: string | null; person_type?: 'fisica' | 'juridica'; document?: string | null; created_by?: string }>
    | null;
}

export interface ServiceOrder extends OrderAssignment {
  id: string;
  number: number;
  status: ServiceOrderStatus;
  problem_description: string;
  internal_notes: string | null;
  device_model?: string | null;
  device_id?: string | null;
  final_report?: string | null;
  received_accessories?: string | null;
  intake_checks?: IntakeChecks;
  created_at: string;
  picked_up_at?: string | null;
  created_by?: string;
  received_by?: string | null;
  service_order_items?: ServiceOrderItem[];
  total_cents?: number | null;
  photo_urls: {
    antes: string | null;
    depois: string | null;
  };
  clients: {
    id: string;
    name: string;
    phone: string | null;
    email?: string | null;
    person_type?: 'fisica' | 'juridica';
    document?: string | null;
    created_by?: string;
  } | null;
}

export interface ServiceOrderAuditRow {
  id: string;
  number: number;
  status: ServiceOrderStatus;
  problem_description: string;
  device_model?: string | null;
  created_at: string;
  assigned_to: string | null;
  completion_due_on: string | null;
  clients: { name: string; phone: string | null } | null;
}

@Injectable({ providedIn: 'root' })
export class ServiceOrders {
  private readonly supabase = inject(Supabase);

  async oldestActive(
    companyId: string,
  ): Promise<Pick<ServiceOrder, 'id' | 'number' | 'device_model' | 'status' | 'created_at'>[]> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');

    const { data, error } = await client
      .from('service_orders')
      .select('id, number, device_model, status, created_at')
      .eq('company_id', companyId)
      .not('status', 'in', '(entregue,cancelada)')
      .order('created_at')
      .order('number')
      .limit(5);
    if (error) throw new Error('Não foi possível carregar as ordens mais antigas.');
    return data ?? [];
  }

  async countByStatus(companyId: string, status: ServiceOrderStatus): Promise<number> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');

    const statuses: ServiceOrderStatus[] =
      status === 'em_diagnostico'
        ? ['aberta', 'em_diagnostico', 'aguardando_aprovacao']
        : [status];

    const { count, error } = await client
      .from('service_orders')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .in('status', statuses);
    if (error || count === null) throw new Error('Não foi possível carregar o indicador.');
    return count;
  }

  async paymentBalance(company: string, order_ref: string): Promise<{ total: number | null; received: number }> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');
    const { data, error } = await client.rpc('read_order_payments', { company, order_ref });
    if (error || !data) throw new Error('Não foi possível verificar o saldo da OS.');
    return { total: data.total == null ? null : Number(data.total), received: Number(data.received ?? 0) };
  }

  async list(companyId: string): Promise<ServiceOrder[]> {
    const [orders, totals] = await Promise.all([
      this.fetchOrders(companyId),
      this.listTotals(companyId),
    ]);
    if (!totals) return orders;
    return orders.map((order) => ({
      ...order,
      total_cents: totals.get(order.id) ?? null,
    }));
  }

  private async listTotals(companyId: string): Promise<Map<string, number | null> | null> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');
    const { data, error } = await client.rpc('list_service_order_totals', { company: companyId });
    const missingFunction =
      error?.code === 'PGRST202' ||
      error?.code === '42883' ||
      /could not find the function|list_service_order_totals/i.test(error?.message ?? '');
    if (missingFunction) return null;
    if (error) throw new Error('Não foi possível carregar os valores das ordens.');
    const rows = (data ?? []) as Array<{ order_id: string; total: number | string | null }>;
    return new Map(
      rows.map((row) => [row.order_id, row.total == null ? null : Number(row.total)]),
    );
  }

  async listForAudit(
    companyId: string,
    period: { start: string; end: string; allTime?: boolean },
  ): Promise<ServiceOrderAuditRow[]> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');
    const start = new Date(`${period.start}T00:00:00-03:00`).toISOString();
    const nextDay = new Date(`${period.end}T00:00:00-03:00`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    const endExclusive = nextDay.toISOString();
    const rows: ServiceOrderAuditRow[] = [];
    const pageSize = 1000;
    let offset = 0;

    while (true) {
      let query = client
        .from('service_orders')
        .select(
          'id, number, status, problem_description, device_model, created_at, assigned_to, completion_due_on, clients(name, phone)',
        )
        .eq('company_id', companyId)
        .order('created_at', { ascending: true })
        .order('number', { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (!period.allTime) query = query.gte('created_at', start).lt('created_at', endExclusive);

      const { data, error } = await query;
      if (error) throw new Error('Não foi possível gerar a auditoria das ordens.');
      const page = (data ?? []) as unknown as Array<
        Omit<ServiceOrderAuditRow, 'clients'> & {
          clients: ServiceOrderAuditRow['clients'] | ServiceOrderAuditRow['clients'][];
        }
      >;
      rows.push(
        ...page.map((row) => ({
          ...row,
          clients: Array.isArray(row.clients) ? (row.clients[0] ?? null) : row.clients,
        })),
      );
      if (page.length < pageSize) break;
      offset += pageSize;
    }

    return rows;
  }

  async details(companyId: string, orderId: string): Promise<ServiceOrderDetails | null> {
    const client = this.supabase.client;
    if (!client) {
      throw new Error('Configure a conexão com o Supabase.');
    }

    const [order] = await this.fetchOrders(companyId, orderId);
    if (!order) return null;

    const { data, error } = await client
      .from('service_order_status_history')
      .select('id, previous_status, new_status, changed_by, changed_at, observations')
      .eq('service_order_id', order.id)
      .order('changed_at', { ascending: false })
      .order('id');

    if (error) {
      throw new Error('Não foi possível carregar o histórico da ordem de serviço.');
    }

    const { data: activity, error: activityError } = await client.rpc('read_service_order_activity', {
      target_company: companyId,
      target_order: order.id,
    });
    if (activityError) throw new Error('Não foi possível carregar o histórico de atividades.');
    return {
      order,
      history: (data ?? []) as ServiceOrderHistoryEntry[],
      activity: (activity ?? []) as ServiceOrderActivityEntry[],
    };
  }

  async changeStatus(
    companyId: string,
    order: ServiceOrder,
    status: ServiceOrderStatus,
    observations: string,
  ): Promise<void> {
    const client = this.supabase.client;
    if (!client) {
      throw new Error('Configure a conexão com o Supabase.');
    }

    const { error } = await client.rpc('change_service_order_status', {
      target_company_id: companyId,
      target_order_id: order.id,
      expected_status: order.status,
      target_status: status,
      target_observations: observations.trim() || null,
    });

    if (error) {
      throw new Error(
        error.code === 'P0001' ? error.message : 'Não foi possível atualizar o status.',
      );
    }
  }

  async listAssignees(company: string): Promise<OrderAssignee[]> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');
    const { data, error } = await client.rpc('list_order_assignees', { company });
    if (error) throw new Error('Não foi possível consultar os responsáveis.');
    return data ?? [];
  }

  async listIntakeMembers(company: string): Promise<OrderIntakeMember[]> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');
    const { data, error } = await client.rpc('list_order_intake_members', { company });
    if (error) throw new Error('Não foi possível consultar a equipe desta loja.');
    return data ?? [];
  }

  async serviceCatalog(company: string): Promise<ServiceCatalogItem[]> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');
    const { data, error } = await client.from('company_service_catalog')
      .select('id, company_id, name, price_cents, active').eq('company_id', company)
      .eq('active', true).order('name');
    if (error) throw new Error('Não foi possível carregar o catálogo de serviços.');
    return data ?? [];
  }

  async saveCatalogService(company: string, name: string, priceCents: number): Promise<ServiceCatalogItem> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');
    const { data, error } = await client.rpc('save_company_service_catalog_item', {
      company, service_name: name, price_cents: priceCents,
    });
    if (error) throw new Error(error.code === 'P0001' ? error.message : 'Não foi possível cadastrar o serviço.');
    return { id: data as string, company_id: company, name, price_cents: priceCents, active: true };
  }

  async saveAssignment(
    company: string,
    order: ServiceOrder,
    assignment: OrderAssignment,
  ): Promise<void> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');
    const { error } = await client.rpc('save_order_assignment', {
      company,
      order_ref: order.id,
      assignee: assignment.assigned_to,
      due_on: assignment.completion_due_on,
      expected_assignee: order.assigned_to,
      expected_due_on: order.completion_due_on,
    });
    if (error) {
      throw new Error(
        error.code === 'P0001' ? error.message : 'Não foi possível salvar o responsável e o prazo.',
      );
    }
  }

  async saveFinalReport(
    company: string,
    orderId: string,
    expectedReport: string | null,
    report: string,
  ): Promise<void> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');
    const { error } = await client.rpc('save_order_final_report', {
      target_company_id: company,
      target_order_id: orderId,
      expected_report: expectedReport,
      target_report: report.trim() || null,
    });
    if (error) throw new Error(error.code === 'P0001' ? error.message : 'Não foi possível salvar o laudo final.');
  }

  private async fetchOrders(companyId: string, orderId?: string): Promise<ServiceOrder[]> {
    const client = this.supabase.client;
    if (!client) {
      throw new Error('Configure a conexão com o Supabase.');
    }

    const query = client
      .from('service_orders')
      .select(
        orderId
          ? '*, clients(id, name, phone, email, person_type, document, created_by), service_order_photos(photo_type, storage_path), service_order_items(id, item_type, description, quantity, unit_price_cents, supplier)'
          : 'id, number, status, problem_description, internal_notes, device_model, device_id, final_report, received_accessories, intake_checks, created_at, created_by, assigned_to, completion_due_on, clients(id, name, phone), service_order_photos(photo_type, storage_path), service_order_items(quantity, unit_price_cents)',
      )
      .eq('company_id', companyId)
      .order('created_at', { ascending: false });
    const { data, error } = await (orderId ? query.eq('id', orderId) : query);

    if (error) {
      throw new Error('Não foi possível carregar as ordens de serviço.');
    }

    const rows = (data ?? []) as unknown as ServiceOrderRow[];
    const allPaths = rows.flatMap((row) =>
      (row.service_order_photos ?? []).map((photo) => photo.storage_path),
    );

    const signedUrls = allPaths.length
      ? await client.storage.from('service-order-photos').createSignedUrls(allPaths, 3600)
      : null;
    const urlByPath = new Map(
      (signedUrls?.data ?? []).map((item, index) => [allPaths[index], item.signedUrl ?? null]),
    );

    return rows.map((row) => {
      const photos = row.service_order_photos ?? [];
      return {
        ...row,
        clients: Array.isArray(row.clients) ? (row.clients[0] ?? null) : row.clients,
        photo_urls: {
          antes:
            urlByPath.get(
              photos.find((photo) => photo.photo_type === 'antes')?.storage_path ?? '',
            ) ?? null,
          depois:
            urlByPath.get(
              photos.find((photo) => photo.photo_type === 'depois')?.storage_path ?? '',
            ) ?? null,
        },
      };
    });
  }

  async create(
    companyId: string,
    clientId: string,
    problemDescription: string,
    internalNotes: string,
    intake?: OrderIntake,
    opening?: OrderOpeningDetails,
  ): Promise<string> {
    const client = this.supabase.client;
    if (!client) {
      throw new Error('Configure a conexão com o Supabase.');
    }

    const args = {
      target_company_id: companyId,
      target_client_id: clientId,
      target_problem_description: problemDescription,
      target_internal_notes: internalNotes.trim() || null,
    };
    const { data, error } = await client.rpc('create_service_order_with_details', {
      ...args,
      target_device_id: intake?.deviceId ?? null,
      target_device_model: intake?.deviceModel.trim() ?? null,
      target_received_accessories: intake?.accessories.trim() ?? null,
      target_intake_checks: intake?.checks ?? {},
      target_final_report: intake?.finalReport.trim() ?? null,
      target_unlock_type: intake?.unlockType ?? null,
      target_unlock_secret: intake?.unlockSecret ?? null,
      target_items: opening?.items ?? [],
      target_received_by: opening?.receivedBy ?? null,
      target_assigned_to: opening?.assignedTo ?? null,
      target_initial_payment_cents: opening?.initialPaymentCents ?? 0,
      target_initial_payment_method: opening?.initialPaymentMethod ?? null,
    });

    if (error) {
      throw new Error(error.message || 'Não foi possível criar a ordem de serviço.');
    }

    if (!data) {
      throw new Error('A OS foi criada, mas não foi possível continuar.');
    }

    return data as string;
  }

  async getOrderUnlockCredential(companyId: string, orderId: string): Promise<OrderUnlockCredential | null> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');
    const { data, error } = await client.rpc('get_service_order_unlock_credential', {
      target_company_id: companyId,
      target_order_id: orderId,
    });
    if (error) throw new Error(error.message || 'Não foi possível consultar a senha do aparelho.');
    const credential = (data as OrderUnlockCredential[] | null)?.[0];
    return credential ?? null;
  }

  async deletePermanently(companyId: string, orderId: string): Promise<number> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');

    const { data, error } = await client.rpc('delete_service_order_permanently', {
      target_company_id: companyId,
      target_order_id: orderId,
    });

    if (error) {
      throw new Error(
        error.code === 'P0001'
          ? error.message
          : error.message || 'Não foi possível excluir a ordem de serviço permanentemente.',
      );
    }

    const result = (data ?? {}) as { number?: number; photo_paths?: string[] };
    const paths = Array.isArray(result.photo_paths) ? result.photo_paths.filter(Boolean) : [];
    if (paths.length) {
      await client.storage.from('service-order-photos').remove(paths).catch(() => undefined);
    }
    return Number(result.number ?? 0);
  }

  async uploadPhotos(
    companyId: string,
    orderId: string,
    beforePhoto: File | null,
    afterPhoto: File | null,
  ): Promise<void> {
    const client = this.supabase.client;
    if (!client) {
      throw new Error('Configure a conexão com o Supabase.');
    }

    const photos: Array<{ file: File; type: 'antes' | 'depois' }> = [];
    if (beforePhoto) photos.push({ file: beforePhoto, type: 'antes' });
    if (afterPhoto) photos.push({ file: afterPhoto, type: 'depois' });

    for (const photo of photos) {
      const extension = photo.file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const storagePath = `${companyId}/${orderId}/${photo.type}-${crypto.randomUUID()}.${extension}`;
      const uploaded = await client.storage
        .from('service-order-photos')
        .upload(storagePath, photo.file, { upsert: false, contentType: photo.file.type });

      if (uploaded.error) {
        throw new Error(`Não foi possível enviar a foto ${photo.type}.`);
      }

      const { error } = await client.from('service_order_photos').insert({
        company_id: companyId,
        service_order_id: orderId,
        photo_type: photo.type,
        storage_path: storagePath,
        created_by: (await client.auth.getUser()).data.user?.id,
      });

      if (error) {
        throw new Error(`Não foi possível registrar a foto ${photo.type}.`);
      }
    }
  }
}
