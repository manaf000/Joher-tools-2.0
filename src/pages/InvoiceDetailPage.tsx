import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, CreditCard, Download, MessageCircle, RotateCcw, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { exportInvoicePdf } from '../lib/pdfExport';
import { deleteSalesDocument, isDeletePermissionError } from '../lib/salesDelete';
import {
  extractErrorMessage,
  formatDisplayDate,
  formatMoney,
  formatNumber,
} from '../lib/format';
import { strings } from '../constants/strings.en';
import { getPermissions } from '../lib/permissions';
import type { Invoice, LineItemRecord, Payment, PaymentMethod } from '../types/database';
import { StatusBadge } from '../components/StatusBadge';
import { ModalSheet } from '../components/ModalSheet';
import { DeleteSalesModal } from '../components/DeleteSalesModal';
import { MotionArticle, MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';
import {
  buildInvoiceWhatsAppUrl,
  docTranslations,
  formatDocDate,
  type DocumentLanguage,
} from '../lib/docLang';

export function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { role, settings, currency, today } = useAuth();
  const { showToast } = useToast();

  const perms = getPermissions(role);
  const canRecordPayment = perms.canRecordPayment;
  const canVoidOrReverse = perms.canVoidOrReverse;
  const canDelete = perms.canDeleteSales;

  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [items, setItems] = useState<LineItemRecord[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [docLang, setDocLang] = useState<DocumentLanguage>('en');
  const [pdfBusy, setPdfBusy] = useState(false);
  const seqRef = useRef(0);

  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('bank_transfer');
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
  const [deletePermMissing, setDeletePermMissing] = useState(false);

  const loadInvoice = useCallback(async () => {
    if (!id) return;
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);

    try {
      const sb = requireSupabase();
      const invPromise = sb
        .from('invoices')
        .select('*, customers(id, name, phone, address, city, tax_number)')
        .eq('id', id)
        .single();
      const itemsPromise = sb
        .from('invoice_items')
        .select('*')
        .eq('invoice_id', id)
        .order('line_no', { ascending: true });
      const paymentsPromise = canRecordPayment
        ? sb
            .from('payments')
            .select('*')
            .eq('invoice_id', id)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [], error: null });

      const [invRes, itemsRes, payRes] = await Promise.all([
        invPromise,
        itemsPromise,
        paymentsPromise,
      ]);

      if (seq !== seqRef.current) return;
      if (invRes.error) throw invRes.error;
      if (itemsRes.error) throw itemsRes.error;
      if (payRes.error) throw payRes.error;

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

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="skeleton" style={{ height: 44, width: 260 }} />
        <div className="skeleton" style={{ height: 420 }} />
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <MotionDiv className="glass-card state-box" delay={0}>
        <p style={{ margin: 0, fontWeight: 700 }}>{error || 'Invoice not found'}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <Link to="/invoices" className="btn btn-secondary">
            <ArrowLeft size={16} />
            {strings.common.back}
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => void loadInvoice()}>
            {strings.common.retry}
          </button>
        </div>
      </MotionDiv>
    );
  }

  const balanceDue =
    invoice.status === 'void'
      ? 0
      : Math.max(0, Number(invoice.total) - Number(invoice.amount_paid));
  const isTaxInvoice = Boolean(settings?.tax_number && settings.tax_number.trim());
  const copy = docTranslations[docLang];
  const whatsappUrl = buildInvoiceWhatsAppUrl({
    invoice,
    settings,
    currency,
    lang: docLang,
  });

  const openPaymentModal = () => {
    setPayAmount(balanceDue.toFixed(2));
    setPayMethod('bank_transfer');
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
      setPayError('Payment amount must be greater than 0.');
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
      showToast('Payment recorded', 'success');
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
      setVoidError('A reason is required to void an invoice.');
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
      showToast('Invoice voided', 'success');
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
      setReverseError('A reason is required to reverse a payment.');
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
      showToast('Payment reversed', 'success');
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
    setDeletePermMissing(false);
    try {
      await deleteSalesDocument('sale', invoice.id);
      showToast('Invoice deleted', 'success');
      navigate('/invoices', { replace: true });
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
          <Link to="/invoices" className="icon-circle-btn" aria-label={strings.common.back}>
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h1 className="page-title">{invoice.invoice_number}</h1>
            <StatusBadge
              status={invoice.status}
              dueDate={invoice.due_date}
              today={today}
              saleType={invoice.sale_type}
            />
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
                await exportInvoicePdf({ invoice, items, settings, currency, lang: docLang });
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

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary"
          >
            <MessageCircle size={16} />
            {strings.sales.shareWhatsApp}
          </a>

          {canRecordPayment && invoice.status !== 'void' && balanceDue > 0 && (
            <button type="button" className="btn btn-primary" onClick={openPaymentModal}>
              <CreditCard size={16} />
              {strings.sales.recordPayment}
            </button>
          )}

          {canVoidOrReverse &&
            invoice.status !== 'void' &&
            Number(invoice.amount_paid) === 0 && (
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
                {strings.sales.voidInvoice}
              </button>
            )}

          {canDelete && (
            <button
              type="button"
              className="btn-trash-subtle"
              aria-label={`Delete ${invoice.invoice_number}`}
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
        {invoice.status === 'void' && (
          <div className="void-watermark" aria-hidden="true">
            {copy.voidStamp}
          </div>
        )}

        <div className="invoice-doc-header">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <h2 style={{ margin: 0, fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em' }}>
              {isTaxInvoice ? copy.taxInvoiceHeading : copy.invoiceHeading}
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
              <span className="caption">{copy.invoiceNumber}</span>
              <strong className="tabular">{invoice.invoice_number}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <span className="caption">{copy.invoiceDate}</span>
              <span className="tabular">{formatDocDate(invoice.invoice_date, docLang)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <span className="caption">{copy.dueDate}</span>
              <span className="tabular">{formatDocDate(invoice.due_date, docLang)}</span>
            </div>
            {invoice.po_reference && (
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
                <span className="caption">{copy.poReference}</span>
                <span>{invoice.po_reference}</span>
              </div>
            )}
          </div>
        </div>

        <div style={{ paddingBlock: 20, borderBottom: '1px solid var(--border-hairline)' }}>
          <div className="caption" style={{ fontWeight: 700, marginBottom: 4 }}>
            {copy.billTo}
          </div>
          <div style={{ fontWeight: 700, fontSize: 16 }}>
            {invoice.customers ? (
              <Link
                to={`/customers/${invoice.customer_id}`}
                style={{ color: 'inherit', textDecoration: 'none' }}
              >
                {invoice.customers.name}
              </Link>
            ) : (
              '—'
            )}
          </div>
          {(invoice.customers?.address || invoice.customers?.city) && (
            <div className="caption">
              {[invoice.customers.address, invoice.customers.city].filter(Boolean).join(', ')}
            </div>
          )}
          {invoice.customers?.tax_number && (
            <div className="caption">
              {copy.trnLabel}: {invoice.customers.tax_number}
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
          <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {settings?.bank_details && (
              <div>
                <div className="caption" style={{ fontWeight: 700 }}>
                  {copy.bankDetails}
                </div>
                <div style={{ fontSize: 13, whiteSpace: 'pre-line' }}>{settings.bank_details}</div>
              </div>
            )}
            {invoice.notes && (
              <div>
                <div className="caption" style={{ fontWeight: 700 }}>
                  {copy.notes}
                </div>
                <div style={{ fontSize: 13, whiteSpace: 'pre-line' }}>{invoice.notes}</div>
              </div>
            )}
            {invoice.status === 'void' && invoice.void_reason && (
              <div className="alert-banner alert-error">
                {copy.voidReason}: {invoice.void_reason}
              </div>
            )}
          </div>

          <div className="invoice-totals-box">
            <div className="invoice-total-row">
              <span>{copy.subtotal}</span>
              <span className="tabular">{formatMoney(invoice.subtotal, currency)}</span>
            </div>
            {Number(invoice.discount_amount) > 0 && (
              <div className="invoice-total-row">
                <span>{copy.discount}</span>
                <span className="tabular">-{formatMoney(invoice.discount_amount, currency)}</span>
              </div>
            )}
            <div className="invoice-total-row">
              <span>
                {copy.vat} ({formatNumber(invoice.vat_rate, 0)}%)
              </span>
              <span className="tabular">{formatMoney(invoice.vat_amount, currency)}</span>
            </div>
            <div className="invoice-total-row is-grand">
              <span>{copy.grandTotal}</span>
              <span className="tabular">{formatMoney(invoice.total, currency)}</span>
            </div>
            <div className="invoice-total-row">
              <span>{copy.amountPaid}</span>
              <span className="tabular">{formatMoney(invoice.amount_paid, currency)}</span>
            </div>
            <div className="invoice-total-row" style={{ fontWeight: 800 }}>
              <span>{copy.balanceDue}</span>
              <span className="tabular">{formatMoney(balanceDue, currency)}</span>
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

      {canRecordPayment && (
        <MotionSection className="glass-card no-print" delay={0.08}>
          <div className="card-head-row" style={{ marginBlockEnd: 12 }}>
            <h2 className="card-title">{strings.sales.paymentsHeading}</h2>
            {invoice.status !== 'void' && balanceDue > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={openPaymentModal}>
                <CreditCard size={15} />
                {strings.sales.recordPayment}
              </button>
            )}
          </div>

          {payments.length === 0 ? (
            <p className="caption" style={{ margin: 0 }}>
              {strings.sales.noPayments}
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {payments.map((p) => {
                const isReversed = Boolean(p.reversed_at);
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
                        className="tabular"
                        style={{
                          fontWeight: 700,
                          textDecoration: isReversed ? 'line-through' : 'none',
                          color: isReversed ? 'var(--muted)' : 'var(--ink)',
                        }}
                      >
                        {formatMoney(p.amount, currency)} ·{' '}
                        {strings.paymentMethods[p.method] || p.method}
                      </div>
                      <div className="caption">
                        {formatDisplayDate(p.paid_on)}
                        {p.reference ? ` · Ref: ${p.reference}` : ''}
                      </div>
                      {isReversed && (
                        <div className="caption text-red">
                          {strings.sales.reversedLabel}: {p.reversal_reason || 'Reversed'}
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
                        {strings.sales.reversePayment}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </MotionSection>
      )}

      <ModalSheet
        open={payOpen}
        title={strings.sales.recordPayment}
        onClose={() => setPayOpen(false)}
      >
        <form onSubmit={handleRecordPayment} className="form-grid">
          {payError && (
            <div className="alert-banner alert-error" role="alert">
              {payError}
            </div>
          )}

          <div className="field">
            <label className="field-label" htmlFor="pay-amount">
              {strings.payments.amount} *
            </label>
            <input
              id="pay-amount"
              type="text"
              inputMode="decimal"
              className="input tabular"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              required
            />
          </div>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="pay-method">
                {strings.payments.method}
              </label>
              <select
                id="pay-method"
                className="select"
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
              >
                <option value="bank_transfer">{strings.paymentMethods.bank_transfer}</option>
                <option value="cash">{strings.paymentMethods.cash}</option>
                <option value="cheque">{strings.paymentMethods.cheque}</option>
                <option value="card">{strings.paymentMethods.card}</option>
                <option value="other">{strings.paymentMethods.other}</option>
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="pay-date">
                {strings.payments.paidOn}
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
              {strings.payments.reference}
            </label>
            <input
              id="pay-ref"
              type="text"
              className="input"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="pay-notes">
              {strings.common.notes}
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
              {strings.common.cancel}
            </button>
            <button type="submit" className="btn btn-primary" disabled={paySubmitting}>
              {paySubmitting ? strings.common.saving : strings.common.save}
            </button>
          </div>
        </form>
      </ModalSheet>

      <ModalSheet
        open={voidOpen}
        title={strings.sales.voidConfirmTitle}
        onClose={() => setVoidOpen(false)}
      >
        <form onSubmit={handleVoidInvoice} className="form-grid">
          <p className="caption" style={{ margin: 0, fontSize: 14 }}>
            {strings.sales.voidConfirmNote}
          </p>
          {voidError && (
            <div className="alert-banner alert-error" role="alert">
              {voidError}
            </div>
          )}
          <div className="field">
            <label className="field-label" htmlFor="void-reason">
              {strings.sales.voidReasonLabel} *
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
              {strings.common.cancel}
            </button>
            <button type="submit" className="btn btn-danger" disabled={voidSubmitting}>
              {voidSubmitting ? strings.common.saving : strings.sales.voidInvoice}
            </button>
          </div>
        </form>
      </ModalSheet>

      <ModalSheet
        open={Boolean(reverseTarget)}
        title={strings.sales.reverseTitle}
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
              {strings.sales.reverseReasonLabel} *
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
              {strings.common.cancel}
            </button>
            <button type="submit" className="btn btn-danger" disabled={reverseSubmitting}>
              {reverseSubmitting ? strings.common.saving : strings.sales.reversePayment}
            </button>
          </div>
        </form>
      </ModalSheet>

      <DeleteSalesModal
        target={
          deleteOpen
            ? {
                kind: 'sale',
                id: invoice.id,
                docNumber: invoice.invoice_number,
                customerName: invoice.customers?.name || '—',
                total: invoice.total,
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
        onConfirm={() => void handleDeleteInvoice()}
      />
    </div>
  );
}
