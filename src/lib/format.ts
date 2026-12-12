export type AppLang = 'en' | 'ar';

export function getCurrencyDisplaySymbol(code: string, lang: AppLang = 'en'): string {
  const upper = (code || 'YER').trim().toUpperCase();
  if (lang === 'ar') {
    if (upper === 'YER') return 'ر.ي';
    if (upper === 'SAR') return 'ر.س';
    if (upper === 'USD') return '$';
  }
  if (upper === 'USD') return '$';
  return upper;
}

export function formatMoney(
  amount: number | string | null | undefined,
  currency = 'YER',
  lang: AppLang = 'en'
): string {
  const num = Number(amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const code = (currency || 'YER').trim().toUpperCase();
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);

  if (lang === 'ar') {
    const sym = getCurrencyDisplaySymbol(code, 'ar');
    return `${formatted} ${sym}`;
  }
  if (code === 'USD') {
    return `$${formatted}`;
  }
  return `${code} ${formatted}`;
}

export function formatNumber(value: number | string | null | undefined, decimals = 0): string {
  const num = Number(value ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function formatMoneyParts(
  amount: number | string | null | undefined,
  currency = 'YER',
  lang: AppLang = 'en'
): { currency: string; value: string } {
  const num = Number(amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const code = (currency || 'YER').trim().toUpperCase();
  const value = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
  return { currency: getCurrencyDisplaySymbol(code, lang), value };
}

export function getTodayInTimezone(timeZone?: string | null): string {
  const tz = timeZone && timeZone.trim() ? timeZone.trim() : 'Asia/Aden';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Aden',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }
}

export function formatDisplayDate(
  ymd: string | null | undefined,
  lang: AppLang = 'en'
): string {
  if (!ymd) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!match) return ymd;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month, day));
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-YE-u-nu-latn' : 'en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatShortDate(
  ymd: string | null | undefined,
  lang: AppLang = 'en'
): string {
  if (!ymd) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!match) return ymd;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month, day));
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-YE-u-nu-latn' : 'en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  }).format(date);
}

export function formatTimestamp(
  iso: string | null | undefined,
  timeZone?: string | null,
  lang: AppLang = 'en'
): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-YE-u-nu-latn' : 'en-GB', {
      timeZone: timeZone || 'Asia/Aden',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function addDaysYMD(ymd: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return ymd;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function getMonthStartYMD(ymd: string): string {
  return `${ymd.slice(0, 7)}-01`;
}

export function getMonthEndYMD(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m, 0));
  return dt.toISOString().slice(0, 10);
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return dt.toISOString().slice(0, 7);
}

export function formatYearMonthLabel(yearMonth: string, lang: AppLang = 'en'): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-YE-u-nu-latn' : 'en-GB', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export function formatShortMonthLabel(yearMonth: string, lang: AppLang = 'en'): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-YE-u-nu-latn' : 'en-GB', {
    timeZone: 'UTC',
    month: 'short',
  }).format(dt);
}

export function getLastNMonths(
  todayYmd: string,
  count: number,
  lang: AppLang = 'en'
): { ym: string; label: string; from: string; to: string }[] {
  const currentYm = todayYmd.slice(0, 7);
  const result: { ym: string; label: string; from: string; to: string }[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const ym = shiftYearMonth(currentYm, -i);
    const from = `${ym}-01`;
    const to = ym === currentYm ? todayYmd : getMonthEndYMD(ym);
    result.push({
      ym,
      label: formatShortMonthLabel(ym, lang),
      from,
      to,
    });
  }
  return result;
}

function normalizeErrorText(msg: string): string {
  const trimmed = msg.trim();
  if (/^failed to fetch$/i.test(trimmed) || /networkerror|load failed|fetch failed/i.test(trimmed)) {
    return 'Unable to reach server (Failed to fetch). Check your internet connection and Supabase configuration.';
  }
  return trimmed;
}

export function extractErrorMessage(err: unknown): string {
  if (!err) return 'An unexpected error occurred.';
  if (typeof err === 'string') return normalizeErrorText(err);
  if (typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    if (typeof obj.message === 'string' && obj.message.trim()) return normalizeErrorText(obj.message);
    if (typeof obj.error_description === 'string' && obj.error_description.trim()) {
      return normalizeErrorText(obj.error_description);
    }
    if (typeof obj.details === 'string' && obj.details.trim()) return normalizeErrorText(obj.details);
  }
  return 'An unexpected error occurred.';
}

export function sanitizePhoneForWhatsApp(phone: string | null | undefined): string {
  if (!phone) return '';
  return phone.replace(/\D/g, '');
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
