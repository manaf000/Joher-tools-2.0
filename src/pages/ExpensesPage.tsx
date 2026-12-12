import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Edit3, Plus, Receipt, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { CURRENCIES, normalizeCurrency, sumByCurrency } from '../lib/currency';
import {
  addDaysYMD,
  extractErrorMessage,
  formatDisplayDate,
  formatMoney,
  formatYearMonthLabel,
  getMonthEndYMD,
  shiftYearMonth,
} from '../lib/format';
import { exportToXlsx } from '../lib/excel';
import { getPermissions } from '../lib/permissions';
import type {
  CurrencyCode,
  Expense,
  ExpenseCategory,
  PagePeriod,
  PaymentMethod,
} from '../types/database';
import { ModalSheet } from '../components/ModalSheet';
import { MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';
import { PageSettingsButton } from '../components/PageSettingsDrawer';
import { DeleteRecordModal } from '../components/DeleteRecordModal';

const CATEGORIES: ExpenseCategory[] = [
  'purchases',
  'rent',
  'salaries',
  'utilities',
  'transport',
  'maintenance',
  'marketing',
  'tax_fees',
  'other',
];

const PAID_VIA_OPTIONS: PaymentMethod[] = ['cash', 'bank_transfer', 'cheque', 'card', 'other'];

interface ExpenseFormState {
  expense_date: string;
  category: ExpenseCategory;
  description: string;
  supplier: string;
  currency: CurrencyCode;
  amount: string;
  vat_amount: string;
  paid_via: PaymentMethod;
  reference: string;
}

export function ExpensesPage() {
  const { role, today, pageSettings } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const canDelete = getPermissions(role).canDeleteExpenses;

  const defaultPeriod: PagePeriod = pageSettings.expenses?.default_period || 'month';
  const [period, setPeriod] = useState<PagePeriod>(defaultPeriod);
  const [yearMonth, setYearMonth] = useState(() => today.slice(0, 7));
  const [catFilter, setCatFilter] = useState<'all' | ExpenseCategory>('all');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    if (pageSettings.expenses?.default_period) {
      setPeriod(pageSettings.expenses.default_period);
    }
  }, [pageSettings.expenses?.default_period]);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [form, setForm] = useState<ExpenseFormState>({
    expense_date: today,
    category: 'purchases',
    description: '',
    supplier: '',
    currency: 'YER',
    amount: '',
    vat_amount: '0',
    paid_via: 'cash',
    reference: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const dateRange = useMemo(() => {
    if (period === 'today') return { from: today, to: today };
    if (period === 'week') return { from: addDaysYMD(today, -6), to: today };
    return { from: `${yearMonth}-01`, to: getMonthEndYMD(yearMonth) };
  }, [period, today, yearMonth]);

  const loadExpenses = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const sb = requireSupabase();
      const { data, error: err } = await sb
        .from('expenses')
        .select('*')
        .gte('expense_date', dateRange.from)
        .lte('expense_date', dateRange.to)
        .order('expense_date', { ascending: false });
      if (seq !== seqRef.current) return;
      if (err) throw err;
      setExpenses((data as Expense[]) || []);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(extractErrorMessage(err));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [dateRange]);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  const visibleExpenses = useMemo(() => {
    if (catFilter === 'all') return expenses;
    return expenses.filter((e) => e.category === catFilter);
  }, [expenses, catFilter]);

  const totalsByCurrency = useMemo(
    () =>
      sumByCurrency(
        expenses,
        (e) => e.currency,
        (e) => Number(e.amount || 0)
      ),
    [expenses]
  );

  const categoryBreakdown = useMemo(() => {
    const map: Record<string, Partial<Record<CurrencyCode, number>>> = {};
    for (const e of expenses) {
      const curr = normalizeCurrency(e.currency);
      if (!map[e.category]) map[e.category] = {};
      map[e.category][curr] = (map[e.category][curr] || 0) + Number(e.amount || 0);
    }
    return Object.entries(map).map(([cat, byCurr]) => ({
      cat: cat as ExpenseCategory,
      byCurr,
      count: expenses.filter((e) => e.category === cat).length,
    }));
  }, [expenses]);

  const openAdd = () => {
    setEditing(null);
    setFormError(null);
    setForm({
      expense_date: today,
      category: 'purchases',
      description: '',
      supplier: '',
      currency: 'YER',
      amount: '',
      vat_amount: '0',
      paid_via: 'cash',
      reference: '',
    });
    setSheetOpen(true);
  };

  const openEdit = (exp: Expense) => {
    setEditing(exp);
    setFormError(null);
    const via = PAID_VIA_OPTIONS.includes(exp.paid_via as PaymentMethod)
      ? (exp.paid_via as PaymentMethod)
      : 'other';
    setForm({
      expense_date: exp.expense_date,
      category: exp.category,
      description: exp.description || '',
      supplier: exp.supplier || '',
      currency: normalizeCurrency(exp.currency),
      amount: String(exp.amount ?? ''),
      vat_amount: String(exp.vat_amount ?? 0),
      paid_via: via,
      reference: exp.reference || '',
    });
    setSheetOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!form.description.trim()) {
      setFormError(`${t.expenses.description} *`);
      return;
    }
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError(`${t.common.amount} > 0`);
      return;
    }
    const vatAmount = Number(form.vat_amount || 0);
    if (!Number.isFinite(vatAmount) || vatAmount < 0 || vatAmount > amount) {
      setFormError(`${t.expenses.vatAmount}: 0..${amount}`);
      return;
    }

    setSaving(true);
    try {
      const sb = requireSupabase();
      const payload = {
        expense_date: form.expense_date,
        category: form.category,
        description: form.description.trim(),
        supplier: form.supplier.trim() || null,
        currency: form.currency,
        amount,
        vat_amount: vatAmount,
        paid_via: form.paid_via,
        reference: form.reference.trim() || null,
      };
      if (editing) {
        const { error: err } = await sb.from('expenses').update(payload).eq('id', editing.id);
        if (err) throw err;
      } else {
        const { error: err } = await sb.from('expenses').insert(payload);
        if (err) throw err;
      }
      showToast(t.common.saved, 'success');
      setSheetOpen(false);
      await loadExpenses();
    } catch (err) {
      setFormError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.rpc('delete_record', {
        p_kind: 'expense',
        p_id: deleteTarget.id,
      });
      if (err) throw err;
      showToast(t.common.deleted, 'success');
      setDeleteTarget(null);
      await loadExpenses();
    } catch (err) {
      setDeleteError(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const handleExportExcel = async () => {
    if (visibleExpenses.length === 0) {
      showToast(t.common.noDataToExport, 'info');
      return;
    }
    await exportToXlsx(
      `joher-expenses-${dateRange.from}-${dateRange.to}`,
      t.expenses.title,
      [
        { header: 'Date', key: 'date', width: 14, getValue: (r) => r.date },
        { header: 'Category', key: 'category', width: 16, getValue: (r) => r.category },
        { header: 'Description', key: 'description', width: 28, getValue: (r) => r.description },
        { header: 'Supplier', key: 'supplier', width: 20, getValue: (r) => r.supplier },
        { header: 'Currency', key: 'currency', width: 10, getValue: (r) => r.currency },
        { header: 'Amount', key: 'amount', width: 14, getValue: (r) => r.amount },
        { header: 'VAT', key: 'vat', width: 12, getValue: (r) => r.vat },
        { header: 'Paid Via', key: 'paid_via', width: 14, getValue: (r) => r.paid_via },
        { header: 'Reference', key: 'reference', width: 16, getValue: (r) => r.reference },
      ],
      visibleExpenses.map((ex) => ({
        date: ex.expense_date,
        category: t.expenseCategories[ex.category] || ex.category,
        description: ex.description,
        supplier: ex.supplier || '',
        currency: normalizeCurrency(ex.currency),
        amount: ex.amount,
        vat: ex.vat_amount,
        paid_via: ex.paid_via ? t.paymentMethods[ex.paid_via as PaymentMethod] || ex.paid_via : '',
        reference: ex.reference || '',
      }))
    );
    showToast(t.common.exportedToast, 'success');
  };

  const activeTotalCurrencies = CURRENCIES.filter((c) => (totalsByCurrency[c] || 0) > 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <h1 className="page-title">{t.expenses.title}</h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <PageSettingsButton page="expenses" />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleExportExcel()}
          >
            <Download size={15} />
            {t.common.exportExcel}
          </button>
          <button type="button" className="btn btn-primary" onClick={openAdd}>
            <Plus size={18} />
            {t.expenses.addExpense}
          </button>
        </div>
      </div>

      <div className="form-grid form-grid-2">
        <MotionSection
          className="glass-card"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
          delay={0}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <SlidingSegmented activeKey={period} role="group" aria-label={t.expenses.title}>
              <button
                type="button"
                className={`segmented-btn ${period === 'today' ? 'is-active' : ''}`}
                onClick={() => setPeriod('today')}
              >
                {t.expenses.periodToday}
              </button>
              <button
                type="button"
                className={`segmented-btn ${period === 'week' ? 'is-active' : ''}`}
                onClick={() => setPeriod('week')}
              >
                {t.expenses.periodWeek}
              </button>
              <button
                type="button"
                className={`segmented-btn ${period === 'month' ? 'is-active' : ''}`}
                onClick={() => setPeriod('month')}
              >
                {t.expenses.periodMonth}
              </button>
            </SlidingSegmented>

            {period === 'month' && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="icon-circle-btn icon-circle-btn-sm"
                  aria-label="Previous"
                  onClick={() => setYearMonth((ym) => shiftYearMonth(ym, -1))}
                >
                  <ChevronLeft size={16} className="rtl-flip" />
                </button>
                <strong style={{ fontSize: 14 }}>{formatYearMonthLabel(yearMonth, lang)}</strong>
                <button
                  type="button"
                  className="icon-circle-btn icon-circle-btn-sm"
                  aria-label="Next"
                  onClick={() => setYearMonth((ym) => shiftYearMonth(ym, 1))}
                >
                  <ChevronRight size={16} className="rtl-flip" />
                </button>
              </div>
            )}
          </div>

          <div>
            <div className="caption">{t.expenses.periodTotal}</div>
            {loading ? (
              <div className="tabular" style={{ fontSize: 28, fontWeight: 700 }}>
                —
              </div>
            ) : activeTotalCurrencies.length === 0 ? (
              <div className="tabular" style={{ fontSize: 28, fontWeight: 700 }}>
                {formatMoney(0, 'YER', lang)}
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
                {activeTotalCurrencies.map((c) => (
                  <span key={c} className="tabular" style={{ fontSize: 22, fontWeight: 800 }}>
                    {formatMoney(totalsByCurrency[c] || 0, c, lang)}
                  </span>
                ))}
              </div>
            )}
          </div>
        </MotionSection>

        <MotionSection className="glass-card" delay={0.06}>
          <h2 className="card-title">{t.expenses.categoryBreakdown}</h2>
          {categoryBreakdown.length === 0 ? (
            <p className="caption" style={{ marginTop: 10 }}>
              {t.expenses.emptyBody}
            </p>
          ) : (
            <div className="share-list">
              {categoryBreakdown.map((item) => {
                const parts = CURRENCIES.filter((c) => (item.byCurr[c] || 0) > 0).map((c) =>
                  formatMoney(item.byCurr[c] || 0, c, lang)
                );
                return (
                  <div key={item.cat} className="share-row">
                    <div className="share-row-head">
                      <span>{t.expenseCategories[item.cat] || item.cat}</span>
                      <span className="tabular">{parts.join(' · ')}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </MotionSection>
      </div>

      <MotionSection
        className="glass-card"
        style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        delay={0.12}
      >
        <div className="chip-row" role="group" aria-label={t.expenses.category}>
          <button
            type="button"
            className={`chip ${catFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setCatFilter('all')}
          >
            {t.expenses.allCategories}
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`chip ${catFilter === cat ? 'is-active' : ''}`}
              onClick={() => setCatFilter(cat)}
            >
              {t.expenseCategories[cat]}
            </button>
          ))}
        </div>

        {loading && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="skeleton" style={{ height: 52 }} />
            <div className="skeleton" style={{ height: 52 }} />
          </div>
        )}

        {!loading && error && (
          <div className="alert-banner alert-error" style={{ justifyContent: 'space-between' }}>
            <span>{error}</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void loadExpenses()}
            >
              {t.common.retry}
            </button>
          </div>
        )}

        {!loading && !error && visibleExpenses.length === 0 && (
          <div className="state-box">
            <div className="state-icon">
              <Receipt size={22} />
            </div>
            <p style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>{t.expenses.emptyTitle}</p>
            <p className="caption">{t.expenses.emptyBody}</p>
            <button type="button" className="btn btn-primary btn-sm" onClick={openAdd}>
              <Plus size={16} />
              {t.expenses.addExpense}
            </button>
          </div>
        )}

        {!loading && !error && visibleExpenses.length > 0 && (
          <>
            <div className="mobile-cards-list">
              {visibleExpenses.map((exp, idx) => {
                const curr = normalizeCurrency(exp.currency);
                return (
                  <MotionDiv
                    key={exp.id}
                    className="mobile-card-item"
                    delay={Math.min(idx * 0.03, 0.24)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong>{exp.description}</strong>
                      <span className="tabular" style={{ fontWeight: 700 }}>
                        {formatMoney(exp.amount, curr, lang)}
                      </span>
                    </div>
                    <div className="caption">
                      {formatDisplayDate(exp.expense_date, lang)} ·{' '}
                      {t.expenseCategories[exp.category] || exp.category}
                      {exp.supplier ? ` · ${exp.supplier}` : ''}
                    </div>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => openEdit(exp)}
                      >
                        <Edit3 size={14} />
                        {t.common.edit}
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          className="btn-trash-subtle"
                          aria-label={t.common.delete}
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(exp);
                          }}
                        >
                          <Trash2 size={15} />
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
                    <th>{t.common.date}</th>
                    <th>{t.expenses.category}</th>
                    <th>{t.expenses.description}</th>
                    <th>{t.expenses.supplier}</th>
                    <th className="text-end">{t.expenses.vatAmount}</th>
                    <th className="text-end">{t.common.amount}</th>
                    <th className="text-end">{t.common.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleExpenses.map((exp) => {
                    const curr = normalizeCurrency(exp.currency);
                    return (
                      <tr key={exp.id}>
                        <td>{formatDisplayDate(exp.expense_date, lang)}</td>
                        <td>{t.expenseCategories[exp.category] || exp.category}</td>
                        <td style={{ fontWeight: 600 }}>{exp.description}</td>
                        <td>{exp.supplier || '—'}</td>
                        <td className="text-end tabular">{formatMoney(exp.vat_amount, curr, lang)}</td>
                        <td className="text-end tabular" style={{ fontWeight: 700 }}>
                          {formatMoney(exp.amount, curr, lang)}
                        </td>
                        <td className="text-end">
                          <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => openEdit(exp)}
                            >
                              <Edit3 size={14} />
                              {t.common.edit}
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                className="btn-trash-subtle"
                                aria-label={t.common.delete}
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeleteTarget(exp);
                                }}
                              >
                                <Trash2 size={15} />
                              </button>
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
        )}
      </MotionSection>

      <ModalSheet
        open={sheetOpen}
        title={editing ? t.expenses.editExpense : t.expenses.addExpense}
        onClose={() => setSheetOpen(false)}
      >
        <form onSubmit={handleSave} className="form-grid">
          {formError && (
            <div className="alert-banner alert-error" role="alert">
              {formError}
            </div>
          )}

          <div className="form-grid form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="exp-date">
                {t.expenses.expenseDate} *
              </label>
              <input
                id="exp-date"
                type="date"
                className="input"
                value={form.expense_date}
                onChange={(e) => setForm((f) => ({ ...f, expense_date: e.target.value }))}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="exp-cat">
                {t.expenses.category} *
              </label>
              <select
                id="exp-cat"
                className="select"
                value={form.category}
                onChange={(e) =>
                  setForm((f) => ({ ...f, category: e.target.value as ExpenseCategory }))
                }
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t.expenseCategories[c]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <span className="field-label">{t.common.currency}</span>
            <SlidingSegmented
              activeKey={form.currency}
              role="group"
              aria-label={t.common.currency}
              style={{ width: '100%' }}
            >
              {CURRENCIES.map((code) => (
                <button
                  key={code}
                  type="button"
                  className={`segmented-btn ${form.currency === code ? 'is-active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setForm((f) => ({ ...f, currency: code }))}
                >
                  {t.currencies[code]}
                </button>
              ))}
            </SlidingSegmented>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="exp-desc">
              {t.expenses.description} *
            </label>
            <input
              id="exp-desc"
              type="text"
              className="input"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              required
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="exp-supplier">
              {t.expenses.supplier}
            </label>
            <input
              id="exp-supplier"
              type="text"
              className="input"
              value={form.supplier}
              onChange={(e) => setForm((f) => ({ ...f, supplier: e.target.value }))}
            />
          </div>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="exp-amount">
                {t.expenses.amountInclVat} ({form.currency}) *
              </label>
              <input
                id="exp-amount"
                type="text"
                inputMode="decimal"
                dir="ltr"
                className="input tabular"
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="exp-vat">
                {t.expenses.vatAmount} ({form.currency})
              </label>
              <input
                id="exp-vat"
                type="text"
                inputMode="decimal"
                dir="ltr"
                className="input tabular"
                value={form.vat_amount}
                onChange={(e) => setForm((f) => ({ ...f, vat_amount: e.target.value }))}
              />
            </div>
          </div>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="exp-via">
                {t.expenses.paidVia}
              </label>
              <select
                id="exp-via"
                className="select"
                value={form.paid_via}
                onChange={(e) =>
                  setForm((f) => ({ ...f, paid_via: e.target.value as PaymentMethod }))
                }
              >
                {PAID_VIA_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {t.paymentMethods[m]}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="exp-ref">
                {t.common.reference}
              </label>
              <input
                id="exp-ref"
                type="text"
                dir="ltr"
                className="input"
                value={form.reference}
                onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setSheetOpen(false)}>
              {t.common.cancel}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? t.common.saving : t.common.save}
            </button>
          </div>
        </form>
      </ModalSheet>

      <DeleteRecordModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteError(null);
        }}
        title={t.expenses.deleteTitle}
        body={t.expenses.deleteBody}
        recordLabel={deleteTarget?.description || ''}
        deleting={deleting}
        errorMessage={deleteError}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
