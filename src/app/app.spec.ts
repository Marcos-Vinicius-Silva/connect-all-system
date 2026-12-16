import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';
import { OrderTracking } from './core/services/order-tracking';
import { AlertStack } from './shared/alert-stack';

describe('Rotas públicas e proteção de acesso', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter(routes)] }));

  it('abre a seleção de unidade na rota inicial', async () => {
    const harness = await RouterTestingHarness.create('/');
    expect(harness.routeNativeElement?.textContent).toContain('Selecione sua unidade');
  });

  it('exige uma unidade selecionada antes de exibir o login', async () => {
    const harness = await RouterTestingHarness.create('/login');
    expect(harness.routeNativeElement?.textContent).toContain('Selecione sua unidade');
  });

  it('exibe o login quando a unidade está selecionada', async () => {
    const harness = await RouterTestingHarness.create(
      '/login?loja=e2e-test&nome=Unidade%20de%20teste',
    );
    expect(harness.routeNativeElement?.querySelector('input[type=email]')).toBeTruthy();
    expect(harness.routeNativeElement?.querySelector('input[type=password]')).toBeTruthy();
    expect(harness.routeNativeElement?.querySelector('form button')?.textContent).toContain(
      'Entrar',
    );
  });

  it('redireciona clientes para a seleção de unidade sem sessão', async () => {
    const harness = await RouterTestingHarness.create('/clientes');
    expect(harness.routeNativeElement?.textContent).toContain('Selecione sua unidade');
  });

  it('redireciona ordens para a seleção de unidade sem sessão', async () => {
    const harness = await RouterTestingHarness.create('/ordens');
    expect(harness.routeNativeElement?.textContent).toContain('Selecione sua unidade');
  });

  it('redireciona a rota antiga de cadastro para a seleção de unidade', async () => {
    const harness = await RouterTestingHarness.create('/criar-empresa');
    expect(harness.routeNativeElement?.textContent).toContain('Selecione sua unidade');
  });
});

describe('Acompanhamento público da OS', () => {
  const token = '11111111-1111-4111-8111-111111111111';
  const lookup = vi.fn(async () => ({
    company_name: 'Loja de Teste',
    order_number: 42,
    status: 'em_reparo',
    pickup_on: '2026-12-10',
  }));

  beforeEach(() => {
    lookup.mockClear();
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: OrderTracking, useValue: { lookup } }],
    });
  });

  it('mostra etapa e previsão sem exigir login', async () => {
    const harness = await RouterTestingHarness.create(`/acompanhar#${token}`);
    await harness.fixture.whenStable();

    expect(lookup).toHaveBeenCalledWith(token);
    expect(harness.routeNativeElement?.textContent).toContain('OS 00042');
    expect(harness.routeNativeElement?.textContent).toContain('Em serviço');
    expect(harness.routeNativeElement?.querySelector('time')?.textContent).toBe('10/12/2026');
  });

  it('não consulta o banco com um token inválido', async () => {
    const harness = await RouterTestingHarness.create('/acompanhar#invalido');
    await harness.fixture.whenStable();

    expect(lookup).not.toHaveBeenCalled();
    const stack = TestBed.createComponent(AlertStack);
    stack.detectChanges();
    const notifications: HTMLElement = stack.nativeElement;
    expect(notifications.textContent).toContain('Confira o link recebido');
    notifications.querySelector('button')?.click();
    await harness.fixture.whenStable();
    stack.detectChanges();
    expect(notifications.textContent).not.toContain('Confira o link recebido');
  });
});
