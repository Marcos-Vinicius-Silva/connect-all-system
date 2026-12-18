import { describe, expect, it } from 'vitest';
import {
  calculateDiscountCents,
  calculateLegFeeCents,
  calculateReceiptTotals,
  combineBrasiliaDateTime,
  parseMoneyToCents,
} from './payment-receipt';

describe('payment-receipt', () => {
  it('calcula desconto percentual e em reais preservando centavos', () => {
    expect(calculateDiscountCents(15000, 'percent', 10)).toBe(1500);
    expect(calculateDiscountCents(15000, 'amount', 25.5)).toBe(2550);
    expect(calculateDiscountCents(null, 'percent', 10)).toBe(0);
  });

  it('calcula taxa absorvida pela loja sem alterar valor cobrado do cliente', () => {
    const result = calculateReceiptTotals({
      subtotalCents: 15000,
      alreadyReceivedCents: 0,
      discountType: 'amount',
      discountValue: 0,
      legs: [{ amountCents: 15000, feePercent: 5 }],
      passFeeToClient: false,
    });

    expect(result.netTotalCents).toBe(15000);
    expect(result.feesTotalCents).toBe(750);
    expect(result.chargedNowCents).toBe(15000);
    expect(result.storeNetNowCents).toBe(14250);
    expect(result.totalToPayCents).toBe(15000);
    expect(result.willSettle).toBe(true);
    expect(result.remainingAfterCents).toBe(0);
  });

  it('repassa taxa ao cliente mantendo a quitação do principal da OS', () => {
    const result = calculateReceiptTotals({
      subtotalCents: 15000,
      alreadyReceivedCents: 5000,
      discountType: 'percent',
      discountValue: 10,
      legs: [
        { amountCents: 5000, feePercent: 0 },
        { amountCents: 3500, feePercent: 4 },
      ],
      passFeeToClient: true,
    });

    expect(result.discountCents).toBe(1500);
    expect(result.netTotalCents).toBe(13500);
    expect(result.balanceBeforeCents).toBe(8500);
    expect(result.principalNowCents).toBe(8500);
    expect(result.feesTotalCents).toBe(140);
    expect(result.chargedNowCents).toBe(8640);
    expect(result.storeNetNowCents).toBe(8500);
    expect(result.totalToPayCents).toBe(8640);
    expect(result.willSettle).toBe(true);
  });

  it('sinaliza pagamento parcial, excesso de saldo e desconto abaixo do recebido', () => {
    const partial = calculateReceiptTotals({
      subtotalCents: 10000,
      alreadyReceivedCents: 2000,
      discountType: 'amount',
      discountValue: 0,
      legs: [{ amountCents: 3000, feePercent: 0 }],
      passFeeToClient: false,
    });
    expect(partial.willSettle).toBe(false);
    expect(partial.remainingAfterCents).toBe(5000);
    expect(partial.exceedsBalance).toBe(false);

    const exceeded = calculateReceiptTotals({
      subtotalCents: 10000,
      alreadyReceivedCents: 2000,
      discountType: 'amount',
      discountValue: 0,
      legs: [{ amountCents: 9000, feePercent: 0 }],
      passFeeToClient: false,
    });
    expect(exceeded.exceedsBalance).toBe(true);

    const invalidDiscount = calculateReceiptTotals({
      subtotalCents: 10000,
      alreadyReceivedCents: 6000,
      discountType: 'percent',
      discountValue: 50,
      legs: [],
      passFeeToClient: false,
    });
    expect(invalidDiscount.discountBelowReceived).toBe(true);
    expect(invalidDiscount.willSettle).toBe(false);
  });

  it('converte entradas monetárias, taxa por parcela e data/hora em Brasília', () => {
    expect(parseMoneyToCents('150,25')).toBe(15025);
    expect(parseMoneyToCents('80.5')).toBe(8050);
    expect(calculateLegFeeCents(10000, 3.5)).toBe(350);
    expect(combineBrasiliaDateTime('2026-12-17', '06:50')).toBe('2026-12-17T06:50:00-03:00');
  });
});
