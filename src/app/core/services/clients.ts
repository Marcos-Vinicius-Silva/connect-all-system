import { Injectable, inject } from '@angular/core';
import { Supabase } from './supabase';

export type PersonType = 'fisica' | 'juridica';

export interface Client {
  id: string;
  company_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  person_type: PersonType;
  document: string | null;
  created_at: string;
  created_by: string;
}

export interface ClientDevice {
  id: string;
  company_id: string;
  client_id: string;
  model: string;
  created_at: string;
}

@Injectable({ providedIn: 'root' })
export class Clients {
  private readonly supabase = inject(Supabase);

  async list(companyId: string): Promise<Client[]> {
    const client = this.supabase.client;
    if (!client) {
      throw new Error('Configure a conexão com o Supabase.');
    }

    const { data, error } = await client
      .from('clients')
      .select('id, company_id, name, phone, email, person_type, document, created_at, created_by')
      .eq('company_id', companyId)
      .order('name');

    if (error) {
      throw new Error('Não foi possível carregar os clientes.');
    }

    return (data ?? []) as Client[];
  }

  async update(
    companyId: string,
    clientId: string,
    name: string,
    phone: string,
    email: string,
    personType: PersonType,
    document: string,
  ): Promise<void> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');

    const { data, error } = await client.rpc('update_client', {
      target_company_id: companyId,
      target_client_id: clientId,
      client_name: name.trim(),
      client_phone: phone.trim() || null,
      client_email: email.trim() || null,
      client_person_type: personType,
      client_document: document.trim() || null,
    });

    if (error) {
      if (error.code === '23505') {
        throw new Error('Este telefone ou documento já está cadastrado para esta empresa.');
      }
      throw new Error(error.message || 'Não foi possível atualizar o cliente.');
    }
    if (!data) throw new Error('Não foi possível localizar o cliente para atualizar.');
  }

  async create(
    companyId: string,
    name: string,
    phone: string | null,
    email: string,
    personType: PersonType,
    document: string,
  ): Promise<string> {
    const client = this.supabase.client;
    if (!client) {
      throw new Error('Configure a conexão com o Supabase.');
    }

    const { data, error } = await client.rpc('create_client', {
      target_company_id: companyId,
      client_name: name.trim(),
      client_phone: phone?.trim() || null,
      client_email: email.trim() || null,
      client_person_type: personType,
      client_document: document.trim(),
    });

    if (error) {
      if (error.code === '23505') {
        throw new Error('Este telefone ou documento já está cadastrado para esta empresa.');
      }
      throw new Error(error.message || 'Não foi possível cadastrar o cliente.');
    }

    if (!data) {
      throw new Error('O cliente foi criado, mas não foi possível abrir a ordem.');
    }

    return data as string;
  }

  async listDevices(companyId: string, clientId: string): Promise<ClientDevice[]> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');
    const { data, error } = await client
      .from('client_devices')
      .select('id, company_id, client_id, model, created_at')
      .eq('company_id', companyId)
      .eq('client_id', clientId)
      .order('model');
    if (error) throw new Error('Não foi possível carregar os aparelhos do cliente.');
    return (data ?? []) as ClientDevice[];
  }

  async createDevice(companyId: string, clientId: string, model: string): Promise<string> {
    const client = this.supabase.client;
    if (!client) throw new Error('Configure a conexão com o Supabase.');
    const { data, error } = await client.rpc('create_client_device', {
      target_company_id: companyId,
      target_client_id: clientId,
      target_model: model.trim(),
    });
    if (error) throw new Error(error.message || 'Não foi possível cadastrar o aparelho.');
    if (!data) throw new Error('O aparelho não pôde ser selecionado.');
    return data as string;
  }
}
