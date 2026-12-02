import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, CreditCard } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { extractErrorMessage, formatDisplayDate, formatMoney } from '../lib/format';
import { strings } from '../constants/strings.en';
import type {
  Customer,
  CustomerPaymentAllocationResult,
  Invoice,
  Payment,
  PaymentMethod,
} from '../types/database';

export function PaymentsPage() {
  const { currency, today } = useAuth();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const preselectedCustId = searchParams.get('customerId') || '';

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [openInvoices, setOpenInvoices] = useState<Invoice[]>([]);
  const [recentPayments, setRecentPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const [selectedCustomerId, setSelectedCustomerId] = useState(preselectedCustId);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [allocResult, setAllocResult] = useState<CustomerPaymentAllocationResult | null>(null);

  const loadData = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const sb = requireSupabase();
      const [custRes, invRes, payRes] = await Promise.all([
        sb.from('customers').select('*').eq('is_active', true).order('name', { ascending: true }),
        sb
          .from('invoices')
          .select('id, invoice_number, customer_id, invoice_date, due_date, total, amount_paid, status')
          .in('status', ['unpaid', 'partial'])
          .order('due_date', { ascending: true })
          .order('invoice_date', { ascending: true }),
        sb
          .from('payments')
          .select('*, invoices(invoice_number), customers(name)')
          .order('paid_on', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(50),
      ]);

      if (seq !== seqRef.current) return;
      if (custRes.error) throw custRes.error;
      if (invRes.error) throw invRes.error;
      if (payRes.error) throw payRes.error;

      setCustomers((custRes.data as Customer[]) || []);
      setOpenInvoices((invRes.data as unknown as Invoice[]) || []);
      setRecentPayments((payRes.data as unknown as Payment[]) || []);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(extractErrorMessage(err));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const balanceByCustomer = useMemo(() => {
    const map: Record<string, number> = {};
    for (const inv of openInvoices) {
      const due = Math.max(0, Number(inv.total) - Number(inv.amount_paid));
      map[inv.customer_id] = (map[inv.customer_id] || 0) + due;
    }
    return map;
  }, [openInvoices]);

  const customerOpenInvoices = useMemo(
    () => openInvoices.filter((i) => i.customer_id === selectedCustomerId),
    [openInvoices, selectedCustomerId]
  );

  const selectedBalance = selectedCustomerId ? balanceByCustomer[selectedCustomerId] || 0 : 0;

  useEffect(() => {
    if (selectedCustomerId) {
      const bal = balanceByCustomer[selectedCustomerId] || 0;
      setAmount(bal > 0 ? bal.toFixed(2) : '');
    } else {
      setAmount('');
    }
    setSubmitError(null);
  }, [selectedCustomerId, balanceByCustomer]);

  const previewAllocations = useMemo(() => {
    let remaining = Number(amount || 0);
    if (!Number.isFinite(remaining) || remaining <= 0) return [];
    const list: { invoice_number: string; amount: number }[] = [];
    for (const inv of customerOpenInvoices) {
      if (remaining <= 0) break;
      const due = Math.max(0, Number(inv.total) - Number(inv.amount_paid));
      if (due <= 0) continue;
      const take = Math.min(remaining, due);
      list.push({ invoice_number: inv.invoice_number, amount: take });
      remaining -= take;
    }
    return list;
  }, [amount, customerOpenInvoices]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setAllocResult(null);

    if (!selectedCustomerId) {
      setSubmitError('Please select a customer.');
      return;
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setSubmitError('Amount must be greater than 0.');
      return;
    }

    setSubmitting(true);
    try {
      const sb = requireSupabase();
      const { data, error: err } = await sb.rpc('record_customer_payment', {
        p_customer_id: selectedCustomerId,
        p_amount: amt,
        p_method: method,
        p_paid_on: paidOn || today,
        p_reference: reference.trim() || null,
        p_notes: notes.trim() || null,
      });
      if (err) throw err;
      const res = data as CustomerPaymentAllocationResult;
      setAllocResult(res);
      showToast('Customer payment recorded', 'success');
      setReference('');
      setNotes('');
      await loadData();
    } catch (err) {
      setSubmitError(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <h1 className="page-title">{strings.payments.title}</h1>
      </div>

      {error && (
        <div className="alert-banner alert-error" style={{ justifyContent: 'space-between' }}>
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadData()}>
            {strings.common.retry}
          </button>
        </div>
      )}

      <div className="form-grid form-grid-2">
        <section className="glass-card">
          <h2 className="card-title" style={{ marginBlockEnd: 14 }}>
            {strings.payments.collectTitle}
          </h2>

          <form onSubmit={handleSubmit} className="form-grid">
            {submitError && (
              <div className="alert-banner alert-error" role="alert">
                {submitError}
              </div>
            )}

            {allocResult && (
              <div className="alert-banner alert-success" style={{ flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={18} />
                  <strong>
                    {strings.payments.allocationResultTitle}:{' '}
                    <span className="tabular">{formatMoney(allocResult.allocated, currency)}</span>{' '}
                    ({allocResult.invoices_paid} invoices)
                  </strong>
                </div>
                {(allocResult.allocations || []).map((a) => (
                  <div key={a.invoice_number} className="tabular" style={{ fontSize: 13 }}>
                    {a.invoice_number}: {formatMoney(a.amount, currency)}
                  </div>
                ))}
              </div>
            )}

            <div className="field">
              <label className="field-label" htmlFor="cp-customer">
                {strings.payments.selectCustomer} *
              </label>
              <select
                id="cp-customer"
                className="select"
                value={selectedCustomerId}
                onChange={(e) => {
                  setAllocResult(null);
                  setSelectedCustomerId(e.target.value);
                }}
                disabled={loading}
                required
              >
                <option value="">{loading ? strings.common.loading : 'Select customer...'}</option>
                {customers.map((c) => {
                  const bal = balanceByCustomer[c.id] || 0;
                  return (
                    <option key={c.id} value={c.id}>
                      {c.name} ({formatMoney(bal, currency)})
                    </option>
                  );
                })}
              </select>
            </div>

            {selectedCustomerId && (
              <div className="nested-tile" style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="caption">{strings.customers.outstandingBalance}</span>
                <strong className="tabular">{formatMoney(selectedBalance, currency)}</strong>
              </div>
            )}

            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="cp-amount">
                  {strings.payments.amount} *
                </label>
                <input
                  id="cp-amount"
                  type="text"
                  inputMode="decimal"
                  className="input tabular"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="cp-method">
                  {strings.payments.method}
                </label>
                <select
                  id="cp-method"
                  className="select"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                >
                  <option value="bank_transfer">{strings.paymentMethods.bank_transfer}</option>
                  <option value="cash">{strings.paymentMethods.cash}</option>
                  <option value="cheque">{strings.paymentMethods.cheque}</option>
                  <option value="card">{strings.paymentMethods.card}</option>
                  <option value="other">{strings.paymentMethods.other}</option>
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="cp-date">
                  {strings.payments.paidOn}
                </label>
                <input
                  id="cp-date"
                  type="date"
                  className="input"
                  value={paidOn}
                  onChange={(e) => setPaidOn(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="cp-ref">
                  {strings.payments.reference}
                </label>
                <input
                  id="cp-ref"
                  type="text"
                  className="input"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="cp-notes">
                {strings.payments.notes}
              </label>
              <input
                id="cp-notes"
                type="text"
                className="input"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            {previewAllocations.length > 0 && (
              <div className="nested-tile" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="caption" style={{ fontWeight: 700 }}>
                  {strings.payments.previewNotice}
                </span>
                {previewAllocations.map((a) => (
                  <div
                    key={a.invoice_number}
                    style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}
                  >
                    <span>{a.invoice_number}</span>
                    <strong className="tabular">{formatMoney(a.amount, currency)}</strong>
                  </div>
                ))}
              </div>
            )}

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              <CreditCard size={16} />
              {submitting ? strings.common.saving : strings.payments.submitPayment}
            </button>
          </form>
        </section>

        <section className="glass-card">
          <h2 className="card-title" style={{ marginBlockEnd: 14 }}>
            {strings.payments.recentPaymentsTitle}
          </h2>

          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="skeleton" style={{ height: 52 }} />
              <div className="skeleton" style={{ height: 52 }} />
            </div>
          ) : recentPayments.length === 0 ? (
            <p className="caption">{strings.payments.emptyRecent}</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {recentPayments.map((p) => {
                const isReversed = Boolean(p.reversed_at);
                return (
                  <div
                    key={p.id}
                    className="nested-tile"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700 }}>
                        {p.customers?.name || '—'} ·{' '}
                        <Link
                          to={`/invoices/${p.invoice_id}`}
                          style={{ color: 'inherit' }}
                        >
                          {p.invoices?.invoice_number || 'Invoice'}
                        </Link>
                      </div>
                      <div className="caption">
                        {formatDisplayDate(p.paid_on)} ·{' '}
                        {strings.paymentMethods[p.method] || p.method}
                        {p.reference ? ` · ${p.reference}` : ''}
                      </div>
                      {isReversed && (
                        <div className="caption text-red">
                          {strings.sales.reversedLabel}: {p.reversal_reason || 'Reversed'}
                        </div>
                      )}
                    </div>
                    <strong
                      className="tabular"
                      style={{
                        textDecoration: isReversed ? 'line-through' : 'none',
                        color: isReversed ? 'var(--muted)' : 'var(--ink)',
                      }}
                    >
                      {formatMoney(p.amount, currency)}
                    </strong>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
