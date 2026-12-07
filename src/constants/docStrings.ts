export type DocLanguage = 'en' | 'ar';

const DOC_LANG_STORAGE_KEY = 'johar_doc_lang';

export function getSavedDocLanguage(): DocLanguage {
  try {
    const val = window.localStorage.getItem(DOC_LANG_STORAGE_KEY);
    return val === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
}

export function saveDocLanguage(lang: DocLanguage): void {
  try {
    window.localStorage.setItem(DOC_LANG_STORAGE_KEY, lang);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export interface DocLabelSet {
  langButtonEn: string;
  langButtonAr: string;
  langSelectorAria: string;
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
  voidWatermark: string;
  subtotal: string;
  discount: string;
  vat: string;
  grandTotal: string;
  amountPaid: string;
  balanceDue: string;
  pageOf: (page: number, totalPages: number) => string;
}

export const docStrings: Record<DocLanguage, DocLabelSet> = {
  en: {
    langButtonEn: 'Eng',
    langButtonAr: 'Arb',
    langSelectorAria: 'Document language',
    taxInvoiceHeading: 'TAX INVOICE',
    invoiceHeading: 'INVOICE',
    quotationHeading: 'QUOTATION',
    trnLabel: 'TRN',
    invoiceNumber: 'Invoice #',
    invoiceDate: 'Invoice date',
    dueDate: 'Due date',
    poReference: 'Customer PO / ref',
    quoteNumber: 'Quote #',
    quoteDate: 'Quote date',
    validUntil: 'Valid until',
    billTo: 'Bill to',
    description: 'Description',
    qty: 'Qty',
    unit: 'Unit',
    unitPrice: 'Unit price',
    lineTotal: 'Total',
    bankDetails: 'Bank details',
    notes: 'Notes',
    voidReason: 'Void reason',
    voidWatermark: 'VOID',
    subtotal: 'Subtotal',
    discount: 'Discount',
    vat: 'VAT',
    grandTotal: 'Grand total',
    amountPaid: 'Amount paid',
    balanceDue: 'Balance due',
    pageOf: (page, totalPages) => `Page ${page} of ${totalPages}`,
  },
  ar: {
    langButtonEn: 'Eng',
    langButtonAr: 'Arb',
    langSelectorAria: 'لغة المستند',
    taxInvoiceHeading: 'فاتورة ضريبية',
    invoiceHeading: 'فاتورة',
    quotationHeading: 'عرض سعر',
    trnLabel: 'الرقم الضريبي',
    invoiceNumber: 'رقم الفاتورة',
    invoiceDate: 'تاريخ الفاتورة',
    dueDate: 'تاريخ الاستحقاق',
    poReference: 'مرجع أمر الشراء',
    quoteNumber: 'رقم العرض',
    quoteDate: 'تاريخ العرض',
    validUntil: 'صالح حتى',
    billTo: 'فاتورة إلى',
    description: 'الوصف',
    qty: 'الكمية',
    unit: 'الوحدة',
    unitPrice: 'سعر الوحدة',
    lineTotal: 'الإجمالي',
    bankDetails: 'التفاصيل البنكية',
    notes: 'ملاحظات',
    voidReason: 'سبب الإلغاء',
    voidWatermark: 'ملغاة',
    subtotal: 'المجموع الفرعي',
    discount: 'الخصم',
    vat: 'ضريبة القيمة المضافة',
    grandTotal: 'الإجمالي النهائي',
    amountPaid: 'المبلغ المدفوع',
    balanceDue: 'المبلغ المتبقي',
    pageOf: (page, totalPages) => `صفحة ${page} من ${totalPages}`,
  },
};

export function formatDocDate(ymd: string | null | undefined, lang: DocLanguage): string {
  if (!ymd) return lang === 'ar' ? '-' : '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!match) return ymd;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month, day));
  if (lang === 'ar') {
    return new Intl.DateTimeFormat('ar-YE-u-nu-latn', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(date);
  }
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function buildInvoiceWhatsAppMessage(params: {
  lang: DocLanguage;
  customerName: string;
  invoiceNumber: string;
  totalFormatted: string;
  dueDateFormatted: string;
  isPaid: boolean;
  businessName: string;
}): string {
  const { lang, customerName, invoiceNumber, totalFormatted, dueDateFormatted, isPaid, businessName } =
    params;
  const namePart = customerName.trim();
  if (lang === 'ar') {
    if (isPaid) {
      return `مرحباً ${namePart}، شكراً لسدادكم الفاتورة رقم ${invoiceNumber} بمبلغ ${totalFormatted}. - ${businessName}`;
    }
    return `مرحباً ${namePart}، فاتورة رقم ${invoiceNumber} بمبلغ ${totalFormatted}، تاريخ الاستحقاق ${dueDateFormatted}. شكراً لتعاملكم - ${businessName}`;
  }
  if (isPaid) {
    return `Hello ${namePart}, thank you for your payment on invoice ${invoiceNumber} for ${totalFormatted}. - ${businessName}`;
  }
  return `Hello ${namePart}, invoice ${invoiceNumber} for ${totalFormatted} is due on ${dueDateFormatted}. Thank you - ${businessName}`;
}

export function buildQuoteWhatsAppMessage(params: {
  lang: DocLanguage;
  customerName: string;
  quoteNumber: string;
  totalFormatted: string;
  validUntilFormatted: string;
  businessName: string;
}): string {
  const { lang, customerName, quoteNumber, totalFormatted, validUntilFormatted, businessName } =
    params;
  const namePart = customerName.trim();
  if (lang === 'ar') {
    return `مرحباً ${namePart}، عرض السعر رقم ${quoteNumber} بمبلغ ${totalFormatted} صالح حتى ${validUntilFormatted}. شكراً لتعاملكم - ${businessName}`;
  }
  return `Hello ${namePart}, quotation ${quoteNumber} for ${totalFormatted} is valid until ${validUntilFormatted}. Thank you - ${businessName}`;
}
