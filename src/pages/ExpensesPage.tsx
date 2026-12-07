import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Edit3, Plus, Receipt, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import {
  escapeCsvCell,
  extractErrorMessage,
  formatDisplayDate,
  formatMoney,
  formatYearMonthLabel,
  getMonthEndYMD,
  shiftYearMonth,
} from '../lib/format';
import { strings } from '../constants/strings.en';
import { getPermissions } from '../lib/permissions';
import type { Expense, ExpenseCategory } from '../types/database';
import { ModalSheet } from '../components/ModalSheet';
import { MotionDiv, MotionSection } from '../components/MotionCard';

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

interface ExpenseFormState {
  expense_date: string;
  category: ExpenseCategory;
  description: string;
  supplier: string;
  amount: string;
  vat_amount: string;
  paid_via: string;
  reference: string;
}

export function ExpensesPage() {
  const { role, currency, today } = useAuth();
  const { showToast } = useToast();
  const canDelete = getPermissions(role).canDeleteExpenses;

  const [yearMonth, setYearMonth] = useState(() => today.slice(0, 7));
  const [catFilter, setCatFilter] = useState<'all' | ExpenseCategory>('all');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [form, setForm] = useState<ExpenseFormState>({
    expense_date: today,
    category: 'purchases',
    description: '',
    supplier: '',
    amount: '',
    vat_amount: '0',
    paid_via: 'bank_transfer',
    reference: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadExpenses = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const sb = requireSupabase();
      const from = `${yearMonth}-01`;
      const to = getMonthEndYMD(yearMonth);
      const { data, error: err } = await sb
        .from('expenses')
        .select('*')
        .gte('expense_date', from)
        .lte('expense_date', to)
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
  }, [yearMonth]);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  const visibleExpenses = useMemo(() => {
    if (catFilter === 'all') return expenses;
    return expenses.filter((e) => e.category === catFilter);
  }, [expenses, catFilter]);

  const monthTotal = useMemo(
    () => expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0),
    [expenses]
  );

  const categoryBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    for (const e of expenses) {
      map[e.category] = (map[e.category] || 0) + Number(e.amount || 0);
    }
    return Object.entries(map)
      .map(([cat, total]) => ({ cat: cat as ExpenseCategory, total }))
      .sort((a, b) => b.total - a.total);
  }, [expenses]);

  const openAdd = () => {
    setEditing(null);
    setFormError(null);
    setForm({
      expense_date: today,
      category: 'purchases',
      description: '',
      supplier: '',
      amount: '',
      vat_amount: '0',
      paid_via: 'bank_transfer',
      reference: '',
    });
    setSheetOpen(true);
  };

  const openEdit = (exp: Expense) => {
    setEditing(exp);
    setFormError(null);
    setForm({
      expense_date: exp.expense_date,
      category: exp.category,
      description: exp.description || '',
      supplier: exp.supplier || '',
      amount: String(exp.amount ?? ''),
      vat_amount: String(exp.vat_amount ?? 0),
      paid_via: exp.paid_via || '',
      reference: exp.reference || '',
    });
    setSheetOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!form.description.trim()) {
      setFormError('Description is required.');
      return;
    }
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError('Amount must be greater than 0.');
      return;
    }
    const vatAmount = Number(form.vat_amount || 0);
    if (!Number.isFinite(vatAmount) || vatAmount < 0) {
      setFormError('VAT amount must be 0 or greater.');
      return;
    }
    if (vatAmount > amount) {
      setFormError('VAT amount must not exceed total amount.');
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
        amount,
        vat_amount: vatAmount,
        paid_via: form.paid_via.trim() || null,
        reference: form.reference.trim() || null,
      };
      if (editing) {
        const { error: err } = await sb.from('expenses').update(payload).eq('id', editing.id);
        if (err) throw err;
        showToast('Expense updated', 'success');
      } else {
        const { error: err } = await sb.from('expenses').insert(payload);
        if (err) throw err;
        showToast('Expense added', 'success');
      }
      setSheetOpen(false);
      await loadExpenses();
    } catch (err) {
      setFormError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.from('expenses').delete().eq('id', deleteTarget.id);
      if (err) throw err;
      showToast('Expense deleted', 'success');
      setDeleteTarget(null);
      await loadExpenses();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Date',
      'Category',
      'Description',
      'Supplier',
      'Amount',
      'VAT',
      'Paid via',
      'Reference',
    ];
    const rows = visibleExpenses.map((e) => [
      e.expense_date,
      strings.expenseCategories[e.category] || e.category,
      e.description,
      e.supplier || '',
      e.amount,
      e.vat_amount,
      e.paid_via || '',
      e.reference || '',
    ]);
    const csv = [headers, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `johar-tools-expenses-${yearMonth}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <h1 className="page-title">{strings.expenses.title}</h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleExportCsv}
            disabled={visibleExpenses.length === 0}
          >
            <Download size={16} />
            {strings.expenses.exportCsv}
          </button>
          <button type="button" className="btn btn-primary" onClick={openAdd}>
            <Plus size={18} />
            {strings.expenses.addExpense}
          </button>
        </div>
      </div>

      <div className="form-grid form-grid-2">
        <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} delay={0}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <button
              type="button"
              className="icon-circle-btn icon-circle-btn-sm"
              aria-label="Previous month"
              onClick={() => setYearMonth((ym) => shiftYearMonth(ym, -1))}
            >
              <ChevronLeft size={18} />
            </button>
            <strong style={{ fontSize: 16 }}>{formatYearMonthLabel(yearMonth)}</strong>
            <button
              type="button"
              className="icon-circle-btn icon-circle-btn-sm"
              aria-label="Next month"
              onClick={() => setYearMonth((ym) => shiftYearMonth(ym, 1))}
            >
              <ChevronRight size={18} />
            </button>
          </div>

          <div>
            <div className="caption">{strings.expenses.monthTotal}</div>
            <div className="tabular" style={{ fontSize: 28, fontWeight: 700 }}>
              {loading ? '—' : formatMoney(monthTotal, currency)}
            </div>
          </div>
        </MotionSection>

        <MotionSection className="glass-card" delay={0.06}>
          <h2 className="card-title">{strings.expenses.categoryBreakdown}</h2>
          {categoryBreakdown.length === 0 ? (
            <p className="caption" style={{ marginTop: 10 }}>
              {strings.expenses.emptyBody}
            </p>
          ) : (
            <div className="share-list">
              {categoryBreakdown.map((item) => {
                const pct = monthTotal > 0 ? Math.max(4, (item.total / monthTotal) * 100) : 0;
                return (
                  <div key={item.cat} className="share-row">
                    <div className="share-row-head">
                      <span>{strings.expenseCategories[item.cat] || item.cat}</span>
                      <span className="tabular">{formatMoney(item.total, currency)}</span>
                    </div>
                    <div className="share-bar-track">
                      <div className="share-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </MotionSection>
      </div>

      <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} delay={0.12}>
        <div className="chip-row" role="group" aria-label="Filter by category">
          <button
            type="button"
            className={`chip ${catFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setCatFilter('all')}
          >
            {strings.expenses.allCategories}
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`chip ${catFilter === cat ? 'is-active' : ''}`}
              onClick={() => setCatFilter(cat)}
            >
              {strings.expenseCategories[cat]}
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
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadExpenses()}>
              {strings.common.retry}
            </button>
          </div>
        )}

        {!loading && !error && visibleExpenses.length === 0 && (
          <div className="state-box">
            <div className="state-icon">
              <Receipt size={22} />
            </div>
            <p style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>{strings.expenses.emptyTitle}</p>
            <p className="caption">{strings.expenses.emptyBody}</p>
            <button type="button" className="btn btn-primary btn-sm" onClick={openAdd}>
              <Plus size={16} />
              {strings.expenses.addExpense}
            </button>
          </div>
        )}

        {!loading && !error && visibleExpenses.length > 0 && (
          <>
            <div className="mobile-cards-list">
              {visibleExpenses.map((exp, idx) => (
                <MotionDiv
                  key={exp.id}
                  className="mobile-card-item"
                  delay={Math.min(idx * 0.03, 0.24)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong>{exp.description}</strong>
                    <span className="tabular" style={{ fontWeight: 700 }}>
                      {formatMoney(exp.amount, currency)}
                    </span>
                  </div>
                  <div className="caption">
                    {formatDisplayDate(exp.expense_date)} ·{' '}
                    {strings.expenseCategories[exp.category] || exp.category}
                    {exp.supplier ? ` · ${exp.supplier}` : ''}
                  </div>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openEdit(exp)}
                    >
                      <Edit3 size={14} />
                      {strings.common.edit}
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => setDeleteTarget(exp)}
                      >
                        <Trash2 size={14} />
                        {strings.common.delete}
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
                    <th>{strings.common.date}</th>
                    <th>{strings.expenses.category}</th>
                    <th>{strings.expenses.description}</th>
                    <th>{strings.expenses.supplier}</th>
                    <th className="text-end">{strings.expenses.vatAmount}</th>
                    <th className="text-end">{strings.common.amount}</th>
                    <th className="text-end">{strings.common.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleExpenses.map((exp) => (
                    <tr key={exp.id}>
                      <td>{formatDisplayDate(exp.expense_date)}</td>
                      <td>{strings.expenseCategories[exp.category] || exp.category}</td>
                      <td style={{ fontWeight: 600 }}>{exp.description}</td>
                      <td>{exp.supplier || '—'}</td>
                      <td className="text-end tabular">{formatMoney(exp.vat_amount, currency)}</td>
                      <td className="text-end tabular" style={{ fontWeight: 700 }}>
                        {formatMoney(exp.amount, currency)}
                      </td>
                      <td className="text-end">
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openEdit(exp)}
                          >
                            <Edit3 size={14} />
                            {strings.common.edit}
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              aria-label={`Delete ${exp.description}`}
                              onClick={() => setDeleteTarget(exp)}
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </MotionSection>

      <ModalSheet
        open={sheetOpen}
        title={editing ? strings.expenses.editExpense : strings.expenses.addExpense}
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
                {strings.expenses.expenseDate} *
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
                {strings.expenses.category} *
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
                    {strings.expenseCategories[c]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="exp-desc">
              {strings.expenses.description} *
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
              {strings.expenses.supplier}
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
                {strings.expenses.amountInclVat} *
              </label>
              <input
                id="exp-amount"
                type="text"
                inputMode="decimal"
                className="input tabular"
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="exp-vat">
                {strings.expenses.vatAmount}
              </label>
              <input
                id="exp-vat"
                type="text"
                inputMode="decimal"
                className="input tabular"
                value={form.vat_amount}
                onChange={(e) => setForm((f) => ({ ...f, vat_amount: e.target.value }))}
              />
            </div>
          </div>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="exp-via">
                {strings.expenses.paidVia}
              </label>
              <input
                id="exp-via"
                type="text"
                className="input"
                value={form.paid_via}
                onChange={(e) => setForm((f) => ({ ...f, paid_via: e.target.value }))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="exp-ref">
                {strings.common.reference}
              </label>
              <input
                id="exp-ref"
                type="text"
                className="input"
                value={form.reference}
                onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setSheetOpen(false)}>
              {strings.common.cancel}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? strings.common.saving : strings.common.save}
            </button>
          </div>
        </form>
      </ModalSheet>

      <ModalSheet
        open={Boolean(deleteTarget)}
        title={strings.expenses.deleteConfirmTitle}
        onClose={() => setDeleteTarget(null)}
      >
        <div className="form-grid">
          <p className="caption" style={{ fontSize: 14, margin: 0 }}>
            {strings.expenses.deleteConfirmBody}
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setDeleteTarget(null)}
            >
              {strings.common.cancel}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={deleting}
              onClick={() => void handleDelete()}
            >
              {deleting ? strings.common.loading : strings.common.delete}
            </button>
          </div>
        </div>
      </ModalSheet>
    </div>
  );
}
