import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CreditCard, Download, Edit3, Plus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { exportCustomerStatementPdf } from '../lib/pdfExport';
import { extractErrorMessage, formatDisplayDate, formatMoney } from '../lib/format';
import { strings } from '../constants/strings.en';
import { getPermissions } from '../lib/permissions';
import type { Customer, CustomerStatementData } from '../types/database';
import { CustomerFormSheet } from './CustomersPage';
import { MotionDiv, MotionSection } from '../components/MotionCard';

export function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { role, settings, currency } = useAuth();
  const { showToast } = useToast();
  const perms = getPermissions(role);
  const canEdit = perms.canEditCustomers;
  const canSeeStatement = perms.canSeeCustomerStatement;
  const canCreateSale = perms.canCreateSale;

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [outstanding, setOutstanding] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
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
          .select('total, amount_paid')
          .eq('customer_id', id)
          .in('status', ['unpaid', 'partial']),
      ]);

      if (seq !== seqRef.current) return;
      if (custRes.error) throw custRes.error;
      if (invRes.error) throw invRes.error;

      setCustomer(custRes.data as Customer);
      const sum = (invRes.data || []).reduce(
        (acc, row) => acc + Math.max(0, Number(row.total || 0) - Number(row.amount_paid || 0)),
        0
      );
      setOutstanding(sum);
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
  }, [id, canSeeStatement, fromDate, toDate]);

  useEffect(() => {
    void loadCustomer();
  }, [loadCustomer]);

  useEffect(() => {
    void loadStatement();
  }, [loadStatement]);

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
        <p style={{ margin: 0, fontWeight: 700 }}>{error || 'Customer not found'}</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <Link to="/customers" className="btn btn-secondary">
            <ArrowLeft size={16} />
            {strings.common.back}
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => void loadCustomer()}>
            {strings.common.retry}
          </button>
        </div>
      </MotionDiv>
    );
  }

  const creditLimit = Number(customer.credit_limit || 0);
  const creditPct = creditLimit > 0 ? Math.min(100, (outstanding / creditLimit) * 100) : 0;
  const isOverLimit = creditLimit > 0 && outstanding > creditLimit;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header no-print">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <Link to="/customers" className="icon-circle-btn" aria-label={strings.common.back}>
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h1 className="page-title">{customer.name}</h1>
            <span className="caption">
              {customer.is_active ? strings.common.active : strings.common.inactive}
              {customer.city ? ` · ${customer.city}` : ''}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {canEdit && (
            <button type="button" className="btn btn-secondary" onClick={() => setEditOpen(true)}>
              <Edit3 size={16} />
              {strings.common.edit}
            </button>
          )}
          {canSeeStatement && (
            <Link to={`/payments?customerId=${customer.id}`} className="btn btn-secondary">
              <CreditCard size={16} />
              {strings.customers.collectPayment}
            </Link>
          )}
          {canCreateSale && (
            <Link to={`/sales/new?customerId=${customer.id}`} className="btn btn-primary">
              <Plus size={16} />
              {strings.nav.newSale}
            </Link>
          )}
        </div>
      </div>

      <div className="print-only" style={{ marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>{settings?.business_name || strings.appName} — Customer Statement</h1>
        <p style={{ margin: '4px 0 0' }}>{customer.name}</p>
      </div>

      <div className="form-grid form-grid-2">
        <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }} delay={0}>
          <h2 className="card-title">Contact details</h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <div className="caption">{strings.customers.contactPerson}</div>
              <div style={{ fontWeight: 600 }}>{customer.contact_person || '—'}</div>
            </div>
            <div>
              <div className="caption">{strings.customers.phone}</div>
              <div style={{ fontWeight: 600 }}>{customer.phone || '—'}</div>
            </div>
            <div>
              <div className="caption">{strings.customers.email}</div>
              <div style={{ fontWeight: 600 }}>{customer.email || '—'}</div>
            </div>
            <div>
              <div className="caption">{strings.customers.taxNumber}</div>
              <div style={{ fontWeight: 600 }}>{customer.tax_number || '—'}</div>
            </div>
            <div>
              <div className="caption">{strings.customers.paymentTerms}</div>
              <div className="tabular" style={{ fontWeight: 600 }}>
                {customer.payment_terms_days ?? settings?.payment_terms_days ?? 30} days
              </div>
            </div>
            <div>
              <div className="caption">{strings.customers.address}</div>
              <div style={{ fontWeight: 600 }}>{customer.address || '—'}</div>
            </div>
          </div>
          {customer.notes && (
            <div>
              <div className="caption">{strings.common.notes}</div>
              <div style={{ fontSize: 14 }}>{customer.notes}</div>
            </div>
          )}
        </MotionSection>

        <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} delay={0.06}>
          <h2 className="card-title">{strings.customers.outstandingBalance}</h2>
          <div className="tabular" style={{ fontSize: 28, fontWeight: 700 }}>
            {formatMoney(outstanding, currency)}
          </div>

          {creditLimit > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                <span className="caption">{strings.customers.creditUsage}</span>
                <span className="tabular" style={{ fontWeight: 600 }}>
                  {formatMoney(outstanding, currency)} / {formatMoney(creditLimit, currency)}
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
                  <span>{strings.customers.overLimitWarning}</span>
                </div>
              )}
            </div>
          ) : (
            <p className="caption" style={{ margin: 0 }}>
              No credit limit set.
            </p>
          )}
        </MotionSection>
      </div>

      {canSeeStatement && (
        <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} delay={0.12}>
          <div className="card-head-row no-print" style={{ flexWrap: 'wrap' }}>
            <h2 className="card-title">{strings.customers.statementTitle}</h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <input
                type="date"
                className="input"
                style={{ width: 'auto', minHeight: 38 }}
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label={strings.sales.from}
              />
              <input
                type="date"
                className="input"
                style={{ width: 'auto', minHeight: 38 }}
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label={strings.sales.to}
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
                  {strings.common.clear}
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={!statement || stmtLoading}
                onClick={() => {
                  if (!statement) return;
                  try {
                    exportCustomerStatementPdf({
                      customer,
                      statement,
                      outstanding,
                      fromDate,
                      toDate,
                      settings,
                      currency,
                    });
                    showToast(strings.common.pdfSaved, 'success');
                  } catch (err) {
                    showToast(extractErrorMessage(err), 'error');
                  }
                }}
              >
                <Download size={15} />
                {strings.customers.printStatement}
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
                {strings.common.retry}
              </button>
            </div>
          )}

          {!stmtLoading && !stmtError && statement && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                <span className="caption tabular">
                  {strings.customers.openingBalance}:{' '}
                  <strong style={{ color: 'var(--ink)' }}>
                    {formatMoney(statement.opening_balance, currency)}
                  </strong>
                </span>
                <span className="caption tabular">
                  {strings.customers.closingBalance}:{' '}
                  <strong style={{ color: 'var(--ink)' }}>
                    {formatMoney(statement.closing_balance, currency)}
                  </strong>
                </span>
              </div>

              {(statement.lines || []).length === 0 ? (
                <p className="caption">No statement transactions in this range.</p>
              ) : (
                <div className="desktop-table-wrap" style={{ display: 'block' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{strings.common.date}</th>
                        <th>Type</th>
                        <th>{strings.common.reference}</th>
                        <th>Description</th>
                        <th className="text-end">Debit</th>
                        <th className="text-end">Credit</th>
                        <th className="text-end">Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statement.lines.map((line, idx) => (
                        <tr key={`${line.reference}-${idx}`}>
                          <td>{formatDisplayDate(line.date)}</td>
                          <td style={{ textTransform: 'capitalize' }}>{line.type}</td>
                          <td style={{ fontWeight: 700 }}>{line.reference}</td>
                          <td>{line.description}</td>
                          <td className="text-end tabular">
                            {Number(line.debit) > 0 ? formatMoney(line.debit, currency) : '—'}
                          </td>
                          <td className="text-end tabular text-green">
                            {Number(line.credit) > 0 ? formatMoney(line.credit, currency) : '—'}
                          </td>
                          <td className="text-end tabular" style={{ fontWeight: 700 }}>
                            {formatMoney(line.balance, currency)}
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
    </div>
  );
}
