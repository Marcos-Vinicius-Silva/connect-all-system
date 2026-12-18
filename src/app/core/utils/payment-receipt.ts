export type DiscountType = 'amount' | 'percent';
export type PickupStatus = 'picked_up' | 'pending';

export interface ReceiptCalculationLeg {
  amountCents: number;
  feePercent: number;
}

export interface ReceiptCalculationInput {
  subtotalCents: number | null;
  alreadyReceivedCents: number;
  discountType: DiscountType;
  discountValue: number;
  legs: readonly ReceiptCalculationLeg[];
  passFeeToClient: boolean;
}

export interface ReceiptCalculation {
  discountCents: number;
  netTotalCents: number | null;
  balanceBeforeCents: number | null;
  principalNowCents: number;
  feesTotalCents: number;
  chargedNowCents: number;
  storeNetNowCents: number;
  totalToPayCents: number | null;
  remainingAfterCents: number | null;
  exceedsBalance: boolean;
  discountBelowReceived: boolean;
  discountExceedsSubtotal: boolean;
  willSettle: boolean;
}

export function calculateDiscountCents(
  subtotalCents: number | null,
  discountType: DiscountType,
  discountValue: number,
): number {
  if (subtotalCents === null || !Number.isFinite(discountValue) || discountValue <= 0) return 0;
  if (discountType === 'percent') {
    const clamped = Math.min(100, Math.max(0, discountValue));
    return Math.round((subtotalCents * clamped) / 100);
  }
  return Math.round(Math.max(0, discountValue) * 100);
}

export function calculateLegFeeCents(amountCents: number, feePercent: number): number {
  if (!Number.isFinite(amountCents) || amountCents <= 0) return 0;
  if (!Number.isFinite(feePercent) || feePercent <= 0) return 0;
  return Math.round((amountCents * Math.min(100, feePercent)) / 100);
}

export function calculateReceiptTotals(input: ReceiptCalculationInput): ReceiptCalculation {
  const rawDiscountCents = calculateDiscountCents(
    input.subtotalCents,
    input.discountType,
    input.discountValue,
  );
  const discountExceedsSubtotal =
    input.subtotalCents !== null &&
    (input.discountType === 'percent'
      ? input.discountValue > 100
      : rawDiscountCents > input.subtotalCents);
  const discountCents =
    input.subtotalCents === null ? 0 : Math.min(input.subtotalCents, rawDiscountCents);
  const netTotalCents =
    input.subtotalCents === null ? null : Math.max(0, input.subtotalCents - discountCents);
  const discountBelowReceived =
    netTotalCents !== null && netTotalCents < input.alreadyReceivedCents;
  const balanceBeforeCents =
    netTotalCents === null ? null : Math.max(0, netTotalCents - input.alreadyReceivedCents);

  let principalNowCents = 0;
  let feesTotalCents = 0;
  for (const leg of input.legs) {
    const cents = Number.isFinite(leg.amountCents) && leg.amountCents > 0 ? Math.round(leg.amountCents) : 0;
    principalNowCents += cents;
    feesTotalCents += calculateLegFeeCents(cents, leg.feePercent);
  }

  const chargedNowCents = input.passFeeToClient
    ? principalNowCents + feesTotalCents
    : principalNowCents;
  const storeNetNowCents = input.passFeeToClient
    ? principalNowCents
    : Math.max(0, principalNowCents - feesTotalCents);
  const totalToPayCents =
    balanceBeforeCents === null
      ? null
      : balanceBeforeCents + (input.passFeeToClient ? feesTotalCents : 0);
  const remainingAfterCents =
    balanceBeforeCents === null ? null : Math.max(0, balanceBeforeCents - principalNowCents);
  const exceedsBalance =
    balanceBeforeCents !== null && principalNowCents > balanceBeforeCents;
  const willSettle =
    netTotalCents !== null &&
    !discountBelowReceived &&
    !discountExceedsSubtotal &&
    input.alreadyReceivedCents + principalNowCents === netTotalCents;

  return {
    discountCents,
    netTotalCents,
    balanceBeforeCents,
    principalNowCents,
    feesTotalCents,
    chargedNowCents,
    storeNetNowCents,
    totalToPayCents,
    remainingAfterCents,
    exceedsBalance,
    discountBelowReceived,
    discountExceedsSubtotal,
    willSettle,
  };
}

export function parseMoneyToCents(raw: string | number | null | undefined): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw * 100) : 0;
  const normalized = String(raw ?? '')
    .trim()
    .replace(/\s+/g, '')
    .replace(',', '.');
  if (!normalized || !/^\d+(?:\.\d{0,2})?$/.test(normalized)) return 0;
  return Math.round(Number(normalized) * 100);
}

export function formatCentsInput(cents: number): string {
  return (Math.max(0, cents) / 100).toFixed(2);
}

export function todayBrasiliaDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function nowBrasiliaTime(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('hour')}:${get('minute')}`;
}

export function combineBrasiliaDateTime(date: string, time: string): string {
  const safeTime = /^\d{2}:\d{2}$/.test(time) ? time : '00:00';
  return `${date}T${safeTime}:00-03:00`;
}
