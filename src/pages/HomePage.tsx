import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowUpRight,
  ClipboardList,
  FileCheck2,
  FileText,
  Plus,
  RefreshCw,
  ShoppingBag,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { requireSupabase } from '../lib/supabase';
import { normalizeCurrency } from '../lib/currency';
import {
  addDaysYMD,
  extractErrorMessage,
  formatDisplayDate,
  formatMoney,
  formatMoneyParts,
  formatNumber,
  getLastNMonths,
  getMonthStartYMD,
} from '../lib/format';
import { getPermissions } from '../lib/permissions';
import type { DashboardData } from '../types/database';
import { HeroSalesChart } from '../components/DashboardCharts';
import { MotionDiv, MotionLink } from '../components/MotionCard';
import { SlidingSegmented } from '../components/SlidingSegmented';

type PeriodKey = 'today' | 'week' | 'month';

function StaffHomeView() {
  const { today } = useAuth();
  const { t } = useLanguage();
  const [todayCount, setTodayCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTodayCount = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sb = requireSupabase();
      const { count, error: err } = await sb
        .from('invoices')
        .select('id', { count: 'exact', head: true })
        .eq('invoice_date', today)
        .neq('status', 'void');
      if (err) throw err;
      setTodayCount(count ?? 0);
    } catch (e) {
      setError(extractErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [today]);

  useEffect(() => {
    void loadTodayCount();
  }, [loadTodayCount]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.dashboard.staffHomeTitle}</h1>
          <p className="caption" style={{ fontSize: 14, marginTop: 4 }}>
            {t.dashboard.staffHomeSubtitle}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <MotionDiv className="glass-card" style={{ paddingBlock: 10, paddingInline: 18 }} delay={0}>
            <span className="caption">{t.dashboard.todaysSalesCount}: </span>
            <strong className="tabular" style={{ fontSize: 18 }}>
              {loading ? '—' : error ? '!' : formatNumber(todayCount ?? 0)}
            </strong>
          </MotionDiv>
          <Link to="/sales/new" className="btn btn-primary">
            <Plus size={18} />
            {t.nav.newSale}
          </Link>
        </div>
      </div>

      {error && (
        <div className="alert-banner alert-error" style={{ justifyContent: 'space-between' }}>
          <span>{error}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void loadTodayCount()}
          >
            {t.common.retry}
          </button>
        </div>
      )}

      <div className="chooser-grid">
        <MotionLink to="/sales/new" className="glass-card chooser-card" delay={0.04}>
          <div className="card-head-row">
            <div className="state-icon">
              <ShoppingBag size={22} />
            </div>
            <span className="icon-circle-btn icon-circle-btn-sm">
              <ArrowUpRight size={17} />
            </span>
          </div>
          <div>
            <h2 className="card-title" style={{ fontSize: 18 }}>
              {t.nav.newSale}
            </h2>
            <p className="caption" style={{ fontSize: 13, marginTop: 4 }}>
              {t.dashboard.registerSaleDesc}
            </p>
          </div>
        </MotionLink>

        <MotionLink to="/invoices" className="glass-card chooser-card" delay={0.08}>
          <div className="card-head-row">
            <div className="state-icon">
              <FileText size={22} />
            </div>
            <span className="icon-circle-btn icon-circle-btn-sm">
              <ArrowUpRight size={17} />
            </span>
          </div>
          <div>
            <h2 className="card-title" style={{ fontSize: 18 }}>
              {t.invoices.title}
            </h2>
            <p className="caption" style={{ fontSize: 13, marginTop: 4 }}>
              {t.dashboard.viewInvoicesDesc}
            </p>
          </div>
        </MotionLink>

        <MotionLink to="/sales?tab=quotes" className="glass-card chooser-card" delay={0.12}>
          <div className="card-head-row">
            <div className="state-icon">
              <FileCheck2 size={22} />
            </div>
            <span className="icon-circle-btn icon-circle-btn-sm">
              <ArrowUpRight size={17} />
            </span>
          </div>
          <div>
            <h2 className="card-title" style={{ fontSize: 18 }}>
              {t.sales.tabQuotes}
            </h2>
            <p className="caption" style={{ fontSize: 13, marginTop: 4 }}>
              {t.sales.kindQuoteDesc}
            </p>
          </div>
        </MotionLink>

        <MotionLink to="/sales?tab=orders" className="glass-card chooser-card" delay={0.16}>
          <div className="card-head-row">
            <div className="state-icon">
              <ClipboardList size={22} />
            </div>
            <span className="icon-circle-btn icon-circle-btn-sm">
              <ArrowUpRight size={17} />
            </span>
          </div>
          <div>
            <h2 className="card-title" style={{ fontSize: 18 }}>
              {t.sales.tabOrders}
            </h2>
            <p className="caption" style={{ fontSize: 13, marginTop: 4 }}>
              {t.sales.kindOrderDesc}
            </p>
          </div>
        </MotionLink>
      </div>
    </div>
  );
}

