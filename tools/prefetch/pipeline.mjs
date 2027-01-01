/**
 * dsh-molbio-tools/tools/prefetch/pipeline.mjs
 *
 * The staged predictor pipeline:
 *
 *   normalize (normalize.mjs)
 *     -> segment (legacy cue matches + semantic concept matches, every offset)
 *     -> polarity (clause-scoped negation filter, semantics.mjs)
 *     -> resolve (sum cue weights into per-target evidence)
 *     -> suppress (file/action conflict resolution, semantics.mjs)
 *     -> rank    (score desc, declaration order as the tie-break)
 *     -> retrieve (BM25 over tool names/descriptions/schemas, capabilities.mjs)
 *     -> fuse    (confidence-gated rule + retrieval selection for predictTools)
 *     -> budget  (min-score threshold + top-N, then project to ids/names)
 *
 * `scoreToolboxes`/`scoreTools` expose the ranked evidence; `predict*` adds
 * the budget pass. `analyze*` returns clauses, active segments, suppressed
 * negation evidence and the ranked list so the stages stay independently
 * testable. The group-level ('rule') path applies negation only; the concrete
 * ('tools') path adds concept evidence, suppressions and capability fusion.
 */

import { normalizeText } from './normalize.mjs';
import {
  analyzeClauses,
  applySuppressions,
  filterNegated,
  isAbstentionRequest,
  mergeSegments,
  positiveClauseText,
  segmentConcepts,
} from './semantics.mjs';
import { CAPABILITY_RETRIEVAL, retrieveTools } from './capabilities.mjs';
import {
  CUE_RULES,
  TOOL_CUE_RULES,
  PREFETCH_MIN_SCORE,
  PREFETCH_DEFAULT_LIMIT,
  TOOL_PREFETCH_MIN_SCORE,
  TOOL_PREFETCH_DEFAULT_LIMIT,
} from './vocab.mjs';

const TOOLBOX_ORDER = new Map(CUE_RULES.map((rule, index) => [rule.id, index]));

/**
 * Pass 2: find the cues that occur in the normalized text.
 *
 * A cue contributes at most once per target (the same contract as the old
 * scorer's per-cue boolean hit). `index` is the first match offset, recorded
 * for diagnostics only; ordering and scores are unchanged. Regexes are
 * non-global, so exec() does not carry lastIndex state between calls.
 *
 * @param {string} normalized
 * @param {{ key: string, order: number, cues: {term: string, weight: number, needle: string, regex?: RegExp}[] }[]} targets
 * @returns {{ key: string, order: number, matches: { term: string, weight: number, index: number }[] }[]}
 */
export function segmentMatches(normalized, targets) {
  return targets.map((target) => {
    const matches = [];
    for (const cue of target.cues) {
      const indices = cueIndices(normalized, cue);
      if (indices.length > 0) matches.push({ term: cue.term, weight: cue.weight, index: indices[0], indices });
    }
    return { key: target.key, order: target.order, matches };
  });
}

/** Every occurrence offset of one cue in the normalized text. */
export function cueIndices(normalized, cue) {
  if (cue.regex === undefined) {
    // An empty or non-string needle cannot match a real cue, and String#indexOf
    // with '' returns the current position even past the end: `at + step`
    // clamps back to `length` and the loop spins forever. Treat it as "no
    // occurrences" instead of relying on the vocabulary always being clean.
    if (typeof cue.needle !== 'string' || cue.needle.length === 0) return [];
    const indices = [];
    const step = cue.needle.length;
    let at = normalized.indexOf(cue.needle);
    while (at !== -1) {
      indices.push(at);
      at = normalized.indexOf(cue.needle, at + step);
    }
    return indices;
  }
  const flags = cue.regex.flags.includes('g') ? cue.regex.flags : cue.regex.flags + 'g';
  const regex = new RegExp(cue.regex.source, flags);
  const indices = [];
  let match;
  while ((match = regex.exec(normalized)) !== null) {
    indices.push(match.index);
    if (match[0].length === 0) regex.lastIndex += 1;
  }
  return indices;
}

