import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, CreditCard, Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { extractErrorMessage, formatDisplayDate, formatMoney } from '../lib/format';
import { strings } from '../constants/strings.en';
import { StatusBadge } from '../components/StatusBadge';
import { MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';
import type {
  Customer,
  CustomerPaymentAllocationResult,
  Invoice,
  Payment,
  PaymentMethod,
} from '../types/database';

interface InvoiceItemSummary {
  invoice_id: string;
  description: string;
  quantity: number;
}

export function PaymentsPage() {
  const { currency, today } = useAuth();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const preselectedCustId = searchParams.get('customerId') || '';

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [openInvoices, setOpenInvoices] = useState<Invoice[]>([]);
  const [itemsByInvoice, setItemsByInvoice] = useState<Record<string, InvoiceItemSummary[]>>({});
  const [recentPayments, setRecentPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const [rightTab, setRightTab] = useState<'due' | 'recent'>('due');
  const [dueFilter, setDueFilter] = useState<'all' | 'overdue'>('all');
  const [dueSearch, setDueSearch] = useState('');

  const [selectedCustomerId, setSelectedCustomerId] = useState(preselectedCustId);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [allocResult, setAllocResult] = useState<CustomerPaymentAllocationResult | null>(null);
  const formCardRef = useRef<HTMLElement | null>(null);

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
          .select(
            'id, invoice_number, customer_id, invoice_date, due_date, sale_type, total, amount_paid, status, customers(name)'
          )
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

      const invRows = (invRes.data as unknown as Invoice[]) || [];
      setCustomers((custRes.data as Customer[]) || []);
      setOpenInvoices(invRows);
      setRecentPayments((payRes.data as unknown as Payment[]) || []);

      if (invRows.length > 0) {
        const openIds = invRows.map((i) => i.id);
        const { data: itemRows } = await sb
          .from('invoice_items')
          .select('invoice_id, description, quantity')
          .in('invoice_id', openIds)
          .order('line_no', { ascending: true });
        if (seq !== seqRef.current) return;
        const grouped: Record<string, InvoiceItemSummary[]> = {};
        for (const row of (itemRows as InvoiceItemSummary[] | null) || []) {
          if (!grouped[row.invoice_id]) grouped[row.invoice_id] = [];
          grouped[row.invoice_id].push(row);
        }
        setItemsByInvoice(grouped);
      } else {
        setItemsByInvoice({});
      }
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

  useEffect(() => {
    if (preselectedCustId) {
      setSelectedCustomerId(preselectedCustId);
    }
  }, [preselectedCustId]);

  const balanceByCustomer = useMemo(() => {
    const map: Record<string, number> = {};
    for (const inv of openInvoices) {
      const due = Math.max(0, Number(inv.total) - Number(inv.amount_paid));
      map[inv.customer_id] = (map[inv.customer_id] || 0) + due;
    }
    return map;
  }, [openInvoices]);

  const totalDueAll = useMemo(
    () =>
      openInvoices.reduce(
        (sum, inv) => sum + Math.max(0, Number(inv.total) - Number(inv.amount_paid)),
        0
      ),
    [openInvoices]
  );

  const filteredDueInvoices = useMemo(() => {
    const q = dueSearch.trim().toLowerCase();
    return openInvoices.filter((inv) => {
      const due = Math.max(0, Number(inv.total) - Number(inv.amount_paid));
      if (due <= 0) return false;
      if (dueFilter === 'overdue' && !(inv.due_date && inv.due_date < today)) {
        return false;
      }
      if (q) {
        const custName = (inv.customers?.name || '').toLowerCase();
        const invNum = (inv.invoice_number || '').toLowerCase();
        const itemsText = (itemsByInvoice[inv.id] || [])
          .map((it) => it.description.toLowerCase())
          .join(' ');
        if (!custName.includes(q) && !invNum.includes(q) && !itemsText.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [openInvoices, dueFilter, dueSearch, today, itemsByInvoice]);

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

  const handleSelectDueCustomer = (customerId: string, invoiceBalance?: number) => {
    setAllocResult(null);
    setSelectedCustomerId(customerId);
    if (invoiceBalance && invoiceBalance > 0) {
      window.setTimeout(() => {
        setAmount(invoiceBalance.toFixed(2));
      }, 0);
    }
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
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

    submitLockRef.current = true;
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
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <h1 className="page-title">{strings.payments.title}</h1>
        <MotionDiv className="glass-card" style={{ paddingBlock: 10, paddingInline: 18 }} delay={0}>
          <span className="caption">{strings.payments.totalPaymentDue}: </span>
          <strong className="tabular">{loading ? '—' : formatMoney(totalDueAll, currency)}</strong>
        </MotionDiv>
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
        <MotionSection className="glass-card" ref={formCardRef} delay={0.04}>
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
        </MotionSection>

        <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} delay={0.1}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <SlidingSegmented activeKey={rightTab} role="tablist" aria-label="Payments view">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'due'}
                className={`segmented-btn ${rightTab === 'due' ? 'is-active' : ''}`}
                onClick={() => setRightTab('due')}
              >
                {strings.payments.dueTab} ({openInvoices.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'recent'}
                className={`segmented-btn ${rightTab === 'recent' ? 'is-active' : ''}`}
                onClick={() => setRightTab('recent')}
              >
                {strings.payments.recentPaymentsTitle}
              </button>
            </SlidingSegmented>
          </div>

          {rightTab === 'due' ? (
            <>
              <p className="caption" style={{ margin: 0 }}>
                {strings.payments.dueSubtitle}
              </p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <div className="search-box">
                  <Search size={16} className="search-box-icon" />
                  <input
                    type="search"
                    className="input"
                    placeholder={strings.payments.dueSearchPlaceholder}
                    value={dueSearch}
                    onChange={(e) => setDueSearch(e.target.value)}
                    aria-label={strings.payments.dueSearchPlaceholder}
                  />
                </div>
                <div className="chip-row" role="group" aria-label="Payment due filter">
                  <button
                    type="button"
                    className={`chip ${dueFilter === 'all' ? 'is-active' : ''}`}
                    onClick={() => setDueFilter('all')}
                  >
                    {strings.payments.filterAllDue}
                  </button>
                  <button
                    type="button"
                    className={`chip ${dueFilter === 'overdue' ? 'is-active' : ''}`}
                    onClick={() => setDueFilter('overdue')}
                  >
                    {strings.payments.filterOverdueOnly}
                  </button>
                </div>
              </div>

              {loading ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="skeleton" style={{ height: 64 }} />
                  <div className="skeleton" style={{ height: 64 }} />
                </div>
              ) : filteredDueInvoices.length === 0 ? (
                <div className="state-box" style={{ paddingBlock: 24 }}>
                  <div className="state-icon">
                    <Clock size={20} />
                  </div>
                  <p className="caption" style={{ margin: 0 }}>
                    {strings.payments.emptyDue}
                  </p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {filteredDueInvoices.map((inv) => {
                    const due = Math.max(0, Number(inv.total) - Number(inv.amount_paid));
                    const items = itemsByInvoice[inv.id] || [];
                    const itemSummary = items
                      .slice(0, 3)
                      .map((it) => `${it.quantity}× ${it.description}`)
                      .join(', ');
                    const moreCount = items.length > 3 ? ` +${items.length - 3} more` : '';
                    return (
                      <div
                        key={inv.id}
                        className="nested-tile"
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            gap: 10,
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700 }}>
                              <Link
                                to={`/customers/${inv.customer_id}`}
                                style={{ color: 'inherit', textDecoration: 'none' }}
                              >
                                {inv.customers?.name || '—'}
                              </Link>{' '}
                              ·{' '}
                              <Link to={`/invoices/${inv.id}`} style={{ color: 'inherit' }}>
                                {inv.invoice_number}
                              </Link>
                            </div>
                            {itemSummary && (
                              <div className="caption" style={{ marginTop: 2 }}>
                                {itemSummary}
                                {moreCount}
                              </div>
                            )}
                            <div className="caption" style={{ marginTop: 2 }}>
                              {strings.sales.dueDate}: {formatDisplayDate(inv.due_date)}
                            </div>
                          </div>

                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'flex-end',
                              gap: 4,
                              flexShrink: 0,
                            }}
                          >
                            <strong className="tabular" style={{ fontSize: 15 }}>
                              {formatMoney(due, currency)}
                            </strong>
                            <StatusBadge
                              status={inv.status}
                              dueDate={inv.due_date}
                              today={today}
                              saleType={inv.sale_type}
                            />
                          </div>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'flex-end',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <Link to={`/invoices/${inv.id}`} className="btn btn-secondary btn-sm">
                            {strings.sales.invoiceHeading}
                          </Link>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => handleSelectDueCustomer(inv.customer_id, due)}
                          >
                            <CreditCard size={14} />
                            {strings.payments.collectNow}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : loading ? (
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
                        <Link to={`/invoices/${p.invoice_id}`} style={{ color: 'inherit' }}>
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
        </MotionSection>
      </div>
    </div>
  );
}
