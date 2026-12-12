import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ClipboardList,
  Download,
  Edit3,
  FileCheck2,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { CURRENCIES, normalizeCurrency, sumByCurrency } from '../lib/currency';
import {
  extractErrorMessage,
  formatDisplayDate,
  formatMoney,
  getMonthStartYMD,
} from '../lib/format';
import { exportToXlsx } from '../lib/excel';
import { getPermissions } from '../lib/permissions';
import type { Invoice, Order, Quote } from '../types/database';
import {
  OrderStatusBadge,
  QuoteStatusBadge,
  StatusBadge,
  UrgencyBadge,
} from '../components/StatusBadge';
import { DeleteRecordModal } from '../components/DeleteRecordModal';
import { MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';
import { PageSettingsButton } from '../components/PageSettingsDrawer';

type SalesTab = 'sales' | 'quotes' | 'orders';
const PAGE_SIZE = 50;

interface DeleteTargetState {
  kind: 'sale' | 'quote' | 'order';
  id: string;
  docNumber: string;
  hasPayments?: boolean;
}

export function SalesPage() {
  const { role, today } = useAuth();
  const { t, lang, localizedName } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const perms = getPermissions(role);
  const canCreate = perms.canCreateSale;
  const canEdit = perms.canManageSalesDocs;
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

  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetState | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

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
            .or(`name.ilike.%${q}%,name_ar.ilike.%${q}%,company_name.ilike.%${q}%`)
            .limit(100);
          if (custErr) throw custErr;
          if (seq !== seqRef.current) return;
          matchingCustIds = (custRows || []).map((c) => c.id as string);
        }

        if (activeTab === 'quotes') {
          let query = sb
            .from('quotes')
            .select('*, customers(name, name_ar)')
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
            .select('*, customers(name, name_ar)')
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
            .select('*, customers(name, name_ar)')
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
    const timer = window.setTimeout(() => {
      void fetchTabRows(0, false);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [fetchTabRows]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.rpc('delete_sales_document', {
        p_kind: deleteTarget.kind,
        p_id: deleteTarget.id,
      });
      if (err) throw err;
      if (deleteTarget.kind === 'sale') {
        setSalesRows((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      } else if (deleteTarget.kind === 'quote') {
        setQuotes((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      } else {
        setOrders((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      }
      showToast(t.common.deleted, 'success');
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  // Safe per-currency summaries (never mix currencies)
  const currencyTotals = useMemo(() => {
    if (activeTab === 'quotes') {
      return sumByCurrency(quotes, (q) => q.currency, (q) => q.total);
    }
    if (activeTab === 'orders') {
      return sumByCurrency(
        orders.filter((o) => o.status !== 'cancelled'),
        (o) => o.currency,
        (o) => o.total
      );
    }
    return sumByCurrency(
      salesRows.filter((s) => s.status !== 'void'),
      (s) => s.currency,
      (s) => s.total
    );
  }, [activeTab, quotes, orders, salesRows]);

  const handleExport = async () => {
    try {
      if (activeTab === 'quotes') {
        if (quotes.length === 0) {
          showToast(t.common.noDataToExport, 'error');
          return;
        }
        await exportToXlsx(
          'johar-tools-quotes.xlsx',
          'Quotes',
          [
            { key: 'number', header: t.sales.quoteNumber, width: 18, getValue: (q) => q.quote_number },
            {
              key: 'customer',
              header: t.sales.customer,
              width: 26,
              getValue: (q) => (q.customers ? localizedName(q.customers) : ''),
            },
            { key: 'date', header: t.sales.quoteDate, width: 14, getValue: (q) => q.quote_date },
            { key: 'valid', header: t.sales.validUntil, width: 14, getValue: (q) => q.valid_until },
            { key: 'status', header: t.common.status, width: 14, getValue: (q) => q.status },
            { key: 'currency', header: t.common.currency, width: 10, getValue: (q) => normalizeCurrency(q.currency) },
            { key: 'total', header: t.common.total, width: 16, getValue: (q) => Number(q.total || 0) },
          ],
          quotes
        );
      } else if (activeTab === 'orders') {
        if (orders.length === 0) {
          showToast(t.common.noDataToExport, 'error');
          return;
        }
        await exportToXlsx(
          'johar-tools-orders.xlsx',
          'Orders',
          [
            { key: 'number', header: t.sales.orderNumber, width: 18, getValue: (o) => o.order_number },
            {
              key: 'customer',
              header: t.sales.customer,
              width: 26,
              getValue: (o) => (o.customers ? localizedName(o.customers) : ''),
            },
            { key: 'date', header: t.sales.orderDate, width: 14, getValue: (o) => o.order_date },
            { key: 'expected', header: t.sales.expectedDate, width: 14, getValue: (o) => o.expected_date || '' },
            { key: 'status', header: t.common.status, width: 14, getValue: (o) => o.status },
            { key: 'currency', header: t.common.currency, width: 10, getValue: (o) => normalizeCurrency(o.currency) },
            { key: 'total', header: t.common.total, width: 16, getValue: (o) => Number(o.total || 0) },
          ],
          orders
        );
      } else {
        if (salesRows.length === 0) {
          showToast(t.common.noDataToExport, 'error');
          return;
        }
        await exportToXlsx(
          'johar-tools-sales.xlsx',
          'Sales',
          [
            { key: 'number', header: t.sales.invoiceNumber, width: 18, getValue: (s) => s.invoice_number },
            {
              key: 'customer',
              header: t.sales.customer,
              width: 26,
              getValue: (s) => (s.customers ? localizedName(s.customers) : ''),
            },
            { key: 'date', header: t.sales.invoiceDate, width: 14, getValue: (s) => s.invoice_date },
            { key: 'status', header: t.common.status, width: 14, getValue: (s) => s.status },
            { key: 'currency', header: t.common.currency, width: 10, getValue: (s) => normalizeCurrency(s.currency) },
            { key: 'total', header: t.common.total, width: 16, getValue: (s) => Number(s.total || 0) },
            {
              key: 'balance',
              header: t.sales.balance,
              width: 16,
              getValue: (s) =>
                s.status === 'void' ? 0 : Math.max(0, Number(s.total) - Number(s.amount_paid)),
            },
          ],
          salesRows
        );
      }
      showToast(t.common.exportedToast, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const saleChips = [
    { key: 'all', label: t.sales.statusAll },
    { key: 'open', label: t.sales.statusPaymentDue },
    { key: 'direct', label: t.sales.statusDirect },
    { key: 'credit', label: t.sales.statusCredit },
    { key: 'paid', label: t.sales.statusPaid },
    { key: 'unpaid', label: t.sales.statusUnpaid },
    { key: 'partial', label: t.sales.statusPartial },
    { key: 'overdue', label: t.sales.statusOverdue },
    { key: 'void', label: t.sales.statusVoid },
  ];

  const quoteChips = [
    { key: 'all', label: t.sales.statusAll },
    { key: 'open', label: t.sales.statusOpen },
    { key: 'accepted', label: t.sales.statusAccepted },
    { key: 'rejected', label: t.sales.statusRejected },
    { key: 'converted', label: t.sales.statusConverted },
    { key: 'expired', label: t.sales.statusExpired },
  ];

  const orderChips = [
    { key: 'all', label: t.sales.statusAll },
    { key: 'open', label: t.sales.statusOpen },
    { key: 'invoiced', label: t.sales.statusInvoiced },
    { key: 'cancelled', label: t.sales.statusCancelled },
  ];

  const activeChips =
    activeTab === 'quotes' ? quoteChips : activeTab === 'orders' ? orderChips : saleChips;

  const currentLength =
    activeTab === 'quotes' ? quotes.length : activeTab === 'orders' ? orders.length : salesRows.length;

  const primaryCreateTo =
    activeTab === 'quotes'
      ? '/sales/new/quote'
      : activeTab === 'orders'
        ? '/sales/new/order'
        : '/sales/new';

  const primaryCreateLabel =
    activeTab === 'quotes'
      ? t.sales.newQuote
      : activeTab === 'orders'
        ? t.sales.newOrder
        : t.nav.newSale;

  const activePageSettingKey =
    activeTab === 'quotes' ? 'quotes' : activeTab === 'orders' ? 'orders' : 'invoices';

  const summaryCurrencies = CURRENCIES.filter((c) => (currencyTotals[c] ?? 0) > 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <h1 className="page-title">{t.sales.title}</h1>
          <SlidingSegmented activeKey={activeTab} role="tablist" aria-label={t.sales.title}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'sales'}
              className={`segmented-btn ${activeTab === 'sales' ? 'is-active' : ''}`}
              onClick={() => setTab('sales')}
            >
              {t.sales.tabSales}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'quotes'}
              className={`segmented-btn ${activeTab === 'quotes' ? 'is-active' : ''}`}
              onClick={() => setTab('quotes')}
            >
              {t.sales.tabQuotes}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'orders'}
              className={`segmented-btn ${activeTab === 'orders' ? 'is-active' : ''}`}
              onClick={() => setTab('orders')}
            >
              {t.sales.tabOrders}
            </button>
          </SlidingSegmented>
        </div>

        <div className="filter-row">
          <PageSettingsButton page={activePageSettingKey} />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleExport()}
            disabled={currentLength === 0}
          >
            <Download size={15} />
            {t.common.exportExcel}
          </button>
          {canCreate && (
            <Link to={primaryCreateTo} className="btn btn-primary">
              <Plus size={18} />
              {primaryCreateLabel}
            </Link>
          )}
        </div>
      </div>

      <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <div className="search-box">
            <Search size={18} className="search-box-icon" />
            <input
              type="search"
              className="input"
              placeholder={t.sales.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t.sales.searchPlaceholder}
            />
          </div>

          <SlidingSegmented activeKey={dateMode} role="group" aria-label={t.common.date}>
            <button
              type="button"
              className={`segmented-btn ${dateMode === 'today' ? 'is-active' : ''}`}
              onClick={() => setDateMode('today')}
            >
              {t.sales.dateToday}
            </button>
            <button
              type="button"
              className={`segmented-btn ${dateMode === 'month' ? 'is-active' : ''}`}
              onClick={() => setDateMode('month')}
            >
              {t.sales.dateThisMonth}
            </button>
            <button
              type="button"
              className={`segmented-btn ${dateMode === 'all' ? 'is-active' : ''}`}
              onClick={() => setDateMode('all')}
            >
              {t.sales.dateAll}
            </button>
            <button
              type="button"
              className={`segmented-btn ${dateMode === 'custom' ? 'is-active' : ''}`}
              onClick={() => setDateMode('custom')}
            >
              {t.sales.dateCustom}
            </button>
          </SlidingSegmented>
        </div>

        {dateMode === 'custom' && (
          <div className="form-grid form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="sales-from">
                {t.sales.from}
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
                {t.sales.to}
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

        <div className="chip-row" role="group" aria-label={t.common.status}>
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

        {summaryCurrencies.length > 0 && (
          <div className="nested-tile filter-row" style={{ justifyContent: 'space-between' }}>
            <span className="caption" style={{ fontWeight: 700 }}>
              {t.common.total}
            </span>
            <div className="filter-row tabular-nums" style={{ fontWeight: 700, fontSize: 14 }}>
              {summaryCurrencies.map((c) => (
                <span key={c}>{formatMoney(currencyTotals[c], c, lang)}</span>
              ))}
            </div>
          </div>
        )}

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
              {t.common.retry}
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
                ? t.sales.emptyQuotes
                : activeTab === 'orders'
                  ? t.sales.emptyOrders
                  : t.sales.emptySales}
            </p>
            <p className="caption">
              {activeTab === 'sales' ? t.sales.emptySalesBody : t.sales.emptyBody}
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
              {quotes.map((q, idx) => {
                const curr = normalizeCurrency(q.currency);
                const editable = canEdit && (q.status === 'open' || q.status === 'accepted');
                return (
                  <MotionDiv
                    key={q.id}
                    className="mobile-card-item"
                    style={{ cursor: 'pointer' }}
                    onClick={() => navigate(`/sales/quote/${q.id}`)}
                    delay={Math.min(idx * 0.03, 0.24)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong>
                        <bdi dir="ltr">{q.quote_number}</bdi>
                      </strong>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <UrgencyBadge urgency={q.urgency} />
                        <QuoteStatusBadge status={q.status} validUntil={q.valid_until} today={today} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span>{q.customers ? localizedName(q.customers) : '—'}</span>
                      <strong className="tabular-nums">{formatMoney(q.total, curr, lang)}</strong>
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
                        {formatDisplayDate(q.quote_date, lang)} · {formatDisplayDate(q.valid_until, lang)}
                      </span>
                      <div className="filter-row" onClick={(e) => e.stopPropagation()}>
                        {editable && (
                          <Link to={`/sales/edit/quote/${q.id}`} className="btn btn-secondary btn-sm">
                            <Edit3 size={14} />
                          </Link>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            className="btn-trash-subtle"
                            aria-label={t.common.delete}
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget({ kind: 'quote', id: q.id, docNumber: q.quote_number });
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  </MotionDiv>
                );
              })}
            </div>

            <div className="desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t.sales.quoteNumber}</th>
                    <th>{t.sales.customer}</th>
                    <th>{t.sales.quoteDate}</th>
                    <th>{t.sales.validUntil}</th>
                    <th>{t.common.status}</th>
                    <th className="text-end">{t.common.total}</th>
                    {(canEdit || canDelete) && <th className="text-end">{t.common.actions}</th>}
                  </tr>
                </thead>
                <tbody>
                  {quotes.map((q) => {
                    const curr = normalizeCurrency(q.currency);
                    const editable = canEdit && (q.status === 'open' || q.status === 'accepted');
                    return (
                      <tr
                        key={q.id}
                        className="is-clickable"
                        onClick={() => navigate(`/sales/quote/${q.id}`)}
                      >
                        <td style={{ fontWeight: 700 }}>
                          <bdi dir="ltr">{q.quote_number}</bdi>
                        </td>
                        <td>{q.customers ? localizedName(q.customers) : '—'}</td>
                        <td>{formatDisplayDate(q.quote_date, lang)}</td>
                        <td>{formatDisplayDate(q.valid_until, lang)}</td>
                        <td>
                          <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                            <QuoteStatusBadge status={q.status} validUntil={q.valid_until} today={today} />
                            <UrgencyBadge urgency={q.urgency} />
                          </div>
                        </td>
                        <td className="text-end tabular-nums" style={{ fontWeight: 700 }}>
                          {formatMoney(q.total, curr, lang)}
                        </td>
                        {(canEdit || canDelete) && (
                          <td className="text-end" onClick={(e) => e.stopPropagation()}>
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              {editable && (
                                <Link
                                  to={`/sales/edit/quote/${q.id}`}
                                  className="btn btn-secondary btn-sm"
                                  aria-label={t.common.edit}
                                >
                                  <Edit3 size={14} />
                                </Link>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  className="btn-trash-subtle"
                                  aria-label={t.common.delete}
                                  onClick={() => {
                                    setDeleteError(null);
                                    setDeleteTarget({
                                      kind: 'quote',
                                      id: q.id,
                                      docNumber: q.quote_number,
                                    });
                                  }}
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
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

        {/* ORDERS LIST */}
        {!loading && !error && activeTab === 'orders' && orders.length > 0 && (
          <>
            <div className="mobile-cards-list">
              {orders.map((o, idx) => {
                const curr = normalizeCurrency(o.currency);
                const editable = canEdit && o.status === 'open';
                return (
                  <MotionDiv
                    key={o.id}
                    className="mobile-card-item"
                    style={{ cursor: 'pointer' }}
                    onClick={() => navigate(`/sales/order/${o.id}`)}
                    delay={Math.min(idx * 0.03, 0.24)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong>
                        <bdi dir="ltr">{o.order_number}</bdi>
                      </strong>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <UrgencyBadge urgency={o.urgency} />
                        <OrderStatusBadge status={o.status} />
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span>{o.customers ? localizedName(o.customers) : '—'}</span>
                      <strong className="tabular-nums">{formatMoney(o.total, curr, lang)}</strong>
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
                        {formatDisplayDate(o.order_date, lang)}
                        {o.expected_date ? ` · ${formatDisplayDate(o.expected_date, lang)}` : ''}
                      </span>
                      <div className="filter-row" onClick={(e) => e.stopPropagation()}>
                        {editable && (
                          <Link to={`/sales/edit/order/${o.id}`} className="btn btn-secondary btn-sm">
                            <Edit3 size={14} />
                          </Link>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            className="btn-trash-subtle"
                            aria-label={t.common.delete}
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget({ kind: 'order', id: o.id, docNumber: o.order_number });
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  </MotionDiv>
                );
              })}
            </div>

            <div className="desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t.sales.orderNumber}</th>
                    <th>{t.sales.customer}</th>
                    <th>{t.sales.orderDate}</th>
                    <th>{t.sales.expectedDate}</th>
                    <th>{t.common.status}</th>
                    <th className="text-end">{t.common.total}</th>
                    {(canEdit || canDelete) && <th className="text-end">{t.common.actions}</th>}
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => {
                    const curr = normalizeCurrency(o.currency);
                    const editable = canEdit && o.status === 'open';
                    return (
                      <tr
                        key={o.id}
                        className="is-clickable"
                        onClick={() => navigate(`/sales/order/${o.id}`)}
                      >
                        <td style={{ fontWeight: 700 }}>
                          <bdi dir="ltr">{o.order_number}</bdi>
                        </td>
                        <td>{o.customers ? localizedName(o.customers) : '—'}</td>
                        <td>{formatDisplayDate(o.order_date, lang)}</td>
                        <td>{formatDisplayDate(o.expected_date, lang)}</td>
                        <td>
                          <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                            <OrderStatusBadge status={o.status} />
                            <UrgencyBadge urgency={o.urgency} />
                          </div>
                        </td>
                        <td className="text-end tabular-nums" style={{ fontWeight: 700 }}>
                          {formatMoney(o.total, curr, lang)}
                        </td>
                        {(canEdit || canDelete) && (
                          <td className="text-end" onClick={(e) => e.stopPropagation()}>
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              {editable && (
                                <Link
                                  to={`/sales/edit/order/${o.id}`}
                                  className="btn btn-secondary btn-sm"
                                  aria-label={t.common.edit}
                                >
                                  <Edit3 size={14} />
                                </Link>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  className="btn-trash-subtle"
                                  aria-label={t.common.delete}
                                  onClick={() => {
                                    setDeleteError(null);
                                    setDeleteTarget({
                                      kind: 'order',
                                      id: o.id,
                                      docNumber: o.order_number,
                                    });
                                  }}
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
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

        {/* SALES LIST */}
        {!loading && !error && activeTab === 'sales' && salesRows.length > 0 && (
          <>
            <div className="mobile-cards-list">
              {salesRows.map((inv, idx) => {
                const curr = normalizeCurrency(inv.currency);
                const balance =
                  inv.status === 'void'
                    ? 0
                    : Math.max(0, Number(inv.total) - Number(inv.amount_paid));
                const editable = canEdit && inv.status !== 'void';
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
                        <bdi dir="ltr">{inv.invoice_number}</bdi>
                      </strong>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <UrgencyBadge urgency={inv.urgency} />
                        <StatusBadge
                          status={inv.status}
                          dueDate={inv.due_date}
                          today={today}
                          saleType={inv.sale_type}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span>{inv.customers ? localizedName(inv.customers) : '—'}</span>
                      <strong
                        className="tabular-nums"
                        style={{
                          textDecoration: inv.status === 'void' ? 'line-through' : 'none',
                        }}
                      >
                        {formatMoney(inv.total, curr, lang)}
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
                        <div className="caption">{formatDisplayDate(inv.invoice_date, lang)}</div>
                        <div className="caption tabular-nums">
                          {t.sales.balance}: {formatMoney(balance, curr, lang)}
                        </div>
                      </div>
                      <div className="filter-row" onClick={(e) => e.stopPropagation()}>
                        {editable && (
                          <Link
                            to={`/sales/edit/invoice/${inv.id}`}
                            className="btn btn-secondary btn-sm"
                            aria-label={t.common.edit}
                          >
                            <Edit3 size={14} />
                          </Link>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            className="btn-trash-subtle"
                            aria-label={t.common.delete}
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget({
                                kind: 'sale',
                                id: inv.id,
                                docNumber: inv.invoice_number,
                                hasPayments: Number(inv.amount_paid) > 0,
                              });
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  </MotionDiv>
                );
              })}
            </div>

            <div className="desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t.sales.invoiceNumber}</th>
                    <th>{t.sales.customer}</th>
                    <th>{t.sales.invoiceDate}</th>
                    <th>{t.common.status}</th>
                    <th className="text-end">{t.common.total}</th>
                    <th className="text-end">{t.sales.balance}</th>
                    {(canEdit || canDelete) && <th className="text-end">{t.common.actions}</th>}
                  </tr>
                </thead>
                <tbody>
                  {salesRows.map((inv) => {
                    const curr = normalizeCurrency(inv.currency);
                    const balance =
                      inv.status === 'void'
                        ? 0
                        : Math.max(0, Number(inv.total) - Number(inv.amount_paid));
                    const editable = canEdit && inv.status !== 'void';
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
                          <bdi dir="ltr">{inv.invoice_number}</bdi>
                        </td>
                        <td>{inv.customers ? localizedName(inv.customers) : '—'}</td>
                        <td>{formatDisplayDate(inv.invoice_date, lang)}</td>
                        <td>
                          <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                            <StatusBadge
                              status={inv.status}
                              dueDate={inv.due_date}
                              today={today}
                              saleType={inv.sale_type}
                            />
                            <UrgencyBadge urgency={inv.urgency} />
                          </div>
                        </td>
                        <td
                          className="text-end tabular-nums"
                          style={{
                            fontWeight: 700,
                            textDecoration: inv.status === 'void' ? 'line-through' : 'none',
                          }}
                        >
                          {formatMoney(inv.total, curr, lang)}
                        </td>
                        <td className="text-end tabular-nums">{formatMoney(balance, curr, lang)}</td>
                        {(canEdit || canDelete) && (
                          <td className="text-end" onClick={(e) => e.stopPropagation()}>
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              {editable && (
                                <Link
                                  to={`/sales/edit/invoice/${inv.id}`}
                                  className="btn btn-secondary btn-sm"
                                  aria-label={t.common.edit}
                                >
                                  <Edit3 size={14} />
                                </Link>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  className="btn-trash-subtle"
                                  aria-label={t.common.delete}
                                  onClick={() => {
                                    setDeleteError(null);
                                    setDeleteTarget({
                                      kind: 'sale',
                                      id: inv.id,
                                      docNumber: inv.invoice_number,
                                      hasPayments: Number(inv.amount_paid) > 0,
                                    });
                                  }}
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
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
              {loadingMore ? t.common.loading : t.common.loadMore}
            </button>
          </div>
        )}
      </MotionSection>

      <DeleteRecordModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteError(null);
        }}
        title={
          deleteTarget?.kind === 'quote'
            ? t.sales.deleteQuoteConfirmTitle
            : deleteTarget?.kind === 'order'
              ? t.sales.deleteOrderConfirmTitle
              : t.sales.deleteSaleConfirmTitle
        }
        body={t.sales.deleteConfirmBody}
        recordLabel={deleteTarget?.docNumber || ''}
        hasPaymentsWarning={Boolean(deleteTarget?.hasPayments)}
        deleting={deleting}
        errorMessage={deleteError}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
