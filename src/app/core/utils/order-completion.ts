import type { ServiceOrder } from '../services/service-orders';

const shopDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function completionDateToday(now = new Date()): string {
  return shopDate.format(now);
}

export function formatCompletionDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

export function isCompletionOverdue(
  order: Pick<ServiceOrder, 'completion_due_on' | 'status'>,
  today: string,
): boolean {
  return (
    !!order.completion_due_on &&
    order.completion_due_on < today &&
    order.status !== 'pronta' &&
    order.status !== 'pago' &&
    order.status !== 'entregue' &&
    order.status !== 'cancelada'
  );
}
