import { OrderPaymentsPanel } from '../payments/order-payments-panel';
import {
  PaymentReceiptDialog,
  type PaymentReceiptOrderContext,
} from '../payments/payment-receipt-dialog';
import type { ConfirmPaymentReceiptResult } from '../../core/services/order-payments';
import { orderLabelQr } from '../../core/utils/order-label-qr';
import { AlertBanner } from '../../shared/alert-banner';
import { AlertStack, DialogAlerts } from '../../shared/alert-stack';
import { DOCUMENT, Location, NgTemplateOutlet } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { interval, map } from 'rxjs';
import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
  WritableSignal,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Auth } from '../../core/services/auth';
import { Client, ClientDevice, Clients, PersonType } from '../../core/services/clients';
import {
  completionDateToday,
  formatCompletionDate,
  isCompletionOverdue,
} from '../../core/utils/order-completion';
import {
  OrderAssignee,
  OrderIntakeMember,
  OpeningOrderItem,
  ServiceCatalogItem,
  ServiceOrderAuditRow,
  ServiceOrder,
  ServiceOrders,
  ServiceOrderStatus,
  ServiceOrderWorkflowStatus,
  IntakeCheck,
  IntakeChecks,
  intakeItems,
  serviceOrderTransitions,
  serviceOrderStatusLabels,
  serviceOrderWorkflowStatuses,
} from '../../core/services/service-orders';
import { availableUnits, Stock, StockPart } from '../../core/services/stock';
import { OrderQuotes } from '../../core/services/order-quotes';

