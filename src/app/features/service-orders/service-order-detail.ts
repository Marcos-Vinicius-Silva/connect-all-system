import { quoteMoney, quoteStates } from '../../core/services/order-quotes';
import { DOCUMENT, Location } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { orderLabelQr } from '../../core/utils/order-label-qr';
import { Auth } from '../../core/services/auth';
import { Clients, type PersonType } from '../../core/services/clients';
import {
  ServiceOrders,
  intakeItems,
  serviceOrderStatusLabels,
  type OrderAssignee,
  type OrderIntakeMember,
  type ServiceOrder,
  type ServiceOrderDetails,
  type ServiceOrderStatus,
  type ServiceOrderWorkflowStatus,
  serviceOrderWorkflowStatuses,
} from '../../core/services/service-orders';
import { formatCompletionDate } from '../../core/utils/order-completion';
import { whatsappUrl } from '../../core/utils/whatsapp';
import { AlertBanner, type AlertMessage } from '../../shared/alert-banner';
import { DialogAlerts } from '../../shared/alert-stack';
import { OrderAcceptancesPanel } from '../acceptances/order-acceptances-panel';
import {
  PaymentReceiptDialog,
  type PaymentReceiptOrderContext,
} from '../payments/payment-receipt-dialog';
import {
  OrderPayments,
  type ConfirmPaymentReceiptResult,
  type OrderPaymentsSnapshot,
} from '../../core/services/order-payments';
import { OrderQuotePanel } from '../quotes/order-quote-panel';
import { OrderStockPanel } from '../stock/order-stock-panel';
import { OrderWarranty } from '../warranties/order-warranty';
import { WarrantyReturnsPanel } from '../warranties/warranty-returns-panel';
import { OrderTrackingPanel } from './order-tracking-panel';

