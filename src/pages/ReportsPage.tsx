import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Download } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { requireSupabase } from '../lib/supabase';
import { exportDailyReportPdf } from '../lib/pdfExport';
import {
  addDaysYMD,
  extractErrorMessage,
  formatDisplayDate,
  formatMoney,
  formatNumber,
} from '../lib/format';
import { strings } from '../constants/strings.en';
import type { DailyReportData, PaymentMethod } from '../types/database';
import { StatusBadge } from '../components/StatusBadge';
import { MotionSection } from '../components/MotionCard';

export function ReportsPage() {
  const { settings, currency, today } = useAuth();
  const { showToast } = useToast();

  const [reportDate, setReportDate] = useState(today);
  const [report, setReport] = useState<DailyReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seqRef = useRef(0);

  const loadReport = useCallback(async (dateYmd: string) => {
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const sb = requireSupabase();
      const { data, error: err } = await sb.rpc('get_daily_report', { p_date: dateYmd });
      if (seq !== seqRef.current) return;
      if (err) throw err;
      setReport(data as DailyReportData);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(extractErrorMessage(err));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReport(reportDate);
  }, [reportDate, loadReport]);

  const handleCopySummary = async () => {
    if (!report) return;
    const biz = settings?.business_name || strings.appName;
    const methodLines = Object.entries(report.cash_in_by_method || {}).map(
      ([m, amt]) =>
        `  - ${strings.paymentMethods[m as PaymentMethod] || m}: ${formatMoney(Number(amt), currency)}`
    );

    const lines = [
      `*${biz} — Daily Report (${formatDisplayDate(report.date)})*`,
      `Sales: ${formatMoney(report.sales_total, currency)} (${report.sale_count} sales)`,
      `  Direct: ${formatMoney(report.sales_direct, currency)} | Credit: ${formatMoney(
        report.sales_credit,
        currency
      )}`,
      `  Excl. VAT: ${formatMoney(report.sales_ex_vat, currency)} | VAT: ${formatMoney(
        report.vat_total,
        currency
      )}`,
      `Cash in: ${formatMoney(report.cash_in_total, currency)} (On account: ${formatMoney(
        report.cash_in_on_account,
        currency
      )})`,
      ...(methodLines.length > 0 ? methodLines : []),
      `Expenses: ${formatMoney(report.expenses_total, currency)}`,
      `Cash position: ${formatMoney(report.cash_position, currency)}`,
      `Quotes created: ${report.quotes_created} | Orders received: ${
        report.orders_received
      } (${formatMoney(report.orders_value, currency)})`,
      `Money owed: ${formatMoney(report.receivables_total, currency)}`,
      `Overdue: ${formatMoney(report.overdue_total, currency)} (${report.overdue_count} invoices)`,
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast(strings.reports.copiedToast, 'success');
    } catch {
      showToast('Could not access clipboard', 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header no-print">
        <h1 className="page-title">{strings.reports.title}</h1>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="icon-circle-btn icon-circle-btn-sm"
              aria-label="Previous day"
              onClick={() => setReportDate((d) => addDaysYMD(d, -1))}
            >
              <ChevronLeft size={18} />
            </button>
            <input
              type="date"
              className="input"
              style={{ width: 'auto', minHeight: 40 }}
              value={reportDate}
              onChange={(e) => e.target.value && setReportDate(e.target.value)}
              aria-label="Report date"
            />
            <button
              type="button"
              className="icon-circle-btn icon-circle-btn-sm"
              aria-label="Next day"
              onClick={() => setReportDate((d) => addDaysYMD(d, 1))}
            >
              <ChevronRight size={18} />
            </button>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void handleCopySummary()}
            disabled={!report || loading}
          >
            <Copy size={16} />
            {strings.reports.copySummary}
          </button>

          <button
            type="button"
            className="btn btn-primary"
            disabled={!report || loading}
            onClick={() => {
              if (!report) return;
              try {
                exportDailyReportPdf({ report, reportDate, settings, currency });
                showToast(strings.common.pdfSaved, 'success');
              } catch (err) {
                showToast(extractErrorMessage(err), 'error');
              }
            }}
          >
            <Download size={16} />
            {strings.common.printSavePdf}
          </button>
        </div>
      </div>

      <div className="print-only" style={{ marginBottom: 16 }}>
        <h1 style={{ margin: 0 }}>{settings?.business_name || strings.appName} — Daily Report</h1>
        <p style={{ margin: '4px 0 0' }}>{formatDisplayDate(reportDate)}</p>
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
            onClick={() => void loadReport(reportDate)}
          >
            {strings.common.retry}
          </button>
        </div>
      )}

      {!loading && !error && report && (
        <>
          <div className="form-grid form-grid-3">
            <MotionSection className="glass-card" delay={0}>
              <div className="caption">{strings.reports.salesTotal}</div>
              <div className="kpi-value" style={{ marginTop: 4 }}>
                {formatMoney(report.sales_total, currency)}
              </div>
              <div className="caption tabular" style={{ marginTop: 4 }}>
                {strings.reports.directSales}: {formatMoney(report.sales_direct, currency)} ·{' '}
                {strings.reports.creditSales}: {formatMoney(report.sales_credit, currency)}
              </div>
              <div className="caption tabular">
                {strings.reports.salesExclVat}: {formatMoney(report.sales_ex_vat, currency)} ·{' '}
                {strings.reports.vatTotal}: {formatMoney(report.vat_total, currency)} ·{' '}
                {formatNumber(report.sale_count)} sales
              </div>
            </MotionSection>

            <MotionSection className="glass-card" delay={0.05}>
              <div className="caption">{strings.reports.cashInTotal}</div>
              <div className="kpi-value text-green" style={{ marginTop: 4 }}>
                {formatMoney(report.cash_in_total, currency)}
              </div>
              <div className="caption tabular" style={{ marginTop: 4 }}>
                {strings.reports.onAccount}: {formatMoney(report.cash_in_on_account, currency)}
              </div>
              <div className="caption tabular">
                {strings.reports.expensesTotal}: {formatMoney(report.expenses_total, currency)} ·{' '}
                {strings.reports.cashPosition}: {formatMoney(report.cash_position, currency)}
              </div>
            </MotionSection>

            <MotionSection className="glass-card" delay={0.1}>
              <div className="caption">{strings.reports.receivablesTotal}</div>
              <div className="kpi-value" style={{ marginTop: 4 }}>
                {formatMoney(report.receivables_total, currency)}
              </div>
              <div className="caption tabular" style={{ marginTop: 4 }}>
                {strings.reports.overdueTotal}: {formatMoney(report.overdue_total, currency)} (
                {report.overdue_count})
              </div>
              <div className="caption tabular">
                {strings.reports.quotesCreated}: {formatNumber(report.quotes_created)} ·{' '}
                {strings.reports.ordersReceived}: {formatNumber(report.orders_received)} (
                {formatMoney(report.orders_value, currency)})
              </div>
            </MotionSection>
          </div>

          <div className="form-grid form-grid-2">
            <MotionSection className="glass-card" delay={0.12}>
              <h2 className="card-title" style={{ marginBlockEnd: 12 }}>
                {strings.reports.paymentsByMethod}
              </h2>
              {Object.keys(report.cash_in_by_method || {}).length === 0 ? (
                <p className="caption">{strings.reports.noPaymentsDay}</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {Object.entries(report.cash_in_by_method).map(([method, amt]) => (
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
                        {strings.paymentMethods[method as PaymentMethod] || method}
                      </span>
                      <strong className="tabular">{formatMoney(Number(amt), currency)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </MotionSection>

            <MotionSection className="glass-card" delay={0.16}>
              <h2 className="card-title" style={{ marginBlockEnd: 12 }}>
                {strings.reports.expensesOfDay}
              </h2>
              {(report.expenses || []).length === 0 ? (
                <p className="caption">{strings.reports.noExpensesDay}</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {report.expenses.map((ex, idx) => (
                    <div
                      key={ex.id || idx}
                      className="nested-tile"
                      style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>{ex.description}</div>
                        <div className="caption">
                          {strings.expenseCategories[ex.category] || ex.category}
                        </div>
                      </div>
                      <strong className="tabular">{formatMoney(ex.amount, currency)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </MotionSection>
          </div>

          <MotionSection className="glass-card" delay={0.2}>
            <h2 className="card-title" style={{ marginBlockEnd: 12 }}>
              {strings.reports.salesOfDay}
            </h2>
            {(report.sales || []).length === 0 ? (
              <p className="caption">{strings.reports.noSalesDay}</p>
            ) : (
              <div className="desktop-table-wrap" style={{ display: 'block' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{strings.sales.invoiceNumber}</th>
                      <th>{strings.sales.customer}</th>
                      <th>{strings.common.status}</th>
                      <th className="text-end">{strings.common.total}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.sales.map((inv, idx) => (
                      <tr key={inv.id || inv.invoice_number || idx}>
                        <td style={{ fontWeight: 700 }}>{inv.invoice_number}</td>
                        <td>{inv.customer}</td>
                        <td>
                          <StatusBadge status={inv.status} saleType={inv.type} />
                        </td>
                        <td className="text-end tabular" style={{ fontWeight: 700 }}>
                          {formatMoney(inv.total, currency)}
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
              {strings.reports.paymentsOfDay}
            </h2>
            {(report.payments || []).length === 0 ? (
              <p className="caption">{strings.reports.noPaymentsDay}</p>
            ) : (
              <div className="desktop-table-wrap" style={{ display: 'block' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{strings.sales.invoiceNumber}</th>
                      <th>{strings.sales.customer}</th>
                      <th>{strings.payments.method}</th>
                      <th className="text-end">{strings.common.amount}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.payments.map((p, idx) => (
                      <tr key={p.id || idx}>
                        <td style={{ fontWeight: 700 }}>{p.invoice_number}</td>
                        <td>{p.customer}</td>
                        <td>{strings.paymentMethods[p.method] || p.method}</td>
                        <td className="text-end tabular" style={{ fontWeight: 700 }}>
                          {formatMoney(p.amount, currency)}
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
    </div>
  );
}
