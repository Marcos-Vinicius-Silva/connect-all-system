import { Routes } from '@angular/router';
import {
  authGuard,
  guestGuard,
  orderCompanyGuard,
  platformAdminGuard,
  teamGuard,
} from './core/guards/auth.guard';

export const routes: Routes = [
  {
    path: 'aceite',
    loadComponent: () =>
      import('./features/acceptances/order-acceptance-public').then((m) => m.OrderAcceptancePublic),
  },
  {
    path: 'orcamento',
    loadComponent: () =>
      import('./features/quotes/order-quote-public').then((m) => m.OrderQuotePublic),
  },
  {
    path: 'acompanhar',
    loadComponent: () =>
      import('./features/service-orders/order-tracking-public').then((m) => m.OrderTrackingPublic),
  },
  {
    path: 'convite',
    loadComponent: () => import('./features/team/team-invite').then((m) => m.TeamInvitePage),
  },
  {
    path: 'garantia',
    loadComponent: () =>
      import('./features/warranties/warranty-public').then((m) => m.WarrantyPublic),
  },
  {
    path: 'lojas',
    loadComponent: () => import('./features/auth/store-selection').then((m) => m.StoreSelectionPage),
  },
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login').then((m) => m.Login),
  },
  { path: 'criar-empresa', redirectTo: 'lojas' },
  { path: '', pathMatch: 'full', redirectTo: 'lojas' },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layouts/dashboard-layout/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'relatorios',
        canActivate: [teamGuard],
        loadComponent: () =>
          import('./features/reports/operations-report').then((m) => m.OperationsReportPage),
      },
      {
        path: 'estoque',
        loadComponent: () => import('./features/stock/stock-page').then((m) => m.StockPage),
      },
      {
        path: 'dashboard',
        loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard),
      },
      {
        path: 'gestao-lojas',
        canActivate: [platformAdminGuard],
        loadComponent: () => import('./features/stores/store-admin').then((m) => m.StoreAdminPage),
      },
      {
        path: 'equipe',
        canActivate: [teamGuard],
        loadComponent: () => import('./features/team/team-page').then((m) => m.TeamPage),
      },
      {
        path: 'clientes',
        loadComponent: () => import('./features/clients/clients').then((m) => m.ClientsPage),
      },
      {
        path: 'ordens/:id',
        canActivate: [orderCompanyGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        loadComponent: () =>
          import('./features/service-orders/service-order-detail').then(
            (m) => m.ServiceOrderDetail,
          ),
      },
      {
        path: 'ordens',
        loadComponent: () =>
          import('./features/service-orders/service-orders').then((m) => m.ServiceOrdersPage),
      },
    ],
  },
  { path: '**', redirectTo: 'dashboard' },
];
