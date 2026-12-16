import { expect, test } from '@playwright/test';

test.describe('Acesso público e responsividade', () => {
  test('publica os metadados do ícone para prévias de links', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Connect All System');
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://connect-all-system.vercel.app/app-icon-social.png?v=1');
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary');
  });

  test('exibe a seleção de unidade sem quebrar a aplicação', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto('/lojas');
    await expect(page.getByRole('heading', { name: 'Selecione sua unidade' })).toBeVisible();
    await expect(page.getByAltText('Connect All System')).toBeVisible();
    await expect(page.locator('body')).not.toBeEmpty();

    expect(
      pageErrors,
      'A aplicação não deve lançar erros JavaScript durante a inicialização',
    ).toEqual([]);
  });

  test('renderiza os campos de login e permite alternar o tema', async ({ page }) => {
    await page.goto('/login?loja=e2e-test&nome=Unidade%20de%20teste');

    await expect(page.getByRole('heading', { name: 'Acesse sua conta' })).toBeVisible();
    await expect(page.getByLabel('E-mail')).toBeVisible();
    await expect(page.getByLabel('Senha')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();

    const themeButton = page.getByRole('button', { name: /Ativar tema/ });
    await expect(themeButton).toBeVisible();
    const initialLabel = await themeButton.getAttribute('aria-label');
    await themeButton.click();
    await expect(themeButton).not.toHaveAttribute('aria-label', initialLabel ?? '');
  });

  test('não apresenta rolagem horizontal na viewport atual', async ({ page }) => {
    await page.goto('/lojas');
    await expect(page.getByRole('heading', { name: 'Selecione sua unidade' })).toBeVisible();

    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(
      dimensions.content,
      `A página excedeu a largura da tela: conteúdo=${dimensions.content}px, viewport=${dimensions.viewport}px`,
    ).toBeLessThanOrEqual(dimensions.viewport + 1);
  });
  test('mostra aviso para link público de aceite inválido', async ({ page }) => {
    await page.goto('/aceite#token-invalido');

    await expect(page.getByRole('heading', { name: 'Confirmação da OS' })).toBeVisible();
    await expect(page.getByText(/Link de confirmação indisponível/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Confirmar' })).toHaveCount(0);
  });

  test('exibe e confirma um aceite de entrada com dados simulados', async ({ page }) => {
    const token = '11111111-1111-4111-8111-111111111111';
    const acceptance = {
      company_name: 'Connect Loja de Teste',
      order_number: 42,
      stage: 'intake',
      device_model: 'Celular de teste',
      accessories: 'Carregador',
      checks: { power: 'ok', screen: 'fault', charging: 'ok' },
      terms: 'Confirmo os dados simulados do aparelho e os testes de entrada.',
      confirmed_at: null,
      is_open: true,
    };
    let confirmationRequest: Record<string, unknown> | null = null;
    const corsHeaders = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    };

    await page.route('**/rest/v1/rpc/**', async (route) => {
      const request = route.request();
      const url = request.url();

      if (request.method() === 'OPTIONS') {
        await route.fulfill({ status: 204, headers: corsHeaders });
      } else if (url.endsWith('/read_public_order_acceptance')) {
        await route.fulfill({ json: [acceptance], headers: corsHeaders });
      } else if (url.endsWith('/confirm_order_acceptance')) {
        confirmationRequest = request.postDataJSON() as Record<string, unknown>;
        acceptance.confirmed_at = '2026-12-16T12:00:00Z';
        acceptance.is_open = false;
        await route.fulfill({ status: 204, headers: corsHeaders });
      } else {
        await route.fulfill({ status: 404, headers: corsHeaders });
      }
    });

    await page.goto(`/aceite#${token}`);

    await expect(page.getByRole('heading', { name: 'Aceite de entrada' })).toBeVisible();
    await expect(page.getByText('Connect Loja de Teste · OS 00042')).toBeVisible();
    await expect(page.getByText('Celular de teste')).toBeVisible();
    await expect(page.getByText('Carregador')).toBeVisible();
    await expect(page.getByText('Tela e toque · Com falha')).toBeVisible();

    const confirmButton = page.getByRole('button', { name: 'Confirmar', exact: true });
    await expect(confirmButton).toBeDisabled();
    await page.getByLabel('Nome completo').fill('Cliente de Teste');
    await expect(confirmButton).toBeDisabled();
    await page.getByRole('checkbox').check();
    await expect(confirmButton).toBeEnabled();
    await confirmButton.click();

    await expect(page.getByText('Confirmação registrada')).toBeVisible();
    expect(confirmationRequest).toMatchObject({
      link_token: token,
      signer: 'Cliente de Teste',
      agreed: true,
    });
  });
});