@Component({
  imports: [
    AlertBanner,
    DialogAlerts,
    ReactiveFormsModule,
    RouterLink,
    OrderWarranty,
    OrderTrackingPanel,
    OrderQuotePanel,
    OrderStockPanel,
    PaymentReceiptDialog,
    OrderAcceptancesPanel,
    WarrantyReturnsPanel,
  ],
  host: {
    '(window:afterprint)': 'resetPrintMode()',
    '(document:pointerdown)': 'closeStatusMenuOnOutside($event)',
  },
  styleUrl: './service-order-detail.scss',
  template: `
    <div class="detail-screen ui-page">
      <a class="ui-back-link" routerLink="/ordens" [state]="returnState">
        <i class="bi bi-arrow-left" aria-hidden="true"></i>
        Voltar para ordens de serviço
      </a>
      @if (feedback(); as message) {
        <app-alert-banner [message]="message.text" [tone]="message.tone" />
      }
      @if (loading()) {
        <p role="status" class="muted">Carregando ordem de serviço.</p>
      } @else if (details(); as detail) {
        <header class="card order-overview" [attr.data-status]="detail.order.status">
          <div class="overview-top">
            <div>
              <p class="ui-eyebrow">ORDEM DE SERVIÇO</p>
              <h1>OS {{ formatNumber(detail.order.number) }}</h1>
            </div>
            <div class="detail-status-picker" [class.status-menu-open]="statusMenuOpen()">
              <button
                type="button"
                class="status-action"
                [attr.data-status]="detail.order.status"
                [disabled]="!canAccessStatusControl() || saving()"
                [attr.aria-expanded]="statusMenuOpen()"
                aria-haspopup="menu"
                aria-label="Alterar status da OS"
                (click)="toggleStatusMenu()"
              >
                <i [class]="'bi ' + statusIcon(detail.order.status)" aria-hidden="true"></i>
                <span class="status-action-label">{{ statusLabels[detail.order.status] }}</span>
                <i class="bi bi-chevron-down" aria-hidden="true"></i>
              </button>
              @if (statusMenuOpen()) {
                <div class="status-menu detail-status-menu" role="menu" aria-label="Status da ordem de serviço">
                  @if (cancelMode()) {
                    <div class="status-cancel-form">
                      <label for="status-notes">Motivo do cancelamento</label>
                      <textarea id="status-notes" [value]="form.controls.observations.value" rows="3" maxlength="2000" (input)="form.controls.observations.setValue(searchInput($event))"></textarea>
                      <button type="button" class="status-cancel-confirm" [disabled]="!form.controls.observations.value.trim() || saving()" (click)="confirmCancellation()">
                        {{ saving() ? 'Salvando…' : 'Confirmar cancelamento' }}
                      </button>
                    </div>
                  } @else if (deleteMode()) {
                    <div class="status-cancel-form">
                      <label>Excluir OS #{{ formatNumber(detail.order.number) }} de forma definitiva? Esta ação apaga pagamentos, histórico e anexos.</label>
                      <button type="button" class="status-cancel-confirm ui-btn-danger" [disabled]="saving()" (click)="confirmPermanentDeletion()">
                        {{ saving() ? 'Excluindo…' : 'Confirmar exclusão permanente' }}
                      </button>
                    </div>
                  } @else {
                    @for (status of workflowStatuses; track status) {
                      <button
                        type="button"
                        role="menuitemradio"
                        class="status-menu-option"
                        [class.status-menu-current]="status === detail.order.status"
                        [attr.aria-checked]="status === detail.order.status"
                        [disabled]="status === detail.order.status || saving() || !canSelectWorkflowStatus(status)"
                        [attr.title]="status === 'pago' && !canSelectWorkflowStatus(status) ? paidStatusDisabledReason() : !canSelectWorkflowStatus(status) ? 'Seu perfil não pode alterar para este status.' : null"
                        (click)="selectDetailStatus(status)"
                      >
                        <i [class]="'bi ' + statusIcon(status)" aria-hidden="true"></i>
                        <span>{{ statusLabels[status] }}</span>
                        @if (status === detail.order.status) { <i class="bi bi-check2" aria-hidden="true"></i> }
                      </button>
                    }
                    @if (canCancelOrder()) {
                      <button type="button" class="status-menu-action" role="menuitem" (click)="startCancellation()">
                        <i class="bi bi-x-circle" aria-hidden="true"></i><span>Cancelar OS</span>
                      </button>
                    }
                    @if (auth.isPlatformAdmin()) {
                      <button type="button" class="status-menu-action" role="menuitem" (click)="startPermanentDeletion()">
                        <i class="bi bi-trash3" aria-hidden="true"></i><span>Excluir OS permanentemente</span>
                      </button>
                    }
                  }
                </div>
              }
            </div>
          </div>
          <dl class="overview-fields">
            <div>
              <dt>Aparelho</dt>
              <dd>{{ detail.order.device_model || 'Não informado' }}</dd>
            </div>
            <div>
              <dt>Cliente</dt>
              <dd class="overview-client-value">
                {{ detail.order.clients?.name ?? 'Cliente indisponível' }}
                @if (canEditOrderClient() && detail.order.clients; as customer) {
                  <button type="button" class="overview-client-edit" [attr.aria-label]="'Editar cliente ' + customer.name" title="Editar cliente" (click)="openClientEditor(customer)">
                    <i class="bi bi-pencil" aria-hidden="true"></i>
                  </button>
                }
              </dd>
            </div>
            <div>
              <dt>Técnico</dt>
              <dd>{{ assigneeName() }}</dd>
            </div>
            <div>
              <dt>Prazo</dt>
              <dd>
                {{
                  detail.order.completion_due_on
                    ? formatDue(detail.order.completion_due_on)
                    : 'Sem previsão'
                }}
              </dd>
            </div>
            @if (canViewPayments()) {
              <div>
                <dt>Saldo</dt>
                <dd>{{ paymentBalance() }}</dd>
              </div>
            }
          </dl>
          <p class="muted overview-opened">Aberta em {{ formatDate(detail.order.created_at) }}</p>
          @if (canViewUnlockCredential()) {
            <section class="unlock-credential-card" aria-labelledby="unlock-credential-title">
              <h2 id="unlock-credential-title">Segurança do dispositivo</h2>
              @if (unlockCredential(); as credential) {
                <p><strong>{{ credential.credential_type === 'pattern' ? 'Desenho de desbloqueio' : 'Senha do aparelho' }}</strong></p>
                <code>{{ credential.credential_secret }}</code>
                <button type="button" class="detail-action" (click)="unlockCredential.set(null)">Ocultar credencial</button>
              } @else if (unlockNotFound()) {
                <p>Esta OS não possui uma credencial de desbloqueio.</p>
              } @else {
                <p>A senha só será exibida após você solicitar.</p>
                <button type="button" class="detail-action" [disabled]="unlockLoading() || orderClosed()" (click)="revealUnlockCredential()">{{ unlockLoading() ? 'Consultando…' : 'Consultar credencial' }}</button>
              }
              @if (unlockError()) { <p role="alert">{{ unlockError() }}</p> }
            </section>
          }
        </header>
        <nav class="ui-segmented section-nav" aria-label="Seções da OS">
          @for (item of sections; track item) {
            <button
              type="button"
              [attr.aria-pressed]="section() === item"
              (click)="openSection(item)"
            >
              {{ sectionLabels[item] }}
            </button>
          }
        </nav>
        <section
          class="detail-section"
          [hidden]="section() !== 'resumo'"
          aria-labelledby="detail-resumo"
        >
          <h2 id="detail-resumo" tabindex="-1">{{ sectionLabels.resumo }}</h2>
          <section class="card repair-summary" aria-labelledby="repair-summary-title">
            <h2 id="repair-summary-title">Resumo do reparo</h2>
            <div class="repair-summary-grid">
              <div>
                <h3>Próxima ação</h3>
                <p>{{ nextAction() }}</p>
                @if (primaryAction(); as action) {
                  <button
                    type="button"
                    class="detail-action primary-action"
                    (click)="runPrimaryAction(action)"
                  >
                    {{ action.label }}
                  </button>
                }
              </div>
              <div>
                <h3>Aprovação do orçamento</h3>
                @if (quotePanel(); as panel) {
                  @if (panel.loading()) {
                    <p role="status">Consultando orçamento.</p>
                  } @else if (panel.failed()) {
                    <p>Resultado indisponível.</p>
                    <button type="button" class="detail-action" (click)="panel.load()">
                      Tentar novamente
                    </button>
                  } @else if (latestQuote(); as quote) {
                    <p>
                      <strong>{{ panel.stateLabel(quote) }}</strong> · Versão {{ quote.revision }}
                    </p>
                    @if (quote.answered_at) {
                      <p class="muted">Resposta em {{ formatDate(quote.answered_at) }}</p>
                    }
                    @if (quote.state === 'approved' && quote.approved_total !== null) {
                      <p>
                        Total aprovado <strong>{{ formatQuoteMoney(quote.approved_total) }}</strong>
                      </p>
                      @for (item of quote.items; track $index; let index = $index) {
                        @if (item.similar_cents !== null) {
                          <p>
                            {{ item.description }} ·
                            {{ quote.similar_items?.includes(index) ? 'Similar' : 'Original' }}
                          </p>
                        }
                      }
                    }
                    @if (panel.stateLabel(quote) === pendingQuoteLabel) {
                      <button type="button" class="detail-action" (click)="panel.load()">
                        Atualizar aprovação
                      </button>
                    }
                  } @else {
                    <p>Nenhum orçamento publicado.</p>
                  }
                  <button
                    type="button"
                    class="detail-action"
                    (click)="openSection('reparo', 'order-quote-title')"
                  >
                    Ver orçamento
                  </button>
                }
              </div>
            </div>
          </section>
          <div class="detail-actions">
            @if (canViewPayments() && detail.order.status !== 'cancelada') {
              <button
                type="button"
                class="detail-action money-action"
                [disabled]="saving() || !canOpenPaidReceiptFlow()"
                (click)="openDetailReceiptDialog('payment')"
              >
                <i class="bi bi-wallet2" aria-hidden="true"></i> Confirmar recebimento
              </button>
            }
            @if (detail.order.status === 'pago' || detail.order.status === 'entregue') {
              <button
                type="button"
                class="detail-action"
                [disabled]="saving()"
                (click)="openDetailReceiptDialog('warranty')"
              >
                <i class="bi bi-shield-check" aria-hidden="true"></i> Imprimir garantia
              </button>
            }
            <button type="button" class="detail-action" (click)="print()">
              <i class="bi bi-printer" aria-hidden="true"></i> Imprimir comprovante
            </button>
            <button type="button" class="detail-action" (click)="print('label')">
              <i class="bi bi-tag" aria-hidden="true"></i> Imprimir etiqueta
            </button>
            @if (auth.isPlatformAdmin()) {
              @if (!detailDeleteConfirm()) {
                <button
                  type="button"
                  class="detail-action ui-btn-danger"
                  [disabled]="saving()"
                  (click)="detailDeleteConfirm.set(true)"
                >
                  <i class="bi bi-trash3" aria-hidden="true"></i> Excluir OS permanentemente
                </button>
              } @else {
                <button
                  type="button"
                  class="detail-action ui-btn-danger"
                  [disabled]="saving()"
                  (click)="confirmPermanentDeletion()"
                >
                  <i class="bi bi-exclamation-triangle" aria-hidden="true"></i>
                  {{ saving() ? 'Excluindo…' : 'Confirmar exclusão definitiva' }}
                </button>
                <button
                  type="button"
                  class="detail-action"
                  [disabled]="saving()"
                  (click)="detailDeleteConfirm.set(false)"
                >
                  Manter OS
                </button>
              }
            }
          </div>
          @if (localLabelUrl()) {
            <p class="muted">
              Para ler a etiqueta no celular, imprima pela versão publicada ou por um endereço
              acessível no aparelho.
            </p>
          }
        </section>
        <section
          class="detail-section"
          [hidden]="section() !== 'reparo'"
          aria-labelledby="detail-reparo"
        >
          <h2 id="detail-reparo" tabindex="-1">{{ sectionLabels.reparo }}</h2>
          <section class="card" aria-labelledby="order-data">
            <h2 id="order-data">Dados do atendimento</h2>
            @if (detail.order.service_order_items?.length) {
              <h3>Serviços e peças</h3>
              <ul class="order-item-details">@for (item of detail.order.service_order_items; track item.id) {<li><span><strong>{{ item.description }}</strong> · {{ item.quantity }} un.@if (item.supplier) {<small>Fornecedor: {{ item.supplier }}</small>}</span><strong>{{ formatMoney(item.unit_price_cents * item.quantity) }}</strong></li>}</ul>
            }
            @if (detail.order.received_by) { <p><strong>Recebido por</strong> {{ receivedByName() }}</p> }
            @if (detail.order.device_model; as model) {
              <p><strong>Aparelho</strong> {{ model }}</p>
            }
            @if (detail.order.received_accessories; as accessories) {
              <p><strong>Acessórios recebidos</strong> {{ accessories }}</p>
            }
            @if (intakeResults().length) {
              <h3>Conferência na entrada</h3>
              <ul>
                @for (result of intakeResults(); track result.label) {
                  <li>{{ result.label }} · {{ result.outcome }}</li>
                }
              </ul>
            }
            <h3>Problema informado</h3>
            <p class="notes">{{ detail.order.problem_description }}</p>
            @if (detail.order.final_report) {
              <h3>Laudo final</h3>
              <p class="notes">{{ detail.order.final_report }}</p>
            }
            @if (canEditFinalReport()) {
              <form class="final-report-form" [formGroup]="finalReportForm" (ngSubmit)="saveFinalReport()">
                <label for="edit-final-report">{{ detail.order.final_report ? 'Editar laudo final' : 'Laudo final' }}</label>
                <textarea id="edit-final-report" rows="4" maxlength="10000" formControlName="report" placeholder="Conclusão da análise técnica"></textarea>
                <span class="muted">Pode ser atualizado depois nesta OS.</span>
                <button type="submit" class="detail-action" [disabled]="saving() || finalReportForm.invalid || finalReportForm.pristine">Salvar laudo</button>
              </form>
            }
            @if (detail.order.internal_notes; as notes) {
              <h3>Observações internas</h3>
              <p class="notes">{{ notes }}</p>
            }
            @if (detail.order.photo_urls.antes; as before) {
              <p><a [href]="before" target="_blank" rel="noopener">Ver foto de antes</a></p>
            }
            @if (detail.order.photo_urls.depois; as after) {
              <p><a [href]="after" target="_blank" rel="noopener">Ver foto de depois</a></p>
            }
          </section>
          <section class="card" aria-labelledby="order-assignment">
            <h2 id="order-assignment">Responsável e prazo</h2>
            @if (canManage() && !orderClosed()) {
              <form
                class="assignment-form"
                [formGroup]="assignmentForm"
                (ngSubmit)="saveAssignment()"
              >
                <label for="order-assignee">Técnico responsável</label>
                <select id="order-assignee" formControlName="assignee">
                  <option value="">Sem responsável</option>
                  @for (person of assignees(); track person.user_id) {
                    @if (person.assignable || person.user_id === detail.order.assigned_to) {
                      <option [value]="person.user_id" [disabled]="!person.assignable">
                        {{ person.display_name }}{{ person.assignable ? '' : ' (indisponível)' }}
                      </option>
                    }
                  }
                </select>
                <label for="order-completion">Previsão de conclusão</label>
                <input id="order-completion" type="date" formControlName="dueOn" max="9999-12-31" />
                <button
                  type="submit"
                  [disabled]="assignmentForm.pristine || assignmentForm.invalid || saving()"
                >
                  {{ saving() ? 'Salvando.' : 'Salvar responsável e prazo' }}
                </button>
              </form>
            } @else {
              <p><strong>Técnico responsável</strong> {{ assigneeName() }}</p>
              <p>
                <strong>Previsão de conclusão</strong>
                @if (detail.order.completion_due_on; as due) {
                  <time [attr.datetime]="due">{{ formatDue(due) }}</time>
                } @else {
                  Sem previsão
                }
              </p>
            }
          </section>
          @if (auth.activeCompanyId(); as company) {
            <app-order-quote
              [company]="company"
              [order]="detail.order.id"
              [phone]="detail.order.clients?.phone ?? null"
              [closed]="orderClosed()"
              [editable]="canPublishQuote() && !orderClosed()"
            />
            <app-order-stock
              [company]="company"
              [order]="detail.order.id"
              [closed]="orderClosed()"
              [canReserve]="auth.canReserveStock()"
              [canReverse]="auth.canManageStock()"
            />
          }
        </section>
        <section
          class="detail-section"
          [hidden]="section() !== 'cliente'"
          aria-labelledby="detail-cliente"
        >
          <h2 id="detail-cliente" tabindex="-1">{{ sectionLabels.cliente }}</h2>
          <div class="card">
            <p>
              <strong>Cliente</strong> {{ detail.order.clients?.name ?? 'Cliente indisponível' }}
            </p>
            @if (canEditOrderClient()) {
              <button type="button" class="detail-action" (click)="openClientEditor(detail.order.clients!)">
                <i class="bi bi-pencil" aria-hidden="true"></i> Editar dados do cliente
              </button>
            }
            @if (detail.order.clients?.phone; as phone) {
              <p><strong>Telefone</strong> {{ phone }}</p>
            }
            @if (contactUrl(); as url) {
              <a class="detail-action" [href]="url" target="_blank" rel="noopener noreferrer">
                <i class="bi bi-whatsapp" aria-hidden="true"></i> WhatsApp do cliente
              </a>
            }
          </div>
          @if (auth.activeCompanyId(); as company) {
            <app-order-acceptances
              [company]="company"
              [order]="detail.order.id"
              [status]="detail.order.status"
              [phone]="detail.order.clients?.phone ?? null"
            />
            <app-order-tracking
              [company]="company"
              [order]="detail.order.id"
              [phone]="detail.order.clients?.phone ?? null"
              [editable]="!orderClosed()"
            />
            @if (detail.order.status === 'entregue' || detail.order.status === 'pago') {
              <app-order-warranty
                [company]="company"
                [order]="detail.order.id"
                [phone]="detail.order.clients?.phone ?? null"
              />
            }
            <app-warranty-returns
              [company]="company"
              [order]="detail.order.id"
              [status]="detail.order.status"
              [navigationState]="returnState"
            />
          }
        </section>
        <section
          class="detail-section"
          [hidden]="section() !== 'historico'"
          aria-labelledby="detail-historico"
        >
          <h2 id="detail-historico" tabindex="-1">{{ sectionLabels.historico }}</h2>
          <section class="card" aria-labelledby="order-activity">
            <h2 id="order-activity">Histórico de atividades</h2>
            @if (!detail.activity.length) {
              <p>Nenhuma atividade registrada ainda.</p>
            } @else {
              <ol>
                @for (activity of detail.activity; track activity.id) {
                  <li>
                    <strong>{{ activity.action }}</strong>
                    <span class="actor">{{ activity.actor_name }}</span>
                    <time [attr.datetime]="activity.occurred_at">{{ formatDate(activity.occurred_at) }}</time>
                  </li>
                }
              </ol>
            }
          </section>
          <section class="card" aria-labelledby="order-history">
            <h2 id="order-history">Histórico de status</h2>
            @if (!detail.history.length) {
              <p>Nenhuma movimentação registrada.</p>
            } @else {
              <ol>
                @for (entry of detail.history; track entry.id) {
                  <li>
                    <strong>
                      @if (entry.previous_status; as previous) {
                        {{ statusLabels[previous] }} →
                      }
                      {{ statusLabels[entry.new_status] }}
                    </strong>
                    <time [attr.datetime]="entry.changed_at">{{
                      formatDate(entry.changed_at)
                    }}</time>
                    <span class="actor">Consulte o nome do responsável no histórico de atividades acima.</span>
                    @if (entry.observations; as notes) {
                      <p class="notes">{{ notes }}</p>
                    }
                  </li>
                }
              </ol>
            }
          </section>
        </section>
      }
    </div>
    @if (details(); as detail) {
      <dialog appDialogAlerts #clientEditDialog class="form-dialog client-edit-dialog" aria-labelledby="client-edit-title" (cancel)="clientEditSaving() && $event.preventDefault()" (close)="resetClientEditForm()">
        @if (detail.order.clients; as customer) {
          <form class="client-edit-form card" [formGroup]="clientEditForm" (ngSubmit)="saveOrderClient(customer)">
            <div class="form-heading">
              <h2 id="client-edit-title">Editar cliente</h2>
              <button type="button" class="icon-button" aria-label="Fechar edição do cliente" [disabled]="clientEditSaving()" (click)="clientEditDialog.close()"><i class="bi bi-x-lg" aria-hidden="true"></i></button>
            </div>
            <label for="detail-client-name">Nome</label>
            <input id="detail-client-name" type="text" formControlName="name" autocomplete="name" />
            <label for="detail-client-phone">Telefone</label>
            <input id="detail-client-phone" type="tel" formControlName="phone" autocomplete="tel" />
            <label for="detail-client-type">Tipo de pessoa</label>
            <select id="detail-client-type" formControlName="personType" (change)="clientEditForm.controls.document.setValue('')">
              <option value="fisica">Pessoa física</option>
              <option value="juridica">Pessoa jurídica</option>
            </select>
            <label for="detail-client-document">{{ clientEditForm.controls.personType.value === 'fisica' ? 'CPF' : 'CNPJ' }}</label>
            <input id="detail-client-document" type="text" inputmode="numeric" formControlName="document" />
            <label for="detail-client-email">E-mail</label>
            <input id="detail-client-email" type="email" formControlName="email" autocomplete="email" />
            @if (clientEditError()) { <p role="alert">{{ clientEditError() }}</p> }
            <button class="detail-action" type="submit" [disabled]="clientEditForm.invalid || clientEditSaving()">{{ clientEditSaving() ? 'Salvando…' : 'Salvar alterações' }}</button>
          </form>
        }
      </dialog>
      @if (auth.activeCompanyId(); as company) {
        <app-payment-receipt-dialog
          [company]="company"
          [order]="detailOrderContext()"
          [open]="paymentReceiptOpen()"
          [canManage]="canManage()"
          [requireSettlement]="true"
          [initialView]="receiptDialogInitialView()"
          (closed)="paymentReceiptOpen.set(false)"
          (confirmed)="onDetailReceiptConfirmed($event)"
        />
      }
    }
    @if (details(); as detail) {
      <article class="service-order-label" aria-label="Etiqueta de bancada">
        <p>{{ companyName() }}</p>
        <strong>OS {{ formatNumber(detail.order.number) }}</strong>
        @if (detail.order.device_model; as model) {
          <p>{{ model }}</p>
        }
        @if (labelQr(); as qr) {
          <svg
            class="label-qr"
            [attr.viewBox]="qr.viewBox"
            role="img"
            aria-label="QR code para abrir a ordem de serviço com login"
            shape-rendering="crispEdges"
          >
            <rect width="100%" height="100%" fill="#fff" />
            <path [attr.d]="qr.path" fill="#000" />
          </svg>
          <p>Escaneie para abrir a OS</p>
        }
      </article>
      <article class="service-order-receipt" aria-labelledby="receipt-title">
        <header>
          <p>{{ companyName() }}</p>
          <h1 id="receipt-title">Comprovante da OS {{ formatNumber(detail.order.number) }}</h1>
        </header>
        <dl>
          <dt>Cliente</dt>
          <dd>{{ detail.order.clients?.name ?? 'Cliente indisponível' }}</dd>
          @if (detail.order.device_model; as model) {
            <dt>Aparelho</dt>
            <dd>{{ model }}</dd>
          }
          @if (detail.order.received_accessories; as accessories) {
            <dt>Acessórios recebidos</dt>
            <dd>{{ accessories }}</dd>
          }
          <dt>Data de abertura</dt>
          <dd>{{ formatDate(detail.order.created_at) }}</dd>
          <dt>Status atual</dt>
          <dd>{{ statusLabels[detail.order.status] }}</dd>
        </dl>
        <h2>Problema informado</h2>
        <p class="notes">{{ detail.order.problem_description }}</p>
      </article>
    }
  `,
})
export class ServiceOrderDetail {
  readonly auth = inject(Auth);
  private readonly document = inject(DOCUMENT);
  private readonly location = inject(Location);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly orders = inject(ServiceOrders);
  private readonly payments = inject(OrderPayments);
  private readonly clients = inject(Clients);
  private readonly router = inject(Router);
  private readonly params = toSignal(inject(ActivatedRoute).paramMap);
  private readonly orderId = computed(() => this.params()?.get('id'));
  private loadVersion = 0;

