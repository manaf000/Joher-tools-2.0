import type { CurrencyCode, VatMode } from '../types/database';

export const CURRENCIES: CurrencyCode[] = ['YER', 'USD', 'SAR'];

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function normalizeCurrency(code?: string | null): CurrencyCode {
  const upper = (code || 'YER').trim().toUpperCase();
  if (upper === 'USD' || upper === 'SAR') return upper;
  return 'YER';
}

export function isCurrencyAvailable(
  code: CurrencyCode,
  rates: Record<CurrencyCode, number | null>
): boolean {
  if (code === 'YER') return true;
  const r = rates[code];
  return r !== null && r !== undefined && Number.isFinite(Number(r)) && Number(r) > 0;
}

export function getRateToYer(
  code: CurrencyCode,
  rates: Record<CurrencyCode, number | null>
): number | null {
  if (code === 'YER') return 1;
  const r = rates[code];
  if (r === null || r === undefined) return null;
  const num = Number(r);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function convertCurrency(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: Record<CurrencyCode, number | null>
): number | null {
  if (!Number.isFinite(amount)) return 0;
  if (from === to) return round2(amount);
  const fromRate = getRateToYer(from, rates);
  const toRate = getRateToYer(to, rates);
  if (fromRate === null || toRate === null) return null;
  return round2((amount * fromRate) / toRate);
}

export function calculateVatPreview(
  subtotal: number,
  discount: number,
  vatRate: number,
  vatMode: VatMode
): { subtotal: number; discount: number; taxable: number; vat: number; total: number } {
  const sub = round2(Math.max(0, subtotal));
  const disc = round2(Math.max(0, Math.min(sub, discount)));
  const net = round2(sub - disc);
  const rate = Math.max(0, Number.isFinite(vatRate) ? vatRate : 0);

  if (vatMode === 'none' || rate === 0) {
    return {
      subtotal: sub,
      discount: disc,
      taxable: net,
      vat: 0,
      total: net,
    };
  }

  if (vatMode === 'inclusive') {
    const taxable = round2(net / (1 + rate / 100));
    const vat = round2(net - taxable);
    return {
      subtotal: sub,
      discount: disc,
      taxable,
      vat,
      total: net,
    };
  }

  // exclusive
  const vat = round2(net * (rate / 100));
  const total = round2(net + vat);
  return {
    subtotal: sub,
    discount: disc,
    taxable: net,
    vat,
    total,
  };
}

export function sumByCurrency<T>(
  rows: T[],
  getCurrency: (row: T) => string | null | undefined,
  getAmount: (row: T) => number | string | null | undefined
): Partial<Record<CurrencyCode, number>> {
  const acc: Partial<Record<CurrencyCode, number>> = {};
  for (const row of rows) {
    const code = normalizeCurrency(getCurrency(row));
    const val = Number(getAmount(row) ?? 0);
    if (!Number.isFinite(val)) continue;
    acc[code] = round2((acc[code] ?? 0) + val);
  }
  return acc;
}
