import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Edit3, Plus, Search, Trash2, Wrench } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { extractErrorMessage, formatMoney } from '../lib/format';
import { strings } from '../constants/strings.en';
import { getPermissions } from '../lib/permissions';
import type { Tool } from '../types/database';
import { ModalSheet } from '../components/ModalSheet';

const PAGE_SIZE = 50;

interface ToolFormState {
  sku: string;
  name: string;
  category: string;
  brand: string;
  unit: string;
  cost_price: string;
  sell_price: string;
  notes: string;
  is_active: boolean;
}

function emptyToolForm(): ToolFormState {
  return {
    sku: '',
    name: '',
    category: '',
    brand: '',
    unit: 'pcs',
    cost_price: '',
    sell_price: '0',
    notes: '',
    is_active: true,
  };
}

export function ToolsPage() {
  const { role, currency } = useAuth();
  const { showToast } = useToast();
  const canManage = getPermissions(role).canManageTools;

  const [tools, setTools] = useState<Tool[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Tool | null>(null);
  const [form, setForm] = useState<ToolFormState>(emptyToolForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Tool | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchTools = useCallback(async (queryText: string, offset: number, append: boolean) => {
    const seq = ++seqRef.current;
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError(null);

    try {
      const sb = requireSupabase();
      let q = sb
        .from('tools')
        .select('*')
        .order('name', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      const trimmed = queryText.trim();
      if (trimmed) {
        const p = `%${trimmed}%`;
        q = q.or(`name.ilike.${p},sku.ilike.${p},brand.ilike.${p},category.ilike.${p}`);
      }

      const { data, error: err } = await q;
      if (seq !== seqRef.current) return;
      if (err) throw err;

      const rows = (data as Tool[]) || [];
      setHasMore(rows.length === PAGE_SIZE);
      setTools((prev) => (append ? [...prev, ...rows] : rows));
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(extractErrorMessage(err));
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void fetchTools(search, 0, false);
    }, 200);
    return () => window.clearTimeout(t);
  }, [search, fetchTools]);

  const openAdd = () => {
    setEditing(null);
    setFormError(null);
    setForm(emptyToolForm());
    setSheetOpen(true);
  };

  const openEdit = (tool: Tool) => {
    setEditing(tool);
    setFormError(null);
    setForm({
      sku: tool.sku || '',
      name: tool.name || '',
      category: tool.category || '',
      brand: tool.brand || '',
      unit: tool.unit || 'pcs',
      cost_price:
        tool.cost_price !== null && tool.cost_price !== undefined ? String(tool.cost_price) : '',
      sell_price: String(tool.sell_price ?? 0),
      notes: tool.notes || '',
      is_active: tool.is_active,
    });
    setSheetOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!form.name.trim()) {
      setFormError('Tool name is required.');
      return;
    }
    const sellPrice = Number(form.sell_price || 0);
    if (!Number.isFinite(sellPrice) || sellPrice < 0) {
      setFormError('Sell price must be 0 or greater.');
      return;
    }
    const costPrice = form.cost_price.trim() === '' ? null : Number(form.cost_price);
    if (costPrice !== null && (!Number.isFinite(costPrice) || costPrice < 0)) {
      setFormError('Cost price must be 0 or greater.');
      return;
    }

    setSaving(true);
    try {
      const sb = requireSupabase();
      const payload = {
        sku: form.sku.trim() || null,
        name: form.name.trim(),
        category: form.category.trim() || null,
        brand: form.brand.trim() || null,
        unit: form.unit.trim() || null,
        cost_price: costPrice,
        sell_price: sellPrice,
        notes: form.notes.trim() || null,
        is_active: form.is_active,
      };

      if (editing) {
        const { error: err } = await sb.from('tools').update(payload).eq('id', editing.id);
        if (err) throw err;
        showToast('Tool updated', 'success');
      } else {
        const { error: err } = await sb.from('tools').insert(payload);
        if (err) throw err;
        showToast('Tool added', 'success');
      }
      setSheetOpen(false);
      await fetchTools(search, 0, false);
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
      const { error: err } = await sb.from('tools').delete().eq('id', deleteTarget.id);
      if (err) throw err;
      showToast('Tool deleted', 'success');
      setDeleteTarget(null);
      await fetchTools(search, 0, false);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <h1 className="page-title">{strings.tools.title}</h1>
        {canManage && (
          <button type="button" className="btn btn-primary" onClick={openAdd}>
            <Plus size={18} />
            {strings.tools.addTool}
          </button>
        )}
      </div>

      <section className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="search-box">
          <Search size={18} className="search-box-icon" />
          <input
            type="search"
            className="input"
            placeholder={strings.tools.searchPlaceholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={strings.tools.searchPlaceholder}
          />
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
              onClick={() => void fetchTools(search, 0, false)}
            >
              {strings.common.retry}
            </button>
          </div>
        )}

        {!loading && !error && tools.length === 0 && (
          <div className="state-box">
            <div className="state-icon">
              <Wrench size={22} />
            </div>
            <p style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>
              {search.trim() ? strings.common.noResults : strings.tools.emptyTitle}
            </p>
            {!search.trim() && (
              <>
                <p className="caption" style={{ maxWidth: 420 }}>
                  {strings.tools.emptyBody}
                </p>
                {canManage && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={openAdd}>
                    <Plus size={16} />
                    {strings.tools.addTool}
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {!loading && !error && tools.length > 0 && (
          <>
            <div className="mobile-cards-list">
              {tools.map((t) => (
                <div key={t.id} className="mobile-card-item">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong>{t.name}</strong>
                    <span className="tabular" style={{ fontWeight: 700 }}>
                      {formatMoney(t.sell_price, currency)}
                    </span>
                  </div>
                  <div className="caption">
                    {[t.sku, t.brand, t.category, t.unit].filter(Boolean).join(' · ') || '—'}
                  </div>
                  {canManage && (
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => openEdit(t)}
                      >
                        <Edit3 size={14} />
                        {strings.common.edit}
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => setDeleteTarget(t)}
                      >
                        <Trash2 size={14} />
                        {strings.common.delete}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="desktop-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{strings.tools.name}</th>
                    <th>{strings.tools.sku}</th>
                    <th>{strings.tools.category}</th>
                    <th>{strings.tools.brand}</th>
                    <th>{strings.tools.unit}</th>
                    <th className="text-end">{strings.tools.sellPrice}</th>
                    {canManage && <th className="text-end">{strings.common.actions}</th>}
                  </tr>
                </thead>
                <tbody>
                  {tools.map((t) => (
                    <tr key={t.id}>
                      <td style={{ fontWeight: 700 }}>{t.name}</td>
                      <td>{t.sku || '—'}</td>
                      <td>{t.category || '—'}</td>
                      <td>{t.brand || '—'}</td>
                      <td>{t.unit || '—'}</td>
                      <td className="text-end tabular" style={{ fontWeight: 700 }}>
                        {formatMoney(t.sell_price, currency)}
                      </td>
                      {canManage && (
                        <td className="text-end">
                          <div style={{ display: 'inline-flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => openEdit(t)}
                            >
                              <Edit3 size={14} />
                              {strings.common.edit}
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              aria-label={`Delete ${t.name}`}
                              onClick={() => setDeleteTarget(t)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {hasMore && (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={loadingMore}
                  onClick={() => void fetchTools(search, tools.length, true)}
                >
                  {loadingMore ? strings.common.loading : strings.common.loadMore}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <ModalSheet
        open={sheetOpen}
        title={editing ? strings.tools.editTool : strings.tools.addTool}
        onClose={() => setSheetOpen(false)}
      >
        <form onSubmit={handleSave} className="form-grid">
          {formError && (
            <div className="alert-banner alert-error" role="alert">
              {formError}
            </div>
          )}

          <div className="field">
            <label className="field-label" htmlFor="tool-name">
              {strings.tools.name} *
            </label>
            <input
              id="tool-name"
              type="text"
              className="input"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              required
            />
          </div>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="tool-sku">
                {strings.tools.sku}
              </label>
              <input
                id="tool-sku"
                type="text"
                className="input"
                value={form.sku}
                onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="tool-brand">
                {strings.tools.brand}
              </label>
              <input
                id="tool-brand"
                type="text"
                className="input"
                value={form.brand}
                onChange={(e) => setForm((f) => ({ ...f, brand: e.target.value }))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="tool-cat">
                {strings.tools.category}
              </label>
              <input
                id="tool-cat"
                type="text"
                className="input"
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="tool-unit">
                {strings.tools.unit}
              </label>
              <input
                id="tool-unit"
                type="text"
                className="input"
                value={form.unit}
                onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="tool-cost">
                {strings.tools.costPrice}
              </label>
              <input
                id="tool-cost"
                type="text"
                inputMode="decimal"
                className="input tabular"
                value={form.cost_price}
                onChange={(e) => setForm((f) => ({ ...f, cost_price: e.target.value }))}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="tool-sell">
                {strings.tools.sellPrice} *
              </label>
              <input
                id="tool-sell"
                type="text"
                inputMode="decimal"
                className="input tabular"
                value={form.sell_price}
                onChange={(e) => setForm((f) => ({ ...f, sell_price: e.target.value }))}
                required
              />
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="tool-notes">
              {strings.common.notes}
            </label>
            <textarea
              id="tool-notes"
              className="textarea"
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </div>

          {editing && (
            <div className="switch-row">
              <span className="field-label">{strings.tools.activeTool}</span>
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
        title={strings.tools.deleteConfirmTitle}
        onClose={() => setDeleteTarget(null)}
      >
        <div className="form-grid">
          <p className="caption" style={{ fontSize: 14, margin: 0 }}>
            {strings.tools.deleteConfirmBody}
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
