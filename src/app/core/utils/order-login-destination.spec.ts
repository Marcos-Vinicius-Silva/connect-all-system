import { orderLoginDestination } from './order-login-destination';

describe('Destino de login do QR da OS', () => {
  const order = '11111111-1111-4111-8111-111111111111';
  const company = '22222222-2222-4222-8222-222222222222';

  it('preserva a rota da OS e a loja impressas na etiqueta', () => {
    const target = `/ordens/${order}?loja=${company}`;
    expect(orderLoginDestination(target)).toBe(target);
    expect(orderLoginDestination(`/ordens/${order}`)).toBe(`/ordens/${order}`);
  });

  it('rejeita destinos fora da rota da OS', () => {
    expect(orderLoginDestination('https://example.com')).toBeUndefined();
    expect(orderLoginDestination(`//example.com/ordens/${order}`)).toBeUndefined();
    expect(orderLoginDestination(`/ordens/${order}?next=https://example.com`)).toBeUndefined();
    expect(orderLoginDestination(`/ordens/${order}\n`)).toBeUndefined();
  });
});
