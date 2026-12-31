/**
 * dsh-molbio-tools/tools/prefetch.mjs
 *
 * Public facade for the pure, offline-first prefetch predictors. The
 * implementation is staged under tools/prefetch/:
 *
 *   normalize.mjs — NFKC/whitespace/lowercase/length normalization
 *   vocab.mjs     — hand-curated bilingual cue tables + compiled matchers
 *   semantics.mjs — clauses/negation, concept cues, conflict suppressions
 *   capabilities.mjs — BM25 capability index derived from the live tool registry
 *   pipeline.mjs  — normalize -> segment -> polarity -> resolve -> suppress -> rank -> retrieve -> fuse -> budget
 *
 * This module does not register a hook, touch agent state, read files, or call
 * a model. Two layers share it:
 *  - `scoreToolboxes` / `predictToolboxes`: group ids; used by the on-demand
 *    runtime's `prefetchMode: 'rule'` experiment.
 *  - `scoreTools` / `predictTools`: concrete molbio_* names; used by the
 *    runtime's `prefetchMode: 'tools'` and the zero-starter configuration.
 *
 * The full ordered score[] and predict[] outputs are pinned by
 * test/fixtures/prefetch-behavior-lock.json (re-baselined when the semantic
 * layer landed). `analyze*` additionally exposes the per-stage evidence.
 */

export {
  PREFETCH_MIN_SCORE,
  PREFETCH_DEFAULT_LIMIT,
  TOOL_PREFETCH_MIN_SCORE,
  TOOL_PREFETCH_DEFAULT_LIMIT,
} from './prefetch/vocab.mjs';

export {
  analyzeToolboxes,
  analyzeTools,
  scoreToolboxes,
  predictToolboxes,
  scoreTools,
  predictTools,
} from './prefetch/pipeline.mjs';
