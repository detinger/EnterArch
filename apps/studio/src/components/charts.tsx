import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

/**
 * Small SVG chart kit for run results (PLAN.md 2.7). Mark specs follow the dataviz method:
 * 2px lines, bars with 4px rounded data ends square at the baseline and a 2px surface gap,
 * hairline recessive grid, text in text tokens (never the series colour), a legend for two or
 * more series, and a hover/keyboard tooltip. Every chart sits next to a table with its data.
 */

const M = { top: 16, right: 20, bottom: 40, left: 56 };

export function useElementWidth<T extends HTMLElement>(fallback = 640) {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(Math.max(240, Math.floor(el.getBoundingClientRect().width)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Round tick values: steps of 1, 2 or 5 × 10^k covering [min, max]. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (max <= min) max = min + 1;
  const raw = (max - min) / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const start = Math.floor(min / step + 1e-9) * step;
  const out: number[] = [];
  for (let v = start; v <= max + step * 1e-6; v += step) out.push(Number(v.toPrecision(12)));
  if (out.at(-1)! < max) out.push(Number((out.at(-1)! + step).toPrecision(12)));
  return out;
}

/** Full figures under 10,000, compact (10K, 2.5M) above; one style per axis. */
export function formatTick(v: number, ticks: number[]): string {
  const big = Math.max(...ticks.map(Math.abs)) >= 10_000;
  if (big) {
    const abs = Math.abs(v);
    if (abs >= 1e9) return `${+(v / 1e9).toFixed(1)}B`;
    if (abs >= 1e6) return `${+(v / 1e6).toFixed(1)}M`;
    if (abs >= 1e3) return `${+(v / 1e3).toFixed(1)}K`;
  }
  const decimals = ticks.length > 1 ? Math.max(0, -Math.floor(Math.log10(Math.abs(ticks[1] - ticks[0]) || 1))) : 0;
  return v.toLocaleString(undefined, { maximumFractionDigits: Math.min(4, decimals) });
}

/** Marker labels sit right of their line, or left of it when they would run past the plot's right edge. */
function MarkerLabel({ x, y, right, label }: { x: number; y: number; right: number; label: string }) {
  const flip = x + 8 + label.length * 6.2 > right;
  return (
    <text x={flip ? x - 4 : x + 4} y={y} textAnchor={flip ? 'end' : 'start'} className="chart__tick">
      {label}
    </text>
  );
}

const fmt = (v: number) => (Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 3 }));

/** Bar/column path with 4px rounded data end and square baseline. */
function columnPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0 || w <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function Axes({ w, h, xTicks, yTicks, sx, sy, xLabel, yLabel }: { w: number; h: number; xTicks: number[]; yTicks: number[]; sx: (v: number) => number; sy: (v: number) => number; xLabel: string; yLabel: string }) {
  return (
    <g className="chart__axes" aria-hidden="true">
      {yTicks.map((t) => (
        <g key={`y${t}`}>
          <line x1={M.left} x2={w - M.right} y1={sy(t)} y2={sy(t)} className="chart__grid" />
          <text x={M.left - 8} y={sy(t)} dy="0.32em" textAnchor="end" className="chart__tick">
            {formatTick(t, yTicks)}
          </text>
        </g>
      ))}
      <line x1={M.left} x2={w - M.right} y1={h - M.bottom} y2={h - M.bottom} className="chart__axis" />
      {xTicks.map((t) => (
        <text key={`x${t}`} x={sx(t)} y={h - M.bottom + 16} textAnchor="middle" className="chart__tick">
          {formatTick(t, xTicks)}
        </text>
      ))}
      <text x={(M.left + w - M.right) / 2} y={h - 6} textAnchor="middle" className="chart__label">
        {xLabel}
      </text>
      <text transform={`translate(14 ${(M.top + h - M.bottom) / 2}) rotate(-90)`} textAnchor="middle" className="chart__label">
        {yLabel}
      </text>
    </g>
  );
}