  readonly returnState = {
    orderQueue: (
      (this.router.currentNavigation()?.extras.state ?? this.location.getState()) as {
        orderQueue?: unknown;
      } | null
    )?.orderQueue,
  };
  readonly companyName = computed(() => this.auth.activeMembership()?.companyName ?? '');
  readonly details = signal<ServiceOrderDetails | null>(null);
  readonly unlockCredential = signal<{ credential_type: 'password' | 'pattern'; credential_secret: string } | null>(null);
  readonly unlockLoading = signal(false);
  readonly unlockError = signal('');
  readonly unlockNotFound = signal(false);
  private readonly labelUrl = computed(() => {
    const order = this.details()?.order;
    const company = this.auth.activeCompanyId();
    if (!order || !company) return null;
    const path = this.location.prepareExternalUrl(`/ordens/${order.id}?loja=${company}`);
    return new URL(path, this.document.baseURI);
  });
  readonly localLabelUrl = computed(() => {
    const url = this.labelUrl();
    return !!url && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  });
  readonly labelQr = computed(() => {
    const url = this.labelUrl();
    return url ? orderLabelQr(url.href) : null;
  });
  readonly assignees = signal<OrderAssignee[]>([]);
  readonly intakeMembers = signal<OrderIntakeMember[]>([]);
  readonly feedback = signal<AlertMessage | null>(null);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly clientEditSaving = signal(false);
  readonly clientEditError = signal('');
  private readonly clientEditDialog = viewChild.required<ElementRef<HTMLDialogElement>>('clientEditDialog');
  readonly statusLabels = serviceOrderStatusLabels;
  readonly formatDue = formatCompletionDate;
  readonly orderClosed = computed(() => {
    const status = this.details()?.order.status;
    return status === 'entregue' || status === 'cancelada';
  });
  private readonly role = computed(() => this.auth.activeMembership()?.role);
  readonly canViewUnlockCredential = computed(() => {
    const order = this.details()?.order;
    const role = this.role();
    return !!order && (role === 'owner' || role === 'admin' || (role === 'manager' && (order.created_by === this.auth.user()?.id || order.assigned_to === this.auth.user()?.id)));
  });
  readonly canManage = computed(() => this.role() === 'owner' || this.role() === 'admin');
  readonly canEditFinalReport = computed(
    () => this.role() === 'owner' || this.role() === 'admin' || this.role() === 'manager',
  );
  readonly canPublishQuote = computed(() => this.canManage() || this.role() === 'manager');
  readonly canViewPayments = computed(() => this.canManage() || this.role() === 'employee');
  canAccessStatusControl(): boolean {
    return (
      ['owner', 'admin', 'manager', 'employee'].includes(this.role() ?? '') ||
      this.auth.isPlatformAdmin()
    );
  }
  canSelectWorkflowStatus(status: string): boolean {
    if (!this.workflowStatuses.includes(status as ServiceOrderWorkflowStatus)) return false;
    const role = this.role();
    if (role === 'owner' || role === 'admin') {
      return status !== 'pago' || this.canOpenPaidReceiptFlow();
    }
    if (role === 'manager') return status !== 'pago';
    return role === 'employee' && status === 'pago' && this.canOpenPaidReceiptFlow();
  }
  paidStatusDisabledReason(): string {
    if (this.details()?.order.status === 'cancelada') {
      return 'Reabra a OS antes de registrar recebimentos ou marcar como paga.';
    }
    if (this.latestQuote()?.state === 'pending') {
      return 'Responda ou encerre o orçamento pendente antes de marcar a OS como paga.';
    }
    if (this.role() === 'employee') {
      return 'Aguarde proprietário ou administrador definir o total da OS.';
    }
    return 'Aguarde o carregamento do orçamento para confirmar o recebimento.';
  }
  canCancelOrder(): boolean {
    const status = this.details()?.order.status;
    return this.canManage() && status !== 'entregue' && status !== 'cancelada';
  }
  canDeliverOrder(): boolean {
    const order = this.details()?.order;
    return !!order && (this.canManage() || this.role() === 'employee') && (order.status === 'pronta' || order.status === 'pago');
  }
  canOpenPaidReceiptFlow(): boolean {
    if (this.details()?.order.status === 'cancelada') return false;
    const quotes = this.quotePanel();
    if (!quotes || quotes.loading() || quotes.failed()) return false;
    if (this.latestQuote()?.state === 'pending') return false;
    if (this.role() === 'employee') {
      const snapshot = this.paymentSnapshot();
      return !!snapshot && snapshot.total !== null;
    }
    return true;
  }
  readonly assigneeName = computed(() => {
    const id = this.details()?.order.assigned_to;
    return id
      ? (this.assignees().find((person) => person.user_id === id)?.display_name ??
          'Responsável indisponível')
      : 'Sem responsável';
  });
  readonly receivedByName = computed(() => {
    const id = this.details()?.order.received_by;
    return id ? (this.intakeMembers().find((member) => member.user_id === id)?.display_name ?? 'Pessoa indisponível') : 'Não informado';
  });
  readonly contactUrl = computed(() => {
    const order = this.details()?.order;
    if (!order?.clients?.phone) return null;
    const number = this.formatNumber(order.number);
    const update =
      order.status === 'pronta'
        ? `A ordem de serviço ${number} está pronta para retirada.`
        : `O status da ordem de serviço ${number} é: ${this.statusLabels[order.status]}.`;
    return whatsappUrl(
      order.clients.phone,
      `Olá! Aqui é da assistência ${this.companyName()}. ${update}`,
    );
  });
  readonly intakeResults = computed(() => {
    const checks = this.details()?.order.intake_checks;
    if (!checks || !Object.keys(checks).length) return [];
    return intakeItems.map(({ key, label }) => ({
      label,
      outcome:
        checks[key] === 'ok'
          ? 'Funcionando'
          : checks[key] === 'fault'
            ? 'Com falha'
            : 'Não testado',
    }));
  });
  readonly workflowStatuses = serviceOrderWorkflowStatuses;
  readonly cancelMode = signal(false);
  readonly deleteMode = signal(false);
  readonly detailDeleteConfirm = signal(false);
  readonly statusMenuOpen = signal(false);
  readonly paymentReceiptOpen = signal(false);
  readonly receiptDialogInitialView = signal<'payment' | 'warranty'>('payment');
  readonly paymentSnapshot = signal<OrderPaymentsSnapshot | null>(null);
  readonly paymentsLoading = signal(false);
  readonly detailOrderContext = computed<PaymentReceiptOrderContext | null>(() => {
    const order = this.details()?.order;
    if (!order) return null;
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
  });
  readonly sectionLabels = {
    resumo: 'Resumo',
    reparo: 'Reparo',
    cliente: 'Cliente',
    historico: 'Histórico',
  } as const;
  readonly sections = ['resumo', 'reparo', 'cliente', 'historico'] as const;
  readonly section = signal<(typeof this.sections)[number]>('resumo');
  readonly paymentBalance = computed(() => {
    if (this.paymentsLoading()) return 'Consultando';
    const snapshot = this.paymentSnapshot();
    if (!snapshot) return 'Indisponível';
    if (snapshot.total === null) return 'A definir';
    return this.formatQuoteMoney(Math.max(0, snapshot.total - snapshot.received));
  });
  readonly quotePanel = viewChild(OrderQuotePanel);
  readonly latestQuote = computed(() => this.quotePanel()?.quotes()[0]);
  readonly formatQuoteMoney = quoteMoney;
  readonly pendingQuoteLabel = quoteStates.pending;

