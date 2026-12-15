import { completionDateToday, isCompletionOverdue } from './order-completion';

describe('Prazo de conclusão da OS', () => {
  it('vira o dia à meia-noite pelo horário de Brasília', () => {
    expect(completionDateToday(new Date('2026-12-08T02:59:00Z'))).toBe('2026-12-07');
    expect(completionDateToday(new Date('2026-12-08T03:00:00Z'))).toBe('2026-12-08');
  });

  it('sinaliza atraso somente para um reparo em aberto com data vencida', () => {
    const today = '2026-12-08';
    const order = { status: 'em_reparo', completion_due_on: '2026-12-07' } as const;
    expect(isCompletionOverdue(order, today)).toBe(true);
    expect(isCompletionOverdue({ ...order, status: 'pronta' }, today)).toBe(false);
    expect(isCompletionOverdue({ ...order, status: 'entregue' }, today)).toBe(false);
    expect(isCompletionOverdue({ ...order, status: 'cancelada' }, today)).toBe(false);
    expect(isCompletionOverdue({ ...order, completion_due_on: today }, today)).toBe(false);
    expect(isCompletionOverdue({ ...order, completion_due_on: null }, today)).toBe(false);
  });
});
