import { describe, expect, it } from 'vitest';
import { parseProject } from '@enterarch/archimate-core';
import { validateProject } from '@enterarch/archimate-rules';
import { blockedViewConnections } from '@enterarch/archimate-views';
import { LESSONS, isCorrect } from './lessons.ts';

/**
 * Every lesson example must be a valid project with no validation errors ("verified canvas
 * example", PLAN.md 2.11), and every activity answer is computed by Studio's engines. The pinned
 * answers below make a rule, analysis, simulation or export change that alters a lesson visible.
 */
const PINNED: Record<string, Record<string, string[]>> = {
  'notation-concepts': {
    'aspect-loan': ['passive-structure'],
    'behaviour-elements': ['proc-lend', 'svc-lending'],
    'outside-behaviour': ['svc-lending'],
    'process-domain': ['common'],
  },
  'relationships-views': { performs: ['assignment'], supports: ['serving'], reads: ['access'], then: ['triggering'], direction: ['forward'] },
  'cross-domain': {
    through: ['svc-upload'],
    'archi-name': ['application-service'],
    domains: ['application', 'business', 'motivation', 'strategy', 'technology'],
    'tech-to-app': ['r-hosting-lms'],
  },
  analysis: {
    'server-impact': ['app-lms', 'cap-assess', 'fn-host', 'fn-uploads', 'goal-feedback', 'proc-grade', 'proc-submit', 'req-upload', 'svc-hosting', 'svc-upload'],
    'submit-impact': ['no'],
    bottleneck: ['node-server'],
  },
  simulation: {
    last: ['proc-submit'],
    'same-seed': ['same'],
    resilient: ['cap-assess', 'fn-uploads', 'goal-feedback', 'proc-grade', 'proc-submit', 'req-upload', 'svc-upload'],
  },
  'publication-interchange': { contract: ['bo-terms'], assumed: ['proc-check'], scanner: ['BusinessRole'], 'left-out': ['scenarios'], 'publish-errors': ['refuses'] },
  'nesting-containment': { 'nest-component': ['composition'], 'nest-function': ['assignment'], 'un-nest': ['kept-line'] },
};

describe('lessons', () => {
  it('seven units in order, each with sections, an example, questions, a debrief, Archi notes and sources', () => {
    expect(LESSONS.map((l) => l.unit)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const l of LESSONS) {
      expect(l.sections.length, l.id).toBeGreaterThan(0);
      expect(l.questions.length, l.id).toBeGreaterThanOrEqual(3);
      expect(l.debrief.length, l.id).toBeGreaterThan(0);
      expect(l.archi.length, l.id).toBeGreaterThan(0);
      expect(l.sources.length, l.id).toBeGreaterThan(0);
      expect(Object.keys(PINNED[l.id] ?? {}).sort(), l.id).toEqual(l.questions.map((q) => q.id).sort());
    }
  });

  for (const l of LESSONS) {
    it(`${l.unit}. ${l.title}: the example is a valid project with no validation errors`, () => {
      const p = l.example.build();
      expect(parseProject(JSON.parse(JSON.stringify(p))).ok).toBe(true);
      expect(validateProject(p).filter((d) => d.severity === 'error')).toEqual([]);
      expect(p.views[0].nodes.length).toBe(Object.keys(p.elements).length);
      for (const v of p.views) expect(blockedViewConnections(p, v), v.name).toEqual([]);
    });

    it(`${l.unit}. ${l.title}: answers are computed, offered as options and match the pinned values`, async () => {
      const p = l.example.build();
      const facts = await l.prepare(p);
      for (const q of l.questions) {
        const options = q.options(p, facts).map((o) => o.id);
        const correct = q.correct(p, facts);
        expect(new Set(options).size, `${l.id}/${q.id} options unique`).toBe(options.length);
        expect(correct.length, `${l.id}/${q.id} has an answer`).toBeGreaterThan(0);
        if (!q.multiple) expect(correct.length, `${l.id}/${q.id} single answer`).toBe(1);
        for (const c of correct) expect(options, `${l.id}/${q.id}`).toContain(c);
        expect([...correct].sort(), `${l.id}/${q.id}`).toEqual(PINNED[l.id][q.id]);
        expect(q.explain(p, facts).length, `${l.id}/${q.id} explanation`).toBeGreaterThan(20);
      }
    });
  }

  it('isCorrect needs exactly the correct set', () => {
    expect(isCorrect(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(isCorrect(['a'], ['a', 'b'])).toBe(false);
    expect(isCorrect(['a', 'b', 'c'], ['a', 'b'])).toBe(false);
  });
});
