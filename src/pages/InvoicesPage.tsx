import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FileText, Plus, Search, Trash2 } from 'lucide-react';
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
import { deleteSalesDocument, isDeletePermissionError } from '../lib/salesDelete';
import type { Invoice } from '../types/database';
import { StatusBadge } from '../components/StatusBadge';
import { DeleteSalesModal } from '../components/DeleteSalesModal';
import { MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';

const PAGE_SIZE = 50;

export function InvoicesPage() {
  const { role, currency, today } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const perms = getPermissions(role);
  const canCreate = perms.canCreateSale;
  const canDelete = perms.canDeleteSales;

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

  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const [deleteTarget, setDeleteTarget] = useState<Invoice | null>(null);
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

  const setFilter = (nextFilter: string) => {
    setStatusFilter(nextFilter);
    if (nextFilter === 'open' || nextFilter === 'overdue') {
      setDateMode('all');
    }
    setSearchParams(nextFilter === 'all' ? {} : { filter: nextFilter }, { replace: true });
  };

  const fetchInvoices = useCallback(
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
        setInvoices((prev) => (append ? [...prev, ...rows] : rows));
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
    [statusFilter, fromDate, toDate, search, today]
  );

  useEffect(() => {
    const t = window.setTimeout(() => {
      void fetchInvoices(0, false);
    }, 200);
    return () => window.clearTimeout(t);
  }, [fetchInvoices]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    setDeletePermMissing(false);
    try {
      await deleteSalesDocument('sale', deleteTarget.id);
      setInvoices((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      showToast('Sale deleted', 'success');
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(extractErrorMessage(err));
      setDeletePermMissing(isDeletePermissionError(err));
    } finally {
      setDeleting(false);
    }
  };

  const chips = [
    { key: 'all', label: strings.sales.statusAll },
    { key: 'open', label: strings.sales.statusPaymentDue },
    { key: 'direct', label: strings.sales.statusDirect },
    { key: 'credit', label: strings.sales.statusCredit },
    { key: 'unpaid', label: strings.sales.statusUnpaid },
    { key: 'partial', label: strings.sales.statusPartial },
    { key: 'paid', label: strings.sales.statusPaid },
    { key: 'overdue', label: strings.sales.statusOverdue },
    { key: 'void', label: strings.sales.statusVoid },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <h1 className="page-title">{strings.invoices.title}</h1>
        {canCreate && (
          <Link to="/sales/new?from=invoices" className="btn btn-primary">
            <Plus size={18} />
            {strings.invoices.newInvoice}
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

          <SlidingSegmented activeKey={dateMode} role="group" aria-label="Invoice date range mode">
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
              <label className="field-label" htmlFor="inv-from">
                {strings.sales.from}
              </label>
              <input
                id="inv-from"
                type="date"
                className="input"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="inv-to">
                {strings.sales.to}
              </label>
              <input
                id="inv-to"
                type="date"
                className="input"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
          </div>
        )}

        <div className="chip-row" role="group" aria-label="Invoice status filter">
          {chips.map((chip) => (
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
              onClick={() => void fetchInvoices(0, false)}
            >
              {strings.common.retry}
            </button>
          </div>
        )}

        {!loading && !error && invoices.length === 0 && (
          <div className="state-box">
            <div className="state-icon">
              <FileText size={22} />
            </div>
            <p style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>{strings.invoices.emptyTitle}</p>
            <p className="caption">{strings.invoices.emptyBody}</p>
            {canCreate && (
              <Link to="/sales/new?from=invoices" className="btn btn-primary btn-sm">
                <Plus size={16} />
                {strings.invoices.newInvoice}
              </Link>
            )}
          </div>
        )}

        {!loading && !error && invoices.length > 0 && (
          <>
            <div className="mobile-cards-list">
              {invoices.map((inv, idx) => {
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
                            setDeleteTarget(inv);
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
                    <th>{strings.sales.dueDate}</th>
                    <th>{strings.common.status}</th>
                    <th className="text-end">{strings.common.total}</th>
                    <th className="text-end">{strings.sales.balance}</th>
                    <th className="text-end">{strings.common.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => {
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
                        <td>{formatDisplayDate(inv.due_date)}</td>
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
                        <td
                          className="text-end"
                          onClick={(e) => {
                            e.stopPropagation();
                          }}
                        >
                          <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                            {balance > 0 && inv.status !== 'void' && (
                              <Link
                                to={`/payments?customerId=${inv.customer_id}`}
                                className="btn btn-primary btn-sm"
                              >
                                {strings.sales.collectAction}
                              </Link>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                className="btn-trash-subtle"
                                aria-label={`Delete ${inv.invoice_number}`}
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeleteTarget(inv);
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                            {!(balance > 0 && inv.status !== 'void') && !canDelete && (
                              <span className="caption">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {hasMore && (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={loadingMore}
                  onClick={() => void fetchInvoices(invoices.length, true)}
                >
                  {loadingMore ? strings.common.loading : strings.common.loadMore}
                </button>
              </div>
            )}
          </>
        )}
      </MotionSection>

      <DeleteSalesModal
        target={
          deleteTarget
            ? {
                kind: 'sale',
                id: deleteTarget.id,
                docNumber: deleteTarget.invoice_number,
                customerName: deleteTarget.customers?.name || '—',
                total: deleteTarget.total,
              }
            : null
        }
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
