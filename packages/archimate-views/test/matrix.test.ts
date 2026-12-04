import { describe, expect, it } from 'vitest';
import { csvField, matrixToCsv, relationshipMatrixFull, runQuery } from '../src/index.ts';
import { library, mini } from './fixture.ts';

describe('relationshipMatrixFull', () => {
  const p = library();

  it('direct relationships source (row) → target (column), rows and columns in query order', () => {
    const app = runQuery(p, { domains: ['application'] }).elementIds;
    const m = relationshipMatrixFull(p, { rowIds: [...app].reverse(), columnIds: [...app, 'missing', app[0]] });
    expect(m.rows).toEqual(app);
    expect(m.columns).toEqual(app);
    expect(m.cells.get('app-ils|app-portal')?.map((r) => r.id)).toEqual(['r-serve-ils-portal']);
    expect(m.cells.get('app-portal|app-ils')?.map((r) => r.id)).toEqual(['r-serve-portal-ils']);
    expect(m.cells.get('app-ils|svc-loans-api')).toBeUndefined(); // only via fn-loans: not derived
    expect(m.relationshipCount).toBe(7);
    expect(m.nonEmptyCells).toBe(7);
    const serving = relationshipMatrixFull(p, { rowIds: app, columnIds: app, relationshipTypes: ['serving'] });
    expect(serving.relationshipCount).toBe(2);
  });

  it('does not resolve junctions and counts several relationships in one cell', () => {
    const m = relationshipMatrixFull(p, { rowIds: ['proc-lend', 'proc-return'], columnIds: ['svc-lending', 'bo-loan'] });
    expect(m.cells.has('proc-lend|svc-lending')).toBe(false);
    const two = mini(['A', 'B'], [
      ['r2', 'flow', 'A', 'B'],
      ['r1', 'serving', 'A', 'B'],
    ]);
    const mm = relationshipMatrixFull(two, { rowIds: ['A', 'B'], columnIds: ['A', 'B'] });
    expect(mm.cells.get('A|B')?.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(mm).toMatchObject({ nonEmptyCells: 1, relationshipCount: 2 });
    expect(matrixToCsv(two, mm)).toBe(',A,B\r\nA,,Serving; Flow\r\nB,,\r\n');
  });
});

describe('matrixToCsv', () => {
  it('quotes per RFC 4180 and neutralises spreadsheet formulas', () => {
    const p = mini(
      [
        ['f', 'application-component', '=HYPERLINK("http://x")'],
        ['c', 'application-component', 'Smith, J'],
        ['q', 'application-component', 'Say "hi"'],
        ['n', 'application-component', 'two\nlines'],
        ['m', 'application-component', '-1'],
        ['a', 'application-component', '@cmd'],
        ['p', 'application-component', '+x'],
        ['blank', 'application-component', '  '],
      ],
      [['r1', 'serving', 'f', 'c']],
    );
    const ids = ['f', 'c', 'q', 'n', 'm', 'a', 'p', 'blank'];
    const m = relationshipMatrixFull(p, { rowIds: ids, columnIds: ['c'] });
    const csv = matrixToCsv(p, m);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(',"Smith, J"');
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")",Serving\r\n`);
    expect(csv).toContain('"Say ""hi""",\r\n');
    expect(csv).toContain('"two\nlines",\r\n');
    expect(csv).toContain("'-1,\r\n");
    expect(csv).toContain("'@cmd,\r\n");
    expect(csv).toContain("'+x,\r\n");
    expect(csv).toContain('\r\nblank,\r\n'); // blank name: the id is shown
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('csvField leaves ordinary text alone', () => {
    expect(csvField('Plain name')).toBe('Plain name');
    expect(csvField('')).toBe('');
    expect(csvField('\tTab')).toBe("'\tTab");
    expect(csvField('=1,2')).toBe(`"'=1,2"`);
  });
});