export function HomePage() {
  const { role, roleRow, user, currency, today } = useAuth();
  const { t, lang } = useLanguage();
  const perms = getPermissions(role);
  const prefersReduced = useReducedMotion();

  const cardMotion = (delay = 0) => ({
    initial: prefersReduced ? false : { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    whileHover: prefersReduced
      ? undefined
      : {
          y: -5,
          transition: { type: 'spring' as const, stiffness: 360, damping: 24 },
        },
    transition: prefersReduced
      ? { duration: 0 }
      : { duration: 0.28, delay, ease: [0.16, 1, 0.3, 1] as const },
  });

  const [period, setPeriod] = useState<PeriodKey>('month');
  const [showRangeInfo, setShowRangeInfo] = useState(false);

  const [dash, setDash] = useState<DashboardData | null>(null);
  const [chartDash, setChartDash] = useState<DashboardData | null>(null);
  const [dashLoading, setDashLoading] = useState(true);
  const [dashError, setDashError] = useState<string | null>(null);

  const [monthsData, setMonthsData] = useState<
    { ym: string; label: string; sales: number; count: number; hasData: boolean }[]
  >([]);
  const [monthsLoading, setMonthsLoading] = useState(true);
  const [monthsError, setMonthsError] = useState<string | null>(null);

  const dashSeqRef = useRef(0);
  const monthsSeqRef = useRef(0);

  const firstName = useMemo(() => {
    const raw =
      roleRow?.full_name?.trim() || user?.email?.split('@')[0] || (lang === 'ar' ? 'بك' : 'there');
    return raw.split(/\s+/)[0];
  }, [roleRow, user, lang]);

  const dateRange = useMemo(() => {
    if (period === 'today') {
      return { from: today, to: today, chartFrom: addDaysYMD(today, -6), chartTo: today };
    }
    if (period === 'week') {
      const from = addDaysYMD(today, -6);
      return { from, to: today, chartFrom: from, chartTo: today };
    }
    const from = getMonthStartYMD(today);
    return { from, to: today, chartFrom: from, chartTo: today };
  }, [period, today]);

  const loadDashboard = useCallback(async () => {
    if (!perms.showFullDashboard) return;
    const seq = ++dashSeqRef.current;
    setDashLoading(true);
    setDashError(null);

    try {
      const sb = requireSupabase();
      if (dateRange.from === dateRange.chartFrom && dateRange.to === dateRange.chartTo) {
        const { data, error } = await sb.rpc('get_dashboard', {
          p_from: dateRange.from,
          p_to: dateRange.to,
        });
        if (seq !== dashSeqRef.current) return;
        if (error) throw error;
        const parsed = data as DashboardData;
        setDash(parsed);
        setChartDash(parsed);
      } else {
        const [kpiRes, chartRes] = await Promise.all([
          sb.rpc('get_dashboard', { p_from: dateRange.from, p_to: dateRange.to }),
          sb.rpc('get_dashboard', { p_from: dateRange.chartFrom, p_to: dateRange.chartTo }),
        ]);
        if (seq !== dashSeqRef.current) return;
        if (kpiRes.error) throw kpiRes.error;
        if (chartRes.error) throw chartRes.error;
        setDash(kpiRes.data as DashboardData);
        setChartDash(chartRes.data as DashboardData);
      }
    } catch (err) {
      if (seq !== dashSeqRef.current) return;
      setDashError(extractErrorMessage(err));
    } finally {
      if (seq === dashSeqRef.current) setDashLoading(false);
    }
  }, [perms.showFullDashboard, dateRange]);

  const loadMonths = useCallback(async () => {
    if (!perms.showFullDashboard) return;
    const seq = ++monthsSeqRef.current;
    setMonthsLoading(true);
    setMonthsError(null);

    try {
      const sb = requireSupabase();
      const sevenMonths = getLastNMonths(today, 7, lang);
      const responses = await Promise.all(
        sevenMonths.map((m) =>
          sb.rpc('get_dashboard', {
            p_from: m.from,
            p_to: m.to,
          })
        )
      );
      if (seq !== monthsSeqRef.current) return;

      const parsed = sevenMonths.map((m, idx) => {
        const r = responses[idx];
        if (r.error) throw r.error;
        const payload = r.data as DashboardData;
        const sales = Number(payload?.sales_total || 0);
        const count = Number(payload?.sale_count || 0);
        return {
          ym: m.ym,
          label: m.label,
          sales,
          count,
          hasData: count > 0 || sales > 0,
        };
      });

      setMonthsData(parsed);
    } catch (err) {
      if (seq !== monthsSeqRef.current) return;
      setMonthsError(extractErrorMessage(err));
    } finally {
      if (seq === monthsSeqRef.current) setMonthsLoading(false);
    }
  }, [perms.showFullDashboard, today, lang]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    void loadMonths();
  }, [loadMonths]);

  if (!perms.showFullDashboard) {
    return <StaffHomeView />;
  }

  const canCreateSale = perms.canCreateSale;
  const dashCurr = normalizeCurrency(dash?.currency || currency || 'YER');
  const periodLabel =
    period === 'today'
      ? t.dashboard.periodToday
      : period === 'week'
        ? t.dashboard.periodWeek
        : t.dashboard.periodMonth;

  const moneyParts = formatMoneyParts(dash?.sales_total ?? 0, dashCurr, lang);
  const changePct = dash?.sales_change_pct ?? null;
  const changeCopy =
    changePct === null || changePct === undefined
      ? null
      : changePct > 0
        ? `${formatNumber(Math.abs(changePct), 1)}% ${t.dashboard.moreThanLast}`
        : changePct < 0
          ? `${formatNumber(Math.abs(changePct), 1)}% ${t.dashboard.lessThanLast}`
          : `0.0% ${t.dashboard.sameAsLast}`;

  const visibleSixMonths = monthsData.slice(-6);

  const netEstimate =
    dash?.net_estimate !== undefined && dash?.net_estimate !== null
      ? Number(dash.net_estimate)
      : Number(dash?.sales_ex_vat ?? dash?.sales_total ?? 0) - Number(dash?.expenses_total ?? 0);
  const profitValue = netEstimate > 0 ? netEstimate : 0;
  const lossValue = netEstimate < 0 ? Math.abs(netEstimate) : 0;

  return (
    <div className="home-dashboard">
      <div className="hero-greeting-wrap">
        <h1 className="hero-greeting">
          {t.dashboard.greetingPrefix} {firstName} — {periodLabel} {t.dashboard.greetingMiddle}
          <span className="hero-amount-pill">
            <span className="hero-currency">{moneyParts.currency}</span>
            <span className="hero-amount">{dashLoading ? '—' : moneyParts.value}</span>
          </span>
        </h1>

        <div className="filter-row">
          <button
            type="button"
            className="icon-circle-btn"
            aria-label={t.dashboard.periodRange}
            aria-expanded={showRangeInfo}
            onClick={() => setShowRangeInfo((v) => !v)}
          >
            <SlidersHorizontal size={18} />
          </button>

          <SlidingSegmented activeKey={period} role="group" aria-label={t.dashboard.periodRange}>
            <button
              type="button"
              className={`segmented-btn ${period === 'today' ? 'is-active' : ''}`}
              onClick={() => setPeriod('today')}
            >
              {t.dashboard.filterToday}
            </button>
            <button
              type="button"
              className={`segmented-btn ${period === 'week' ? 'is-active' : ''}`}
              onClick={() => setPeriod('week')}
            >
              {t.dashboard.filterWeek}
            </button>
            <button
              type="button"
              className={`segmented-btn ${period === 'month' ? 'is-active' : ''}`}
              onClick={() => setPeriod('month')}
            >
              {t.dashboard.filterMonth}
            </button>
          </SlidingSegmented>

          <button
            type="button"
            className="icon-circle-btn"
            aria-label={t.common.refresh}
            onClick={() => {
              void loadDashboard();
              void loadMonths();
            }}
          >
            <RefreshCw size={17} />
          </button>

          {canCreateSale && (
            <Link to="/sales/new" className="btn btn-primary btn-sm">
              <Plus size={16} />
              {t.nav.newSale}
            </Link>
          )}
        </div>
      </div>

      {showRangeInfo && (
        <div
          className="glass-card"
          style={{
            marginBlockEnd: 16,
            paddingBlock: 12,
            paddingInline: 18,
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span className="caption" style={{ fontSize: 13 }}>
            {t.dashboard.periodRange}: <strong>{formatDisplayDate(dateRange.from, lang)}</strong>{' '}
            {t.dashboard.toWord} <strong>{formatDisplayDate(dateRange.to, lang)}</strong>
          </span>
          <span className="caption">
            {t.dashboard.previousPeriodSales}:{' '}
            {dash ? formatMoney(dash.previous_sales_total, dashCurr, lang) : '—'}
          </span>
        </div>
      )}

      {dashError && (
        <div
          className="alert-banner alert-error"
          style={{ marginBlockEnd: 18, justifyContent: 'space-between', alignItems: 'center' }}
          role="alert"
        >
          <span>{dashError}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void loadDashboard()}
          >
            {t.common.retry}
          </button>
        </div>
      )}

      <div className="bento-top">
        <motion.section
          className="glass-card bento-hero-card"
          style={{ gap: 18 }}
          {...cardMotion(0)}
        >
          <HeroSalesChart
            daily={chartDash?.daily || []}
            currency={dashCurr}
            loading={dashLoading}
            canCreateSale={canCreateSale}
          />

          <div
            style={{
              paddingBlockStart: 16,
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            <div className="card-head-row">
              <h3 className="card-title" style={{ fontSize: 14 }}>
                {t.dashboard.monthlySales}
              </h3>
              <Link to="/reports" className="btn btn-secondary btn-sm">
                {t.dashboard.showMore}
              </Link>
            </div>

            {monthsError ? (
              <div className="alert-banner alert-error" style={{ marginBlockStart: 12 }}>
                <span>{monthsError}</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void loadMonths()}
                >
                  {t.common.retry}
                </button>
              </div>
            ) : monthsLoading ? (
              <div className="month-blocks-grid" style={{ marginBlockEnd: 0 }}>
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div key={n} className="skeleton" style={{ height: 72 }} />
                ))}
              </div>
            ) : (
              <div className="month-blocks-grid" style={{ marginBlockEnd: 0 }}>
                {visibleSixMonths.map((m, idx) => {
                  const fullIdx = monthsData.length - visibleSixMonths.length + idx;
                  const prev = fullIdx > 0 ? monthsData[fullIdx - 1] : null;
                  let cls = 'is-flat';
                  if (m.hasData) {
                    if (prev) {
                      cls = m.sales >= prev.sales ? 'is-up' : 'is-down';
                    } else {
                      cls = 'is-up';
                    }
                  }
                  return (
                    <div key={m.ym} className={`month-block ${cls}`}>
                      <span className="month-block-name">{m.label}</span>
                      <span className="month-block-val">
                        {m.hasData ? formatNumber(m.sales, 0) : '—'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </motion.section>

        <div className="bento-middle-col">
          <div className="bento-two-tiles">
            <motion.section className="glass-card kpi-tile" {...cardMotion(0.04)}>
              <div>
                <h2 className="card-title">{t.dashboard.revenue}</h2>
                <span className="caption">{t.dashboard.revenueNote}</span>
              </div>
              <div>
                <div className="kpi-value">
                  {dashLoading ? '—' : formatMoney(dash?.sales_total ?? 0, dashCurr, lang)}
                </div>
                {changeCopy && (
                  <p className="caption" style={{ margin: '4px 0 0' }}>
                    {changeCopy}
                  </p>
                )}
              </div>
            </motion.section>

            <motion.section className="glass-card kpi-tile" {...cardMotion(0.08)}>
              <div>
                <h2 className="card-title">{t.dashboard.profit}</h2>
                <span className="caption">{t.dashboard.profitNote}</span>
              </div>
              <div>
                <div className={`kpi-value ${profitValue > 0 ? 'text-green' : ''}`}>
                  {dashLoading ? '—' : formatMoney(profitValue, dashCurr, lang)}
                </div>
              </div>
            </motion.section>

            <motion.section className="glass-card kpi-tile" {...cardMotion(0.12)}>
              <div>
                <h2 className="card-title">{t.dashboard.expenses}</h2>
                <span className="caption">{t.dashboard.expensesNote}</span>
              </div>
              <div>
                <div className="kpi-value">
                  {dashLoading ? '—' : formatMoney(dash?.expenses_total ?? 0, dashCurr, lang)}
                </div>
              </div>
            </motion.section>

            <motion.section className="glass-card kpi-tile" {...cardMotion(0.16)}>
              <div>
                <h2 className="card-title">{t.dashboard.loss}</h2>
                <span className="caption">{t.dashboard.lossNote}</span>
              </div>
              <div>
                <div className={`kpi-value ${lossValue > 0 ? 'text-red' : ''}`}>
                  {dashLoading ? '—' : formatMoney(lossValue, dashCurr, lang)}
                </div>
              </div>
            </motion.section>
          </div>

          <motion.section className="glass-card bento-cash-card" {...cardMotion(0.2)}>
            <div className="card-head-row">
              <div>
                <h2 className="card-title">{t.dashboard.cashPosition}</h2>
                <p className="caption" style={{ margin: '2px 0 0' }}>
                  {t.dashboard.cashPositionNote}
                </p>
              </div>
              <Link
                to="/reports"
                className="icon-circle-btn icon-circle-btn-sm"
                aria-label={t.nav.reports}
              >
                <ArrowUpRight size={17} />
              </Link>
            </div>

            <div className="bento-cash-value tabular">
              {dashLoading ? '—' : formatMoney(dash?.cash_position ?? 0, dashCurr, lang)}
            </div>
          </motion.section>
        </div>

        <div className="bento-right-stack">
          <motion.section className="glass-card stack-card" {...cardMotion(0.08)}>
            <div>
              <h2 className="card-title">{t.dashboard.openQuotes}</h2>
              <p className="caption tabular" style={{ margin: '4px 0 0' }}>
                {dashLoading ? '—' : formatMoney(dash?.open_quotes_value ?? 0, dashCurr, lang)}
              </p>
            </div>
            <div className="stack-card-bottom">
              <span className="count-circle">
                {dashLoading ? '—' : formatNumber(dash?.open_quotes_count ?? 0)}
              </span>
              <Link
                to="/sales?tab=quotes"
                className="icon-circle-btn icon-circle-btn-sm"
                aria-label={t.sales.tabQuotes}
              >
                <ArrowUpRight size={17} />
              </Link>
            </div>
          </motion.section>

          <motion.section className="glass-card stack-card" {...cardMotion(0.14)}>
            <div>
              <h2 className="card-title">{t.dashboard.openOrders}</h2>
              <p className="caption tabular" style={{ margin: '4px 0 0' }}>
                {dashLoading ? '—' : formatMoney(dash?.open_orders_value ?? 0, dashCurr, lang)}
              </p>
            </div>
            <div className="stack-card-bottom">
              <span className="count-circle">
                {dashLoading ? '—' : formatNumber(dash?.open_orders_count ?? 0)}
              </span>
              <Link
                to="/sales?tab=orders"
                className="icon-circle-btn icon-circle-btn-sm"
                aria-label={t.sales.tabOrders}
              >
                <ArrowUpRight size={17} />
              </Link>
            </div>
          </motion.section>

          <motion.section className="glass-card stack-card" {...cardMotion(0.2)}>
            <div>
              <h2 className="card-title">{t.dashboard.overdueInvoices}</h2>
              <p className="caption tabular" style={{ margin: '4px 0 0' }}>
                {dashLoading ? '—' : formatMoney(dash?.overdue_total ?? 0, dashCurr, lang)}
              </p>
            </div>
            <div className="stack-card-bottom">
              <span
                className={`count-circle ${(dash?.overdue_count ?? 0) > 0 ? 'is-danger' : ''}`}
              >
                {dashLoading ? '—' : formatNumber(dash?.overdue_count ?? 0)}
              </span>
              <Link
                to="/invoices?filter=overdue"
                className="icon-circle-btn icon-circle-btn-sm"
                aria-label={t.dashboard.overdueInvoices}
              >
                <ArrowUpRight size={17} />
              </Link>
            </div>
          </motion.section>
        </div>
      </div>
    </div>
  );
}
