// Checks the figure display rules against the table in frontend-prompt.md.
// Run with: npm test
import assert from 'node:assert/strict';
import { fig, money, prettyDbFigure, monthL } from './format.ts';

const f = (min: number | null, max: number | null, est = false, cur: string | null = 'USD', asOf: string | null = null) =>
  fig({ v_min: min, v_max: max, v_is_estimate: est, v_currency: cur, v_as_of: asOf }, 'v', 'en');

const cases: [ReturnType<typeof f>['txt'], string][] = [
  [f(4.1e9, 4.1e9).txt, '$4.1B'],
  [f(60e6, 60e6, true).txt, '~$60M'],
  [f(8e9, 15e9, true).txt, '$8–15B'],
  [f(850e6, null, true).txt, '$850M+'],
  [f(null, 20e6, true).txt, 'up to $20M'],
  [f(null, null).txt, 'Not disclosed'],
  [f(67.5e6, 67.5e6, false, 'EUR').txt, '€67.5M'],
  [f(900e6, 1.2e9, false, 'GBP').txt, '£900M–£1.2B'],
  [fig({ e_min: null, e_max: 20, e_is_estimate: true }, 'e', 'en', 'count').txt, 'fewer than 20'],
  [fig({ e_min: 1200, e_max: 1200, e_is_estimate: false }, 'e', 'en', 'count').txt, '1,200'],
  [money(5e6, 'Autre'), '5M (other)'],
  [monthL('2026-01-01', 'en'), 'Jan 2026'],
  [prettyDbFigure('892400000 EUR (Oct 2026)', 'en'), '€892M · Oct 2026'],
  [prettyDbFigure('~60000000 USD', 'en'), '~$60M'],
  [prettyDbFigure('8000000000–15000000000 USD (Jan 2026)', 'en'), '$8–15B · Jan 2026'],
  [prettyDbFigure('850000000+ USD', 'en'), '$850M+'],
  [prettyDbFigure('up to 20', 'en'), 'up to 20'],
  [prettyDbFigure('Series B', 'en'), 'Series B'],
];

let failed = 0;
for (const [got, want] of cases) {
  try { assert.equal(got, want); } catch { failed++; console.error(`FAIL: got "${got}", want "${want}"`); }
}
console.log(failed ? `${failed} of ${cases.length} failed` : `all ${cases.length} display checks pass`);
process.exit(failed ? 1 : 0);
