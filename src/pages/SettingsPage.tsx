import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Save } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { extractErrorMessage, formatTimestamp } from '../lib/format';
import { strings } from '../constants/strings.en';
import { getPermissions } from '../lib/permissions';
import { DELETE_PERMISSION_SQL } from '../lib/salesDelete';
import type { AuditLog, RoleRow, UserRole } from '../types/database';
import { MotionSection } from '../components/MotionCard';

const COMMON_TIMEZONES = [
  'Asia/Dubai',
  'Asia/Riyadh',
  'Asia/Aden',
  'Asia/Kolkata',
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

function describeAuditRow(row: AuditLog, tz: string): string {
  const actor = shortId(row.changed_by);
  const target = row.row_id ? `(${shortId(row.row_id)})` : '';
  const verb =
    row.action === 'INSERT'
      ? 'created'
      : row.action === 'UPDATE'
        ? 'updated'
        : row.action === 'DELETE'
          ? 'deleted'
          : row.action.toLowerCase();
  return `${actor} ${verb} ${row.table_name} ${target} on ${formatTimestamp(row.changed_at, tz)}`;
}

export function SettingsPage() {
  const { role, settings, timezone, refreshSettings } = useAuth();
  const { showToast } = useToast();
  const isOwner = getPermissions(role).canManageSettings;

  const [businessName, setBusinessName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [currencyCode, setCurrencyCode] = useState('YER');
  const [vatRate, setVatRate] = useState('5');
  const [tzInput, setTzInput] = useState('Asia/Dubai');
  const [invoicePrefix, setInvoicePrefix] = useState('INV-');
  const [paymentTermsDays, setPaymentTermsDays] = useState('30');
  const [bankDetails, setBankDetails] = useState('');
  const [invoiceFooter, setInvoiceFooter] = useState('');
  const [monthlyTarget, setMonthlyTarget] = useState('0');
  const [saving, setSaving] = useState(false);

  // Team & Audit (owner)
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
    setLegalName(settings.legal_name || '');
    setAddress(settings.address || '');
    setPhone(settings.phone || '');
    setEmail(settings.email || '');
    setTaxNumber(settings.tax_number || '');
    const rawCurrency = settings.currency?.trim().toUpperCase();
    setCurrencyCode(!rawCurrency || rawCurrency === 'AED' ? 'YER' : rawCurrency);
    setVatRate(String(settings.vat_rate ?? 5));
    setTzInput(settings.timezone || 'Asia/Dubai');
    setInvoicePrefix(settings.invoice_prefix || '');
    setPaymentTermsDays(String(settings.payment_terms_days ?? 30));
    setBankDetails(settings.bank_details || '');
    setInvoiceFooter(settings.invoice_footer || '');
    setMonthlyTarget(String(settings.monthly_sales_target ?? 0));
  }, [settings]);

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
    const cleanCurr = currencyCode.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(cleanCurr)) {
      showToast('Currency must be a 3-letter code (e.g. YER).', 'error');
      return;
    }

    setSaving(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb
        .from('settings')
        .update({
          business_name: businessName.trim() || strings.appName,
          legal_name: legalName.trim() || null,
          address: address.trim() || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
          tax_number: taxNumber.trim() || null,
          currency: cleanCurr,
          vat_rate: Number(vatRate || 0),
          timezone: tzInput.trim() || 'Asia/Dubai',
          invoice_prefix: invoicePrefix.trim(),
          payment_terms_days: Number(paymentTermsDays || 30),
          bank_details: bankDetails.trim() || null,
          invoice_footer: invoiceFooter.trim() || null,
          monthly_sales_target: Number(monthlyTarget || 0),
        })
        .eq('id', 1);
      if (error) throw error;
      await refreshSettings();
      showToast('Settings saved', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSaving(false);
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
      showToast('Team member updated', 'success');
      await loadOwnerExtras();
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setSavingMemberId(null);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(strings.settings.sqlSnippet);
      showToast(strings.settings.sqlCopied, 'success');
    } catch {
      showToast('Could not copy to clipboard', 'error');
    }
  };

  const handleCopyDeleteSql = async () => {
    try {
      await navigator.clipboard.writeText(DELETE_PERMISSION_SQL);
      showToast(strings.settings.sqlCopied, 'success');
    } catch {
      showToast('Could not copy to clipboard', 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <h1 className="page-title">{strings.settings.title}</h1>
      </div>

      {!isOwner && (
        <div className="alert-banner alert-info" role="status">
          {strings.settings.readOnlyNotice}
        </div>
      )}

      <MotionSection className="glass-card" delay={0}>
        <h2 className="card-title" style={{ marginBlockEnd: 16 }}>
          {strings.settings.businessSection}
        </h2>

        <form onSubmit={handleSaveSettings} className="form-grid">
          <div className="form-grid form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="set-biz-name">
                {strings.settings.businessName}
              </label>
              <input
                id="set-biz-name"
                type="text"
                className="input"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                disabled={!isOwner}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="set-legal-name">
                {strings.settings.legalName}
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
                {strings.settings.phone}
              </label>
              <input
                id="set-phone"
                type="text"
                className="input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                disabled={!isOwner}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="set-email">
                {strings.settings.email}
              </label>
              <input
                id="set-email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={!isOwner}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="set-trn">
                {strings.settings.taxNumber}
              </label>
              <input
                id="set-trn"
                type="text"
                className="input"
                value={taxNumber}
                onChange={(e) => setTaxNumber(e.target.value)}
                disabled={!isOwner}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="set-currency">
                {strings.settings.currency}
              </label>
              <input
                id="set-currency"
                type="text"
                maxLength={3}
                className="input"
                style={{ textTransform: 'uppercase' }}
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                disabled={!isOwner}
                required
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="set-vat">
                {strings.settings.vatRate}
              </label>
              <input
                id="set-vat"
                type="text"
                inputMode="decimal"
                className="input tabular"
                value={vatRate}
                onChange={(e) => setVatRate(e.target.value)}
                disabled={!isOwner}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="set-tz">
                {strings.settings.timezone}
              </label>
              <input
                id="set-tz"
                type="text"
                list="common-timezones"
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
                {strings.settings.invoicePrefix}
              </label>
              <input
                id="set-prefix"
                type="text"
                className="input"
                value={invoicePrefix}
                onChange={(e) => setInvoicePrefix(e.target.value)}
                disabled={!isOwner}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="set-terms">
                {strings.settings.paymentTermsDays}
              </label>
              <input
                id="set-terms"
                type="number"
                min="0"
                className="input tabular"
                value={paymentTermsDays}
                onChange={(e) => setPaymentTermsDays(e.target.value)}
                disabled={!isOwner}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="set-target">
                {strings.settings.monthlySalesTarget}
              </label>
              <input
                id="set-target"
                type="text"
                inputMode="decimal"
                className="input tabular"
                value={monthlyTarget}
                onChange={(e) => setMonthlyTarget(e.target.value)}
                disabled={!isOwner}
              />
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="set-address">
              {strings.settings.address}
            </label>
            <input
              id="set-address"
              type="text"
              className="input"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              disabled={!isOwner}
            />
          </div>

          <div className="form-grid form-grid-2">
            <div className="field">
              <label className="field-label" htmlFor="set-bank">
                {strings.settings.bankDetails}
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
                {strings.settings.invoiceFooter}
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

          {isOwner && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                <Save size={16} />
                {saving ? strings.common.saving : strings.settings.saveSettings}
              </button>
            </div>
          )}
        </form>
      </MotionSection>

      {isOwner && (
        <>
          <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} delay={0.08}>
            <h2 className="card-title">{strings.settings.teamSection}</h2>
            <p className="caption" style={{ fontSize: 13, margin: 0 }}>
              {strings.settings.teamNote}
            </p>
            <p className="caption" style={{ fontSize: 13, margin: 0 }}>
              {strings.settings.teamSqlNote}
            </p>

            <div style={{ position: 'relative' }}>
              <pre className="code-box" style={{ margin: 0 }}>
                {strings.settings.sqlSnippet}
              </pre>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleCopySql()}
                style={{ marginTop: 8 }}
              >
                <Copy size={14} />
                {strings.settings.copySql}
              </button>
            </div>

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
                  {strings.common.retry}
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
                        <span className="caption">User {shortId(member.user_id)}</span>
                        <input
                          type="text"
                          className="input"
                          placeholder={strings.settings.fullName}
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
                          {strings.settings.role}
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
                          <option value="owner">{strings.roles.owner}</option>
                          <option value="manager">{strings.roles.manager}</option>
                          <option value="accountant">{strings.roles.accountant}</option>
                          <option value="staff">{strings.roles.staff}</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={savingMemberId === member.user_id}
                        onClick={() => void handleSaveMember(member.user_id)}
                      >
                        {savingMemberId === member.user_id
                          ? strings.common.saving
                          : strings.common.save}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </MotionSection>

          <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }} delay={0.14}>
            <h2 className="card-title">Delete permissions (SQL)</h2>
            <p className="caption" style={{ fontSize: 13, margin: 0 }}>
              If deleting invoices, sales, quotes, or orders is blocked by Supabase database policies, run this once in the Supabase SQL Editor:
            </p>
            <div>
              <pre className="code-box" style={{ margin: 0, maxHeight: 190 }}>
                {DELETE_PERMISSION_SQL}
              </pre>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleCopyDeleteSql()}
                style={{ marginTop: 8 }}
              >
                <Copy size={14} />
                {strings.settings.copySql}
              </button>
            </div>
          </MotionSection>

          <MotionSection className="glass-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }} delay={0.18}>
            <h2 className="card-title">{strings.settings.auditSection}</h2>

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
                  {strings.common.retry}
                </button>
              </div>
            ) : auditLogs.length === 0 ? (
              <p className="caption" style={{ margin: 0 }}>
                {strings.settings.auditEmpty}
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="nested-tile"
                    style={{ padding: '10px 14px', fontSize: 13 }}
                  >
                    {describeAuditRow(log, timezone)}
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
