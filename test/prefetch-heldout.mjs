/**
 * dsh-molbio-tools/test/prefetch-heldout.mjs
 *
 * Offline evaluation of the concrete-tool prefetch predictor on the
 * developer-authored held-out-style set in fixtures/prefetch-heldout.json.
 * The set is NOT blind (its author has read the cue table and semantic
 * patterns): it is a regression/feasibility signal. The baseline block pins
 * the current measurement; assertions reject regressions only.
 */

import { assertBaseline, evaluatePrefetchFixture, loadPrefetchFixture, printSummary } from './prefetch-eval-lib.mjs';

const fixture = await loadPrefetchFixture(new URL('./fixtures/prefetch-heldout.json', import.meta.url));
const { metrics, rows } = evaluatePrefetchFixture(fixture);
assertBaseline(fixture, metrics);
printSummary('held-out', fixture, metrics, rows);
