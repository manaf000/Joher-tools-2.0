import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, Edit3, Info, Plus, Search, Trash2, Wrench, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { extractErrorMessage, formatMoney } from '../lib/format';
import { strings } from '../constants/strings.en';
import { getPermissions } from '../lib/permissions';
import type { Tool } from '../types/database';
import { ModalSheet } from '../components/ModalSheet';
import { MotionDiv, MotionSection } from '../components/MotionCard';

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
    sell_price: '',
    notes: '',
    is_active: true,
  };
}

const TOOL_FIELD_INFO: Record<ToolInfoKey, { title: string; body: string }> = {
  name: {
    title: 'Item name',
    body: 'Shown in the Select item list and printed as the line item on invoices, quotes, and orders.',
  },
  sell_price: {
    title: 'Sell price',
    body: 'The price charged to customers per unit. Automatically fills the unit price when selected on a sale.',
  },
  cost_price: {
    title: 'Cost price',
    body: 'Optional purchase cost or value of the item to your business. Hidden from customer documents.',
  },
  unit: {
    title: 'Unit',
    body: 'How the item is counted or sold (e.g. pcs, box, set, m, kg). Automatically fills the line unit.',
  },
  sku: {
    title: 'SKU',
    body: 'Optional stock or part code (e.g. DR-18V) to identify this item quickly.',
  },
  brand: {
    title: 'Brand',
    body: 'Optional manufacturer or brand name (e.g. Bosch, Makita, DeWalt).',
  },
  category: {
    title: 'Category',
    body: 'Optional group label to organize items in your Tools catalog (e.g. Power Tools, Fasteners).',
  },
  notes: {
    title: 'Notes',
    body: 'Optional extra details or specifications about this item.',
  },
  is_active: {
    title: 'Active item',
    body: 'Turn off to hide this item from new sales and quotes without affecting past records.',
  },
};

type ToolInfoKey =
  | 'name'
  | 'sell_price'
  | 'cost_price'
  | 'unit'
  | 'sku'
  | 'brand'
  | 'category'
  | 'notes'
  | 'is_active';

interface ActivePopoverState {
  key: ToolInfoKey;
  anchor: HTMLButtonElement;
}

interface PopoverCoords {
  left: number;
  top: number;
  side: 'right' | 'left';
  arrowTop: number;
}

function computePopoverCoords(anchor: HTMLButtonElement, measuredHeight = 112): PopoverCoords {
  const rect = anchor.getBoundingClientRect();
  const popupWidth = Math.min(248, window.innerWidth - 24);
  const gap = 12;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let side: 'right' | 'left' = 'right';
  let left = rect.right + gap;
  if (left + popupWidth > vw - 12) {
    const leftAttempt = rect.left - popupWidth - gap;
    if (leftAttempt >= 12) {
      side = 'left';
      left = leftAttempt;
    } else {
      left = Math.max(12, Math.min(vw - popupWidth - 12, rect.right + gap));
    }
  }

  const anchorCenterY = rect.top + rect.height / 2;
  const top = Math.max(12, Math.min(vh - measuredHeight - 12, anchorCenterY - measuredHeight / 2));
  const arrowTop = Math.max(16, Math.min(measuredHeight - 16, anchorCenterY - top));

  return { left, top, side, arrowTop };
}

