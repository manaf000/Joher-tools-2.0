import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  CreditCard,
  Edit3,
  FileText,
  MessageCircle,
  Printer,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { normalizeCurrency } from '../lib/currency';
import { extractErrorMessage, formatDisplayDate, formatMoney } from '../lib/format';
import { getPermissions } from '../lib/permissions';
import type {
  DocumentPrintPayload,
  Invoice,
  LineItemRecord,
  Payment,
  PaymentMethod,
} from '../types/database';
import { StatusBadge, UrgencyBadge } from '../components/StatusBadge';
import { ModalSheet } from '../components/ModalSheet';
import { DeleteRecordModal } from '../components/DeleteRecordModal';
import { DocumentPrintView, buildDocumentWhatsAppUrl } from '../components/DocumentPrintView';
import { MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';

export function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { role, pageSettings, today } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();

  const perms = getPermissions(role);
  const canEditDocs = perms.canManageSalesDocs;
  const canRecordPayment = perms.canRecordPayment;
  const canVoidOrReverse = perms.canVoidOrReverse;
  const canDelete = perms.canDeleteSales;

  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [items, setItems] = useState<LineItemRecord[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [printPayload, setPrintPayload] = useState<DocumentPrintPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [docLang, setDocLang] = useState<'en' | 'ar'>(lang);
  const seqRef = useRef(0);

  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>(
    pageSettings.payments?.default_method || 'bank_transfer'
  );
  const [payDate, setPayDate] = useState(today);
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [voidSubmitting, setVoidSubmitting] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  const [reverseTarget, setReverseTarget] = useState<Payment | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reverseSubmitting, setReverseSubmitting] = useState(false);
  const [reverseError, setReverseError] = useState<string | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadInvoice = useCallback(async () => {
    if (!id) return;
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);

    try {
      const sb = requireSupabase();
      const [printRes, invRes, itemsRes, payRes] = await Promise.all([
        sb.rpc('get_document_print', { p_kind: 'invoice', p_id: id }),
        sb
          .from('invoices')
          .select(
            '*, customers(id, name, name_ar, company_name, phone, whatsapp, address, city, tax_number)'
          )
          .eq('id', id)
          .single(),
        sb
          .from('invoice_items')
          .select('*')
          .eq('invoice_id', id)
          .order('line_no', { ascending: true }),
        canRecordPayment
          ? sb
              .from('payments')
              .select('*')
              .eq('invoice_id', id)
              .order('created_at', { ascending: false })
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (seq !== seqRef.current) return;
      if (printRes.error) throw printRes.error;
      if (invRes.error) throw invRes.error;
      if (itemsRes.error) throw itemsRes.error;
      if (payRes.error) throw payRes.error;

      setPrintPayload(printRes.data as DocumentPrintPayload);
      setInvoice(invRes.data as unknown as Invoice);
      setItems((itemsRes.data as LineItemRecord[]) || []);
      setPayments((payRes.data as Payment[]) || []);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(extractErrorMessage(err));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [id, canRecordPayment]);

  useEffect(() => {
    void loadInvoice();
  }, [loadInvoice]);

  const sourcedItems = useMemo(
    () => items.filter((item) => item.source === 'sourced'),
    [items]
  );

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="skeleton" style={{ height: 44, width: 260 }} />
        <div className="skeleton" style={{ height: 420 }} />
      </div>
    );
  }

  if (error || !invoice || !printPayload) {
    return (
      <MotionDiv className="glass-card state-box" delay={0}>
        <p style={{ margin: 0, fontWeight: 700 }}>{error || t.common.noResults}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <Link to="/invoices" className="btn btn-secondary">
            <ArrowLeft size={16} className="rtl-flip" />
            {t.nav.invoices}
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => void loadInvoice()}>
            {t.common.retry}
          </button>
        </div>
      </MotionDiv>
    );
  }

  const curr = normalizeCurrency(invoice.currency);
  const balanceDue =
    invoice.status === 'void'
      ? 0
      : Math.max(0, Number(invoice.total) - Number(invoice.amount_paid));
  const hasActivePayments =
    Number(invoice.amount_paid) > 0 || payments.some((p) => !p.reversed_at);
  const customFooter =
    docLang === 'ar'
      ? pageSettings.invoices?.footer_ar
      : pageSettings.invoices?.footer_en;

  const whatsappUrl = buildDocumentWhatsAppUrl({
    kind: 'invoice',
    payload: printPayload,
    lang: docLang,
  });

  const openPaymentModal = () => {
    setPayAmount(balanceDue.toFixed(2));
    setPayMethod(pageSettings.payments?.default_method || 'bank_transfer');
    setPayDate(today);
    setPayRef('');
    setPayNotes('');
    setPayError(null);
    setPayOpen(true);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayError(null);
    const amount = Number(payAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setPayError(`${t.payments.amount} > 0`);
      return;
    }

    setPaySubmitting(true);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.rpc('record_payment', {
        p_invoice_id: invoice.id,
        p_amount: amount,
        p_method: payMethod,
        p_paid_on: payDate || today,
        p_reference: payRef.trim() || null,
        p_notes: payNotes.trim() || null,
      });
      if (err) throw err;
      showToast(t.common.saved, 'success');
      setPayOpen(false);
      await loadInvoice();
    } catch (err) {
      setPayError(extractErrorMessage(err));
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleVoidInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setVoidError(null);
    if (!voidReason.trim()) {
      setVoidError(t.sales.voidReasonLabel);
      return;
    }
    setVoidSubmitting(true);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.rpc('void_invoice', {
        p_invoice_id: invoice.id,
        p_reason: voidReason.trim(),
      });
      if (err) throw err;
      showToast(t.common.saved, 'success');
      setVoidOpen(false);
      await loadInvoice();
    } catch (err) {
      setVoidError(extractErrorMessage(err));
    } finally {
      setVoidSubmitting(false);
    }
  };

  const handleReversePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    setReverseError(null);
    if (!reverseReason.trim()) {
      setReverseError(t.sales.reverseReasonLabel);
      return;
    }
    setReverseSubmitting(true);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.rpc('reverse_payment', {
        p_payment_id: reverseTarget.id,
        p_reason: reverseReason.trim(),
      });
      if (err) throw err;
      showToast(t.common.saved, 'success');
      setReverseTarget(null);
      await loadInvoice();
    } catch (err) {
      setReverseError(extractErrorMessage(err));
    } finally {
      setReverseSubmitting(false);
    }
  };

  const handleDeleteInvoice = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.rpc('delete_sales_document', {
        p_kind: 'sale',
        p_id: invoice.id,
      });
      if (err) throw err;
      showToast(t.common.deleted, 'success');
      navigate('/invoices', { replace: true });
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
          <Link to="/invoices" className="icon-circle-btn" aria-label={t.nav.invoices}>
            <ArrowLeft size={18} className="rtl-flip" />
          </Link>
          <div>
            <h1 className="page-title">
              <bdi dir="ltr">{invoice.invoice_number}</bdi>
            </h1>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
              <StatusBadge
                status={invoice.status}
                dueDate={invoice.due_date}
                today={today}
                saleType={invoice.sale_type}
              />
              <UrgencyBadge urgency={invoice.urgency} />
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

          {invoice.quote_id && (
            <Link to={`/sales/quote/${invoice.quote_id}`} className="btn btn-secondary">
              <FileText size={16} />
              {t.sales.createdFromQuote}
            </Link>
          )}

          {invoice.order_id && (
            <Link to={`/sales/order/${invoice.order_id}`} className="btn btn-secondary">
              <FileText size={16} />
              {t.sales.createdFromOrder}
            </Link>
          )}

          {canEditDocs && invoice.status !== 'void' && (
            <Link to={`/sales/edit/invoice/${invoice.id}`} className="btn btn-secondary">
              <Edit3 size={16} />
              {t.common.edit}
            </Link>
          )}

          <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
            <Printer size={16} />
            {t.common.printSavePdf}
          </button>

          <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
            <MessageCircle size={16} />
            {t.sales.shareWhatsApp}
          </a>

          {canRecordPayment && invoice.status !== 'void' && balanceDue > 0 && (
            <button type="button" className="btn btn-primary" onClick={openPaymentModal}>
              <CreditCard size={16} />
              {t.sales.recordPayment}
            </button>
          )}

          {canVoidOrReverse && invoice.status !== 'void' && Number(invoice.amount_paid) === 0 && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setVoidReason('');
                setVoidError(null);
                setVoidOpen(true);
              }}
            >
              <Ban size={16} />
              {t.sales.voidInvoice}
            </button>
          )}

          {canDelete && (
            <button
              type="button"
              className="btn-trash-subtle"
              aria-label={`${t.common.delete} ${invoice.invoice_number}`}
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

      <DocumentPrintView
        kind="invoice"
        payload={printPayload}
        docLang={docLang}
        customFooter={customFooter}
      />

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

      {canRecordPayment && (
        <MotionSection className="glass-card no-print" delay={0.08}>
          <div className="card-head-row" style={{ marginBlockEnd: 12 }}>
            <h2 className="card-title">{t.sales.paymentsHeading}</h2>
            {invoice.status !== 'void' && balanceDue > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={openPaymentModal}>
                <CreditCard size={15} />
                {t.sales.recordPayment}
              </button>
            )}
          </div>

          {payments.length === 0 ? (
            <p className="caption" style={{ margin: 0 }}>
              {t.sales.noPayments}
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {payments.map((p) => {
                const isReversed = Boolean(p.reversed_at);
                const pCurr = normalizeCurrency(p.currency || curr);
                return (
                  <div
                    key={p.id}
                    className="nested-tile"
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <div>
                      <div
                        className="tabular-nums"
                        style={{
                          fontWeight: 700,
                          textDecoration: isReversed ? 'line-through' : 'none',
                          color: isReversed ? 'var(--muted)' : 'var(--ink)',
                        }}
                      >
                        {formatMoney(p.amount, pCurr, lang)} ·{' '}
                        {t.paymentMethods[p.method] || p.method}
                      </div>
                      <div className="caption">
                        {formatDisplayDate(p.paid_on, lang)}
                        {p.reference ? (
                          <>
                            {' · '}
                            <bdi dir="ltr">{p.reference}</bdi>
                          </>
                        ) : null}
                      </div>
                      {isReversed && (
                        <div className="caption text-red">
                          {t.sales.reversedLabel}: {p.reversal_reason || t.sales.reversedLabel}
                        </div>
                      )}
                    </div>

                    {canVoidOrReverse && !isReversed && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => {
                          setReverseTarget(p);
                          setReverseReason('');
                          setReverseError(null);
                        }}
                      >
                        <RotateCcw size={14} />
                        {t.sales.reversePayment}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </MotionSection>
      )}

      <ModalSheet open={payOpen} title={t.sales.recordPayment} onClose={() => setPayOpen(false)}>
        <form onSubmit={handleRecordPayment} className="form-grid">
          {payError && (
            <div className="alert-banner alert-error" role="alert">
              {payError}
            </div>
          )}

          <div className="field">
            <label className="field-label" htmlFor="pay-amount">
              {t.payments.amount} ({curr}) *
            </label>
            <input
              id="pay-amount"
              type="text"
              inputMode="decimal"
              dir="ltr"
              className="input tabular-nums"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              required
            />
          </div>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="pay-method">
                {t.payments.method}
              </label>
              <select
                id="pay-method"
                className="select"
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
              >
                <option value="bank_transfer">{t.paymentMethods.bank_transfer}</option>
                <option value="cash">{t.paymentMethods.cash}</option>
                <option value="cheque">{t.paymentMethods.cheque}</option>
                <option value="card">{t.paymentMethods.card}</option>
                <option value="other">{t.paymentMethods.other}</option>
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="pay-date">
                {t.payments.paidOn}
              </label>
              <input
                id="pay-date"
                type="date"
                className="input"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="pay-ref">
              {t.payments.reference}
            </label>
            <input
              id="pay-ref"
              type="text"
              dir="ltr"
              className="input"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="pay-notes">
              {t.common.notes}
            </label>
            <input
              id="pay-notes"
              type="text"
              className="input"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setPayOpen(false)}>
              {t.common.cancel}
            </button>
            <button type="submit" className="btn btn-primary" disabled={paySubmitting}>
              {paySubmitting ? t.common.saving : t.common.save}
            </button>
          </div>
        </form>
      </ModalSheet>

      <ModalSheet open={voidOpen} title={t.sales.voidConfirmTitle} onClose={() => setVoidOpen(false)}>
        <form onSubmit={handleVoidInvoice} className="form-grid">
          <p className="caption" style={{ margin: 0, fontSize: 14 }}>
            {t.sales.voidConfirmNote}
          </p>
          {voidError && (
            <div className="alert-banner alert-error" role="alert">
              {voidError}
            </div>
          )}
          <div className="field">
            <label className="field-label" htmlFor="void-reason">
              {t.sales.voidReasonLabel} *
            </label>
            <textarea
              id="void-reason"
              className="textarea"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              required
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setVoidOpen(false)}>
              {t.common.cancel}
            </button>
            <button type="submit" className="btn btn-danger" disabled={voidSubmitting}>
              {voidSubmitting ? t.common.saving : t.sales.voidInvoice}
            </button>
          </div>
        </form>
      </ModalSheet>

      <ModalSheet
        open={Boolean(reverseTarget)}
        title={t.sales.reverseTitle}
        onClose={() => setReverseTarget(null)}
      >
        <form onSubmit={handleReversePayment} className="form-grid">
          {reverseError && (
            <div className="alert-banner alert-error" role="alert">
              {reverseError}
            </div>
          )}
          <div className="field">
            <label className="field-label" htmlFor="reverse-reason">
              {t.sales.reverseReasonLabel} *
            </label>
            <textarea
              id="reverse-reason"
              className="textarea"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              required
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setReverseTarget(null)}
            >
              {t.common.cancel}
            </button>
            <button type="submit" className="btn btn-danger" disabled={reverseSubmitting}>
              {reverseSubmitting ? t.common.saving : t.sales.reversePayment}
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
        title={t.sales.deleteSaleConfirmTitle}
        body={t.sales.deleteConfirmBody}
        recordLabel={`${invoice.invoice_number} · ${formatMoney(invoice.total, curr, lang)}`}
        hasPaymentsWarning={hasActivePayments}
        deleting={deleting}
        errorMessage={deleteError}
        onConfirm={() => void handleDeleteInvoice()}
      />
    </div>
  );
}
