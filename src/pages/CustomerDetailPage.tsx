import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CreditCard, Edit3, Plus, Printer, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { CURRENCIES, convertCurrency, normalizeCurrency } from '../lib/currency';
import { extractErrorMessage, formatDisplayDate, formatMoney } from '../lib/format';
import { getPermissions } from '../lib/permissions';
import type { CurrencyCode, Customer, CustomerStatementData } from '../types/database';
import { CustomerFormSheet } from './CustomersPage';
import { MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';
import { DeleteRecordModal } from '../components/DeleteRecordModal';

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { role, settings, currencyRates, pageSettings } = useAuth();
  const { t, lang, localizedName } = useLanguage();
  const { showToast } = useToast();
  const perms = getPermissions(role);
  const canEdit = perms.canEditCustomers;
  const canSeeStatement = perms.canSeeCustomerStatement;
  const canCreateSale = perms.canCreateSale;
  const showCreditLimit = pageSettings.customers?.show_credit_limit !== false;

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [balancesByCurrency, setBalancesByCurrency] = useState<Partial<Record<CurrencyCode, number>>>(
    {}
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [stmtCurrency, setStmtCurrency] = useState<'ALL' | CurrencyCode>('ALL');
  const [statement, setStatement] = useState<CustomerStatementData | null>(null);
  const [stmtLoading, setStmtLoading] = useState(false);
  const [stmtError, setStmtError] = useState<string | null>(null);

  const seqRef = useRef(0);
  const stmtSeqRef = useRef(0);

  const loadCustomer = useCallback(async () => {
    if (!id) return;
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const sb = requireSupabase();
      const [custRes, invRes] = await Promise.all([
        sb.from('customers').select('*').eq('id', id).single(),
        sb
          .from('invoices')
          .select('currency, total, amount_paid')
          .eq('customer_id', id)
          .in('status', ['unpaid', 'partial']),
      ]);

      if (seq !== seqRef.current) return;
      if (custRes.error) throw custRes.error;
      if (invRes.error) throw invRes.error;

      setCustomer(custRes.data as Customer);
      const byCurr: Partial<Record<CurrencyCode, number>> = {};
      for (const row of invRes.data || []) {
        const curr = normalizeCurrency(row.currency as string | null);
        const due = Math.max(0, Number(row.total || 0) - Number(row.amount_paid || 0));
        if (due > 0) {
          byCurr[curr] = (byCurr[curr] || 0) + due;
        }
      }
      setBalancesByCurrency(byCurr);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(extractErrorMessage(err));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [id]);

  const loadStatement = useCallback(async () => {
    if (!id || !canSeeStatement) return;
    const seq = ++stmtSeqRef.current;
    setStmtLoading(true);
    setStmtError(null);
    try {
      const sb = requireSupabase();
      const { data, error: err } = await sb.rpc('get_customer_statement', {
        p_customer_id: id,
        p_from: fromDate || null,
        p_to: toDate || null,
        p_currency: stmtCurrency === 'ALL' ? null : stmtCurrency,
      });
      if (seq !== stmtSeqRef.current) return;
      if (err) throw err;
      setStatement(data as CustomerStatementData);
    } catch (err) {
      if (seq !== stmtSeqRef.current) return;
      setStmtError(extractErrorMessage(err));
    } finally {
      if (seq === stmtSeqRef.current) setStmtLoading(false);
    }
  }, [id, canSeeStatement, fromDate, toDate, stmtCurrency]);

  useEffect(() => {
    void loadCustomer();
  }, [loadCustomer]);

  useEffect(() => {
    void loadStatement();
  }, [loadStatement]);

  const activeBalances = useMemo(
    () => CURRENCIES.filter((c) => (balancesByCurrency[c] || 0) > 0),
    [balancesByCurrency]
  );

  const approxYerOutstanding = useMemo(() => {
    let total = 0;
    for (const c of activeBalances) {
      const amt = balancesByCurrency[c] || 0;
      const converted = convertCurrency(amt, c, 'YER', currencyRates);
      if (converted !== null) total += converted;
    }
    return total;
  }, [activeBalances, balancesByCurrency, currencyRates]);

  const handleConfirmDelete = async () => {
    if (!customer) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.rpc('delete_record', {
        p_kind: 'customer',
        p_id: customer.id,
      });
      if (err) throw err;
      showToast(t.common.deleted, 'success');
      navigate('/customers', { replace: true });
    } catch (err) {
      setDeleteError(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="skeleton" style={{ height: 40, width: 220 }} />
        <div className="skeleton" style={{ height: 180 }} />
        <div className="skeleton" style={{ height: 220 }} />
      </div>
    );
  }

  if (error || !customer) {
    return (
      <MotionDiv className="glass-card state-box" delay={0}>
        <p style={{ margin: 0, fontWeight: 700 }}>{error || t.common.noResults}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <Link to="/customers" className="btn btn-secondary">
            <ArrowLeft size={16} className="rtl-flip" />
            {t.customers.title}
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => void loadCustomer()}>
            {t.common.retry}
          </button>
        </div>
      </MotionDiv>
    );
  }

  const creditLimit = Number(customer.credit_limit || 0);
  const creditPct =
    creditLimit > 0 ? Math.min(100, (approxYerOutstanding / creditLimit) * 100) : 0;
  const isOverLimit = creditLimit > 0 && approxYerOutstanding > creditLimit;
  const stmtDisplayCurrency = normalizeCurrency(
    statement?.currency || (stmtCurrency === 'ALL' ? 'YER' : stmtCurrency)
  );
  const bizName =
    lang === 'ar'
      ? settings?.business_name_ar || settings?.business_name || t.appNameAr
      : settings?.business_name || t.appName;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header no-print">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Link to="/customers" className="icon-circle-btn" aria-label={t.customers.title}>
            <ArrowLeft size={18} className="rtl-flip" />
          </Link>
          <div>
            <h1 className="page-title">{localizedName(customer)}</h1>
            <span className="caption">
              {customer.is_active ? t.common.active : t.common.inactive}
              {customer.city ? ` · ${customer.city}` : ''}
              {customer.company_name ? ` · ${customer.company_name}` : ''}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {canEdit && (
            <button type="button" className="btn btn-secondary" onClick={() => setEditOpen(true)}>
              <Edit3 size={16} />
              {t.common.edit}
            </button>
          )}
          {canSeeStatement && (
            <Link to={`/payments?customerId=${customer.id}`} className="btn btn-secondary">
              <CreditCard size={16} />
              {t.customers.collectPayment}
            </Link>
          )}
          {canCreateSale && (
            <Link to={`/sales/new?customerId=${customer.id}`} className="btn btn-primary">
              <Plus size={16} />
              {t.nav.newSale}
            </Link>
          )}
          {canEdit && (
            <button
              type="button"
              className="btn-trash-subtle"
              aria-label={t.common.delete}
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

      <div className="print-only" style={{ marginBottom: 14, borderBottom: '2px solid #000', paddingBottom: 10 }}>
        <h1 style={{ margin: 0, fontSize: 20 }}>
          {bizName} — {t.customers.statementTitle}
        </h1>
        <p style={{ margin: '4px 0 0', fontSize: 13 }}>
          {localizedName(customer)} · {stmtDisplayCurrency}
          {fromDate || toDate
            ? ` · ${fromDate ? formatDisplayDate(fromDate, lang) : '…'} → ${toDate ? formatDisplayDate(toDate, lang) : '…'}`
            : ''}
        </p>
      </div>

      <div className="form-grid form-grid-2 no-print">
        <MotionSection
          className="glass-card"
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
          delay={0}
        >
          <h2 className="card-title">{t.customers.title}</h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <div className="caption">{t.customers.contactPerson}</div>
              <div style={{ fontWeight: 600 }}>{customer.contact_person || '—'}</div>
            </div>
            <div>
              <div className="caption">{t.customers.phone}</div>
              <div style={{ fontWeight: 600 }}>
                {customer.phone ? <bdi dir="ltr">{customer.phone}</bdi> : '—'}
              </div>
            </div>
            <div>
              <div className="caption">{t.customers.whatsapp}</div>
              <div style={{ fontWeight: 600 }}>
                {customer.whatsapp ? <bdi dir="ltr">{customer.whatsapp}</bdi> : '—'}
              </div>
            </div>
            <div>
              <div className="caption">{t.customers.email}</div>
              <div style={{ fontWeight: 600 }}>
                {customer.email ? <bdi dir="ltr">{customer.email}</bdi> : '—'}
              </div>
            </div>
            <div>
              <div className="caption">{t.customers.taxNumber}</div>
              <div style={{ fontWeight: 600 }}>
                {customer.tax_number ? <bdi dir="ltr">{customer.tax_number}</bdi> : '—'}
              </div>
            </div>
            <div>
              <div className="caption">{t.customers.paymentTerms}</div>
              <div className="tabular" style={{ fontWeight: 600 }}>
                {customer.payment_terms_days ?? settings?.payment_terms_days ?? 30}
              </div>
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <div className="caption">{t.customers.address}</div>
              <div style={{ fontWeight: 600 }}>{customer.address || '—'}</div>
            </div>
          </div>
          {customer.notes && (
            <div>
              <div className="caption">{t.common.notes}</div>
              <div style={{ fontSize: 14 }}>{customer.notes}</div>
            </div>
          )}
        </MotionSection>

        <MotionSection
          className="glass-card"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          delay={0.06}
        >
          <h2 className="card-title">{t.customers.outstandingBalance}</h2>
          {activeBalances.length === 0 ? (
            <div className="tabular" style={{ fontSize: 28, fontWeight: 700 }}>
              {formatMoney(0, 'YER', lang)}
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {activeBalances.map((code) => (
                <div
                  key={code}
                  className="nested-tile tabular"
                  style={{ fontSize: 20, fontWeight: 800, padding: '10px 16px' }}
                >
                  {formatMoney(balancesByCurrency[code] || 0, code, lang)}
                </div>
              ))}
            </div>
          )}

          {showCreditLimit && creditLimit > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <span className="caption">{t.customers.creditUsage}</span>
                <span className="tabular" style={{ fontWeight: 600 }}>
                  {formatMoney(approxYerOutstanding, 'YER', lang)} /{' '}
                  {formatMoney(creditLimit, 'YER', lang)}
                </span>
              </div>
              <div className="share-bar-track" style={{ height: 10 }}>
                <div
                  className="share-bar-fill"
                  style={{
                    width: `${creditPct}%`,
                    backgroundColor: isOverLimit ? 'var(--red-gfx)' : 'var(--green-gfx)',
                  }}
                />
              </div>
              {isOverLimit && (
                <div className="alert-banner alert-warning" role="status">
                  <AlertTriangle size={18} style={{ flexShrink: 0 }} />
                  <span>{t.customers.overLimitWarning}</span>
                </div>
              )}
            </div>
          )}
        </MotionSection>
      </div>

      {canSeeStatement && (
        <MotionSection
          className="glass-card print-a4-sheet"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          delay={0.12}
        >
          <div className="card-head-row no-print" style={{ flexWrap: 'wrap' }}>
            <h2 className="card-title">{t.customers.statementTitle}</h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <SlidingSegmented
                activeKey={stmtCurrency}
                role="group"
                aria-label={t.common.currency}
              >
                <button
                  type="button"
                  className={`segmented-btn ${stmtCurrency === 'ALL' ? 'is-active' : ''}`}
                  onClick={() => setStmtCurrency('ALL')}
                >
                  {t.customers.allCurrenciesYer}
                </button>
                {CURRENCIES.map((code) => (
                  <button
                    key={code}
                    type="button"
                    className={`segmented-btn ${stmtCurrency === code ? 'is-active' : ''}`}
                    onClick={() => setStmtCurrency(code)}
                  >
                    {code}
                  </button>
                ))}
              </SlidingSegmented>

              <input
                type="date"
                className="input"
                style={{ width: 'auto', minHeight: 38 }}
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label={t.sales.from}
              />
              <input
                type="date"
                className="input"
                style={{ width: 'auto', minHeight: 38 }}
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label={t.sales.to}
              />
              {(fromDate || toDate) && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setFromDate('');
                    setToDate('');
                  }}
                >
                  {t.common.clear}
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!statement || stmtLoading}
                onClick={() => window.print()}
              >
                <Printer size={15} />
                {t.customers.printStatement}
              </button>
            </div>
          </div>

          {stmtLoading && <div className="skeleton" style={{ height: 140 }} />}

          {!stmtLoading && stmtError && (
            <div className="alert-banner alert-error" style={{ justifyContent: 'space-between' }}>
              <span>{stmtError}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void loadStatement()}
              >
                {t.common.retry}
              </button>
            </div>
          )}

          {!stmtLoading && !stmtError && statement && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                <span className="caption tabular">
                  {t.customers.openingBalance}:{' '}
                  <strong style={{ color: 'var(--ink)' }}>
                    {formatMoney(statement.opening_balance, stmtDisplayCurrency, lang)}
                  </strong>
                </span>
                <span className="caption tabular">
                  {t.customers.closingBalance}:{' '}
                  <strong style={{ color: 'var(--ink)' }}>
                    {formatMoney(statement.closing_balance, stmtDisplayCurrency, lang)}
                  </strong>
                </span>
              </div>

              {(statement.lines || []).length === 0 ? (
                <p className="caption">{t.common.noResults}</p>
              ) : (
                <div className="desktop-table-wrap" style={{ display: 'block' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{t.common.date}</th>
                        <th>{t.customers.typeLabel}</th>
                        <th>{t.common.reference}</th>
                        <th>{t.customers.description}</th>
                        <th className="text-end">{t.customers.debit}</th>
                        <th className="text-end">{t.customers.credit}</th>
                        <th className="text-end">{t.customers.balance}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statement.lines.map((line, idx) => (
                        <tr key={`${line.reference}-${idx}`}>
                          <td>{formatDisplayDate(line.date, lang)}</td>
                          <td style={{ textTransform: 'capitalize' }}>{line.type}</td>
                          <td style={{ fontWeight: 700 }}>
                            <bdi dir="ltr">{line.reference}</bdi>
                          </td>
                          <td>{line.description}</td>
                          <td className="text-end tabular">
                            {Number(line.debit) > 0
                              ? formatMoney(line.debit, stmtDisplayCurrency, lang)
                              : '—'}
                          </td>
                          <td className="text-end tabular text-green">
                            {Number(line.credit) > 0
                              ? formatMoney(line.credit, stmtDisplayCurrency, lang)
                              : '—'}
                          </td>
                          <td className="text-end tabular" style={{ fontWeight: 700 }}>
                            {formatMoney(line.balance, stmtDisplayCurrency, lang)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </MotionSection>
      )}

      <CustomerFormSheet
        open={editOpen}
        editing={customer}
        defaultTerms={settings?.payment_terms_days ?? 30}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          void loadCustomer();
          void loadStatement();
        }}
      />

      <DeleteRecordModal
        open={deleteOpen}
        onClose={() => {
          setDeleteOpen(false);
          setDeleteError(null);
        }}
        title={t.customers.deleteTitle}
        body={t.customers.deleteBody}
        recordLabel={localizedName(customer)}
        deleting={deleting}
        errorMessage={deleteError}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