  readonly nextAction = computed(() => {
    const status = this.details()?.order.status;
    if (status === 'entregue') return 'Atendimento entregue. Consulte a garantia, se necessário.';
    if (status === 'cancelada') return 'Atendimento encerrado por cancelamento.';
    if (status === 'pronta') return 'Combine a retirada e registre a entrega do aparelho.';
    if (status === 'pago') return 'Pagamento confirmado. Combine a retirada e registre a entrega do aparelho.';
    if (status === 'em_reparo')
      return 'Conclua o reparo e, após os testes, marque a OS como concluída.';
    if (status === 'aberta') return 'Inicie o diagnóstico do aparelho.';

    const panel = this.quotePanel();
    if (!panel || panel.loading()) return 'Aguarde a consulta do orçamento.';
    if (panel.failed()) return 'Atualize o orçamento para conferir a resposta do cliente.';
    switch (this.latestQuote()?.state) {
      case 'pending':
        return 'Aguarde a resposta do cliente. Compartilhe o link se ainda não enviou.';
      case 'approved':
        return 'Confira as peças aprovadas e avance a OS para reparo.';
      case 'declined':
        return 'Alinhe com o cliente se há uma alternativa de reparo antes de publicar uma revisão.';
      default:
        return this.canPublishQuote()
          ? 'Conclua o diagnóstico e monte o orçamento para o cliente.'
          : 'Acompanhe a publicação do orçamento pela equipe responsável.';
    }
  });