/** Toolbox targets in declaration order (id is the key). */
export function segmentToolboxes(normalized) {
  return segmentMatches(normalized, CUE_RULES.map((rule, index) => ({
    key: rule.id,
    order: TOOLBOX_ORDER.get(rule.id) ?? index,
    cues: rule.cues,
  })));
}

/** Concrete-tool targets in declaration order (molbio_* name is the key). */
export function segmentTools(normalized) {
  return segmentMatches(normalized, TOOL_CUE_RULES.map((rule) => ({
    key: rule.name,
    order: rule.order,
    cues: rule.cues,
  })));
}

/**
 * Pass 3: resolve each target's hits into additive evidence.
 * Zero-score targets are dropped, exactly as before.
 */
export function resolveScores(segments, key) {
  const scored = [];
  for (const segment of segments) {
    let score = 0;
    const matched = [];
    for (const match of segment.matches) {
      score += match.weight;
      matched.push(match.term);
    }
    if (score > 0) scored.push({ [key]: segment.key, score, matched, order: segment.order });
  }
  return scored;
}

/**
 * Pass 4: rank by score descending, then by the target's original
 * declaration order. Internal `order` is dropped from the public shape.
 */
export function rankScores(scored) {
  return [...scored]
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ order, ...entry }) => entry);
}

/**
 * Validate and normalise the budget options (same checks and defaults as the
 * original public predict functions; validation happens before scoring).
 */
export function budgetOptions(options, defaults) {
  const limit = options.limit ?? defaults.limit;
  const minScore = options.minScore ?? defaults.minScore;
  if (!Number.isInteger(limit) || limit < 0) throw new TypeError('prefetch: limit must be a non-negative integer');
  if (!Number.isFinite(minScore)) throw new TypeError('prefetch: minScore must be a finite number');
  return { limit, minScore };
}

/**
 * Pass 5: keep entries at or above minScore, take the first `limit`, then
 * project to the public id/name shape.
 */
export function selectTop(ranked, key, budget) {
  return ranked
    .filter((entry) => entry.score >= budget.minScore)
    .slice(0, budget.limit)
    .map((entry) => entry[key]);
}

/** Full toolbox analysis, stage by stage (diagnostic / future semantic passes). */
export function analyzeToolboxes(text) {
  if (typeof text !== 'string') throw new TypeError('prefetch: text must be a string');
  const normalized = normalizeText(text);
  const abstain = normalized === '' || isAbstentionRequest(normalized);
  const clauses = abstain ? [] : analyzeClauses(normalized);
  const segments = abstain ? [] : filterNegated(segmentToolboxes(normalized), clauses).segments;
  return { normalized, clauses, segments, ranked: rankScores(resolveScores(segments, 'id')) };
}

/** Full concrete-tool analysis, stage by stage. */
export function analyzeTools(text) {
  if (typeof text !== 'string') throw new TypeError('prefetch: text must be a string');
  const normalized = normalizeText(text);
  if (normalized === '' || isAbstentionRequest(normalized)) {
    return {
      normalized, clauses: [], segments: [], negated: [], ranked: [],
      retrieval: { ranked: [], scores: new Map() },
    };
  }
  const clauses = analyzeClauses(normalized);
  const merged = mergeSegments(segmentTools(normalized), segmentConcepts(normalized));
  const filtered = filterNegated(merged, clauses);
  const ranked = rankScores(applySuppressions(normalized, resolveScores(filtered.segments, 'name')));
  const positive = positiveClauseText(clauses);
  const retrieval = retrieveTools(positive.trim() === '' ? normalized : positive);
  return { normalized, clauses, segments: filtered.segments, negated: filtered.negated, ranked, retrieval };
}

/**
 * Confidence-gated fusion of rule evidence and capability retrieval.
 *
 *  - A confident rule top (>= TOOL_PREFETCH_MIN_SCORE) wins, except when it is
 *    only at the threshold and retrieval strongly favors another tool. The
 *    override requires either rule support for the retrieved tool
 *    (supportScore) or very strong retrieval evidence (strongScore), plus a
 *    ratio margin over the rule pick's own retrieval score.
 *  - With no confident rule top, the retrieval top is used only above
 *    fallbackScore (abstention otherwise).
 *  - A second pick still comes from rule evidence (>= threshold); an
 *    overridden rule pick is not re-added as the second slot.
 */
