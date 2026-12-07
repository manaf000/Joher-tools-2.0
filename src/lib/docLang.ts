import { formatDisplayDate, formatMoney, sanitizePhoneForWhatsApp } from './format';
import { strings } from '../constants/strings.en';
import type { Invoice, Quote, Settings } from '../types/database';

export type DocumentLanguage = 'en' | 'ar';

export interface DocCopy {
  taxInvoiceHeading: string;
  invoiceHeading: string;
  quotationHeading: string;
  trnLabel: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  poReference: string;
  quoteNumber: string;
  quoteDate: string;
  validUntil: string;
  billTo: string;
  description: string;
  qty: string;
  unit: string;
  unitPrice: string;
  lineTotal: string;
  bankDetails: string;
  notes: string;
  voidReason: string;
  voidStamp: string;
  subtotal: string;
  discount: string;
  vat: string;
  grandTotal: string;
  amountPaid: string;
  balanceDue: string;
  pageLabel: (page: number, total: number) => string;
}

export const docTranslations: Record<DocumentLanguage, DocCopy> = {
  en: {
    taxInvoiceHeading: strings.sales.taxInvoiceHeading,
    invoiceHeading: strings.sales.invoiceHeading,
    quotationHeading: strings.sales.quotationHeading,
    trnLabel: strings.sales.trnLabel,
    invoiceNumber: strings.sales.invoiceNumber,
    invoiceDate: strings.sales.invoiceDate,
    dueDate: strings.sales.dueDate,
    poReference: strings.sales.poReference,
    quoteNumber: strings.sales.quoteNumber,
    quoteDate: strings.sales.quoteDate,
    validUntil: strings.sales.validUntil,
    billTo: strings.sales.billTo,
    description: strings.sales.description,
    qty: strings.sales.qty,
    unit: strings.sales.unit,
    unitPrice: strings.sales.unitPrice,
    lineTotal: strings.sales.lineTotal,
    bankDetails: strings.sales.bankDetails,
    notes: strings.common.notes,
    voidReason: 'Void reason',
    voidStamp: 'VOID',
    subtotal: strings.sales.subtotal,
    discount: strings.sales.discount,
    vat: strings.sales.vat,
    grandTotal: strings.sales.grandTotal,
    amountPaid: strings.sales.amountPaid,
    balanceDue: strings.sales.balanceDue,
    pageLabel: (page, total) => `Page ${page} of ${total}`,
  },
  ar: {
    taxInvoiceHeading: 'فاتورة ضريبية',
    invoiceHeading: 'فاتورة',
    quotationHeading: 'عرض سعر',
    trnLabel: 'الرقم الضريبي',
    invoiceNumber: 'رقم الفاتورة',
    invoiceDate: 'تاريخ الفاتورة',
    dueDate: 'تاريخ الاستحقاق',
    poReference: 'مرجع طلب الشراء',
    quoteNumber: 'رقم عرض السعر',
    quoteDate: 'تاريخ العرض',
    validUntil: 'صالح حتى',
    billTo: 'فاتورة إلى',
    description: 'الوصف',
    qty: 'الكمية',
    unit: 'الوحدة',
    unitPrice: 'سعر الوحدة',
    lineTotal: 'الإجمالي',
    bankDetails: 'تفاصيل البنك',
    notes: 'ملاحظات',
    voidReason: 'سبب الإلغاء',
    voidStamp: 'ملغاة',
    subtotal: 'المجموع الفرعي',
    discount: 'الخصم',
    vat: 'ضريبة القيمة المضافة',
    grandTotal: 'الإجمالي النهائي',
    amountPaid: 'المبلغ المدفوع',
    balanceDue: 'المبلغ المتبقي',
    pageLabel: (page, total) => `صفحة ${page} من ${total}`,
  },
};

export function formatDocDate(ymd: string | null | undefined, lang: DocumentLanguage): string {
  if (!ymd) return '-';
  if (lang === 'en') return formatDisplayDate(ymd);
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!match) return ymd;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month, day));
  try {
    return new Intl.DateTimeFormat('ar-YE-u-nu-latn', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(date);
  } catch {
    return formatDisplayDate(ymd);
  }
}

export function containsArabic(text: string | null | undefined): boolean {
  if (!text) return false;
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(text);
}

export function buildInvoiceWhatsAppUrl(params: {
  invoice: Invoice;
  settings: Settings | null;
  currency: string;
  lang: DocumentLanguage;
}): string {
  const { invoice, settings, currency, lang } = params;
  const biz = settings?.business_name || strings.appName;
  const custName = invoice.customers?.name || '';
  const formattedTotal = formatMoney(invoice.total, currency).replace(/[\u00a0\u202f]/g, ' ');
  const balanceDue =
    invoice.status === 'void'
      ? 0
      : Math.max(0, Number(invoice.total) - Number(invoice.amount_paid));
  const formattedBalance = formatMoney(balanceDue, currency).replace(/[\u00a0\u202f]/g, ' ');
  const dueDateLabel = formatDocDate(invoice.due_date, lang);

  const text =
    lang === 'ar'
      ? `مرحباً ${custName ? `${custName}،` : ''}\nالفاتورة رقم ${invoice.invoice_number} بمبلغ ${formattedTotal} مستحقة بتاريخ ${dueDateLabel}.${
          balanceDue > 0 && balanceDue < Number(invoice.total)
            ? `\nالمبلغ المتبقي: ${formattedBalance}.`
            : ''
        }\nشكراً لكم - ${biz}`
      : `Hello ${custName ? `${custName},` : ''} invoice ${invoice.invoice_number} for ${formattedTotal} is due on ${dueDateLabel}.${
          balanceDue > 0 && balanceDue < Number(invoice.total)
            ? ` Balance due: ${formattedBalance}.`
            : ''
        } Thank you - ${biz}`;

  const phoneDigits = sanitizePhoneForWhatsApp(invoice.customers?.phone);
  return phoneDigits
    ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function buildQuoteWhatsAppUrl(params: {
  quote: Quote;
  settings: Settings | null;
  currency: string;
  lang: DocumentLanguage;
}): string {
  const { quote, settings, currency, lang } = params;
  const biz = settings?.business_name || strings.appName;
  const custName = quote.customers?.name || '';
  const formattedTotal = formatMoney(quote.total, currency).replace(/[\u00a0\u202f]/g, ' ');
  const validUntilLabel = formatDocDate(quote.valid_until, lang);

  const text =
    lang === 'ar'
      ? `مرحباً ${custName ? `${custName}،` : ''}\nعرض السعر رقم ${quote.quote_number} بمبلغ ${formattedTotal} صالح حتى ${validUntilLabel}.\nشكراً لكم - ${biz}`
      : `Hello ${custName ? `${custName},` : ''} quotation ${quote.quote_number} for ${formattedTotal} is valid until ${validUntilLabel}. Thank you - ${biz}`;

  const phoneDigits = sanitizePhoneForWhatsApp(quote.customers?.phone);
  return phoneDigits
    ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
}
