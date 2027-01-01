/**
 * dsh-molbio-tools/align.mjs
 *
 * Local pairwise alignment (Smith-Waterman) plus an anchor-window heuristic
 * for aligning a short read (Sanger trace) against a long reference. Pure
 * computation; typed arrays keep the matrix scan fast.
 */

import { MolbioInputError } from './lib.mjs';

/**
 * Safety limits, exported so the tools, their descriptions and the tests share
 * one source.
 *
 * Local alignment allocates the WHOLE dynamic-programming matrix up front — a
 * scoring array and a direction array of `(len(a)+1) * (len(b)+1)` cells, both
 * filled before a single backtrace step. The cost is quadratic in the input, and
 * the only cap upstream is `normalizeSequence`'s 1,000,000 bases, so without a
 * budget here one call with two unremarkable few-hundred-kb sequences asks for
 * tens of gigabytes and takes the host process down with it. Measured on the
 * development machine: 8,000 x 8,000 costs ~237 MB and 0.5 s, so 50e6 cells is
 * ~250 MB and ~2 s.
 *
 * `msa.mjs`, `phylo.mjs` and `align-post.mjs` each carry a budget of their own;
 * this covers the pairwise path, which had none.
 */
const ALIGN_LIMITS = {
  /** DP cells (length(a) * length(b)) one local alignment may allocate. */
  maxCells: 50_000_000,
};

/**
 * Build the error thrown when the requested alignment cannot be done within
 * the DP budget. The `code` marker lets callers (callEditingOutcomes) tell a
 * budget/anchor failure apart from a read that simply has no local alignment,
 * so a budget error is never silently reported as "unaligned".
 */
function alignmentBudgetError(message) {
  const error = new MolbioInputError(message);
  error.code = 'ALIGNMENT_BUDGET';
  return error;
}

/**
 * Smith-Waterman local alignment of `a` against `b`.
 * @returns {object} aligned strings, start offsets, identity, and a unified
 *   difference list (kind: mismatch|deletion|insertion; ref positions 1-based
 *   relative to `b`).
 */
export function smithWaterman(a, b, { match = 2, mismatch = -2, gap = -1 } = {}) {
  const cells = a.length * b.length;
  if (cells > ALIGN_LIMITS.maxCells) {
    throw alignmentBudgetError(
      `alignment of ${a.length} x ${b.length} bases needs ${cells} matrix cells (limit ${ALIGN_LIMITS.maxCells}); `
      + 'align a window instead — an exact 21-mer anchor keeps a read-vs-reference alignment linear in practice (see molbio_verify_sanger)',
    );
  }
  const m = a.length + 1;
  const n = b.length + 1;
  const H = new Int32Array(m * n);
  const dir = new Uint8Array(m * n); // 1 = diagonal, 2 = up (gap in b), 3 = left (gap in a)
  let best = 0;
  let bestI = 0;
  let bestJ = 0;
  for (let i = 1; i < m; i++) {
    const ai = a.charCodeAt(i - 1);
    const rowBase = i * n;
    for (let j = 1; j < n; j++) {
      const idx = rowBase + j;
      const diag = H[idx - n - 1] + (ai === b.charCodeAt(j - 1) ? match : mismatch);
      const up = H[idx - n] + gap;
      const left = H[idx - 1] + gap;
      let h = 0;
      let d = 0;
      if (diag >= up && diag >= left) {
        if (diag > 0) {
          h = diag;
          d = 1;
        }
      } else if (up >= left) {
        if (up > 0) {
          h = up;
          d = 2;
        }
      } else if (left > 0) {
        h = left;
        d = 3;
      }
      H[idx] = h;
      dir[idx] = d;
      if (h > best) {
        best = h;
        bestI = i;
        bestJ = j;
      }
    }
  }
  if (best === 0) throw new MolbioInputError('no significant local alignment found');
  let i = bestI;
  let j = bestJ;
  let aOut = '';
  let bOut = '';
  const differences = [];
  const endI = bestI;
  const endJ = bestJ;
  while (i > 0 && j > 0 && H[i * n + j] > 0) {
    const d = dir[i * n + j];
    const aIdx = i - 1;
    const bIdx = j - 1;
    if (d === 1) {
      aOut = a[aIdx] + aOut;
      bOut = b[bIdx] + bOut;
      if (a[aIdx] !== b[bIdx]) {
        differences.push({
          kind: 'mismatch',
          ref_pos: bIdx + 1,
          ref_base: b[bIdx],
          trace_base: a[aIdx],
          trace_pos: aIdx + 1,
        });
      }
      i--;
      j--;
    } else if (d === 2) {
      // consume a base of `a` with a gap in `b` → extra base in the trace
      aOut = a[aIdx] + aOut;
      bOut = '-' + bOut;
      differences.push({
        kind: 'insertion',
        ref_pos: bIdx + 1,
        ref_base: '-',
        trace_base: a[aIdx],
        trace_pos: aIdx + 1,
      });
      i--;
    } else {
      // consume a base of `b` with a gap in `a` → base missing from the trace
      aOut = '-' + aOut;
      bOut = b[bIdx] + bOut;
      differences.push({
        kind: 'deletion',
        ref_pos: bIdx + 1,
        ref_base: b[bIdx],
        trace_base: '-',
        trace_pos: aIdx + 1,
      });
      j--;
    }
  }
  let matches = 0;
  for (let k = 0; k < aOut.length; k++) if (aOut[k] === bOut[k]) matches++;
  differences.sort((x, y) => (x.trace_pos ?? 0) - (y.trace_pos ?? 0));
  return {
    a_aligned: aOut,
    b_aligned: bOut,
    a_start: i, // 0-based start of the aligned region in a
    b_start: j, // 0-based start of the aligned region in b
    a_end: endI, // 0-based exclusive end in a
    b_end: endJ, // 0-based exclusive end in b
    score: best,
    identity_percent: aOut.length === 0 ? 0 : Math.round((matches / aOut.length) * 10000) / 100,
    aligned_columns: aOut.length,
    differences,
  };
}

