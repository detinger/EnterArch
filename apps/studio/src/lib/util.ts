import { NOTATION_THEMES, type NotationTheme } from '@enterarch/archimate-notation';
import { renderViewSvg } from '@enterarch/archimate-renderer';
import type { Project, View } from '@enterarch/archimate-core';
import { useStudio } from '../state/store.ts';

export function useNotationTheme(): NotationTheme {
  const theme = useStudio((s) => s.theme);
  return NOTATION_THEMES[theme];
}

/** Studio version recorded in published files and exports. */
export const APP_VERSION = '0.1.0';

export function downloadText(filename: string, text: string, mime = 'text/plain'): void {
  downloadBlob(filename, new Blob([text], { type: `${mime};charset=utf-8` }));
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function slug(text: string, fallback = 'enterarch'): string {
  const s = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return s || fallback;
}

export function exportViewSvg(project: Project, view: View, theme: 'light' | 'print'): void {
  downloadText(`${slug(view.name)}${theme === 'print' ? '-print' : ''}.svg`, renderViewSvg(project, view, NOTATION_THEMES[theme]), 'image/svg+xml');
}

export async function exportViewPng(project: Project, view: View, scale = 2): Promise<void> {
  const svg = renderViewSvg(project, view, NOTATION_THEMES.light);
  const m = svg.match(/width="(\d+)" height="(\d+)"/);
  const w = Number(m?.[1] ?? 800);
  const h = Number(m?.[2] ?? 600);
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not rasterize the view.'));
    img.src = url;
  });
  const canvas = document.createElement('canvas');
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, w, h);
  URL.revokeObjectURL(url);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  if (blob) downloadBlob(`${slug(view.name)}.png`, blob);
}

export function isTextInput(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export function formatNumber(v: number, digits = 2): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(digits);
}

export function csvCell(v: unknown): string {
  let s = v === undefined || v === null ? '' : String(v);
  // Neutralise spreadsheet formula injection in text cells (numbers stay numbers).
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !Number.isFinite(Number(s))) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\n');
}

/**
 * Scroll only the shell's scroll container (#main) so `el` is in view. Element.scrollIntoView
 * would also scroll the document root, which moves the shell header out of view.
 */
export function revealInMain(el: HTMLElement | null, mode: 'start' | 'nearest', offset = 16): void {
  const main = el?.closest<HTMLElement>('#main');
  if (!el || !main) return;
  const r = el.getBoundingClientRect();
  const m = main.getBoundingClientRect();
  let delta: number | null = null;
  if (mode === 'start' || r.top < m.top) delta = r.top - m.top - offset;
  else if (r.bottom > m.bottom) delta = Math.min(r.top - m.top - offset, r.bottom - m.bottom + offset);
  if (delta === null) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  main.scrollTo({ top: main.scrollTop + delta, behavior: reduce ? 'auto' : 'smooth' });
}
