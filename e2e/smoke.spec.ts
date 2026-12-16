import { expect, test } from '@playwright/test';

test.describe('Acesso público e responsividade', () => {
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
});
