import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Printer } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { normalizeCurrency } from '../lib/currency';
import {
  addDaysYMD,
  extractErrorMessage,
  formatDisplayDate,
  formatMoney,
  formatNumber,
  getMonthStartYMD,
} from '../lib/format';
import type { DailyReportData, DashboardData, PagePeriod, PaymentMethod } from '../types/database';
import { StatusBadge } from '../components/StatusBadge';
import { MotionSection } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';
import { PageSettingsButton } from '../components/PageSettingsDrawer';

export function ReportsPage() {
  const { settings, today, pageSettings } = useAuth();
  const { t, lang } = useLanguage();
  const { showToast } = useToast();

  const defaultPeriod: PagePeriod = pageSettings.reports?.default_period || 'today';
  const [period, setPeriod] = useState<PagePeriod>(defaultPeriod);
  const [reportDate, setReportDate] = useState(today);
  const [dailyReport, setDailyReport] = useState<DailyReportData | null>(null);
  const [summaryDash, setSummaryDash] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    if (pageSettings.reports?.default_period) {
      setPeriod(pageSettings.reports.default_period);
    }
  }, [pageSettings.reports?.default_period]);

  const periodRange = useMemo(() => {
    if (period === 'week') {
      return { from: addDaysYMD(today, -6), to: today };
    }
    return { from: getMonthStartYMD(today), to: today };
  }, [period, today]);

  const loadReport = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const sb = requireSupabase();
      if (period === 'today') {
        const { data, error: err } = await sb.rpc('get_daily_report', { p_date: reportDate });
        if (seq !== seqRef.current) return;
        if (err) throw err;
        setDailyReport(data as DailyReportData);
        setSummaryDash(null);
      } else {
        const { data, error: err } = await sb.rpc('get_dashboard', {
          p_from: periodRange.from,
          p_to: periodRange.to,
        });
        if (seq !== seqRef.current) return;
        if (err) throw err;
        setSummaryDash(data as DashboardData);
        setDailyReport(null);
      }
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(extractErrorMessage(err));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [period, reportDate, periodRange]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const activeData = period === 'today' ? dailyReport : summaryDash;
  const reportCurrency = normalizeCurrency(activeData?.currency || 'YER');
  const bizName =
    lang === 'ar'
      ? settings?.business_name_ar || settings?.business_name || t.appNameAr
      : settings?.business_name || t.appName;

  const handleCopySummary = async () => {
    if (!activeData) return;
    const titleSuffix =
      period === 'today'
        ? `${t.reports.periodToday} (${formatDisplayDate(reportDate, lang)})`
        : `${period === 'week' ? t.reports.periodWeek : t.reports.periodMonth} (${formatDisplayDate(periodRange.from, lang)} - ${formatDisplayDate(periodRange.to, lang)})`;

    const methodLines =
      period === 'today' && dailyReport
        ? Object.entries(dailyReport.cash_in_by_method || {}).map(
            ([m, amt]) =>
              `  - ${t.paymentMethods[m as PaymentMethod] || m}: ${formatMoney(Number(amt), reportCurrency, lang)}`
          )
        : [];

    const lines = [
      `*${bizName} — ${titleSuffix}*`,
      `${t.reports.salesTotal}: ${formatMoney(activeData.sales_total, reportCurrency, lang)} (${formatNumber(activeData.sale_count)})`,
      `  ${t.reports.directSales}: ${formatMoney(activeData.sales_direct, reportCurrency, lang)} | ${t.reports.creditSales}: ${formatMoney(activeData.sales_credit, reportCurrency, lang)}`,
      `  ${t.reports.salesExclVat}: ${formatMoney(activeData.sales_ex_vat, reportCurrency, lang)} | ${t.reports.vatTotal}: ${formatMoney(activeData.vat_total, reportCurrency, lang)}`,
      ...(period === 'today' && dailyReport
        ? [
            `${t.reports.cashInTotal}: ${formatMoney(dailyReport.cash_in_total, reportCurrency, lang)} (${t.reports.onAccount}: ${formatMoney(dailyReport.cash_in_on_account, reportCurrency, lang)})`,
            ...methodLines,
          ]
        : []),
      `${t.reports.expensesTotal}: ${formatMoney(activeData.expenses_total, reportCurrency, lang)}`,
      `${t.reports.cashPosition}: ${formatMoney(activeData.cash_position, reportCurrency, lang)}`,
      ...(period === 'today' && dailyReport
        ? [
            `${t.reports.receivablesTotal}: ${formatMoney(dailyReport.receivables_total, reportCurrency, lang)}`,
          ]
        : []),
      `${t.reports.overdueTotal}: ${formatMoney(activeData.overdue_total, reportCurrency, lang)} (${formatNumber(activeData.overdue_count)})`,
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast(t.reports.copiedToast, 'success');
    } catch {
      showToast(t.common.retry, 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header no-print">
        <div>
          <h1 className="page-title">{t.reports.title}</h1>
          <p className="caption" style={{ margin: '2px 0 0' }}>
            {t.reports.allAmountsYer}
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <PageSettingsButton page="reports" />

          <SlidingSegmented activeKey={period} role="group" aria-label={t.reports.title}>
            <button
              type="button"
              className={`segmented-btn ${period === 'today' ? 'is-active' : ''}`}
              onClick={() => setPeriod('today')}
            >
              {t.reports.periodToday}
            </button>
            <button
              type="button"
              className={`segmented-btn ${period === 'week' ? 'is-active' : ''}`}
              onClick={() => setPeriod('week')}
            >
              {t.reports.periodWeek}
            </button>
            <button
              type="button"
              className={`segmented-btn ${period === 'month' ? 'is-active' : ''}`}
              onClick={() => setPeriod('month')}
            >
              {t.reports.periodMonth}
            </button>
          </SlidingSegmented>

          {period === 'today' && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className="icon-circle-btn icon-circle-btn-sm"
                aria-label="Previous day"
                onClick={() => setReportDate((d) => addDaysYMD(d, -1))}
              >
                <ChevronLeft size={18} className="rtl-flip" />
              </button>
              <input
                type="date"
                className="input"
                style={{ width: 'auto', minHeight: 40 }}
                value={reportDate}
                onChange={(e) => e.target.value && setReportDate(e.target.value)}
                aria-label={t.common.date}
              />
              <button
                type="button"
                className="icon-circle-btn icon-circle-btn-sm"
                aria-label="Next day"
                onClick={() => setReportDate((d) => addDaysYMD(d, 1))}
              >
                <ChevronRight size={18} className="rtl-flip" />
              </button>
            </div>
          )}

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void handleCopySummary()}
            disabled={!activeData || loading}
          >
            <Copy size={16} />
            {t.reports.copySummary}
          </button>

          <button
            type="button"
            className="btn btn-primary"
            disabled={!activeData || loading}
            onClick={() => window.print()}
          >
            <Printer size={16} />
            {t.common.printSavePdf}
          </button>
        </div>
      </div>

      <div className="print-only" style={{ marginBottom: 16, borderBottom: '2px solid #000', paddingBottom: 10 }}>
        <h1 style={{ margin: 0, fontSize: 20 }}>
          {bizName} —{' '}
          {period === 'today'
            ? t.reports.periodToday
            : period === 'week'
              ? t.reports.periodWeek
              : t.reports.periodMonth}
        </h1>
        <p style={{ margin: '4px 0 0', fontSize: 13 }}>
          {period === 'today'
            ? formatDisplayDate(reportDate, lang)
            : `${formatDisplayDate(periodRange.from, lang)} — ${formatDisplayDate(periodRange.to, lang)}`}
        </p>
      </div>

      {loading && (
        <div className="form-grid form-grid-3">
          <div className="skeleton" style={{ height: 96 }} />
          <div className="skeleton" style={{ height: 96 }} />
          <div className="skeleton" style={{ height: 96 }} />
        </div>
      )}

      {!loading && error && (
        <div className="alert-banner alert-error" style={{ justifyContent: 'space-between' }}>
          <span>{error}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void loadReport()}
          >
            {t.common.retry}
          </button>
        </div>
      )}

      {!loading && !error && activeData && (
        <>
          <div className="form-grid form-grid-3">
            <MotionSection className="glass-card" delay={0}>
              <div className="caption">{t.reports.salesTotal}</div>
              <div className="kpi-value" style={{ marginTop: 4 }}>
                {formatMoney(activeData.sales_total, reportCurrency, lang)}
              </div>
              <div className="caption tabular" style={{ marginTop: 4 }}>
                {t.reports.directSales}:{' '}
                {formatMoney(activeData.sales_direct, reportCurrency, lang)} ·{' '}
                {t.reports.creditSales}:{' '}
                {formatMoney(activeData.sales_credit, reportCurrency, lang)}
              </div>
              <div className="caption tabular">
                {t.reports.salesExclVat}:{' '}
                {formatMoney(activeData.sales_ex_vat, reportCurrency, lang)} ·{' '}
                {t.reports.vatTotal}: {formatMoney(activeData.vat_total, reportCurrency, lang)} ·{' '}
                {formatNumber(activeData.sale_count)}
              </div>
            </MotionSection>

            <MotionSection className="glass-card" delay={0.05}>
              <div className="caption">
                {dailyReport ? t.reports.cashInTotal : t.reports.cashPosition}
              </div>
              <div className="kpi-value text-green" style={{ marginTop: 4 }}>
                {formatMoney(
                  dailyReport ? dailyReport.cash_in_total : activeData.cash_position,
                  reportCurrency,
                  lang
                )}
              </div>
              {dailyReport && (
                <div className="caption tabular" style={{ marginTop: 4 }}>
                  {t.reports.onAccount}:{' '}
                  {formatMoney(dailyReport.cash_in_on_account, reportCurrency, lang)}
                </div>
              )}
              <div className="caption tabular" style={{ marginTop: dailyReport ? 0 : 4 }}>
                {t.reports.expensesTotal}:{' '}
                {formatMoney(activeData.expenses_total, reportCurrency, lang)} ·{' '}
                {t.reports.cashPosition}:{' '}
                {formatMoney(activeData.cash_position, reportCurrency, lang)}
              </div>
            </MotionSection>

            <MotionSection className="glass-card" delay={0.1}>
              <div className="caption">
                {dailyReport ? t.reports.receivablesTotal : t.reports.overdueTotal}
              </div>
              <div className="kpi-value" style={{ marginTop: 4 }}>
                {formatMoney(
                  dailyReport ? dailyReport.receivables_total : activeData.overdue_total,
                  reportCurrency,
                  lang
                )}
              </div>
              <div className="caption tabular" style={{ marginTop: 4 }}>
                {t.reports.overdueTotal}:{' '}
                {formatMoney(activeData.overdue_total, reportCurrency, lang)} (
                {formatNumber(activeData.overdue_count)})
              </div>
              {dailyReport && (
                <div className="caption tabular">
                  {t.reports.quotesCreated}: {formatNumber(dailyReport.quotes_created)} ·{' '}
                  {t.reports.ordersReceived}: {formatNumber(dailyReport.orders_received)} (
                  {formatMoney(dailyReport.orders_value, reportCurrency, lang)})
                </div>
              )}
              {summaryDash && (
                <div className="caption tabular">
                  {t.dashboard.openQuotes}: {formatNumber(summaryDash.open_quotes_count)} ·{' '}
                  {t.dashboard.openOrders}: {formatNumber(summaryDash.open_orders_count)}
                </div>
              )}
            </MotionSection>
          </div>

          {dailyReport && (
            <>
              <div className="form-grid form-grid-2">
                <MotionSection className="glass-card" delay={0.12}>
                  <h2 className="card-title" style={{ marginBlockEnd: 12 }}>
                    {t.reports.paymentsByMethod}
                  </h2>
                  {Object.keys(dailyReport.cash_in_by_method || {}).length === 0 ? (
                    <p className="caption">{t.reports.noPaymentsDay}</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {Object.entries(dailyReport.cash_in_by_method).map(([method, amt]) => (
                        <div
                          key={method}
                          className="nested-tile"
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <span style={{ fontWeight: 600 }}>
                            {t.paymentMethods[method as PaymentMethod] || method}
                          </span>
                          <strong className="tabular">
                            {formatMoney(Number(amt), reportCurrency, lang)}
                          </strong>
                        </div>
                      ))}
                    </div>
                  )}
                </MotionSection>

                <MotionSection className="glass-card" delay={0.16}>
                  <h2 className="card-title" style={{ marginBlockEnd: 12 }}>
                    {t.reports.expensesOfDay}
                  </h2>
                  {(dailyReport.expenses || []).length === 0 ? (
                    <p className="caption">{t.reports.noExpensesDay}</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {dailyReport.expenses.map((ex, idx) => (
                        <div
                          key={ex.id || idx}
                          className="nested-tile"
                          style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}
                        >
                          <div>
                            <div style={{ fontWeight: 600 }}>{ex.description}</div>
                            <div className="caption">
                              {t.expenseCategories[ex.category] || ex.category}
                            </div>
                          </div>
                          <strong className="tabular">
                            {formatMoney(ex.amount, normalizeCurrency(ex.currency || reportCurrency), lang)}
                          </strong>
                        </div>
                      ))}
                    </div>
                  )}
                </MotionSection>
              </div>

              <MotionSection className="glass-card" delay={0.2}>
                <h2 className="card-title" style={{ marginBlockEnd: 12 }}>
                  {t.reports.salesOfDay}
                </h2>
                {(dailyReport.sales || []).length === 0 ? (
                  <p className="caption">{t.reports.noSalesDay}</p>
                ) : (
                  <div className="desktop-table-wrap" style={{ display: 'block' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>{t.sales.invoiceNumber}</th>
                          <th>{t.sales.customer}</th>
                          <th>{t.common.status}</th>
                          <th className="text-end">{t.common.total}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dailyReport.sales.map((inv, idx) => (
                          <tr key={inv.id || inv.invoice_number || idx}>
                            <td style={{ fontWeight: 700 }}>
                              <bdi dir="ltr">{inv.invoice_number}</bdi>
                            </td>
                            <td>{inv.customer}</td>
                            <td>
                              <StatusBadge status={inv.status} saleType={inv.type} />
                            </td>
                            <td className="text-end tabular" style={{ fontWeight: 700 }}>
                              {formatMoney(
                                inv.total,
                                normalizeCurrency(inv.currency || reportCurrency),
                                lang
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </MotionSection>

              <MotionSection className="glass-card" delay={0.24}>
                <h2 className="card-title" style={{ marginBlockEnd: 12 }}>
                  {t.reports.paymentsOfDay}
                </h2>
                {(dailyReport.payments || []).length === 0 ? (
                  <p className="caption">{t.reports.noPaymentsDay}</p>
                ) : (
                  <div className="desktop-table-wrap" style={{ display: 'block' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>{t.sales.invoiceNumber}</th>
                          <th>{t.sales.customer}</th>
                          <th>{t.payments.method}</th>
                          <th className="text-end">{t.common.amount}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dailyReport.payments.map((p, idx) => (
                          <tr key={p.id || idx}>
                            <td style={{ fontWeight: 700 }}>
                              <bdi dir="ltr">{p.invoice_number}</bdi>
                            </td>
                            <td>{p.customer}</td>
                            <td>{t.paymentMethods[p.method] || p.method}</td>
                            <td className="text-end tabular" style={{ fontWeight: 700 }}>
                              {formatMoney(
                                p.amount,
                                normalizeCurrency(p.currency || reportCurrency),
                                lang
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </MotionSection>
            </>
          )}
        </>
      )}
    </div>
  );
}
