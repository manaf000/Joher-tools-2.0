import React, { useEffect, useState } from 'react';
import { Settings as SettingsIcon } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { extractErrorMessage } from '../lib/format';
import type { PageSettingsKey, PaymentMethod, SaleType, VatMode } from '../types/database';
import { ModalSheet } from './ModalSheet';

export function PageSettingsButton({ page }: { page: PageSettingsKey }) {
  const { pageSettings, refreshPageSettings } = useAuth();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [draft, setDraft] = useState<Record<string, unknown>>({});

  useEffect(() => {
    if (open) {
      setDraft({ ...(pageSettings[page] as Record<string, unknown>) });
    }
  }, [open, page, pageSettings]);

  const pageLabelMap: Record<PageSettingsKey, string> = {
    products: t.nav.products,
    customers: t.nav.customers,
    quotes: t.sales.tabQuotes,
    orders: t.sales.tabOrders,
    invoices: t.nav.invoices,
    payments: t.nav.payments,
    expenses: t.nav.expenses,
    reports: t.nav.reports,
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('set_page_settings', {
        p_page: page,
        p_settings: draft,
      });
      if (error) throw error;
      await refreshPageSettings();
      showToast(t.common.saved, 'success');
      setOpen(false);
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="icon-circle-btn no-print"
        aria-label={`${pageLabelMap[page]} ${t.pageSettings.titleSuffix}`}
        title={t.pageSettings.buttonLabel}
        onClick={() => setOpen(true)}
      >
        <SettingsIcon size={18} />
      </button>

      <ModalSheet
        open={open}
        title={`${pageLabelMap[page]} ${t.pageSettings.titleSuffix}`}
        onClose={() => setOpen(false)}
      >
        <form onSubmit={handleSave} className="form-grid">
          {page === 'products' && (
            <>
              <div className="switch-row">
                <span className="field-label">{t.pageSettings.showCost}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.show_cost !== false}
                  className={`switch-btn ${draft.show_cost !== false ? 'is-on' : ''}`}
                  onClick={() => setDraft((d) => ({ ...d, show_cost: d.show_cost === false }))}
                >
                  <span className="switch-knob" />
                </button>
              </div>
              <div className="switch-row">
                <span className="field-label">{t.pageSettings.showSizes}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.show_sizes !== false}
                  className={`switch-btn ${draft.show_sizes !== false ? 'is-on' : ''}`}
                  onClick={() => setDraft((d) => ({ ...d, show_sizes: d.show_sizes === false }))}
                >
                  <span className="switch-knob" />
                </button>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="ps-default-unit">
                  {t.pageSettings.defaultUnit}
                </label>
                <input
                  id="ps-default-unit"
                  type="text"
                  className="input"
                  value={String(draft.default_unit || 'pcs')}
                  onChange={(e) => setDraft((d) => ({ ...d, default_unit: e.target.value }))}
                />
              </div>
            </>
          )}

          {page === 'customers' && (
            <div className="switch-row">
              <span className="field-label">{t.pageSettings.showCreditLimit}</span>
              <button
                type="button"
                role="switch"
                aria-checked={draft.show_credit_limit !== false}
                className={`switch-btn ${draft.show_credit_limit !== false ? 'is-on' : ''}`}
                onClick={() =>
                  setDraft((d) => ({ ...d, show_credit_limit: d.show_credit_limit === false }))
                }
              >
                <span className="switch-knob" />
              </button>
            </div>
          )}

          {(page === 'quotes' || page === 'orders' || page === 'invoices') && (
            <>
              <div className="field">
                <label className="field-label" htmlFor="ps-vat-mode">
                  {t.pageSettings.defaultVatMode}
                </label>
                <select
                  id="ps-vat-mode"
                  className="select"
                  value={(draft.default_vat_mode as VatMode) || 'none'}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, default_vat_mode: e.target.value as VatMode }))
                  }
                >
                  <option value="none">{t.vatModes.none}</option>
                  <option value="exclusive">{t.vatModes.exclusive}</option>
                  <option value="inclusive">{t.vatModes.inclusive}</option>
                </select>
              </div>

              <div className="switch-row">
                <span className="field-label">{t.pageSettings.showUrgency}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.show_urgency !== false}
                  className={`switch-btn ${draft.show_urgency !== false ? 'is-on' : ''}`}
                  onClick={() => setDraft((d) => ({ ...d, show_urgency: d.show_urgency === false }))}
                >
                  <span className="switch-knob" />
                </button>
              </div>
            </>
          )}

          {page === 'quotes' && (
            <div className="field">
              <label className="field-label" htmlFor="ps-valid-days">
                {t.pageSettings.validDays}
              </label>
              <input
                id="ps-valid-days"
                type="number"
                min="1"
                className="input tabular-nums"
                value={Number(draft.valid_days ?? 14)}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, valid_days: Math.max(1, Number(e.target.value || 14)) }))
                }
              />
            </div>
          )}

          {page === 'invoices' && (
            <>
              <div className="field">
                <label className="field-label" htmlFor="ps-sale-type">
                  {t.pageSettings.defaultSaleType}
                </label>
                <select
                  id="ps-sale-type"
                  className="select"
                  value={(draft.default_sale_type as SaleType) || 'credit'}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, default_sale_type: e.target.value as SaleType }))
                  }
                >
                  <option value="credit">{t.sales.kindCredit}</option>
                  <option value="direct">{t.sales.kindDirect}</option>
                </select>
              </div>
              <div className="field">
                <label className="field-label" htmlFor="ps-footer-en">
                  {t.pageSettings.footerEn}
                </label>
                <textarea
                  id="ps-footer-en"
                  className="textarea"
                  value={String(draft.footer_en || '')}
                  onChange={(e) => setDraft((d) => ({ ...d, footer_en: e.target.value }))}
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="ps-footer-ar">
                  {t.pageSettings.footerAr}
                </label>
                <textarea
                  id="ps-footer-ar"
                  className="textarea"
                  dir="rtl"
                  value={String(draft.footer_ar || '')}
                  onChange={(e) => setDraft((d) => ({ ...d, footer_ar: e.target.value }))}
                />
              </div>
            </>
          )}

          {page === 'payments' && (
            <div className="field">
              <label className="field-label" htmlFor="ps-pay-method">
                {t.pageSettings.defaultMethod}
              </label>
              <select
                id="ps-pay-method"
                className="select"
                value={(draft.default_method as PaymentMethod) || 'bank_transfer'}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, default_method: e.target.value as PaymentMethod }))
                }
              >
                <option value="bank_transfer">{t.paymentMethods.bank_transfer}</option>
                <option value="cash">{t.paymentMethods.cash}</option>
                <option value="cheque">{t.paymentMethods.cheque}</option>
                <option value="card">{t.paymentMethods.card}</option>
                <option value="other">{t.paymentMethods.other}</option>
              </select>
            </div>
          )}

          {(page === 'expenses' || page === 'reports') && (
            <div className="field">
              <label className="field-label" htmlFor="ps-period">
                {t.pageSettings.defaultPeriod}
              </label>
              <select
                id="ps-period"
                className="select"
                value={String(draft.default_period || 'month')}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    default_period: e.target.value as 'today' | 'week' | 'month',
                  }))
                }
              >
                <option value="today">{t.dashboard.filterToday}</option>
                <option value="week">{t.dashboard.filterWeek}</option>
                <option value="month">{t.dashboard.filterMonth}</option>
              </select>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>
              {t.common.cancel}
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? t.common.saving : t.common.save}
            </button>
          </div>
        </form>
      </ModalSheet>
    </>
  );
}
