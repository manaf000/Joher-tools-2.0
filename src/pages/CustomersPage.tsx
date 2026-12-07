import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, CreditCard, Edit3, Plus, Search, Users } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { extractErrorMessage, formatMoney } from '../lib/format';
import { strings } from '../constants/strings.en';
import { getPermissions } from '../lib/permissions';
import type { Customer } from '../types/database';
import { ModalSheet } from '../components/ModalSheet';
import { MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';

interface CustomerFormState {
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  tax_number: string;
  credit_limit: string;
  payment_terms_days: string;
  notes: string;
  is_active: boolean;
}

function emptyCustomerForm(defaultTerms: number): CustomerFormState {
  return {
    name: '',
    contact_person: '',
    phone: '',
    email: '',
    address: '',
    city: '',
    tax_number: '',
    credit_limit: '0',
    payment_terms_days: String(defaultTerms),
    notes: '',
    is_active: true,
  };
}

export function CustomerFormSheet({
  open,
  editing,
  defaultTerms,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: Customer | null;
  defaultTerms: number;
  onClose: () => void;
  onSaved: (saved: Customer) => void;
}) {
  const { showToast } = useToast();
  const [form, setForm] = useState<CustomerFormState>(() => emptyCustomerForm(defaultTerms));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setForm({
        name: editing.name || '',
        contact_person: editing.contact_person || '',
        phone: editing.phone || '',
        email: editing.email || '',
        address: editing.address || '',
        city: editing.city || '',
        tax_number: editing.tax_number || '',
        credit_limit: String(editing.credit_limit ?? 0),
        payment_terms_days:
          editing.payment_terms_days !== null && editing.payment_terms_days !== undefined
            ? String(editing.payment_terms_days)
            : '',
        notes: editing.notes || '',
        is_active: editing.is_active,
      });
    } else {
      setForm(emptyCustomerForm(defaultTerms));
    }
  }, [open, editing, defaultTerms]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError('Company name is required.');
      return;
    }
    const creditLimit = Number(form.credit_limit || 0);
    if (!Number.isFinite(creditLimit) || creditLimit < 0) {
      setError('Credit limit must be 0 or greater.');
      return;
    }

    const termsParsed =
      form.payment_terms_days.trim() === '' ? null : Number(form.payment_terms_days);
    if (termsParsed !== null && (!Number.isFinite(termsParsed) || termsParsed < 0)) {
      setError('Payment terms must be 0 or greater.');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const sb = requireSupabase();
      const payload = {
        name: form.name.trim(),
        contact_person: form.contact_person.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        address: form.address.trim() || null,
        city: form.city.trim() || null,
        tax_number: form.tax_number.trim() || null,
        credit_limit: creditLimit,
        payment_terms_days: termsParsed,
        notes: form.notes.trim() || null,
        is_active: form.is_active,
      };

      if (editing) {
        const { data, error: err } = await sb
          .from('customers')
          .update(payload)
          .eq('id', editing.id)
          .select('*')
          .single();
        if (err) throw err;
        showToast('Customer updated', 'success');
        onSaved(data as Customer);
      } else {
        const { data, error: err } = await sb
          .from('customers')
          .insert(payload)
          .select('*')
          .single();
        if (err) throw err;
        showToast('Customer added', 'success');
        onSaved(data as Customer);
      }
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalSheet
      open={open}
      title={editing ? strings.customers.editCustomer : strings.customers.addCustomer}
      onClose={onClose}
      wide
    >
      <form onSubmit={handleSubmit} className="form-grid">
        {error && (
          <div className="alert-banner alert-error" role="alert">
            {error}
          </div>
        )}

        <div className="form-grid form-grid-2">
          <div className="field">
            <label className="field-label" htmlFor="cust-name">
              {strings.customers.name} *
            </label>
            <input
              id="cust-name"
              type="text"
              className="input"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              required
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-contact">
              {strings.customers.contactPerson}
            </label>
            <input
              id="cust-contact"
              type="text"
              className="input"
              value={form.contact_person}
              onChange={(e) => setForm((f) => ({ ...f, contact_person: e.target.value }))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-phone">
              {strings.customers.phone}
            </label>
            <input
              id="cust-phone"
              type="tel"
              className="input"
              value={form.phone}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-email">
              {strings.customers.email}
            </label>
            <input
              id="cust-email"
              type="email"
              className="input"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-city">
              {strings.customers.city}
            </label>
            <input
              id="cust-city"
              type="text"
              className="input"
              value={form.city}
              onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-trn">
              {strings.customers.taxNumber}
            </label>
            <input
              id="cust-trn"
              type="text"
              className="input"
              value={form.tax_number}
              onChange={(e) => setForm((f) => ({ ...f, tax_number: e.target.value }))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-credit">
              {strings.customers.creditLimit}
            </label>
            <input
              id="cust-credit"
              type="text"
              inputMode="decimal"
              className="input tabular"
              value={form.credit_limit}
              onChange={(e) => setForm((f) => ({ ...f, credit_limit: e.target.value }))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-terms">
              {strings.customers.paymentTerms}
            </label>
            <input
              id="cust-terms"
              type="number"
              min="0"
              className="input tabular"
              value={form.payment_terms_days}
              onChange={(e) => setForm((f) => ({ ...f, payment_terms_days: e.target.value }))}
            />
          </div>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="cust-address">
            {strings.customers.address}
          </label>
          <input
            id="cust-address"
            type="text"
            className="input"
            value={form.address}
            onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="cust-notes">
            {strings.common.notes}
          </label>
          <textarea
            id="cust-notes"
            className="textarea"
            value={form.notes}
            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
          />
        </div>

        {editing && (
          <div className="switch-row">
            <span className="field-label">{strings.customers.activeCustomer}</span>
            <button
              type="button"
              role="switch"
              aria-checked={form.is_active}
              className={`switch-btn ${form.is_active ? 'is-on' : ''}`}
              onClick={() => setForm((f) => ({ ...f, is_active: !f.is_active }))}
            >
              <span className="switch-knob" />
            </button>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {strings.common.cancel}
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? strings.common.saving : strings.common.save}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}

export function CustomersPage() {
  const { role, settings, currency } = useAuth();
  const navigate = useNavigate();
  const canEdit = getPermissions(role).canEditCustomers;

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [dueFilter, setDueFilter] = useState<'all' | 'due'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const seqRef = useRef(0);

  const loadCustomers = useCallback(async (queryText: string) => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);

    try {
      const sb = requireSupabase();
      let custQuery = sb.from('customers').select('*').order('name', { ascending: true });
      const q = queryText.trim();
      if (q) {
        const pattern = `%${q}%`;
        custQuery = custQuery.or(
          `name.ilike.${pattern},contact_person.ilike.${pattern},phone.ilike.${pattern}`
        );
      }

      const [custRes, invRes] = await Promise.all([
        custQuery,
        sb
          .from('invoices')
          .select('customer_id, total, amount_paid')
          .in('status', ['unpaid', 'partial']),
      ]);

      if (seq !== seqRef.current) return;
      if (custRes.error) throw custRes.error;
      if (invRes.error) throw invRes.error;

      const balMap: Record<string, number> = {};
      for (const row of invRes.data || []) {
        const cid = row.customer_id as string;
        const due = Math.max(0, Number(row.total || 0) - Number(row.amount_paid || 0));
        balMap[cid] = (balMap[cid] || 0) + due;
      }

      setCustomers((custRes.data as Customer[]) || []);
      setBalances(balMap);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(extractErrorMessage(err));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadCustomers(search);
    }, 200);
    return () => window.clearTimeout(t);
  }, [search, loadCustomers]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <h1 className="page-title">{strings.customers.title}</h1>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setEditing(null);
            setSheetOpen(true);
          }}
        >
          <Plus size={18} />
          {strings.customers.addCustomer}
        </button>
      </div>

      <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <div className="search-box">
            <Search size={18} className="search-box-icon" />
            <input
              type="search"
              className="input"
              placeholder={strings.customers.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={strings.customers.searchPlaceholder}
            />
          </div>

          <SlidingSegmented activeKey={dueFilter} role="group" aria-label="Customer payment filter">
            <button
              type="button"
              className={`segmented-btn ${dueFilter === 'all' ? 'is-active' : ''}`}
              onClick={() => setDueFilter('all')}
            >
              {strings.customers.filterAll} ({customers.length})
            </button>
            <button
              type="button"
              className={`segmented-btn ${dueFilter === 'due' ? 'is-active' : ''}`}
              onClick={() => setDueFilter('due')}
            >
              {strings.customers.filterPaymentDue} (
              {customers.filter((c) => (balances[c.id] || 0) > 0).length})
            </button>
          </SlidingSegmented>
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
              onClick={() => void loadCustomers(search)}
            >
              {strings.common.retry}
            </button>
          </div>
        )}

        {!loading && !error && (() => {
          const displayedCustomers =
            dueFilter === 'due'
              ? customers
                  .filter((c) => (balances[c.id] || 0) > 0)
                  .sort((a, b) => (balances[b.id] || 0) - (balances[a.id] || 0))
              : customers;

          if (displayedCustomers.length === 0) {
            return (
              <div className="state-box">
                <div className="state-icon">
                  <Users size={22} />
                </div>
                <p style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>
                  {dueFilter === 'due'
                    ? strings.payments.emptyDue
                    : search.trim()
                      ? strings.common.noResults
                      : strings.customers.emptyTitle}
                </p>
                {!search.trim() && dueFilter === 'all' && (
                  <>
                    <p className="caption">{strings.customers.emptyBody}</p>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setEditing(null);
                        setSheetOpen(true);
                      }}
                    >
                      <Plus size={16} />
                      {strings.customers.addCustomer}
                    </button>
                  </>
                )}
              </div>
            );
          }

          return (
            <>
              <div className="mobile-cards-list">
                {displayedCustomers.map((c, idx) => {
                const bal = balances[c.id] || 0;
                const limit = Number(c.credit_limit || 0);
                const pct = limit > 0 ? Math.min(100, (bal / limit) * 100) : 0;
                const over = limit > 0 && bal > limit;
                return (
                  <MotionDiv
                    key={c.id}
                    className="mobile-card-item"
                    delay={Math.min(idx * 0.03, 0.24)}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <Link
                        to={`/customers/${c.id}`}
                        style={{ fontWeight: 700, color: 'var(--ink)', textDecoration: 'none' }}
                      >
                        {c.name}
                      </Link>
                      {!c.is_active && (
                        <span className="status-badge status-void">{strings.common.inactive}</span>
                      )}
                    </div>
                    <div className="caption">
                      {[c.contact_person, c.phone].filter(Boolean).join(' · ') || 'No contact details'}
                    </div>
                    {limit > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div className="share-bar-track">
                          <div
                            className="share-bar-fill"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: over ? 'var(--red-gfx)' : 'var(--green-gfx)',
                            }}
                          />
                        </div>
                        {over && (
                          <span className="caption text-red" style={{ fontWeight: 700 }}>
                            {strings.customers.overLimitWarning}
                          </span>
                        )}
                      </div>
                    )}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <span className="tabular" style={{ fontWeight: 700 }}>
                        {formatMoney(bal, currency)}
                      </span>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {bal > 0 && (
                          <Link
                            to={`/payments?customerId=${c.id}`}
                            className="btn btn-primary btn-sm"
                          >
                            <CreditCard size={14} />
                            {strings.sales.collectAction}
                          </Link>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setEditing(c);
                              setSheetOpen(true);
                            }}
                          >
                            <Edit3 size={14} />
                            {strings.common.edit}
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
                    <th>{strings.customers.name}</th>
                    <th>{strings.customers.contactPerson}</th>
                    <th>{strings.customers.phone}</th>
                    <th>{strings.customers.creditLimit}</th>
                    <th className="text-end">{strings.customers.outstandingBalance}</th>
                    {canEdit && <th className="text-end">{strings.common.actions}</th>}
                  </tr>
                </thead>
                <tbody>
                  {displayedCustomers.map((c) => {
                    const bal = balances[c.id] || 0;
                    const limit = Number(c.credit_limit || 0);
                    const pct = limit > 0 ? Math.min(100, (bal / limit) * 100) : 0;
                    const over = limit > 0 && bal > limit;
                    return (
                      <tr
                        key={c.id}
                        className="is-clickable"
                        onClick={() => navigate(`/customers/${c.id}`)}
                      >
                        <td>
                          <div style={{ fontWeight: 700 }}>{c.name}</div>
                          {!c.is_active && (
                            <span className="caption">{strings.common.inactive}</span>
                          )}
                        </td>
                        <td>{c.contact_person || '—'}</td>
                        <td>{c.phone || '—'}</td>
                        <td style={{ minWidth: 160 }}>
                          {limit > 0 ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              <span className="caption tabular">
                                {formatMoney(limit, currency)}
                              </span>
                              <div className="share-bar-track">
                                <div
                                  className="share-bar-fill"
                                  style={{
                                    width: `${pct}%`,
                                    backgroundColor: over ? 'var(--red-gfx)' : 'var(--green-gfx)',
                                  }}
                                />
                              </div>
                              {over && (
                                <span
                                  className="caption text-red"
                                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 700 }}
                                >
                                  <AlertTriangle size={12} />
                                  {strings.customers.overLimitWarning}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="caption">—</span>
                          )}
                        </td>
                        <td className="text-end tabular" style={{ fontWeight: 700 }}>
                          {formatMoney(bal, currency)}
                        </td>
                        {(canEdit || bal > 0) && (
                          <td
                            className="text-end"
                            onClick={(e) => {
                              e.stopPropagation();
                            }}
                          >
                            <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                              {bal > 0 && (
                                <Link
                                  to={`/payments?customerId=${c.id}`}
                                  className="btn btn-primary btn-sm"
                                >
                                  <CreditCard size={14} />
                                  {strings.sales.collectAction}
                                </Link>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => {
                                    setEditing(c);
                                    setSheetOpen(true);
                                  }}
                                >
                                  <Edit3 size={14} />
                                  {strings.common.edit}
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
          );
        })()}
      </MotionSection>

      <CustomerFormSheet
        open={sheetOpen}
        editing={editing}
        defaultTerms={settings?.payment_terms_days ?? 30}
        onClose={() => setSheetOpen(false)}
        onSaved={() => void loadCustomers(search)}
      />
    </div>
  );
}
