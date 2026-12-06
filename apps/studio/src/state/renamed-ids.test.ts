import { describe, expect, it } from 'vitest';
import { POLICIES } from '@hexarch/analysis';
import { ENGINE_VERSIONS } from '@hexarch/simulation';
import { RENAMED_IDS } from '@hexarch/repository';

describe('identifiers renamed in saved data', () => {
  it('map every former policy and engine id to one the current code uses', () => {
    const current = new Set([...POLICIES.map((p) => p.id), ...Object.values(ENGINE_VERSIONS)]);
    for (const now of RENAMED_IDS.values()) expect(current, now).toContain(now);
    expect(new Set(RENAMED_IDS.values())).toEqual(current);
  });
});
