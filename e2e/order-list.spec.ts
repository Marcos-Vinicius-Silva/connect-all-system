import { expect, test } from '@playwright/test';

const companyId = '22222222-2222-4222-8222-222222222222';
const secondCompanyId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const userId = '33333333-3333-4333-8333-333333333333';
const clientId = '55555555-5555-4555-8555-555555555555';
const deviceId = '66666666-6666-4666-8666-666666666666';
const serviceId = '88888888-8888-4888-8888-888888888888';
const partId = '99999999-9999-4999-8999-999999999999';
let createdOrderPayload: Record<string, unknown> | null = null;
let updatedClientPayload: Record<string, unknown> | null = null;
let clientCreatorId = userId;
let paymentSnapshot = { total: 7000, received: 0, payments: [] as unknown[] };
let membershipRows: Array<Record<string, unknown>> = [];

const orders = Array.from({ length: 53 }, (_, index) => ({
  id: `44444444-4444-4444-8444-${String(index + 1).padStart(12, '0')}`,
  number: 200 - index,
  status:
    index === 0
      ? 'cancelada'
      : index === 1
        ? 'entregue'
        : index === 2
          ? 'pronta'
          : index % 3 === 0
            ? 'em_reparo'
            : 'em_diagnostico',
  problem_description: index === 0 ? 'Troca de frontal' : 'Avaliar aparelho',
  internal_notes: null,
  device_model: index === 0 ? 'Motorola G60' : 'Modelo de teste',
  device_id: null,
  final_report: null,
  received_accessories: null,
  intake_checks: {},
  created_at: new Date(Date.now() - index * 60_000).toISOString(),
  assigned_to: null,
  completion_due_on: null,
  clients: {
    id: '55555555-5555-4555-8555-555555555555',
    name: index === 0 ? 'Cliente de Teste' : `Cliente ${index + 1}`,
    phone: null,
    email: null,
    person_type: 'fisica',
    document: null,
    created_by: userId,
  },
  service_order_photos: [],
}));