function SideInfoPopover({
  active,
  onClose,
}: {
  active: ActivePopoverState | null;
  onClose: () => void;
}) {
  const prefersReduced = useReducedMotion();
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState(112);
  const [, setTick] = useState(0);

  const coords = active ? computePopoverCoords(active.anchor, measuredHeight) : null;

  useLayoutEffect(() => {
    if (!active || !popoverRef.current) return;
    const h = popoverRef.current.offsetHeight;
    if (h > 0 && Math.abs(h - measuredHeight) > 2) {
      setMeasuredHeight(h);
    }
  }, [active, measuredHeight]);

  useEffect(() => {
    if (!active) return;

    const handleReposition = () => setTick((t) => t + 1);
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (active.anchor.contains(target)) return;
      onClose();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [active, onClose]);

  if (typeof document === 'undefined') return null;

  const info = active ? TOOL_FIELD_INFO[active.key] : null;
  const side = coords?.side ?? 'right';

  return createPortal(
    <AnimatePresence>
      {active && info && coords && (
        <motion.div
          key={active.key}
          ref={popoverRef}
          role="dialog"
          aria-label={info.title}
          className="field-info-popover"
          style={{
            left: coords.left,
            top: coords.top,
            transformOrigin: side === 'right' ? 'left center' : 'right center',
          }}
          initial={
            prefersReduced
              ? { opacity: 1 }
              : {
                  opacity: 0,
                  scale: 0.84,
                  x: side === 'right' ? -14 : 14,
                }
          }
          animate={{ opacity: 1, scale: 1, x: 0 }}
          exit={
            prefersReduced
              ? { opacity: 0 }
              : {
                  opacity: 0,
                  scale: 0.9,
                  x: side === 'right' ? -8 : 8,
                  transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] },
                }
          }
          transition={
            prefersReduced
              ? { duration: 0 }
              : {
                  type: 'spring',
                  stiffness: 460,
                  damping: 22,
                  mass: 0.72,
                }
          }
        >
          <span
            aria-hidden="true"
            className={`field-info-popover-arrow ${side === 'right' ? 'is-left' : 'is-right'}`}
            style={{ top: coords.arrowTop }}
          />
          <div className="field-info-popover-head">
            <span className="field-info-popover-title">{info.title}</span>
            <button
              type="button"
              className="field-info-btn"
              aria-label={strings.common.close}
              onClick={onClose}
            >
              <X size={13} />
            </button>
          </div>
          <p className="field-info-popover-body">{info.body}</p>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}

function FieldLabelWithInfo({
  htmlFor,
  label,
  required = false,
  infoKey,
  openInfoKey,
  onToggleInfo,
}: {
  htmlFor?: string;
  label: string;
  required?: boolean;
  infoKey: ToolInfoKey;
  openInfoKey: ToolInfoKey | null;
  onToggleInfo: (key: ToolInfoKey, anchor: HTMLButtonElement) => void;
}) {
  const isOpen = openInfoKey === infoKey;
  return (
    <div className="field-label-row">
      {htmlFor ? (
        <label className="field-label" htmlFor={htmlFor}>
          {label}
          {required ? ' *' : ''}
        </label>
      ) : (
        <span className="field-label">
          {label}
          {required ? ' *' : ''}
        </span>
      )}
      <button
        type="button"
        className={`field-info-btn ${isOpen ? 'is-open' : ''}`}
        aria-label={`What does ${label} mean?`}
        aria-expanded={isOpen}
        onClick={(e) => onToggleInfo(infoKey, e.currentTarget)}
      >
        <Info size={14} />
      </button>
    </div>
  );
}

export function ToolFormSheet({
  open,
  editing,
  title,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: Tool | null;
  title?: string;
  onClose: () => void;
  onSaved: (saved: Tool) => void;
}) {
  const { showToast } = useToast();
  const [form, setForm] = useState<ToolFormState>(emptyToolForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [activePopover, setActivePopover] = useState<ActivePopoverState | null>(null);

  useEffect(() => {
    if (!open) {
      setActivePopover(null);
      return;
    }
    setFormError(null);
    setActivePopover(null);
    if (editing) {
      setForm({
        sku: editing.sku || '',
        name: editing.name || '',
        category: editing.category || '',
        brand: editing.brand || '',
        unit: editing.unit || 'pcs',
        cost_price:
          editing.cost_price !== null && editing.cost_price !== undefined
            ? String(editing.cost_price)
            : '',
        sell_price: String(editing.sell_price ?? 0),
        notes: editing.notes || '',
        is_active: editing.is_active,
      });
      setShowMoreDetails(
        Boolean(editing.sku || editing.brand || editing.category || editing.notes)
      );
    } else {
      setForm(emptyToolForm());
      setShowMoreDetails(false);
    }
  }, [open, editing]);

  const toggleInfo = useCallback((key: ToolInfoKey, anchor: HTMLButtonElement) => {
    setActivePopover((prev) => (prev?.key === key ? null : { key, anchor }));
  }, []);

  const closePopover = useCallback(() => setActivePopover(null), []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!form.name.trim()) {
      setFormError('Item name is required.');
      return;
    }
    if (form.sell_price.trim() === '') {
      setFormError('Sell price is required.');
      return;
    }
    const sellPrice = Number(form.sell_price);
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
        const { data, error: err } = await sb
          .from('tools')
          .update(payload)
          .eq('id', editing.id)
          .select('*')
          .single();
        if (err) throw err;
        showToast('Item updated', 'success');
        onSaved(data as Tool);
      } else {
        const { data, error: err } = await sb
          .from('tools')
          .insert(payload)
          .select('*')
          .single();
        if (err) throw err;
        showToast('Item saved', 'success');
        onSaved(data as Tool);
      }
      onClose();
    } catch (err) {
      setFormError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalSheet
      open={open}
      title={title ?? (editing ? strings.tools.editTool : strings.tools.addTool)}
      onClose={onClose}
    >
      <form onSubmit={handleSave} className="form-grid">
        {formError && (
          <div className="alert-banner alert-error" role="alert">
            {formError}
          </div>
        )}

        <div className="field">
          <FieldLabelWithInfo
            htmlFor="tool-name"
            label="Item name"
            required
            infoKey="name"
            openInfoKey={activePopover?.key ?? null}
            onToggleInfo={toggleInfo}
          />
          <input
            id="tool-name"
            type="text"
            className="input"
            placeholder="e.g. Cordless Hammer Drill 18V"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            required
          />
        </div>

        <div className="form-grid form-grid-3">
          <div className="field">
            <FieldLabelWithInfo
              htmlFor="tool-sell"
              label={strings.tools.sellPrice}
              required
              infoKey="sell_price"
              openInfoKey={activePopover?.key ?? null}
              onToggleInfo={toggleInfo}
            />
            <input
              id="tool-sell"
              type="text"
              inputMode="decimal"
              className="input tabular"
              placeholder="0.00"
              value={form.sell_price}
              onChange={(e) => setForm((f) => ({ ...f, sell_price: e.target.value }))}
              required
            />
          </div>

          <div className="field">
            <FieldLabelWithInfo
              htmlFor="tool-cost"
              label={strings.tools.costPrice}
              infoKey="cost_price"
              openInfoKey={activePopover?.key ?? null}
              onToggleInfo={toggleInfo}
            />
            <input
              id="tool-cost"
              type="text"
              inputMode="decimal"
              className="input tabular"
              placeholder="Optional"
              value={form.cost_price}
              onChange={(e) => setForm((f) => ({ ...f, cost_price: e.target.value }))}
            />
          </div>

          <div className="field">
            <FieldLabelWithInfo
              htmlFor="tool-unit"
              label={strings.tools.unit}
              infoKey="unit"
              openInfoKey={activePopover?.key ?? null}
              onToggleInfo={toggleInfo}
            />
            <input
              id="tool-unit"
              type="text"
              className="input"
              placeholder="pcs"
              value={form.unit}
              onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
            />
          </div>
        </div>

        <div>
          <button
            type="button"
            className="caption"
            aria-expanded={showMoreDetails}
            onClick={() => {
              setActivePopover(null);
              setShowMoreDetails((v) => !v);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              background: 'transparent',
              border: 'none',
              padding: '2px 0',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: 12.5,
              fontWeight: 600,
            }}
          >
            {showMoreDetails ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            More details (SKU, brand, category, notes)
          </button>
        </div>

        {showMoreDetails && (
          <div className="form-grid" style={{ gap: 14 }}>
            <div className="form-grid form-grid-3">
              <div className="field">
                <FieldLabelWithInfo
                  htmlFor="tool-sku"
                  label={strings.tools.sku}
                  infoKey="sku"
                  openInfoKey={activePopover?.key ?? null}
                  onToggleInfo={toggleInfo}
                />
                <input
                  id="tool-sku"
                  type="text"
                  className="input"
                  value={form.sku}
                  onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
                />
              </div>

              <div className="field">
                <FieldLabelWithInfo
                  htmlFor="tool-brand"
                  label={strings.tools.brand}
                  infoKey="brand"
                  openInfoKey={activePopover?.key ?? null}
                  onToggleInfo={toggleInfo}
                />
                <input
                  id="tool-brand"
                  type="text"
                  className="input"
                  value={form.brand}
                  onChange={(e) => setForm((f) => ({ ...f, brand: e.target.value }))}
                />
              </div>

              <div className="field">
                <FieldLabelWithInfo
                  htmlFor="tool-cat"
                  label={strings.tools.category}
                  infoKey="category"
                  openInfoKey={activePopover?.key ?? null}
                  onToggleInfo={toggleInfo}
                />
                <input
                  id="tool-cat"
                  type="text"
                  className="input"
                  value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                />
              </div>
            </div>

            <div className="field">
              <FieldLabelWithInfo
                htmlFor="tool-notes"
                label={strings.common.notes}
                infoKey="notes"
                openInfoKey={activePopover?.key ?? null}
                onToggleInfo={toggleInfo}
              />
              <textarea
                id="tool-notes"
                className="textarea"
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              />
            </div>
          </div>
        )}

        {editing && (
          <div className="switch-row">
            <div className="field-label-row">
              <span className="field-label">{strings.tools.activeTool}</span>
              <button
                type="button"
                className={`field-info-btn ${activePopover?.key === 'is_active' ? 'is-open' : ''}`}
                aria-label={`What does ${strings.tools.activeTool} mean?`}
                aria-expanded={activePopover?.key === 'is_active'}
                onClick={(e) => toggleInfo('is_active', e.currentTarget)}
              >
                <Info size={14} />
              </button>
            </div>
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
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {strings.common.cancel}
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? strings.common.saving : strings.common.save}
          </button>
        </div>
      </form>
      <SideInfoPopover active={activePopover} onClose={closePopover} />
    </ModalSheet>
  );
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
    setSheetOpen(true);
  };

  const openEdit = (tool: Tool) => {
    setEditing(tool);
    setSheetOpen(true);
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

      <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
              {tools.map((t, idx) => (
                <MotionDiv
                  key={t.id}
                  className="mobile-card-item"
                  delay={Math.min(idx * 0.03, 0.24)}
                >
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
                </MotionDiv>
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
      </MotionSection>

      <ToolFormSheet
        open={sheetOpen}
        editing={editing}
        onClose={() => setSheetOpen(false)}
        onSaved={() => void fetchTools(search, 0, false)}
      />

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
