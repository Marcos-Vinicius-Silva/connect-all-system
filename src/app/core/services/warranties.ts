import { Injectable, inject } from '@angular/core';
import type { ExitChecklistItem } from '../utils/warranty-print-templates';
import type { ServiceOrderStatus } from './service-orders';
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

export interface StoredOrderWarranty extends WarrantyTerms {
  token: string;
}

export interface WarrantyFlowPhoto {
  id: string;
  photo_type: 'antes' | 'depois' | 'entrega';
  storage_path: string;
  created_at?: string;
}

export interface WarrantyFlowContext {
  company_name: string;
  order: {
    id: string;
    number: number;
    status: ServiceOrderStatus;
    device_model: string | null;
    problem_description: string;
    final_report: string | null;
    received_accessories: string | null;
    created_at: string;
    picked_up_at: string | null;
    client_name: string | null;
    client_phone: string | null;
    client_document: string | null;
    items: Array<{
      id: string;
      item_type: string;
      description: string;
      quantity: number;
      unit_price_cents: number;
    }>;
  };
  payment: {
    subtotal: number | null;
    discount_cents: number;
    total: number | null;
    received: number;
    gift_description: string | null;
    responsible_name: string | null;
  };
  category_items: Array<{ id: string; category: string; label: string }>;
  exit_checklist: {
    category: string;
    items: ExitChecklistItem[];
    customer_signature_svg: string | null;
    signed_at: string | null;
    updated_at: string;
  } | null;
  photos: WarrantyFlowPhoto[];
  warranty: StoredOrderWarranty | null;
  tracking: {
    token: string;
    pickup_on: string | null;
  } | null;
}

@Injectable({ providedIn: 'root' })
export class Warranties {
  private readonly supabase = inject(Supabase);

  async read(company: string, order: string): Promise<StoredOrderWarranty | null> {
    const { data, error } = await this.client
      .rpc('read_order_warranty', { company, order_ref: order })
      .maybeSingle<StoredOrderWarranty>();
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
    if (error || typeof data !== 'string') {
      throw new Error(
        error?.code === 'P0001' ? error.message : 'Não foi possível salvar a garantia.',
      );
    }
    return data;
  }

  async lookup(token: string): Promise<PublicWarranty | null> {
    const { data, error } = await this.client
      .rpc('read_public_warranty', { link_token: token })
      .maybeSingle<PublicWarranty>();
    if (error) throw error;
    return data;
  }

  async readFlowContext(
    company: string,
    order: string,
    category = 'Celular',
  ): Promise<WarrantyFlowContext> {
    const { data, error } = await this.client.rpc('read_order_warranty_flow_context', {
      company,
      order_ref: order,
      target_category: category,
    });
    if (error || !data) {
      throw new Error(
        error?.code === 'P0001' ? error.message : 'Não foi possível carregar os dados da garantia.',
      );
    }
    return data as WarrantyFlowContext;
  }

  async addCategoryChecklistItem(
    company: string,
    category: string,
    label: string,
  ): Promise<{ id: string; category: string; label: string }> {
    const { data, error } = await this.client.rpc('add_company_exit_checklist_item', {
      company,
      target_category: category,
      item_label: label,
    });
    if (error || !data) {
      throw new Error(
        error?.code === 'P0001' ? error.message : 'Não foi possível adicionar o item ao checklist.',
      );
    }
    return data as { id: string; category: string; label: string };
  }

  async saveExitChecklist(
    company: string,
    order: string,
    category: string,
    items: ExitChecklistItem[],
    signatureSvg: string | null,
  ): Promise<void> {
    const { error } = await this.client.rpc('save_order_exit_checklist', {
      company,
      order_ref: order,
      target_category: category,
      target_items: items,
      target_signature_svg: signatureSvg,
    });
    if (error) {
      throw new Error(
        error.code === 'P0001' ? error.message : 'Não foi possível salvar o checklist de saída.',
      );
    }
  }

  async uploadDeliveryPhotos(
    companyId: string,
    orderId: string,
    files: File[],
  ): Promise<WarrantyFlowPhoto[]> {
    const userId = (await this.client.auth.getUser()).data.user?.id;
    const saved: WarrantyFlowPhoto[] = [];

    for (const file of files) {
      const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const storagePath = `${companyId}/${orderId}/entrega-${crypto.randomUUID()}.${extension}`;
      const uploaded = await this.client.storage
        .from('service-order-photos')
        .upload(storagePath, file, { upsert: false, contentType: file.type || 'image/jpeg' });
      if (uploaded.error) {
        throw new Error('Não foi possível enviar uma das fotos da entrega.');
      }

      const { data, error } = await this.client
        .from('service_order_photos')
        .insert({
          company_id: companyId,
          service_order_id: orderId,
          photo_type: 'entrega',
          storage_path: storagePath,
          created_by: userId,
        })
        .select('id, photo_type, storage_path, created_at')
        .single<WarrantyFlowPhoto>();

      if (error || !data) {
        throw new Error('Não foi possível registrar a foto da entrega.');
      }
      saved.push(data);
    }

    return saved;
  }

  async signPhotoUrls(paths: string[]): Promise<Map<string, string>> {
    if (!paths.length) return new Map();
    const { data } = await this.client.storage
      .from('service-order-photos')
      .createSignedUrls(paths, 3600);
    return new Map(
      (data ?? [])
        .map((entry, index) => [paths[index], entry.signedUrl ?? ''] as const)
        .filter((entry) => Boolean(entry[1])),
    );
  }

  private get client() {
    const client = this.supabase.client;
    if (!client) throw new Error('Conexão indisponível.');
    return client;
  }
}