function Tip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const left = Math.min(Math.max(8, x + 12), width - 200);
  return (
    <div className="chart__tip" style={{ left, top: Math.max(0, y - 8) }} role="status">
      {children}
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string; kind?: 'line' | 'swatch' | 'band' }[] }) {
  return (
    <div className="chart__legend">
      {items.map((i) => (
        <span key={i.label}>
          <span className={`chart__key chart__key--${i.kind ?? 'line'}`} style={{ background: i.color }} aria-hidden="true" />
          {i.label}
        </span>
      ))}
    </div>
  );
}

/* ── Line chart (optional step interpolation, band and vertical markers) ── */

export interface LineSeries {
  id: string;
  label: string;
  color: string;
  points: { x: number; y: number }[];
}

export function LineChart({
  title,
  series,
  band,
  xLabel,
  yLabel,
  height = 260,
  yDomain,
  step = false,
  markers = [],
  endLabels = false,
  xUnit = '',
  yUnit = '',
  hideLegend = false,
}: {
  /** Set when a shared legend above several charts already names the series. */
  hideLegend?: boolean;
  title: string;
  series: LineSeries[];
  band?: { label: string; color: string; points: { x: number; low: number; high: number }[] };
  xLabel: string;
  yLabel: string;
  height?: number;
  yDomain?: [number, number];
  step?: boolean;
  markers?: { x: number; label: string }[];
  endLabels?: boolean;
  xUnit?: string;
  yUnit?: string;
}) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const right = endLabels && series.length <= 4 ? 96 : M.right;
  const xs = useMemo(() => [...new Set(series.flatMap((s) => s.points.map((p) => p.x)).concat(band?.points.map((p) => p.x) ?? []))].sort((a, b) => a - b), [series, band]);
  const allY = series.flatMap((s) => s.points.map((p) => p.y)).concat(band ? band.points.flatMap((p) => [p.low, p.high]) : []);
  const xTicks = niceTicks(xs[0] ?? 0, xs.at(-1) ?? 1, Math.max(2, Math.floor(width / 110)));
  const yTicks = niceTicks(yDomain?.[0] ?? Math.min(0, ...allY), yDomain?.[1] ?? Math.max(1e-9, ...allY), 5);
  const [x0, x1] = [xTicks[0], xTicks.at(-1)!];
  const [y0, y1] = [yTicks[0], yTicks.at(-1)!];
  const sx = (v: number) => M.left + ((v - x0) / (x1 - x0 || 1)) * (width - M.left - right);
  const sy = (v: number) => height - M.bottom - ((v - y0) / (y1 - y0 || 1)) * (height - M.top - M.bottom);
  const path = (pts: { x: number; y: number }[]) =>
    pts
      .map((p, i) => {
        const X = sx(p.x).toFixed(1);
        const Y = sy(p.y).toFixed(1);
        if (i === 0) return `M${X},${Y}`;
        return step ? `H${X}V${Y}` : `L${X},${Y}`;
      })
      .join('');
  const bandPath = band?.points.length
    ? `M${band.points.map((p) => `${sx(p.x).toFixed(1)},${sy(p.high).toFixed(1)}`).join('L')}L${[...band.points]
        .reverse()
        .map((p) => `${sx(p.x).toFixed(1)},${sy(p.low).toFixed(1)}`)
        .join('L')}Z`
    : '';
  const nearest = (pts: { x: number }[], x: number) => {
    let best = -1;
    for (let i = 0; i < pts.length; i++) {
      if (step ? pts[i].x <= x : true) {
        if (best < 0 || Math.abs(pts[i].x - x) < Math.abs(pts[best].x - x) || (step && pts[i].x <= x)) best = i;
      }
    }
    return best;
  };
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const v = x0 + ((e.clientX - box.left) / box.width) * (x1 - x0);
    let idx = 0;
    for (let i = 0; i < xs.length; i++) if (Math.abs(xs[i] - v) < Math.abs(xs[idx] - v)) idx = i;
    setHover(idx);
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'ArrowRight') setHover((h) => Math.min(xs.length - 1, (h ?? -1) + 1));
    else if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? xs.length) - 1));
    else if (e.key === 'Escape') setHover(null);
    else return;
    e.preventDefault();
  };
  const hx = hover !== null ? xs[hover] : null;

  return (
    <figure className="chart" ref={ref}>
      <figcaption className="chart__title">{title}</figcaption>
      {series.length > 1 && !hideLegend && <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} />}
      <div className="chart__plot">
        <svg width={width} height={height} role="img" aria-label={`${title}. Use the arrow keys to read values; the table below lists all data.`} tabIndex={0} onKeyDown={onKey} onBlur={() => setHover(null)}>
          <Axes w={width} h={height} xTicks={xTicks} yTicks={yTicks} sx={sx} sy={sy} xLabel={xLabel} yLabel={yLabel} />
          {bandPath && <path d={bandPath} fill={band!.color} opacity={0.12} />}
          {markers.map((m) => (
            <g key={m.label} aria-hidden="true">
              <line x1={sx(m.x)} x2={sx(m.x)} y1={M.top} y2={height - M.bottom} className="chart__marker" />
              <MarkerLabel x={sx(m.x)} y={M.top + 10} right={width - right} label={m.label} />
            </g>
          ))}
          {series.map((s) => (
            <path key={s.id} d={path(s.points)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {endLabels &&
            series.length <= 4 &&
            series.map((s) => {
              const last = s.points.at(-1);
              return last ? (
                <g key={`end-${s.id}`} aria-hidden="true">
                  <circle cx={sx(last.x)} cy={sy(last.y)} r={4} fill={s.color} stroke="var(--chart-surface)" strokeWidth={2} />
                  <text x={sx(last.x) + 8} y={sy(last.y)} dy="0.32em" className="chart__tick">
                    {s.label}
                  </text>
                </g>
              ) : null;
            })}
          {hx !== null && (
            <g aria-hidden="true">
              <line x1={sx(hx)} x2={sx(hx)} y1={M.top} y2={height - M.bottom} className="chart__crosshair" />
              {series.map((s) => {
                const i = nearest(s.points, hx);
                const p = s.points[i];
                return p ? <circle key={s.id} cx={sx(hx)} cy={sy(p.y)} r={4} fill={s.color} stroke="var(--chart-surface)" strokeWidth={2} /> : null;
              })}
            </g>
          )}
          <rect x={M.left} y={M.top} width={Math.max(0, width - M.left - right)} height={Math.max(0, height - M.top - M.bottom)} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
        </svg>
        {hx !== null && (
          <Tip x={sx(hx)} y={M.top} width={width}>
            <strong>
              {xLabel}: {fmt(hx)} {xUnit}
            </strong>
            {series.map((s) => {
              const p = s.points[nearest(s.points, hx)];
              return p ? (
                <div key={s.id}>
                  <span className="chart__key chart__key--line" style={{ background: s.color }} aria-hidden="true" /> {s.label}: {fmt(p.y)} {yUnit}
                </div>
              ) : null;
            })}
            {band &&
              (() => {
                const b = band.points[nearest(band.points, hx)];
                return b ? (
                  <div>
                    {band.label}: {fmt(b.low)} – {fmt(b.high)} {yUnit}
                  </div>
                ) : null;
              })()}
          </Tip>
        )}
      </div>
    </figure>
  );
}

/* ── Histogram (adjacent columns with a 2px surface gap) ── */

export function Histogram({ title, bins, total, xLabel, unit, markers = [], height = 260 }: { title: string; bins: { x0: number; x1: number; count: number }[]; total: number; xLabel: string; unit: string; markers?: { x: number; label: string }[]; height?: number }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const share = (c: number) => (total > 0 ? (c / total) * 100 : 0);
  const lo = bins[0]?.x0 ?? 0;
  const hi = bins.at(-1)?.x1 ?? 1;
  const xTicks = niceTicks(lo, hi, Math.max(2, Math.floor(width / 110)));
  const yTicks = niceTicks(0, Math.max(1e-9, ...bins.map((b) => share(b.count))), 4);
  const [x0, x1] = [Math.min(xTicks[0], lo), Math.max(xTicks.at(-1)!, hi)];
  const sx = (v: number) => M.left + ((v - x0) / (x1 - x0 || 1)) * (width - M.left - M.right);
  const sy = (v: number) => height - M.bottom - (v / (yTicks.at(-1)! || 1)) * (height - M.top - M.bottom);
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'ArrowRight') setHover((h) => Math.min(bins.length - 1, (h ?? -1) + 1));
    else if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? bins.length) - 1));
    else if (e.key === 'Escape') setHover(null);
    else return;
    e.preventDefault();
  };
  const hb = hover !== null ? bins[hover] : null;
  return (
    <figure className="chart" ref={ref}>
      <figcaption className="chart__title">{title}</figcaption>
      <div className="chart__plot">
        <svg width={width} height={height} role="img" aria-label={`${title}. Use the arrow keys to read bins; the table below lists the quantiles.`} tabIndex={0} onKeyDown={onKey} onBlur={() => setHover(null)}>
          <Axes w={width} h={height} xTicks={xTicks.filter((t) => t >= x0 && t <= x1)} yTicks={yTicks} sx={sx} sy={sy} xLabel={xLabel} yLabel="Share of samples (%)" />
          {bins.map((b, i) => {
            const x = sx(b.x0) + 1;
            const w = Math.max(1, sx(b.x1) - sx(b.x0) - 2);
            const y = sy(share(b.count));
            return (
              <g key={i}>
                <path d={columnPath(x, y, w, height - M.bottom - y)} fill="var(--chart-1)" opacity={hover === null || hover === i ? 1 : 0.55} />
                <rect x={sx(b.x0)} y={M.top} width={Math.max(1, sx(b.x1) - sx(b.x0))} height={height - M.top - M.bottom} fill="transparent" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} />
              </g>
            );
          })}
          {markers.map((m) => (
            <g key={m.label} aria-hidden="true" pointerEvents="none">
              <line x1={sx(m.x)} x2={sx(m.x)} y1={M.top} y2={height - M.bottom} className="chart__marker" />
              <MarkerLabel x={sx(m.x)} y={M.top + 10} right={width - M.right} label={m.label} />
            </g>
          ))}
        </svg>
        {hb && (
          <Tip x={sx(hb.x1)} y={sy(share(hb.count))} width={width}>
            <strong>
              {fmt(hb.x0)} – {fmt(hb.x1)} {unit}
            </strong>
            <div>
              {hb.count.toLocaleString()} samples ({share(hb.count).toFixed(1)}%)
            </div>
          </Tip>
        )}
      </div>
    </figure>
  );
}