/**
 * Every anchor window for one trace. A probe can occur more than once (a
 * doubled circular reference always repeats every probe; a repeat family can
 * also be present), so all occurrences must be candidate windows: taking only
 * the first occurrence clipped origin-spanning reads to the copy that did not
 * cover the read's beginning. Callers score each window and keep the best.
 */
function anchorWindows(trace, reference, { k = 21, window = 600, limit = 48 } = {}) {
  const fallback = [{ start: 0, end: reference.length, found: false, offset: 0 }];
  if (trace.length < k) return fallback;
  const probes = [];
  for (const frac of [0.5, 0.3, 0.7, 0.2, 0.8]) {
    const start = Math.floor(trace.length * frac);
    if (start + k <= trace.length) probes.push(trace.slice(start, start + k));
  }
  const windows = [];
  const seen = new Set();
  for (const probe of probes) {
    let from = 0;
    while (windows.length < limit) {
      const idx = reference.indexOf(probe, from);
      if (idx === -1) break;
      from = idx + 1;
      const start = Math.max(0, idx - window);
      const end = Math.min(reference.length, idx + k + window);
      const key = `${start}:${end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      windows.push({ start, end, found: true, offset: start, anchor: idx });
    }
  }
  return windows.length > 0 ? windows : fallback;
}

/**
 * Trace positions for shorter fallback seeds, ordered from the read centre
 * outwards. The centre is the most likely part of a Sanger trace to be high
 * quality, and a window around it covers the whole read; the outer probes are
 * only needed when the centre diverges too much for an exact seed.
 */
function centredProbeStarts(traceLength, k, count) {
  const span = traceLength - k;
  if (span < 0 || count < 1) return [];
  const fractions = [];
  for (let i = 0; i < count; i++) fractions.push(count === 1 ? 0.5 : 0.05 + (0.9 * i) / (count - 1));
  fractions.sort((x, y) => Math.abs(x - 0.5) - Math.abs(y - 0.5) || x - y);
  const starts = [];
  const seen = new Set();
  for (const fraction of fractions) {
    const start = Math.round(span * fraction);
    if (seen.has(start)) continue;
    seen.add(start);
    starts.push(start);
  }
  return starts;
}

/**
 * Bounded windows for a read that has no exact 21-mer anchor (a divergent
 * Sanger read, or low-quality trace ends). Shorter exact seeds are searched at
 * many trace positions; each hit yields a window around it, and candidates
 * that cover the same locus are collapsed so the DP work stays bounded.
 * Returns [] when no seed matches at all — the caller decides whether a
 * whole-reference alignment is affordable or must be refused.
 */
function robustAnchorWindows(trace, reference, { window = 600, limit = 48 } = {}) {
  // 16-mers are specific enough that a random hit is negligible at kb scale and
  // still survive ~10% divergence at 32 probe positions; 13-mers catch reads
  // that diverge further. Both tiers only run when the 21-mer tier found none.
  const tiers = [{ k: 16, probes: 32 }, { k: 13, probes: 64 }];
  for (const { k, probes } of tiers) {
    if (trace.length < k) continue;
    const found = [];
    const seen = new Set();
    for (const startPos of centredProbeStarts(trace.length, k, probes)) {
      const probe = trace.slice(startPos, startPos + k);
      let from = 0;
      while (found.length < limit) {
        const idx = reference.indexOf(probe, from);
        if (idx === -1) break;
        from = idx + 1;
        const start = Math.max(0, idx - window);
        const end = Math.min(reference.length, idx + k + window);
        const key = `${start}:${end}`;
        if (seen.has(key)) continue;
        seen.add(key);
        // A shifted probe from the same locus yields a nearly identical
        // window; scoring it again only repeats almost all of the DP work.
        let overlaps = false;
        for (const other of found) {
          const shared = Math.min(other.end, end) - Math.max(other.start, start);
          if (shared > 0.5 * Math.min(other.end - other.start, end - start)) { overlaps = true; break; }
        }
        if (overlaps) continue;
        found.push({ start, end, found: true, offset: start, anchor: idx });
      }
      if (found.length >= limit) break;
    }
    if (found.length > 0) return found;
  }
  return [];
}

/**
 * Find one exact 21-mer anchor of `trace` inside `reference` and return a
 * window around it; falls back to the whole reference. Keeps alignment fast
 * for kb-scale references.
 */

/**
 * Align a short read against a possibly circular reference. The reference is
 * doubled so reads spanning the origin align correctly; reported positions
 * are mapped back onto the original coordinates (1-based).
 */
export function alignToReference(trace, reference, circular = false) {
  const effective = circular ? reference + reference : reference;
  let chosen;
  let windows = anchorWindows(trace, effective);
  const cells = trace.length * effective.length;
  if (!windows.some((window) => window.found) && cells > ALIGN_LIMITS.maxCells) {
    // No exact 21-mer anchor and the whole (possibly doubled) reference is too
    // large to align against. Look for shorter seeds instead of allocating an
    // over-budget matrix for the entire reference.
    windows = robustAnchorWindows(trace, effective);
    if (windows.length === 0) {
      throw alignmentBudgetError(
        `cannot anchor the ${trace.length}-bp read to the ${reference.length}-bp reference: no exact seed matched (21-, 16- and 13-mers were tried), and aligning against the whole ${circular ? 'doubled ' : ''}reference would need ${cells} matrix cells (limit ${ALIGN_LIMITS.maxCells}); `
        + 'check that the reference is the correct molecule, trim low-quality trace ends, or align a shorter reference region with molbio_align',
      );
    }
  }
  for (const window of windows) {
    const slice = effective.slice(window.start, window.end);
    const result = smithWaterman(trace, slice);
    if (chosen === undefined
      || result.score > chosen.result.score
      || (result.score === chosen.result.score && result.aligned_columns > chosen.result.aligned_columns)) {
      chosen = { window, result };
    }
  }
  const { window, result } = chosen;
  const offset = window.offset;
  const differences = result.differences.map((difference) => ({
    ...difference,
    ref_pos: circular ? ((difference.ref_pos + offset - 1) % reference.length) + 1 : difference.ref_pos + offset,
  }));
  differences.sort((x, y) => x.ref_pos - y.ref_pos);
  let bStart = result.b_start + offset;
  let bEnd = result.b_end + offset;
  let wrapsOrigin = false;
  if (circular && reference.length > 0) {
    // Report the same 0-based start / exclusive end convention on the
    // original molecule. A span that passes the origin is split into
    // start..length + 1..end and flagged rather than leaking doubled
    // coordinates (e.g. end 5060 of a 5000 bp reference).
    const visited = bEnd - bStart;
    bStart = ((bStart % reference.length) + reference.length) % reference.length;
    bEnd = bStart + visited;
    if (bEnd > reference.length) {
      bEnd -= reference.length;
      wrapsOrigin = true;
    }
  }
  return {
    ...result,
    b_start: bStart,
    b_end: bEnd,
    ...(circular ? { wraps_origin: wrapsOrigin } : {}),
    differences,
    reference_length: reference.length,
  };
}
