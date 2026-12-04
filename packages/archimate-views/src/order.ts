import type { AspectId, DomainId, Project } from '@enterarch/archimate-core';
import { compareElementNames } from '@enterarch/analysis';
import { classify } from './filter.ts';

/**
 * Deterministic element order shared by queries, layouts and matrices (EnterArch
 * convention): domain band, then aspect, then name (fixed 'en' collation), then id
 * (code-unit order). Common Domain elements are placed by their declared context unless
 * `useDomainContext` is false. Junctions and unknown types sort last ('other', 'connector').
 */

/** Band order, top to bottom (or left to right). */
export const DOMAIN_BAND_ORDER: (DomainId | 'other')[] = [
  'motivation',
  'strategy',
  'business',
  'common',
  'application',
  'technology',
  'implementation-migration',
  'other',
];

/** Aspect order inside a band. */
export const ASPECT_ORDER: AspectId[] = ['active-structure', 'structure', 'behavior', 'passive-structure', 'motivation', 'composite', 'connector'];

/** Comparator over element ids in query order. Missing ids sort with 'other'/'connector'. */
export function queryOrderComparator(project: Project, useDomainContext = true): (a: string, b: string) => number {
  const cache = new Map<string, [number, number]>();
  const rank = (id: string): [number, number] => {
    let r = cache.get(id);
    if (!r) {
      const e = project.elements[id];
      const c = e ? classify(project, e, useDomainContext) : { domain: 'other' as const, aspect: 'connector' as const };
      r = [DOMAIN_BAND_ORDER.indexOf(c.domain), ASPECT_ORDER.indexOf(c.aspect)];
      cache.set(id, r);
    }
    return r;
  };
  return (a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    return ra[0] - rb[0] || ra[1] - rb[1] || compareElementNames(project, a, b);
  };
}

/** Sorted, de-duplicated copy of `ids` in query order. */
export function sortInQueryOrder(project: Project, ids: Iterable<string>, useDomainContext = true): string[] {
  return [...new Set(ids)].sort(queryOrderComparator(project, useDomainContext));
}