/* ── Gantt (one bar per row; optional highlighted rows and vertical markers) ── */

export interface GanttRow {
  id: string;
  label: string;
  start: number | null;
  end: number | null;
  highlight?: boolean;
  detail?: string;
}

export function Gantt({ title, rows, xLabel, unit, markers = [], highlightLabel, rowHeight = 26 }: { title: string; rows: GanttRow[]; xLabel: string; unit: string; markers?: { x: number; label: string }[]; highlightLabel?: string; rowHeight?: number }) {
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const labelW = Math.min(220, Math.max(120, Math.floor(width * 0.28)));
  const times = rows.flatMap((r) => [r.start, r.end]).filter((t): t is number => t !== null).concat(markers.map((m) => m.x));
  const xTicks = niceTicks(Math.min(0, ...times), Math.max(1, ...times), Math.max(2, Math.floor((width - labelW) / 110)));
  const [x0, x1] = [xTicks[0], xTicks.at(-1)!];
  const top = markers.length ? 22 : 6;
  const height = top + rows.length * rowHeight + 40;
  const sx = (v: number) => labelW + ((v - x0) / (x1 - x0 || 1)) * (width - labelW - M.right);
  const bottom = height - 40;
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'ArrowDown') setHover((h) => Math.min(rows.length - 1, (h ?? -1) + 1));
    else if (e.key === 'ArrowUp') setHover((h) => Math.max(0, (h ?? rows.length) - 1));
    else if (e.key === 'Escape') setHover(null);
    else return;
    e.preventDefault();
  };
  const hr = hover !== null ? rows[hover] : null;
  return (
    <figure className="chart" ref={ref}>
      <figcaption className="chart__title">{title}</figcaption>
      {highlightLabel && rows.some((r) => r.highlight) && (
        <Legend
          items={[
            { label: 'Scheduled', color: 'var(--chart-1)', kind: 'swatch' },
            { label: highlightLabel, color: 'var(--chart-2)', kind: 'swatch' },
          ]}
        />
      )}
      <div className="chart__plot">
        <svg width={width} height={height} role="img" aria-label={`${title}. Use the up and down arrow keys to read rows; the table lists all data.`} tabIndex={0} onKeyDown={onKey} onBlur={() => setHover(null)}>
          <g aria-hidden="true">
            {xTicks.map((t) => (
              <g key={t}>
                <line x1={sx(t)} x2={sx(t)} y1={top} y2={bottom} className="chart__grid" />
                <text x={sx(t)} y={bottom + 16} textAnchor="middle" className="chart__tick">
                  {formatTick(t, xTicks)}
                </text>
              </g>
            ))}
            <text x={(labelW + width - M.right) / 2} y={height - 6} textAnchor="middle" className="chart__label">
              {xLabel}
            </text>
          </g>
          {rows.map((r, i) => {
            const y = top + i * rowHeight;
            const scheduled = r.start !== null && r.end !== null;
            const bx = scheduled ? sx(r.start!) : 0;
            const bw = scheduled ? Math.max(3, sx(r.end!) - sx(r.start!)) : 0;
            return (
              <g key={r.id} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
                <rect x={0} y={y} width={width} height={rowHeight} fill={hover === i ? 'var(--bg-hover)' : 'transparent'} />
                <text x={labelW - 8} y={y + rowHeight / 2} dy="0.32em" textAnchor="end" className="chart__tick">
                  {r.label.length > 28 ? `${r.label.slice(0, 27)}…` : r.label}
                </text>
                {scheduled ? (
                  <rect x={bx} y={y + 6} width={bw} height={rowHeight - 12} rx={4} fill={r.highlight ? 'var(--chart-2)' : 'var(--chart-1)'} />
                ) : (
                  <text x={labelW + 4} y={y + rowHeight / 2} dy="0.32em" className="chart__tick chart__tick--muted">
                    not scheduled
                  </text>
                )}
              </g>
            );
          })}
          {markers.map((m) => (
            <g key={m.label} aria-hidden="true" pointerEvents="none">
              <line x1={sx(m.x)} x2={sx(m.x)} y1={top - 4} y2={bottom} className="chart__marker" />
              <MarkerLabel x={sx(m.x)} y={12} right={width - M.right} label={m.label} />
            </g>
          ))}
        </svg>
        {hr && (
          <Tip x={hr.end !== null ? sx(hr.end) : labelW} y={top + (hover ?? 0) * rowHeight} width={width}>
            <strong>{hr.label}</strong>
            <div>{hr.start !== null && hr.end !== null ? `${fmt(hr.start)} → ${fmt(hr.end)} ${unit} (${fmt(hr.end - hr.start)} ${unit})` : 'Not scheduled'}</div>
            {hr.highlight && highlightLabel && <div>{highlightLabel}</div>}
            {hr.detail && <div className="muted">{hr.detail}</div>}
          </Tip>
        )}
      </div>
    </figure>
  );
}
