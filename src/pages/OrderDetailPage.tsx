import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, CreditCard, Download, FileText, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { exportOrderPdf } from '../lib/pdfExport';
import { deleteSalesDocument, isDeletePermissionError } from '../lib/salesDelete';
import {
  addDaysYMD,
  extractErrorMessage,
  formatDisplayDate,
  formatMoney,
  formatNumber,
} from '../lib/format';
import { strings } from '../constants/strings.en';
import { getPermissions } from '../lib/permissions';
import type { LineItemRecord, Order, PaymentMethod } from '../types/database';
import { OrderStatusBadge } from '../components/StatusBadge';
import { ModalSheet } from '../components/ModalSheet';
import { DeleteSalesModal } from '../components/DeleteSalesModal';
import { MotionArticle, MotionDiv } from '../components/MotionCard';

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { role, settings, currency, today } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const perms = getPermissions(role);
  const canInvoice = perms.canManageSalesDocs;
  const canCancel = perms.canCancelOrder;
  const canDelete = perms.canDeleteSales;

  const [order, setOrder] = useState<Order | null>(null);
  const [items, setItems] = useState<LineItemRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const [convertKind, setConvertKind] = useState<'direct' | 'credit' | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [dueDate, setDueDate] = useState(() =>
    addDaysYMD(today, settings?.payment_terms_days ?? 30)
  );

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletePermMissing, setDeletePermMissing] = useState(false);

  const loadOrder = useCallback(async () => {
    if (!id) return;
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const sb = requireSupabase();
      const [oRes, itemsRes] = await Promise.all([
        sb
          .from('orders')
          .select('*, customers(id, name, phone, address, city, tax_number, payment_terms_days)')
          .eq('id', id)
          .single(),
        sb
          .from('order_items')
          .select('*')
          .eq('order_id', id)
          .order('line_no', { ascending: true }),
      ]);
      if (seq !== seqRef.current) return;
      if (oRes.error) throw oRes.error;
      if (itemsRes.error) throw itemsRes.error;
      const oData = oRes.data as unknown as Order & {
        customers?: { payment_terms_days?: number | null } | null;
      };
      setOrder(oData);
      setItems((itemsRes.data as LineItemRecord[]) || []);
      const terms = oData.customers?.payment_terms_days ?? settings?.payment_terms_days ?? 30;
      setDueDate(addDaysYMD(today, terms));
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(extractErrorMessage(err));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [id, settings?.payment_terms_days, today]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="skeleton" style={{ height: 44, width: 260 }} />
        <div className="skeleton" style={{ height: 340 }} />
      </div>
    );
  }

  if (error || !order) {
    return (
      <MotionDiv className="glass-card state-box" delay={0}>
        <p style={{ margin: 0, fontWeight: 700 }}>{error || 'Order not found'}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <Link to="/sales?tab=orders" className="btn btn-secondary">
            <ArrowLeft size={16} />
            {strings.common.back}
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => void loadOrder()}>
            {strings.common.retry}
          </button>
        </div>
      </MotionDiv>
    );
  }

  const handleConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertKind || submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setActionError(null);
    try {
      const sb = requireSupabase();
      const { data: invoiceId, error: err } = await sb.rpc('convert_order_to_invoice', {
        p_order_id: order.id,
        p_sale_type: convertKind,
        p_payment_method: convertKind === 'direct' ? paymentMethod : null,
        p_due_date: convertKind === 'credit' ? dueDate || null : today,
      });
      if (err) throw err;
      showToast('Order invoiced', 'success');
      setConvertKind(null);
      navigate(`/invoices/${invoiceId}`);
    } catch (err) {
      setActionError(extractErrorMessage(err));
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleCancelOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    if (!cancelReason.trim()) {
      setActionError('A reason is required to cancel an order.');
      return;
    }
    submitLockRef.current = true;
    setSubmitting(true);
    setActionError(null);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.rpc('cancel_order', {
        p_order_id: order.id,
        p_reason: cancelReason.trim(),
      });
      if (err) throw err;
      showToast('Order cancelled', 'success');
      setCancelOpen(false);
      await loadOrder();
    } catch (err) {
      setActionError(extractErrorMessage(err));
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleDeleteOrder = async () => {
    setDeleting(true);
    setDeleteError(null);
    setDeletePermMissing(false);
    try {
      await deleteSalesDocument('order', order.id);
      showToast('Order deleted', 'success');
      navigate('/sales?tab=orders', { replace: true });
    } catch (err) {
      setDeleteError(extractErrorMessage(err));
      setDeletePermMissing(isDeletePermissionError(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Link to="/sales?tab=orders" className="icon-circle-btn" aria-label={strings.common.back}>
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h1 className="page-title">{order.order_number}</h1>
            <OrderStatusBadge status={order.status} />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              try {
                exportOrderPdf({ order, items, settings, currency });
                showToast(strings.common.pdfSaved, 'success');
              } catch (err) {
                showToast(extractErrorMessage(err), 'error');
              }
            }}
          >
            <Download size={16} />
            {strings.common.printSavePdf}
          </button>

          {order.invoice_id && (
            <Link to={`/invoices/${order.invoice_id}`} className="btn btn-primary">
              <FileText size={16} />
              {strings.sales.linkedInvoice}
            </Link>
          )}

          {order.status === 'open' && canInvoice && (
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
                {strings.sales.invoiceDirect}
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
                {strings.sales.invoiceCredit}
              </button>
            </>
          )}

          {order.status === 'open' && canCancel && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setActionError(null);
                setCancelReason('');
                setCancelOpen(true);
              }}
            >
              <Ban size={16} />
              {strings.sales.cancelOrder}
            </button>
          )}

          {canDelete && (
            <button
              type="button"
              className="btn-trash-subtle"
              aria-label={`Delete ${order.order_number}`}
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

      <MotionArticle className="invoice-doc" delay={0}>
        <div className="invoice-doc-header">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <h2 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>
              {strings.sales.orderHeading}
            </h2>
            <div style={{ fontWeight: 700, fontSize: 16 }}>
              {order.customers ? (
                <Link
                  to={`/customers/${order.customer_id}`}
                  style={{ color: 'inherit', textDecoration: 'none' }}
                >
                  {order.customers.name}
                </Link>
              ) : (
                '—'
              )}
            </div>
            {(order.customers?.address || order.customers?.city) && (
              <div className="caption">
                {[order.customers.address, order.customers.city].filter(Boolean).join(', ')}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 220 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <span className="caption">{strings.sales.orderNumber}</span>
              <strong className="tabular">{order.order_number}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
              <span className="caption">{strings.sales.orderDate}</span>
              <span className="tabular">{formatDisplayDate(order.order_date)}</span>
            </div>
            {order.expected_date && (
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
                <span className="caption">{strings.sales.expectedDate}</span>
                <span className="tabular">{formatDisplayDate(order.expected_date)}</span>
              </div>
            )}
            {order.customer_po_reference && (
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
                <span className="caption">{strings.sales.poReference}</span>
                <span>{order.customer_po_reference}</span>
              </div>
            )}
          </div>
        </div>

        <div style={{ overflowX: 'auto', marginBlock: 20 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>{strings.sales.description}</th>
                <th className="text-end">{strings.sales.qty}</th>
                <th>{strings.sales.unit}</th>
                <th className="text-end">{strings.sales.unitPrice}</th>
                <th className="text-end">{strings.sales.lineTotal}</th>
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
            {order.notes && (
              <div>
                <div className="caption" style={{ fontWeight: 700 }}>
                  {strings.common.notes}
                </div>
                <div style={{ fontSize: 13, whiteSpace: 'pre-line' }}>{order.notes}</div>
              </div>
            )}
            {order.status === 'cancelled' && order.cancel_reason && (
              <div className="alert-banner alert-error">Cancel reason: {order.cancel_reason}</div>
            )}
          </div>

          <div className="invoice-totals-box">
            <div className="invoice-total-row">
              <span>{strings.sales.subtotal}</span>
              <span className="tabular">{formatMoney(order.subtotal, currency)}</span>
            </div>
            {Number(order.discount_amount) > 0 && (
              <div className="invoice-total-row">
                <span>{strings.sales.discount}</span>
                <span className="tabular">-{formatMoney(order.discount_amount, currency)}</span>
              </div>
            )}
            <div className="invoice-total-row">
              <span>
                {strings.sales.vat} ({formatNumber(order.vat_rate, 0)}%)
              </span>
              <span className="tabular">{formatMoney(order.vat_amount, currency)}</span>
            </div>
            <div className="invoice-total-row is-grand">
              <span>{strings.sales.grandTotal}</span>
              <span className="tabular">{formatMoney(order.total, currency)}</span>
            </div>
          </div>
        </div>
      </MotionArticle>

      <ModalSheet
        open={Boolean(convertKind)}
        title={
          convertKind === 'direct' ? strings.sales.invoiceDirect : strings.sales.invoiceCredit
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
              <label className="field-label" htmlFor="ord-pay-method">
                {strings.sales.paymentMethod}
              </label>
              <select
                id="ord-pay-method"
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
              <label className="field-label" htmlFor="ord-due-date">
                {strings.sales.dueDate}
              </label>
              <input
                id="ord-due-date"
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

      <ModalSheet
        open={cancelOpen}
        title={strings.sales.cancelOrder}
        onClose={() => setCancelOpen(false)}
      >
        <form onSubmit={handleCancelOrder} className="form-grid">
          {actionError && (
            <div className="alert-banner alert-error" role="alert">
              {actionError}
            </div>
          )}
          <div className="field">
            <label className="field-label" htmlFor="ord-cancel-reason">
              {strings.sales.cancelReasonLabel} *
            </label>
            <textarea
              id="ord-cancel-reason"
              className="textarea"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              required
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setCancelOpen(false)}>
              {strings.common.cancel}
            </button>
            <button type="submit" className="btn btn-danger" disabled={submitting}>
              {submitting ? strings.common.saving : strings.sales.cancelOrder}
            </button>
          </div>
        </form>
      </ModalSheet>

      <DeleteSalesModal
        target={
          deleteOpen
            ? {
                kind: 'order',
                id: order.id,
                docNumber: order.order_number,
                customerName: order.customers?.name || '—',
                total: order.total,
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
        onConfirm={() => void handleDeleteOrder()}
      />
    </div>
  );
}
