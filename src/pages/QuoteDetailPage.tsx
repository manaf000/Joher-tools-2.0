import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  CreditCard,
  Download,
  FileText,
  MessageCircle,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { exportQuotePdf } from '../lib/pdfExport';
import { deleteSalesDocument, isDeletePermissionError } from '../lib/salesDelete';
import {
  addDaysYMD,
  extractErrorMessage,
  formatMoney,
  formatNumber,
} from '../lib/format';
import { strings } from '../constants/strings.en';
import { getPermissions } from '../lib/permissions';
import type { LineItemRecord, PaymentMethod, Quote } from '../types/database';
import { QuoteStatusBadge, isQuoteExpired } from '../components/StatusBadge';
import { ModalSheet } from '../components/ModalSheet';
import { DeleteSalesModal } from '../components/DeleteSalesModal';
import { MotionArticle, MotionDiv } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';
import {
  buildQuoteWhatsAppUrl,
  docTranslations,
  formatDocDate,
  type DocumentLanguage,
} from '../lib/docLang';

export function QuoteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { role, settings, currency, today } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const perms = getPermissions(role);
  const canAct = perms.canManageSalesDocs;
  const canDelete = perms.canDeleteSales;

  const [quote, setQuote] = useState<Quote | null>(null);
  const [items, setItems] = useState<LineItemRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [docLang, setDocLang] = useState<DocumentLanguage>('en');
  const [pdfBusy, setPdfBusy] = useState(false);
  const seqRef = useRef(0);

  const [statusConfirm, setStatusConfirm] = useState<'accepted' | 'rejected' | null>(null);
  const [convertKind, setConvertKind] = useState<'direct' | 'credit' | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [dueDate, setDueDate] = useState(() =>
    addDaysYMD(today, settings?.payment_terms_days ?? 30)
  );
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletePermMissing, setDeletePermMissing] = useState(false);

  const loadQuote = useCallback(async () => {
    if (!id) return;
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const sb = requireSupabase();
      const [qRes, itemsRes] = await Promise.all([
        sb
          .from('quotes')
          .select('*, customers(id, name, phone, address, city, tax_number, payment_terms_days)')
          .eq('id', id)
          .single(),
        sb
          .from('quote_items')
          .select('*')
          .eq('quote_id', id)
          .order('line_no', { ascending: true }),
      ]);
      if (seq !== seqRef.current) return;
      if (qRes.error) throw qRes.error;
      if (itemsRes.error) throw itemsRes.error;
      const qData = qRes.data as unknown as Quote & {
        customers?: { payment_terms_days?: number | null } | null;
      };
      setQuote(qData);
      setItems((itemsRes.data as LineItemRecord[]) || []);
      const terms = qData.customers?.payment_terms_days ?? settings?.payment_terms_days ?? 30;
      setDueDate(addDaysYMD(today, terms));
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(extractErrorMessage(err));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [id, settings?.payment_terms_days, today]);

  useEffect(() => {
    void loadQuote();
  }, [loadQuote]);

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="skeleton" style={{ height: 44, width: 260 }} />
        <div className="skeleton" style={{ height: 380 }} />
      </div>
    );
  }

  if (error || !quote) {
    return (
      <MotionDiv className="glass-card state-box" delay={0}>
        <p style={{ margin: 0, fontWeight: 700 }}>{error || 'Quote not found'}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <Link to="/sales?tab=quotes" className="btn btn-secondary">
            <ArrowLeft size={16} />
            {strings.common.back}
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => void loadQuote()}>
            {strings.common.retry}
          </button>
        </div>
      </MotionDiv>
    );
  }

  const expired = isQuoteExpired(quote.status, quote.valid_until, today);
  const canConvert = canAct && !expired && (quote.status === 'open' || quote.status === 'accepted');
  const canSetStatus = canAct && quote.status === 'open' && !expired;
  const copy = docTranslations[docLang];
  const waUrl = buildQuoteWhatsAppUrl({
    quote,
    settings,
    currency,
    lang: docLang,
  });

  const handleSetStatus = async () => {
    if (!statusConfirm || submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setActionError(null);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.rpc('set_quote_status', {
        p_quote_id: quote.id,
        p_status: statusConfirm,
      });
      if (err) throw err;
      showToast(
        statusConfirm === 'accepted' ? 'Quote accepted' : 'Quote rejected',
        'success'
      );
      setStatusConfirm(null);
      await loadQuote();
    } catch (err) {
      setActionError(extractErrorMessage(err));
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertKind || submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setActionError(null);
    try {
      const sb = requireSupabase();
      const { data: invoiceId, error: err } = await sb.rpc('convert_quote_to_invoice', {
        p_quote_id: quote.id,
        p_sale_type: convertKind,
        p_payment_method: convertKind === 'direct' ? paymentMethod : null,
        p_due_date: convertKind === 'credit' ? dueDate || null : today,
      });
      if (err) throw err;
      showToast('Quote converted to invoice', 'success');
      setConvertKind(null);
      navigate(`/invoices/${invoiceId}`);
    } catch (err) {
      setActionError(extractErrorMessage(err));
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleDeleteQuote = async () => {
    setDeleting(true);
    setDeleteError(null);
    setDeletePermMissing(false);
    try {
      await deleteSalesDocument('quote', quote.id);
      showToast('Quote deleted', 'success');
      navigate('/sales?tab=quotes', { replace: true });
    } catch (err) {
      setDeleteError(extractErrorMessage(err));
      setDeletePermMissing(isDeletePermissionError(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header no-print">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Link to="/sales?tab=quotes" className="icon-circle-btn" aria-label={strings.common.back}>
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h1 className="page-title">{quote.quote_number}</h1>
            <QuoteStatusBadge status={quote.status} validUntil={quote.valid_until} today={today} />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <SlidingSegmented activeKey={docLang} role="group" aria-label="Document language">
            <button
              type="button"
              className={`segmented-btn ${docLang === 'en' ? 'is-active' : ''}`}
              onClick={() => setDocLang('en')}
            >
              Eng
            </button>
            <button
              type="button"
              className={`segmented-btn ${docLang === 'ar' ? 'is-active' : ''}`}
              onClick={() => setDocLang('ar')}
            >
              Arb
            </button>
          </SlidingSegmented>

          <button
            type="button"
            className="btn btn-secondary"
            disabled={pdfBusy}
            onClick={async () => {
              setPdfBusy(true);
              try {
                await exportQuotePdf({ quote, items, settings, currency, lang: docLang });
                showToast(strings.common.pdfSaved, 'success');
              } catch (err) {
                showToast(extractErrorMessage(err), 'error');
              } finally {
                setPdfBusy(false);
              }
            }}
          >
            <Download size={16} />
            {pdfBusy ? strings.common.saving : strings.common.printSavePdf}
          </button>

          <a href={waUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
            <MessageCircle size={16} />
            {strings.sales.shareWhatsApp}
          </a>

          {quote.converted_invoice_id && (
            <Link to={`/invoices/${quote.converted_invoice_id}`} className="btn btn-primary">
              <FileText size={16} />
              {strings.sales.linkedInvoice}
            </Link>
          )}

          {canSetStatus && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setActionError(null);
                  setStatusConfirm('accepted');
                }}
              >
                <Check size={16} />
                {strings.sales.acceptQuote}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setActionError(null);
                  setStatusConfirm('rejected');
                }}
              >
                <X size={16} />
                {strings.sales.rejectQuote}
              </button>
            </>
          )}

          {canConvert && (
            <>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setActionError(null);
                  setPaymentMethod('cash');
                  setConvertKind('direct');
                }}
              >
                <CreditCard size={16} />
                {strings.sales.convertDirect}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setActionError(null);
                  setConvertKind('credit');
                }}
              >
                <FileText size={16} />
                {strings.sales.convertCredit}
              </button>
            </>
          )}

          {canDelete && (
            <button
              type="button"
              className="btn-trash-subtle"
              aria-label={`Delete ${quote.quote_number}`}
              title={strings.common.delete}
              onClick={() => {
                setDeleteError(null);
                setDeletePermMissing(false);
                setDeleteOpen(true);
              }}
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
      </div>

      <MotionArticle className="invoice-doc" dir={docLang === 'ar' ? 'rtl' : 'ltr'} delay={0}>
        <div className="invoice-doc-header">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <h2 style={{ margin: 0, fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em' }}>
              {copy.quotationHeading}
            </h2>
            <div style={{ fontWeight: 700, fontSize: 16 }}>
              {settings?.business_name || strings.appName}
            </div>
            {settings?.legal_name && <div className="caption">{settings.legal_name}</div>}
            {settings?.address && <div className="caption">{settings.address}</div>}
            <div className="caption">
              {[settings?.phone, settings?.email].filter(Boolean).join(' · ')}
            </div>
            {settings?.tax_number && (
              <div className="caption" style={{ fontWeight: 700, color: 'var(--ink)' }}>
                {copy.trnLabel}: {settings.tax_number}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 220 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <span className="caption">{copy.quoteNumber}</span>
              <strong className="tabular">{quote.quote_number}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <span className="caption">{copy.quoteDate}</span>
              <span className="tabular">{formatDocDate(quote.quote_date, docLang)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <span className="caption">{copy.validUntil}</span>
              <span className="tabular">{formatDocDate(quote.valid_until, docLang)}</span>
            </div>
          </div>
        </div>

        <div style={{ paddingBlock: 20, borderBottom: '1px solid var(--border-hairline)' }}>
          <div className="caption" style={{ fontWeight: 700, marginBottom: 4 }}>
            {copy.billTo}
          </div>
          <div style={{ fontWeight: 700, fontSize: 16 }}>
            {quote.customers ? (
              <Link
                to={`/customers/${quote.customer_id}`}
                style={{ color: 'inherit', textDecoration: 'none' }}
              >
                {quote.customers.name}
              </Link>
            ) : (
              '—'
            )}
          </div>
          {(quote.customers?.address || quote.customers?.city) && (
            <div className="caption">
              {[quote.customers.address, quote.customers.city].filter(Boolean).join(', ')}
            </div>
          )}
          {quote.customers?.tax_number && (
            <div className="caption">
              {copy.trnLabel}: {quote.customers.tax_number}
            </div>
          )}
        </div>

        <div style={{ overflowX: 'auto', marginBlock: 20 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>{copy.description}</th>
                <th className="text-end">{copy.qty}</th>
                <th>{copy.unit}</th>
                <th className="text-end">{copy.unitPrice}</th>
                <th className="text-end">{copy.lineTotal}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="tabular">{item.line_no}</td>
                  <td>{item.description}</td>
                  <td className="text-end tabular">{formatNumber(item.quantity, 2)}</td>
                  <td>{item.unit || '—'}</td>
                  <td className="text-end tabular">{formatMoney(item.unit_price, currency)}</td>
                  <td className="text-end tabular" style={{ fontWeight: 700 }}>
                    {formatMoney(item.line_total, currency)}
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
          <div style={{ flex: 1, minWidth: 220 }}>
            {quote.notes && (
              <>
                <div className="caption" style={{ fontWeight: 700 }}>
                  {copy.notes}
                </div>
                <div style={{ fontSize: 13, whiteSpace: 'pre-line' }}>{quote.notes}</div>
              </>
            )}
          </div>

          <div className="invoice-totals-box">
            <div className="invoice-total-row">
              <span>{copy.subtotal}</span>
              <span className="tabular">{formatMoney(quote.subtotal, currency)}</span>
            </div>
            {Number(quote.discount_amount) > 0 && (
              <div className="invoice-total-row">
                <span>{copy.discount}</span>
                <span className="tabular">-{formatMoney(quote.discount_amount, currency)}</span>
              </div>
            )}
            <div className="invoice-total-row">
              <span>
                {copy.vat} ({formatNumber(quote.vat_rate, 0)}%)
              </span>
              <span className="tabular">{formatMoney(quote.vat_amount, currency)}</span>
            </div>
            <div className="invoice-total-row is-grand">
              <span>{copy.grandTotal}</span>
              <span className="tabular">{formatMoney(quote.total, currency)}</span>
            </div>
          </div>
        </div>

        {settings?.invoice_footer && (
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
            {settings.invoice_footer}
          </div>
        )}
      </MotionArticle>

      <ModalSheet
        open={Boolean(statusConfirm)}
        title={statusConfirm === 'accepted' ? 'Accept this quote?' : 'Reject this quote?'}
        onClose={() => setStatusConfirm(null)}
      >
        <div className="form-grid">
          {actionError && (
            <div className="alert-banner alert-error" role="alert">
              {actionError}
            </div>
          )}
          <p className="caption" style={{ fontSize: 14, margin: 0 }}>
            {statusConfirm === 'accepted'
              ? 'Mark this quotation as accepted by the customer.'
              : 'Mark this quotation as rejected. It will no longer be open.'}
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setStatusConfirm(null)}
            >
              {strings.common.cancel}
            </button>
            <button
              type="button"
              className={statusConfirm === 'rejected' ? 'btn btn-danger' : 'btn btn-primary'}
              disabled={submitting}
              onClick={() => void handleSetStatus()}
            >
              {submitting ? strings.common.saving : strings.common.confirm}
            </button>
          </div>
        </div>
      </ModalSheet>

      <ModalSheet
        open={Boolean(convertKind)}
        title={
          convertKind === 'direct' ? strings.sales.convertDirect : strings.sales.convertCredit
        }
        onClose={() => setConvertKind(null)}
      >
        <form onSubmit={handleConvert} className="form-grid">
          {actionError && (
            <div className="alert-banner alert-error" role="alert">
              {actionError}
            </div>
          )}

          {convertKind === 'direct' ? (
            <div className="field">
              <label className="field-label" htmlFor="conv-q-method">
                {strings.sales.paymentMethod}
              </label>
              <select
                id="conv-q-method"
                className="select"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              >
                <option value="cash">{strings.paymentMethods.cash}</option>
                <option value="bank_transfer">{strings.paymentMethods.bank_transfer}</option>
                <option value="cheque">{strings.paymentMethods.cheque}</option>
                <option value="card">{strings.paymentMethods.card}</option>
                <option value="other">{strings.paymentMethods.other}</option>
              </select>
            </div>
          ) : (
            <div className="field">
              <label className="field-label" htmlFor="conv-q-due">
                {strings.sales.dueDate}
              </label>
              <input
                id="conv-q-due"
                type="date"
                className="input"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                required
              />
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setConvertKind(null)}>
              {strings.common.cancel}
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? strings.common.saving : strings.common.confirm}
            </button>
          </div>
        </form>
      </ModalSheet>

      <DeleteSalesModal
        target={
          deleteOpen
            ? {
                kind: 'quote',
                id: quote.id,
                docNumber: quote.quote_number,
                customerName: quote.customers?.name || '—',
                total: quote.total,
              }
            : null
        }
        currency={currency}
        deleting={deleting}
        error={deleteError}
        showSqlHelper={deletePermMissing}
        onClose={() => {
          setDeleteOpen(false);
          setDeleteError(null);
          setDeletePermMissing(false);
        }}
        onConfirm={() => void handleDeleteQuote()}
      />
    </div>
  );
}