export function selectHybridTools(ruleRanked, retrieval, budget) {
  if (budget.limit === 0) return [];
  const top = retrieval.ranked[0];
  const ruleTop = ruleRanked[0];
  const rulePred = ruleRanked
    .filter((entry) => entry.score >= TOOL_PREFETCH_MIN_SCORE)
    .slice(0, 2)
    .map((entry) => entry.name);
  let first;
  let overridden;
  if (ruleTop !== undefined && ruleTop.score >= TOOL_PREFETCH_MIN_SCORE) {
    first = ruleTop.name;
    const bmTopRuleScore = ruleRanked.find((entry) => entry.name === top?.name)?.score ?? 0;
    const need = bmTopRuleScore > 0 ? CAPABILITY_RETRIEVAL.supportScore : CAPABILITY_RETRIEVAL.strongScore;
    const ruleRaw = retrieval.scores.get(ruleTop.name) ?? 0;
    if (
      top !== undefined
      && top.name !== ruleTop.name
      && top.score >= need
      && ruleTop.score <= TOOL_PREFETCH_MIN_SCORE
      && top.score >= CAPABILITY_RETRIEVAL.overrideRatio * (ruleRaw || 0.01)
    ) {
      first = top.name;
      overridden = ruleTop.name;
    }
  } else {
    first = top !== undefined && top.score >= CAPABILITY_RETRIEVAL.fallbackScore ? top.name : undefined;
  }
  if (first === undefined) return [];
  const picks = [first];
  const second = rulePred.find((name) => name !== first && name !== overridden);
  if (second !== undefined) picks.push(second);
  return picks.slice(0, budget.limit);
}

/**
 * Score every toolbox for a message. Returned groups are ordered by score,
 * then by TOOLBOXES declaration order. `matched` is diagnostic output for
 * replay and tests; only `id` and `score` are part of the predictor contract.
 *
 * @param {string} text
 * @returns {{ id: string, score: number, matched: string[] }[]}
 */
export function scoreToolboxes(text) {
  return analyzeToolboxes(text).ranked;
}

/**
 * Return the toolbox ids whose score reaches minScore, highest first.
 *
 * @param {string} text
 * @param {{ limit?: number, minScore?: number }} [options]
 * @returns {string[]}
 */
export function predictToolboxes(text, options = {}) {
  const budget = budgetOptions(options, { limit: PREFETCH_DEFAULT_LIMIT, minScore: PREFETCH_MIN_SCORE });
  return selectTop(scoreToolboxes(text), 'id', budget);
}

/**
 * Score every concrete tool for a message. `matched` is diagnostic output;
 * `name` is the full molbio_* name. Ties keep the cue-table declaration order.
 *
 * @param {string} text
 * @returns {{ name: string, score: number, matched: string[] }[]}
 */
export function scoreTools(text) {
  return analyzeTools(text).ranked;
}

/**
 * Return concrete molbio_* tool names whose score reaches minScore, highest
 * first. This is the raw 73-tool scorer: callers that keep starter tools can
 * filter the returned names first. Group-level predictToolboxes() is unchanged.
 *
 * @param {string} text
 * @param {{ limit?: number, minScore?: number }} [options]
 * @returns {string[]}
 */
export function predictTools(text, options = {}) {
  const budget = budgetOptions(options, { limit: TOOL_PREFETCH_DEFAULT_LIMIT, minScore: TOOL_PREFETCH_MIN_SCORE });
  // Explicit callers that customise the old minScore/limit contract keep the
  // pure rule-selection semantics; the runtime and default path use fusion.
  if (options.minScore !== undefined || (options.limit !== undefined && options.limit > TOOL_PREFETCH_DEFAULT_LIMIT)) {
    return selectTop(scoreTools(text), 'name', budget);
  }
  const analysis = analyzeTools(text);
  return selectHybridTools(analysis.ranked, analysis.retrieval, budget);
}
