import React, { useCallback, useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { extractErrorMessage, formatTimestamp } from '../lib/format';
import { getPermissions } from '../lib/permissions';
import type { AppLanguage, AuditLog, RoleRow, UserRole } from '../types/database';
import { MotionSection } from '../components/MotionCard';

const COMMON_TIMEZONES = [
  'Asia/Aden',
  'Asia/Riyadh',
  'Asia/Dubai',
  'Asia/Muscat',
  'Asia/Qatar',
  'Asia/Kuwait',
  'Asia/Bahrain',
  'Europe/London',
];

function shortId(id: string | null | undefined): string {
  if (!id) return 'System';
  return `${id.slice(0, 8)}…`;
}

export function SettingsPage() {
  const {
    role,
    settings,
    currencyRates,
    timezone,
    refreshSettings,
    refreshCurrencyRates,
  } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const isOwner = getPermissions(role).canManageSettings;

  // Business fields
  const [businessName, setBusinessName] = useState('');
  const [businessNameAr, setBusinessNameAr] = useState('');
  const [legalName, setLegalName] = useState('');
  const [address, setAddress] = useState('');
  const [addressAr, setAddressAr] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [taxNumber, setTaxNumber] = useState('');

  // VAT, terms, language
  const [vatRate, setVatRate] = useState('0');
  const [tzInput, setTzInput] = useState('Asia/Aden');
  const [invoicePrefix, setInvoicePrefix] = useState('INV-');
  const [paymentTermsDays, setPaymentTermsDays] = useState('30');
  const [monthlyTarget, setMonthlyTarget] = useState('0');
  const [defaultLanguage, setDefaultLanguage] = useState<AppLanguage>('en');
  const [bankDetails, setBankDetails] = useState('');
  const [invoiceFooter, setInvoiceFooter] = useState('');
  const [saving, setSaving] = useState(false);

  // Currency rates (never pre-fill or guess null rates)
  const [usdRateInput, setUsdRateInput] = useState('');
  const [sarRateInput, setSarRateInput] = useState('');
  const [savingRate, setSavingRate] = useState<'USD' | 'SAR' | null>(null);

  // Team & Audit
  const [team, setTeam] = useState<RoleRow[]>([]);
  const [teamEdits, setTeamEdits] = useState<Record<string, { full_name: string; role: UserRole }>>(
    {}
  );
  const [savingMemberId, setSavingMemberId] = useState<string | null>(null);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);

  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  useEffect(() => {
    if (!settings) return;
    setBusinessName(settings.business_name || '');
    setBusinessNameAr(settings.business_name_ar || '');
    setLegalName(settings.legal_name || '');
    setAddress(settings.address || '');
    setAddressAr(settings.address_ar || '');
    setPhone(settings.phone || '');
    setEmail(settings.email || '');
    setTaxNumber(settings.tax_number || '');
    setVatRate(String(settings.vat_rate ?? 0));
    setTzInput(settings.timezone || 'Asia/Aden');
    setInvoicePrefix(settings.invoice_prefix || '');
    setPaymentTermsDays(String(settings.payment_terms_days ?? 30));
    setMonthlyTarget(String(settings.monthly_sales_target ?? 0));
    setDefaultLanguage(settings.default_language === 'ar' ? 'ar' : 'en');
    setBankDetails(settings.bank_details || '');
    setInvoiceFooter(settings.invoice_footer || '');
  }, [settings]);

  useEffect(() => {
    setUsdRateInput(currencyRates.USD !== null ? String(currencyRates.USD) : '');
    setSarRateInput(currencyRates.SAR !== null ? String(currencyRates.SAR) : '');
  }, [currencyRates.USD, currencyRates.SAR]);

  const loadOwnerExtras = useCallback(async () => {
    if (!isOwner) return;
    setTeamLoading(true);
    setAuditLoading(true);
    setTeamError(null);
    setAuditError(null);
    try {
      const sb = requireSupabase();
      const [teamRes, auditRes] = await Promise.all([
        sb.from('user_roles').select('*').order('created_at', { ascending: true }),
        sb.from('audit_log').select('*').order('changed_at', { ascending: false }).limit(100),
      ]);

      if (teamRes.error) {
        setTeamError(extractErrorMessage(teamRes.error));
      } else {
        const rows = (teamRes.data as RoleRow[]) || [];
        setTeam(rows);
        const edits: Record<string, { full_name: string; role: UserRole }> = {};
        for (const r of rows) {
          edits[r.user_id] = { full_name: r.full_name || '', role: r.role };
        }
        setTeamEdits(edits);
      }

      if (auditRes.error) {
        setAuditError(extractErrorMessage(auditRes.error));
      } else {
        setAuditLogs((auditRes.data as AuditLog[]) || []);
      }
    } catch (err) {
      const msg = extractErrorMessage(err);
      setTeamError(msg);
      setAuditError(msg);
    } finally {
      setTeamLoading(false);
      setAuditLoading(false);
    }
  }, [isOwner]);

  useEffect(() => {
    void loadOwnerExtras();
  }, [loadOwnerExtras]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;

    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb
        .from('settings')
        .update({
          business_name: businessName.trim() || t.appName,
          business_name_ar: businessNameAr.trim() || null,
          legal_name: legalName.trim() || null,
          address: address.trim() || null,
          address_ar: addressAr.trim() || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
          tax_number: taxNumber.trim() || null,
          vat_rate: Number(vatRate || 0),
          timezone: tzInput.trim() || 'Asia/Aden',
          invoice_prefix: invoicePrefix.trim(),
          payment_terms_days: Number(paymentTermsDays || 30),
          monthly_sales_target: Number(monthlyTarget || 0),
          default_language: defaultLanguage,
          bank_details: bankDetails.trim() || null,
          invoice_footer: invoiceFooter.trim() || null,
        })
        .eq('id', 1);
      if (error) throw error;
      await refreshSettings();
      showToast(t.common.saved, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRate = async (code: 'USD' | 'SAR') => {
    const raw = (code === 'USD' ? usdRateInput : sarRateInput).trim();
    const parsed = raw === '' ? null : Number(raw);
    if (parsed !== null && (!Number.isFinite(parsed) || parsed <= 0)) {
      showToast(t.sales.errValidRate, 'error');
      return;
    }

    setSavingRate(code);
    try {
      const sb = requireSupabase();
      const { error } = await sb.rpc('set_currency_rate', {
        p_currency: code,
        p_rate: parsed,
      });
      if (error) throw error;
      await refreshCurrencyRates();
      showToast(t.common.saved, 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSavingRate(null);
    }
  };

  const handleSaveMember = async (userId: string) => {
    const edit = teamEdits[userId];
    if (!edit || !isOwner) return;
    setSavingMemberId(userId);
    try {
      const sb = requireSupabase();
      const { error } = await sb
        .from('user_roles')
        .update({
          full_name: edit.full_name.trim() || null,
          role: edit.role,
        })
        .eq('user_id', userId);
      if (error) throw error;
      showToast(t.common.saved, 'success');
      await loadOwnerExtras();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSavingMemberId(null);
    }
  };

  const describeAuditRow = (row: AuditLog): string => {
    const actor = shortId(row.changed_by);
    const target = row.row_id ? `(${shortId(row.row_id)})` : '';
    return `${actor} · ${row.action} ${row.table_name} ${target} · ${formatTimestamp(row.changed_at, timezone, lang)}`;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <h1 className="page-title">{t.settings.title}</h1>
      </div>

      {!isOwner && (
        <div className="alert-banner alert-info" role="status">
          {t.settings.readOnlyNotice}
        </div>
      )}

      <MotionSection className="glass-card" delay={0}>
        <h2 className="card-title" style={{ marginBlockEnd: 14 }}>
          {t.settings.currencyRatesSection}
        </h2>
        <p className="caption" style={{ fontSize: 13, margin: '0 0 14px' }}>
          {t.settings.currencyRatesNote}
        </p>

        <div className="form-grid form-grid-2">
          {(['USD', 'SAR'] as const).map((code) => {
            const currentVal = currencyRates[code];
            const inputVal = code === 'USD' ? usdRateInput : sarRateInput;
            const setInputVal = code === 'USD' ? setUsdRateInput : setSarRateInput;
            const label = code === 'USD' ? t.settings.rateUsdLabel : t.settings.rateSarLabel;
            return (
              <div
                key={code}
                className="nested-tile"
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className="field-label">{label}</span>
                  {currentVal === null && (
                    <span className="status-badge status-partial">{t.common.notSet}</span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    className="input tabular"
                    placeholder={t.common.notSet}
                    value={inputVal}
                    onChange={(e) => setInputVal(e.target.value)}
                    disabled={!isOwner}
                    aria-label={`${label} YER`}
                  />
                  <span style={{ fontWeight: 700, fontSize: 13, flexShrink: 0 }}>YER</span>
                  {isOwner && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={savingRate === code}
                      onClick={() => void handleSaveRate(code)}
                    >
                      {savingRate === code ? t.common.saving : t.settings.saveRate}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </MotionSection>

      <MotionSection className="glass-card" delay={0.04}>
        <form onSubmit={handleSaveSettings} className="form-grid" style={{ gap: 20 }}>
          <div>
            <h2 className="card-title" style={{ marginBlockEnd: 14 }}>
              {t.settings.businessSection}
            </h2>
            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="set-biz-name">
                  {t.settings.businessName}
                </label>
                <input
                  id="set-biz-name"
                  type="text"
                  className="input"
                  dir="ltr"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  disabled={!isOwner}
                  required
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-biz-name-ar">
                  {t.settings.businessNameAr}
                </label>
                <input
                  id="set-biz-name-ar"
                  type="text"
                  className="input"
                  dir="rtl"
                  value={businessNameAr}
                  onChange={(e) => setBusinessNameAr(e.target.value)}
                  disabled={!isOwner}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-legal-name">
                  {t.settings.legalName}
                </label>
                <input
                  id="set-legal-name"
                  type="text"
                  className="input"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  disabled={!isOwner}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-phone">
                  {t.settings.phone}
                </label>
                <input
                  id="set-phone"
                  type="text"
                  className="input tabular"
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  disabled={!isOwner}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-email">
                  {t.settings.email}
                </label>
                <input
                  id="set-email"
                  type="email"
                  className="input"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={!isOwner}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-trn">
                  {t.settings.taxNumber}
                </label>
                <input
                  id="set-trn"
                  type="text"
                  className="input tabular"
                  dir="ltr"
                  value={taxNumber}
                  onChange={(e) => setTaxNumber(e.target.value)}
                  disabled={!isOwner}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-address">
                  {t.settings.address}
                </label>
                <input
                  id="set-address"
                  type="text"
                  className="input"
                  dir="ltr"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  disabled={!isOwner}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-address-ar">
                  {t.settings.addressAr}
                </label>
                <input
                  id="set-address-ar"
                  type="text"
                  className="input"
                  dir="rtl"
                  value={addressAr}
                  onChange={(e) => setAddressAr(e.target.value)}
                  disabled={!isOwner}
                />
              </div>
            </div>
          </div>

          <div>
            <h2 className="card-title" style={{ marginBlockEnd: 14 }}>
              {t.settings.termsVatSection}
            </h2>
            <div className="form-grid form-grid-2">
              <div className="field">
                <label className="field-label" htmlFor="set-currency">
                  {t.settings.baseCurrency}
                </label>
                <input
                  id="set-currency"
                  type="text"
                  className="input tabular"
                  dir="ltr"
                  value={settings?.currency || 'YER'}
                  disabled
                  readOnly
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-default-lang">
                  {t.settings.defaultLanguage}
                </label>
                <select
                  id="set-default-lang"
                  className="select"
                  value={defaultLanguage}
                  onChange={(e) => setDefaultLanguage(e.target.value === 'ar' ? 'ar' : 'en')}
                  disabled={!isOwner}
                >
                  <option value="en">English (EN)</option>
                  <option value="ar">العربية (AR)</option>
                </select>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-vat">
                  {t.settings.vatRate}
                </label>
                <input
                  id="set-vat"
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  className="input tabular"
                  value={vatRate}
                  onChange={(e) => setVatRate(e.target.value)}
                  disabled={!isOwner}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-tz">
                  {t.settings.timezone}
                </label>
                <input
                  id="set-tz"
                  type="text"
                  list="common-timezones"
                  dir="ltr"
                  className="input"
                  value={tzInput}
                  onChange={(e) => setTzInput(e.target.value)}
                  disabled={!isOwner}
                  required
                />
                <datalist id="common-timezones">
                  {COMMON_TIMEZONES.map((z) => (
                    <option key={z} value={z} />
                  ))}
                </datalist>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-prefix">
                  {t.settings.invoicePrefix}
                </label>
                <input
                  id="set-prefix"
                  type="text"
                  dir="ltr"
                  className="input"
                  value={invoicePrefix}
                  onChange={(e) => setInvoicePrefix(e.target.value)}
                  disabled={!isOwner}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-terms">
                  {t.settings.paymentTermsDays}
                </label>
                <input
                  id="set-terms"
                  type="number"
                  min="0"
                  dir="ltr"
                  className="input tabular"
                  value={paymentTermsDays}
                  onChange={(e) => setPaymentTermsDays(e.target.value)}
                  disabled={!isOwner}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-target">
                  {t.settings.monthlySalesTarget}
                </label>
                <input
                  id="set-target"
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  className="input tabular"
                  value={monthlyTarget}
                  onChange={(e) => setMonthlyTarget(e.target.value)}
                  disabled={!isOwner}
                />
              </div>
            </div>

            <div className="form-grid form-grid-2" style={{ marginTop: 14 }}>
              <div className="field">
                <label className="field-label" htmlFor="set-bank">
                  {t.settings.bankDetails}
                </label>
                <textarea
                  id="set-bank"
                  className="textarea"
                  value={bankDetails}
                  onChange={(e) => setBankDetails(e.target.value)}
                  disabled={!isOwner}
                />
              </div>

              <div className="field">
                <label className="field-label" htmlFor="set-footer">
                  {t.settings.invoiceFooter}
                </label>
                <textarea
                  id="set-footer"
                  className="textarea"
                  value={invoiceFooter}
                  onChange={(e) => setInvoiceFooter(e.target.value)}
                  disabled={!isOwner}
                />
              </div>
            </div>
          </div>

          {isOwner && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                <Save size={16} />
                {saving ? t.common.saving : t.settings.saveSettings}
              </button>
            </div>
          )}
        </form>
      </MotionSection>

      {isOwner && (
        <>
          <MotionSection
            className="glass-card"
            style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            delay={0.08}
          >
            <h2 className="card-title">{t.settings.teamSection}</h2>
            <p className="caption" style={{ fontSize: 13, margin: 0 }}>
              {t.settings.teamNote}
            </p>

            {teamLoading ? (
              <div className="skeleton" style={{ height: 64 }} />
            ) : teamError ? (
              <div className="alert-banner alert-error" style={{ justifyContent: 'space-between' }}>
                <span>{teamError}</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void loadOwnerExtras()}
                >
                  {t.common.retry}
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {team.map((member) => {
                  const edit = teamEdits[member.user_id] || {
                    full_name: member.full_name || '',
                    role: member.role,
                  };
                  return (
                    <div
                      key={member.user_id}
                      className="nested-tile"
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                        gap: 10,
                        alignItems: 'end',
                      }}
                    >
                      <div className="field">
                        <span className="caption">
                          <bdi dir="ltr">{shortId(member.user_id)}</bdi>
                        </span>
                        <input
                          type="text"
                          className="input"
                          placeholder={t.settings.fullName}
                          value={edit.full_name}
                          onChange={(e) =>
                            setTeamEdits((prev) => ({
                              ...prev,
                              [member.user_id]: { ...edit, full_name: e.target.value },
                            }))
                          }
                        />
                      </div>

                      <div className="field">
                        <label className="field-label" htmlFor={`role-${member.user_id}`}>
                          {t.settings.role}
                        </label>
                        <select
                          id={`role-${member.user_id}`}
                          className="select"
                          value={edit.role}
                          onChange={(e) =>
                            setTeamEdits((prev) => ({
                              ...prev,
                              [member.user_id]: { ...edit, role: e.target.value as UserRole },
                            }))
                          }
                        >
                          <option value="owner">{t.roles.owner}</option>
                          <option value="manager">{t.roles.manager}</option>
                          <option value="accountant">{t.roles.accountant}</option>
                          <option value="staff">{t.roles.staff}</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={savingMemberId === member.user_id}
                        onClick={() => void handleSaveMember(member.user_id)}
                      >
                        {savingMemberId === member.user_id ? t.common.saving : t.common.save}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </MotionSection>

          <MotionSection
            className="glass-card"
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            delay={0.12}
          >
            <h2 className="card-title">{t.settings.auditSection}</h2>

            {auditLoading ? (
              <div className="skeleton" style={{ height: 84 }} />
            ) : auditError ? (
              <div className="alert-banner alert-error" style={{ justifyContent: 'space-between' }}>
                <span>{auditError}</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void loadOwnerExtras()}
                >
                  {t.common.retry}
                </button>
              </div>
            ) : auditLogs.length === 0 ? (
              <p className="caption" style={{ margin: 0 }}>
                {t.settings.auditEmpty}
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="nested-tile"
                    style={{ padding: '10px 14px', fontSize: 13 }}
                  >
                    {describeAuditRow(log)}
                  </div>
                ))}
              </div>
            )}
          </MotionSection>
        </>
      )}
    </div>
  );
}
