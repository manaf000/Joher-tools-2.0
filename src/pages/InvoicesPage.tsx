import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Download, Edit3, FileText, Plus, Search, Trash2 } from 'lucide-react';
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
import type { Invoice } from '../types/database';
import { StatusBadge, UrgencyBadge } from '../components/StatusBadge';
import { DeleteRecordModal } from '../components/DeleteRecordModal';
import { MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';
import { PageSettingsButton } from '../components/PageSettingsDrawer';

const PAGE_SIZE = 50;

export function InvoicesPage() {
  const { role, today } = useAuth();
  const { t, lang, localizedName } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const perms = getPermissions(role);
  const canCreate = perms.canCreateSale;
  const canEdit = perms.canManageSalesDocs;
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
            .or(`name.ilike.%${q}%,name_ar.ilike.%${q}%,company_name.ilike.%${q}%`)
            .limit(100);
          if (custErr) throw custErr;
          if (seq !== seqRef.current) return;
          matchingCustIds = (custRows || []).map((c) => c.id as string);
        }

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
    const timer = window.setTimeout(() => {
      void fetchInvoices(0, false);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [fetchInvoices]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.rpc('delete_sales_document', {
        p_kind: 'sale',
        p_id: deleteTarget.id,
      });
      if (err) throw err;
      setInvoices((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      showToast(t.common.deleted, 'success');
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const totalsByCurrency = useMemo(
    () =>
      sumByCurrency(
        invoices.filter((i) => i.status !== 'void'),
        (i) => i.currency,
        (i) => i.total
      ),
    [invoices]
  );

  const summaryCurrencies = CURRENCIES.filter((c) => (totalsByCurrency[c] ?? 0) > 0);

  const handleExport = async () => {
    if (invoices.length === 0) {
      showToast(t.common.noDataToExport, 'error');
      return;
    }
    try {
      await exportToXlsx(
        'johar-tools-invoices.xlsx',
        'Invoices',
        [
          { key: 'number', header: t.sales.invoiceNumber, width: 18, getValue: (i) => i.invoice_number },
          {
            key: 'customer',
            header: t.sales.customer,
            width: 26,
            getValue: (i) => (i.customers ? localizedName(i.customers) : ''),
          },
          { key: 'date', header: t.sales.invoiceDate, width: 14, getValue: (i) => i.invoice_date },
          { key: 'due_date', header: t.sales.dueDate, width: 14, getValue: (i) => i.due_date },
          { key: 'status', header: t.common.status, width: 14, getValue: (i) => i.status },
          { key: 'currency', header: t.common.currency, width: 10, getValue: (i) => normalizeCurrency(i.currency) },
          { key: 'total', header: t.common.total, width: 16, getValue: (i) => Number(i.total || 0) },
          { key: 'paid', header: t.sales.amountPaid, width: 16, getValue: (i) => Number(i.amount_paid || 0) },
          {
            key: 'balance',
            header: t.sales.balance,
            width: 16,
            getValue: (i) =>
              i.status === 'void' ? 0 : Math.max(0, Number(i.total) - Number(i.amount_paid)),
          },
        ],
        invoices
      );
      showToast(t.common.exportedToast, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    }
  };

  const chips = [
    { key: 'all', label: t.sales.statusAll },
    { key: 'open', label: t.sales.statusPaymentDue },
    { key: 'direct', label: t.sales.statusDirect },
    { key: 'credit', label: t.sales.statusCredit },
    { key: 'unpaid', label: t.sales.statusUnpaid },
    { key: 'partial', label: t.sales.statusPartial },
    { key: 'paid', label: t.sales.statusPaid },
    { key: 'overdue', label: t.sales.statusOverdue },
    { key: 'void', label: t.sales.statusVoid },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <h1 className="page-title">{t.invoices.title}</h1>
        <div className="filter-row">
          <PageSettingsButton page="invoices" />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleExport()}
            disabled={invoices.length === 0}
          >
            <Download size={15} />
            {t.common.exportExcel}
          </button>
          {canCreate && (
            <Link to="/sales/new?from=invoices" className="btn btn-primary">
              <Plus size={18} />
              {t.invoices.newInvoice}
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
              <label className="field-label" htmlFor="inv-from">
                {t.sales.from}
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
                {t.sales.to}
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

        <div className="chip-row" role="group" aria-label={t.common.status}>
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

        {summaryCurrencies.length > 0 && (
          <div className="nested-tile filter-row" style={{ justifyContent: 'space-between' }}>
            <span className="caption" style={{ fontWeight: 700 }}>
              {t.common.total}
            </span>
            <div className="filter-row tabular-nums" style={{ fontWeight: 700, fontSize: 14 }}>
              {summaryCurrencies.map((c) => (
                <span key={c}>{formatMoney(totalsByCurrency[c], c, lang)}</span>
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
              onClick={() => void fetchInvoices(0, false)}
            >
              {t.common.retry}
            </button>
          </div>
        )}

        {!loading && !error && invoices.length === 0 && (
          <div className="state-box">
            <div className="state-icon">
              <FileText size={22} />
            </div>
            <p style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>{t.invoices.emptyTitle}</p>
            <p className="caption">{t.invoices.emptyBody}</p>
            {canCreate && (
              <Link to="/sales/new?from=invoices" className="btn btn-primary btn-sm">
                <Plus size={16} />
                {t.invoices.newInvoice}
              </Link>
            )}
          </div>
        )}

        {!loading && !error && invoices.length > 0 && (
          <>
            <div className="mobile-cards-list">
              {invoices.map((inv, idx) => {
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
                              setDeleteTarget(inv);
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
                    <th>{t.sales.dueDate}</th>
                    <th>{t.common.status}</th>
                    <th className="text-end">{t.common.total}</th>
                    <th className="text-end">{t.sales.balance}</th>
                    <th className="text-end">{t.common.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => {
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
                        <td>{formatDisplayDate(inv.due_date, lang)}</td>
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
                        <td className="text-end" onClick={(e) => e.stopPropagation()}>
                          <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                            {balance > 0 && inv.status !== 'void' && (
                              <Link
                                to={`/payments?customerId=${inv.customer_id}`}
                                className="btn btn-primary btn-sm"
                              >
                                {t.sales.collectAction}
                              </Link>
                            )}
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
                                  setDeleteTarget(inv);
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                            {!(balance > 0 && inv.status !== 'void') && !editable && !canDelete && (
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
                  {loadingMore ? t.common.loading : t.common.loadMore}
                </button>
              </div>
            )}
          </>
        )}
      </MotionSection>

      <DeleteRecordModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteError(null);
        }}
        title={t.sales.deleteSaleConfirmTitle}
        body={t.sales.deleteConfirmBody}
        recordLabel={deleteTarget?.invoice_number || ''}
        hasPaymentsWarning={Boolean(deleteTarget && Number(deleteTarget.amount_paid) > 0)}
        deleting={deleting}
        errorMessage={deleteError}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
