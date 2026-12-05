import type { ViewBand } from '@enterarch/archimate-core';

/**
 * Domain-band backgrounds and labels drawn beneath a view (EnterArch projection, not ArchiMate
 * notation). Shared by the Studio explorer, the Modeler and the published viewer so the band
 * backdrop looks the same everywhere. Pass `onToggle` to make collapsed bands expandable.
 */
export function BandUnderlay({ bands, onToggle }: { bands: readonly ViewBand[]; onToggle?: (domain: ViewBand['domain']) => void }) {
  return (
    <g className="am-bands" aria-hidden={onToggle ? undefined : true}>
      {bands.map((b) => (
        <g key={b.domain}>
          <rect x={b.box.x} y={b.box.y} width={b.box.w} height={b.box.h} rx={6} style={{ fill: 'var(--bg-subtle)', stroke: 'var(--border)' }} strokeWidth={1} />
          <text x={b.box.x + 10} y={b.box.y + 16} fontSize={11} fontWeight={600} style={{ fill: 'var(--text-muted)', fontFamily: 'var(--font-sans)' }}>
            {b.name.toUpperCase()} · {b.count}
          </text>
          {b.collapsed && (
            <g
              role={onToggle ? 'button' : undefined}
              tabIndex={onToggle ? 0 : undefined}
              aria-label={onToggle ? `Expand ${b.name}: ${b.count} elements` : undefined}
              style={{ cursor: onToggle ? 'pointer' : undefined }}
              onClick={onToggle ? () => onToggle(b.domain) : undefined}
              onKeyDown={onToggle ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onToggle(b.domain)) : undefined}
            >
              <rect x={b.box.x + 12} y={b.box.y + 26} width={Math.max(120, b.box.w - 24)} height={Math.max(28, b.box.h - 38)} rx={4} strokeDasharray="4 3" style={{ fill: 'var(--bg-elevated)', stroke: 'var(--border-strong)' }} />
              <text x={b.box.x + 24} y={b.box.y + 26 + Math.max(28, b.box.h - 38) / 2 + 4} fontSize={12} style={{ fill: 'var(--text-muted)', fontFamily: 'var(--font-sans)' }}>
                {b.count} element{b.count === 1 ? '' : 's'} collapsed{onToggle ? ' — click to expand' : ''}
              </text>
            </g>
          )}
        </g>
      ))}
    </g>
  );
}
