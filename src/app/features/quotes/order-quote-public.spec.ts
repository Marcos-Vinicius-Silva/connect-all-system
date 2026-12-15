import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { OrderQuotes, type PublicQuote } from '../../core/services/order-quotes';

describe('Aprovação pública de orçamento', () => {
  const token = '11111111-1111-4111-8111-111111111111';
  const quote: PublicQuote = {
    company_name: 'Assistência de Teste',
    order_number: 12,
    revision: 1,
    items: [
      {
        kind: 'part',
        description: 'Peça de teste',
        quantity: 2,
        cents: 10000,
        similar_cents: 7500,
      },
      { kind: 'labor', description: 'Instalação', quantity: 1, cents: 5000, similar_cents: null },
    ],
    state: 'pending',
    answered_at: null,
    similar_items: null,
    approved_total: null,
  };

  it('soma a opção similar escolhida e registra os índices da aprovação', async () => {
    const lookup = vi
      .fn()
      .mockResolvedValueOnce(quote)
      .mockResolvedValueOnce({
        ...quote,
        state: 'approved',
        similar_items: [0],
        approved_total: 20000,
      });
    const answer = vi.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), { provide: OrderQuotes, useValue: { lookup, answer } }],
    });

    const harness = await RouterTestingHarness.create(`/orcamento#${token}`);
    await harness.fixture.whenStable();
    const page = harness.routeNativeElement!;
    const choice = page.querySelector('select')!;
    choice.value = 'similar';
    choice.dispatchEvent(new Event('change'));
    harness.detectChanges();

    expect(page.textContent).toContain('200,00');
    page.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(answer).toHaveBeenCalledWith(token, 'approved', [0]);
    expect(page.textContent).toContain('Total aprovado');
  });
});
