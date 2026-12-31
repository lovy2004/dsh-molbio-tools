/**
 * dsh-molbio-tools/test/prefetch-validation.mjs
 *
 * Offline evaluation on the independent validation fixtures authored by a
 * blind subagent from tool descriptions only. First set's blind measurement
 * (30 cases): 21/28 full top-2 coverage, recall 78.1%, precision 96.2%. The
 * second set's first blind measurement was 11/18 full coverage, recall 65.0%,
 * precision 68.4%. General gaps found in each were fixed afterwards, so those
 * baselines are no longer blind measurements. Set #3 was the final fresh
 * step-3 blind check (6/13 full coverage, recall 50.0%, precision 58.3%); it
 * then became development data for the step-4 capability catalog (now 12/13,
 * recall 92.9%, precision 81.3%). Blind set #4 recorded 13/18 full coverage,
 * recall 75.0%, precision 71.4%; it later became step-5 development data
 * (18/18). Blind set #5 is the final fresh step-5 check: 13/18 full coverage,
 * recall 75.0%, precision 68.2%, restraint 1/2.
 */

import { assertBaseline, evaluatePrefetchFixture, loadPrefetchFixture, printSummary } from './prefetch-eval-lib.mjs';

for (const [label, file] of [
  ['validation-1', 'prefetch-validation.json'],
  ['validation-2', 'prefetch-validation-2.json'],
  ['validation-3', 'prefetch-validation-3.json'],
  ['validation-4', 'prefetch-validation-4.json'],
  ['validation-5', 'prefetch-validation-5.json'],
]) {
  const fixture = await loadPrefetchFixture(new URL('./fixtures/' + file, import.meta.url));
  const { metrics, rows } = evaluatePrefetchFixture(fixture);
  assertBaseline(fixture, metrics);
  printSummary(label, fixture, metrics, rows);
}
