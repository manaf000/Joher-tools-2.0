import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  FolderTree,
  Info,
  Package,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { CURRENCIES, normalizeCurrency } from '../lib/currency';
import { extractErrorMessage, formatMoney } from '../lib/format';
import { exportToXlsx } from '../lib/excel';
import { getPermissions } from '../lib/permissions';
import type { Category, CurrencyCode, Product, ProductSize } from '../types/database';
import { ModalSheet } from '../components/ModalSheet';
import { MotionDiv, MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';
import { PageSettingsButton } from '../components/PageSettingsDrawer';
import { DeleteRecordModal } from '../components/DeleteRecordModal';
import { ExcelImportModal } from '../components/ExcelImportModal';

const PAGE_SIZE = 50;

type ProductInfoKey =
  | 'name'
  | 'name_ar'
  | 'sell_price'
  | 'cost_price'
  | 'price_currency'
  | 'unit'
  | 'sku'
  | 'brand'
  | 'category_id'
  | 'notes'
  | 'is_active';

interface ActivePopoverState {
  key: ProductInfoKey;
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
  const { t } = useLanguage();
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

    const handleReposition = () => setTick((v) => v + 1);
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

  const info = active ? t.products.info[active.key] : null;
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
              aria-label={t.common.close}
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
  infoKey: ProductInfoKey;
  openInfoKey: ProductInfoKey | null;
  onToggleInfo: (key: ProductInfoKey, anchor: HTMLButtonElement) => void;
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
        aria-label={label}
        aria-expanded={isOpen}
        onClick={(e) => onToggleInfo(infoKey, e.currentTarget)}
      >
        <Info size={14} />
      </button>
    </div>
  );
}

interface ProductFormState {
  sku: string;
  name: string;
  name_ar: string;
  category_id: string;
  brand: string;
  unit: string;
  price_currency: CurrencyCode;
  cost_price: string;
  sell_price: string;
  notes: string;
  is_active: boolean;
}

interface SizeDraft {
  id?: string;
  label: string;
  sku: string;
  cost_price: string;
  sell_price: string;
}

function emptyProductForm(defaultUnit: string): ProductFormState {
  return {
    sku: '',
    name: '',
    name_ar: '',
    category_id: '',
    brand: '',
    unit: defaultUnit || 'pcs',
    price_currency: 'YER',
    cost_price: '',
    sell_price: '',
    notes: '',
    is_active: true,
  };
}

