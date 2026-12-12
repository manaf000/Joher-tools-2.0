import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CreditCard,
  Download,
  Edit3,
  Plus,
  Search,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { CURRENCIES, convertCurrency, normalizeCurrency } from '../lib/currency';
import { extractErrorMessage, formatMoney } from '../lib/format';
import { exportToXlsx } from '../lib/excel';
import { getPermissions } from '../lib/permissions';
import type { CurrencyCode, Customer } from '../types/database';
import { ModalSheet } from '../components/ModalSheet';
import { MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';
import { PageSettingsButton } from '../components/PageSettingsDrawer';
import { DeleteRecordModal } from '../components/DeleteRecordModal';
import { ExcelImportModal } from '../components/ExcelImportModal';

interface CustomerFormState {
  name: string;
  name_ar: string;
  company_name: string;
  contact_person: string;
  phone: string;
  whatsapp: string;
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
    name_ar: '',
    company_name: '',
    contact_person: '',
    phone: '',
    whatsapp: '',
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
  const { t } = useLanguage();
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
        name_ar: editing.name_ar || '',
        company_name: editing.company_name || '',
        contact_person: editing.contact_person || '',
        phone: editing.phone || '',
        whatsapp: editing.whatsapp || '',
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
      setError(`${t.customers.name} *`);
      return;
    }
    const creditLimit = Number(form.credit_limit || 0);
    if (!Number.isFinite(creditLimit) || creditLimit < 0) {
      setError(`${t.customers.creditLimit} >= 0`);
      return;
    }

    const termsParsed =
      form.payment_terms_days.trim() === '' ? null : Number(form.payment_terms_days);
    if (termsParsed !== null && (!Number.isFinite(termsParsed) || termsParsed < 0)) {
      setError(`${t.customers.paymentTerms} >= 0`);
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const sb = requireSupabase();
      const payload = {
        name: form.name.trim(),
        name_ar: form.name_ar.trim() || null,
        company_name: form.company_name.trim() || null,
        contact_person: form.contact_person.trim() || null,
        phone: form.phone.trim() || null,
        whatsapp: form.whatsapp.trim() || null,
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
        showToast(t.common.saved, 'success');
        onSaved(data as Customer);
      } else {
        const { data, error: err } = await sb
          .from('customers')
          .insert(payload)
          .select('*')
          .single();
        if (err) throw err;
        showToast(t.common.saved, 'success');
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
      title={editing ? t.customers.editCustomer : t.customers.addCustomer}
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
              {t.customers.name} *
            </label>
            <input
              id="cust-name"
              type="text"
              className="input"
              dir="ltr"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              required
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-name-ar">
              {t.customers.nameAr}
            </label>
            <input
              id="cust-name-ar"
              type="text"
              className="input"
              dir="rtl"
              value={form.name_ar}
              onChange={(e) => setForm((f) => ({ ...f, name_ar: e.target.value }))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-company">
              {t.customers.companyName}
            </label>
            <input
              id="cust-company"
              type="text"
              className="input"
              value={form.company_name}
              onChange={(e) => setForm((f) => ({ ...f, company_name: e.target.value }))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-contact">
              {t.customers.contactPerson}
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
              {t.customers.phone}
            </label>
            <input
              id="cust-phone"
              type="tel"
              className="input tabular"
              dir="ltr"
              value={form.phone}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-whatsapp">
              {t.customers.whatsapp}
            </label>
            <input
              id="cust-whatsapp"
              type="tel"
              className="input tabular"
              dir="ltr"
              value={form.whatsapp}
              onChange={(e) => setForm((f) => ({ ...f, whatsapp: e.target.value }))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-email">
              {t.customers.email}
            </label>
            <input
              id="cust-email"
              type="email"
              className="input"
              dir="ltr"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-city">
              {t.customers.city}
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
              {t.customers.taxNumber}
            </label>
            <input
              id="cust-trn"
              type="text"
              className="input tabular"
              dir="ltr"
              value={form.tax_number}
              onChange={(e) => setForm((f) => ({ ...f, tax_number: e.target.value }))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-credit">
              {t.customers.creditLimit}
            </label>
            <input
              id="cust-credit"
              type="text"
              inputMode="decimal"
              dir="ltr"
              className="input tabular"
              value={form.credit_limit}
              onChange={(e) => setForm((f) => ({ ...f, credit_limit: e.target.value }))}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="cust-terms">
              {t.customers.paymentTerms}
            </label>
            <input
              id="cust-terms"
              type="number"
              min="0"
              dir="ltr"
              className="input tabular"
              value={form.payment_terms_days}
              onChange={(e) => setForm((f) => ({ ...f, payment_terms_days: e.target.value }))}
            />
          </div>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="cust-address">
            {t.customers.address}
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
            {t.common.notes}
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
            <span className="field-label">{t.customers.activeCustomer}</span>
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
            {t.common.cancel}
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? t.common.saving : t.common.save}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}

type BalanceMap = Record<string, Partial<Record<CurrencyCode, number>>>;

export function CustomersPage() {
  const { role, settings, currencyRates, pageSettings } = useAuth();
  const { t, lang, localizedName } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const perms = getPermissions(role);
  const canEdit = perms.canEditCustomers;
  const canImport = perms.canImport;

  const showCreditLimit = pageSettings.customers?.show_credit_limit !== false;

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [balances, setBalances] = useState<BalanceMap>({});
  const [dueFilter, setDueFilter] = useState<'all' | 'due'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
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
          `name.ilike.${pattern},name_ar.ilike.${pattern},contact_person.ilike.${pattern},phone.ilike.${pattern}`
        );
      }

      const [custRes, invRes] = await Promise.all([
        custQuery,
        sb
          .from('invoices')
          .select('customer_id, currency, total, amount_paid')
          .in('status', ['unpaid', 'partial']),
      ]);

      if (seq !== seqRef.current) return;
      if (custRes.error) throw custRes.error;
      if (invRes.error) throw invRes.error;

      const balMap: BalanceMap = {};
      for (const row of invRes.data || []) {
        const cid = row.customer_id as string;
        const curr = normalizeCurrency(row.currency as string | null);
        const due = Math.max(0, Number(row.total || 0) - Number(row.amount_paid || 0));
        if (due <= 0) continue;
        if (!balMap[cid]) balMap[cid] = {};
        balMap[cid][curr] = (balMap[cid][curr] || 0) + due;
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
    const timer = window.setTimeout(() => {
      void loadCustomers(search);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [search, loadCustomers]);

  const hasBalance = (cid: string): boolean => {
    const map = balances[cid];
    if (!map) return false;
    return CURRENCIES.some((c) => (map[c] || 0) > 0);
  };

  const approxYerBalance = (cid: string): number => {
    const map = balances[cid];
    if (!map) return 0;
    let total = 0;
    for (const code of CURRENCIES) {
      const amt = map[code] || 0;
      if (amt <= 0) continue;
      const converted = convertCurrency(amt, code, 'YER', currencyRates);
      if (converted !== null) total += converted;
    }
    return total;
  };

  const renderBalanceList = (cid: string) => {
    const map = balances[cid];
    const entries = CURRENCIES.filter((code) => (map?.[code] || 0) > 0);
    if (entries.length === 0) {
      return <span className="tabular">{formatMoney(0, 'YER', lang)}</span>;
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, alignItems: 'flex-end' }}>
        {entries.map((code) => (
          <span key={code} className="tabular" style={{ fontWeight: 700 }}>
            {formatMoney(map?.[code] || 0, code, lang)}
          </span>
        ))}
      </div>
    );
  };

  const handleExportExcel = async () => {
    if (customers.length === 0) {
      showToast(t.common.noDataToExport, 'info');
      return;
    }
    await exportToXlsx(
      'joher-customers',
      t.customers.title,
      [
        { header: 'Name (EN)', key: 'name', width: 26, getValue: (r) => r.name },
        { header: 'Name (AR)', key: 'name_ar', width: 26, getValue: (r) => r.name_ar },
        { header: 'Company', key: 'company_name', width: 24, getValue: (r) => r.company_name },
        { header: 'Contact Person', key: 'contact_person', width: 20, getValue: (r) => r.contact_person },
        { header: 'Phone', key: 'phone', width: 16, getValue: (r) => r.phone },
        { header: 'WhatsApp', key: 'whatsapp', width: 16, getValue: (r) => r.whatsapp },
        { header: 'City', key: 'city', width: 14, getValue: (r) => r.city },
        { header: 'Credit Limit (YER)', key: 'credit_limit', width: 16, getValue: (r) => r.credit_limit },
        { header: 'Due YER', key: 'due_yer', width: 14, getValue: (r) => r.due_yer },
        { header: 'Due USD', key: 'due_usd', width: 14, getValue: (r) => r.due_usd },
        { header: 'Due SAR', key: 'due_sar', width: 14, getValue: (r) => r.due_sar },
      ],
      customers.map((c) => {
        const map = balances[c.id] || {};
        return {
          name: c.name,
          name_ar: c.name_ar || '',
          company_name: c.company_name || '',
          contact_person: c.contact_person || '',
          phone: c.phone || '',
          whatsapp: c.whatsapp || '',
          city: c.city || '',
          credit_limit: c.credit_limit,
          due_yer: map.YER || 0,
          due_usd: map.USD || 0,
          due_sar: map.SAR || 0,
        };
      })
    );
    showToast(t.common.exportedToast, 'success');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.rpc('delete_record', {
        p_kind: 'customer',
        p_id: deleteTarget.id,
      });
      if (err) throw err;
      setDeleteTarget(null);
      showToast(t.common.deleted, 'success');
      await loadCustomers(search);
    } catch (err) {
      setDeleteError(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <h1 className="page-title">{t.customers.title}</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <PageSettingsButton page="customers" />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleExportExcel()}
          >
            <Download size={15} />
            {t.common.exportExcel}
          </button>
          {canImport && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setImportOpen(true)}
            >
              <Upload size={15} />
              {t.common.importExcel}
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditing(null);
              setSheetOpen(true);
            }}
          >
            <Plus size={18} />
            {t.customers.addCustomer}
          </button>
        </div>
      </div>

      <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <div className="search-box">
            <Search size={18} className="search-box-icon" />
            <input
              type="search"
              className="input"
              placeholder={t.customers.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t.customers.searchPlaceholder}
            />
          </div>

          <SlidingSegmented activeKey={dueFilter} role="group" aria-label={t.customers.title}>
            <button
              type="button"
              className={`segmented-btn ${dueFilter === 'all' ? 'is-active' : ''}`}
              onClick={() => setDueFilter('all')}
            >
              {t.customers.filterAll} ({customers.length})
            </button>
            <button
              type="button"
              className={`segmented-btn ${dueFilter === 'due' ? 'is-active' : ''}`}
              onClick={() => setDueFilter('due')}
            >
              {t.customers.filterPaymentDue} ({customers.filter((c) => hasBalance(c.id)).length})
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
              {t.common.retry}
            </button>
          </div>
        )}

        {!loading && !error && (() => {
          const displayedCustomers =
            dueFilter === 'due'
              ? customers
                  .filter((c) => hasBalance(c.id))
                  .sort((a, b) => approxYerBalance(b.id) - approxYerBalance(a.id))
              : customers;

          if (displayedCustomers.length === 0) {
            return (
              <div className="state-box">
                <div className="state-icon">
                  <Users size={22} />
                </div>
                <p style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>
                  {dueFilter === 'due'
                    ? t.payments.emptyDue
                    : search.trim()
                      ? t.common.noResults
                      : t.customers.emptyTitle}
                </p>
                {!search.trim() && dueFilter === 'all' && (
                  <>
                    <p className="caption">{t.customers.emptyBody}</p>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setEditing(null);
                        setSheetOpen(true);
                      }}
                    >
                      <Plus size={16} />
                      {t.customers.addCustomer}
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
                  const hasDue = hasBalance(c.id);
                  const yerBal = approxYerBalance(c.id);
                  const limit = Number(c.credit_limit || 0);
                  const pct = limit > 0 ? Math.min(100, (yerBal / limit) * 100) : 0;
                  const over = limit > 0 && yerBal > limit;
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
                          {localizedName(c)}
                        </Link>
                        {!c.is_active && (
                          <span className="status-badge status-void">{t.common.inactive}</span>
                        )}
                      </div>
                      <div className="caption">
                        {c.contact_person || ''}
                        {c.contact_person && c.phone ? ' · ' : ''}
                        {c.phone && <bdi dir="ltr">{c.phone}</bdi>}
                      </div>
                      {showCreditLimit && limit > 0 && (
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
                              {t.customers.overLimitWarning}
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
                        {renderBalanceList(c.id)}
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          {hasDue && (
                            <Link
                              to={`/payments?customerId=${c.id}`}
                              className="btn btn-primary btn-sm"
                            >
                              <CreditCard size={14} />
                              {t.sales.collectAction}
                            </Link>
                          )}
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setEditing(c);
                                  setSheetOpen(true);
                                }}
                              >
                                <Edit3 size={14} />
                                {t.common.edit}
                              </button>
                              <button
                                type="button"
                                className="btn-trash-subtle"
                                aria-label={t.common.delete}
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeleteTarget(c);
                                }}
                              >
                                <Trash2 size={15} />
                              </button>
                            </>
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
                      <th>{t.customers.title}</th>
                      <th>{t.customers.contactPerson}</th>
                      <th>{t.customers.phone}</th>
                      {showCreditLimit && <th>{t.customers.creditLimit}</th>}
                      <th className="text-end">{t.customers.outstandingBalance}</th>
                      <th className="text-end">{t.common.actions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedCustomers.map((c) => {
                      const hasDue = hasBalance(c.id);
                      const yerBal = approxYerBalance(c.id);
                      const limit = Number(c.credit_limit || 0);
                      const pct = limit > 0 ? Math.min(100, (yerBal / limit) * 100) : 0;
                      const over = limit > 0 && yerBal > limit;
                      return (
                        <tr
                          key={c.id}
                          className="is-clickable"
                          onClick={() => navigate(`/customers/${c.id}`)}
                        >
                          <td>
                            <div style={{ fontWeight: 700 }}>{localizedName(c)}</div>
                            {!c.is_active && (
                              <span className="caption">{t.common.inactive}</span>
                            )}
                          </td>
                          <td>{c.contact_person || '—'}</td>
                          <td>{c.phone ? <bdi dir="ltr">{c.phone}</bdi> : '—'}</td>
                          {showCreditLimit && (
                            <td style={{ minWidth: 160 }}>
                              {limit > 0 ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                  <span className="caption tabular">
                                    {formatMoney(limit, 'YER', lang)}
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
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                        fontWeight: 700,
                                      }}
                                    >
                                      <AlertTriangle size={12} />
                                      {t.customers.overLimitWarning}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="caption">—</span>
                              )}
                            </td>
                          )}
                          <td className="text-end">{renderBalanceList(c.id)}</td>
                          <td
                            className="text-end"
                            onClick={(e) => {
                              e.stopPropagation();
                            }}
                          >
                            <div
                              style={{
                                display: 'inline-flex',
                                gap: 6,
                                flexWrap: 'wrap',
                                justifyContent: 'flex-end',
                                alignItems: 'center',
                              }}
                            >
                              {hasDue && (
                                <Link
                                  to={`/payments?customerId=${c.id}`}
                                  className="btn btn-primary btn-sm"
                                >
                                  <CreditCard size={14} />
                                  {t.sales.collectAction}
                                </Link>
                              )}
                              {canEdit && (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => {
                                      setEditing(c);
                                      setSheetOpen(true);
                                    }}
                                  >
                                    <Edit3 size={14} />
                                    {t.common.edit}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-trash-subtle"
                                    aria-label={t.common.delete}
                                    onClick={() => {
                                      setDeleteError(null);
                                      setDeleteTarget(c);
                                    }}
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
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

      <ExcelImportModal
        open={importOpen}
        kind="customers"
        onClose={() => setImportOpen(false)}
        onImported={() => void loadCustomers(search)}
      />

      <DeleteRecordModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteError(null);
        }}
        title={t.customers.deleteTitle}
        body={t.customers.deleteBody}
        recordLabel={deleteTarget ? localizedName(deleteTarget) : ''}
        deleting={deleting}
        errorMessage={deleteError}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
