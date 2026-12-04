/**
 * Deterministic label wrapping. Widths are estimated from a fixed per-character table
 * (Inter-like metrics at 12px) so every surface — editor, viewer, export — breaks lines
 * identically without measuring fonts.
 */

export const LABEL_FONT_SIZE = 12;
export const LABEL_LINE_HEIGHT = 14;
export const LABEL_FONT_FAMILY = "Inter, 'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

function charWidth(ch: string): number {
  if (/[il.,:;'|!\s]/.test(ch)) return 3.2;
  if (/[fjrt()[\]]/.test(ch)) return 4.2;
  if (/[mwMW]/.test(ch)) return 9.6;
  if (/[A-Z]/.test(ch)) return 7.6;
  if (/[0-9]/.test(ch)) return 6.8;
  return 6.6;
}

export function textWidth(text: string, size = LABEL_FONT_SIZE): number {
  let w = 0;
  for (const ch of text) w += charWidth(ch);
  return (w * size) / 12;
}

/**
 * Wrapping measures with a safety margin: the estimate follows Inter, but text may render in
 * a wider fallback (system-ui) when Inter is not installed, and must not run into glyphs.
 */
export const WRAP_SAFETY = 1.12;

export function wrapText(text: string, maxWidth: number, maxLines: number): string[] {
  // Joined words keep the safety margin; a word on its own may use the full estimated width,
  // so ordinary long words ("Authentication") are not split. Only words wider than that are
  // broken, with a hyphen so the break reads as one word.
  const hard = maxWidth;
  const soft = maxWidth / WRAP_SAFETY;
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0 || maxLines <= 0 || soft <= 7) return [];
  const lines: string[] = [];
  let current = '';
  const push = (line: string) => lines.push(line);
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (textWidth(candidate) <= (current ? soft : hard)) {
      current = candidate;
      continue;
    }
    if (current) push(current);
    let rest = word;
    while (textWidth(rest) > hard) {
      let cut = rest.length - 1;
      while (cut > 1 && textWidth(`${rest.slice(0, cut)}-`) > hard) cut -= 1;
      push(`${rest.slice(0, cut)}-`);
      rest = rest.slice(cut);
    }
    current = rest;
  }
  if (current) push(current);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 1 && textWidth(`${last}…`) > soft) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last.trimEnd()}…`;
  return kept;
}
