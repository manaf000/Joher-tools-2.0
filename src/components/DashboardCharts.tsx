import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { Plus, ZoomIn, ZoomOut } from 'lucide-react';
import { strings } from '../constants/strings.en';
import { formatDisplayDate, formatMoney, formatShortDate } from '../lib/format';
import type { DashboardDailyPoint } from '../types/database';
import { SlidingSegmented } from './SlidingSegmented';

type ChartMetric = 'sales' | 'collections';

function formatCompactAxis(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '0';
  if (val >= 1_000_000) {
    const m = val / 1_000_000;
    return `${m >= 100 ? m.toFixed(0) : m.toFixed(1)}M`;
  }
  if (val >= 1_000) {
    const k = val / 1_000;
    return `${k >= 100 ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return String(Math.round(val));
}

function getNiceScale(rawMax: number): { max: number; ticks: number[] } {
  if (!Number.isFinite(rawMax) || rawMax <= 0) {
    return { max: 100, ticks: [0, 25, 50, 75, 100] };
  }
  const roughStep = rawMax / 4;
  const pow10 = 10 ** Math.floor(Math.log10(roughStep));
  const norm = roughStep / pow10;
  const niceMultipliers = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 8, 10];
  const niceNorm = niceMultipliers.find((m) => m >= norm) ?? 10;
  const step = niceNorm * pow10;
  const tickCount = Math.max(4, Math.ceil(rawMax / step));
  const max = tickCount * step;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => i * step);
  return { max, ticks };
}

export function HeroSalesChart({
  daily,
  currency,
  loading,
  canCreateSale,
}: {
  daily: DashboardDailyPoint[];
  currency: string;
  loading: boolean;
  canCreateSale: boolean;
}) {
  const chartUid = useId().replace(/:/g, '');
  const prefersReduced = useReducedMotion();

  const [metric, setMetric] = useState<ChartMetric>('sales');
  const [zoomDays, setZoomDays] = useState<number | null>(null);
  const [panRatio, setPanRatio] = useState<number>(1);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const [wrapEl, setWrapEl] = useState<HTMLDivElement | null>(null);
  const wrapCallbackRef = useCallback((node: HTMLDivElement | null) => {
    setWrapEl(node);
  }, []);
  const [wrapSize, setWrapSize] = useState<{ width: number; height: number }>({
    width: 620,
    height: 320,
  });
  const lastSizeRef = useRef(wrapSize);

  useEffect(() => {
    if (!wrapEl) return;

    const updateSize = (w: number, h: number) => {
      const nextW = Math.max(320, Math.round(w));
      const nextH = Math.max(260, Math.round(h));
      if (
        Math.abs(nextW - lastSizeRef.current.width) >= 2 ||
        Math.abs(nextH - lastSizeRef.current.height) >= 2
      ) {
        const next = { width: nextW, height: nextH };
        lastSizeRef.current = next;
        setWrapSize(next);
      }
    };

    const rect = wrapEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      updateSize(rect.width, rect.height);
    }

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        updateSize(width, height);
      }
    });
    ro.observe(wrapEl);
    return () => ro.disconnect();
  }, [wrapEl]);

  const totalDays = daily.length;
  const visibleCount = useMemo(() => {
    if (totalDays === 0) return 0;
    if (zoomDays === null) return totalDays;
    return Math.max(Math.min(5, totalDays), Math.min(totalDays, zoomDays));
  }, [totalDays, zoomDays]);

  const maxOffset = Math.max(0, totalDays - visibleCount);
  const startOffset = Math.round(maxOffset * panRatio);
  const visibleData = useMemo(
    () => daily.slice(startOffset, startOffset + visibleCount),
    [daily, startOffset, visibleCount]
  );

  const hasAnySales = useMemo(
    () =>
      daily.some(
        (d) =>
          Number(d.sales_direct || 0) > 0 ||
          Number(d.sales_credit || 0) > 0 ||
          Number(d.collected || 0) > 0
      ),
    [daily]
  );

  const handleZoomIn = () => {
    if (totalDays <= 5) return;
    const current = zoomDays === null ? totalDays : Math.min(totalDays, zoomDays);
    const next = Math.max(5, Math.floor(current * 0.7));
    setZoomDays(next);
    setHoveredIdx(null);
  };

  const handleZoomOut = () => {
    if (zoomDays === null) return;
    const next = Math.ceil(zoomDays * 1.4);
    if (next >= totalDays) {
      setZoomDays(null);
      setPanRatio(1);
    } else {
      setZoomDays(next);
    }
    setHoveredIdx(null);
  };

  const headerBlock = (
    <div style={{ marginBlockEnd: 10 }}>
      <h2 className="card-title">{strings.dashboard.salesTrendTitle}</h2>
      <p className="caption" style={{ margin: '2px 0 0' }}>
        {strings.dashboard.salesTrendSubtitle}
      </p>
    </div>
  );

  if (loading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        {headerBlock}
        <div className="chart-svg-wrap" style={{ gap: 12 }}>
          <div className="skeleton" style={{ flex: 1, minHeight: 260, width: '100%' }} />
          <div className="skeleton" style={{ height: 14, width: 120, margin: '0 auto' }} />
        </div>
      </div>
    );
  }

  if (!hasAnySales || visibleData.length === 0) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        {headerBlock}
        <div className="state-box" style={{ flex: 1, paddingBlock: 32 }}>
          <p style={{ margin: 0, fontWeight: 700, fontSize: 16 }}>{strings.dashboard.noSalesPeriod}</p>
          {canCreateSale && (
            <Link to="/sales/new" className="btn btn-primary btn-sm">
              <Plus size={16} />
              {strings.dashboard.newSale}
            </Link>
          )}
        </div>
      </div>
    );
  }

  const width = wrapSize.width;
  const height = wrapSize.height;
  const padLeft = 62;
  const padRight = 16;
  const padTop = 24;
  const padBottom = 30;
  const baselineY = Math.max(padTop + 120, height - padBottom);
  const plotW = Math.max(120, width - padLeft - padRight);
  const plotH = Math.max(80, baselineY - padTop);

  const rawValues = visibleData.map((d) => {
    const direct = Math.max(0, Number(d.sales_direct || 0));
    const credit = Math.max(0, Number(d.sales_credit || 0));
    const totalSales = direct + credit;
    const collected = Math.max(0, Number(d.collected || 0));
    return {
      date: d.date,
      direct,
      credit,
      totalSales,
      collected,
      value: metric === 'collections' ? collected : totalSales,
    };
  });

  const nonZeroValues = rawValues.filter((r) => r.value > 0).map((r) => r.value);
  const avgValue =
    nonZeroValues.length > 0
      ? nonZeroValues.reduce((sum, v) => sum + v, 0) / nonZeroValues.length
      : 0;

  const rawMax = Math.max(...rawValues.map((r) => r.value), avgValue, 1);
  const { max: scaleMax, ticks } = getNiceScale(rawMax);

  const count = rawValues.length;
  const slotW = plotW / Math.max(count, 1);
  const stemW = Math.max(2.8, Math.min(4.5, slotW * 0.16));
  const dotR = Math.max(3.6, Math.min(5.6, slotW * 0.22));

  const points = rawValues.map((r, idx) => {
    const x = padLeft + slotW * (idx + 0.5);
    const ratio = scaleMax > 0 ? Math.min(1, r.value / scaleMax) : 0;
    const barH = r.value > 0 ? Math.max(6, ratio * plotH) : 0;
    const y = baselineY - barH;
    const isAboveAvg = r.value > 0 && r.value >= avgValue;
    return {
      ...r,
      idx,
      x,
      y,
      barH,
      isAboveAvg,
    };
  });

  const latestActiveIdx = (() => {
    for (let i = points.length - 1; i >= 0; i -= 1) {
      if (points[i].value > 0) return i;
    }
    return points.length - 1;
  })();

  const avgY =
    avgValue > 0 ? baselineY - Math.min(1, avgValue / scaleMax) * plotH : null;

  const activePoint = hoveredIdx !== null && points[hoveredIdx] ? points[hoveredIdx] : null;
  const avgLabelText = avgValue > 0 ? formatCompactAxis(avgValue) : '';
  const pillW = Math.max(44, avgLabelText.length * 7.2 + 16);

  const scrubberThumbPct = totalDays > 0 ? Math.max(18, (visibleCount / totalDays) * 100) : 100;
  const scrubberStartPct =
    maxOffset > 0 ? ((100 - scrubberThumbPct) * startOffset) / maxOffset : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      {headerBlock}

      <div className="chart-toolbar" style={{ flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="zoom-controls">
            <button
              type="button"
              className="icon-circle-btn icon-circle-btn-sm"
              onClick={handleZoomIn}
              disabled={totalDays <= 5 || visibleCount <= 5}
              aria-label="Zoom in days"
            >
              <ZoomIn size={16} />
            </button>
            <button
              type="button"
              className="icon-circle-btn icon-circle-btn-sm"
              onClick={handleZoomOut}
              disabled={zoomDays === null}
              aria-label="Zoom out days"
            >
              <ZoomOut size={16} />
            </button>
          </div>

          <SlidingSegmented
            activeKey={metric}
            style={{ padding: 3 }}
            role="group"
            aria-label="Chart metric"
          >
            <button
              type="button"
              className={`segmented-btn ${metric === 'sales' ? 'is-active' : ''}`}
              style={{ minHeight: 28, paddingBlock: 4, paddingInline: 10, fontSize: 12 }}
              onClick={() => setMetric('sales')}
            >
              Sales
            </button>
            <button
              type="button"
              className={`segmented-btn ${metric === 'collections' ? 'is-active' : ''}`}
              style={{ minHeight: 28, paddingBlock: 4, paddingInline: 10, fontSize: 12 }}
              onClick={() => setMetric('collections')}
            >
              {strings.dashboard.cashIn}
            </button>
          </SlidingSegmented>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="caption" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: '#093054',
                boxShadow: '0 0 6px rgba(9, 48, 84, 0.45)',
                display: 'inline-block',
              }}
            />
            Above avg
          </span>
          <span className="caption" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                border: '1.8px solid #7C8B9E',
                background: 'rgba(255,255,255,0.92)',
                display: 'inline-block',
              }}
            />
            Below avg
          </span>
          <span className="caption" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              style={{
                width: 12,
                height: 0,
                borderTop: '1.5px dashed #093054',
                display: 'inline-block',
              }}
            />
            Avg
          </span>
        </div>
      </div>

      <div ref={wrapCallbackRef} className="chart-svg-wrap">
        {activePoint && (
          <div className="chart-tooltip tabular">
            <strong>{formatDisplayDate(activePoint.date)}</strong>
            <span>Sales: {formatMoney(activePoint.totalSales, currency)}</span>
            <span>
              Direct: {formatMoney(activePoint.direct, currency)} · Credit:{' '}
              {formatMoney(activePoint.credit, currency)}
            </span>
            <span>Collected: {formatMoney(activePoint.collected, currency)}</span>
          </div>
        )}

        <svg
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height="100%"
          role="img"
          aria-label={strings.dashboard.salesTrendTitle}
          style={{
            position: 'absolute',
            inset: 0,
            display: 'block',
            width: '100%',
            height: '100%',
            overflow: 'visible',
          }}
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id={`${chartUid}-stem-primary`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#093054" stopOpacity="0.98" />
              <stop offset="56%" stopColor="#144D82" stopOpacity="0.78" />
              <stop offset="100%" stopColor="#144D82" stopOpacity="0.08" />
            </linearGradient>

            <linearGradient id={`${chartUid}-stem-muted`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7C8B9E" stopOpacity="0.78" />
              <stop offset="60%" stopColor="#8A94A6" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#8A94A6" stopOpacity="0.06" />
            </linearGradient>

            <filter id={`${chartUid}-glow-primary`} x="-100%" y="-100%" width="300%" height="300%">
              <feDropShadow
                dx="0"
                dy="0"
                stdDeviation="3"
                floodColor="#093054"
                floodOpacity="0.42"
              />
            </filter>

            <filter id={`${chartUid}-glow-active`} x="-100%" y="-100%" width="300%" height="300%">
              <feDropShadow
                dx="0"
                dy="0"
                stdDeviation="3.4"
                floodColor="#093054"
                floodOpacity="0.48"
              />
            </filter>
          </defs>

          {/* Currency label above Y-axis */}
          <text
            x={padLeft - 10}
            y={10}
            fontSize="9.5"
            fontWeight="700"
            fill="#8A94A6"
            textAnchor="end"
          >
            {currency}
          </text>

          {/* Horizontal Y-axis gridlines & tick labels */}
          {ticks.map((tickVal) => {
            const tickY = baselineY - (tickVal / scaleMax) * plotH;
            const tooCloseToAvg = avgY !== null && Math.abs(tickY - avgY) < 14;
            return (
              <g key={tickVal}>
                <line
                  x1={padLeft}
                  y1={tickY}
                  x2={width - padRight}
                  y2={tickY}
                  stroke={tickVal === 0 ? 'rgba(9, 48, 84, 0.14)' : 'rgba(9, 48, 84, 0.065)'}
                  strokeWidth="1"
                />
                {!tooCloseToAvg && (
                  <text
                    x={padLeft - 10}
                    y={tickY + 3.5}
                    fontSize="10.5"
                    fontWeight="600"
                    fill="#5C6678"
                    textAnchor="end"
                    className="tabular"
                  >
                    {formatCompactAxis(tickVal)}
                  </text>
                )}
              </g>
            );
          })}

          {/* Hover vertical hairline */}
          {activePoint && (
            <line
              x1={activePoint.x}
              y1={padTop}
              x2={activePoint.x}
              y2={baselineY}
              stroke="rgba(9, 48, 84, 0.18)"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          )}

          {/* Average dashed horizontal threshold line */}
          {avgY !== null && (
            <line
              x1={padLeft}
              y1={avgY}
              x2={width - padRight}
              y2={avgY}
              stroke="#093054"
              strokeWidth="1.25"
              strokeDasharray="3 3"
              opacity={0.55}
            />
          )}

          {/* Lollipop stems and circular dots */}
          {points.map((p, i) => {
            const isHovered = hoveredIdx === p.idx;
            const isLatestHighlight = hoveredIdx === null && p.idx === latestActiveIdx && p.value > 0;
            const isWhiteNode = isHovered || isLatestHighlight;
            const r = isHovered ? dotR + 1.2 : dotR;

            return (
              <motion.g
                key={p.date}
                initial={prefersReduced ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={
                  prefersReduced
                    ? { duration: 0 }
                    : { duration: 0.24, delay: Math.min(i * 0.015, 0.25) }
                }
              >
                {p.barH > 0 ? (
                  <>
                    <motion.rect
                      x={p.x - stemW / 2}
                      width={stemW}
                      rx={stemW / 2}
                      fill={
                        p.isAboveAvg
                          ? `url(#${chartUid}-stem-primary)`
                          : `url(#${chartUid}-stem-muted)`
                      }
                      initial={
                        prefersReduced
                          ? { y: p.y, height: p.barH }
                          : { y: baselineY, height: 0 }
                      }
                      animate={{ y: p.y, height: p.barH }}
                      transition={
                        prefersReduced
                          ? { duration: 0 }
                          : {
                              duration: 0.42,
                              delay: Math.min(i * 0.015, 0.22),
                              ease: [0.16, 1, 0.3, 1],
                            }
                      }
                    />

                    {isWhiteNode ? (
                      <motion.circle
                        cx={p.x}
                        r={r}
                        fill="#FFFFFF"
                        stroke="#093054"
                        strokeWidth={2.2}
                        filter={`url(#${chartUid}-glow-active)`}
                        initial={prefersReduced ? { cy: p.y } : { cy: baselineY }}
                        animate={{ cy: p.y }}
                        transition={
                          prefersReduced
                            ? { duration: 0 }
                            : {
                                duration: 0.42,
                                delay: Math.min(i * 0.015, 0.22),
                                ease: [0.16, 1, 0.3, 1],
                              }
                        }
                      />
                    ) : p.isAboveAvg ? (
                      <motion.circle
                        cx={p.x}
                        r={r}
                        fill="#093054"
                        filter={`url(#${chartUid}-glow-primary)`}
                        initial={prefersReduced ? { cy: p.y } : { cy: baselineY }}
                        animate={{ cy: p.y }}
                        transition={
                          prefersReduced
                            ? { duration: 0 }
                            : {
                                duration: 0.42,
                                delay: Math.min(i * 0.015, 0.22),
                                ease: [0.16, 1, 0.3, 1],
                              }
                        }
                      />
                    ) : (
                      <motion.circle
                        cx={p.x}
                        r={Math.max(3, r - 0.5)}
                        fill="rgba(255, 255, 255, 0.94)"
                        stroke="#7C8B9E"
                        strokeWidth={1.9}
                        initial={prefersReduced ? { cy: p.y } : { cy: baselineY }}
                        animate={{ cy: p.y }}
                        transition={
                          prefersReduced
                            ? { duration: 0 }
                            : {
                                duration: 0.42,
                                delay: Math.min(i * 0.015, 0.22),
                                ease: [0.16, 1, 0.3, 1],
                              }
                        }
                      />
                    )}
                  </>
                ) : (
                  <circle
                    cx={p.x}
                    cy={baselineY}
                    r={Math.max(2.2, dotR * 0.55)}
                    fill="rgba(255,255,255,0.85)"
                    stroke="rgba(124, 139, 158, 0.48)"
                    strokeWidth={1.4}
                  />
                )}
              </motion.g>
            );
          })}

          {/* Average pill badge on left Y-axis */}
          {avgY !== null && avgLabelText && (
            <g>
              <rect
                x={Math.max(2, padLeft - 8 - pillW)}
                y={avgY - 10}
                width={pillW}
                height={20}
                rx={7}
                fill="#D7E4F3"
                stroke="rgba(9, 48, 84, 0.35)"
                strokeWidth="1"
              />
              <text
                x={Math.max(2, padLeft - 8 - pillW) + pillW / 2}
                y={avgY + 3.5}
                fontSize="10.5"
                fontWeight="700"
                fill="#0B0B0E"
                textAnchor="middle"
                className="tabular"
              >
                {avgLabelText}
              </text>
            </g>
          )}

          {/* X-axis start and end date labels */}
          {points.length > 0 && (
            <>
              <text x={padLeft} y={height - 6} fontSize="10.5" fill="#5C6678" textAnchor="start">
                {formatShortDate(visibleData[0].date)}
              </text>
              {points.length > 2 && (
                <text
                  x={width - padRight}
                  y={height - 6}
                  fontSize="10.5"
                  fill="#5C6678"
                  textAnchor="end"
                >
                  {formatShortDate(visibleData[visibleData.length - 1].date)}
                </text>
              )}
            </>
          )}

          {/* Invisible hover/tap hit columns */}
          {points.map((p) => (
            <rect
              key={`hit-${p.date}`}
              x={p.x - slotW / 2}
              y={0}
              width={slotW}
              height={baselineY + 14}
              fill="transparent"
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoveredIdx(p.idx)}
              onClick={() => setHoveredIdx((prev) => (prev === p.idx ? null : p.idx))}
            />
          ))}
        </svg>
      </div>

      <div className="scrubber-wrap">
        <div
          className="scrubber-track"
          role="slider"
          aria-label="Pan chart range"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(panRatio * 100)}
          tabIndex={0}
          onClick={(e) => {
            if (maxOffset === 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            setPanRatio(ratio);
          }}
          onKeyDown={(e) => {
            if (maxOffset === 0) return;
            if (e.key === 'ArrowLeft') setPanRatio((r) => Math.max(0, r - 0.2));
            if (e.key === 'ArrowRight') setPanRatio((r) => Math.min(1, r + 0.2));
          }}
        >
          <div
            className="scrubber-thumb"
            style={{
              width: `${scrubberThumbPct}%`,
              insetInlineStart: `${scrubberStartPct}%`,
            }}
          />
        </div>
      </div>
    </div>
  );
}
