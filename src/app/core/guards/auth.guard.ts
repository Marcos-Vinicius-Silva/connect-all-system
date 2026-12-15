import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Auth } from '../services/auth';
import { orderLoginDestination } from '../utils/order-login-destination';

export const sessionGuard: CanActivateFn = async () => {
  const auth = inject(Auth);
  const router = inject(Router);
  await auth.waitForInitialization();

  return auth.isAuthenticated() ? true : router.createUrlTree(['/login']);
};

export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(Auth);
  const router = inject(Router);
  await auth.waitForInitialization();

  if (!auth.isAuthenticated()) {
    const next = orderLoginDestination(state.url);
    return router.createUrlTree(['/login'], { queryParams: next ? { next } : undefined });
  }
  if (!auth.activeMembership()) {
    return router.createUrlTree(['/criar-empresa']);
  }

  return true;
};

export const guestGuard: CanActivateFn = async (route) => {
  const auth = inject(Auth);
  const router = inject(Router);
  await auth.waitForInitialization();

  if (!auth.isAuthenticated()) {
    return true;
  }
  const next = orderLoginDestination(route.queryParamMap.get('next'));
  if (next && auth.activeMembership()) return router.parseUrl(next);
  return router.createUrlTree([auth.activeMembership() ? '/dashboard' : '/criar-empresa']);
};

export const teamGuard: CanActivateFn = async () => {
  const auth = inject(Auth);
  const router = inject(Router);
  await auth.waitForInitialization();
  return auth.canManageTeam() || router.createUrlTree(['/dashboard']);
};

export const orderCompanyGuard: CanActivateFn = (route) => {
  const auth = inject(Auth);
  const company = route.queryParamMap.get('loja');
  if (company) auth.selectCompany(company);
  return true;
};