@Component({
  imports: [
    AlertBanner,
    AlertStack,
    DialogAlerts,
    NgTemplateOutlet,
    OrderPaymentsPanel,
    PaymentReceiptDialog,
    ReactiveFormsModule,
    RouterLink,
  ],
  template: `
    <section class="orders-page" aria-labelledby="orders-title">
      <header class="page-heading">
        <div class="heading-copy">
          <span class="heading-icon" aria-hidden="true"
            ><i class="bi bi-file-earmark-text"></i
          ></span>
          <div>
            <p class="eyebrow">ATENDIMENTO</p>
            <h1 id="orders-title">Ordens de serviço</h1>
            <p class="heading-description">Histórico completo e registro de entradas</p>
          </div>
        </div>
        @if (auth.canManageTeam()) {
          <button type="button" class="audit-launch" (click)="openAuditDialog()">
            <i class="bi bi-shield-check" aria-hidden="true"></i> Auditoria
          </button>
        }
        <button type="button" class="primary" (click)="openOrderDialog()">
          <i class="bi bi-plus-lg" aria-hidden="true"></i> Nova ordem
        </button>
      </header>

      <section class="order-summary" aria-label="Resumo das ordens de serviço">
        <article class="summary-card">
          <span>Em andamento</span>
          <strong>{{ orderSummary().active }}</strong>
          <small>ordens abertas na bancada</small>
        </article>
        <article class="summary-card">
          <span>Prontas para retirada</span>
          <strong>{{ orderSummary().ready }}</strong>
          <small>aguardando o cliente</small>
        </article>
        <article class="summary-card" [class.summary-alert]="orderSummary().overdue > 0">
          <span>Em atraso</span>
          <strong>{{ orderSummary().overdue }}</strong>
          <small>prazo de conclusão vencido</small>
        </article>
        <article class="summary-card">
          <span>Sem responsável</span>
          <strong>{{ orderSummary().unassigned }}</strong>
          <small>ordens ativas sem técnico</small>
        </article>
      </section>

      @if (!orderDialog.open && message()) {
        <app-alert-banner [message]="message()" [tone]="error() ? 'error' : 'success'" />
      }

      <dialog
        appDialogAlerts
        #orderDialog
        class="form-dialog"
        aria-labelledby="order-dialog-title"
        (cancel)="saving() && $event.preventDefault()"
        (close)="resetOrderDialog()"
      >
        <form class="order-form card" [formGroup]="form" (ngSubmit)="submit()">
          <div class="form-heading">
            <div class="form-title">
              <i class="bi bi-file-earmark-text" aria-hidden="true"></i>
              <h2 id="order-dialog-title">Nova Ordem de Serviço</h2>
            </div>
            <button
              type="button"
              class="icon-button"
              aria-label="Fechar"
              [disabled]="saving()"
              (click)="orderDialog.close()"
            >
              <i class="bi bi-x-lg" aria-hidden="true"></i>
            </button>
          </div>

          @if (!orderDetailsStep()) {
            @if (orderServicesStep()) {
              <section class="opening-services-step" aria-labelledby="opening-services-title">
                <div class="step-intro">
                  <h3 id="opening-services-title">Serviços e valores</h3>
                  <p>Selecione os serviços, peças e responsáveis pelo atendimento.</p>
                </div>
                <article class="opening-card service-picker-card">
                  <div class="service-picker-heading">
                    <strong>Selecione os serviços</strong
                    ><button
                      type="button"
                      class="outline-service"
                      (click)="showNewCatalogService.set(!showNewCatalogService())"
                    >
                      <i class="bi bi-plus-lg" aria-hidden="true"></i> Novo serviço
                    </button>
                  </div>
                  <label class="service-search"
                    ><i class="bi bi-search" aria-hidden="true"></i
                    ><span class="visually-hidden">Buscar serviço</span
                    ><input
                      type="search"
                      [value]="serviceSearch()"
                      (input)="serviceSearch.set(searchInput($event))"
                      placeholder="Buscar serviço, ex.: troca de tela"
                  /></label>
                  @if (catalogLoading()) {
                    <p class="client-empty">Carregando serviços...</p>
                  } @else if (filteredServiceCatalog().length) {
                    <div
                      class="service-catalog-list"
                      role="group"
                      aria-label="Catálogo de serviços"
                    >
                      @for (item of filteredServiceCatalog(); track item.id) {
                        <label class="service-catalog-item"
                          ><input
                            type="checkbox"
                            [checked]="selectedServiceIds().includes(item.id)"
                            (change)="toggleCatalogService(item)"
                          /><span>{{ item.name }}</span
                          ><strong>{{ openingMoney(item.price_cents) }}</strong></label
                        >
                      }
                    </div>
                  } @else {
                    <p class="client-empty">
                      Nenhum serviço no catálogo. Cadastre um serviço para selecioná-lo nesta OS.
                    </p>
                  }
                  @if (showNewCatalogService()) {
                    <div class="catalog-service-form" [formGroup]="newCatalogServiceForm">
                      <strong>Adicionar ao catálogo da loja</strong
                      ><label
                        >Nome do serviço<input
                          formControlName="name"
                          maxlength="120"
                          placeholder="Ex.: Troca de tela" /></label
                      ><label
                        >Valor (R$)<input
                          type="number"
                          inputmode="decimal"
                          min="0"
                          max="50000000000"
                          step="0.01"
                          formControlName="price" /></label
                      ><button
                        type="button"
                        class="primary"
                        [disabled]="newCatalogServiceForm.invalid || catalogSaving()"
                        (click)="saveCatalogService()"
                      >
                        {{ catalogSaving() ? 'Salvando...' : 'Salvar e selecionar' }}
                      </button>
                    </div>
                  }
                </article>
                <article class="opening-card parts-card">
                  <div class="service-picker-heading">
                    <strong>Peças</strong>
                    <div class="parts-actions">
                      <button type="button" class="outline-service" (click)="toggleStockPartForm()">
                        <i class="bi bi-box-seam" aria-hidden="true"></i> Adicionar peça</button
                      ><button
                        type="button"
                        class="outline-service"
                        (click)="showManualPartForm.update((value) => !value)"
                      >
                        <i class="bi bi-plus-lg" aria-hidden="true"></i> Peça avulsa
                      </button>
                    </div>
                  </div>
                  @if (showStockPartForm()) {
                    <div class="opening-item-form">
                      <label
                        >Peça do estoque<select
                          [value]="stockPartForm.controls.partId.value"
                          (change)="selectStockPart($event)"
                        >
                          <option value="">Selecione uma peça</option>
                          @for (part of stockParts(); track part.id) {
                            <option [value]="part.id">
                              {{ part.name }} · {{ availableUnits(part) }} disponíveis
                            </option>
                          }
                        </select></label
                      >
                      <div class="opening-form-grid">
                        <label
                          >Quantidade<input
                            type="number"
                            min="1"
                            max="1000"
                            [value]="stockPartForm.controls.quantity.value"
                            (input)="setStockQuantity($event)" /></label
                        ><label
                          >Valor unitário (R$)<input
                            type="number"
                            min="0"
                            step="0.01"
                            [value]="stockPartForm.controls.price.value"
                            (input)="stockPartForm.controls.price.setValue(searchInput($event))"
                        /></label>
                      </div>
                      <label
                        >Fornecedor da peça <small>(opcional)</small
                        ><input
                          maxlength="150"
                          [value]="stockPartForm.controls.supplier.value"
                          (input)="stockPartForm.controls.supplier.setValue(searchInput($event))"
                          placeholder="Nome do fornecedor" /></label
                      ><button
                        type="button"
                        class="primary"
                        [disabled]="!stockPartForm.controls.partId.value"
                        (click)="addStockPart()"
                      >
                        Adicionar peça
                      </button>
                    </div>
                  }
                  @if (showManualPartForm()) {
                    <div class="opening-item-form">
                      <label
                        >Descrição da peça<input
                          maxlength="150"
                          [value]="manualPartName()"
                          (input)="manualPartName.set(searchInput($event))"
                          placeholder="Ex.: Película, conector de carga"
                      /></label>
                      <div class="opening-form-grid">
                        <label
                          >Quantidade<input
                            type="number"
                            min="1"
                            max="1000"
                            [value]="manualPartQuantity()"
                            (input)="manualPartQuantity.set(numberInput($event))" /></label
                        ><label
                          >Valor unitário (R$)<input
                            type="number"
                            min="0"
                            step="0.01"
                            [value]="manualPartPrice()"
                            (input)="manualPartPrice.set(searchInput($event))"
                        /></label>
                      </div>
                      <label
                        >Fornecedor da peça <small>(opcional)</small
                        ><input
                          maxlength="150"
                          [value]="manualPartSupplier()"
                          (input)="manualPartSupplier.set(searchInput($event))"
                          placeholder="Nome do fornecedor" /></label
                      ><button
                        type="button"
                        class="primary"
                        [disabled]="manualPartName().trim().length < 2"
                        (click)="addManualPart()"
                      >
                        Adicionar peça avulsa
                      </button>
                    </div>
                  }
                  @if (openingItems().length) {
                    <div class="opening-selected-items" aria-label="Itens selecionados">
                      @for (item of openingItems(); track $index) {
                        <div class="opening-selected-item">
                          <span
                            ><strong>{{ item.description }}</strong
                            ><small>{{
                              item.item_type === 'service'
                                ? 'Serviço'
                                : item.item_type === 'part'
                                  ? 'Peça do estoque · ' +
                                    (item.supplier || 'fornecedor não informado')
                                  : 'Peça avulsa · ' + (item.supplier || 'fornecedor não informado')
                            }}</small></span
                          ><strong>{{ openingMoney(item.unit_price_cents * item.quantity) }}</strong
                          ><button
                            type="button"
                            [attr.aria-label]="'Remover ' + item.description"
                            (click)="removeOpeningItem($index)"
                          >
                            <i class="bi bi-trash" aria-hidden="true"></i>
                          </button>
                        </div>
                      }
                    </div>
                    <div class="opening-total">
                      <span>Total estimado</span
                      ><strong>{{ openingMoney(openingTotalCents()) }}</strong>
                    </div>
                  }
                </article>
                <label class="opening-payment-toggle"
                  ><span
                    ><i class="bi bi-wallet2" aria-hidden="true"></i
                    ><strong>Pagamento ao abrir</strong> <small>(opcional)</small></span
                  ><input
                    type="checkbox"
                    [checked]="openingPaymentEnabled()"
                    [disabled]="!canRegisterOpeningPayment()"
                    (change)="toggleOpeningPayment($event)"
                /></label>
                @if (openingPaymentEnabled()) {
                  <article class="opening-card opening-payment-form">
                    <label
                      >Sinal recebido (R$)<input
                        type="number"
                        min="0.01"
                        step="0.01"
                        [value]="openingPaymentAmount()"
                        (input)="openingPaymentAmount.set(searchInput($event))" /></label
                    ><label
                      >Forma de pagamento<select
                        [value]="openingPaymentMethod()"
                        (change)="openingPaymentMethod.set(searchInput($event))"
                      >
                        <option value="">Selecione</option>
                        <option value="pix">Pix</option>
                        <option value="cash">Dinheiro</option>
                        <option value="debit">Cartão de débito</option>
                        <option value="credit">Cartão de crédito</option>
                        <option value="transfer">Transferência</option>
                        <option value="other">Outra</option>
                      </select></label
                    ><small>O sinal não pode exceder o total estimado da OS.</small>
                  </article>
                }
                <article class="opening-card opening-responsibles">
                  <h4><i class="bi bi-people" aria-hidden="true"></i> Responsáveis</h4>
                  <label
                    >Recebido por<select
                      [value]="receivedBy()"
                      (change)="receivedBy.set(searchInput($event))"
                    >
                      @for (member of intakeMembers(); track member.user_id) {
                        <option [value]="member.user_id">
                          {{ member.display_name }} · {{ roleLabel(member.role) }}
                        </option>
                      }
                    </select></label
                  ><label
                    >Executor do reparo <small>(opcional)</small
                    ><select
                      [value]="assignedTo()"
                      (change)="assignedTo.set(searchInput($event) || null)"
                    >
                      <option value="">Sem responsável</option>
                      @for (person of assignableMembers(); track person.user_id) {
                        <option [value]="person.user_id">{{ person.display_name }}</option>
                      }
                    </select></label
                  >
                </article>
                @if (serviceStepError()) {
                  <p class="client-step-error" role="alert">{{ serviceStepError() }}</p>
                }
              </section>
            } @else if (orderSecurityStep()) {
              <section class="device-security-step" aria-labelledby="device-security-title">
                <div class="step-intro">
                  <h3 id="device-security-title">Segurança do dispositivo</h3>
                  <p>
                    Informe a senha para que o técnico possa testar todas as funções. Caso não
                    tenha, deixe em branco.
                  </p>
                </div>
                <article class="security-card">
                  <div class="security-type-row">
                    <strong><i class="bi bi-lock" aria-hidden="true"></i> Tipo de bloqueio</strong>
                    <div class="security-type-tabs" role="group" aria-label="Tipo de bloqueio">
                      <button
                        type="button"
                        [class.active]="form.controls.unlockType.value === 'password'"
                        [attr.aria-pressed]="form.controls.unlockType.value === 'password'"
                        (click)="setUnlockType('password')"
                      >
                        Senha
                      </button>
                      <button
                        type="button"
                        [class.active]="form.controls.unlockType.value === 'pattern'"
                        [attr.aria-pressed]="form.controls.unlockType.value === 'pattern'"
                        (click)="setUnlockType('pattern')"
                      >
                        Desenho
                      </button>
                    </div>
                  </div>
                  @if (form.controls.unlockType.value === 'password') {
                    <label for="unlock-secret"
                      >Senha numérica ou alfanumérica <small>(opcional)</small></label
                    >
                    <div class="unlock-input-row">
                      <input
                        id="unlock-secret"
                        [type]="showUnlockSecret() ? 'text' : 'password'"
                        formControlName="unlockSecret"
                        maxlength="128"
                        autocomplete="off"
                        placeholder="Digite a senha do aparelho"
                      /><button
                        type="button"
                        class="icon-button"
                        (click)="toggleUnlockSecret()"
                        [attr.aria-label]="showUnlockSecret() ? 'Ocultar senha' : 'Mostrar senha'"
                      >
                        <i
                          class="bi"
                          [class.bi-eye]="!showUnlockSecret()"
                          [class.bi-eye-slash]="showUnlockSecret()"
                          aria-hidden="true"
                        ></i>
                      </button>
                    </div>
                  } @else {
                    <p class="pattern-instruction">
                      Desenhe um padrão conectando pelo menos 4 pontos.
                    </p>
                    <div
                      class="pattern-grid"
                      role="group"
                      aria-label="Desenhe o padrão de desbloqueio"
                      (pointerdown)="beginPattern($event)"
                      (pointermove)="movePattern($event)"
                      (pointerup)="endPattern()"
                      (pointercancel)="endPattern()"
                    >
                      @for (cell of patternCells; track cell) {
                        <button
                          type="button"
                          [attr.data-pattern-index]="cell"
                          [class.selected]="patternPoints().includes(cell)"
                          [attr.aria-label]="'Ponto ' + cell"
                          [attr.aria-pressed]="patternPoints().includes(cell)"
                          (click)="addPatternPoint(cell)"
                        >
                          <span></span>
                        </button>
                      }
                    </div>
                    <div class="pattern-actions">
                      <small>{{
                        patternPoints().length
                          ? patternPoints().length + ' pontos selecionados'
                          : 'Senha não será armazenada se ficar em branco'
                      }}</small><button type="button" (click)="clearPattern()">
                        Limpar desenho
                      </button>
                    </div>
                  }
                  <p class="security-privacy">
                    <i class="bi bi-shield-lock" aria-hidden="true"></i> A credencial é
                    criptografada e só pode ser consultada por pessoas autorizadas. Ela será apagada
                    quando a OS for entregue, cancelada ou excluída.
                  </p>
                </article>
              </section>
            } @else {
              <section class="client-step" aria-labelledby="client-step-title">
                @if (clientStepMode() === 'select') {
                  <div class="step-intro">
                    <h3 id="client-step-title">Quem é o cliente?</h3>
                    <p>Busque na base ou cadastre um novo.</p>
                  </div>
                  <div class="client-picker">
                    <div class="client-picker-tools">
                      <label class="client-search" for="client-search">
                        <i class="bi bi-search" aria-hidden="true"></i>
                        <input
                          id="client-search"
                          type="search"
                          [value]="clientSearch()"
                          (input)="clientSearch.set(searchInput($event))"
                          placeholder="Busque por nome, telefone ou documento"
                          autocomplete="off"
                        />
                      </label>
                      <button
                        type="button"
                        class="add-client-button"
                        (click)="clientStepError.set(''); clientStepMode.set('new-client')"
                        aria-label="Cadastrar novo cliente"
                        title="Cadastrar novo cliente"
                      >
                        <i class="bi bi-person-plus" aria-hidden="true"></i>
                      </button>
                    </div>
                    @if (loading()) {
                      <p class="client-empty">Carregando clientes...</p>
                    } @else if (clients().length === 0) {
                      <p class="client-empty">
                        Cadastre um cliente para abrir uma ordem de serviço.
                      </p>
                    } @else if (filteredClients().length) {
                      <div class="client-results" aria-label="Clientes encontrados">
                        @for (item of filteredClients(); track item.id) {
                          <div class="client-result-row">
                            <button
                              type="button"
                              class="client-select-button"
                              [class.selected]="form.controls.clientId.value === item.id"
                              [attr.aria-pressed]="form.controls.clientId.value === item.id"
                              (click)="selectClient(item)"
                            >
                              <span class="client-avatar" aria-hidden="true">{{
                                clientInitials(item.name)
                              }}</span>
                              <span class="client-card-copy"
                                ><strong>{{ item.name }}</strong>
                                @if (item.phone) {
                                  <span
                                    ><i class="bi bi-phone" aria-hidden="true"></i>
                                    {{ item.phone }}</span
                                  >
                                } @else {
                                  <span class="no-phone">Sem telefone</span
                                  ><span
                                    ><i class="bi bi-phone" aria-hidden="true"></i> Não
                                    informado</span
                                  >
                                }
                              </span>
                              @if (form.controls.clientId.value === item.id) {
                                <i
                                  class="bi bi-check-circle-fill client-check"
                                  aria-label="Selecionado"
                                ></i>
                              }
                            </button>
                            @if (canEditClient(item)) {
                              <button
                                type="button"
                                class="client-edit-button"
                                [attr.aria-label]="'Editar cliente ' + item.name"
                                (click)="editClientForOrder(item)"
                              >
                                <i class="bi bi-pencil" aria-hidden="true"></i>
                              </button>
                            }
                          </div>
                        }
                      </div>
                    } @else {
                      <p class="client-empty">
                        Nenhum cliente encontrado. Tente outro nome ou documento.
                      </p>
                    }
                  </div>
                } @else if (
                  clientStepMode() === 'new-client' || clientStepMode() === 'edit-client'
                ) {
                  <section
                    class="new-client-step"
                    aria-labelledby="new-client-title"
                    [formGroup]="newClientForm"
                  >
                    <button type="button" class="step-back-link" (click)="backClientStep()">
                      <i class="bi bi-arrow-left" aria-hidden="true"></i> Voltar
                    </button>
                    <h3 id="new-client-title">
                      {{ clientStepMode() === 'edit-client' ? 'Editar Cliente' : 'Novo Cliente' }}
                    </h3>
                    <p class="section-kicker">DADOS DO CLIENTE</p>
                    <div class="form-hint">
                      <i class="bi bi-person-check" aria-hidden="true"></i
                      ><span
                        >Essas informações ficam salvas na aba Clientes.
                        <strong
                          >Só o nome é obrigatório — o resto dá para completar depois.</strong
                        ></span
                      >
                    </div>
                    <label for="new-client-name">Nome completo <em>*</em></label>
                    <input
                      id="new-client-name"
                      type="text"
                      formControlName="name"
                      placeholder="Ex.: João da Silva"
                      autocomplete="name"
                    />
                    <label for="new-client-document"
                      >Documento do cliente <small>(opcional)</small></label
                    >
                    <div class="split-fields">
                      <select
                        aria-label="Tipo de documento"
                        formControlName="personType"
                        (change)="newClientForm.controls.document.setValue('')"
                      >
                        <option value="fisica">CPF</option>
                        <option value="juridica">CNPJ</option>
                      </select>
                      <input
                        id="new-client-document"
                        type="text"
                        inputmode="numeric"
                        formControlName="document"
                        [placeholder]="
                          newClientForm.controls.personType.value === 'fisica'
                            ? '000.000.000-00'
                            : '00.000.000/0000-00'
                        "
                        (input)="formatNewClientDocument($event)"
                      />
                    </div>
                    <label for="new-client-phone"
                      >WhatsApp / telefone <small>(opcional)</small></label
                    >
                    <input
                      id="new-client-phone"
                      type="tel"
                      formControlName="phone"
                      placeholder="(11) 99999-9999"
                      autocomplete="tel"
                    />
                    <label for="new-client-email">E-mail <small>(opcional)</small></label>
                    <input
                      id="new-client-email"
                      type="email"
                      formControlName="email"
                      placeholder="cliente@exemplo.com"
                      autocomplete="email"
                    />
                  </section>
                } @else {
                  <section class="device-step" aria-labelledby="device-step-title">
                    <button type="button" class="step-back-link" (click)="backClientStep()">
                      <i class="bi bi-arrow-left" aria-hidden="true"></i> Trocar cliente
                    </button>
                    <div class="selected-client-banner">
                      <span class="client-avatar" aria-hidden="true">{{
                        clientInitials(selectedClientName())
                      }}</span><span
                        ><small>Cliente</small><strong>{{ selectedClientName() }}</strong></span
                      >
                    </div>
                    <h3 id="device-step-title">Qual aparelho será atendido?</h3>
                    <p class="device-step-description">
                      Selecione um aparelho cadastrado ou adicione um novo para este cliente.
                    </p>
                    @if (deviceLoading()) {
                      <p class="client-empty">Carregando aparelhos...</p>
                    } @else if (clientDevices().length) {
                      <div class="device-options" role="group" aria-label="Aparelhos cadastrados">
                        @for (device of clientDevices(); track device.id) {
                          <button
                            type="button"
                            class="device-option"
                            [class.selected]="selectedDeviceId() === device.id"
                            [attr.aria-pressed]="selectedDeviceId() === device.id"
                            (click)="selectedDeviceId.set(device.id); newDeviceModel.set('')"
                          >
                            <span class="device-icon"
                              ><i class="bi bi-phone" aria-hidden="true"></i></span
                            ><strong>{{ device.model }}</strong>
                            @if (selectedDeviceId() === device.id) {
                              <i
                                class="bi bi-check-circle-fill client-check"
                                aria-label="Selecionado"
                              ></i>
                            }
                          </button>
                        }
                      </div>
                    }
                    @if (showNewDevice()) {
                      <div class="new-device-form">
                        <label for="new-device-model">Marca e modelo</label>
                        <input
                          id="new-device-model"
                          type="text"
                          maxlength="120"
                          [value]="newDeviceModel()"
                          (input)="
                            newDeviceModel.set(searchInput($event)); selectedDeviceId.set(null)
                          "
                          placeholder="Ex.: Samsung Galaxy A54"
                        />
                      </div>
                    } @else {
                      <button
                        type="button"
                        class="add-device-card"
                        (click)="
                          showNewDevice.set(true);
                          selectedDeviceId.set(null);
                          newDeviceModel.set('')
                        "
                      >
                        <span><i class="bi bi-plus-lg" aria-hidden="true"></i></span
                        ><strong>Adicionar novo aparelho</strong>
                      </button>
                    }
                  </section>
                }
                @if (clientStepError()) {
                  <p class="client-step-error" role="alert">{{ clientStepError() }}</p>
                }
              </section>
            }
          } @else {
            <section class="order-details-step" aria-labelledby="order-details-title">
              <div class="step-intro">
                <h3 id="order-details-title">Diagnóstico &amp; Estado Físico</h3>
                <p>Relate o problema, checklist físico e fotos do aparelho.</p>
              </div>
              <div class="selected-client-banner">
                <span class="client-avatar" aria-hidden="true">{{
                  clientInitials(selectedClientName())
                }}</span>
                <span
                  ><small>Cliente selecionado</small
                  ><strong>{{ selectedClientName() }}</strong></span
                >
                <button
                  type="button"
                  (click)="
                    orderDetailsStep.set(false);
                    orderSecurityStep.set(false);
                    clientStepMode.set('devices')
                  "
                >
                  Trocar
                </button>
              </div>
              <article class="diagnostic-card">
                <label for="problem">Defeito relatado <em>*</em></label
                ><small class="required-tag">Obrigatório</small
                ><textarea
                  id="problem"
                  rows="4"
                  formControlName="problemDescription"
                  placeholder="Ex.: Cliente relata que o aparelho não carrega e esquenta muito..."
                ></textarea>
              </article>
              <div class="intake-data" formGroupName="intake">
                <article class="diagnostic-card">
                  <label for="final-report">Laudo final <small>(opcional)</small></label>
                  <p>Preencha após análise técnica. Pode ser editado depois na OS.</p>
                  <textarea
                    id="final-report"
                    rows="4"
                    formControlName="finalReport"
                    maxlength="10000"
                    placeholder="Ex.: Placa com curto no CI de carga, necessita troca do componente..."
                  ></textarea
                  ><small
                    >{{ form.controls.intake.controls.finalReport.value.length }}/10000 · Será salvo
                    junto com a OS.</small
                  >
                </article>
                <article class="diagnostic-card intake-card">
                  <h4>
                    <i class="bi bi-clipboard-check" aria-hidden="true"></i> Checklist de Entrada
                  </h4>
                  <label for="received-accessories"
                    >Acessórios deixados <small>(opcional)</small></label
                  ><input
                    id="received-accessories"
                    formControlName="accessories"
                    maxlength="300"
                    placeholder="Capa, carregador, chip, cartão de memória..."
                  />
                  <div class="intake-fields" formGroupName="checks">
                    @for (item of intakeItems; track item.key) {
                      <label [for]="'intake-' + item.key"
                        >{{ item.label
                        }}<select [id]="'intake-' + item.key" [formControlName]="item.key">
                          <option value="">Não testado</option>
                          <option value="ok">Funcionando</option>
                          <option value="fault">Com falha</option>
                        </select></label
                      >
                    }
                  </div>
                </article>
              </div>

              <article class="diagnostic-card photo-card">
                <h4><i class="bi bi-camera" aria-hidden="true"></i> Fotos do aparelho</h4>
                <p>As fotos ajudam a registrar o estado de entrada do aparelho.</p>
                <div class="photo-fields">
                  @for (field of photoFields; track field.label) {
                    <fieldset [disabled]="saving()">
                      <legend>
                        {{ field.label === 'Foto antes' ? 'Antes do reparo' : 'Depois do reparo' }}
                      </legend>
                      <input
                        #gallery
                        hidden
                        type="file"
                        accept="image/*"
                        (change)="selectPhoto(gallery, field.file)"
                      />
                      <input
                        #camera
                        hidden
                        type="file"
                        accept="image/*"
                        capture="environment"
                        (change)="selectPhoto(camera, field.file)"
                      />
                      <div class="photo-actions">
                        <button type="button" (click)="gallery.click()">Escolher imagem</button>
                        <button type="button" (click)="camera.click()">Tirar foto</button>
                      </div>
                      @if (field.file(); as photo) {
                        <p class="photo-name" role="status">{{ photo.name }}</p>
                        <button type="button" (click)="field.file.set(null)">Remover foto</button>
                      }
                    </fieldset>
                  }
                </div>
              </article>

              <div class="form-hint warning-hint">
                <i class="bi bi-exclamation-triangle" aria-hidden="true"></i
                ><span
                  ><strong>Importante:</strong> relate com detalhes os problemas para auxiliar o
                  técnico no diagnóstico. As fotos ajudam a registrar o estado de entrada.</span
                >
              </div>
              <label for="notes">Observações internas <span class="muted">(opcional)</span></label
              ><textarea
                id="notes"
                rows="3"
                formControlName="internalNotes"
                placeholder="Informações visíveis apenas para a equipe"
              ></textarea>
            </section>
          }

          <footer class="order-dialog-footer">
            @if (!orderDetailsStep()) {
              @if (orderSecurityStep()) {
                <button
                  class="secondary back-button"
                  type="button"
                  (click)="orderSecurityStep.set(false)"
                >
                  <i class="bi bi-arrow-left" aria-hidden="true"></i> Voltar
                </button>
                <button
                  class="primary continue-button"
                  type="button"
                  [disabled]="!canContinueSecurity()"
                  (click)="continueToOpeningServices()"
                >
                  Continuar <i class="bi bi-arrow-right" aria-hidden="true"></i>
                </button>
              } @else if (orderServicesStep()) {
                <button
                  class="secondary back-button"
                  type="button"
                  (click)="orderServicesStep.set(false); orderSecurityStep.set(true)"
                >
                  <i class="bi bi-arrow-left" aria-hidden="true"></i> Voltar
                </button>
                <button
                  class="primary continue-button"
                  type="button"
                  [disabled]="!canContinueServices()"
                  (click)="orderDetailsStep.set(true)"
                >
                  Continuar <i class="bi bi-arrow-right" aria-hidden="true"></i>
                </button>
              } @else if (clientStepMode() === 'select') {
                <button
                  class="primary continue-button"
                  type="button"
                  [disabled]="!form.controls.clientId.value || deviceLoading()"
                  (click)="continueClientStep()"
                >
                  Continuar <i class="bi bi-arrow-right" aria-hidden="true"></i>
                </button>
              } @else if (clientStepMode() === 'new-client' || clientStepMode() === 'edit-client') {
                <button
                  class="secondary back-button"
                  type="button"
                  [disabled]="clientSaving()"
                  (click)="backClientStep()"
                >
                  <i class="bi bi-arrow-left" aria-hidden="true"></i> Voltar
                </button>
                <button
                  class="primary continue-button"
                  type="button"
                  [disabled]="newClientForm.invalid || clientSaving()"
                  (click)="continueClientStep()"
                >
                  {{
                    clientSaving()
                      ? 'Salvando...'
                      : clientStepMode() === 'edit-client'
                        ? 'Salvar alterações'
                        : 'Continuar'
                  }}
                  <i class="bi bi-arrow-right" aria-hidden="true"></i>
                </button>
              } @else {
                <button
                  class="secondary back-button"
                  type="button"
                  [disabled]="clientSaving()"
                  (click)="backClientStep()"
                >
                  <i class="bi bi-arrow-left" aria-hidden="true"></i> Voltar
                </button>
                <button
                  class="primary continue-button"
                  type="button"
                  [disabled]="
                    deviceLoading() ||
                    clientSaving() ||
                    (!selectedDeviceId() &&
                      (!showNewDevice() || newDeviceModel().trim().length < 2))
                  "
                  (click)="continueClientStep()"
                >
                  {{ clientSaving() ? 'Salvando...' : 'Continuar' }}
                  <i class="bi bi-arrow-right" aria-hidden="true"></i>
                </button>
              }
            } @else {
              <button
                class="secondary back-button"
                type="button"
                [disabled]="saving()"
                (click)="orderDetailsStep.set(false); orderServicesStep.set(true)"
              >
                <i class="bi bi-arrow-left" aria-hidden="true"></i> Voltar
              </button>
              <button
                class="primary"
                type="submit"
                [disabled]="form.invalid || saving() || loading()"
              >
                {{ saving() ? 'Criando...' : 'Criar ordem de serviço' }}
              </button>
            }
          </footer>

          @if (message()) {
            <app-alert-banner [message]="message()" [tone]="error() ? 'error' : 'success'" />
          }
        </form>
        <app-alert-stack />
      </dialog>

      <dialog appDialogAlerts #auditDialog class="audit-dialog" aria-labelledby="audit-title">
        <div class="audit-content">
          <header class="audit-heading">
            <div class="audit-title">
              <i class="bi bi-shield-check" aria-hidden="true"></i>
              <h2 id="audit-title">Auditoria de Ordens de Serviço</h2>
            </div>
            <button
              type="button"
              class="icon-button"
              aria-label="Fechar auditoria"
              (click)="auditDialog.close()"
            >
              <i class="bi bi-x-lg" aria-hidden="true"></i>
            </button>
            <p>
              Gere um documento com as OS do escopo escolhido, separadas pelos critérios que você
              definir. Exporte em PDF ou CSV.
            </p>
          </header>

          <section class="audit-section" aria-labelledby="audit-period-title">
            <h3 id="audit-period-title">
              <i class="bi bi-calendar3" aria-hidden="true"></i> 1. Período
            </h3>
            <div class="period-presets" role="group" aria-label="Períodos rápidos">
              @for (preset of auditPeriodOptions; track preset.id) {
                <button
                  type="button"
                  [disabled]="auditLoading()"
                  [class.active]="auditPreset() === preset.id"
                  (click)="selectAuditPeriod(preset.id)"
                >
                  @if (auditPreset() === preset.id) {
                    <i class="bi bi-check-lg" aria-hidden="true"></i>
                  }
                  {{ preset.label }}
                </button>
              }
            </div>
            <div class="audit-date-range">
              <label
                ><span>De</span
                ><input
                  type="date"
                  [disabled]="auditLoading()"
                  [value]="auditStart()"
                  (change)="setAuditDate('start', $event)"
              /></label>
              <label
                ><span>Até</span
                ><input
                  type="date"
                  [disabled]="auditLoading()"
                  [value]="auditEnd()"
                  (change)="setAuditDate('end', $event)"
              /></label>
            </div>
            <p class="audit-help">
              O período considera a data de entrada da OS, no horário de Brasília.
            </p>
          </section>

          <section class="audit-section audit-scope" aria-labelledby="audit-scope-title">
            <h3 id="audit-scope-title">2. Quais OS entram</h3>
            <p>
              O período define quando as OS entraram. Escolha se a auditoria será completa ou
              seguirá a seleção da tela.
            </p>
            <label class="audit-choice" [class.chosen]="auditScope() === 'all'">
              <input
                type="radio"
                name="audit-scope"
                value="all"
                [disabled]="auditLoading()"
                [checked]="auditScope() === 'all'"
                (change)="auditScope.set('all'); invalidateAudit()"
              />
              <i class="bi bi-shield-check" aria-hidden="true"></i>
              <span
                ><strong>Todas as OS do período</strong
                ><small class="recommended">RECOMENDADO</small
                ><small
                  >Ignora a aba, a busca e os filtros da listagem. Ideal para uma auditoria
                  completa.</small
                ></span
              >
            </label>
            <label class="audit-choice" [class.chosen]="auditScope() === 'current'">
              <input
                type="radio"
                name="audit-scope"
                value="current"
                [disabled]="auditLoading()"
                [checked]="auditScope() === 'current'"
                (change)="auditScope.set('current'); invalidateAudit()"
              />
              <i class="bi bi-funnel" aria-hidden="true"></i>
              <span
                ><strong>Seguir seleção da tela</strong
                ><small>Usa a fila, a busca e os filtros ativos na lista de OS.</small></span
              >
            </label>
          </section>

          <section class="audit-section" aria-labelledby="audit-groups-title">
            <h3 id="audit-groups-title">3. Separar por</h3>
            <p class="audit-help">Escolha como organizar as ordens no documento.</p>
            <div class="audit-group-options">
              <label
                ><input
                  type="checkbox"
                  [disabled]="auditLoading()"
                  [checked]="auditByStatus()"
                  (change)="auditByStatus.set(checked($event)); invalidateAudit()"
                />
                Status da OS</label
              >
              <label
                ><input
                  type="checkbox"
                  [disabled]="auditLoading()"
                  [checked]="auditByAssignee()"
                  (change)="auditByAssignee.set(checked($event)); invalidateAudit()"
                />
                Técnico responsável</label
              >
            </div>
          </section>

          @if (auditError()) {
            <p class="audit-error" role="alert">{{ auditError() }}</p>
          }
          @if (auditPrepared() && auditFilteredOrders().length) {
            <p class="audit-result" role="status">
              {{ auditFilteredOrders().length }} OS incluídas na auditoria.
            </p>
            <div class="audit-exports">
              <button type="button" class="primary" (click)="printAudit()">
                <i class="bi bi-filetype-pdf" aria-hidden="true"></i> Salvar PDF / imprimir
              </button>
              <button type="button" class="audit-secondary" (click)="exportAuditCsv()">
                <i class="bi bi-filetype-csv" aria-hidden="true"></i> Exportar CSV
              </button>
            </div>
          } @else if (auditPrepared()) {
            <p class="audit-empty" role="status">
              Nenhuma OS encontrada nesse período e escopo. Ajuste os filtros e gere novamente.
            </p>
          } @else {
            <button
              type="button"
              class="primary audit-generate"
              [disabled]="
                auditLoading() || !auditStart() || !auditEnd() || auditStart() > auditEnd()
              "
              (click)="prepareAudit()"
            >
              {{ auditLoading() ? 'Preparando auditoria...' : 'Gerar auditoria' }}
            </button>
          }
        </div>
      </dialog>

      <article
        class="audit-print-document"
        [class.audit-print-active]="auditPrinting()"
        aria-label="Documento de auditoria de ordens de serviço"
      >
        <header class="audit-print-header">
          <h1>Auditoria de Ordens de Serviço</h1>
          <p>
            {{ auth.activeMembership()?.companyName }} · {{ formatAuditDate(auditStart()) }} a
            {{ formatAuditDate(auditEnd()) }}
          </p>
          <p>{{ auditFilteredOrders().length }} ordens · Gerado em {{ auditGeneratedAt() }}</p>
        </header>
        @for (group of auditGroups(); track group.label) {
          <section class="audit-print-group">
            @if (auditByStatus() || auditByAssignee()) {
              <h2>
                {{ group.label }} <small>({{ group.orders.length }} OS)</small>
              </h2>
            }
            <table>
              <thead>
                <tr>
                  <th>OS</th>
                  <th>Entrada</th>
                  <th>Cliente</th>
                  <th>Aparelho</th>
                  <th>Status</th>
                  <th>Responsável</th>
                  <th>Prazo</th>
                  <th>Problema informado</th>
                </tr>
              </thead>
              <tbody>
                @for (order of group.orders; track order.id) {
                  <tr>
                    <td>{{ formatNumber(order.number) }}</td>
                    <td>{{ formatAuditDate(order.created_at) }}</td>
                    <td>{{ order.clients?.name ?? 'Não informado' }}</td>
                    <td>{{ order.device_model || 'Não informado' }}</td>
                    <td>{{ statusLabel(order.status) }}</td>
                    <td>{{ auditAssignee(order) }}</td>
                    <td>
                      {{ order.completion_due_on ? formatAuditDate(order.completion_due_on) : '—' }}
                    </td>
                    <td>{{ order.problem_description }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </section>
        }
      </article>

      <section class="orders-list card" aria-label="Ordens de serviço da empresa">
        <div class="list-heading">
          <h2 class="visually-hidden">Ordens de serviço</h2>
          <span class="visually-hidden">{{ visibleOrders().length }} encontradas</span>
        </div>

        @if (queueFilter() !== 'trash') {
          <div class="status-quick-filters" role="group" aria-label="Filtro rápido por status">
            <button
              type="button"
              class="status-chip"
              [attr.aria-pressed]="!statusFilter()"
              (click)="selectStatusFilter('')"
            >
              Todos <span class="status-chip-count">{{ quickStatusTotal() }}</span>
            </button>
            @for (status of quickStatusOptions(); track status) {
              <button
                type="button"
                class="status-chip"
                [attr.data-status]="status"
                [attr.aria-pressed]="statusFilter() === status"
                (click)="selectStatusFilter(status)"
              >
                <i [class]="'bi ' + statusIcon(status)" aria-hidden="true"></i>
                {{ statusLabel(status) }}
                <span class="status-chip-count">{{ statusCounts()[status] ?? 0 }}</span>
              </button>
            }
          </div>
        }

        <div class="orders-search-row">
          <label class="orders-search">
            <i class="bi bi-search" aria-hidden="true"></i>
            <span class="visually-hidden">Buscar cliente, IMEI ou OS</span>
            <input
              type="search"
              placeholder="Buscar cliente, IMEI, OS..."
              [value]="orderSearch()"
              (input)="setOrderSearch($event)"
            />
          </label>
          <button
            type="button"
            class="filters-toggle"
            [attr.aria-expanded]="filtersOpen()"
            aria-controls="order-filters-panel"
            (click)="filtersOpen.update((open) => !open)"
          >
            <i class="bi bi-funnel" aria-hidden="true"></i>
            <span class="visually-hidden">Filtros</span>
            @if (activeFilterCount()) {
              <span class="filter-count">{{ activeFilterCount() }}</span>
            }
          </button>
        </div>

        @if (filtersOpen()) {
          <div class="order-filter-panel" id="order-filters-panel">
            <label>
              Fila
              <select [value]="queueFilter()" (change)="setQueueFilter($event)">
                @for (option of queueOptions; track option.value) {
                  <option [value]="option.value">{{ option.label }}</option>
                }
              </select>
            </label>
            <label>
              Status
              <select [value]="statusFilter()" (change)="setStatusFilter($event)">
                <option value="">Todos</option>
                @for (status of queueStatuses(); track status) {
                  <option [value]="status">{{ statusLabel(status) }}</option>
                }
              </select>
            </label>
            <label>
              Técnico responsável
              <select [value]="assigneeFilter()" (change)="setAssigneeFilter($event)">
                <option value="">Todos</option>
                <option value="unassigned">Sem responsável</option>
                @for (person of assignees(); track person.user_id) {
                  <option [value]="person.user_id">{{ person.display_name }}</option>
                }
              </select>
            </label>
            <label>
              Prazo de conclusão
              <select [value]="overdueOnly() ? 'overdue' : ''" (change)="setOverdueFilter($event)">
                <option value="">Todos</option>
                <option value="overdue">Somente atrasadas</option>
              </select>
            </label>
            <label>
              Ordenar por
              <select [value]="sort()" (change)="setSort($event)">
                <option value="default">Padrão da visualização</option>
                <option value="oldest">Mais antigas</option>
                <option value="newest">Mais recentes</option>
              </select>
            </label>
            <div class="view-options view-switcher" role="group" aria-label="Exibição das ordens">
              <button
                type="button"
                [attr.aria-pressed]="view() === 'list'"
                (click)="view.set('list')"
              >
                <i class="bi bi-list-ul" aria-hidden="true"></i> Lista
              </button>
              <button
                type="button"
                [attr.aria-pressed]="view() === 'board'"
                (click)="view.set('board')"
              >
                <i class="bi bi-kanban" aria-hidden="true"></i> Quadro por status
              </button>
            </div>
            <button type="button" class="clear-filters" (click)="clearFilters()">
              Limpar filtros
            </button>
          </div>
        }

        <ng-template #assignment let-order="order">
          <span class="order-assignment">{{ assigneeLabel(order) }}</span>
          @if (order.completion_due_on; as due) {
            <span class="order-assignment">
              Prazo <time [attr.datetime]="due">{{ formatDue(due) }}</time>
              @if (overdue(order)) {
                · <strong>Em atraso</strong>
              }
            </span>
          }
        </ng-template>

        @if (loading()) {
          <p class="empty-list">Carregando ordens...</p>
        } @else if (loadError()) {
          <app-alert-banner [message]="loadError()" />
          <button type="button" (click)="reload()">Tentar novamente</button>
        } @else if (orders().length === 0) {
          <div class="empty-list">
            <i class="bi bi-clipboard-plus" aria-hidden="true"></i>
            <p>Nenhuma ordem cadastrada</p>
            <span class="muted">Use o formulário para criar a primeira OS.</span>
          </div>
        } @else if (!visibleOrders().length) {
          <p class="empty-list">Nenhuma OS encontrada com esses filtros.</p>
          <button type="button" (click)="clearFilters()">Limpar filtros</button>
        } @else {
          @if (view() === 'board') {
            <div class="status-board">
              @for (column of boardColumns(); track column.status) {
                <section class="status-column" [attr.aria-label]="statusLabel(column.status)">
                  <h3>
                    <span class="status" [attr.data-status]="column.status">{{
                      statusLabel(column.status)
                    }}</span>
                    {{ column.orders.length }}
                  </h3>
                  @for (order of column.orders; track order.id) {
                    <a
                      class="board-order"
                      [routerLink]="['./', order.id]"
                      [state]="navigationState()"
                    >
                      <span class="board-order-head">
                        <strong>OS {{ formatNumber(order.number) }}</strong>
                        <span
                          class="order-total"
                          [attr.data-defined]="orderTotalCents(order) !== null"
                          >{{ orderTotalLabel(order) }}</span
                        >
                      </span>
                      <span>{{ order.clients?.name ?? 'Cliente não informado' }}</span>
                      @if (order.device_model; as model) {
                        <span>{{ model }}</span>
                      }
                      <span class="muted">{{ order.problem_description }}</span>
                      <ng-container
                        [ngTemplateOutlet]="assignment"
                        [ngTemplateOutletContext]="{ order }"
                      />
                      <time [attr.datetime]="order.created_at">{{
                        formatDate(order.created_at)
                      }}</time>
                    </a>
                    <ng-container
                      [ngTemplateOutlet]="quickAction"
                      [ngTemplateOutletContext]="{ order }"
                    />
                  } @empty {
                    <p class="muted">Nenhuma ordem</p>
                  }
                </section>
              }
            </div>
          } @else {
            <div class="pagination-toolbar">
              <strong>{{ pageRangeLabel() }}</strong>
              <label>
                <span>Por página</span>
                <select [value]="pageSize()" (change)="setPageSize($event)">
                  @for (size of pageSizeOptions; track size) {
                    <option [value]="size">{{ size }}</option>
                  }
                </select>
              </label>
            </div>
            <div class="order-items">
              @for (order of pageOrders(); track order.id) {
                <article
                  class="order-item"
                  [class.status-menu-open]="statusMenuOrderId() === order.id"
                  [attr.data-status]="order.status"
                >
                  <div class="order-card-meta">
                    <a
                      class="order-number"
                      [routerLink]="['./', order.id]"
                      [state]="navigationState()"
                      >#{{ formatNumber(order.number) }}</a
                    >
                    <time [attr.datetime]="order.created_at">
                      <i class="bi bi-calendar3" aria-hidden="true"></i>
                      {{ formatDate(order.created_at) }}
                    </time>
                    @if (photoCount(order)) {
                      <span
                        class="order-photo-count"
                        [attr.aria-label]="photoCount(order) + ' fotos'"
                      >
                        <i class="bi bi-image" aria-hidden="true"></i> {{ photoCount(order) }}
                      </span>
                    }
                    <span
                      class="order-total"
                      [attr.data-defined]="orderTotalCents(order) !== null"
                    >
                      {{ orderTotalLabel(order) }}
                    </span>
                  </div>
                  <a
                    class="order-customer"
                    [routerLink]="['./', order.id]"
                    [state]="navigationState()"
                  >
                    {{ order.clients?.name ?? 'Cliente não informado' }}
                  </a>
                  @if (order.device_model; as model) {
                    <p class="order-device">
                      <i class="bi bi-phone" aria-hidden="true"></i> {{ model }}
                    </p>
                  }
                  <p class="order-problem">{{ order.problem_description }}</p>
                  <div class="order-card-footer">
                    <span
                      class="assignee-avatar"
                      [attr.aria-label]="assigneeLabel(order)"
                      [title]="assigneeLabel(order)"
                      >{{ assigneeInitial(order) }}</span
                    >
                    <ng-container
                      [ngTemplateOutlet]="statusAction"
                      [ngTemplateOutletContext]="{ order }"
                    />
                  </div>
                </article>
              }
            </div>
            @if (pageCount() > 1) {
              <nav class="pagination-controls" aria-label="Paginação das ordens">
                <button
                  type="button"
                  [disabled]="effectivePage() === 1"
                  (click)="goToPage(effectivePage() - 1)"
                >
                  Anterior
                </button>
                <span>Página {{ effectivePage() }} de {{ pageCount() }}</span>
                <button
                  type="button"
                  [disabled]="effectivePage() === pageCount()"
                  (click)="goToPage(effectivePage() + 1)"
                >
                  Próxima
                </button>
              </nav>
            }
          }
        }
      </section>
    </section>

    <ng-template #quickAction let-order="order">
      <button
        type="button"
        class="quick-action"
        (click)="openQuickActions(order)"
        [attr.aria-label]="'Ações da OS ' + formatNumber(order.number)"
      >
        <i class="bi bi-three-dots" aria-hidden="true"></i> Ações
      </button>
    </ng-template>

    <ng-template #statusAction let-order="order">
      <div class="status-menu-wrap">
        <button
          type="button"
          class="status-action"
          [attr.data-status]="order.status"
          [disabled]="!canChangeOrderStatus(order) || statusSavingId() === order.id"
          [attr.aria-expanded]="statusMenuOrderId() === order.id"
          [attr.aria-label]="'Alterar status da OS ' + formatNumber(order.number)"
          [attr.data-status-order]="order.id"
          (click)="toggleStatusMenu(order, $event)"
        >
          <i [class]="'bi ' + statusIcon(order.status)" aria-hidden="true"></i>
          <span class="status-action-label">{{ statusLabel(order.status) }}</span>
          <i class="bi bi-chevron-down" aria-hidden="true"></i>
        </button>
        @if (statusMenuOrderId() === order.id) {
          <div
            class="status-menu"
            role="menu"
            [attr.aria-label]="'Status da OS ' + formatNumber(order.number)"
            [style.top.px]="statusMenuPosition()?.top"
            [style.left.px]="statusMenuPosition()?.left"
            [style.max-height.px]="statusMenuPosition()?.maxHeight"
            (keydown.escape)="closeStatusMenu()"
          >
            @for (status of availableStatusOptions(); track status) {
              <button
                type="button"
                role="menuitemradio"
                class="status-menu-option"
                [class.status-menu-current]="status === order.status"
                [attr.aria-checked]="status === order.status"
                [disabled]="
                  status === order.status ||
                  statusSavingId() === order.id ||
                  !allowedOrderTransitions(order).includes(status) ||
                  (status === 'pago' && !paidStatusEligible())
                "
                [attr.title]="
                  status === 'pago' && !paidStatusEligible()
                    ? paidDisabledReason()
                    : !allowedOrderTransitions(order).includes(status)
                      ? 'Seu perfil não pode alterar para este status.'
                      : null
                "
                (click)="selectOrderStatus(order, status)"
              >
                <i [class]="'bi ' + statusIcon(status)" aria-hidden="true"></i>
                <span>{{ statusLabel(status) }}</span>
                @if (status === order.status) {
                  <i class="bi bi-check2" aria-hidden="true"></i>
                }
              </button>
            }
            @if (canCancelOrderStatus(order) && !cancelingOrderId() && !deletingOrderId()) {
              <button
                type="button"
                class="status-menu-action"
                role="menuitem"
                (click)="beginOrderCancellation(order)"
              >
                <i class="bi bi-x-circle" aria-hidden="true"></i>
                <span>Cancelar OS</span>
              </button>
            }
            @if (auth.isPlatformAdmin() && !cancelingOrderId() && !deletingOrderId()) {
              <button
                type="button"
                class="status-menu-action"
                role="menuitem"
                (click)="beginOrderDeletion(order)"
              >
                <i class="bi bi-trash3" aria-hidden="true"></i>
                <span>Excluir OS permanentemente</span>
              </button>
            }
            @if (deletingOrderId() === order.id) {
              <div class="status-cancel-form">
                <label>Excluir OS #{{ formatNumber(order.number) }} de forma definitiva? Esta ação apaga pagamentos, histórico e anexos.</label>
                <button
                  type="button"
                  class="status-cancel-confirm ui-btn-danger"
                  [disabled]="statusSavingId() === order.id"
                  (click)="confirmOrderDeletion(order)"
                >
                  {{ statusSavingId() === order.id ? 'Excluindo…' : 'Confirmar exclusão permanente' }}
                </button>
              </div>
            }
            @if (cancelingOrderId() === order.id) {
              <div class="status-cancel-form">
                <label [for]="'status-cancel-reason-' + order.id">Motivo do cancelamento</label>
                <textarea
                  [id]="'status-cancel-reason-' + order.id"
                  rows="2"
                  maxlength="2000"
                  [value]="cancelReason()"
                  (input)="cancelReason.set(searchInput($event))"
                ></textarea>
                <button
                  type="button"
                  class="status-cancel-confirm"
                  [disabled]="!cancelReason().trim() || statusSavingId() === order.id"
                  (click)="confirmOrderCancellation(order)"
                >
                  {{ statusSavingId() === order.id ? 'Salvando…' : 'Confirmar cancelamento' }}
                </button>
              </div>
            }
            @if (statusError(); as error) {
              <p class="status-menu-error" role="alert">{{ error }}</p>
            }
          </div>
        }
      </div>
    </ng-template>

    <dialog
      appDialogAlerts
      #quickDialog
      class="form-dialog"
      aria-labelledby="quick-title"
      (cancel)="quickSaving() && $event.preventDefault()"
      (close)="resetQuickActions()"
    >
      @if (quickOrder(); as order) {
        @if (auth.activeCompanyId(); as company) {
          <div class="card order-form">
            <div class="form-heading">
              <h2 id="quick-title">Ações da OS {{ formatNumber(order.number) }}</h2>
              <button
                type="button"
                class="icon-button"
                aria-label="Fechar ações"
                [disabled]="quickSaving()"
                (click)="quickDialog.close()"
              >
                <i class="bi bi-x-lg" aria-hidden="true"></i>
              </button>
            </div>
            <button
              type="button"
              class="quick-action"
              (click)="printQueueLabel()"
              [disabled]="quickSaving()"
            >
              Imprimir etiqueta
            </button>
            @if (canManageQuick() && order.status !== 'entregue' && order.status !== 'cancelada') {
              <details>
                <summary>Alterar responsável e prazo</summary>
                <form
                  class="quick-assignment"
                  [formGroup]="quickForm"
                  (ngSubmit)="saveQuickAssignment()"
                >
                  <label for="quick-assignee">Técnico responsável</label>
                  <select id="quick-assignee" formControlName="assignee">
                    <option value="">Sem responsável</option>
                    @for (person of quickAssignees(); track person.user_id) {
                      <option [value]="person.user_id">{{ person.display_name }}</option>
                    }
                    @if (unavailableAssignee()) {
                      <option [value]="order.assigned_to">Responsável indisponível</option>
                    }
                  </select>
                  <label for="quick-due">Previsão de conclusão</label>
                  <input id="quick-due" type="date" max="9999-12-31" formControlName="dueOn" />
                  <button
                    class="primary"
                    type="submit"
                    [disabled]="quickSaving() || quickForm.invalid || quickForm.pristine"
                  >
                    Salvar responsável e prazo
                  </button>
                </form>
              </details>
            }
            @if (quickFeedback(); as feedback) {
              <app-alert-banner [tone]="feedback.tone" [message]="feedback.text" />
            }
            @if (canManageQuick() || auth.activeMembership()?.role === 'employee') {
              <details #paymentDetails (toggle)="paymentOpen.set(paymentDetails.open)">
                <summary>Pagamentos</summary>
                @if (paymentOpen()) {
                  <app-order-payments
                    [company]="company"
                    [order]="order.id"
                    [manage]="canManageQuick()"
                    [cancelled]="order.status === 'cancelada'"
                    [orderContext]="quickOrderContext()"
                    (receiptConfirmed)="onQuickReceiptConfirmed($event)"
                  />
                }
              </details>
            }
            <a
              [routerLink]="['./', order.id]"
              [state]="navigationState()"
              (click)="quickDialog.close()"
              >Abrir detalhes e histórico</a
            >
            @if (auth.isPlatformAdmin()) {
              @if (!quickDeleteConfirm()) {
                <button
                  type="button"
                  class="ui-btn ui-btn-danger"
                  [disabled]="quickSaving()"
                  (click)="quickDeleteConfirm.set(true)"
                >
                  <i class="bi bi-trash3" aria-hidden="true"></i>
                  Excluir OS permanentemente
                </button>
              } @else {
                <div class="status-cancel-form">
                  <label>Confirmar exclusão definitiva da OS #{{ formatNumber(order.number) }}?</label>
                  <div class="parts-actions">
                    <button
                      type="button"
                      class="ui-btn ui-btn-danger"
                      [disabled]="quickSaving()"
                      (click)="deleteQuickOrder()"
                    >
                      {{ quickSaving() ? 'Excluindo…' : 'Sim, excluir agora' }}
                    </button>
                    <button
                      type="button"
                      class="ui-btn"
                      [disabled]="quickSaving()"
                      (click)="quickDeleteConfirm.set(false)"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              }
            }
          </div>
        }
      }
    </dialog>

    @if (auth.activeCompanyId(); as company) {
      <app-payment-receipt-dialog
        [company]="company"
        [order]="receiptOrderContext()"
        [open]="receiptOrder() !== null"
        [canManage]="canManageQuick()"
        [requireSettlement]="true"
        (closed)="receiptOrder.set(null)"
        (confirmed)="onOrderReceiptConfirmed($event)"
      />
    }

    <article class="queue-print-label" #printLabel>
      @if (printOrder(); as order) {
        <p>{{ auth.activeMembership()?.companyName }}</p>
        <strong>OS {{ formatNumber(order.number) }}</strong>
        @if (order.device_model; as model) {
          <p>{{ model }}</p>
        }
        @if (queueLabelQr(); as qr) {
          <svg
            [attr.viewBox]="qr.viewBox"
            role="img"
            aria-label="QR code da ordem"
            shape-rendering="crispEdges"
          >
            <rect width="100%" height="100%" fill="#fff" />
            <path [attr.d]="qr.path" fill="#000" />
          </svg>
        }
      }
    </article>
  `,
  host: {
    '(window:afterprint)': 'resetPrintState()',
    '(document:pointerdown)': 'closeStatusMenuOnOutside($event)',
  },
  styleUrl: './service-orders.scss',
})
export class ServiceOrdersPage {
  readonly auth = inject(Auth);
  private readonly clientsService = inject(Clients);
  private readonly ordersService = inject(ServiceOrders);
  private readonly orderQuotes = inject(OrderQuotes);
  private readonly stockService = inject(Stock);
  private readonly route = inject(ActivatedRoute);
  private loadVersion = 0;
  private readonly orderDialog = viewChild.required<ElementRef<HTMLDialogElement>>('orderDialog');
  private readonly auditDialog = viewChild.required<ElementRef<HTMLDialogElement>>('auditDialog');
  private preselectedClientHandled = false;
  private readonly document = inject(DOCUMENT);
  private readonly location = inject(Location);
  private readonly quickDialog = viewChild<ElementRef<HTMLDialogElement>>('quickDialog');
  private readonly printLabel = viewChild.required<ElementRef<HTMLElement>>('printLabel');
  readonly quickOrder = signal<ServiceOrder | null>(null);
  readonly printOrder = signal<ServiceOrder | null>(null);
  readonly paymentOpen = signal(false);
  readonly quickSaving = signal(false);
  readonly quickFeedback = signal<{ tone: 'error' | 'success'; text: string } | null>(null);
  readonly statusMenuOrderId = signal<string | null>(null);
  readonly statusMenuPosition = signal<{ top: number; left: number; maxHeight: number } | null>(
    null,
  );
  readonly statusSavingId = signal<string | null>(null);
  readonly paidStatusEligible = signal(false);
  readonly paidDisabledReason = signal(
    'Verificando condições para confirmar o recebimento.',
  );
  readonly receiptOrder = signal<ServiceOrder | null>(null);
  readonly receiptOrderContext = computed<PaymentReceiptOrderContext | null>(() => {
    const order = this.receiptOrder();
    return order ? this.toReceiptContext(order) : null;
  });
  readonly quickOrderContext = computed<PaymentReceiptOrderContext | null>(() => {
    const order = this.quickOrder();
    return order ? this.toReceiptContext(order) : null;
  });
  readonly statusError = signal('');
  readonly cancelingOrderId = signal<string | null>(null);
  readonly deletingOrderId = signal<string | null>(null);
  readonly quickDeleteConfirm = signal(false);
  readonly cancelReason = signal('');
  readonly canManageQuick = computed(() => {
    const role = this.auth.activeMembership()?.role;
    return role === 'owner' || role === 'admin';
  });
  readonly quickAssignees = computed(() => this.assignees().filter((person) => person.assignable));
  readonly unavailableAssignee = computed(() => {
    const id = this.quickOrder()?.assigned_to;
    return !!id && !this.quickAssignees().some((person) => person.user_id === id);
  });
  readonly quickForm = new FormGroup({
    assignee: new FormControl('', { nonNullable: true }),
    dueOn: new FormControl('', { nonNullable: true }),
  });
  readonly queueLabelQr = computed(() => {
    const order = this.printOrder();
    if (!order) return null;
    const path = this.location.prepareExternalUrl('/ordens/' + order.id);
    return orderLabelQr(new URL(path, this.document.baseURI).href);
  });
  readonly auditPeriodOptions = [
    { id: '30-days', label: '30 dias' },
    { id: 'month', label: 'Este mês' },
    { id: 'previous-month', label: 'Mês passado' },
    { id: '90-days', label: '90 dias' },
    { id: 'quarter', label: 'Este trimestre' },
    { id: 'year', label: 'Este ano' },
    { id: 'previous-year', label: 'Ano passado' },
    { id: '12-months', label: 'Últimos 12 meses' },
    { id: 'all', label: 'Todo o período' },
  ] as const;
  private readonly auditDefaultPeriod = this.monthPeriod();
  readonly auditStart = signal(this.auditDefaultPeriod.start);
  readonly auditEnd = signal(this.auditDefaultPeriod.end);
  readonly auditPreset = signal<string>('month');
  readonly auditScope = signal<'all' | 'current'>('all');
  readonly auditByStatus = signal(true);
  readonly auditByAssignee = signal(false);
  readonly auditLoading = signal(false);
  readonly auditError = signal('');
  readonly auditPrepared = signal(false);
  readonly auditPrinting = signal(false);
  readonly auditGeneratedAt = signal('');
  private readonly auditAllTime = signal(false);
  private readonly auditOrders = signal<ServiceOrderAuditRow[]>([]);
  readonly auditFilteredOrders = computed(() => {
    const start = this.auditStart();
    const end = this.auditEnd();
    const currentScope = this.auditScope() === 'current';
    const queue = this.queueFilter();
    const userId = this.auth.user()?.id;
    const status = this.statusFilter();
    const term = this.normalize(this.orderSearch());
    const number = term.match(/^(?:os\s*#?\s*)?0*(\d+)$/)?.[1];
    const assignee = this.assigneeFilter();
    return this.auditOrders().filter((order) => {
      const date = this.dateInBrasilia(order.created_at);
      if (date < start || date > end) return false;
      if (!currentScope) return true;
      if (!this.matchesQueueStatus(queue, order.status) || (status && !this.matchesStatusFilter(order.status, status)))
        return false;
      if (queue === 'mine' && (!userId || order.assigned_to !== userId)) return false;
      if (queue === 'unassigned' && order.assigned_to) return false;
      if (queue === 'overdue' && !this.overdue(order)) return false;
      if (assignee && (order.assigned_to ?? 'unassigned') !== assignee) return false;
      if (this.overdueOnly() && queue !== 'overdue' && !this.overdue(order)) return false;
      if (!term) return true;
      const name = this.normalize(order.clients?.name ?? '');
      const model = this.normalize(order.device_model ?? '');
      const phone = order.clients?.phone?.replace(/\D/g, '') ?? '';
      const digits = /^[\d().+\s-]+$/.test(term) ? term.replace(/\D/g, '') : '';
      return (
        String(order.number) === number ||
        name.includes(term) ||
        model.includes(term) ||
        (!!digits && phone.includes(digits))
      );
    });
  });
  readonly auditGroups = computed(() => {
    const grouped = new Map<string, ServiceOrderAuditRow[]>();
    const statusGroups = this.auditByStatus();
    const technicianGroups = this.auditByAssignee();
    for (const order of this.auditFilteredOrders()) {
      const parts: string[] = [];
      if (statusGroups) parts.push(serviceOrderStatusLabels[order.status]);
      if (technicianGroups) parts.push(this.auditAssignee(order));
      const label = parts.join(' · ') || 'Todas as OS';
      const items = grouped.get(label) ?? [];
      items.push(order);
      grouped.set(label, items);
    }
    return [...grouped.entries()]
      .map(([label, orders]) => ({ label, orders }))
      .sort((first, second) => first.label.localeCompare(second.label, 'pt-BR'));
  });

  openQuickActions(order: ServiceOrder): void {
    this.quickOrder.set(order);
    this.printOrder.set(order);
    this.paymentOpen.set(false);
    this.quickDeleteConfirm.set(false);
    this.quickFeedback.set(null);
    this.quickForm.reset({
      assignee: order.assigned_to ?? '',
      dueOn: order.completion_due_on ?? '',
    });
    this.quickDialog()?.nativeElement.showModal();
  }

  canChangeOrderStatus(order: ServiceOrder): boolean {
    return (
      this.allowedOrderTransitions(order).length > 0 ||
      this.canCancelOrderStatus(order) ||
      this.auth.isPlatformAdmin()
    );
  }

  availableStatusOptions(): ServiceOrderWorkflowStatus[] {
    return [...serviceOrderWorkflowStatuses];
  }

  allowedOrderTransitions(order: ServiceOrder): ServiceOrderWorkflowStatus[] {
    const transitions = serviceOrderTransitions[order.status];
    const role = this.auth.activeMembership()?.role;
    if (role === 'owner' || role === 'admin') return [...transitions];
    if (role === 'employee') return transitions.filter((status) => status === 'pago');
    if (role === 'manager') return transitions.filter((status) => status !== 'pago');
    return [];
  }

  canCancelOrderStatus(order: ServiceOrder): boolean {
    const role = this.auth.activeMembership()?.role;
    return (
      (role === 'owner' || role === 'admin') &&
      order.status !== 'entregue' &&
      order.status !== 'cancelada'
    );
  }

  statusIcon(status: ServiceOrderStatus): string {
    const icons: Record<ServiceOrderStatus, string> = {
      aberta: 'bi-folder2-open',
      em_diagnostico: 'bi-exclamation-circle',
      aguardando_aprovacao: 'bi-box-seam',
      aguardando_peca: 'bi-box-seam',
      em_reparo: 'bi-wrench',
      pronta: 'bi-check-circle',
      pago: 'bi-currency-dollar',
      interrompido: 'bi-pause-circle',
      entregue: 'bi-check2-circle',
      cancelada: 'bi-x-circle',
    };
    return icons[status];
  }

  async toggleStatusMenu(order: ServiceOrder, event: Event): Promise<void> {
    if (!this.canChangeOrderStatus(order) || this.statusSavingId()) return;
    if (this.statusMenuOrderId() === order.id) {
      this.closeStatusMenu();
      return;
    }
    const trigger = event.currentTarget;
    if (!(trigger instanceof HTMLElement)) return;
    this.statusMenuOrderId.set(order.id);
    this.paidStatusEligible.set(false);
    this.paidDisabledReason.set('Verificando condições para confirmar o recebimento.');
    this.statusError.set('');
    this.cancelingOrderId.set(null);
    this.deletingOrderId.set(null);
    this.cancelReason.set('');
    this.positionStatusMenu(order, trigger);
    const role = this.auth.activeMembership()?.role;
    const company = this.auth.activeCompanyId();
    if (order.status === 'cancelada') {
      this.paidDisabledReason.set('Reabra a OS antes de registrar recebimentos ou marcar como paga.');
      return;
    }
    if (company && (role === 'owner' || role === 'admin' || role === 'employee')) {
      try {
        const [balance, quotes] = await Promise.all([
          this.ordersService.paymentBalance(company, order.id),
          this.orderQuotes.list(company, order.id),
        ]);
        if (this.statusMenuOrderId() !== order.id) return;
        const hasPendingQuote = quotes.some((quote) => quote.state === 'pending');
        if (hasPendingQuote) {
          this.paidStatusEligible.set(false);
          this.paidDisabledReason.set(
            'Responda ou encerre o orçamento pendente antes de marcar a OS como paga.',
          );
        } else if (role === 'employee' && balance.total === null) {
          this.paidStatusEligible.set(false);
          this.paidDisabledReason.set(
            'Aguarde proprietário ou administrador definir o total da OS.',
          );
        } else {
          this.paidStatusEligible.set(true);
          this.paidDisabledReason.set('');
        }
      } catch {
        if (this.statusMenuOrderId() === order.id) {
          this.paidDisabledReason.set('Não foi possível verificar o saldo para liberar o status Pago.');
          this.statusError.set('Não foi possível verificar o saldo para liberar o status Pago.');
        }
      }
    }
  }

  selectOrderStatus(order: ServiceOrder, status: ServiceOrderWorkflowStatus): void {
    if (status === order.status || (status === 'pago' && !this.paidStatusEligible())) return;
    if (!this.allowedOrderTransitions(order).includes(status)) return;
    if (status === 'pago') {
      this.closeStatusMenu();
      this.receiptOrder.set(order);
      return;
    }
    void this.saveOrderStatus(order, status, '');
  }

  onOrderReceiptConfirmed(result: ConfirmPaymentReceiptResult): void {
    const order = this.receiptOrder();
    if (!order) return;
    this.applyReceiptUpdate(order.id, result);
    this.receiptOrder.update((current) =>
      current && current.id === order.id
        ? { ...current, status: result.status, total_cents: result.total }
        : current,
    );
    this.error.set(false);
    this.message.set(
      result.status === 'entregue'
        ? result.consumed_reservations > 0
          ? `Recebimento confirmado, ${result.consumed_reservations} peça(s) baixada(s) do estoque e OS #${this.formatNumber(order.number)} entregue.`
          : `Recebimento confirmado e OS #${this.formatNumber(order.number)} concluída como entregue.`
        : `Recebimento confirmado e OS #${this.formatNumber(order.number)} marcada como paga.`,
    );
  }

  onQuickReceiptConfirmed(result: ConfirmPaymentReceiptResult): void {
    const order = this.quickOrder();
    if (!order) return;
    this.applyReceiptUpdate(order.id, result);
    this.quickOrder.update((current) =>
      current && current.id === order.id
        ? { ...current, status: result.status, total_cents: result.total }
        : current,
    );
  }

  private applyReceiptUpdate(orderId: string, result: ConfirmPaymentReceiptResult): void {
    this.orders.update((orders) =>
      orders.map((item) =>
        item.id === orderId
          ? { ...item, status: result.status, total_cents: result.total }
          : item,
      ),
    );
  }

  private toReceiptContext(order: ServiceOrder): PaymentReceiptOrderContext {
    const itemsSum =
      order.service_order_items?.reduce(
        (sum, item) => sum + item.unit_price_cents * item.quantity,
        0,
      ) ?? null;
    return {
      id: order.id,
      number: order.number,
      status: order.status,
      deviceModel: order.device_model ?? null,
      clientName: order.clients?.name ?? null,
      fallbackSubtotalCents: order.total_cents ?? itemsSum,
    };
  }

  beginOrderCancellation(order: ServiceOrder): void {
    if (!this.canCancelOrderStatus(order) || this.statusSavingId()) return;
    this.cancelingOrderId.set(order.id);
    this.cancelReason.set('');
    this.statusError.set('');
    const trigger = this.document.querySelector<HTMLElement>(`[data-status-order="${order.id}"]`);
    if (trigger) this.positionStatusMenu(order, trigger, true);
  }

  confirmOrderCancellation(order: ServiceOrder): void {
    const reason = this.cancelReason().trim();
    if (!reason || !this.canCancelOrderStatus(order)) return;
    void this.saveOrderStatus(order, 'cancelada', reason);
  }

  private async saveOrderStatus(
    order: ServiceOrder,
    status: ServiceOrderStatus,
    observations: string,
  ): Promise<void> {
    const company = this.auth.activeCompanyId();
    if (!company || this.statusSavingId()) return;
    this.statusSavingId.set(order.id);
    this.statusError.set('');
    try {
      await this.ordersService.changeStatus(company, order, status, observations);
      if (company !== this.auth.activeCompanyId()) return;
      this.orders.update((orders) =>
        orders.map((item) => (item.id === order.id ? { ...item, status } : item)),
      );
      this.closeStatusMenu();
    } catch (error) {
      if (company === this.auth.activeCompanyId())
        this.statusError.set(
          error instanceof Error ? error.message : 'Não foi possível atualizar o status.',
        );
    } finally {
      this.statusSavingId.set(null);
    }
  }

  beginOrderDeletion(order: ServiceOrder): void {
    if (!this.auth.isPlatformAdmin() || this.statusSavingId()) return;
    this.cancelingOrderId.set(null);
    this.deletingOrderId.set(order.id);
    this.statusError.set('');
    const trigger = this.document.querySelector<HTMLElement>(`[data-status-order="${order.id}"]`);
    if (trigger) this.positionStatusMenu(order, trigger, true);
  }

  async confirmOrderDeletion(order: ServiceOrder): Promise<void> {
    const company = this.auth.activeCompanyId();
    if (!company || !this.auth.isPlatformAdmin() || this.statusSavingId()) return;
    this.statusSavingId.set(order.id);
    this.statusError.set('');
    try {
      await this.ordersService.deletePermanently(company, order.id);
      if (company !== this.auth.activeCompanyId()) return;
      this.orders.update((items) => items.filter((item) => item.id !== order.id));
      this.closeStatusMenu();
      this.error.set(false);
      this.message.set(`OS #${this.formatNumber(order.number)} excluída permanentemente.`);
    } catch (error) {
      if (company === this.auth.activeCompanyId()) {
        this.statusError.set(
          error instanceof Error ? error.message : 'Não foi possível excluir a OS.',
        );
      }
    } finally {
      this.statusSavingId.set(null);
    }
  }

  async deleteQuickOrder(): Promise<void> {
    const order = this.quickOrder();
    const company = this.auth.activeCompanyId();
    if (!order || !company || !this.auth.isPlatformAdmin() || this.quickSaving()) return;
    this.quickSaving.set(true);
    this.quickFeedback.set(null);
    try {
      await this.ordersService.deletePermanently(company, order.id);
      if (company !== this.auth.activeCompanyId()) return;
      this.orders.update((items) => items.filter((item) => item.id !== order.id));
      this.quickDialog()?.nativeElement.close();
      this.error.set(false);
      this.message.set(`OS #${this.formatNumber(order.number)} excluída permanentemente.`);
    } catch (error) {
      if (company === this.auth.activeCompanyId()) {
        this.quickFeedback.set({
          tone: 'error',
          text: error instanceof Error ? error.message : 'Não foi possível excluir a OS.',
        });
      }
    } finally {
      this.quickSaving.set(false);
    }
  }

  closeStatusMenu(): void {
    this.statusMenuOrderId.set(null);
    this.statusMenuPosition.set(null);
    this.cancelingOrderId.set(null);
    this.deletingOrderId.set(null);
    this.cancelReason.set('');
    this.statusError.set('');
  }

  closeStatusMenuOnOutside(event: PointerEvent): void {
    if (!this.statusMenuOrderId()) return;
    const target = event.target;
    if (target instanceof Element && target.closest('.status-menu-wrap')) return;
    this.closeStatusMenu();
  }

  private positionStatusMenu(order: ServiceOrder, trigger: HTMLElement, expanded = false): void {
    const viewportWidth = this.document.defaultView?.innerWidth ?? 360;
    const viewportHeight = this.document.defaultView?.innerHeight ?? 640;
    const bounds = trigger.getBoundingClientRect();
    const width = Math.min(272, viewportWidth - 32);
    const left = Math.max(8, Math.min(viewportWidth - width - 8, bounds.right - width));
    const desiredHeight = Math.min(
      viewportHeight * 0.6,
      this.availableStatusOptions().length * 46 +
        (expanded
          ? 168
          : (this.canCancelOrderStatus(order) ? 56 : 0) +
            (this.auth.isPlatformAdmin() ? 56 : 0) +
            16),
    );
    const sidebar = this.document.querySelector<HTMLElement>('.sidebar')?.getBoundingClientRect();
    const menuRight = left + width;
    const overlapsSidebar = !!sidebar && left < sidebar.right && menuRight > sidebar.left;
    const lowerBoundary = overlapsSidebar ? sidebar.top : viewportHeight;
    const roomBelow = Math.max(0, lowerBoundary - bounds.bottom - 8);
    const roomAbove = Math.max(0, bounds.top - 8);
    const opensAbove = roomBelow < desiredHeight && roomAbove > roomBelow;
    const maxHeight = Math.max(80, Math.min(desiredHeight, opensAbove ? roomAbove : roomBelow));
    const top = opensAbove
      ? Math.max(8, bounds.top - maxHeight - 8)
      : Math.min(lowerBoundary - maxHeight - 8, bounds.bottom + 8);
    this.statusMenuPosition.set({ top, left, maxHeight });
  }

  resetQuickActions(): void {
    if (this.quickDialog()?.nativeElement.open) return;
    this.quickOrder.set(null);
    this.paymentOpen.set(false);
    this.quickDeleteConfirm.set(false);
  }

  async saveQuickAssignment(): Promise<void> {
    const order = this.quickOrder();
    const company = this.auth.activeCompanyId();
    if (
      !order ||
      !company ||
      !this.canManageQuick() ||
      this.quickSaving() ||
      this.quickForm.invalid ||
      this.quickForm.pristine ||
      order.status === 'entregue' ||
      order.status === 'cancelada'
    )
      return;

    const { assignee, dueOn } = this.quickForm.getRawValue();
    const changes = { assigned_to: assignee || null, completion_due_on: dueOn || null };
    this.quickSaving.set(true);
    this.quickFeedback.set(null);
    try {
      await this.ordersService.saveAssignment(company, order, changes);
      if (company !== this.auth.activeCompanyId() || this.quickOrder()?.id !== order.id) return;
      const updated = { ...order, ...changes };
      this.orders.update((orders) =>
        orders.map((item) => (item.id === order.id ? { ...item, ...changes } : item)),
      );
      this.quickOrder.set(updated);
      this.quickForm.markAsPristine();
      this.quickFeedback.set({ tone: 'success', text: 'Responsável e prazo atualizados.' });
    } catch (error) {
      if (company !== this.auth.activeCompanyId() || this.quickOrder()?.id !== order.id) return;
      this.quickFeedback.set({
        tone: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível salvar.',
      });
    } finally {
      this.quickSaving.set(false);
    }
  }

  printQueueLabel(): void {
    if (!this.printOrder() || this.quickSaving()) return;
    this.quickDialog()?.nativeElement.close();
    this.printLabel().nativeElement.classList.add('queue-print-active');
    this.document.defaultView?.print();
  }

  resetQueuePrint(): void {
    this.printLabel().nativeElement.classList.remove('queue-print-active');
  }

  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal(false);
  readonly message = signal('');
  readonly clients = signal<Client[]>([]);
  readonly orders = signal<ServiceOrder[]>([]);
  readonly assignees = signal<OrderAssignee[]>([]);
  readonly intakeMembers = signal<OrderIntakeMember[]>([]);
  readonly serviceCatalog = signal<ServiceCatalogItem[]>([]);
  readonly stockParts = signal<StockPart[]>([]);
  readonly catalogLoading = signal(false);
  readonly catalogSaving = signal(false);
  readonly serviceSearch = signal('');
  readonly selectedServiceIds = signal<string[]>([]);
  readonly openingItems = signal<OpeningOrderItem[]>([]);
  readonly showNewCatalogService = signal(false);
  readonly showStockPartForm = signal(false);
  readonly showManualPartForm = signal(false);
  readonly manualPartName = signal('');
  readonly manualPartQuantity = signal(1);
  readonly manualPartPrice = signal('');
  readonly manualPartSupplier = signal('');
  readonly serviceStepError = signal('');
  readonly receivedBy = signal('');
  readonly assignedTo = signal<string | null>(null);
  readonly openingPaymentEnabled = signal(false);
  readonly openingPaymentAmount = signal('');
  readonly openingPaymentMethod = signal('');
  readonly availableUnits = availableUnits;
  readonly assignableMembers = computed(() =>
    this.assignees().filter((person) => person.assignable),
  );
  readonly filteredServiceCatalog = computed(() => {
    const term = this.serviceSearch().trim().toLocaleLowerCase('pt-BR');
    return this.serviceCatalog().filter(
      (item) => !term || item.name.toLocaleLowerCase('pt-BR').includes(term),
    );
  });
  readonly openingTotalCents = computed(() =>
    this.openingItems().reduce((total, item) => total + item.unit_price_cents * item.quantity, 0),
  );
  readonly canRegisterOpeningPayment = computed(() =>
    ['owner', 'admin', 'employee'].includes(this.auth.activeMembership()?.role ?? ''),
  );
  readonly newCatalogServiceForm = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2), Validators.maxLength(120)],
    }),
    price: new FormControl('0.00', {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0), Validators.max(50000000000)],
    }),
  });
  readonly stockPartForm = new FormGroup({
    partId: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    quantity: new FormControl(1, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1), Validators.max(1000)],
    }),
    price: new FormControl('0.00', {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0), Validators.max(100000000)],
    }),
    supplier: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(150)] }),
  });
  readonly assigneeFilter = signal('');
  readonly overdueOnly = signal(false);
  readonly filtersOpen = signal(false);
  readonly pageSizeOptions = [10, 25, 50] as const;
  readonly pageSize = signal<(typeof this.pageSizeOptions)[number]>(50);
  readonly currentPage = signal(1);
  private readonly today = toSignal(interval(60_000).pipe(map(() => completionDateToday())), {
    initialValue: completionDateToday(),
  });
  private readonly assigneesById = computed(
    () => new Map(this.assignees().map((person) => [person.user_id, person.display_name])),
  );
  readonly formatDue = formatCompletionDate;
  readonly orderSearch = signal('');
  readonly view = signal<'list' | 'board'>('list');
  readonly sort = signal<'default' | 'oldest' | 'newest'>('default');
  readonly navigationState = computed(() => ({
    orderQueue: {
      company: this.auth.activeCompanyId(),
      query: this.orderSearch(),
      view: this.view(),
      status: this.statusFilter(),
      queue: this.queueFilter(),
      sort: this.sort(),
      assignee: this.assigneeFilter(),
      overdue: this.overdueOnly(),
      page: this.effectivePage(),
      pageSize: this.pageSize(),
    },
  }));
  readonly statusFilter = signal<ServiceOrderStatus | ''>('');
  readonly loadError = signal('');
  readonly statusOptions: ServiceOrderStatus[] = [...serviceOrderWorkflowStatuses];

  readonly queueOptions = [
    { value: 'all', label: 'Todas' },
    { value: 'active', label: 'Em andamento' },
    { value: 'trash', label: 'Lixeira' },
    { value: 'closed', label: 'Finalizadas' },
    { value: 'mine', label: 'Minhas OS' },
    { value: 'overdue', label: 'Atrasadas' },
    { value: 'unassigned', label: 'Sem técnico' },
    { value: 'pickup', label: 'Prontas para retirada' },
  ] as const;
  readonly queueFilter = signal<(typeof this.queueOptions)[number]['value']>('all');
  readonly queueStatuses = computed<ServiceOrderStatus[]>(() => {
    const queue = this.queueFilter();
    const statuses: ServiceOrderStatus[] = [...this.statusOptions, 'entregue', 'cancelada'];
    return statuses.filter((status) => this.matchesQueueStatus(queue, status));
  });

  readonly quickStatusOptions = computed<ServiceOrderStatus[]>(() =>
    this.queueStatuses().filter((status) => status !== 'cancelada'),
  );

  readonly statusCounts = computed(() => {
    const counts: Partial<Record<ServiceOrderStatus, number>> = {};
    for (const order of this.baseFilteredOrders()) {
      const key = this.canonicalStatus(order.status);
      counts[key] = (counts[key] ?? 0) + 1;
    }
    return counts;
  });

  readonly quickStatusTotal = computed(() => this.baseFilteredOrders().length);

  readonly orderSummary = computed(() => {
    const activeOrders = this.orders().filter(
      (order) => order.status !== 'entregue' && order.status !== 'cancelada',
    );
    return {
      active: activeOrders.length,
      ready: activeOrders.filter((order) => order.status === 'pronta' || order.status === 'pago')
        .length,
      overdue: activeOrders.filter((order) => this.overdue(order)).length,
      unassigned: activeOrders.filter((order) => !order.assigned_to).length,
    };
  });

  private matchesQueueStatus(
    queue: (typeof this.queueOptions)[number]['value'],
    status: ServiceOrderStatus,
  ): boolean {
    if (queue === 'all') return true;
    if (queue === 'trash') return status === 'cancelada';
    if (queue === 'pickup') return status === 'pronta' || status === 'pago';
    const closed = status === 'entregue' || status === 'cancelada';
    if (queue === 'overdue') return !closed && status !== 'pronta' && status !== 'pago';
    return queue === 'closed' ? closed : !closed;
  }

  private matchesStatusFilter(orderStatus: ServiceOrderStatus, filter: ServiceOrderStatus): boolean {
    if (filter === 'em_diagnostico') {
      return ['aberta', 'em_diagnostico', 'aguardando_aprovacao'].includes(orderStatus);
    }
    return orderStatus === filter;
  }

  private matchesQueueOrder(
    queue: (typeof this.queueOptions)[number]['value'],
    order: ServiceOrder,
    userId: string | undefined,
  ): boolean {
    if (queue === 'mine') return !!userId && order.assigned_to === userId;
    if (queue === 'unassigned') return !order.assigned_to;
    if (queue === 'overdue') return this.overdue(order);
    return true;
  }

  private canonicalStatus(status: ServiceOrderStatus): ServiceOrderStatus {
    return status === 'aberta' || status === 'aguardando_aprovacao' ? 'em_diagnostico' : status;
  }

  private matchesSearchTerm(order: Pick<ServiceOrder, 'number' | 'device_model' | 'problem_description' | 'clients'>, term: string, number: string | undefined): boolean {
    if (!term) return true;
    const name = this.normalize(order.clients?.name ?? '');
    const model = this.normalize(order.device_model ?? '');
    const problem = this.normalize(order.problem_description ?? '');
    const phone = order.clients?.phone?.replace(/\D/g, '') ?? '';
    const digits = /^[\d().+\s-]+$/.test(term) ? term.replace(/\D/g, '') : '';
    return (
      String(order.number) === number ||
      name.includes(term) ||
      model.includes(term) ||
      problem.includes(term) ||
      (!!digits && phone.includes(digits))
    );
  }

  private readonly baseFilteredOrders = computed(() => {
    const queue = this.queueFilter();
    const userId = this.auth.user()?.id;
    const queueStatuses = this.queueStatuses();
    const term = this.normalize(this.orderSearch());
    const assignee = this.assigneeFilter();
    const overdueOnly = this.overdueOnly();
    const number = term.match(/^(?:os\s*#?\s*)?0*(\d+)$/)?.[1];

    return this.orders().filter((order) => {
      const canonical = this.canonicalStatus(order.status);
      if (!queueStatuses.includes(canonical)) return false;
      if (!this.matchesQueueOrder(queue, order, userId)) return false;
      if (assignee && (order.assigned_to ?? 'unassigned') !== assignee) return false;
      if (overdueOnly && queue !== 'overdue' && !this.overdue(order)) return false;
      return this.matchesSearchTerm(order, term, number);
    });
  });

  readonly visibleOrders = computed(() => {
    const status = this.statusFilter();
    const matches = this.baseFilteredOrders().filter(
      (order) => !status || this.matchesStatusFilter(order.status, status),
    );
    const sort = this.sort();
    return sort === 'oldest' || (sort === 'default' && this.view() === 'board')
      ? [...matches].reverse()
      : matches;
  });
  readonly pageCount = computed(() =>
    Math.max(1, Math.ceil(this.visibleOrders().length / this.pageSize())),
  );
  readonly effectivePage = computed(() => Math.min(this.currentPage(), this.pageCount()));
  readonly pageOrders = computed(() => {
    const start = (this.effectivePage() - 1) * this.pageSize();
    return this.visibleOrders().slice(start, start + this.pageSize());
  });
  readonly pageRangeLabel = computed(() => {
    const total = this.visibleOrders().length;
    if (!total) return 'Mostrando 0 de 0';
    const start = (this.effectivePage() - 1) * this.pageSize() + 1;
    return `Mostrando ${start}–${Math.min(start + this.pageSize() - 1, total)} de ${total}`;
  });
  readonly activeFilterCount = computed(
    () =>
      Number(!!this.statusFilter()) +
      Number(!!this.assigneeFilter()) +
      Number(this.overdueOnly()) +
      Number(this.queueFilter() !== 'all'),
  );
  readonly boardColumns = computed(() => {
    const filter = this.statusFilter();
    const statuses = filter ? [filter] : this.queueStatuses();
    const byStatus = new Map<ServiceOrderStatus, ServiceOrder[]>();
    for (const order of this.visibleOrders()) {
      const key = this.canonicalStatus(order.status);
      if (!byStatus.has(key)) byStatus.set(key, []);
      byStatus.get(key)?.push(order);
    }
    return statuses.map((status) => ({ status, orders: byStatus.get(status) ?? [] }));
  });

  readonly clientSearch = signal('');
  readonly orderDetailsStep = signal(false);
  readonly orderSecurityStep = signal(false);
  readonly orderServicesStep = signal(false);
  readonly showUnlockSecret = signal(false);
  readonly patternPoints = signal<number[]>([]);
  readonly patternCells = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  private drawingPattern = false;
  readonly clientStepMode = signal<'select' | 'new-client' | 'edit-client' | 'devices'>('select');
  readonly editingClientId = signal<string | null>(null);
  readonly clientDevices = signal<ClientDevice[]>([]);
  readonly selectedDeviceId = signal<string | null>(null);
  readonly newDeviceModel = signal('');
  readonly showNewDevice = signal(false);
  readonly deviceLoading = signal(false);
  readonly clientSaving = signal(false);
  readonly clientStepError = signal('');
  readonly beforePhoto = signal<File | null>(null);
  readonly afterPhoto = signal<File | null>(null);
  readonly photoFields = [
    { label: 'Foto antes', file: this.beforePhoto },
    { label: 'Foto depois', file: this.afterPhoto },
  ];

  readonly filteredClients = computed(() => {
    const term = this.clientSearch()
      .trim()
      .toLowerCase()
      .replace(/[^0-9a-z@.]+/g, '');
    if (!term) {
      return this.clients();
    }

    return this.clients()
      .filter((item) =>
        `${item.name} ${item.phone} ${item.document ?? ''}`
          .toLowerCase()
          .replace(/[^0-9a-z@.]+/g, '')
          .includes(term),
      )
      .slice(0, 8);
  });

  readonly intakeItems = intakeItems;
  readonly newClientForm = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2), Validators.maxLength(120)],
    }),
    phone: new FormControl('', {
      nonNullable: true,
      validators: [Validators.pattern(/^([0-9+(). -]{8,30})?$/)],
    }),
    personType: new FormControl<PersonType>('fisica', { nonNullable: true }),
    document: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(18)] }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.email, Validators.maxLength(254)],
    }),
  });
  readonly form = new FormGroup({
    unlockType: new FormControl<'password' | 'pattern'>('password', { nonNullable: true }),
    unlockSecret: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(128)],
    }),
    intake: new FormGroup({
      deviceId: new FormControl('', { nonNullable: true }),
      deviceModel: new FormControl('', {
        nonNullable: true,
        validators: [Validators.maxLength(120)],
      }),
      finalReport: new FormControl('', {
        nonNullable: true,
        validators: [Validators.maxLength(10000)],
      }),
      accessories: new FormControl('', {
        nonNullable: true,
        validators: [Validators.maxLength(300)],
      }),
      checks: new FormGroup({
        power: new FormControl<IntakeCheck | ''>('', { nonNullable: true }),
        screen: new FormControl<IntakeCheck | ''>('', { nonNullable: true }),
        charging: new FormControl<IntakeCheck | ''>('', { nonNullable: true }),
      }),
    }),
    clientId: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    problemDescription: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(3), Validators.maxLength(2000)],
    }),
    internalNotes: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(4000)],
    }),
  });

  constructor() {
    const initialStatus = this.route.snapshot.queryParamMap.get('status');
    const selectedStatus = this.statusOptions.find((status) => status === initialStatus);
    if (selectedStatus) this.statusFilter.set(selectedStatus);
    if (this.route.snapshot.queryParamMap.get('fila') === 'andamento') this.selectQueue('active');

    const state = (inject(Router).currentNavigation()?.extras.state ??
      inject(Location).getState()) as { orderQueue?: Record<string, unknown> } | null;
    const queue = state?.orderQueue;
    if (queue && queue['company'] === this.auth.activeCompanyId()) {
      if (typeof queue['query'] === 'string') this.orderSearch.set(queue['query']);
      if (queue['view'] === 'board') this.view.set('board');
      if (typeof queue['assignee'] === 'string') this.assigneeFilter.set(queue['assignee']);
      if (queue['overdue'] === true) this.overdueOnly.set(true);
      if (queue['sort'] === 'oldest' || queue['sort'] === 'newest') this.sort.set(queue['sort']);
      const restoredQueue = this.queueOptions.find((option) => option.value === queue['queue']);
      if (restoredQueue) this.selectQueue(restoredQueue.value);
      const status = this.queueStatuses().find((option) => option === queue['status']);
      this.statusFilter.set(status ?? '');
      if (this.pageSizeOptions.includes(queue['pageSize'] as (typeof this.pageSizeOptions)[number]))
        this.pageSize.set(queue['pageSize'] as (typeof this.pageSizeOptions)[number]);
      if (typeof queue['page'] === 'number' && queue['page'] > 0)
        this.currentPage.set(queue['page']);
    }
    let previousCompany = this.auth.activeCompanyId();
    effect(() => {
      const companyId = this.auth.activeCompanyId();
      if (companyId !== previousCompany) this.clearFilters();
      previousCompany = companyId;
      if (companyId) {
        this.orders.set([]);
        this.quickDialog()?.nativeElement.close();
        this.printOrder.set(null);
        this.assignees.set([]);
        this.clients.set([]);
        this.form.reset();
        this.clientSearch.set('');
        this.beforePhoto.set(null);
        this.afterPhoto.set(null);
        void this.load(companyId);
      }
    });
  }

  openOrderDialog(): void {
    this.message.set('');
    this.orderDetailsStep.set(false);
    this.orderSecurityStep.set(false);
    this.resetOpeningDetails();
    this.clientStepMode.set('select');
    const dialog = this.orderDialog().nativeElement;
    if (!dialog.open) dialog.showModal();
    const company = this.auth.activeCompanyId();
    if (company) void this.loadOpeningOptions(company);
  }

  async loadOpeningOptions(company: string): Promise<void> {
    this.catalogLoading.set(true);
    this.serviceStepError.set('');
    try {
      const [catalog, members, parts] = await Promise.all([
        this.ordersService.serviceCatalog(company),
        this.ordersService.listIntakeMembers(company),
        this.stockService.parts(company),
      ]);
      if (company !== this.auth.activeCompanyId()) return;
      this.serviceCatalog.set(catalog);
      this.intakeMembers.set(members);
      this.stockParts.set(parts);
      const currentUser = this.auth.user()?.id;
      this.receivedBy.set(
        members.some((item) => item.user_id === currentUser)
          ? currentUser!
          : (members[0]?.user_id ?? ''),
      );
    } catch (error) {
      this.serviceStepError.set(
        error instanceof Error
          ? error.message
          : 'Não foi possível carregar os serviços e a equipe.',
      );
    } finally {
      this.catalogLoading.set(false);
    }
  }

  continueToOpeningServices(): void {
    this.orderSecurityStep.set(false);
    this.orderServicesStep.set(true);
    this.serviceStepError.set('');
  }

  toggleCatalogService(service: ServiceCatalogItem): void {
    const wasSelected = this.selectedServiceIds().includes(service.id);
    if (wasSelected) {
      this.selectedServiceIds.update((items) => items.filter((id) => id !== service.id));
      this.openingItems.update((items) =>
        items.filter((item) => item.catalog_service_id !== service.id),
      );
      return;
    }
    this.selectedServiceIds.update((items) => [...items, service.id]);
    this.openingItems.update((items) => [
      ...items,
      {
        item_type: 'service',
        catalog_service_id: service.id,
        part_id: null,
        description: service.name,
        quantity: 1,
        unit_price_cents: service.price_cents,
        supplier: null,
      },
    ]);
  }

  async saveCatalogService(): Promise<void> {
    const company = this.auth.activeCompanyId();
    const { name, price } = this.newCatalogServiceForm.getRawValue();
    const priceCents = Math.round(Number(price) * 100);
    if (
      !company ||
      this.newCatalogServiceForm.invalid ||
      !Number.isSafeInteger(priceCents) ||
      this.catalogSaving()
    )
      return;
    this.catalogSaving.set(true);
    this.serviceStepError.set('');
    try {
      const service = await this.ordersService.saveCatalogService(company, name.trim(), priceCents);
      this.serviceCatalog.update((items) =>
        [...items, service].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      );
      this.toggleCatalogService(service);
      this.newCatalogServiceForm.reset({ name: '', price: '0.00' });
      this.showNewCatalogService.set(false);
    } catch (error) {
      this.serviceStepError.set(
        error instanceof Error ? error.message : 'Não foi possível cadastrar o serviço.',
      );
    } finally {
      this.catalogSaving.set(false);
    }
  }

  toggleStockPartForm(): void {
    this.showStockPartForm.update((visible) => !visible);
    if (this.showStockPartForm())
      this.stockPartForm.reset({ partId: '', quantity: 1, price: '0.00', supplier: '' });
  }

  toggleManualPartForm(): void {
    this.showManualPartForm.update((visible) => !visible);
  }

  selectStockPart(event: Event): void {
    const partId = (event.target as HTMLSelectElement).value;
    this.stockPartForm.controls.partId.setValue(partId);
    const part = this.stockParts().find((item) => item.id === partId);
    if (part) this.stockPartForm.controls.price.setValue('0.00');
  }

  setStockQuantity(event: Event): void {
    const quantity = Number((event.target as HTMLInputElement).value);
    this.stockPartForm.controls.quantity.setValue(Number.isFinite(quantity) ? quantity : 0);
  }

  addStockPart(): void {
    const row = this.stockPartForm.getRawValue();
    const part = this.stockParts().find((item) => item.id === row.partId);
    const price = Math.round(Number(row.price) * 100);
    if (
      !part ||
      this.stockPartForm.invalid ||
      !Number.isSafeInteger(price) ||
      price < 0 ||
      this.availableUnits(part) < row.quantity
    ) {
      this.serviceStepError.set('Confira a peça, a quantidade e o valor informado.');
      return;
    }
    this.openingItems.update((items) => [
      ...items,
      {
        item_type: 'part',
        catalog_service_id: null,
        part_id: part.id,
        description: part.name,
        quantity: row.quantity,
        unit_price_cents: price,
        supplier: row.supplier.trim() || null,
      },
    ]);
    this.stockPartForm.reset({ partId: '', quantity: 1, price: '0.00', supplier: '' });
    this.showStockPartForm.set(false);
    this.serviceStepError.set('');
  }

  addManualPart(): void {
    const description = this.manualPartName().trim();
    const quantity = this.manualPartQuantity();
    const price = Math.round(Number(this.manualPartPrice() || 0) * 100);
    if (
      description.length < 2 ||
      description.length > 150 ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 1000 ||
      !Number.isSafeInteger(price) ||
      price < 0
    ) {
      this.serviceStepError.set('Confira a descrição, a quantidade e o valor da peça avulsa.');
      return;
    }
    this.openingItems.update((items) => [
      ...items,
      {
        item_type: 'part_manual',
        catalog_service_id: null,
        part_id: null,
        description,
        quantity,
        unit_price_cents: price,
        supplier: this.manualPartSupplier().trim() || null,
      },
    ]);
    this.manualPartName.set('');
    this.manualPartQuantity.set(1);
    this.manualPartPrice.set('');
    this.manualPartSupplier.set('');
    this.showManualPartForm.set(false);
    this.serviceStepError.set('');
  }

  removeOpeningItem(index: number): void {
    const removed = this.openingItems()[index];
    this.openingItems.update((items) => items.filter((_, itemIndex) => itemIndex !== index));
    if (removed?.catalog_service_id)
      this.selectedServiceIds.update((items) =>
        items.filter((id) => id !== removed.catalog_service_id),
      );
  }

  toggleOpeningPayment(event: Event): void {
    this.openingPaymentEnabled.set((event.target as HTMLInputElement).checked);
    if (!this.openingPaymentEnabled()) {
      this.openingPaymentAmount.set('');
      this.openingPaymentMethod.set('');
    }
  }

  canContinueServices(): boolean {
    if (this.catalogLoading() || !this.receivedBy() || !this.openingItems().length) return false;
    if (!this.openingPaymentEnabled()) return true;
    const cents = Math.round(Number(this.openingPaymentAmount()) * 100);
    return (
      this.canRegisterOpeningPayment() &&
      Number.isSafeInteger(cents) &&
      cents > 0 &&
      cents <= this.openingTotalCents() &&
      !!this.openingPaymentMethod()
    );
  }

  openingMoney(cents: number): string {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
      cents / 100,
    );
  }

  roleLabel(role: OrderIntakeMember['role']): string {
    return {
      owner: 'Proprietário',
      admin: 'Administrador',
      manager: 'Técnico',
      employee: 'Atendente',
    }[role];
  }

  numberInput(event: Event): number {
    const value = Number((event.target as HTMLInputElement).value);
    return Number.isFinite(value) ? value : 0;
  }

  private resetOpeningDetails(): void {
    this.orderServicesStep.set(false);
    this.openingItems.set([]);
    this.selectedServiceIds.set([]);
    this.showNewCatalogService.set(false);
    this.showStockPartForm.set(false);
    this.showManualPartForm.set(false);
    this.serviceSearch.set('');
    this.serviceStepError.set('');
    this.assignedTo.set(null);
    this.receivedBy.set('');
    this.openingPaymentEnabled.set(false);
    this.openingPaymentAmount.set('');
    this.openingPaymentMethod.set('');
    this.stockPartForm.reset({ partId: '', quantity: 1, price: '0.00', supplier: '' });
    this.newCatalogServiceForm.reset({ name: '', price: '0.00' });
    this.manualPartName.set('');
    this.manualPartQuantity.set(1);
    this.manualPartPrice.set('');
    this.manualPartSupplier.set('');
  }

  setUnlockType(type: 'password' | 'pattern'): void {
    this.form.controls.unlockType.setValue(type);
    this.form.controls.unlockSecret.setValue('');
    this.patternPoints.set([]);
    this.showUnlockSecret.set(false);
  }

  toggleUnlockSecret(): void {
    this.showUnlockSecret.update((visible) => !visible);
  }

  canContinueSecurity(): boolean {
    return (
      this.form.controls.unlockType.value !== 'pattern' ||
      !this.patternPoints().length ||
      this.patternPoints().length >= 4
    );
  }

  addPatternPoint(point: number): void {
    this.patternPoints.update((points) => (points.includes(point) ? points : [...points, point]));
    this.updatePatternSecret();
  }

  beginPattern(event: PointerEvent): void {
    const point = Number(
      (event.target as HTMLElement).closest<HTMLElement>('[data-pattern-index]')?.dataset[
        'patternIndex'
      ],
    );
    if (!point) return;
    this.drawingPattern = true;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const selected = this.patternPoints().length >= 4 ? [] : this.patternPoints();
    this.patternPoints.set(selected.includes(point) ? selected : [...selected, point]);
    this.updatePatternSecret();
  }

  movePattern(event: PointerEvent): void {
    if (!this.drawingPattern) return;
    const point = Number(
      this.document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>('[data-pattern-index]')?.dataset['patternIndex'],
    );
    if (point) this.addPatternPoint(point);
  }

  endPattern(): void {
    this.drawingPattern = false;
  }

  clearPattern(): void {
    this.patternPoints.set([]);
    this.form.controls.unlockSecret.setValue('');
  }

  private updatePatternSecret(): void {
    this.form.controls.unlockSecret.setValue(this.patternPoints().join('-'));
  }

  resetOrderDialog(): void {
    this.orderSecurityStep.set(false);
    this.orderDetailsStep.set(false);
    this.resetOpeningDetails();
    this.setUnlockType('password');
    this.form.controls.unlockSecret.setValue('');
  }

  selectClient(client: Client): void {
    this.form.controls.clientId.setValue(client.id);
    this.clientSearch.set(client.name);
    this.clientStepError.set('');
  }

  editClientForOrder(client: Client): void {
    if (!this.canEditClient(client) || this.clientSaving()) return;
    this.editingClientId.set(client.id);
    this.newClientForm.reset({
      name: client.name,
      phone: client.phone ?? '',
      personType: client.person_type,
      document: client.document ?? '',
      email: client.email ?? '',
    });
    this.clientStepError.set('');
    this.clientStepMode.set('edit-client');
  }

  canEditClient(client: Client): boolean {
    return (
      this.auth.activeMembership()?.role === 'owner' || client.created_by === this.auth.user()?.id
    );
  }

  async continueClientStep(): Promise<void> {
    if (this.clientSaving()) return;
    if (this.clientStepMode() === 'select') {
      const clientId = this.form.controls.clientId.value;
      if (clientId) await this.openClientDevices(clientId);
      return;
    }
    if (this.clientStepMode() === 'new-client') {
      await this.createClientForOrder();
      return;
    }
    if (this.clientStepMode() === 'edit-client') {
      await this.updateClientForOrder();
      return;
    }

    const selectedId = this.selectedDeviceId();
    if (selectedId) {
      const device = this.clientDevices().find((item) => item.id === selectedId);
      if (!device) return;
      this.form.controls.intake.controls.deviceId.setValue(device.id);
      this.form.controls.intake.controls.deviceModel.setValue(device.model);
      this.orderDetailsStep.set(false);
      this.orderSecurityStep.set(true);
      return;
    }

    const company = this.auth.activeCompanyId();
    const clientId = this.form.controls.clientId.value;
    const model = this.newDeviceModel().trim();
    if (!company || !clientId || model.length < 2) return;
    this.clientSaving.set(true);
    this.clientStepError.set('');
    try {
      const deviceId = await this.clientsService.createDevice(company, clientId, model);
      const device: ClientDevice = {
        id: deviceId,
        company_id: company,
        client_id: clientId,
        model,
        created_at: new Date().toISOString(),
      };
      this.clientDevices.update((items) =>
        items.some((item) => item.id === deviceId) ? items : [...items, device],
      );
      this.selectedDeviceId.set(deviceId);
      this.form.controls.intake.controls.deviceId.setValue(deviceId);
      this.form.controls.intake.controls.deviceModel.setValue(model);
      this.orderDetailsStep.set(false);
      this.orderSecurityStep.set(true);
    } catch (error) {
      this.clientStepError.set(
        error instanceof Error ? error.message : 'Não foi possível cadastrar o aparelho.',
      );
    } finally {
      this.clientSaving.set(false);
    }
  }

  async openClientDevices(clientId: string): Promise<void> {
    const company = this.auth.activeCompanyId();
    if (!company) return;
    this.deviceLoading.set(true);
    this.clientStepError.set('');
    this.selectedDeviceId.set(null);
    this.newDeviceModel.set('');
    this.form.controls.intake.controls.deviceId.setValue('');
    this.form.controls.intake.controls.deviceModel.setValue('');
    try {
      const devices = await this.clientsService.listDevices(company, clientId);
      if (company !== this.auth.activeCompanyId()) return;
      this.clientDevices.set(devices);
      this.showNewDevice.set(devices.length === 0);
      this.clientStepMode.set('devices');
    } catch (error) {
      this.clientStepError.set(
        error instanceof Error ? error.message : 'Não foi possível carregar os aparelhos.',
      );
    } finally {
      this.deviceLoading.set(false);
    }
  }

  async createClientForOrder(): Promise<void> {
    const company = this.auth.activeCompanyId();
    const { name, phone, email, personType, document } = this.newClientForm.getRawValue();
    if (!company || this.newClientForm.invalid || this.clientSaving()) return;
    if (!this.isValidClientDocument(document, personType)) {
      this.clientStepError.set(
        personType === 'fisica' ? 'Confira o CPF informado.' : 'Confira o CNPJ informado.',
      );
      return;
    }
    this.clientSaving.set(true);
    this.clientStepError.set('');
    try {
      const clientId = await this.clientsService.create(
        company,
        name,
        phone || null,
        email,
        personType,
        document,
      );
      if (company !== this.auth.activeCompanyId()) return;
      const client: Client = {
        id: clientId,
        company_id: company,
        name: name.trim(),
        phone: phone.trim() || null,
        email: email.trim() || null,
        person_type: personType,
        document: document.trim() || null,
        created_at: new Date().toISOString(),
        created_by: this.auth.user()?.id ?? '',
      };
      this.clients.update((items) =>
        [...items, client].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      );
      this.form.controls.clientId.setValue(clientId);
      this.clientSearch.set(client.name);
      this.newClientForm.reset({
        name: '',
        phone: '',
        personType: 'fisica',
        document: '',
        email: '',
      });
      await this.openClientDevices(clientId);
    } catch (error) {
      this.clientStepError.set(
        error instanceof Error ? error.message : 'Não foi possível cadastrar o cliente.',
      );
    } finally {
      this.clientSaving.set(false);
    }
  }

  async updateClientForOrder(): Promise<void> {
    const company = this.auth.activeCompanyId();
    const clientId = this.editingClientId();
    const { name, phone, email, personType, document } = this.newClientForm.getRawValue();
    if (!company || !clientId || this.newClientForm.invalid || this.clientSaving()) return;
    if (!this.isValidClientDocument(document, personType)) {
      this.clientStepError.set(
        personType === 'fisica' ? 'Confira o CPF informado.' : 'Confira o CNPJ informado.',
      );
      return;
    }
    this.clientSaving.set(true);
    this.clientStepError.set('');
    try {
      await this.clientsService.update(company, clientId, name, phone, email, personType, document);
      if (company !== this.auth.activeCompanyId()) return;
      const updated = {
        name: name.trim(),
        phone: phone.trim() || null,
        email: email.trim() || null,
        person_type: personType,
        document: document.trim() || null,
      };
      this.clients.update((items) =>
        items.map((item) => (item.id === clientId ? { ...item, ...updated } : item)),
      );
      this.clientSearch.set(updated.name);
      this.editingClientId.set(null);
      this.clientStepMode.set('select');
      this.newClientForm.reset({
        name: '',
        phone: '',
        personType: 'fisica',
        document: '',
        email: '',
      });
    } catch (error) {
      this.clientStepError.set(
        error instanceof Error ? error.message : 'Não foi possível atualizar o cliente.',
      );
    } finally {
      this.clientSaving.set(false);
    }
  }

  backClientStep(): void {
    if (this.clientStepMode() === 'devices') {
      this.clientStepMode.set('select');
      this.selectedDeviceId.set(null);
      return;
    }
    this.editingClientId.set(null);
    this.newClientForm.reset({
      name: '',
      phone: '',
      personType: 'fisica',
      document: '',
      email: '',
    });
    this.clientStepMode.set('select');
    this.clientStepError.set('');
  }

  formatNewClientDocument(event: Event): void {
    const input = event.target as HTMLInputElement;
    const type = this.newClientForm.controls.personType.value;
    const digits = input.value.replace(/\D/g, '').slice(0, type === 'fisica' ? 11 : 14);
    const formatted =
      type === 'fisica'
        ? digits
            .replace(/(\d{3})(\d)/, '$1.$2')
            .replace(/(\d{3})(\d)/, '$1.$2')
            .replace(/(\d{3})(\d{1,2})$/, '$1-$2')
        : digits
            .replace(/(\d{2})(\d)/, '$1.$2')
            .replace(/(\d{3})(\d)/, '$1.$2')
            .replace(/(\d{3})(\d)/, '$1/$2')
            .replace(/(\d{4})(\d)/, '$1-$2');
    this.newClientForm.controls.document.setValue(formatted);
  }

  private isValidClientDocument(value: string, type: PersonType): boolean {
    const digits = value.replace(/\D/g, '');
    if (!digits) return true;
    if (type === 'fisica') {
      if (!/^\d{11}$/.test(digits) || /^([0-9])\1{10}$/.test(digits)) return false;
      const check = (base: string, factor: number) => {
        const rest =
          ([...base].reduce((sum, digit, index) => sum + Number(digit) * (factor - index), 0) *
            10) %
          11;
        return rest === 10 ? 0 : rest;
      };
      return (
        check(digits.slice(0, 9), 10) === Number(digits[9]) &&
        check(digits.slice(0, 10), 11) === Number(digits[10])
      );
    }
    if (!/^\d{14}$/.test(digits) || /^([0-9])\1{13}$/.test(digits)) return false;
    const digit = (base: string, weights: number[]) => {
      const total = [...base].reduce(
        (sum, current, index) => sum + Number(current) * weights[index],
        0,
      );
      const rest = total % 11;
      return rest < 2 ? 0 : 11 - rest;
    };
    return (
      digit(digits.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(digits[12]) &&
      digit(digits.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(digits[13])
    );
  }

  openAuditDialog(): void {
    if (!this.auth.canManageTeam()) return;
    const today = this.dateInBrasilia(new Date().toISOString());
    const period = this.monthPeriod(today);
    this.auditStart.set(period.start);
    this.auditEnd.set(period.end);
    this.auditPreset.set('month');
    this.auditAllTime.set(false);
    this.auditScope.set('all');
    this.auditByStatus.set(true);
    this.auditByAssignee.set(false);
    this.auditPrepared.set(false);
    this.auditOrders.set([]);
    this.auditError.set('');
    this.auditDialog().nativeElement.showModal();
  }

  selectAuditPeriod(preset: (typeof this.auditPeriodOptions)[number]['id']): void {
    const today = this.dateInBrasilia(new Date().toISOString());
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));
    let start = today;
    let end = today;
    this.auditAllTime.set(preset === 'all');

    switch (preset) {
      case '30-days':
        start = this.shiftDate(today, -29);
        break;
      case 'month':
        ({ start, end } = this.monthPeriod(today));
        break;
      case 'previous-month':
        start = this.dateString(year, month - 1, 1);
        end = this.shiftDate(this.dateString(year, month, 1), -1);
        break;
      case '90-days':
        start = this.shiftDate(today, -89);
        break;
      case 'quarter': {
        const firstMonth = Math.floor((month - 1) / 3) * 3 + 1;
        start = this.dateString(year, firstMonth, 1);
        break;
      }
      case 'year':
        start = `${year}-01-01`;
        break;
      case 'previous-year':
        start = `${year - 1}-01-01`;
        end = `${year - 1}-12-31`;
        break;
      case '12-months':
        start = this.shiftDate(today, -364);
        break;
      case 'all': {
        const dates = this.orders()
          .map((order) => this.dateInBrasilia(order.created_at))
          .sort();
        start = dates[0] ?? today;
        break;
      }
    }

    this.auditPreset.set(preset);
    this.auditStart.set(start);
    this.auditEnd.set(end);
    this.invalidateAudit();
  }

  setAuditDate(field: 'start' | 'end', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (field === 'start') this.auditStart.set(value);
    else this.auditEnd.set(value);
    this.auditPreset.set('custom');
    this.auditAllTime.set(false);
    this.invalidateAudit();
  }

  invalidateAudit(): void {
    this.auditPrepared.set(false);
    this.auditError.set('');
  }

  checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  async prepareAudit(): Promise<void> {
    const company = this.auth.activeCompanyId();
    const start = this.auditStart();
    const end = this.auditEnd();
    if (!company || !this.auth.canManageTeam() || this.auditLoading()) return;
    if (!this.isValidAuditDate(start) || !this.isValidAuditDate(end) || start > end) {
      this.auditError.set('Informe um período válido.');
      return;
    }

    this.auditLoading.set(true);
    this.auditError.set('');
    this.auditPrepared.set(false);
    try {
      const orders = await this.ordersService.listForAudit(company, {
        start,
        end,
        allTime: this.auditAllTime(),
      });
      if (company !== this.auth.activeCompanyId()) return;
      this.auditOrders.set(orders);
      if (this.auditAllTime() && orders.length) {
        this.auditStart.set(this.dateInBrasilia(orders[0].created_at));
      }
      this.auditGeneratedAt.set(
        new Intl.DateTimeFormat('pt-BR', {
          dateStyle: 'short',
          timeStyle: 'short',
          timeZone: 'America/Sao_Paulo',
        }).format(new Date()),
      );
      this.auditPrepared.set(true);
    } catch (error) {
      this.auditError.set(
        error instanceof Error ? error.message : 'Não foi possível gerar a auditoria.',
      );
    } finally {
      this.auditLoading.set(false);
    }
  }

  auditAssignee(order: Pick<ServiceOrderAuditRow, 'assigned_to'>): string {
    return order.assigned_to
      ? (this.assigneesById().get(order.assigned_to) ?? 'Responsável indisponível')
      : 'Sem responsável';
  }

  formatAuditDate(value: string): string {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T12:00:00-03:00`)
      : new Date(value);
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeZone: 'America/Sao_Paulo',
    }).format(date);
  }

  exportAuditCsv(): void {
    if (!this.auditPrepared() || !this.auditFilteredOrders().length) return;
    const rows = [
      [
        'Grupo',
        'OS',
        'Data de entrada',
        'Cliente',
        'Aparelho',
        'Status',
        'Responsável',
        'Prazo',
        'Problema informado',
      ],
    ];
    for (const group of this.auditGroups()) {
      for (const order of group.orders) {
        rows.push([
          group.label,
          this.formatNumber(order.number),
          this.formatAuditDate(order.created_at),
          order.clients?.name ?? 'Não informado',
          order.device_model ?? '',
          serviceOrderStatusLabels[order.status],
          this.auditAssignee(order),
          order.completion_due_on ? this.formatAuditDate(order.completion_due_on) : '',
          order.problem_description,
        ]);
      }
    }
    const csvCell = (value: string) => {
      const safe = /^[\s\uFEFF]*[=+\-@]/.test(value) ? `'${value}` : value;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    const contents = '\uFEFF' + rows.map((row) => row.map(csvCell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8' }));
    const link = this.document.createElement('a');
    link.href = url;
    link.download = `auditoria-os-${this.auditStart()}-a-${this.auditEnd()}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  printAudit(): void {
    if (!this.auditPrepared() || !this.auditFilteredOrders().length) return;
    this.auditDialog().nativeElement.close();
    this.auditPrinting.set(true);
    setTimeout(() => this.document.defaultView?.print(), 0);
  }

  resetPrintState(): void {
    this.resetQueuePrint();
    this.auditPrinting.set(false);
  }

  private monthPeriod(today = this.dateInBrasilia(new Date().toISOString())): {
    start: string;
    end: string;
  } {
    return { start: today.slice(0, 8) + '01', end: today };
  }

  private shiftDate(value: string, days: number): string {
    const date = new Date(`${value}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  private dateString(year: number, month: number, day: number): string {
    return new Date(Date.UTC(year, month - 1, day, 12)).toISOString().slice(0, 10);
  }

  private dateInBrasilia(value: string): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(value));
  }

  private isValidAuditDate(value: string): boolean {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`));
  }

  setSort(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.sort.set(value === 'oldest' || value === 'newest' ? value : 'default');
    this.currentPage.set(1);
  }

  setOrderSearch(event: Event): void {
    this.orderSearch.set(this.searchInput(event));
    this.currentPage.set(1);
  }

  setQueueFilter(event: Event): void {
    this.selectQueue(this.searchInput(event) as (typeof this.queueOptions)[number]['value']);
  }

  setAssigneeFilter(event: Event): void {
    this.assigneeFilter.set(this.searchInput(event));
    this.currentPage.set(1);
  }

  setOverdueFilter(event: Event): void {
    this.overdueOnly.set(this.searchInput(event) === 'overdue');
    this.currentPage.set(1);
  }

  setPageSize(event: Event): void {
    const value = Number(this.searchInput(event));
    if (this.pageSizeOptions.includes(value as (typeof this.pageSizeOptions)[number])) {
      this.pageSize.set(value as (typeof this.pageSizeOptions)[number]);
      this.currentPage.set(1);
    }
  }

  goToPage(page: number): void {
    this.currentPage.set(Math.max(1, Math.min(this.pageCount(), page)));
  }

  selectQueue(queue: (typeof this.queueOptions)[number]['value']): void {
    this.queueFilter.set(queue);
    this.currentPage.set(1);
    const status = this.statusFilter();
    if (status && !this.queueStatuses().includes(status)) this.statusFilter.set('');
  }

  selectStatusFilter(status: ServiceOrderStatus | ''): void {
    this.statusFilter.set(this.statusFilter() === status ? '' : status);
    this.currentPage.set(1);
  }

  setStatusFilter(event: Event): void {
    this.statusFilter.set((event.target as HTMLSelectElement).value as ServiceOrderStatus | '');
    this.currentPage.set(1);
  }

  clearFilters(): void {
    this.orderSearch.set('');
    this.statusFilter.set('');
    this.queueFilter.set('all');
    this.assigneeFilter.set('');
    this.overdueOnly.set(false);
    this.currentPage.set(1);
    this.filtersOpen.set(false);
  }

  assigneeInitial(order: ServiceOrder): string {
    const name = this.assigneeLabel(order);
    return name === 'Sem responsável' ? '—' : name.trim().charAt(0).toLocaleUpperCase('pt-BR');
  }

  photoCount(order: ServiceOrder): number {
    return Number(!!order.photo_urls?.antes) + Number(!!order.photo_urls?.depois);
  }

  assigneeLabel(order: ServiceOrder): string {
    return order.assigned_to
      ? (this.assigneesById().get(order.assigned_to) ?? 'Responsável indisponível')
      : 'Sem responsável';
  }

  overdue(order: Pick<ServiceOrder, 'completion_due_on' | 'status'>): boolean {
    return isCompletionOverdue(order, this.today());
  }

  reload(): void {
    const companyId = this.auth.activeCompanyId();
    if (companyId) void this.load(companyId);
  }

  private normalize(value: string): string {
    return value
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .trim()
      .toLowerCase();
  }

  searchInput(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  selectedClientName(): string {
    const selectedId = this.form.controls.clientId.value;
    return this.clients().find((client) => client.id === selectedId)?.name ?? 'Cliente';
  }

  clientInitials(name: string): string {
    return name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toLocaleUpperCase('pt-BR'))
      .join('');
  }

  selectPhoto(input: HTMLInputElement, selection: WritableSignal<File | null>): void {
    const photo = input.files?.[0];
    if (photo) selection.set(photo);
    input.value = '';
  }

  formatNumber(number: number): string {
    return String(number).padStart(5, '0');
  }

  orderTotalCents(order: ServiceOrder): number | null {
    if (order.total_cents !== undefined) return order.total_cents;
    const items = order.service_order_items;
    if (!items?.length) return null;
    const cents = items.reduce(
      (sum, item) => sum + Number(item.unit_price_cents) * Number(item.quantity),
      0,
    );
    return Number.isFinite(cents) ? cents : null;
  }

  orderTotalLabel(order: ServiceOrder): string {
    const cents = this.orderTotalCents(order);
    return cents === null ? 'A definir' : this.openingMoney(cents);
  }

  readonly statusLabel = (status: ServiceOrder['status']) => serviceOrderStatusLabels[status];

  formatDate(value: string): string {
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(value));
  }

  async submit(): Promise<void> {
    const companyId = this.auth.activeCompanyId();
    if (
      !companyId ||
      this.form.invalid ||
      this.saving() ||
      this.loading() ||
      !this.canContinueServices()
    ) {
      return;
    }

    const intake = this.form.controls.intake.getRawValue();
    const checks: IntakeChecks = {};
    for (const { key } of intakeItems) {
      const value = intake.checks[key];
      if (value) checks[key] = value;
    }
    const beforePhoto = this.beforePhoto();
    const afterPhoto = this.afterPhoto();
    this.saving.set(true);
    this.error.set(false);
    this.message.set('');

    try {
      const orderId = await this.ordersService.create(
        companyId,
        this.form.controls.clientId.value,
        this.form.controls.problemDescription.value,
        this.form.controls.internalNotes.value,
        {
          deviceId: intake.deviceId || null,
          deviceModel: intake.deviceModel,
          accessories: intake.accessories,
          checks,
          finalReport: intake.finalReport,
          unlockType: this.form.controls.unlockSecret.value
            ? this.form.controls.unlockType.value
            : null,
          unlockSecret: this.form.controls.unlockSecret.value || null,
        },
        {
          items: this.openingItems(),
          receivedBy: this.receivedBy(),
          assignedTo: this.assignedTo(),
          initialPaymentCents: this.openingPaymentEnabled()
            ? Math.round(Number(this.openingPaymentAmount()) * 100)
            : 0,
          initialPaymentMethod: this.openingPaymentEnabled() ? this.openingPaymentMethod() : null,
        },
      );
      try {
        await this.ordersService.uploadPhotos(companyId, orderId, beforePhoto, afterPhoto);
        this.message.set('Ordem de serviço criada com sucesso.');
      } catch {
        this.error.set(true);
        this.message.set('A ordem de serviço foi criada, mas houve falha no envio das fotos.');
      }
      if (this.auth.activeCompanyId() !== companyId) return;
      this.form.reset({ clientId: '', problemDescription: '', internalNotes: '' });
      this.orderDetailsStep.set(false);
      this.resetOpeningDetails();
      this.resetOrderDialog();
      this.clientSearch.set('');
      this.beforePhoto.set(null);
      this.afterPhoto.set(null);
      this.orderDialog().nativeElement.close();
      await this.load(companyId);
    } catch (error) {
      this.error.set(true);
      this.message.set(error instanceof Error ? error.message : 'Não foi possível criar a OS.');
    } finally {
      this.saving.set(false);
    }
  }

  private async load(companyId: string): Promise<void> {
    const version = ++this.loadVersion;
    this.loading.set(true);
    this.loadError.set('');
    try {
      const [clients, orders, assignees] = await Promise.all([
        this.clientsService.list(companyId),
        this.ordersService.list(companyId),
        this.ordersService.listAssignees(companyId),
      ]);
      if (this.loadVersion !== version || this.auth.activeCompanyId() !== companyId) return;
      this.clients.set(clients);
      this.orders.set(orders);
      this.assignees.set(assignees);
      if (
        !['', 'unassigned'].includes(this.assigneeFilter()) &&
        !this.assigneesById().has(this.assigneeFilter())
      ) {
        this.assigneeFilter.set('');
      }

      const preselectedClientId = this.route.snapshot.queryParamMap.get('cliente');
      if (preselectedClientId && !this.preselectedClientHandled) {
        const preselected = clients.find((item) => item.id === preselectedClientId);
        if (preselected) {
          this.preselectedClientHandled = true;
          this.selectClient(preselected);
          this.openOrderDialog();
        }
      }
    } catch (error) {
      if (this.loadVersion === version && this.auth.activeCompanyId() === companyId) {
        this.loadError.set(
          error instanceof Error ? error.message : 'Não foi possível carregar os dados.',
        );
      }
    } finally {
      if (this.loadVersion === version && this.auth.activeCompanyId() === companyId)
        this.loading.set(false);
    }
  }
}
