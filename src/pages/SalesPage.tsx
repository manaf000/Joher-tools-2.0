import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ClipboardList, FileCheck2, Plus, Search, ShoppingBag, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import {
  extractErrorMessage,
  formatDisplayDate,
  formatMoney,
  getMonthStartYMD,
} from '../lib/format';
import { strings } from '../constants/strings.en';
import { getPermissions } from '../lib/permissions';
import {
  deleteSalesDocument,
  isDeletePermissionError,
} from '../lib/salesDelete';
import type { Invoice, Order, Quote } from '../types/database';
import { OrderStatusBadge, QuoteStatusBadge, StatusBadge } from '../components/StatusBadge';
import { DeleteSalesModal, type SalesDeleteTarget } from '../components/DeleteSalesModal';
import { MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';

type SalesTab = 'sales' | 'quotes' | 'orders';
const PAGE_SIZE = 50;

export function SalesPage() {
  const { role, currency, today } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const perms = getPermissions(role);
  const canCreate = perms.canCreateSale;
  const canDelete = perms.canDeleteSales;

  const rawTab = searchParams.get('tab');
  const activeTab: SalesTab =
    rawTab === 'quotes' || rawTab === 'orders' || rawTab === 'sales' ? rawTab : 'sales';

  const rawFilter = searchParams.get('filter') || 'all';
  const [statusFilter, setStatusFilter] = useState<string>(rawFilter);
  const [dateMode, setDateMode] = useState<'today' | 'month' | 'all' | 'custom'>(() =>
    rawFilter === 'open' || rawFilter === 'overdue' ? 'all' : 'month'
  );
  const [fromDate, setFromDate] = useState(() =>
    rawFilter === 'open' || rawFilter === 'overdue' ? '' : getMonthStartYMD(today)
  );
  const [toDate, setToDate] = useState(() =>
    rawFilter === 'open' || rawFilter === 'overdue' ? '' : today
  );
  const [search, setSearch] = useState('');

  const [salesRows, setSalesRows] = useState<Invoice[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const [deleteTarget, setDeleteTarget] = useState<SalesDeleteTarget | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletePermMissing, setDeletePermMissing] = useState(false);

  useEffect(() => {
    const next = searchParams.get('filter') || 'all';
    setStatusFilter(next);
    if (next === 'open' || next === 'overdue') {
      setDateMode('all');
    }
  }, [searchParams]);

  useEffect(() => {
    if (dateMode === 'today') {
      setFromDate(today);
      setToDate(today);
    } else if (dateMode === 'month') {
      setFromDate(getMonthStartYMD(today));
      setToDate(today);
    } else if (dateMode === 'all') {
      setFromDate('');
      setToDate('');
    }
  }, [dateMode, today]);

  const setTab = (nextTab: SalesTab) => {
    setSearchParams({ tab: nextTab, filter: 'all' }, { replace: true });
    setStatusFilter('all');
  };

  const setFilter = (nextFilter: string) => {
    setStatusFilter(nextFilter);
    if (activeTab === 'sales' && (nextFilter === 'open' || nextFilter === 'overdue')) {
      setDateMode('all');
    }
    setSearchParams({ tab: activeTab, filter: nextFilter }, { replace: true });
  };

  const fetchTabRows = useCallback(
    async (offset: number, append: boolean) => {
      const seq = ++seqRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const sb = requireSupabase();
        const q = search.trim();
        let matchingCustIds: string[] | null = null;
        if (q) {
          const { data: custRows, error: custErr } = await sb
            .from('customers')
            .select('id')
            .ilike('name', `%${q}%`)
            .limit(100);
          if (custErr) throw custErr;
          if (seq !== seqRef.current) return;
          matchingCustIds = (custRows || []).map((c) => c.id as string);
        }

        if (activeTab === 'quotes') {
          let query = sb
            .from('quotes')
            .select('*, customers(name)')
            .order('quote_date', { ascending: false })
            .order('created_at', { ascending: false })
            .range(offset, offset + PAGE_SIZE - 1);

          if (fromDate) query = query.gte('quote_date', fromDate);
          if (toDate) query = query.lte('quote_date', toDate);

          if (statusFilter === 'open') {
            query = query.eq('status', 'open').gte('valid_until', today);
          } else if (statusFilter === 'expired') {
            query = query.eq('status', 'open').lt('valid_until', today);
          } else if (['accepted', 'rejected', 'converted'].includes(statusFilter)) {
            query = query.eq('status', statusFilter);
          }

          if (q) {
            if (matchingCustIds && matchingCustIds.length > 0) {
              query = query.or(
                `quote_number.ilike.%${q}%,customer_id.in.(${matchingCustIds.join(',')})`
              );
            } else {
              query = query.ilike('quote_number', `%${q}%`);
            }
          }

          const { data, error: err } = await query;
          if (seq !== seqRef.current) return;
          if (err) throw err;
          const rows = (data as unknown as Quote[]) || [];
          setHasMore(rows.length === PAGE_SIZE);
          setQuotes((prev) => (append ? [...prev, ...rows] : rows));
        } else if (activeTab === 'orders') {
          let query = sb
            .from('orders')
            .select('*, customers(name)')
            .order('order_date', { ascending: false })
            .order('created_at', { ascending: false })
            .range(offset, offset + PAGE_SIZE - 1);

          if (fromDate) query = query.gte('order_date', fromDate);
          if (toDate) query = query.lte('order_date', toDate);

          if (['open', 'invoiced', 'cancelled'].includes(statusFilter)) {
            query = query.eq('status', statusFilter);
          }

          if (q) {
            if (matchingCustIds && matchingCustIds.length > 0) {
              query = query.or(
                `order_number.ilike.%${q}%,customer_id.in.(${matchingCustIds.join(',')})`
              );
            } else {
              query = query.ilike('order_number', `%${q}%`);
            }
          }

          const { data, error: err } = await query;
          if (seq !== seqRef.current) return;
          if (err) throw err;
          const rows = (data as unknown as Order[]) || [];
          setHasMore(rows.length === PAGE_SIZE);
          setOrders((prev) => (append ? [...prev, ...rows] : rows));
        } else {
          let query = sb
            .from('invoices')
            .select('*, customers(name)')
            .order('invoice_date', { ascending: false })
            .order('created_at', { ascending: false })
            .range(offset, offset + PAGE_SIZE - 1);

          if (fromDate) query = query.gte('invoice_date', fromDate);
          if (toDate) query = query.lte('invoice_date', toDate);

          if (statusFilter === 'direct' || statusFilter === 'credit') {
            query = query.eq('sale_type', statusFilter);
          } else if (['unpaid', 'partial', 'paid', 'void'].includes(statusFilter)) {
            query = query.eq('status', statusFilter);
          } else if (statusFilter === 'overdue') {
            query = query.in('status', ['unpaid', 'partial']).lt('due_date', today);
          } else if (statusFilter === 'open') {
            query = query.in('status', ['unpaid', 'partial']);
          }

          if (q) {
            if (matchingCustIds && matchingCustIds.length > 0) {
              query = query.or(
                `invoice_number.ilike.%${q}%,customer_id.in.(${matchingCustIds.join(',')})`
              );
            } else {
              query = query.ilike('invoice_number', `%${q}%`);
            }
          }

          const { data, error: err } = await query;
          if (seq !== seqRef.current) return;
          if (err) throw err;
          const rows = (data as unknown as Invoice[]) || [];
          setHasMore(rows.length === PAGE_SIZE);
          setSalesRows((prev) => (append ? [...prev, ...rows] : rows));
        }
      } catch (err) {
        if (seq !== seqRef.current) return;
        setError(extractErrorMessage(err));
      } finally {
        if (seq === seqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [activeTab, statusFilter, fromDate, toDate, search, today]
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      void fetchTabRows(0, false);
    }, 200);
    return () => window.clearTimeout(t);
  }, [fetchTabRows]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    setDeletePermMissing(false);
    try {
      await deleteSalesDocument(deleteTarget.kind, deleteTarget.id);
      if (deleteTarget.kind === 'sale') {
        setSalesRows((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      } else if (deleteTarget.kind === 'quote') {
        setQuotes((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      } else {
        setOrders((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      }
      showToast('Record deleted', 'success');
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(extractErrorMessage(err));
      setDeletePermMissing(isDeletePermissionError(err));
    } finally {
      setDeleting(false);
    }
  };

  const saleChips = [
    { key: 'all', label: strings.sales.statusAll },
    { key: 'open', label: strings.sales.statusPaymentDue },
    { key: 'direct', label: strings.sales.statusDirect },
    { key: 'credit', label: strings.sales.statusCredit },
    { key: 'paid', label: strings.sales.statusPaid },
    { key: 'unpaid', label: strings.sales.statusUnpaid },
    { key: 'partial', label: strings.sales.statusPartial },
    { key: 'overdue', label: strings.sales.statusOverdue },
    { key: 'void', label: strings.sales.statusVoid },
  ];

  const quoteChips = [
    { key: 'all', label: strings.sales.statusAll },
    { key: 'open', label: strings.sales.statusOpen },
    { key: 'accepted', label: strings.sales.statusAccepted },
    { key: 'rejected', label: strings.sales.statusRejected },
    { key: 'converted', label: strings.sales.statusConverted },
    { key: 'expired', label: strings.sales.statusExpired },
  ];

  const orderChips = [
    { key: 'all', label: strings.sales.statusAll },
    { key: 'open', label: strings.sales.statusOpen },
    { key: 'invoiced', label: strings.sales.statusInvoiced },
    { key: 'cancelled', label: strings.sales.statusCancelled },
  ];

  const activeChips =
    activeTab === 'quotes' ? quoteChips : activeTab === 'orders' ? orderChips : saleChips;

  const currentLength =
    activeTab === 'quotes'
      ? quotes.length
      : activeTab === 'orders'
        ? orders.length
        : salesRows.length;

  const primaryCreateTo =
    activeTab === 'quotes'
      ? '/sales/new/quote'
      : activeTab === 'orders'
        ? '/sales/new/order'
        : '/sales/new';

  const primaryCreateLabel =
    activeTab === 'quotes'
      ? strings.sales.newQuote
      : activeTab === 'orders'
        ? strings.sales.newOrder
        : strings.nav.newSale;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <h1 className="page-title">{strings.sales.title}</h1>
          <SlidingSegmented activeKey={activeTab} role="tablist" aria-label="Sales sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'sales'}
              className={`segmented-btn ${activeTab === 'sales' ? 'is-active' : ''}`}
              onClick={() => setTab('sales')}
            >
              {strings.sales.tabSales}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'quotes'}
              className={`segmented-btn ${activeTab === 'quotes' ? 'is-active' : ''}`}
              onClick={() => setTab('quotes')}
            >
              {strings.sales.tabQuotes}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'orders'}
              className={`segmented-btn ${activeTab === 'orders' ? 'is-active' : ''}`}
              onClick={() => setTab('orders')}
            >
              {strings.sales.tabOrders}
            </button>
          </SlidingSegmented>
        </div>

        {canCreate && (
          <Link to={primaryCreateTo} className="btn btn-primary">
            <Plus size={18} />
            {primaryCreateLabel}
          </Link>
        )}
      </div>

      <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <div className="search-box">
            <Search size={18} className="search-box-icon" />
            <input
              type="search"
              className="input"
              placeholder={strings.sales.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={strings.sales.searchPlaceholder}
            />
          </div>

          <SlidingSegmented activeKey={dateMode} role="group" aria-label="Date range mode">
            <button
              type="button"
              className={`segmented-btn ${dateMode === 'today' ? 'is-active' : ''}`}
              onClick={() => setDateMode('today')}
            >
              {strings.sales.dateToday}
            </button>
            <button
              type="button"
              className={`segmented-btn ${dateMode === 'month' ? 'is-active' : ''}`}
              onClick={() => setDateMode('month')}
            >
              {strings.sales.dateThisMonth}
            </button>
            <button
              type="button"
              className={`segmented-btn ${dateMode === 'all' ? 'is-active' : ''}`}
              onClick={() => setDateMode('all')}
            >
              {strings.sales.dateAll}
            </button>
            <button
              type="button"
              className={`segmented-btn ${dateMode === 'custom' ? 'is-active' : ''}`}
              onClick={() => setDateMode('custom')}
            >
              {strings.sales.dateCustom}
            </button>
          </SlidingSegmented>
        </div>

        {dateMode === 'custom' && (
          <div className="form-grid form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="sales-from">
                {strings.sales.from}
              </label>
              <input
                id="sales-from"
                type="date"
                className="input"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="sales-to">
                {strings.sales.to}
              </label>
              <input
                id="sales-to"
                type="date"
                className="input"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
          </div>
        )}

        <div className="chip-row" role="group" aria-label="Status filter">
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className={`chip ${statusFilter === chip.key ? 'is-active' : ''}`}
              onClick={() => setFilter(chip.key)}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {loading && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="skeleton" style={{ height: 54 }} />
            <div className="skeleton" style={{ height: 54 }} />
            <div className="skeleton" style={{ height: 54 }} />
          </div>
        )}

        {!loading && error && (
          <div className="alert-banner alert-error" style={{ justifyContent: 'space-between' }}>
            <span>{error}</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void fetchTabRows(0, false)}
            >
              {strings.common.retry}
            </button>
          </div>
        )}

        {!loading && !error && currentLength === 0 && (
          <div className="state-box">
            <div className="state-icon">
              {activeTab === 'quotes' ? (
                <FileCheck2 size={22} />
              ) : activeTab === 'orders' ? (
                <ClipboardList size={22} />
              ) : (
                <ShoppingBag size={22} />
              )}
            </div>
            <p style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>
              {activeTab === 'quotes'
                ? strings.sales.emptyQuotes
                : activeTab === 'orders'
                  ? strings.sales.emptyOrders
                  : strings.sales.emptySales}
            </p>
            <p className="caption">
              {activeTab === 'sales' ? strings.sales.emptySalesBody : strings.sales.emptyBody}
            </p>
            {canCreate && (
              <Link to={primaryCreateTo} className="btn btn-primary btn-sm">
                <Plus size={16} />
                {primaryCreateLabel}
              </Link>
            )}
          </div>
        )}

        {/* QUOTES LIST */}
        {!loading && !error && activeTab === 'quotes' && quotes.length > 0 && (
          <>
            <div className="mobile-cards-list">
              {quotes.map((q, idx) => (
                <MotionDiv
                  key={q.id}
                  className="mobile-card-item"
                  style={{ cursor: 'pointer' }}
                  onClick={() => navigate(`/sales/quote/${q.id}`)}
                  delay={Math.min(idx * 0.03, 0.24)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong>{q.quote_number}</strong>
                    <QuoteStatusBadge status={q.status} validUntil={q.valid_until} today={today} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span>{q.customers?.name || '—'}</span>
                    <strong className="tabular">{formatMoney(q.total, currency)}</strong>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <span className="caption">
                      {formatDisplayDate(q.quote_date)} · Valid until {formatDisplayDate(q.valid_until)}
                    </span>
                    {canDelete && (
                      <button
                        type="button"
                        className="btn-trash-subtle"
                        aria-label={`Delete ${q.quote_number}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteError(null);
                          setDeleteTarget({
                            kind: 'quote',
                            id: q.id,
                            docNumber: q.quote_number,
                            customerName: q.customers?.name || '—',
                            total: q.total,
                          });
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </MotionDiv>
              ))}
            </div>

            <div className="desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{strings.sales.quoteNumber}</th>
                    <th>{strings.sales.customer}</th>
                    <th>{strings.sales.quoteDate}</th>
                    <th>{strings.sales.validUntil}</th>
                    <th>{strings.common.status}</th>
                    <th className="text-end">{strings.common.total}</th>
                    {canDelete && <th className="text-end">{strings.common.actions}</th>}
                  </tr>
                </thead>
                <tbody>
                  {quotes.map((q) => (
                    <tr
                      key={q.id}
                      className="is-clickable"
                      onClick={() => navigate(`/sales/quote/${q.id}`)}
                    >
                      <td style={{ fontWeight: 700 }}>{q.quote_number}</td>
                      <td>{q.customers?.name || '—'}</td>
                      <td>{formatDisplayDate(q.quote_date)}</td>
                      <td>{formatDisplayDate(q.valid_until)}</td>
                      <td>
                        <QuoteStatusBadge status={q.status} validUntil={q.valid_until} today={today} />
                      </td>
                      <td className="text-end tabular" style={{ fontWeight: 700 }}>
                        {formatMoney(q.total, currency)}
                      </td>
                      {canDelete && (
                        <td
                          className="text-end"
                          onClick={(e) => {
                            e.stopPropagation();
                          }}
                        >
                          <button
                            type="button"
                            className="btn-trash-subtle"
                            aria-label={`Delete ${q.quote_number}`}
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget({
                                kind: 'quote',
                                id: q.id,
                                docNumber: q.quote_number,
                                customerName: q.customers?.name || '—',
                                total: q.total,
                              });
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* ORDERS LIST */}
        {!loading && !error && activeTab === 'orders' && orders.length > 0 && (
          <>
            <div className="mobile-cards-list">
              {orders.map((o, idx) => (
                <MotionDiv
                  key={o.id}
                  className="mobile-card-item"
                  style={{ cursor: 'pointer' }}
                  onClick={() => navigate(`/sales/order/${o.id}`)}
                  delay={Math.min(idx * 0.03, 0.24)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong>{o.order_number}</strong>
                    <OrderStatusBadge status={o.status} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <span>{o.customers?.name || '—'}</span>
                    <strong className="tabular">{formatMoney(o.total, currency)}</strong>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <span className="caption">
                      {formatDisplayDate(o.order_date)}
                      {o.expected_date ? ` · Expected ${formatDisplayDate(o.expected_date)}` : ''}
                    </span>
                    {canDelete && (
                      <button
                        type="button"
                        className="btn-trash-subtle"
                        aria-label={`Delete ${o.order_number}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteError(null);
                          setDeleteTarget({
                            kind: 'order',
                            id: o.id,
                            docNumber: o.order_number,
                            customerName: o.customers?.name || '—',
                            total: o.total,
                          });
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </MotionDiv>
              ))}
            </div>

            <div className="desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{strings.sales.orderNumber}</th>
                    <th>{strings.sales.customer}</th>
                    <th>{strings.sales.orderDate}</th>
                    <th>{strings.sales.expectedDate}</th>
                    <th>{strings.common.status}</th>
                    <th className="text-end">{strings.common.total}</th>
                    {canDelete && <th className="text-end">{strings.common.actions}</th>}
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr
                      key={o.id}
                      className="is-clickable"
                      onClick={() => navigate(`/sales/order/${o.id}`)}
                    >
                      <td style={{ fontWeight: 700 }}>{o.order_number}</td>
                      <td>{o.customers?.name || '—'}</td>
                      <td>{formatDisplayDate(o.order_date)}</td>
                      <td>{formatDisplayDate(o.expected_date)}</td>
                      <td>
                        <OrderStatusBadge status={o.status} />
                      </td>
                      <td className="text-end tabular" style={{ fontWeight: 700 }}>
                        {formatMoney(o.total, currency)}
                      </td>
                      {canDelete && (
                        <td
                          className="text-end"
                          onClick={(e) => {
                            e.stopPropagation();
                          }}
                        >
                          <button
                            type="button"
                            className="btn-trash-subtle"
                            aria-label={`Delete ${o.order_number}`}
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget({
                                kind: 'order',
                                id: o.id,
                                docNumber: o.order_number,
                                customerName: o.customers?.name || '—',
                                total: o.total,
                              });
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* SALES LIST */}
        {!loading && !error && activeTab === 'sales' && salesRows.length > 0 && (
          <>
            <div className="mobile-cards-list">
              {salesRows.map((inv, idx) => {
                const balance =
                  inv.status === 'void'
                    ? 0
                    : Math.max(0, Number(inv.total) - Number(inv.amount_paid));
                return (
                  <MotionDiv
                    key={inv.id}
                    className="mobile-card-item"
                    style={{ cursor: 'pointer' }}
                    onClick={() => navigate(`/invoices/${inv.id}`)}
                    delay={Math.min(idx * 0.03, 0.24)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong
                        style={{
                          textDecoration: inv.status === 'void' ? 'line-through' : 'none',
                        }}
                      >
                        {inv.invoice_number}
                      </strong>
                      <StatusBadge
                        status={inv.status}
                        dueDate={inv.due_date}
                        today={today}
                        saleType={inv.sale_type}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span>{inv.customers?.name || '—'}</span>
                      <strong
                        className="tabular"
                        style={{
                          textDecoration: inv.status === 'void' ? 'line-through' : 'none',
                        }}
                      >
                        {formatMoney(inv.total, currency)}
                      </strong>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <div>
                        <div className="caption">{formatDisplayDate(inv.invoice_date)}</div>
                        <div className="caption tabular">
                          {strings.sales.balance}: {formatMoney(balance, currency)}
                        </div>
                      </div>
                      {canDelete && (
                        <button
                          type="button"
                          className="btn-trash-subtle"
                          aria-label={`Delete ${inv.invoice_number}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteError(null);
                            setDeleteTarget({
                              kind: 'sale',
                              id: inv.id,
                              docNumber: inv.invoice_number,
                              customerName: inv.customers?.name || '—',
                              total: inv.total,
                            });
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </MotionDiv>
                );
              })}
            </div>

            <div className="desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{strings.sales.invoiceNumber}</th>
                    <th>{strings.sales.customer}</th>
                    <th>{strings.sales.invoiceDate}</th>
                    <th>{strings.common.status}</th>
                    <th className="text-end">{strings.common.total}</th>
                    <th className="text-end">{strings.sales.balance}</th>
                    {canDelete && <th className="text-end">{strings.common.actions}</th>}
                  </tr>
                </thead>
                <tbody>
                  {salesRows.map((inv) => {
                    const balance =
                      inv.status === 'void'
                        ? 0
                        : Math.max(0, Number(inv.total) - Number(inv.amount_paid));
                    return (
                      <tr
                        key={inv.id}
                        className="is-clickable"
                        onClick={() => navigate(`/invoices/${inv.id}`)}
                      >
                        <td
                          style={{
                            fontWeight: 700,
                            textDecoration: inv.status === 'void' ? 'line-through' : 'none',
                          }}
                        >
                          {inv.invoice_number}
                        </td>
                        <td>{inv.customers?.name || '—'}</td>
                        <td>{formatDisplayDate(inv.invoice_date)}</td>
                        <td>
                          <StatusBadge
                            status={inv.status}
                            dueDate={inv.due_date}
                            today={today}
                            saleType={inv.sale_type}
                          />
                        </td>
                        <td
                          className="text-end tabular"
                          style={{
                            fontWeight: 700,
                            textDecoration: inv.status === 'void' ? 'line-through' : 'none',
                          }}
                        >
                          {formatMoney(inv.total, currency)}
                        </td>
                        <td className="text-end tabular">{formatMoney(balance, currency)}</td>
                        {canDelete && (
                          <td
                            className="text-end"
                            onClick={(e) => {
                              e.stopPropagation();
                            }}
                          >
                            <button
                              type="button"
                              className="btn-trash-subtle"
                              aria-label={`Delete ${inv.invoice_number}`}
                              onClick={() => {
                                setDeleteError(null);
                                setDeleteTarget({
                                  kind: 'sale',
                                  id: inv.id,
                                  docNumber: inv.invoice_number,
                                  customerName: inv.customers?.name || '—',
                                  total: inv.total,
                                });
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {hasMore && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 8 }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={loadingMore}
              onClick={() => void fetchTabRows(currentLength, true)}
            >
              {loadingMore ? strings.common.loading : strings.common.loadMore}
            </button>
          </div>
        )}
      </MotionSection>

      <DeleteSalesModal
        target={deleteTarget}
        currency={currency}
        deleting={deleting}
        error={deleteError}
        showSqlHelper={deletePermMissing}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteError(null);
          setDeletePermMissing(false);
        }}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
