import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

export const INSPECTOR_MIN_WIDTH = 280;
export const INSPECTOR_DEFAULT_WIDTH = 420;
/** Largest share of the modeler body the inspector may take, so the canvas keeps room (matches the CSS cap). */
export const INSPECTOR_MAX_SHARE = 0.6;
const STEP = 16;
const KEY = 'enterarch.modeler.inspectorWidth';

/** Inspector width in px, persisted per browser; null means the CSS default. */
export function useInspectorWidth(): [number | null, (w: number | null) => void] {
  const [width, setWidth] = useState<number | null>(() => {
    try {
      const v = Number(localStorage.getItem(KEY));
      return Number.isFinite(v) && v >= INSPECTOR_MIN_WIDTH ? v : null;
    } catch {
      return null;
    }
  });
  const set = useCallback((w: number | null) => {
    setWidth(w);
    try {
      if (w === null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, String(Math.round(w)));
    } catch {
      /* storage unavailable: keep it for this session only */
    }
  }, []);
  return [width, set];
}

/**
 * Vertical splitter on the inspector's left edge (WAI-ARIA window splitter pattern): drag to
 * resize, arrow keys move it in 16 px steps, Home/End jump to the limits, double-click or
 * Enter resets the default width.
 */
export function PaneResizer({ width, onChange, container }: { width: number | null; onChange: (w: number | null) => void; container: () => HTMLElement | null }) {
  const drag = useRef<{ startX: number; startW: number } | null>(null);
  const frame = useRef<number | null>(null);
  const pending = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const limits = () => {
    const body = container()?.getBoundingClientRect().width ?? 1200;
    return { min: INSPECTOR_MIN_WIDTH, max: Math.max(INSPECTOR_MIN_WIDTH, Math.floor(body * INSPECTOR_MAX_SHARE)) };
  };
  const current = () => width ?? (container()?.querySelector<HTMLElement>('#modeler-inspector')?.getBoundingClientRect().width || INSPECTOR_DEFAULT_WIDTH);
  const clamp = (w: number) => {
    const { min, max } = limits();
    return Math.round(Math.min(max, Math.max(min, w)));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startX: e.clientX, startW: current() };
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    // The inspector is on the right: moving the handle left makes it wider. One update per
    // animation frame keeps the canvas's resize observers from looping.
    pending.current = clamp(drag.current.startW + (drag.current.startX - e.clientX));
    if (frame.current === null)
      frame.current = requestAnimationFrame(() => {
        frame.current = null;
        if (pending.current !== null) onChange(pending.current);
      });
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    if (pending.current !== null) onChange(pending.current);
    pending.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const { min, max } = limits();
    const w = current();
    const next =
      e.key === 'ArrowLeft' ? w + STEP : e.key === 'ArrowRight' ? w - STEP : e.key === 'Home' ? min : e.key === 'End' ? max : e.key === 'Enter' ? null : undefined;
    if (next === undefined) return;
    e.preventDefault();
    onChange(next === null ? null : clamp(next));
  };
  const { min, max } = limits();

  return (
    <div
      className={`pane-resizer${dragging ? ' is-dragging' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize inspector"
      aria-controls="modeler-inspector"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(current())}
      tabIndex={0}
      title="Drag to resize the inspector · double-click to reset"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => onChange(null)}
      onKeyDown={onKeyDown}
    />
  );
}
