import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, ZoomIn, ZoomOut } from 'lucide-react';
import { strings } from '../constants/strings.en';
import { formatDisplayDate, formatMoney, formatShortDate } from '../lib/format';
import type { DashboardDailyPoint } from '../types/database';

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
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
  const [zoomDays, setZoomDays] = useState<number | null>(null);
  const [panRatio, setPanRatio] = useState<number>(1);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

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

  const daysWithSales = useMemo(
    () =>
      visibleData
        .map((d, idx) => {
          const direct = Number(d.sales_direct || 0);
          const credit = Number(d.sales_credit || 0);
          return { ...d, idx, direct, credit, totalSales: direct + credit };
        })
        .filter((d) => d.totalSales > 0),
    [visibleData]
  );

  const showBestSlowest = daysWithSales.length >= 3;

  const bestDay = useMemo(() => {
    if (!showBestSlowest) return null;
    return daysWithSales.reduce(
      (best, cur) => (cur.totalSales >= best.totalSales ? cur : best),
      daysWithSales[0]
    );
  }, [daysWithSales, showBestSlowest]);

  const slowestDay = useMemo(() => {
    if (!showBestSlowest || !bestDay) return null;
    const candidates = daysWithSales.filter((d) => d.idx !== bestDay.idx);
    if (candidates.length === 0) return null;
    return candidates.reduce(
      (min, cur) => (cur.totalSales <= min.totalSales ? cur : min),
      candidates[0]
    );
  }, [daysWithSales, bestDay, showBestSlowest]);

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
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'space-between' }}>
        {headerBlock}
        <div className="chart-svg-wrap" style={{ gap: 12 }}>
          <div className="skeleton" style={{ flex: 1, minHeight: 210, width: '100%' }} />
          <div className="skeleton" style={{ height: 14, width: 120, margin: '0 auto' }} />
        </div>
      </div>
    );
  }

  if (!hasAnySales || visibleData.length === 0) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'space-between' }}>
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

  const width = 660;
  const height = 224;
  const padLeft = 18;
  const padRight = 18;
  const padTop = 36;
  const baselineY = 182;
  const plotW = width - padLeft - padRight;
  const plotH = baselineY - padTop;

  const maxVal = Math.max(
    ...visibleData.map((d) =>
      Math.max(
        Number(d.sales_direct || 0) + Number(d.sales_credit || 0),
        Number(d.collected || 0)
      )
    ),
    1
  );
  const count = visibleData.length;
  const stepX = count > 1 ? plotW / (count - 1) : plotW / 2;
  const barWidth = Math.max(4, Math.min(11, (plotW / Math.max(count, 1)) * 0.38));

  const points = visibleData.map((d, idx) => {
    const direct = Math.max(0, Number(d.sales_direct || 0));
    const credit = Math.max(0, Number(d.sales_credit || 0));
    const totalSales = direct + credit;
    const collected = Math.max(0, Number(d.collected || 0));

    const x = count === 1 ? padLeft + plotW / 2 : padLeft + idx * stepX;
    const directH = (direct / maxVal) * plotH;
    const creditH = (credit / maxVal) * plotH;
    const totalY = baselineY - directH - creditH;
    const collectedY = baselineY - (collected / maxVal) * plotH;

    return {
      x,
      directH,
      creditH,
      directY: baselineY - directH,
      creditY: totalY,
      totalY,
      collectedY,
      direct,
      credit,
      totalSales,
      collected,
      date: d.date,
      idx,
    };
  });

  const salesCurvePath = buildSmoothPath(points.map((p) => ({ x: p.x, y: p.totalY })));
  const collectedLinePath = buildSmoothPath(points.map((p) => ({ x: p.x, y: p.collectedY })));
  const activePoint = hoveredIdx !== null && points[hoveredIdx] ? points[hoveredIdx] : null;

  const scrubberThumbPct = totalDays > 0 ? Math.max(18, (visibleCount / totalDays) * 100) : 100;
  const scrubberStartPct =
    maxOffset > 0 ? ((100 - scrubberThumbPct) * startOffset) / maxOffset : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'space-between' }}>
      {headerBlock}
      <div className="chart-toolbar">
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

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="caption" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: 2,
                background: 'rgba(11,11,14,0.28)',
                display: 'inline-block',
              }}
            />
            {strings.dashboard.directSales}
          </span>
          <span className="caption" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: 2,
                background: 'rgba(11,11,14,0.12)',
                display: 'inline-block',
              }}
            />
            {strings.dashboard.creditSales}
          </span>
          <span className="caption" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span
              style={{
                width: 10,
                height: 2,
                background: '#34D058',
                display: 'inline-block',
              }}
            />
            {strings.dashboard.cashIn}
          </span>
        </div>
      </div>

      <div className="chart-svg-wrap">
        {activePoint && (
          <div className="chart-tooltip tabular">
            <strong>{formatDisplayDate(activePoint.date)}</strong>
            <span>Direct: {formatMoney(activePoint.direct, currency)}</span>
            <span>Credit: {formatMoney(activePoint.credit, currency)}</span>
            <span>Collected: {formatMoney(activePoint.collected, currency)}</span>
          </div>
        )}

        <svg
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height="100%"
          role="img"
          aria-label={strings.dashboard.salesTrendTitle}
          style={{ overflow: 'visible', maxHeight: 340 }}
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <line
            x1={padLeft}
            y1={baselineY}
            x2={width - padRight}
            y2={baselineY}
            stroke="rgba(11,11,14,0.08)"
            strokeWidth="1"
          />

          {/* Stacked bars: direct (bottom, darker) + credit (top, lighter) */}
          {points.map((p) => {
            const isHovered = hoveredIdx === p.idx;
            return (
              <g key={p.date}>
                {p.directH > 0 && (
                  <rect
                    x={p.x - barWidth / 2}
                    y={p.directY}
                    width={barWidth}
                    height={p.directH}
                    rx={p.creditH === 0 ? 3 : 0}
                    fill={isHovered ? '#0B0B0E' : 'rgba(11, 11, 14, 0.26)'}
                  />
                )}
                {p.creditH > 0 && (
                  <rect
                    x={p.x - barWidth / 2}
                    y={p.creditY}
                    width={barWidth}
                    height={p.creditH}
                    rx={3}
                    fill={isHovered ? '#4B5563' : 'rgba(11, 11, 14, 0.11)'}
                  />
                )}
                <circle
                  cx={p.x}
                  cy={baselineY + 12}
                  r={isHovered ? 3.5 : 2}
                  fill={isHovered ? '#0B0B0E' : '#B7BFCC'}
                />
              </g>
            );
          })}

          {/* Collected line */}
          {points.length > 1 && (
            <path
              d={collectedLinePath}
              fill="none"
              stroke="#34D058"
              strokeWidth="2"
              strokeDasharray="4 3"
              strokeLinecap="round"
            />
          )}

          {/* Total sales smooth curve */}
          {points.length > 1 && (
            <path
              d={salesCurvePath}
              fill="none"
              stroke="#0B0B0E"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          )}

          {/* Best day marker */}
          {bestDay && points[bestDay.idx] && (
            <g>
              <line
                x1={points[bestDay.idx].x}
                y1={points[bestDay.idx].totalY}
                x2={points[bestDay.idx].x}
                y2={baselineY}
                stroke="#34D058"
                strokeWidth="1.6"
                strokeDasharray="4 4"
              />
              <circle
                cx={points[bestDay.idx].x}
                cy={points[bestDay.idx].totalY}
                r="5.5"
                fill="#34D058"
                stroke="#FFFFFF"
                strokeWidth="2"
              />
              <text
                x={points[bestDay.idx].x}
                y={Math.max(14, points[bestDay.idx].totalY - 12)}
                textAnchor={
                  points[bestDay.idx].x < 80
                    ? 'start'
                    : points[bestDay.idx].x > width - 80
                      ? 'end'
                      : 'middle'
                }
                fontSize="11"
                fontWeight="700"
                fill="#148F4B"
              >
                {strings.dashboard.bestDay}
              </text>
            </g>
          )}

          {/* Slowest day marker */}
          {slowestDay && points[slowestDay.idx] && (
            <g>
              <polygon
                points={`${points[slowestDay.idx].x},${points[slowestDay.idx].totalY - 6} ${
                  points[slowestDay.idx].x - 5.5
                },${points[slowestDay.idx].totalY + 4} ${points[slowestDay.idx].x + 5.5},${
                  points[slowestDay.idx].totalY + 4
                }`}
                fill="#F59E0B"
                stroke="#FFFFFF"
                strokeWidth="1.5"
              />
              <text
                x={points[slowestDay.idx].x}
                y={Math.max(26, points[slowestDay.idx].totalY - 11)}
                textAnchor={
                  points[slowestDay.idx].x < 80
                    ? 'start'
                    : points[slowestDay.idx].x > width - 80
                      ? 'end'
                      : 'middle'
                }
                fontSize="11"
                fontWeight="700"
                fill="#B45309"
              >
                {strings.dashboard.slowestDay}
              </text>
            </g>
          )}

          {points.length > 0 && (
            <>
              <text x={padLeft} y={height - 4} fontSize="10.5" fill="#8A94A6" textAnchor="start">
                {formatShortDate(visibleData[0].date)}
              </text>
              {points.length > 2 && (
                <text
                  x={width - padRight}
                  y={height - 4}
                  fontSize="10.5"
                  fill="#8A94A6"
                  textAnchor="end"
                >
                  {formatShortDate(visibleData[visibleData.length - 1].date)}
                </text>
              )}
            </>
          )}

          {points.map((p) => {
            const hitW = Math.max(16, plotW / Math.max(count, 1));
            return (
              <rect
                key={`hit-${p.date}`}
                x={p.x - hitW / 2}
                y={0}
                width={hitW}
                height={baselineY + 20}
                fill="transparent"
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setHoveredIdx(p.idx)}
                onClick={() => setHoveredIdx((prev) => (prev === p.idx ? null : p.idx))}
              />
            );
          })}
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