  readonly primaryAction = computed(() => {
    const status = this.details()?.order.status;
    if ((status === 'pronta' || status === 'pago') && this.canDeliverOrder())
      return { label: 'Registrar retirada', status: 'entregue' } as const;
    if (status === 'em_reparo')
      return { label: 'Concluir reparo', status: 'pronta' } as const;
    if (status !== 'em_diagnostico' && status !== 'aguardando_aprovacao' && status !== 'aberta') return null;
    const panel = this.quotePanel();
    if (!panel || panel.loading() || panel.failed()) return null;
    const state = this.latestQuote()?.state;
    if (state === 'approved')
      return { label: 'Iniciar reparo', status: 'em_reparo' } as const;
    if (!state && this.canPublishQuote()) return { label: 'Montar orçamento' } as const;
    return null;
  });

  runPrimaryAction(action: { label: string; status?: ServiceOrderStatus }): void {
    if (action.status) {
      if (action.status === 'entregue') {
        void this.changeOrderStatus('entregue', '');
        return;
      }
      this.form.controls.status.setValue(action.status);
      this.openSection('reparo', 'next-status');
    } else {
      this.openSection('reparo', 'order-quote-title');
    }
  }

  toggleStatusMenu(): void {
    if (!this.canAccessStatusControl() || this.saving()) return;
    this.statusMenuOpen.update((open) => !open);
    this.cancelMode.set(false);
    this.deleteMode.set(false);
    this.form.controls.observations.reset('');
  }

