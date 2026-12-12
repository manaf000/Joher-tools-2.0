import { Link } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { normalizeCurrency } from '../lib/currency';
import {
  formatDisplayDate,
  formatMoney,
  formatNumber,
  sanitizePhoneForWhatsApp,
} from '../lib/format';
import { translations } from '../constants/translations';
import type { DocumentPrintPayload, VatMode } from '../types/database';
import { UrgencyBadge } from './StatusBadge';

export function buildDocumentWhatsAppUrl({
  kind,
  payload,
  lang,
}: {
  kind: 'invoice' | 'quote' | 'order';
  payload: DocumentPrintPayload;
  lang: 'en' | 'ar';
}): string {
  const copy = translations[lang].print;
  const doc = payload.document;
  const curr = normalizeCurrency(doc.currency);
  const biz =
    lang === 'ar'
      ? payload.business.business_name_ar || payload.business.business_name || 'جوهر تولز'
      : payload.business.business_name || 'Joher Tools';
  const custName =
    lang === 'ar'
      ? payload.customer.name_ar || payload.customer.name
      : payload.customer.name;
  const docNumber =
    kind === 'invoice'
      ? doc.invoice_number
      : kind === 'quote'
        ? doc.quote_number
        : doc.order_number;

  const lines = [
    `${copy.whatsappGreeting} ${custName},`,
    `*${biz}*`,
    `${copy.whatsappDocument}: ${docNumber || ''}`,
    `${copy.whatsappTotal}: ${formatMoney(doc.total, curr, lang)}`,
  ];

  if (kind === 'invoice') {
    const balance =
      doc.status === 'void'
        ? 0
        : Math.max(0, Number(doc.total || 0) - Number(doc.amount_paid || 0));
    lines.push(`${copy.whatsappBalance}: ${formatMoney(balance, curr, lang)}`);
    if (doc.due_date) {
      lines.push(`${copy.whatsappDueDate}: ${formatDisplayDate(doc.due_date, lang)}`);
    }
  } else if (kind === 'quote' && doc.valid_until) {
    lines.push(`${copy.whatsappValidUntil}: ${formatDisplayDate(doc.valid_until, lang)}`);
  }

  const rawPhone = payload.customer.whatsapp || payload.customer.phone;
  const digits = sanitizePhoneForWhatsApp(rawPhone);
  const encoded = encodeURIComponent(lines.join('\n'));
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function DocumentPrintView({
  kind,
  payload,
  docLang,
  customFooter,
}: {
  kind: 'invoice' | 'quote' | 'order';
  payload: DocumentPrintPayload;
  docLang: 'en' | 'ar';
  customFooter?: string | null;
}) {
  const { t } = useLanguage();
  const copy = translations[docLang].print;
  const vatCopy = translations[docLang].vatModes;
  const { business, customer, document: doc, items, payment_label } = payload;

  const curr = normalizeCurrency(doc.currency);
  const isTaxInvoice = Boolean(business.tax_number && business.tax_number.trim());
  const heading =
    kind === 'quote'
      ? copy.quotation
      : kind === 'order'
        ? copy.order
        : isTaxInvoice
          ? copy.taxInvoice
          : copy.invoice;

  const docNumber =
    kind === 'invoice'
      ? doc.invoice_number
      : kind === 'quote'
        ? doc.quote_number
        : doc.order_number;

  const docDate =
    kind === 'invoice'
      ? doc.invoice_date
      : kind === 'quote'
        ? doc.quote_date
        : doc.order_date;

  const balanceDue =
    doc.status === 'void'
      ? 0
      : Math.max(0, Number(doc.total || 0) - Number(doc.amount_paid || 0));

  const vatMode: VatMode = doc.vat_mode || (Number(doc.vat_rate || 0) > 0 ? 'exclusive' : 'none');
  const footerText = customFooter?.trim() || business.invoice_footer?.trim() || '';

  return (
    <article
      className="print-a4-sheet"
      dir={docLang === 'ar' ? 'rtl' : 'ltr'}
      lang={docLang}
    >
      {doc.status === 'void' && (
        <div className="void-watermark" aria-hidden="true">
          {copy.paymentLabels.void}
        </div>
      )}

      <div className="invoice-doc-header">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em' }}>
              {heading}
            </h2>
            {payment_label && (
              <span
                className={`status-badge ${
                  payment_label === 'paid_full'
                    ? 'status-paid'
                    : payment_label === 'paid_partial'
                      ? 'status-partial'
                      : payment_label === 'void'
                        ? 'status-void'
                        : 'status-credit'
                }`}
              >
                {copy.paymentLabels[payment_label]}
              </span>
            )}
            <UrgencyBadge urgency={doc.urgency} />
          </div>

          <div style={{ fontWeight: 700, fontSize: 16 }}>
            {docLang === 'ar'
              ? business.business_name_ar || business.business_name || t.appNameAr
              : business.business_name || t.appName}
          </div>
          {business.business_name_ar && business.business_name && (
            <div className="caption">
              {docLang === 'ar' ? business.business_name : business.business_name_ar}
            </div>
          )}
          {business.legal_name && <div className="caption">{business.legal_name}</div>}
          {(docLang === 'ar' ? business.address_ar || business.address : business.address) && (
            <div className="caption">
              {docLang === 'ar' ? business.address_ar || business.address : business.address}
            </div>
          )}
          <div className="caption">
            {business.phone && <bdi dir="ltr">{business.phone}</bdi>}
            {business.phone && business.email ? ' · ' : ''}
            {business.email && <bdi dir="ltr">{business.email}</bdi>}
          </div>
          {business.tax_number && (
            <div className="caption" style={{ fontWeight: 700, color: '#111827' }}>
              {copy.trn}: <bdi dir="ltr">{business.tax_number}</bdi>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 230 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
            <span className="caption">{copy.docNumber}</span>
            <strong className="tabular-nums">
              <bdi dir="ltr">{docNumber || '—'}</bdi>
            </strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
            <span className="caption">{copy.docDate}</span>
            <span className="tabular-nums">{formatDisplayDate(docDate, docLang)}</span>
          </div>
          {kind === 'invoice' && doc.due_date && (
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <span className="caption">{copy.dueDate}</span>
              <span className="tabular-nums">{formatDisplayDate(doc.due_date, docLang)}</span>
            </div>
          )}
          {kind === 'quote' && doc.valid_until && (
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <span className="caption">{copy.validUntil}</span>
              <span className="tabular-nums">{formatDisplayDate(doc.valid_until, docLang)}</span>
            </div>
          )}
          {kind === 'order' && doc.expected_date && (
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <span className="caption">{copy.expectedDate}</span>
              <span className="tabular-nums">{formatDisplayDate(doc.expected_date, docLang)}</span>
            </div>
          )}
          {(doc.po_reference || doc.customer_po_reference) && (
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <span className="caption">{copy.poRef}</span>
              <bdi dir="ltr">{doc.po_reference || doc.customer_po_reference}</bdi>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
            <span className="caption">{translations[docLang].common.currency}</span>
            <strong dir="ltr">{curr}</strong>
          </div>
        </div>
      </div>

      <div style={{ paddingBlock: 18, borderBottom: '1px solid var(--border-hairline)' }}>
        <div className="caption" style={{ fontWeight: 700, marginBottom: 4 }}>
          {copy.billTo}
        </div>
        <div style={{ fontWeight: 700, fontSize: 16 }}>
          {customer.id ? (
            <Link to={`/customers/${customer.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
              {docLang === 'ar' ? customer.name_ar || customer.name : customer.name}
            </Link>
          ) : docLang === 'ar' ? (
            customer.name_ar || customer.name
          ) : (
            customer.name
          )}
        </div>
        {customer.company_name && <div className="caption">{customer.company_name}</div>}
        {(customer.address || customer.city) && (
          <div className="caption">{[customer.address, customer.city].filter(Boolean).join(', ')}</div>
        )}
        {customer.phone && (
          <div className="caption">
            <bdi dir="ltr">{customer.phone}</bdi>
          </div>
        )}
        {customer.tax_number && (
          <div className="caption">
            {copy.trn}: <bdi dir="ltr">{customer.tax_number}</bdi>
          </div>
        )}
      </div>

      <div style={{ overflowX: 'auto', marginBlock: 18 }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>{copy.itemCol}</th>
              <th className="text-end">{copy.qtyCol}</th>
              <th>{copy.unitCol}</th>
              <th className="text-end">{copy.unitPriceCol}</th>
              <th className="text-end">{copy.totalCol}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id || item.line_no}>
                <td className="tabular-nums">{item.line_no}</td>
                <td>
                  <div style={{ fontWeight: 600 }}>{item.description}</div>
                  {item.size_label && (
                    <div className="caption">
                      {copy.sizeCol}: {item.size_label}
                    </div>
                  )}
                </td>
                <td className="text-end tabular-nums">{formatNumber(item.quantity, 2)}</td>
                <td>{item.unit || '—'}</td>
                <td className="text-end tabular-nums">
                  {formatMoney(item.unit_price, curr, docLang)}
                </td>
                <td className="text-end tabular-nums" style={{ fontWeight: 700 }}>
                  {formatMoney(item.line_total, curr, docLang)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: 24,
          paddingBlockStart: 16,
          borderTop: '1px solid var(--border-hairline)',
        }}
      >
        <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {kind === 'invoice' && business.bank_details && (
            <div>
              <div className="caption" style={{ fontWeight: 700 }}>
                {copy.bankDetails}
              </div>
              <div style={{ fontSize: 13, whiteSpace: 'pre-line' }}>{business.bank_details}</div>
            </div>
          )}
          {doc.notes && (
            <div>
              <div className="caption" style={{ fontWeight: 700 }}>
                {copy.notes}
              </div>
              <div style={{ fontSize: 13, whiteSpace: 'pre-line' }}>{doc.notes}</div>
            </div>
          )}
          {doc.status === 'void' && doc.void_reason && (
            <div className="alert-banner alert-error">{doc.void_reason}</div>
          )}
          {doc.status === 'cancelled' && doc.cancel_reason && (
            <div className="alert-banner alert-error">{doc.cancel_reason}</div>
          )}
        </div>

        <div className="invoice-totals-box">
          <div className="invoice-total-row">
            <span>{copy.subtotal}</span>
            <span className="tabular-nums">{formatMoney(doc.subtotal, curr, docLang)}</span>
          </div>
          {Number(doc.discount_amount) > 0 && (
            <div className="invoice-total-row">
              <span>{copy.discount}</span>
              <span className="tabular-nums">-{formatMoney(doc.discount_amount, curr, docLang)}</span>
            </div>
          )}
          {vatMode !== 'none' && Number(doc.vat_rate || 0) > 0 && (
            <div className="invoice-total-row">
              <span>
                {copy.vat} ({formatNumber(doc.vat_rate, 0)}%
                {vatMode === 'inclusive' ? ` ${vatCopy.includedShort}` : ''})
              </span>
              <span className="tabular-nums">{formatMoney(doc.vat_amount, curr, docLang)}</span>
            </div>
          )}
          <div className="invoice-total-row is-grand">
            <span>{copy.grandTotal}</span>
            <span className="tabular-nums">{formatMoney(doc.total, curr, docLang)}</span>
          </div>

          {kind === 'invoice' && (
            <>
              <div className="invoice-total-row">
                <span>{copy.amountPaid}</span>
                <span className="tabular-nums">{formatMoney(doc.amount_paid ?? 0, curr, docLang)}</span>
              </div>
              <div className="invoice-total-row" style={{ fontWeight: 800 }}>
                <span>{copy.balanceDue}</span>
                <span className="tabular-nums">{formatMoney(balanceDue, curr, docLang)}</span>
              </div>
            </>
          )}
        </div>
      </div>

      {footerText && (
        <div
          className="caption"
          style={{
            marginBlockStart: 28,
            paddingBlockStart: 14,
            borderTop: '1px solid var(--border-hairline)',
            textAlign: 'center',
            whiteSpace: 'pre-line',
          }}
        >
          {footerText}
        </div>
      )}
    </article>
  );
}
