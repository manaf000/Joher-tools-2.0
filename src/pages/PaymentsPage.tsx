import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, CreditCard, Download, Search } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { CURRENCIES, normalizeCurrency, sumByCurrency } from '../lib/currency';
import { extractErrorMessage, formatDisplayDate, formatMoney } from '../lib/format';
import { exportToXlsx } from '../lib/excel';
import { StatusBadge } from '../components/StatusBadge';
import { MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';
import { PageSettingsButton } from '../components/PageSettingsDrawer';
import type {
  CurrencyCode,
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
  const { today, pageSettings } = useAuth();
  const { t, lang, localizedName } = useLanguage();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const preselectedCustId = searchParams.get('customerId') || '';

  const defaultMethod: PaymentMethod = pageSettings.payments?.default_method || 'bank_transfer';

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
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>('YER');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>(defaultMethod);
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const submitLockRef = useRef(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [allocResult, setAllocResult] = useState<CustomerPaymentAllocationResult | null>(null);
  const [allocCurrency, setAllocCurrency] = useState<CurrencyCode>('YER');
  const formCardRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (pageSettings.payments?.default_method) {
      setMethod(pageSettings.payments.default_method);
    }
  }, [pageSettings.payments?.default_method]);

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
            'id, invoice_number, customer_id, invoice_date, due_date, sale_type, currency, total, amount_paid, status, customers(name, name_ar)'
          )
          .in('status', ['unpaid', 'partial'])
          .order('due_date', { ascending: true })
          .order('invoice_date', { ascending: true }),
        sb
          .from('payments')
          .select('*, invoices(invoice_number), customers(name, name_ar)')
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

  const balanceByCustomerInCurr = useMemo(() => {
    const map: Record<string, number> = {};
    for (const inv of openInvoices) {
      if (normalizeCurrency(inv.currency) !== selectedCurrency) continue;
      const due = Math.max(0, Number(inv.total) - Number(inv.amount_paid));
      map[inv.customer_id] = (map[inv.customer_id] || 0) + due;
    }
    return map;
  }, [openInvoices, selectedCurrency]);

  const totalDueByCurrency = useMemo(
    () =>
      sumByCurrency(
        openInvoices,
        (inv) => inv.currency,
        (inv) => Math.max(0, Number(inv.total) - Number(inv.amount_paid))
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
        const custName = `${inv.customers?.name || ''} ${inv.customers?.name_ar || ''}`.toLowerCase();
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
    () =>
      openInvoices.filter(
        (i) => i.customer_id === selectedCustomerId && normalizeCurrency(i.currency) === selectedCurrency
      ),
    [openInvoices, selectedCustomerId, selectedCurrency]
  );

  const selectedBalance = selectedCustomerId
    ? balanceByCustomerInCurr[selectedCustomerId] || 0
    : 0;

  useEffect(() => {
    if (selectedCustomerId) {
      const bal = balanceByCustomerInCurr[selectedCustomerId] || 0;
      setAmount(bal > 0 ? bal.toFixed(2) : '');
    } else {
      setAmount('');
    }
    setSubmitError(null);
  }, [selectedCustomerId, selectedCurrency, balanceByCustomerInCurr]);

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

  const handleSelectDueInvoice = (inv: Invoice, due: number) => {
    setAllocResult(null);
    const curr = normalizeCurrency(inv.currency);
    setSelectedCurrency(curr);
    setSelectedCustomerId(inv.customer_id);
    window.setTimeout(() => {
      setAmount(due > 0 ? due.toFixed(2) : '');
    }, 0);
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    setSubmitError(null);
    setAllocResult(null);

    if (!selectedCustomerId) {
      setSubmitError(t.sales.errSelectCustomer);
      return;
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setSubmitError(`${t.payments.amount} > 0`);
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
        p_currency: selectedCurrency,
      });
      if (err) throw err;
      const res = data as CustomerPaymentAllocationResult;
      setAllocCurrency(selectedCurrency);
      setAllocResult(res);
      showToast(t.common.saved, 'success');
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

  const handleExportPayments = async () => {
    if (recentPayments.length === 0) {
      showToast(t.common.noDataToExport, 'info');
      return;
    }
    await exportToXlsx(
      'joher-payments',
      t.payments.title,
      [
        { header: 'Paid On', key: 'paid_on', width: 14, getValue: (r) => r.paid_on },
        { header: 'Invoice #', key: 'invoice', width: 18, getValue: (r) => r.invoice },
        { header: 'Customer', key: 'customer', width: 24, getValue: (r) => r.customer },
        { header: 'Currency', key: 'currency', width: 10, getValue: (r) => r.currency },
        { header: 'Amount', key: 'amount', width: 14, getValue: (r) => r.amount },
        { header: 'Method', key: 'method', width: 16, getValue: (r) => r.method },
        { header: 'Reference', key: 'reference', width: 18, getValue: (r) => r.reference },
        { header: 'Status', key: 'status', width: 14, getValue: (r) => r.status },
      ],
      recentPayments.map((p) => ({
        paid_on: p.paid_on,
        invoice: p.invoices?.invoice_number || '',
        customer: p.customers ? localizedName(p.customers) : '',
        currency: normalizeCurrency(p.currency),
        amount: p.amount,
        method: t.paymentMethods[p.method] || p.method,
        reference: p.reference || '',
        status: p.reversed_at ? t.sales.reversedLabel : t.sales.statusPaid,
      }))
    );
    showToast(t.common.exportedToast, 'success');
  };

  const activeTotalDueCurrencies = CURRENCIES.filter((c) => (totalDueByCurrency[c] || 0) > 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <h1 className="page-title">{t.payments.title}</h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <PageSettingsButton page="payments" />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleExportPayments()}
          >
            <Download size={15} />
            {t.common.exportExcel}
          </button>
          <MotionDiv className="glass-card" style={{ paddingBlock: 10, paddingInline: 18 }} delay={0}>
            <span className="caption">{t.payments.totalPaymentDue}: </span>
            <strong className="tabular">
              {loading
                ? '—'
                : activeTotalDueCurrencies.length === 0
                  ? formatMoney(0, 'YER', lang)
                  : activeTotalDueCurrencies
                      .map((c) => formatMoney(totalDueByCurrency[c] || 0, c, lang))
                      .join(' · ')}
            </strong>
          </MotionDiv>
        </div>
      </div>

      {error && (
        <div className="alert-banner alert-error" style={{ justifyContent: 'space-between' }}>
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadData()}>
            {t.common.retry}
          </button>
        </div>
      )}

      <div className="form-grid form-grid-2">
        <MotionSection className="glass-card" ref={formCardRef} delay={0.04}>
          <h2 className="card-title" style={{ marginBlockEnd: 14 }}>
            {t.payments.collectTitle}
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
                    {t.payments.allocationResultTitle}:{' '}
                    <span className="tabular">
                      {formatMoney(allocResult.allocated, allocCurrency, lang)}
                    </span>{' '}
                    ({allocResult.invoices_paid} {t.payments.invoicesPaidCount})
                  </strong>
                </div>
                {(allocResult.allocations || []).map((a) => (
                  <div key={a.invoice_number} className="tabular" style={{ fontSize: 13 }}>
                    <bdi dir="ltr">{a.invoice_number}</bdi>:{' '}
                    {formatMoney(a.amount, allocCurrency, lang)}
                  </div>
                ))}
              </div>
            )}

            <div className="field">
              <span className="field-label">{t.common.currency}</span>
              <SlidingSegmented
                activeKey={selectedCurrency}
                role="group"
                aria-label={t.common.currency}
                style={{ width: '100%' }}
              >
                {CURRENCIES.map((code) => (
                  <button
                    key={code}
                    type="button"
                    className={`segmented-btn ${selectedCurrency === code ? 'is-active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      setAllocResult(null);
                      setSelectedCurrency(code);
                    }}
                  >
                    {t.currencies[code]}
                  </button>
                ))}
              </SlidingSegmented>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="cp-customer">
                {t.payments.selectCustomer} *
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
                <option value="">
                  {loading ? t.common.loading : t.sales.selectCustomer}
                </option>
                {customers.map((c) => {
                  const bal = balanceByCustomerInCurr[c.id] || 0;
                  return (
                    <option key={c.id} value={c.id}>
                      {localizedName(c)} ({formatMoney(bal, selectedCurrency, lang)})
                    </option>
                  );
                })}
              </select>
            </div>

            {selectedCustomerId && (
              <div className="nested-tile" style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="caption">
                  {t.customers.outstandingBalance} ({selectedCurrency})
                </span>
                <strong className="tabular">{formatMoney(selectedBalance, selectedCurrency, lang)}</strong>
              </div>
            )}

            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="cp-amount">
                  {t.payments.amount} ({selectedCurrency}) *
                </label>
                <input
                  id="cp-amount"
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  className="input tabular"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="cp-method">
                  {t.payments.method}
                </label>
                <select
                  id="cp-method"
                  className="select"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                >
                  <option value="cash">{t.paymentMethods.cash}</option>
                  <option value="bank_transfer">{t.paymentMethods.bank_transfer}</option>
                  <option value="cheque">{t.paymentMethods.cheque}</option>
                  <option value="card">{t.paymentMethods.card}</option>
                  <option value="other">{t.paymentMethods.other}</option>
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="cp-date">
                  {t.payments.paidOn}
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
                  {t.payments.reference}
                </label>
                <input
                  id="cp-ref"
                  type="text"
                  dir="ltr"
                  className="input"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="cp-notes">
                {t.payments.notes}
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
                  {t.payments.previewNotice}
                </span>
                {previewAllocations.map((a) => (
                  <div
                    key={a.invoice_number}
                    style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}
                  >
                    <span>
                      <bdi dir="ltr">{a.invoice_number}</bdi>
                    </span>
                    <strong className="tabular">{formatMoney(a.amount, selectedCurrency, lang)}</strong>
                  </div>
                ))}
              </div>
            )}

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              <CreditCard size={16} />
              {submitting ? t.common.saving : t.payments.submitPayment}
            </button>
          </form>
        </MotionSection>

        <MotionSection
          className="glass-card"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          delay={0.1}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <SlidingSegmented activeKey={rightTab} role="tablist" aria-label={t.payments.title}>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'due'}
                className={`segmented-btn ${rightTab === 'due' ? 'is-active' : ''}`}
                onClick={() => setRightTab('due')}
              >
                {t.payments.dueTab} ({openInvoices.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'recent'}
                className={`segmented-btn ${rightTab === 'recent' ? 'is-active' : ''}`}
                onClick={() => setRightTab('recent')}
              >
                {t.payments.recentPaymentsTitle}
              </button>
            </SlidingSegmented>
          </div>

          {rightTab === 'due' ? (
            <>
              <p className="caption" style={{ margin: 0 }}>
                {t.payments.dueSubtitle}
              </p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <div className="search-box">
                  <Search size={16} className="search-box-icon" />
                  <input
                    type="search"
                    className="input"
                    placeholder={t.payments.dueSearchPlaceholder}
                    value={dueSearch}
                    onChange={(e) => setDueSearch(e.target.value)}
                    aria-label={t.payments.dueSearchPlaceholder}
                  />
                </div>
                <div className="chip-row" role="group" aria-label={t.payments.dueTab}>
                  <button
                    type="button"
                    className={`chip ${dueFilter === 'all' ? 'is-active' : ''}`}
                    onClick={() => setDueFilter('all')}
                  >
                    {t.payments.filterAllDue}
                  </button>
                  <button
                    type="button"
                    className={`chip ${dueFilter === 'overdue' ? 'is-active' : ''}`}
                    onClick={() => setDueFilter('overdue')}
                  >
                    {t.payments.filterOverdueOnly}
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
                    {t.payments.emptyDue}
                  </p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {filteredDueInvoices.map((inv) => {
                    const invCurr = normalizeCurrency(inv.currency);
                    const due = Math.max(0, Number(inv.total) - Number(inv.amount_paid));
                    const items = itemsByInvoice[inv.id] || [];
                    const itemSummary = items
                      .slice(0, 3)
                      .map((it) => `${it.quantity}× ${it.description}`)
                      .join(', ');
                    const moreCount = items.length > 3 ? ` +${items.length - 3}` : '';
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
                                {inv.customers ? localizedName(inv.customers) : '—'}
                              </Link>{' '}
                              ·{' '}
                              <Link to={`/invoices/${inv.id}`} style={{ color: 'inherit' }}>
                                <bdi dir="ltr">{inv.invoice_number}</bdi>
                              </Link>
                            </div>
                            {itemSummary && (
                              <div className="caption" style={{ marginTop: 2 }}>
                                {itemSummary}
                                {moreCount}
                              </div>
                            )}
                            <div className="caption" style={{ marginTop: 2 }}>
                              {t.sales.dueDate}: {formatDisplayDate(inv.due_date, lang)}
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
                              {formatMoney(due, invCurr, lang)}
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
                            {t.sales.invoiceHeading}
                          </Link>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => handleSelectDueInvoice(inv, due)}
                          >
                            <CreditCard size={14} />
                            {t.payments.collectNow}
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
            <p className="caption">{t.payments.emptyRecent}</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {recentPayments.map((p) => {
                const isReversed = Boolean(p.reversed_at);
                const pCurr = normalizeCurrency(p.currency);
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
                        {p.customers ? localizedName(p.customers) : '—'} ·{' '}
                        <Link to={`/invoices/${p.invoice_id}`} style={{ color: 'inherit' }}>
                          <bdi dir="ltr">{p.invoices?.invoice_number || t.sales.invoiceHeading}</bdi>
                        </Link>
                      </div>
                      <div className="caption">
                        {formatDisplayDate(p.paid_on, lang)} ·{' '}
                        {t.paymentMethods[p.method] || p.method}
                        {p.reference && (
                          <>
                            {' '}
                            · <bdi dir="ltr">{p.reference}</bdi>
                          </>
                        )}
                      </div>
                      {isReversed && (
                        <div className="caption text-red">
                          {t.sales.reversedLabel}: {p.reversal_reason || t.sales.reversedLabel}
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
                      {formatMoney(p.amount, pCurr, lang)}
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
