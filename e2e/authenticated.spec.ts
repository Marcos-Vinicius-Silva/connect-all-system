import { expect, test } from '@playwright/test';

const email = process.env['E2E_EMAIL'];
const password = process.env['E2E_PASSWORD'];
const storeId = process.env['E2E_STORE_ID'];
const storeName = process.env['E2E_STORE_NAME'] ?? 'Unidade de testes';

test.describe('Fluxos autenticados — somente leitura e abertura de formulários', () => {
  test.skip(
    !email || !password || !storeId,
    'Configure E2E_EMAIL, E2E_PASSWORD e E2E_STORE_ID com uma conta exclusiva de testes.',
  );

  test.beforeEach(async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto(
      `/login?loja=${encodeURIComponent(storeId!)}&nome=${encodeURIComponent(storeName)}`,
    );
    await page.getByLabel('E-mail').fill(email!);
    await page.getByLabel('Senha').fill(password!);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/dashboard(?:[?#]|$)/, { timeout: 30_000 });
    await expect(page.getByRole('heading', { name: 'Visão geral' })).toBeVisible();

    // Mantém a referência no contexto do teste para validar erros após a navegação.
    (page as typeof page & { __pageErrors?: string[] }).__pageErrors = pageErrors;
  });

  test('abre o dashboard e carrega a estrutura principal', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Ordens em aberto há mais tempo' })).toBeVisible();
    await expect(page.locator('body')).not.toBeEmpty();
  });

  test('abre clientes e o formulário sem salvar dados', async ({ page }) => {
    await page.goto('/clientes');
    await expect(page.getByRole('heading', { name: 'Clientes' })).toBeVisible();
    await page.getByRole('button', { name: 'Novo cliente' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Novo cliente' })).toBeVisible();
    await expect(page.getByLabel('Nome', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Fechar' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });

  test('abre ordens e o formulário de nova OS sem criar registros', async ({ page }) => {
    await page.goto('/ordens');
    await expect(page.getByRole('heading', { name: 'Ordens de serviço' })).toBeVisible();
    await page.getByRole('button', { name: /Nova ordem/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Nova Ordem de Serviço' })).toBeVisible();
    await page.getByRole('button', { name: 'Fechar' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });

  test('abre estoque e disponibiliza a busca', async ({ page }) => {
    await page.goto('/estoque');
    await expect(page.getByRole('heading', { name: 'Estoque de peças' })).toBeVisible();
    await expect(page.getByLabel('Buscar peça')).toBeVisible();
  });

  test('não apresenta erros JavaScript ou rolagem horizontal nas telas principais', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    for (const route of ['/dashboard', '/clientes', '/ordens', '/estoque']) {
      await page.goto(route);
      await expect(page.locator('body')).not.toBeEmpty();
      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        content: document.documentElement.scrollWidth,
      }));
      expect(
        dimensions.content,
        `${route} excedeu a largura da tela: conteúdo=${dimensions.content}px, viewport=${dimensions.viewport}px`,
      ).toBeLessThanOrEqual(dimensions.viewport + 1);
    }
    expect(pageErrors).toEqual([]);
  });
});
