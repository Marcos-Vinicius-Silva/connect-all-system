import { AlertBanner } from '../../shared/alert-banner';
import { AlertStack, DialogAlerts } from '../../shared/alert-stack';
import { whatsappUrl } from '../../core/utils/whatsapp';
import { Component, computed, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { Auth } from '../../core/services/auth';
import { Client, Clients, PersonType } from '../../core/services/clients';

@Component({
  imports: [AlertBanner, AlertStack, DialogAlerts, ReactiveFormsModule],
  template: `
    <section class="clients-page ui-page" aria-labelledby="clients-title">
      <header class="ui-page-header">
        <div class="ui-page-title-group">
          <span class="ui-page-icon" aria-hidden="true">
            <i class="bi bi-people"></i>
          </span>
          <div>
            <p class="ui-eyebrow">CADASTRO RÁPIDO</p>
            <h1 id="clients-title">Clientes</h1>
            <p class="ui-page-subtitle">Consulte contatos, documentos e abra novas OS rapidamente.</p>
          </div>
        </div>
        <button type="button" class="ui-btn ui-btn-primary" (click)="openNewClient(clientDialog)">
          <i class="bi bi-person-plus" aria-hidden="true"></i>
          Novo cliente
        </button>
      </header>

      <dialog
        appDialogAlerts
        #clientDialog
        class="form-dialog"
        aria-labelledby="client-dialog-title"
        (cancel)="saving() && $event.preventDefault()"
        (close)="resetClientForm()"
      >
        <form class="client-form card" [formGroup]="form" (ngSubmit)="submit()">
          <div class="form-heading">
            <h2 id="client-dialog-title">{{ editingClientId() ? 'Editar cliente' : 'Novo cliente' }}</h2>
            <button
              type="button"
              class="icon-button"
              aria-label="Fechar"
              [disabled]="saving()"
              (click)="clientDialog.close()"
            >
              <i class="bi bi-x-lg" aria-hidden="true"></i>
            </button>
          </div>

          <div class="form-field">
            <label for="name">Nome</label>
            <input
              id="name"
              type="text"
              formControlName="name"
              autocomplete="name"
              placeholder="Nome do cliente"
            />
          </div>

          <div class="form-field">
            <label for="phone">Telefone <span class="muted">(opcional)</span></label>
            <input
              id="phone"
              type="tel"
              formControlName="phone"
              autocomplete="tel"
              placeholder="(00) 00000-0000"
            />
          </div>

          <div class="form-field">
            <label for="personType">Tipo de pessoa</label>
            <select id="personType" formControlName="personType" (change)="onPersonTypeChange()">
              <option value="fisica">Pessoa física</option>
              <option value="juridica">Pessoa jurídica</option>
            </select>
          </div>

          <div class="form-field">
            <label for="document">
              {{ form.controls.personType.value === 'fisica' ? 'CPF' : 'CNPJ' }} <span class="muted">(opcional)</span>
            </label>
            <input
              id="document"
              type="text"
              inputmode="numeric"
              formControlName="document"
              [placeholder]="
                form.controls.personType.value === 'fisica'
                  ? '000.000.000-00'
                  : '00.000.000/0000-00'
              "
              (input)="formatDocument($event)"
            />
          </div>

          <div class="form-field email-field">
            <label for="email">E-mail <span class="muted">(opcional)</span></label>
            <input
              id="email"
              type="email"
              formControlName="email"
              autocomplete="email"
              placeholder="cliente@exemplo.com"
            />
          </div>

          <button class="primary" type="submit" [disabled]="form.invalid || saving()">
            {{ saving() ? 'Salvando...' : editingClientId() ? 'Salvar alterações' : 'Cadastrar cliente' }}
          </button>

          @if (message()) {
            <app-alert-banner [message]="message()" [tone]="error() ? 'error' : 'success'" />
          }
        </form>
        <app-alert-stack />
      </dialog>

      @if (!clientDialog.open && message()) {
        <app-alert-banner [message]="message()" [tone]="error() ? 'error' : 'success'" />
      }

      <section class="client-list card" aria-label="Lista de clientes">
        <div class="list-toolbar">
          <label for="search">Buscar cliente</label>
          <div class="search-box">
            <i class="bi bi-search" aria-hidden="true"></i>
            <input
              id="search"
              type="search"
              [value]="search()"
              (input)="search.set(searchInput($event))"
              placeholder="Nome, telefone ou documento"
            />
          </div>
          <span class="muted">{{ filteredClients().length }} cliente(s)</span>
        </div>

        @if (loading()) {
          <p class="ui-empty">Carregando clientes...</p>
        } @else if (filteredClients().length === 0) {
          <div class="ui-empty">
            <i class="bi bi-person-lines-fill" aria-hidden="true"></i>
            <p>Nenhum cliente encontrado</p>
            <span class="muted">Cadastre o primeiro cliente desta empresa.</span>
          </div>
        } @else {
          <div class="mobile-client-list">
            @for (item of filteredClients(); track item.id) {
              <article class="mobile-client-card">
                <strong>{{ item.name }}</strong>
                <dl class="mobile-client-detail">
                  <dt>Telefone</dt>
                  <dd>
                    @if (item.phone) {
                      <a [href]="whatsappUrl(item.phone)" target="_blank" rel="noopener">{{ item.phone }}</a>
                    } @else { Não informado }
                  </dd>
                  <dt>Documento</dt>
                  <dd>{{ item.document ?? 'Não informado' }}</dd>
                  <dt>E-mail</dt>
                  <dd>{{ item.email ?? 'Não informado' }}</dd>
                </dl>
                <div class="client-actions">
                  @if (canEditClient(item)) {
                    <button type="button" class="ui-btn ui-btn-sm edit-client" (click)="openEditClient(item, clientDialog)">
                      <i class="bi bi-pencil" aria-hidden="true"></i> Editar cliente
                    </button>
                  }
                  <button type="button" class="ui-btn ui-btn-sm ui-btn-accent-outline open-order" (click)="openOrder(item.id)">
                    <i class="bi bi-clipboard-plus" aria-hidden="true"></i>
                    Abrir OS
                  </button>
                </div>
              </article>
            }
          </div>
          <div class="ui-table-wrap desktop-table">
            <table>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>Telefone</th>
                  <th>Documento</th>
                  <th>E-mail</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                @for (item of filteredClients(); track item.id) {
                  <tr>
                    <td>
                      <strong>{{ item.name }}</strong>
                    </td>
                    <td>
                      @if (item.phone) {
                      <a [href]="whatsappUrl(item.phone)" target="_blank" rel="noopener">
                        {{ item.phone }}
                      </a>
                      } @else { Não informado }
                    </td>
                    <td>
                      <strong>{{ item.document ?? 'Não informado' }}</strong>
                      <span class="document-type">
                        {{ item.person_type === 'fisica' ? 'CPF' : 'CNPJ' }}
                      </span>
                    </td>
                    <td>{{ item.email ?? 'Não informado' }}</td>
                    <td>
                      <div class="client-actions">
                        @if (canEditClient(item)) {
                          <button type="button" class="ui-btn ui-btn-sm edit-client" (click)="openEditClient(item, clientDialog)">
                            <i class="bi bi-pencil" aria-hidden="true"></i> Editar
                          </button>
                        }
                        <button
                          type="button"
                          class="ui-btn ui-btn-sm ui-btn-accent-outline open-order"
                          (click)="openOrder(item.id)"
                          aria-label="Abrir ordem de serviço para {{ item.name }}"
                        >
                          <i class="bi bi-clipboard-plus" aria-hidden="true"></i>
                          Abrir OS
                        </button>
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    </section>
  `,
  styleUrl: './clients.scss',
})
export class ClientsPage {
  readonly auth = inject(Auth);
  private readonly clientsService = inject(Clients);
  private readonly router = inject(Router);

  readonly saving = signal(false);
  readonly loading = signal(false);
  readonly error = signal(false);
  readonly message = signal('');
  readonly search = signal('');
  readonly clients = signal<Client[]>([]);
  readonly editingClientId = signal<string | null>(null);
  readonly isOwner = computed(() => this.auth.activeMembership()?.role === 'owner');
  private readonly clientDialog = viewChild.required<ElementRef<HTMLDialogElement>>('clientDialog');

  readonly filteredClients = computed(() => {
    const term = this.search()
      .trim()
      .toLowerCase()
      .replace(/[^0-9a-z@.]+/g, '');
    if (!term) {
      return this.clients();
    }

    return this.clients().filter((item) =>
      `${item.name} ${item.phone} ${item.document ?? ''} ${item.email ?? ''}`
        .toLowerCase()
        .replace(/[^0-9a-z@.]+/g, '')
        .includes(term),
    );
  });

  readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2), Validators.maxLength(120)],
    }),
    phone: new FormControl('', {
      nonNullable: true,
      validators: [Validators.pattern(/^([0-9+(). -]{8,30})?$/)],
    }),
    personType: new FormControl<PersonType>('fisica', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    document: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(18)],
    }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.email],
    }),
  });

  constructor() {
    effect(() => {
      const companyId = this.auth.activeCompanyId();
      if (companyId) {
        void this.load(companyId);
      }
    });
  }

  searchInput(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  onPersonTypeChange(): void {
    this.form.controls.document.setValue('');
  }

  openNewClient(dialog: HTMLDialogElement): void {
    this.resetClientForm();
    dialog.showModal();
  }

  openEditClient(item: Client, dialog: HTMLDialogElement): void {
    if (!this.canEditClient(item)) return;
    this.message.set('');
    this.error.set(false);
    this.editingClientId.set(item.id);
    this.form.reset({
      name: item.name,
      phone: item.phone ?? '',
      personType: item.person_type,
      document: item.document ?? '',
      email: item.email ?? '',
    });
    dialog.showModal();
  }

  canEditClient(item: Client): boolean {
    return this.isOwner() || item.created_by === this.auth.user()?.id;
  }

  resetClientForm(): void {
    this.editingClientId.set(null);
    this.form.reset({ name: '', phone: '', personType: 'fisica', document: '', email: '' });
  }

  formatDocument(event: Event): void {
    const input = event.target as HTMLInputElement;
    const digits = input.value
      .replace(/\D/g, '')
      .slice(0, this.form.controls.personType.value === 'fisica' ? 11 : 14);

    const formatted =
      this.form.controls.personType.value === 'fisica'
        ? digits
            .replace(/(\d{3})(\d)/, '$1.$2')
            .replace(/(\d{3})(\d)/, '$1.$2')
            .replace(/(\d{3})(\d{1,2})$/, '$1-$2')
        : digits
            .replace(/(\d{2})(\d)/, '$1.$2')
            .replace(/(\d{3})(\d)/, '$1.$2')
            .replace(/(\d{3})(\d)/, '$1/$2')
            .replace(/(\d{4})(\d)/, '$1-$2');

    this.form.controls.document.setValue(formatted);
  }

  async openOrder(clientId: string): Promise<void> {
    await this.router.navigate(['/ordens'], { queryParams: { cliente: clientId } });
  }

  readonly whatsappUrl = whatsappUrl;

  async submit(): Promise<void> {
    const companyId = this.auth.activeCompanyId();
    if (!this.isValidDocument()) {
      this.error.set(true);
      this.message.set(
        this.form.controls.personType.value === 'fisica'
          ? 'Informe um CPF válido.'
          : 'Informe um CNPJ válido.',
      );
      return;
    }
    if (!companyId || this.form.invalid || this.saving()) {
      return;
    }

    this.saving.set(true);
    this.error.set(false);
    this.message.set('');

    try {
      const clientIdToEdit = this.editingClientId();
      if (clientIdToEdit) {
        await this.clientsService.update(
          companyId,
          clientIdToEdit,
          this.form.controls.name.value,
          this.form.controls.phone.value,
          this.form.controls.email.value,
          this.form.controls.personType.value,
          this.form.controls.document.value,
        );
        const formValue = this.form.getRawValue();
        this.clients.update((items) => items.map((item) => item.id === clientIdToEdit
          ? { ...item, name: formValue.name.trim(), phone: formValue.phone.trim() || null, email: formValue.email.trim() || null, person_type: formValue.personType, document: formValue.document.trim() || null }
          : item));
        this.message.set('Os dados do cliente foram atualizados.');
        this.clientDialog().nativeElement.close();
        return;
      }
      const clientId = await this.clientsService.create(
        companyId,
        this.form.controls.name.value,
        this.form.controls.phone.value,
        this.form.controls.email.value,
        this.form.controls.personType.value,
        this.form.controls.document.value,
      );
      await this.router.navigate(['/ordens'], { queryParams: { cliente: clientId } });
    } catch (error) {
      this.error.set(true);
      this.message.set(error instanceof Error ? error.message : 'Não foi possível cadastrar.');
    } finally {
      this.saving.set(false);
    }
  }

  private isValidDocument(): boolean {
    const digits = this.form.controls.document.value.replace(/\D/g, '');
    if (!digits) return true;
    if (this.form.controls.personType.value === 'fisica') {
      return this.isValidCpf(digits);
    }
    return this.isValidCnpj(digits);
  }

  private isValidCpf(cpf: string): boolean {
    if (!/^\d{11}$/.test(cpf) || /^([0-9])\1{10}$/.test(cpf)) {
      return false;
    }

    const calculateDigit = (base: string, factor: number): number => {
      const total = [...base].reduce(
        (sum, digit, index) => sum + Number(digit) * (factor - index),
        0,
      );
      const remainder = (total * 10) % 11;
      return remainder === 10 ? 0 : remainder;
    };

    return (
      calculateDigit(cpf.slice(0, 9), 10) === Number(cpf[9]) &&
      calculateDigit(cpf.slice(0, 10), 11) === Number(cpf[10])
    );
  }

  private isValidCnpj(cnpj: string): boolean {
    if (!/^\d{14}$/.test(cnpj) || /^([0-9])\1{13}$/.test(cnpj)) {
      return false;
    }

    const calculateDigit = (base: string, weights: number[]): number => {
      const total = [...base].reduce(
        (sum, digit, index) => sum + Number(digit) * weights[index],
        0,
      );
      const remainder = total % 11;
      return remainder < 2 ? 0 : 11 - remainder;
    };

    const firstWeights = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const secondWeights = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

    return (
      calculateDigit(cnpj.slice(0, 12), firstWeights) === Number(cnpj[12]) &&
      calculateDigit(cnpj.slice(0, 13), secondWeights) === Number(cnpj[13])
    );
  }

  private async load(companyId: string): Promise<void> {
    this.loading.set(true);
    try {
      this.clients.set(await this.clientsService.list(companyId));
    } catch (error) {
      this.message.set(error instanceof Error ? error.message : 'Não foi possível carregar.');
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
