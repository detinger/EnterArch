import type { SourceRef } from '../edition.ts';

/**
 * Source records used by the pre-release inventories. Only facts (concept names,
 * removals, merges) are recorded from public pages; no specification prose is copied.
 * The publisher's C260 page restricts AI processing beyond its public change list,
 * so everything else waits for the licensed human review (PLAN.md 4.3).
 */

export const SRC_C260_SUMMARY: SourceRef = {
  kind: 'publisher-summary',
  title: 'The Open Group — ArchiMate 4 Specification (C260), catalogue page, “Details” change list',
  url: 'https://publications.opengroup.org/c260',
  accessed: '2026-12-04',
  note: 'Public change list: removed concepts, merged behaviour elements, single collaboration, generic role, Path in the Common Domain, multiplicity, framework depiction. Not the licensed text.',
};

export const SRC_BIZZDESIGN: SourceRef = {
  kind: 'secondary',
  title: 'Bizzdesign — “ArchiMate 4 Specification: What Changed from Version 3.2?” (20 Aug 2026)',
  url: 'https://bizzdesign.com/blog/archimate-4-changes',
  accessed: '2026-12-04',
  note: 'States 60 → 42 concepts; replacements for removed concepts.',
};

export const SRC_LINKED_ARCHI: SourceRef = {
  kind: 'secondary',
  title: 'Linked.Archi — “ArchiMate 3.2 vs 4 — What Changed and Why It Matters”',
  url: 'https://meta.linked.archi/docs/guide/archimate/archimate-3.2-vs-4.0/',
  accessed: '2026-12-04',
  note: 'Partial domain membership lists; some claims not corroborated elsewhere.',
};

export const SRC_VISUAL_PARADIGM: SourceRef = {
  kind: 'secondary',
  title: 'Visual Paradigm — “ArchiMate 4 Support” release note (27 Feb 2026, predates final publication)',
  url: 'https://updates.visual-paradigm.com/releases/visual-paradigm-archimate-4-support/',
  accessed: '2026-12-04',
};

export const SRC_C226_IMPLEMENTER: SourceRef = {
  kind: 'enterarch',
  title: 'EnterArch implementer knowledge of ArchiMate 3.2 (C226) concept inventory',
  note: 'Not checked against the authorized C226 text in this build.',
};

export const SRC_DERIVED_42: SourceRef = {
  kind: 'derived',
  title: 'EnterArch derivation: C226 inventory (60) minus C260 public removals (7) and merges (11 types into 4 + Collaboration)',
  note: 'Result has 42 element types, matching the 60 → 42 count reported by secondary sources. Domain placement of Grouping, Location and interfaces is inferred.',
};

export const SRC_ENTERARCH_MEANING: SourceRef = {
  kind: 'enterarch',
  title: 'EnterArch plain-language meaning (original wording)',
};
