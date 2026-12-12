import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  CreditCard,
  Edit3,
  FileText,
  MessageCircle,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { normalizeCurrency } from '../lib/currency';
import { addDaysYMD, extractErrorMessage, formatMoney } from '../lib/format';
import { getPermissions } from '../lib/permissions';
import type {
  DocumentPrintPayload,
  LineItemRecord,
  PaymentMethod,
  Quote,
} from '../types/database';
import { QuoteStatusBadge, UrgencyBadge, isQuoteExpired } from '../components/StatusBadge';
import { ModalSheet } from '../components/ModalSheet';
import { DeleteRecordModal } from '../components/DeleteRecordModal';
import { DocumentPrintView, buildDocumentWhatsAppUrl } from '../components/DocumentPrintView';
import { MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';

export function QuoteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { role, settings, pageSettings, today } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const perms = getPermissions(role);
  const canAct = perms.canManageSalesDocs;
  const canDelete = perms.canDeleteSales;

  const [quote, setQuote] = useState<Quote | null>(null);
  const [items, setItems] = useState<LineItemRecord[]>([]);
  const [printPayload, setPrintPayload] = useState<DocumentPrintPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [docLang, setDocLang] = useState<'en' | 'ar'>(lang);
  const seqRef = useRef(0);

  const [statusConfirm, setStatusConfirm] = useState<'accepted' | 'rejected' | null>(null);
  const [convertKind, setConvertKind] = useState<'direct' | 'credit' | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    pageSettings.payments?.default_method || 'cash'
  );
  const [dueDate, setDueDate] = useState(() =>
    addDaysYMD(today, settings?.payment_terms_days ?? 30)
  );
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadQuote = useCallback(async () => {
    if (!id) return;
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const sb = requireSupabase();
      const [printRes, qRes, itemsRes] = await Promise.all([
        sb.rpc('get_document_print', { p_kind: 'quote', p_id: id }),
        sb
          .from('quotes')
          .select(
            '*, customers(id, name, name_ar, company_name, phone, whatsapp, address, city, tax_number, payment_terms_days)'
          )
          .eq('id', id)
          .single(),
        sb
          .from('quote_items')
          .select('*')
          .eq('quote_id', id)
          .order('line_no', { ascending: true }),
      ]);
      if (seq !== seqRef.current) return;
      if (printRes.error) throw printRes.error;
      if (qRes.error) throw qRes.error;
      if (itemsRes.error) throw itemsRes.error;

      const qData = qRes.data as unknown as Quote;
      setPrintPayload(printRes.data as DocumentPrintPayload);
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

  const sourcedItems = useMemo(
    () => items.filter((item) => item.source === 'sourced'),
    [items]
  );

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="skeleton" style={{ height: 44, width: 260 }} />
        <div className="skeleton" style={{ height: 380 }} />
      </div>
    );
  }

  if (error || !quote || !printPayload) {
    return (
      <MotionDiv className="glass-card state-box" delay={0}>
        <p style={{ margin: 0, fontWeight: 700 }}>{error || t.common.noResults}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <Link to="/sales?tab=quotes" className="btn btn-secondary">
            <ArrowLeft size={16} className="rtl-flip" />
            {t.nav.sales}
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => void loadQuote()}>
            {t.common.retry}
          </button>
        </div>
      </MotionDiv>
    );
  }

  const curr = normalizeCurrency(quote.currency);
  const expired = isQuoteExpired(quote.status, quote.valid_until, today);
  const canEdit = canAct && quote.status !== 'converted';
  const canConvert = canAct && !expired && (quote.status === 'open' || quote.status === 'accepted');
  const canSetStatus = canAct && quote.status === 'open' && !expired;

  const waUrl = buildDocumentWhatsAppUrl({
    kind: 'quote',
    payload: printPayload,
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
      showToast(t.common.saved, 'success');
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
      showToast(t.common.saved, 'success');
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
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.rpc('delete_sales_document', {
        p_kind: 'quote',
        p_id: quote.id,
      });
      if (err) throw err;
      showToast(t.common.deleted, 'success');
      navigate('/sales?tab=quotes', { replace: true });
    } catch (err) {
      setDeleteError(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header no-print">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Link to="/sales?tab=quotes" className="icon-circle-btn" aria-label={t.nav.sales}>
            <ArrowLeft size={18} className="rtl-flip" />
          </Link>
          <div>
            <h1 className="page-title">
              <bdi dir="ltr">{quote.quote_number}</bdi>
            </h1>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
              <QuoteStatusBadge status={quote.status} validUntil={quote.valid_until} today={today} />
              <UrgencyBadge urgency={quote.urgency} />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <SlidingSegmented activeKey={docLang} role="group" aria-label={t.settings.defaultLanguage}>
            <button
              type="button"
              className={`segmented-btn ${docLang === 'en' ? 'is-active' : ''}`}
              onClick={() => setDocLang('en')}
            >
              EN
            </button>
            <button
              type="button"
              className={`segmented-btn ${docLang === 'ar' ? 'is-active' : ''}`}
              onClick={() => setDocLang('ar')}
            >
              عربي
            </button>
          </SlidingSegmented>

          {canEdit && (
            <Link to={`/sales/edit/quote/${quote.id}`} className="btn btn-secondary">
              <Edit3 size={16} />
              {t.common.edit}
            </Link>
          )}

          <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
            <Printer size={16} />
            {t.common.printSavePdf}
          </button>

          <a href={waUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
            <MessageCircle size={16} />
            {t.sales.shareWhatsApp}
          </a>

          {quote.converted_invoice_id && (
            <Link to={`/invoices/${quote.converted_invoice_id}`} className="btn btn-primary">
              <FileText size={16} />
              {t.sales.linkedInvoice}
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
                {t.sales.acceptQuote}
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
                {t.sales.rejectQuote}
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
                  setPaymentMethod(pageSettings.payments?.default_method || 'cash');
                  setConvertKind('direct');
                }}
              >
                <CreditCard size={16} />
                {t.sales.convertDirect}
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
                {t.sales.convertCredit}
              </button>
            </>
          )}

          {canDelete && (
            <button
              type="button"
              className="btn-trash-subtle"
              aria-label={`${t.common.delete} ${quote.quote_number}`}
              title={t.common.delete}
              onClick={() => {
                setDeleteError(null);
                setDeleteOpen(true);
              }}
            >
              <Trash2 size={16} />
            </button>
          )}
        </div>
      </div>

      <DocumentPrintView kind="quote" payload={printPayload} docLang={docLang} />

      {sourcedItems.length > 0 && (
        <MotionSection className="glass-card no-print" delay={0.04}>
          <h2 className="card-title" style={{ marginBottom: 12 }}>
            {t.sales.sourcingInternalTitle}
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {sourcedItems.map((item) => (
              <div
                key={item.id}
                className="nested-tile"
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ fontWeight: 700 }}>
                    #{item.line_no} · {item.description}
                  </div>
                  <div className="caption">
                    {t.sales.sourcedFrom}: {item.sourced_from || '—'}
                  </div>
                </div>
                <div className="tabular-nums" style={{ fontWeight: 700 }}>
                  {t.sales.unitCost}:{' '}
                  {item.unit_cost !== null && item.unit_cost !== undefined
                    ? formatMoney(item.unit_cost, curr, lang)
                    : '—'}
                </div>
              </div>
            ))}
          </div>
        </MotionSection>
      )}

      <ModalSheet
        open={Boolean(statusConfirm)}
        title={
          statusConfirm === 'accepted'
            ? t.sales.acceptQuoteConfirmTitle
            : t.sales.rejectQuoteConfirmTitle
        }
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
              ? t.sales.acceptQuoteConfirmBody
              : t.sales.rejectQuoteConfirmBody}
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setStatusConfirm(null)}
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              className={statusConfirm === 'rejected' ? 'btn btn-danger' : 'btn btn-primary'}
              disabled={submitting}
              onClick={() => void handleSetStatus()}
            >
              {submitting ? t.common.saving : t.common.confirm}
            </button>
          </div>
        </div>
      </ModalSheet>

      <ModalSheet
        open={Boolean(convertKind)}
        title={convertKind === 'direct' ? t.sales.convertDirect : t.sales.convertCredit}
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
                {t.sales.paymentMethod}
              </label>
              <select
                id="conv-q-method"
                className="select"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              >
                <option value="cash">{t.paymentMethods.cash}</option>
                <option value="bank_transfer">{t.paymentMethods.bank_transfer}</option>
                <option value="cheque">{t.paymentMethods.cheque}</option>
                <option value="card">{t.paymentMethods.card}</option>
                <option value="other">{t.paymentMethods.other}</option>
              </select>
            </div>
          ) : (
            <div className="field">
              <label className="field-label" htmlFor="conv-q-due">
                {t.sales.dueDate}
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
              {t.common.cancel}
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? t.common.saving : t.common.confirm}
            </button>
          </div>
        </form>
      </ModalSheet>

      <DeleteRecordModal
        open={deleteOpen}
        onClose={() => {
          setDeleteOpen(false);
          setDeleteError(null);
        }}
        title={t.sales.deleteQuoteConfirmTitle}
        body={t.sales.deleteConfirmBody}
        recordLabel={`${quote.quote_number} · ${formatMoney(quote.total, curr, lang)}`}
        deleting={deleting}
        errorMessage={deleteError}
        onConfirm={() => void handleDeleteQuote()}
      />
    </div>
  );
}