export function ProductFormSheet({
  open,
  editing,
  title,
  categories,
  existingSizes,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: Product | null;
  title?: string;
  categories: Category[];
  existingSizes: ProductSize[];
  onClose: () => void;
  onSaved: (saved: Product) => void | Promise<void>;
}) {
  const { pageSettings } = useAuth();
  const { t, localizedName } = useLanguage();
  const { showToast } = useToast();

  const prodSettings = pageSettings.products || {};
  const showCost = prodSettings.show_cost !== false;
  const showSizes = prodSettings.show_sizes !== false;
  const defaultUnit = prodSettings.default_unit || 'pcs';

  const [form, setForm] = useState<ProductFormState>(() => emptyProductForm(defaultUnit));
  const [sizes, setSizes] = useState<SizeDraft[]>([]);
  const [newSizeLabel, setNewSizeLabel] = useState('');
  const [newSizeSell, setNewSizeSell] = useState('');
  const [newSizeCost, setNewSizeCost] = useState('');
  const [newSizeSku, setNewSizeSku] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [activePopover, setActivePopover] = useState<ActivePopoverState | null>(null);

  const [deleteSizeTarget, setDeleteSizeTarget] = useState<{ id: string; label: string } | null>(
    null
  );
  const [deletingSize, setDeletingSize] = useState(false);
  const [deleteSizeError, setDeleteSizeError] = useState<string | null>(null);

  const categoryOptions = useMemo(() => {
    const parents = categories
      .filter((c) => !c.parent_id && c.is_active)
      .sort((a, b) => a.sort_order - b.sort_order);
    const result: { id: string; label: string }[] = [];
    for (const p of parents) {
      result.push({ id: p.id, label: localizedName(p) });
      const children = categories
        .filter((c) => c.parent_id === p.id && c.is_active)
        .sort((a, b) => a.sort_order - b.sort_order);
      for (const ch of children) {
        result.push({ id: ch.id, label: `— ${localizedName(ch)}` });
      }
    }
    return result;
  }, [categories, localizedName]);

  useEffect(() => {
    if (!open) {
      setActivePopover(null);
      return;
    }
    setFormError(null);
    setActivePopover(null);
    setNewSizeLabel('');
    setNewSizeSell('');
    setNewSizeCost('');
    setNewSizeSku('');

    if (editing) {
      setForm({
        sku: editing.sku || '',
        name: editing.name || '',
        name_ar: editing.name_ar || '',
        category_id: editing.category_id || '',
        brand: editing.brand || '',
        unit: editing.unit || defaultUnit,
        price_currency: normalizeCurrency(editing.price_currency),
        cost_price:
          editing.cost_price !== null && editing.cost_price !== undefined
            ? String(editing.cost_price)
            : '',
        sell_price: String(editing.sell_price ?? 0),
        notes: editing.notes || '',
        is_active: editing.is_active,
      });
      setSizes(
        existingSizes
          .filter((s) => s.tool_id === editing.id && s.is_active)
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((s) => ({
            id: s.id,
            label: s.label,
            sku: s.sku || '',
            cost_price: s.cost_price !== null && s.cost_price !== undefined ? String(s.cost_price) : '',
            sell_price: s.sell_price !== null && s.sell_price !== undefined ? String(s.sell_price) : '',
          }))
      );
      setShowMoreDetails(
        Boolean(editing.sku || editing.brand || editing.category_id || editing.notes)
      );
    } else {
      setForm(emptyProductForm(defaultUnit));
      setSizes([]);
      setShowMoreDetails(false);
    }
  }, [open, editing, defaultUnit, existingSizes]);

  const toggleInfo = useCallback((key: ProductInfoKey, anchor: HTMLButtonElement) => {
    setActivePopover((prev) => (prev?.key === key ? null : { key, anchor }));
  }, []);

  const closePopover = useCallback(() => setActivePopover(null), []);

  const handleAddSizeRow = async () => {
    const label = newSizeLabel.trim();
    if (!label) return;

    const sellVal = newSizeSell.trim() === '' ? null : Number(newSizeSell);
    const costVal = newSizeCost.trim() === '' ? null : Number(newSizeCost);
    if (sellVal !== null && (!Number.isFinite(sellVal) || sellVal < 0)) {
      setFormError(`${t.products.sellPrice}: >= 0`);
      return;
    }
    if (costVal !== null && (!Number.isFinite(costVal) || costVal < 0)) {
      setFormError(`${t.products.costPrice}: >= 0`);
      return;
    }

    if (editing) {
      try {
        const sb = requireSupabase();
        const { data, error } = await sb
          .from('product_sizes')
          .insert({
            tool_id: editing.id,
            label,
            sku: newSizeSku.trim() || null,
            cost_price: costVal,
            sell_price: sellVal,
            sort_order: sizes.length,
            is_active: true,
          })
          .select('*')
          .single();
        if (error) throw error;
        const created = data as ProductSize;
        setSizes((prev) => [
          ...prev,
          {
            id: created.id,
            label: created.label,
            sku: created.sku || '',
            cost_price: created.cost_price !== null ? String(created.cost_price) : '',
            sell_price: created.sell_price !== null ? String(created.sell_price) : '',
          },
        ]);
        showToast(t.common.saved, 'success');
      } catch (err) {
        setFormError(extractErrorMessage(err));
        return;
      }
    } else {
      setSizes((prev) => [
        ...prev,
        {
          label,
          sku: newSizeSku.trim(),
          cost_price: newSizeCost.trim(),
          sell_price: newSizeSell.trim(),
        },
      ]);
    }

    setNewSizeLabel('');
    setNewSizeSell('');
    setNewSizeCost('');
    setNewSizeSku('');
  };

  const handleConfirmDeleteSize = async () => {
    if (!deleteSizeTarget) return;
    setDeletingSize(true);
    setDeleteSizeError(null);
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('delete_record', {
        p_kind: 'size',
        p_id: deleteSizeTarget.id,
      });
      if (error) throw error;
      setSizes((prev) => prev.filter((s) => s.id !== deleteSizeTarget.id));
      setDeleteSizeTarget(null);
      showToast(t.common.deleted, 'success');
    } catch (err) {
      setDeleteSizeError(extractErrorMessage(err));
    } finally {
      setDeletingSize(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const name = form.name.trim();
    if (!name) {
      setFormError(`${t.products.name} *`);
      return;
    }

    const sellPrice = form.sell_price.trim() === '' ? 0 : Number(form.sell_price);
    if (!Number.isFinite(sellPrice) || sellPrice < 0) {
      setFormError(`${t.products.sellPrice}: >= 0`);
      return;
    }

    const costPrice = form.cost_price.trim() === '' ? null : Number(form.cost_price);
    if (costPrice !== null && (!Number.isFinite(costPrice) || costPrice < 0)) {
      setFormError(`${t.products.costPrice}: >= 0`);
      return;
    }

    setSaving(true);
    try {
      const sb = requireSupabase();
      const payload = {
        sku: form.sku.trim() || null,
        name,
        name_ar: form.name_ar.trim() || null,
        category_id: form.category_id || null,
        brand: form.brand.trim() || null,
        unit: form.unit.trim() || defaultUnit || 'pcs',
        price_currency: form.price_currency,
        cost_price: costPrice,
        sell_price: sellPrice,
        notes: form.notes.trim() || null,
        is_active: form.is_active,
      };

      let savedProduct: Product;
      if (editing) {
        const { data, error: err } = await sb
          .from('tools')
          .update(payload)
          .eq('id', editing.id)
          .select('*')
          .single();
        if (err) throw err;
        savedProduct = data as Product;
      } else {
        const { data, error: err } = await sb.from('tools').insert(payload).select('*').single();
        if (err) throw err;
        savedProduct = data as Product;

        if (sizes.length > 0) {
          const rows = sizes.map((s, idx) => ({
            tool_id: savedProduct.id,
            label: s.label,
            sku: s.sku || null,
            cost_price: s.cost_price ? Number(s.cost_price) : null,
            sell_price: s.sell_price ? Number(s.sell_price) : null,
            sort_order: idx,
            is_active: true,
          }));
          const { error: sizeErr } = await sb.from('product_sizes').insert(rows);
          if (sizeErr) throw sizeErr;
        }
      }

      showToast(t.common.saved, 'success');
      await onSaved(savedProduct);
      onClose();
    } catch (err) {
      setFormError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <ModalSheet
        open={open}
        title={title || (editing ? t.products.editProduct : t.products.addProduct)}
        onClose={onClose}
        wide
      >
        <form onSubmit={handleSave} className="form-grid">
          {formError && (
            <div className="alert-banner alert-error" role="alert">
              {formError}
            </div>
          )}

          <div className="form-grid form-grid-2">
            <div className="field">
              <FieldLabelWithInfo
                htmlFor="prod-name"
                label={t.products.name}
                required
                infoKey="name"
                openInfoKey={activePopover?.key ?? null}
                onToggleInfo={toggleInfo}
              />
              <input
                id="prod-name"
                type="text"
                className="input"
                dir="ltr"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                required
                autoFocus
              />
            </div>

            <div className="field">
              <FieldLabelWithInfo
                htmlFor="prod-name-ar"
                label={t.products.nameAr}
                infoKey="name_ar"
                openInfoKey={activePopover?.key ?? null}
                onToggleInfo={toggleInfo}
              />
              <input
                id="prod-name-ar"
                type="text"
                className="input"
                dir="rtl"
                value={form.name_ar}
                onChange={(e) => setForm((f) => ({ ...f, name_ar: e.target.value }))}
              />
            </div>

            <div className="field">
              <FieldLabelWithInfo
                label={t.products.priceCurrency}
                infoKey="price_currency"
                openInfoKey={activePopover?.key ?? null}
                onToggleInfo={toggleInfo}
              />
              <SlidingSegmented
                activeKey={form.price_currency}
                role="group"
                aria-label={t.products.priceCurrency}
                style={{ width: '100%' }}
              >
                {CURRENCIES.map((code) => (
                  <button
                    key={code}
                    type="button"
                    className={`segmented-btn ${form.price_currency === code ? 'is-active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => setForm((f) => ({ ...f, price_currency: code }))}
                  >
                    {t.currencies[code]}
                  </button>
                ))}
              </SlidingSegmented>
            </div>

            <div className="field">
              <FieldLabelWithInfo
                htmlFor="prod-sell"
                label={`${t.products.sellPrice} (${form.price_currency})`}
                required
                infoKey="sell_price"
                openInfoKey={activePopover?.key ?? null}
                onToggleInfo={toggleInfo}
              />
              <input
                id="prod-sell"
                type="text"
                inputMode="decimal"
                dir="ltr"
                className="input tabular"
                value={form.sell_price}
                onChange={(e) => setForm((f) => ({ ...f, sell_price: e.target.value }))}
                required
              />
            </div>

            {showCost && (
              <div className="field">
                <FieldLabelWithInfo
                  htmlFor="prod-cost"
                  label={`${t.products.costPrice} (${form.price_currency})`}
                  infoKey="cost_price"
                  openInfoKey={activePopover?.key ?? null}
                  onToggleInfo={toggleInfo}
                />
                <input
                  id="prod-cost"
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  className="input tabular"
                  value={form.cost_price}
                  onChange={(e) => setForm((f) => ({ ...f, cost_price: e.target.value }))}
                />
              </div>
            )}

            <div className="field">
              <FieldLabelWithInfo
                htmlFor="prod-unit"
                label={t.products.unit}
                infoKey="unit"
                openInfoKey={activePopover?.key ?? null}
                onToggleInfo={toggleInfo}
              />
              <input
                id="prod-unit"
                type="text"
                className="input"
                value={form.unit}
                onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
              />
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ justifyContent: 'space-between', width: '100%' }}
            onClick={() => setShowMoreDetails((v) => !v)}
            aria-expanded={showMoreDetails}
          >
            <span>{t.products.moreDetails}</span>
            {showMoreDetails ? (
              <ChevronDown size={16} />
            ) : (
              <ChevronRight size={16} className="rtl-flip" />
            )}
          </button>

          {showMoreDetails && (
            <div className="nested-tile form-grid">
              <div className="form-grid form-grid-2">
                <div className="field">
                  <FieldLabelWithInfo
                    htmlFor="prod-sku"
                    label={t.products.sku}
                    infoKey="sku"
                    openInfoKey={activePopover?.key ?? null}
                    onToggleInfo={toggleInfo}
                  />
                  <input
                    id="prod-sku"
                    type="text"
                    className="input"
                    dir="ltr"
                    value={form.sku}
                    onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
                  />
                </div>

                <div className="field">
                  <FieldLabelWithInfo
                    htmlFor="prod-brand"
                    label={t.products.brand}
                    infoKey="brand"
                    openInfoKey={activePopover?.key ?? null}
                    onToggleInfo={toggleInfo}
                  />
                  <input
                    id="prod-brand"
                    type="text"
                    className="input"
                    value={form.brand}
                    onChange={(e) => setForm((f) => ({ ...f, brand: e.target.value }))}
                  />
                </div>
              </div>

              <div className="field">
                <FieldLabelWithInfo
                  htmlFor="prod-category"
                  label={t.products.category}
                  infoKey="category_id"
                  openInfoKey={activePopover?.key ?? null}
                  onToggleInfo={toggleInfo}
                />
                <select
                  id="prod-category"
                  className="select"
                  value={form.category_id}
                  onChange={(e) => setForm((f) => ({ ...f, category_id: e.target.value }))}
                >
                  <option value="">{t.products.noCategory}</option>
                  {categoryOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <FieldLabelWithInfo
                  htmlFor="prod-notes"
                  label={t.common.notes}
                  infoKey="notes"
                  openInfoKey={activePopover?.key ?? null}
                  onToggleInfo={toggleInfo}
                />
                <textarea
                  id="prod-notes"
                  className="textarea"
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </div>
            </div>
          )}

          {showSizes && (
            <div className="nested-tile form-grid" style={{ gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="field-label">{t.products.sizesHeading}</span>
                <span className="caption tabular">{sizes.length}</span>
              </div>

              {sizes.length === 0 ? (
                <p className="caption" style={{ margin: 0 }}>
                  {t.products.noSizesYet}
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {sizes.map((s, idx) => (
                    <div
                      key={s.id || `${s.label}-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        background: 'var(--surface-white)',
                        padding: '8px 12px',
                        borderRadius: 12,
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 13 }}>{s.label}</strong>
                        {s.sku && (
                          <span className="caption">
                            <bdi dir="ltr">{s.sku}</bdi>
                          </span>
                        )}
                        {s.sell_price && (
                          <span className="caption tabular">
                            {formatMoney(Number(s.sell_price), form.price_currency)}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn-trash-subtle"
                        aria-label={t.common.delete}
                        onClick={() => {
                          if (s.id) {
                            setDeleteSizeError(null);
                            setDeleteSizeTarget({ id: s.id, label: s.label });
                          } else {
                            setSizes((prev) => prev.filter((_, i) => i !== idx));
                          }
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
                  gap: 8,
                  alignItems: 'center',
                }}
              >
                <input
                  type="text"
                  className="input"
                  placeholder={t.products.sizeLabel}
                  value={newSizeLabel}
                  onChange={(e) => setNewSizeLabel(e.target.value)}
                />
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  className="input tabular"
                  placeholder={t.products.sellPrice}
                  value={newSizeSell}
                  onChange={(e) => setNewSizeSell(e.target.value)}
                />
                {showCost && (
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    className="input tabular"
                    placeholder={t.products.costPrice}
                    value={newSizeCost}
                    onChange={(e) => setNewSizeCost(e.target.value)}
                  />
                )}
                <input
                  type="text"
                  dir="ltr"
                  className="input"
                  placeholder={t.products.sku}
                  value={newSizeSku}
                  onChange={(e) => setNewSizeSku(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!newSizeLabel.trim()}
                  onClick={() => void handleAddSizeRow()}
                >
                  <Plus size={14} />
                  {t.products.addSize}
                </button>
              </div>
            </div>
          )}

          {editing && (
            <div className="switch-row">
              <FieldLabelWithInfo
                label={t.products.activeProduct}
                infoKey="is_active"
                openInfoKey={activePopover?.key ?? null}
                onToggleInfo={toggleInfo}
              />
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

      <SideInfoPopover active={activePopover} onClose={closePopover} />

      <DeleteRecordModal
        open={Boolean(deleteSizeTarget)}
        onClose={() => {
          setDeleteSizeTarget(null);
          setDeleteSizeError(null);
        }}
        title={t.products.deleteSizeTitle}
        body={t.products.deleteSizeBody}
        recordLabel={deleteSizeTarget?.label || ''}
        deleting={deletingSize}
        errorMessage={deleteSizeError}
        onConfirm={() => void handleConfirmDeleteSize()}
      />
    </>
  );
}

export function ProductsPage() {
  const { role, pageSettings } = useAuth();
  const { t, lang, localizedName } = useLanguage();
  const { showToast } = useToast();
  const perms = getPermissions(role);
  const canEdit = perms.canManageProducts;
  const canImport = perms.canImport;

  const prodSettings = pageSettings.products || {};
  const showCost = prodSettings.show_cost !== false;
  const showSizes = prodSettings.show_sizes !== false;

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [sizes, setSizes] = useState<ProductSize[]>([]);
  const [activeFilter, setActiveFilter] = useState<'active' | 'all'>('active');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const [catSheetOpen, setCatSheetOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [catNameAr, setCatNameAr] = useState('');
  const [catParentId, setCatParentId] = useState('');
  const [catSaving, setCatSaving] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'product' | 'category';
    id: string;
    label: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const loadMeta = useCallback(async () => {
    try {
      const sb = requireSupabase();
      const [catRes, sizeRes] = await Promise.all([
        sb.from('categories').select('*').order('sort_order', { ascending: true }),
        sb.from('product_sizes').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
      ]);
      if (!catRes.error) setCategories((catRes.data as Category[]) || []);
      if (!sizeRes.error) setSizes((sizeRes.data as ProductSize[]) || []);
    } catch {
      // Handled in main fetch if connectivity fails
    }
  }, []);

  const fetchProducts = useCallback(
    async (offset: number, append: boolean, queryText: string, filterMode: 'active' | 'all') => {
      const seq = ++seqRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const sb = requireSupabase();
        let query = sb
          .from('tools')
          .select('*')
          .order('name', { ascending: true })
          .range(offset, offset + PAGE_SIZE - 1);

        if (filterMode === 'active') {
          query = query.eq('is_active', true);
        }

        const q = queryText.trim();
        if (q) {
          const pattern = `%${q}%`;
          query = query.or(
            `name.ilike.${pattern},name_ar.ilike.${pattern},sku.ilike.${pattern},brand.ilike.${pattern}`
          );
        }

        const { data, error: err } = await query;
        if (seq !== seqRef.current) return;
        if (err) throw err;

        const rows = (data as Product[]) || [];
        setHasMore(rows.length === PAGE_SIZE);
        setProducts((prev) => (append ? [...prev, ...rows] : rows));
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
    []
  );

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchProducts(0, false, search, activeFilter);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [search, activeFilter, fetchProducts]);

  const categoryById = useMemo(() => {
    const map: Record<string, Category> = {};
    for (const c of categories) map[c.id] = c;
    return map;
  }, [categories]);

  const sizesCountByProduct = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of sizes) {
      map[s.tool_id] = (map[s.tool_id] || 0) + 1;
    }
    return map;
  }, [sizes]);

  const handleExportExcel = async () => {
    if (products.length === 0) {
      showToast(t.common.noDataToExport, 'info');
      return;
    }
    await exportToXlsx(
      'joher-products',
      t.products.title,
      [
        { header: 'SKU', key: 'sku', width: 16, getValue: (r) => r.sku },
        { header: 'Name (EN)', key: 'name', width: 28, getValue: (r) => r.name },
        { header: 'Name (AR)', key: 'name_ar', width: 28, getValue: (r) => r.name_ar },
        { header: 'Brand', key: 'brand', width: 18, getValue: (r) => r.brand },
        { header: 'Category', key: 'category', width: 20, getValue: (r) => r.category },
        { header: 'Unit', key: 'unit', width: 10, getValue: (r) => r.unit },
        { header: 'Currency', key: 'currency', width: 10, getValue: (r) => r.currency },
        ...(showCost
          ? [{ header: 'Cost Price', key: 'cost_price', width: 14, getValue: (r: { cost_price?: number | string }) => r.cost_price ?? '' }]
          : []),
        { header: 'Sell Price', key: 'sell_price', width: 14, getValue: (r) => r.sell_price },
        { header: 'Active', key: 'is_active', width: 10, getValue: (r) => r.is_active },
      ],
      products.map((p) => {
        const cat = p.category_id ? categoryById[p.category_id] : null;
        return {
          sku: p.sku || '',
          name: p.name,
          name_ar: p.name_ar || '',
          brand: p.brand || '',
          category: cat ? localizedName(cat) : '',
          unit: p.unit || '',
          currency: normalizeCurrency(p.price_currency),
          ...(showCost ? { cost_price: p.cost_price ?? '' } : {}),
          sell_price: p.sell_price,
          is_active: p.is_active ? 'Yes' : 'No',
        };
      })
    );
    showToast(t.common.exportedToast, 'success');
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    setCatSaving(true);
    try {
      const sb = requireSupabase();
      const payload = {
        name: catName.trim(),
        name_ar: catNameAr.trim() || null,
        parent_id: catParentId || null,
        sort_order: editingCat ? editingCat.sort_order : categories.length,
        is_active: true,
      };
      if (editingCat) {
        const { error: err } = await sb.from('categories').update(payload).eq('id', editingCat.id);
        if (err) throw err;
      } else {
        const { error: err } = await sb.from('categories').insert(payload);
        if (err) throw err;
      }
      setEditingCat(null);
      setCatName('');
      setCatNameAr('');
      setCatParentId('');
      await loadMeta();
      showToast(t.common.saved, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setCatSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const sb = requireSupabase();
      const { error: err } = await sb.rpc('delete_record', {
        p_kind: deleteTarget.kind,
        p_id: deleteTarget.id,
      });
      if (err) throw err;
      const wasCat = deleteTarget.kind === 'category';
      setDeleteTarget(null);
      showToast(t.common.deleted, 'success');
      await loadMeta();
      if (!wasCat) {
        await fetchProducts(0, false, search, activeFilter);
      }
    } catch (err) {
      setDeleteError(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const topLevelCategories = categories.filter((c) => !c.parent_id);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <h1 className="page-title">{t.products.title}</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <PageSettingsButton page="products" />
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleExportExcel()}>
            <Download size={15} />
            {t.common.exportExcel}
          </button>
          {canImport && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setImportOpen(true)}>
              <Upload size={15} />
              {t.common.importExcel}
            </button>
          )}
          {canEdit && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setEditingCat(null);
                  setCatName('');
                  setCatNameAr('');
                  setCatParentId('');
                  setCatSheetOpen(true);
                }}
              >
                <FolderTree size={15} />
                {t.products.categoriesBtn}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setEditing(null);
                  setSheetOpen(true);
                }}
              >
                <Plus size={18} />
                {t.products.addProduct}
              </button>
            </>
          )}
        </div>
      </div>

      <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <div className="search-box">
            <Search size={18} className="search-box-icon" />
            <input
              type="search"
              className="input"
              placeholder={t.products.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t.products.searchPlaceholder}
            />
          </div>

          <SlidingSegmented activeKey={activeFilter} role="group" aria-label={t.common.status}>
            <button
              type="button"
              className={`segmented-btn ${activeFilter === 'active' ? 'is-active' : ''}`}
              onClick={() => setActiveFilter('active')}
            >
              {t.common.active}
            </button>
            <button
              type="button"
              className={`segmented-btn ${activeFilter === 'all' ? 'is-active' : ''}`}
              onClick={() => setActiveFilter('all')}
            >
              {t.sales.statusAll}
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
              onClick={() => void fetchProducts(0, false, search, activeFilter)}
            >
              {t.common.retry}
            </button>
          </div>
        )}

        {!loading && !error && products.length === 0 && (
          <div className="state-box">
            <div className="state-icon">
              <Package size={22} />
            </div>
            <p style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>
              {search.trim() ? t.common.noResults : t.products.emptyTitle}
            </p>
            {!search.trim() && canEdit && (
              <>
                <p className="caption">{t.products.emptyBody}</p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setEditing(null);
                    setSheetOpen(true);
                  }}
                >
                  <Plus size={16} />
                  {t.products.addProduct}
                </button>
              </>
            )}
          </div>
        )}

        {!loading && !error && products.length > 0 && (
          <>
            <div className="mobile-cards-list">
              {products.map((item, idx) => {
                const cat = item.category_id ? categoryById[item.category_id] : null;
                const priceCurr = normalizeCurrency(item.price_currency);
                const sizeCount = sizesCountByProduct[item.id] || 0;
                return (
                  <MotionDiv
                    key={item.id}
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
                      <strong style={{ fontSize: 15 }}>{localizedName(item)}</strong>
                      {!item.is_active && (
                        <span className="status-badge status-void">{t.common.inactive}</span>
                      )}
                    </div>
                    <div className="caption">
                      {[
                        item.sku ? <bdi key="sku" dir="ltr">{item.sku}</bdi> : null,
                        cat ? localizedName(cat) : null,
                        item.brand,
                        showSizes && sizeCount > 0 ? `${sizeCount} ${t.products.sizesHeading}` : null,
                      ]
                        .filter(Boolean)
                        .map((part, pIdx) => (
                          <span key={pIdx}>
                            {pIdx > 0 ? ' · ' : ''}
                            {part}
                          </span>
                        ))}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <div className="tabular">
                        <strong style={{ fontSize: 15 }}>
                          {formatMoney(item.sell_price, priceCurr, lang)}
                        </strong>
                        <span className="caption"> / {item.unit}</span>
                      </div>
                      {canEdit && (
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setEditing(item);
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
                              setDeleteTarget({
                                kind: 'product',
                                id: item.id,
                                label: localizedName(item),
                              });
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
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
                    <th>{t.products.sku}</th>
                    <th>{t.products.title}</th>
                    <th>{t.products.category}</th>
                    <th>{t.products.unit}</th>
                    {showCost && <th className="text-end">{t.products.costPrice}</th>}
                    <th className="text-end">{t.products.sellPrice}</th>
                    <th>{t.common.status}</th>
                    {canEdit && <th className="text-end">{t.common.actions}</th>}
                  </tr>
                </thead>
                <tbody>
                  {products.map((item) => {
                    const cat = item.category_id ? categoryById[item.category_id] : null;
                    const priceCurr = normalizeCurrency(item.price_currency);
                    const sizeCount = sizesCountByProduct[item.id] || 0;
                    return (
                      <tr key={item.id}>
                        <td className="caption">
                          {item.sku ? <bdi dir="ltr">{item.sku}</bdi> : '—'}
                        </td>
                        <td>
                          <div style={{ fontWeight: 700 }}>{localizedName(item)}</div>
                          <div className="caption">
                            {[item.brand, showSizes && sizeCount > 0 ? `${sizeCount} ${t.products.sizesHeading}` : '']
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </td>
                        <td>{cat ? localizedName(cat) : '—'}</td>
                        <td>{item.unit}</td>
                        {showCost && (
                          <td className="text-end tabular">
                            {item.cost_price !== null
                              ? formatMoney(item.cost_price, priceCurr, lang)
                              : '—'}
                          </td>
                        )}
                        <td className="text-end tabular" style={{ fontWeight: 700 }}>
                          {formatMoney(item.sell_price, priceCurr, lang)}
                        </td>
                        <td>
                          <span
                            className={`status-badge ${item.is_active ? 'status-paid' : 'status-void'}`}
                          >
                            {item.is_active ? t.common.active : t.common.inactive}
                          </span>
                        </td>
                        {canEdit && (
                          <td className="text-end">
                            <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setEditing(item);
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
                                  setDeleteTarget({
                                    kind: 'product',
                                    id: item.id,
                                    label: localizedName(item),
                                  });
                                }}
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {hasMore && (
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={loadingMore}
                  onClick={() => void fetchProducts(products.length, true, search, activeFilter)}
                >
                  {loadingMore ? t.common.loading : t.common.loadMore}
                </button>
              </div>
            )}
          </>
        )}
      </MotionSection>

      <ProductFormSheet
        open={sheetOpen}
        editing={editing}
        categories={categories}
        existingSizes={sizes}
        onClose={() => setSheetOpen(false)}
        onSaved={async () => {
          await loadMeta();
          await fetchProducts(0, false, search, activeFilter);
        }}
      />

      <ModalSheet
        open={catSheetOpen}
        title={t.products.categoriesTitle}
        onClose={() => setCatSheetOpen(false)}
        wide
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <form onSubmit={handleSaveCategory} className="nested-tile form-grid" style={{ gap: 10 }}>
            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="cat-name">
                  {t.products.name} *
                </label>
                <input
                  id="cat-name"
                  type="text"
                  className="input"
                  dir="ltr"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="cat-name-ar">
                  {t.products.nameAr}
                </label>
                <input
                  id="cat-name-ar"
                  type="text"
                  className="input"
                  dir="rtl"
                  value={catNameAr}
                  onChange={(e) => setCatNameAr(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="cat-parent">
                {t.products.parentCategory}
              </label>
              <select
                id="cat-parent"
                className="select"
                value={catParentId}
                onChange={(e) => setCatParentId(e.target.value)}
              >
                <option value="">{t.products.noParentCategory}</option>
                {topLevelCategories
                  .filter((c) => !editingCat || c.id !== editingCat.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {localizedName(c)}
                    </option>
                  ))}
              </select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              {editingCat && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setEditingCat(null);
                    setCatName('');
                    setCatNameAr('');
                    setCatParentId('');
                  }}
                >
                  {t.common.cancel}
                </button>
              )}
              <button type="submit" className="btn btn-primary btn-sm" disabled={catSaving}>
                <Plus size={14} />
                {editingCat ? t.common.save : t.products.addCategory}
              </button>
            </div>
          </form>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {topLevelCategories.map((parent) => {
              const children = categories.filter((c) => c.parent_id === parent.id);
              return (
                <div key={parent.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div
                    className="nested-tile"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 14px',
                    }}
                  >
                    <strong>{localizedName(parent)}</strong>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setEditingCat(parent);
                          setCatName(parent.name);
                          setCatNameAr(parent.name_ar || '');
                          setCatParentId('');
                        }}
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn-trash-subtle"
                        onClick={() => {
                          setDeleteError(null);
                          setDeleteTarget({
                            kind: 'category',
                            id: parent.id,
                            label: localizedName(parent),
                          });
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  {children.map((child) => (
                    <div
                      key={child.id}
                      style={{
                        marginInlineStart: 18,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 12px',
                        borderRadius: 12,
                        background: 'var(--surface-white)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <span style={{ fontSize: 13.5 }}>{localizedName(child)}</span>
                      <div style={{ display: 'inline-flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setEditingCat(child);
                            setCatName(child.name);
                            setCatNameAr(child.name_ar || '');
                            setCatParentId(child.parent_id || '');
                          }}
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn-trash-subtle"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget({
                              kind: 'category',
                              id: child.id,
                              label: localizedName(child),
                            });
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </ModalSheet>

      <ExcelImportModal
        open={importOpen}
        kind="products"
        onClose={() => setImportOpen(false)}
        onImported={() => {
          void loadMeta();
          void fetchProducts(0, false, search, activeFilter);
        }}
      />

      <DeleteRecordModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteError(null);
        }}
        title={
          deleteTarget?.kind === 'category'
            ? t.products.deleteCategoryTitle
            : t.products.deleteTitle
        }
        body={
          deleteTarget?.kind === 'category'
            ? t.products.deleteCategoryBody
            : t.products.deleteBody
        }
        recordLabel={deleteTarget?.label || ''}
        deleting={deleting}
        errorMessage={deleteError}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