  selectDetailStatus(status: ServiceOrderWorkflowStatus): void {
    const order = this.details()?.order;
    if (!order || status === order.status || !this.canSelectWorkflowStatus(status) || this.saving()) return;
    this.statusMenuOpen.set(false);
    if (status === 'pago') {
      this.receiptDialogInitialView.set('payment');
      this.paymentReceiptOpen.set(true);
      return;
    }
    const observations = this.form.controls.observations.value;
    void this.changeOrderStatus(status, observations);
  }

  openDetailReceiptDialog(mode: 'payment' | 'warranty' = 'payment'): void {
    if (mode === 'payment' && (!this.canViewPayments() || !this.canOpenPaidReceiptFlow() || this.saving())) {
      return;
    }
    this.receiptDialogInitialView.set(mode);
    this.paymentReceiptOpen.set(true);
  }

  async onDetailReceiptConfirmed(result: ConfirmPaymentReceiptResult): Promise<void> {
    const company = this.auth.activeCompanyId();
    const order = this.details()?.order;
    const text =
      result.status === 'entregue'
        ? result.consumed_reservations > 0
          ? `Recebimento confirmado, ${result.consumed_reservations} peça(s) baixada(s) do estoque e OS concluída como entregue.`
          : 'Recebimento confirmado e OS concluída como entregue.'
        : result.status === 'pago'
          ? 'Recebimento confirmado e OS marcada como paga.'
          : 'Recebimento registrado.';
    this.feedback.set({ text, tone: 'success' });
    if (company && order) {
      await this.load(company, order.id);
    }
  }

