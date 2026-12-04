import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getEdition } from '@enterarch/archimate-core';
import { CAPABILITIES, capabilityProblems, coverageMarkdown, coverageReport } from '../src/index.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));

describe('coverage manifest and release gate', () => {
  const report = coverageReport('archimate-4');
  it('covers every inventory record, rule pattern and notation record', () => {
    const ed = getEdition('archimate-4');
    expect(report.rows.filter((r) => r.area === 'element-inventory')).toHaveLength(ed.elementTypes.length);
    expect(report.rows.filter((r) => r.area === 'relationship-inventory')).toHaveLength(ed.relationshipTypes.length);
    expect(report.rows.filter((r) => r.area === 'element-notation').length).toBeGreaterThanOrEqual(ed.elementTypes.length);
    expect(report.rows.filter((r) => r.area === 'semantic-rules').length).toBeGreaterThan(0);
    const total = report.totals.unresolved + report.totals.provisional + report.totals.reviewed;
    expect(total).toBe(report.rows.length);
  });
  it('keeps the gate closed while any record is short of reviewed', () => {
    expect(report.releaseGate.open).toBe(false);
    expect(report.releaseGate.blockers).toBe(report.totals.unresolved + report.totals.provisional);
    expect(report.incompleteScope.length).toBeGreaterThan(0);
  });
  it('accepts no "reviewed" record without a specification locator', () => {
    expect(report.rows.filter((r) => r.status === 'reviewed' && !r.hasSpecificationLocator)).toEqual([]);
  });
  it('renders a deterministic markdown report', () => {
    expect(coverageMarkdown(report)).toBe(coverageMarkdown(coverageReport('archimate-4')));
    expect(coverageMarkdown(report)).toContain('Release gate: CLOSED');
  });
});

describe('capability evidence', () => {
  it('every advertised capability names evidence files that exist', () => {
    expect(capabilityProblems((p) => existsSync(root + p))).toEqual([]);
  });
  it('flags capabilities advertised without evidence', () => {
    expect(capabilityProblems(() => true, [{ id: 'x', module: 'M', title: 'X', status: 'available', evidence: [] }])).toHaveLength(1);
    // Every listed capability that claims to work names evidence.
    expect(CAPABILITIES.filter((c) => c.status !== 'planned' && c.evidence.length === 0)).toEqual([]);
  });
});