test.describe('Lista de ordens responsiva', () => {
  test.beforeEach(async ({ page }) => {
    createdOrderPayload = null;
    updatedClientPayload = null;
    clientCreatorId = userId;
    paymentSnapshot = { total: 7000, received: 0, payments: [] };
    membershipRows = [{
      role: 'owner',
      company_id: companyId,
      companies: { id: companyId, name: 'Unidade de teste' },
    }];
    const session = {
      access_token: 'e2e-access-token',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: 'e2e-refresh-token',
      user: {
        id: userId,
        aud: 'authenticated',
        role: 'authenticated',
        email: 'e2e@example.test',
        app_metadata: { provider: 'email', providers: ['email'] },
        user_metadata: {},
        created_at: new Date().toISOString(),
      },
    };

    await page.addInitScript(
      ({ storedSession, activeCompany }) => {
        localStorage.setItem('sb-jcmsfcoztjsdsukfnihz-auth-token', JSON.stringify(storedSession));
        localStorage.setItem('connect-all-active-company', activeCompany);
      },
      { storedSession: session, activeCompany: companyId },
    );

    await page.route('**/rest/v1/**', async (route) => {
      const request = route.request();
      const url = request.url();
      const headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'access-control-allow-headers': '*',
      };

      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers });
      } else if (url.includes('/rpc/is_platform_admin')) {
        await route.fulfill({ json: true, headers });
      } else if (url.includes('/rpc/list_order_assignees')) {
        await route.fulfill({ json: [{ user_id: userId, display_name: 'Técnico Teste', assignable: true }], headers });
      } else if (url.includes('/rpc/list_order_intake_members')) {
        await route.fulfill({ json: [{ user_id: userId, display_name: 'Responsável Teste', role: 'owner' }], headers });
      } else if (url.includes('/rpc/read_service_order_totals')) {
        await route.fulfill({ json: [
          { service_order_id: orders[0].id, total: 18000 },
          { service_order_id: orders[2].id, total: 7000 },
        ], headers });
      } else if (url.includes('/rpc/read_order_payments')) {
        await route.fulfill({ json: paymentSnapshot, headers });
      } else if (url.includes('/rpc/read_order_quotes')) {
        await route.fulfill({ json: [], headers });
      } else if (url.includes('/rpc/read_service_order_activity')) {
        await route.fulfill({ json: [], headers });
      } else if (url.includes('/rpc/list_order_acceptances')) {
        await route.fulfill({ json: [], headers });
      } else if (url.includes('/rpc/list_order_warranty_family')) {
        await route.fulfill({ json: [], headers });
      } else if (url.includes('/rpc/change_service_order_status')) {
        await route.fulfill({ json: null, headers });
      } else if (url.includes('/rpc/create_service_order_with_details')) {
        createdOrderPayload = request.postDataJSON() as Record<string, unknown>;
        await route.fulfill({ json: '77777777-7777-4777-8777-777777777777', headers });
      } else if (url.includes('/rpc/update_client')) {
        updatedClientPayload = request.postDataJSON() as Record<string, unknown>;
        await route.fulfill({ json: clientId, headers });
      } else if (url.includes('/service_order_status_history')) {
        await route.fulfill({ json: [], headers });
      } else if (url.includes('/company_memberships')) {
        await route.fulfill({ json: membershipRows, headers });
      } else if (url.includes('/rest/v1/clients') && request.method() === 'PATCH') {
        updatedClientPayload = request.postDataJSON() as Record<string, unknown>;
        await route.fulfill({ json: [{ id: clientId }], headers });
      } else if (url.includes('/rest/v1/clients')) {
        await route.fulfill({ json: [{ id: clientId, company_id: companyId, name: 'Cliente de Teste', phone: null, email: null, person_type: 'fisica', document: null, created_at: new Date().toISOString(), created_by: clientCreatorId }], headers });
      } else if (url.includes('/rest/v1/client_devices')) {
        await route.fulfill({ json: [{ id: deviceId, company_id: companyId, client_id: clientId, model: 'Aparelho de teste', created_at: new Date().toISOString() }], headers });
      } else if (url.includes('/rest/v1/company_service_catalog')) {
        await route.fulfill({ json: [{ id: serviceId, company_id: companyId, name: 'Troca de tela', price_cents: 7000, active: true }], headers });
      } else if (url.includes('/rest/v1/stock_parts')) {
        await route.fulfill({ json: [{ id: partId, sku: 'TELA-1', name: 'Tela de teste', minimum: 0, on_hand: 5, reserved: 1 }], headers });
      } else if (url.includes('/rest/v1/service_orders')) {
        await route.fulfill({ json: orders, headers });
      } else {
        await route.fulfill({ status: 404, headers });
      }
    });
  });

  test('coleta senha opcional antes do diagnóstico e envia pela função segura', async ({ page }) => {
    await page.goto('/ordens');
    await page.getByRole('button', { name: 'Nova ordem' }).click();
    await page.locator('.client-select-button').filter({ hasText: 'Cliente de Teste' }).click();
    await page.getByRole('button', { name: /Continuar/ }).click();
    await page.getByRole('button', { name: /Aparelho de teste/ }).click();
    await page.getByRole('button', { name: /Continuar/ }).click();
    await expect(page.getByRole('heading', { name: 'Segurança do dispositivo' })).toBeVisible();
    await page.getByLabel('Senha numérica ou alfanumérica (opcional)').fill('senha-teste-123');
    await page.getByRole('button', { name: /Continuar/ }).click();
    await expect(page.getByRole('heading', { name: 'Serviços e valores' })).toBeVisible();
    await page.locator('.service-catalog-item input').check();
    await page.locator('.opening-payment-toggle input').check();
    await page.getByLabel('Sinal recebido (R$)').fill('20.00');
    await page.getByLabel('Forma de pagamento').selectOption('pix');
    await page.locator('.opening-responsibles select').nth(1).selectOption(userId);
    await page.getByRole('button', { name: /Continuar/ }).click();
    await page.getByLabel('Defeito relatado').fill('Tela quebrada');
    const createRequest = page.waitForRequest((request) => request.url().includes('/rpc/create_service_order_with_details'));
    await page.getByRole('button', { name: 'Criar ordem de serviço' }).click();
    await createRequest;
    expect(createdOrderPayload).toMatchObject({ target_unlock_type: 'password', target_unlock_secret: 'senha-teste-123', target_items: [{ item_type: 'service', catalog_service_id: serviceId, description: 'Troca de tela', quantity: 1, unit_price_cents: 7000 }], target_received_by: userId, target_assigned_to: userId, target_initial_payment_cents: 2000, target_initial_payment_method: 'pix' });
    await expect(page.getByRole('status').getByText('Ordem de serviço criada com sucesso.')).toBeVisible();
  });

  test('desenha o padrão e envia os pontos à função segura', async ({ page }) => {
    await page.goto('/ordens');
    await page.getByRole('button', { name: 'Nova ordem' }).click();
    await page.locator('.client-select-button').filter({ hasText: 'Cliente de Teste' }).click();
    await page.getByRole('button', { name: /Continuar/ }).click();
    await page.getByRole('button', { name: /Aparelho de teste/ }).click();
    await page.getByRole('button', { name: /Continuar/ }).click();
    await page.getByRole('button', { name: 'Desenho' }).click();
    const cells = page.locator('.pattern-grid button');
    for (const index of [0, 1, 4, 7]) await cells.nth(index).click();
    await expect(page.locator('.pattern-grid button.selected')).toHaveCount(4);
    await expect(page.getByText('4 pontos selecionados')).toBeVisible();
    await page.getByRole('button', { name: /Continuar/ }).click();
    await page.locator('.service-catalog-item input').check();
    await page.getByRole('button', { name: /Continuar/ }).click();
    await page.getByLabel('Defeito relatado').fill('Tela quebrada');
    const createRequest = page.waitForRequest((request) => request.url().includes('/rpc/create_service_order_with_details'));
    await page.getByRole('button', { name: 'Criar ordem de serviço' }).click();
    await createRequest;
    expect(createdOrderPayload).toMatchObject({ target_unlock_type: 'pattern', target_unlock_secret: '1-2-5-8' });
  });

  test('reserva peça de estoque com fornecedor e permite não informar credencial', async ({ page }) => {
    await page.goto('/ordens');
    await page.getByRole('button', { name: 'Nova ordem' }).click();
    await page.locator('.client-select-button').filter({ hasText: 'Cliente de Teste' }).click();
    await page.getByRole('button', { name: /Continuar/ }).click();
    await page.getByRole('button', { name: /Aparelho de teste/ }).click();
    await page.getByRole('button', { name: /Continuar/ }).click();
    await page.getByRole('button', { name: /Continuar/ }).click();
    await page.getByRole('button', { name: 'Adicionar peça' }).click();
    await page.getByLabel('Peça do estoque').selectOption(partId);
    await page.getByLabel('Quantidade').fill('2');
    await page.getByLabel('Valor unitário (R$)').fill('12.50');
    await page.getByLabel('Fornecedor da peça (opcional)').fill('Fornecedor teste');
    await page.getByRole('button', { name: 'Adicionar peça', exact: true }).last().click();
    await page.getByRole('button', { name: /Continuar/ }).click();
    await page.getByLabel('Defeito relatado').fill('Tela quebrada');
    const createRequest = page.waitForRequest((request) => request.url().includes('/rpc/create_service_order_with_details'));
    await page.getByRole('button', { name: 'Criar ordem de serviço' }).click();
    await createRequest;
    expect(createdOrderPayload).toMatchObject({ target_unlock_type: null, target_unlock_secret: null, target_items: [{ item_type: 'part', part_id: partId, description: 'Tela de teste', quantity: 2, unit_price_cents: 1250, supplier: 'Fornecedor teste' }], target_initial_payment_cents: 0 });
  });

  test('ocupa toda a largura da tela no modal de criação em celular', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/ordens');
    await page.getByRole('button', { name: 'Nova ordem' }).click();
    const bounds = await page.getByRole('dialog', { name: 'Nova Ordem de Serviço' }).evaluate((dialog) => ({ width: dialog.getBoundingClientRect().width, viewport: document.documentElement.clientWidth }));
    expect(bounds.width).toBeCloseTo(bounds.viewport, 0);
    const clientCard = page.locator('.client-select-button').first();
    const cardLayout = await clientCard.evaluate((card) => {
      const avatar = card.querySelector('.client-avatar')!.getBoundingClientRect();
      const copy = card.querySelector('.client-card-copy')!.getBoundingClientRect();
      return { avatarRight: avatar.right, copyLeft: copy.left, cardBottom: card.getBoundingClientRect().bottom, copyBottom: copy.bottom };
    });
    expect(cardLayout.copyLeft).toBeGreaterThan(cardLayout.avatarRight);
    expect(cardLayout.copyBottom).toBeLessThanOrEqual(cardLayout.cardBottom);
  });

  test('fecha o seletor de status ao clicar fora dele', async ({ page }) => {
    await page.goto('/ordens');
    await page.locator('.order-item').first().getByRole('button', { name: /Alterar status da OS/ }).click();
    const menu = page.locator('.status-menu');
    await expect(menu).toBeVisible();
    await page.mouse.click(8, 8);
    await expect(menu).toHaveCount(0);
  });

  test('fecha o modal de nova OS ao clicar fora dele no desktop', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.includes('mobile'), 'No mobile, o modal ocupa a tela toda.');
    await page.goto('/ordens');
    await page.getByRole('button', { name: 'Nova ordem' }).click();
    const dialog = page.locator('dialog[open]').first();
    await expect(dialog).toBeVisible();
    await page.mouse.click(8, 8);
    await expect(dialog).toBeHidden();
  });

  test('edita os dados de um cliente cadastrado pelo usuário', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/clientes');
    const clientCard = page.locator('.mobile-client-card').filter({ hasText: 'Cliente de Teste' });
    await clientCard.getByRole('button', { name: 'Editar cliente' }).click();
    await expect(page.getByRole('heading', { name: 'Editar cliente' })).toBeVisible();
    await page.getByLabel('Nome', { exact: true }).fill('Cliente Atualizado');

    const updateRequest = page.waitForRequest((request) => request.url().includes('/rpc/update_client'));
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await updateRequest;

    expect(updatedClientPayload).toMatchObject({ target_company_id: companyId, target_client_id: clientId, client_name: 'Cliente Atualizado' });
    await expect(page.locator('.mobile-client-card')).toContainText('Cliente Atualizado');
  });

  test('permite ao proprietário editar clientes cadastrados por outro membro', async ({ page }) => {
    clientCreatorId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    await page.goto('/clientes');
    await page.locator('.edit-client:visible').first().click();
    await expect(page.getByRole('heading', { name: 'Editar cliente' })).toBeVisible();
    await page.getByLabel('Nome').fill('Cliente atualizado pelo proprietário');
    const updateRequest = page.waitForRequest((request) => request.url().includes('/rpc/update_client'));
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await updateRequest;
    expect(updatedClientPayload).toMatchObject({ target_client_id: clientId, client_name: 'Cliente atualizado pelo proprietário' });
  });

  test('permite editar o cliente na etapa de abertura da OS', async ({ page }) => {
    await page.goto('/ordens');
    await page.getByRole('button', { name: 'Nova ordem' }).click();
    await page.getByRole('button', { name: 'Editar cliente Cliente de Teste' }).click();
    await expect(page.getByRole('heading', { name: 'Editar Cliente' })).toBeVisible();
    const emailField = page.locator('#new-client-email');
    await emailField.scrollIntoViewIfNeeded();
    const emailBottom = await emailField.evaluate((element) => element.getBoundingClientRect().bottom);
    const footerTop = await page.locator('.order-dialog-footer').evaluate((element) => element.getBoundingClientRect().top);
    expect(emailBottom).toBeLessThan(footerTop);
    await page.getByLabel('Nome completo').fill('Cliente pela OS');
    const updateRequest = page.waitForRequest((request) => request.url().includes('/rpc/update_client'));
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await updateRequest;
    expect(updatedClientPayload).toMatchObject({ target_client_id: clientId, client_name: 'Cliente pela OS' });
    await expect(page.locator('.client-select-button', { hasText: 'Cliente pela OS' })).toBeVisible();
  });

  test('permite editar o cliente pelos detalhes da OS', async ({ page }) => {
    await page.goto(`/ordens/${orders[0].id}`);
    const overviewEdit = page.getByRole('button', { name: 'Editar cliente Cliente de Teste' });
    await expect(overviewEdit).toBeVisible();
    await overviewEdit.click();
    await expect(page.getByRole('heading', { name: 'Editar cliente' })).toBeVisible();
    await page.getByRole('button', { name: 'Fechar edição do cliente' }).click();
    await page.getByRole('button', { name: 'Cliente', exact: true }).click();
    await page.getByRole('button', { name: 'Editar dados do cliente' }).click();
    await expect(page.getByRole('heading', { name: 'Editar cliente' })).toBeVisible();
    await page.getByLabel('Nome', { exact: true }).fill('Cliente nos detalhes');
    const updateRequest = page.waitForRequest((request) => request.url().includes('/rpc/update_client'));
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await updateRequest;
    expect(updatedClientPayload).toMatchObject({ target_client_id: clientId, client_name: 'Cliente nos detalhes' });
    await expect(page.locator('.detail-section').filter({ has: page.getByRole('heading', { name: 'Cliente' }) })).toContainText('Cliente nos detalhes');
  });

  test('permite alterar o status diretamente no detalhe da OS', async ({ page }) => {
    await page.goto(`/ordens/${orders[0].id}`);
    const statusButton = page.getByRole('button', { name: 'Alterar status da OS' });
    await expect(statusButton).toContainText('Cancelada');
    await statusButton.click();
    const statusMenu = page.getByRole('menu', { name: 'Status da ordem de serviço' });
    await expect(statusMenu.getByRole('menuitemradio')).toHaveCount(6);
    await page.mouse.click(8, 8);
    await expect(statusMenu).toHaveCount(0);
    await statusButton.click();
    const statusRequest = page.waitForRequest((request) => request.url().includes('/rpc/change_service_order_status'));
    await statusMenu.getByRole('menuitemradio', { name: 'Interrompido' }).click();
    const request = await statusRequest;
    expect(request.postDataJSON()).toMatchObject({
      expected_status: 'cancelada',
      target_status: 'interrompido',
    });
  });

  test('mantém o scroll da OS dentro do modal e bloqueia a página ao fundo', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/ordens');
    await page.evaluate(() => window.scrollTo(0, 300));
    const backgroundScrollBefore = await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0);
    await page.getByRole('button', { name: 'Nova ordem' }).click();
    const scrollState = await page.evaluate(() => ({
      backgroundOverflow: getComputedStyle(document.body).overflow,
      stepOverflow: getComputedStyle(document.querySelector('.client-step')!).overflowY,
      backgroundScroll: document.scrollingElement?.scrollTop ?? 0,
    }));
    expect(scrollState.backgroundOverflow).toBe('hidden');
    expect(scrollState.stepOverflow).toBe('auto');
    expect(scrollState.backgroundScroll).toBe(backgroundScrollBefore);
  });

  test('apresenta cartões e paginação sem rolagem horizontal', async ({ page }, testInfo) => {
    await page.goto('/ordens');

    await expect(page.getByRole('heading', { name: 'Ordens de serviço', level: 2 })).toBeVisible();
    await expect(page.getByLabel('Versão do sistema')).toHaveText('Versão 1.0.10');
    await expect(page.getByText('Mostrando 1–50 de 53')).toBeVisible();
    await expect(page.locator('.order-item')).toHaveCount(50);
    await expect(page.getByText('Motorola G60')).toBeVisible();
    await expect(page.getByText('Troca de frontal')).toBeVisible();
    await expect(page.locator('.order-item').filter({ hasText: '#00200' }).locator('.order-value')).toHaveText('R$ 180,00');
    await expect(page.locator('.order-item').filter({ hasText: '#00199' }).locator('.order-value')).toHaveText('A orçar');
    await page.screenshot({ path: testInfo.outputPath('orders-list.png') });

    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
    const tabBounds = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLButtonElement>(
          '.orders-page .view-options[aria-label="Fila de atendimento"] button',
        ),
      ).map((button) => {
        const { x, y, right } = button.getBoundingClientRect();
        return { x, y, right };
      }),
    );
    expect(tabBounds[0].y).toBe(tabBounds[1].y);
    expect(tabBounds[1].y).toBe(tabBounds[2].y);
    expect(tabBounds[0].right).toBeLessThanOrEqual(tabBounds[1].x + 1);
    expect(tabBounds[1].right).toBeLessThanOrEqual(tabBounds[2].x + 1);

    const navRows = await page.evaluate(() => {
      if (window.innerWidth >= 768) return null;
      const links = Array.from(document.querySelectorAll<HTMLElement>('.sidebar nav .nav-link'));
      return links.map((link) => Math.round(link.getBoundingClientRect().y));
    });
    if (navRows) {
      expect(navRows).toHaveLength(6);
      expect(new Set(navRows).size).toBe(1);
    }

    await page.getByRole('button', { name: 'Próxima' }).click();
    await expect(page.getByText('Mostrando 51–53 de 53')).toBeVisible();
    await expect(page.locator('.order-item')).toHaveCount(3);
  });

  test('só habilita Pago com saldo zerado e oferece o filtro de status', async ({ page }) => {
    await page.goto('/ordens');
    const paidOrder = page.locator('.order-item').filter({ hasText: '#00198' });
    await paidOrder.getByRole('button', { name: /Alterar status da OS/ }).click();
    const menu = page.getByRole('menu', { name: 'Status da OS 00198' });
    await expect(menu.getByRole('menuitemradio', { name: 'Pago' })).toBeDisabled();
    await expect(menu).toContainText('Falta receber R$ 70,00 para quitar a OS.');
    await paidOrder.getByRole('button', { name: /Alterar status da OS/ }).click();

    paymentSnapshot = { total: 7000, received: 7000, payments: [] };
    await paidOrder.getByRole('button', { name: /Alterar status da OS/ }).click();
    await expect(menu.getByRole('menuitemradio', { name: 'Pago' })).toBeEnabled();
    const changeRequest = page.waitForRequest((request) => request.url().includes('/rpc/change_service_order_status'));
    await menu.getByRole('menuitemradio', { name: 'Pago' }).click();
    expect((await changeRequest).postDataJSON()).toMatchObject({ expected_status: 'pronta', target_status: 'pago' });
    await expect(paidOrder.getByText('Pago', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Filtros' }).click();
    await page.locator('.order-filter-panel select').nth(1).selectOption('pago');
    await expect(page.locator('.order-item')).toHaveCount(1);
    await expect(page.locator('.order-item')).toContainText('Pago');
    await page.getByRole('group', { name: 'Filtrar ordens por status' }).getByRole('button', { name: 'Todos' }).click();
    await page.getByRole('group', { name: 'Filtrar ordens por status' }).getByRole('button', { name: 'Pago' }).click();
    await expect(page.locator('.order-item')).toHaveCount(1);
    await expect(page.locator('.order-item')).toContainText('Pago');
  });

  test('mantém o seletor alinhado à unidade ativa e sincroniza outra aba', async ({ page }) => {
    membershipRows = [
      { role: 'owner', company_id: companyId, companies: { id: companyId, name: 'Connect Hortolândia' } },
      { role: 'admin', company_id: secondCompanyId, companies: { id: secondCompanyId, name: 'Connect Indaiatuba' } },
    ];
    const membershipResponse = page.waitForResponse((response) => response.url().includes('/company_memberships'));
    await page.goto('/ordens');
    expect(await (await membershipResponse).json()).toHaveLength(2);
    const account = page.locator('summary.account');
    await account.click();
    const selector = page.getByLabel('Unidade ativa');
    await expect(selector).toHaveValue(companyId);
    await expect(account).toContainText('Connect Hortolândia');

    await selector.selectOption(secondCompanyId);
    await expect(account).toContainText('Connect Indaiatuba');
    await expect(selector).toHaveValue(secondCompanyId);

    await page.evaluate((nextCompanyId) => {
      localStorage.setItem('connect-all-active-company', nextCompanyId);
      window.dispatchEvent(new StorageEvent('storage', {
        key: 'connect-all-active-company', newValue: nextCompanyId,
      }));
    }, companyId);
    await expect(account).toContainText('Connect Hortolândia');
    await expect(selector).toHaveValue(companyId);
  });

  test('filtra OS canceladas pela aba Lixeira', async ({ page }) => {
    await page.goto('/ordens');
    await page.getByRole('button', { name: /Lixeira/ }).click();

    await expect(page.locator('.order-item')).toHaveCount(1);
    await expect(page.getByText('Troca de frontal')).toBeVisible();
    await expect(page.locator('.order-item a.order-customer', { hasText: 'Cliente de Teste' })).toBeVisible();
  });

  test('atualiza a URL quando uma nova versão substitui a anterior', async ({ page }) => {
    await page.goto('/ordens');
    await page.evaluate(() => localStorage.setItem('connect-all-app-version', '1.0.0'));
    await page.reload();

    await expect(page).toHaveURL(/app-version=1\.0\.10/);
    await expect(page.getByLabel('Versão do sistema')).toHaveText('Versão 1.0.10');
  });

  test('exibe transições válidas e salva cancelamento somente com motivo', async ({
    page,
  }, testInfo) => {
    await page.goto('/ordens');
    const orderCard = page.locator('.order-item').filter({ hasText: '#00197' });
    await orderCard.getByRole('button', { name: /Alterar status da OS/ }).click();

    const menu = page.getByRole('menu', { name: 'Status da OS 00197' });
    await expect(menu.getByRole('menuitemradio')).toHaveCount(6);
    await expect(menu.getByRole('menuitemradio', { name: 'Em Análise' })).toBeVisible();
    await expect(menu.getByRole('menuitemradio', { name: 'Aguardando Peça' })).toBeVisible();
    await expect(menu.getByRole('menuitemradio', { name: 'Em Serviço' })).toBeDisabled();
    await expect(menu.getByRole('menuitemradio', { name: 'Concluído' })).toBeVisible();
    await expect(menu.getByRole('menuitemradio', { name: 'Pago' })).toBeDisabled();
    await expect(menu.getByRole('menuitemradio', { name: 'Interrompido' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Cancelar OS' })).toBeVisible();
    await expect(menu.getByRole('menuitemradio', { name: 'Entregue' })).toHaveCount(0);
    const menuBounds = await menu.evaluate((element) => {
      const menu = element.getBoundingClientRect();
      const sidebar = document.querySelector('.sidebar')!.getBoundingClientRect();
      return {
        top: menu.top,
        bottom: menu.bottom,
        left: menu.left,
        right: menu.right,
        sidebarTop: sidebar.top,
        viewportWidth: document.documentElement.clientWidth,
        viewportHeight: document.documentElement.clientHeight,
      };
    });
    expect(menuBounds.top).toBeGreaterThanOrEqual(0);
    expect(menuBounds.bottom).toBeLessThanOrEqual(
      menuBounds.viewportWidth < 768 ? menuBounds.sidebarTop : menuBounds.viewportHeight,
    );
    expect(menuBounds.left).toBeGreaterThanOrEqual(0);
    expect(menuBounds.right).toBeLessThanOrEqual(menuBounds.viewportWidth);
    await page.screenshot({ path: testInfo.outputPath('status-menu.png') });

    await menu.getByRole('menuitem', { name: 'Cancelar OS' }).click();
    await expect(menu.getByLabel('Motivo do cancelamento')).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Confirmar cancelamento' })).toBeDisabled();
    await menu.getByLabel('Motivo do cancelamento').fill('Peça indisponível');
    const statusRequest = page.waitForRequest((request) =>
      request.url().includes('/rpc/change_service_order_status'),
    );
    await menu.getByRole('button', { name: 'Confirmar cancelamento' }).click();
    const request = await statusRequest;
    expect(request.postDataJSON()).toMatchObject({
      expected_status: 'em_reparo',
      target_status: 'cancelada',
      target_observations: 'Peça indisponível',
    });
    await expect(orderCard.getByRole('button', { name: /Alterar status da OS/ })).toContainText(
      'Cancelada',
    );
    await expect(orderCard).toHaveAttribute('data-status', 'cancelada');
    await expect(orderCard.getByRole('button', { name: /Alterar status da OS/ })).toHaveAttribute(
      'data-status',
      'cancelada',
    );
    await expect(orderCard).toHaveCSS('border-left-width', '5px');
  });

  test('reabre uma OS cancelada por qualquer status fixo', async ({ page }) => {
    await page.goto('/ordens');
    await page.getByRole('button', { name: /Lixeira/ }).click();
    const orderCard = page.locator('.order-item').filter({ hasText: '#00200' });
    await orderCard.getByRole('button', { name: /Alterar status da OS/ }).click();
    const menu = page.getByRole('menu', { name: 'Status da OS 00200' });
    const statusRequest = page.waitForRequest((request) => request.url().includes('/rpc/change_service_order_status'));
    await menu.getByRole('menuitemradio', { name: 'Aguardando Peça' }).click();
    const request = await statusRequest;
    expect(request.postDataJSON()).toMatchObject({ expected_status: 'cancelada', target_status: 'aguardando_peca' });
  });
});