  closeStatusMenuOnOutside(event: PointerEvent): void {
    if (!this.statusMenuOpen()) return;
    const target = event.target;
    if (target instanceof Element && target.closest('.detail-status-picker')) return;
    this.statusMenuOpen.set(false);
    this.cancelMode.set(false);
    this.deleteMode.set(false);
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

  searchInput(event: Event): string {
    return (event.target as HTMLTextAreaElement).value;
  }

  openSection(section: (typeof this.sections)[number], target = 'detail-' + section): void {
    this.section.set(section);
    requestAnimationFrame(() => {
      this.element.nativeElement.querySelector<HTMLElement>('#' + target)?.focus();
    });
  }

  openClientEditor(customer: NonNullable<ServiceOrder['clients']>): void {
    if (!this.canEditOrderClient() || this.clientEditSaving()) return;
    this.clientEditError.set('');
    this.clientEditForm.reset({
      name: customer.name,
      phone: customer.phone ?? '',
      personType: customer.person_type ?? 'fisica',
      document: customer.document ?? '',
      email: customer.email ?? '',
    });
    this.clientEditDialog().nativeElement.showModal();
  }

  resetClientEditForm(): void {
    this.clientEditError.set('');
    this.clientEditForm.reset({ name: '', phone: '', personType: 'fisica', document: '', email: '' });
  }

  async saveOrderClient(customer: NonNullable<ServiceOrder['clients']>): Promise<void> {
    const company = this.auth.activeCompanyId();
    const order = this.details()?.order;
    const clientId = customer.id;
    const { name, phone, personType, document, email } = this.clientEditForm.getRawValue();
    if (!company || !order || !this.canEditOrderClient() || this.clientEditForm.invalid || this.clientEditSaving()) return;

    this.clientEditSaving.set(true);
    this.clientEditError.set('');
    try {
      await this.clients.update(company, clientId, name, phone, email, personType, document);
      this.details.update((current) => current
        ? { ...current, order: { ...current.order, clients: { ...customer, name: name.trim(), phone: phone.trim() || null, email: email.trim() || null, person_type: personType, document: document.trim() || null } } }
        : current);
      this.clientEditDialog().nativeElement.close();
      this.feedback.set({ text: 'Dados do cliente atualizados.', tone: 'success' });
    } catch (error) {
      this.clientEditError.set(error instanceof Error ? error.message : 'Não foi possível atualizar o cliente.');
    } finally {
      this.clientEditSaving.set(false);
    }
  }

  readonly form = new FormGroup({
    status: new FormControl<ServiceOrderStatus | ''>('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    observations: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(2000)],
    }),
  });
  readonly assignmentForm = new FormGroup({
    assignee: new FormControl('', { nonNullable: true }),
    dueOn: new FormControl('', {
      nonNullable: true,
      validators: [Validators.pattern(/^(?!0000)\d{4}-\d{2}-\d{2}$/)],
    }),
  });
  readonly finalReportForm = new FormGroup({
    report: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(10000)] }),
  });
  readonly clientEditForm = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(2), Validators.maxLength(120)] }),
    phone: new FormControl('', { nonNullable: true, validators: [Validators.pattern(/^([0-9+(). -]{8,30})?$/)] }),
    personType: new FormControl<PersonType>('fisica', { nonNullable: true }),
    document: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(18)] }),
    email: new FormControl('', { nonNullable: true, validators: [Validators.email, Validators.maxLength(254)] }),
  });

  readonly canEditOrderClient = computed(() => {
    const client = this.details()?.order.clients;
    return !!client && (
      this.auth.activeMembership()?.role === 'owner' ||
      client.created_by === this.auth.user()?.id
    );
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.loadVersion++);
    effect(() => {
      const company = this.auth.activeCompanyId();
      const order = this.orderId();
      this.loadVersion++;
      this.details.set(null);
      this.unlockCredential.set(null);
      this.unlockNotFound.set(false);
      this.unlockError.set('');
      this.section.set('resumo');
      this.feedback.set(null);
      this.detailDeleteConfirm.set(false);
      this.deleteMode.set(false);
      this.form.reset();
      if (company && order) void this.load(company, order);
      else this.loading.set(false);
    });
  }

  async submit(): Promise<void> {
    const order = this.details()?.order;
    const { status, observations } = this.form.getRawValue();
    if (
      !order ||
      order.id !== this.orderId() ||
      this.form.invalid ||
      this.saving() ||
      !status ||
      !this.canSelectWorkflowStatus(status)
    )
      return;
    await this.changeOrderStatus(status, observations);
  }

  startCancellation(): void {
    if (!this.canCancelOrder() || this.saving()) return;
    this.deleteMode.set(false);
    this.cancelMode.set(true);
    this.form.reset({ status: '', observations: '' });
  }

  startPermanentDeletion(): void {
    if (!this.auth.isPlatformAdmin() || this.saving()) return;
    this.cancelMode.set(false);
    this.deleteMode.set(true);
  }

  async confirmPermanentDeletion(): Promise<void> {
    const company = this.auth.activeCompanyId();
    const order = this.details()?.order;
    if (!company || !order || !this.auth.isPlatformAdmin() || this.saving()) return;
    const version = ++this.loadVersion;
    this.saving.set(true);
    this.feedback.set(null);
    try {
      await this.orders.deletePermanently(company, order.id);
      if (version !== this.loadVersion) return;
      this.statusMenuOpen.set(false);
      this.deleteMode.set(false);
      this.detailDeleteConfirm.set(false);
      await this.router.navigate(['/ordens'], { state: this.returnState });
    } catch (error) {
      if (version === this.loadVersion) {
        this.report(error, 'Não foi possível excluir a ordem de serviço permanentemente.');
      }
    } finally {
      this.saving.set(false);
    }
  }

  async confirmCancellation(): Promise<void> {
    const reason = this.form.controls.observations.value.trim();
    if (!this.canCancelOrder() || !reason) {
      this.feedback.set({ text: 'Informe o motivo do cancelamento.', tone: 'warning' });
      return;
    }
    await this.changeOrderStatus('cancelada', reason);
    this.cancelMode.set(false);
    this.statusMenuOpen.set(false);
  }

  private async changeOrderStatus(status: ServiceOrderStatus, observations: string): Promise<void> {
    const company = this.auth.activeCompanyId();
    const order = this.details()?.order;
    if (!company || !order || order.id !== this.orderId() || this.saving()) return;
    const version = this.loadVersion;
    this.saving.set(true);
    this.feedback.set(null);
    try {
      await this.orders.changeStatus(company, order, status, observations);
      if (version === this.loadVersion) {
        this.unlockCredential.set(null);
        this.unlockNotFound.set(false);
        this.form.reset();
        this.feedback.set({ text: 'Status atualizado.', tone: 'success' });
      }
    } catch (error) {
      if (version === this.loadVersion) this.report(error, 'Não foi possível atualizar o status.');
    } finally {
      if (version === this.loadVersion) await this.load(company, order.id);
      this.saving.set(false);
    }
  }

  async revealUnlockCredential(): Promise<void> {
    const company = this.auth.activeCompanyId();
    const order = this.details()?.order;
    if (!company || !order || !this.canViewUnlockCredential() || this.orderClosed() || this.unlockLoading()) return;
    this.unlockLoading.set(true);
    this.unlockError.set('');
    this.unlockNotFound.set(false);
    try {
      const credential = await this.orders.getOrderUnlockCredential(company, order.id);
      this.unlockCredential.set(credential);
      this.unlockNotFound.set(!credential);
    } catch (error) {
      this.unlockError.set(error instanceof Error ? error.message : 'Não foi possível consultar a credencial.');
    } finally {
      this.unlockLoading.set(false);
    }
  }

  async saveAssignment(): Promise<void> {
    const company = this.auth.activeCompanyId();
    const order = this.details()?.order;
    if (
      !company ||
      !order ||
      order.id !== this.orderId() ||
      !this.canManage() ||
      this.orderClosed() ||
      this.assignmentForm.invalid ||
      this.assignmentForm.pristine ||
      this.saving()
    )
      return;

    const { assignee, dueOn } = this.assignmentForm.getRawValue();
    const version = this.loadVersion;
    this.saving.set(true);
    this.feedback.set(null);
    try {
      await this.orders.saveAssignment(company, order, {
        assigned_to: assignee || null,
        completion_due_on: dueOn || null,
      });
      if (version === this.loadVersion) {
        this.feedback.set({ text: 'Responsável e prazo atualizados.', tone: 'success' });
        await this.load(company, order.id);
      }
    } catch (error) {
      if (version === this.loadVersion) this.report(error, 'Não foi possível salvar.');
    } finally {
      this.saving.set(false);
    }
  }

  async saveFinalReport(): Promise<void> {
    const company = this.auth.activeCompanyId();
    const order = this.details()?.order;
    if (
      !company || !order || !this.canEditFinalReport() || this.finalReportForm.invalid ||
      this.finalReportForm.pristine || this.saving()
    ) return;
    const version = this.loadVersion;
    this.saving.set(true);
    this.feedback.set(null);
    try {
      await this.orders.saveFinalReport(
        company,
        order.id,
        order.final_report ?? null,
        this.finalReportForm.controls.report.value,
      );
      if (version === this.loadVersion) {
        this.feedback.set({ text: 'Laudo final salvo.', tone: 'success' });
        await this.load(company, order.id);
      }
    } catch (error) {
      if (version === this.loadVersion) this.report(error, 'Não foi possível salvar o laudo final.');
    } finally {
      if (version === this.loadVersion) this.saving.set(false);
    }
  }

  print(mode: 'receipt' | 'label' = 'receipt'): void {
    this.element.nativeElement.toggleAttribute('data-print-label', mode === 'label');
    this.document.defaultView?.print();
  }

  resetPrintMode(): void {
    this.element.nativeElement.removeAttribute('data-print-label');
  }

  formatNumber(number: number): string {
    return String(number).padStart(5, '0');
  }

  formatDate(value: string): string {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(
      new Date(value),
    );
  }

  formatMoney(cents: number): string {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
  }

  private report(error: unknown, fallback: string): void {
    this.feedback.set({ text: error instanceof Error ? error.message : fallback, tone: 'error' });
  }

  private async load(company: string, order: string): Promise<void> {
    const version = ++this.loadVersion;
    this.loading.set(true);
    if (this.canViewPayments()) this.paymentsLoading.set(true);
    try {
      const [details, assignees, intakeMembers, paymentSnapshot] = await Promise.all([
        this.orders.details(company, order),
        this.orders.listAssignees(company),
        this.orders.listIntakeMembers(company),
        this.canViewPayments() ? this.payments.read(company, order).catch(() => null) : Promise.resolve(null),
      ]);
      if (version !== this.loadVersion) return;
      this.details.set(details);
      this.paymentSnapshot.set(paymentSnapshot);
      this.intakeMembers.set(intakeMembers);
      this.unlockCredential.set(null);
      this.unlockNotFound.set(false);
      this.unlockError.set('');
      this.assignees.set(assignees);
      this.assignmentForm.reset({
        assignee: details?.order.assigned_to ?? '',
        dueOn: details?.order.completion_due_on ?? '',
      });
      this.finalReportForm.reset({ report: details?.order.final_report ?? '' });
      if (!details) this.report(null, 'Ordem de serviço não encontrada nesta empresa.');
    } catch {
      if (version !== this.loadVersion) return;
      this.details.set(null);
      this.report(null, 'Não foi possível carregar a ordem de serviço.');
    } finally {
      if (version === this.loadVersion) {
        this.loading.set(false);
        this.paymentsLoading.set(false);
      }
    }
  }
}
