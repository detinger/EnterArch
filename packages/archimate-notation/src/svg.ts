/**
 * Framework-neutral SVG description. The notation registry and renderer produce
 * SvgNode trees; adapters turn them into React elements (editor, viewer, palette) or
 * strings (SVG export, print, thumbnails). One description → identical geometry on
 * every surface (STYLE.md 8, “Rendering parity”).
 *
 * Attribute names use React-style camelCase; the string adapter converts them.
 */
export interface SvgNode {
  tag: string;
  attrs: Record<string, string | number | undefined>;
  children?: (SvgNode | string)[];
}

export const h = (tag: string, attrs: SvgNode['attrs'], ...children: (SvgNode | string | null | undefined | false)[]): SvgNode => ({
  tag,
  attrs,
  children: children.filter((c): c is SvgNode | string => Boolean(c) || c === ''),
});

/** Format a number for path data with at most 2 decimals (deterministic output). */
export const n = (v: number): string => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
};
