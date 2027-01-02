/**
 * dsh-molbio-tools/rna-structure.mjs
 *
 * RNA secondary structure by Nussinov base-pair maximisation (#24).
 *
 * The DP maximises the number of canonical (AU, GC) and, optionally, GU
 * wobble base pairs, with a minimum hairpin loop length and no pseudoknots.
 * It is a classic unweighted folding exercise, NOT a thermodynamic free-energy
 * prediction (no Turner nearest-neighbour parameters are used).
 *
 * Complexity O(n^3) time / O(n^2) memory; input is capped at 500 nt so the
 * worst case stays a bounded computation.
 */

import { MolbioInputError, normalizeSequence, round2 } from './lib.mjs';
import { FIGURE_FONT, escapeXml, svgDocument } from './svgio.mjs';

export const RNA_FOLD_LIMITS = Object.freeze({ maxLength: 500, defaultMinLoop: 3 });

/** Canonical base pairs and (optional) GU wobble. */
function pairType(a, b, allowWobble) {
  if ((a === 'A' && b === 'U') || (a === 'U' && b === 'A')) return 'AU';
  if ((a === 'G' && b === 'C') || (a === 'C' && b === 'G')) return 'GC';
  if (allowWobble && ((a === 'G' && b === 'U') || (a === 'U' && b === 'G'))) return 'GU';
  return undefined;
}

/**
 * Fold an RNA sequence with Nussinov base-pair maximisation and trace back the
 * dot-bracket structure.
 *
 * @param {string} rawSequence RNA/DNA letters (T is normalized to U)
 * @param {{minLoop?: number, allowWobble?: boolean}} [options]
 */
export function foldRnaNussinov(rawSequence, options = {}) {
  const raw = normalizeSequence(rawSequence, 'RNA sequence');
  const sequence = raw.replace(/T/g, 'U');
  if (sequence.length > RNA_FOLD_LIMITS.maxLength) {
    throw new MolbioInputError(`the RNA is ${sequence.length} nt; the Nussinov O(n^3) limit is ${RNA_FOLD_LIMITS.maxLength} nt`);
  }
  const minLoop = options.minLoop ?? RNA_FOLD_LIMITS.defaultMinLoop;
  if (!Number.isInteger(minLoop) || minLoop < 0 || minLoop > 20) {
    throw new MolbioInputError('min_loop must be an integer between 0 and 20 (default 3 = at least three unpaired nucleotides in a hairpin)');
  }
  const allowWobble = options.allowWobble ?? true;
  if (typeof allowWobble !== 'boolean') throw new MolbioInputError('allow_wobble must be a boolean (default true)');

  const n = sequence.length;
  let ambiguousBases = 0;
  for (const base of sequence) if (base !== 'A' && base !== 'C' && base !== 'G' && base !== 'U') ambiguousBases += 1;

  // dp[i*n + j] = maximum number of base pairs in interval [i, j].
  const dp = new Int32Array(n * n);
  const canPair = (i, j) => pairType(sequence[i], sequence[j], allowWobble) !== undefined;
  for (let len = 2; len <= n; len++) {
    for (let i = 0; i + len - 1 < n; i++) {
      const j = i + len - 1;
      const at = i * n + j;
      let best = dp[(i + 1) * n + j];
      const skipJ = dp[i * n + (j - 1)];
      if (skipJ > best) best = skipJ;
      if (j - i - 1 >= minLoop && canPair(i, j)) {
        const paired = 1 + dp[(i + 1) * n + (j - 1)];
        if (paired > best) best = paired;
      }
      for (let k = i; k < j; k++) {
        const split = dp[i * n + k] + dp[(k + 1) * n + j];
        if (split > best) best = split;
      }
      dp[at] = best;
    }
  }

  const pairCount = n < 2 ? 0 : dp[n - 1];
  const pairs = [];
  const stack = n < 2 ? [] : [[0, n - 1]];
  while (stack.length > 0) {
    const [i, j] = stack.pop();
    if (i >= j) continue;
    const target = dp[i * n + j];
    if (j - i - 1 >= minLoop && canPair(i, j) && 1 + dp[(i + 1) * n + (j - 1)] === target) {
      pairs.push({ i, j });
      stack.push([i + 1, j - 1]);
      continue;
    }
    if (dp[(i + 1) * n + j] === target) {
      stack.push([i + 1, j]);
      continue;
    }
    if (dp[i * n + (j - 1)] === target) {
      stack.push([i, j - 1]);
      continue;
    }
    let split = -1;
    for (let k = i; k < j; k++) {
      if (dp[i * n + k] + dp[(k + 1) * n + j] === target) {
        split = k;
        break;
      }
    }
    if (split === -1) throw new Error('Nussinov traceback failed to find a decomposition');
    stack.push([i, split]);
    stack.push([split + 1, j]);
  }
  pairs.sort((a, b) => a.i - b.i || b.j - a.j);

  const bracket = new Array(n).fill('.');
  for (const pair of pairs) {
    bracket[pair.i] = '(';
    bracket[pair.j] = ')';
  }

  // Classify loops from the nesting tree of base pairs.
  const parent = new Array(pairs.length).fill(-1);
  const children = pairs.map(() => []);
  for (let p = 0; p < pairs.length; p++) {
    for (let q = 0; q < pairs.length; q++) {
      if (p === q) continue;
      if (pairs[q].i <= pairs[p].i && pairs[p].j <= pairs[q].j && (pairs[q].i < pairs[p].i || pairs[p].j < pairs[q].j)) {
        if (parent[p] === -1 || (pairs[q].j - pairs[q].i) < (pairs[parent[p]].j - pairs[parent[p]].i)) parent[p] = q;
      }
    }
    if (parent[p] !== -1) children[parent[p]].push(p);
  }
  const hairpins = [];
  const loops = [];
  for (let p = 0; p < pairs.length; p++) {
    const pair = pairs[p];
    const inner = children[p];
    const padding = inner.map((index) => pairs[index]).sort((a, b) => a.i - b.i);
    if (padding.length === 0) {
      const loopLength = pair.j - pair.i - 1;
      hairpins.push({ start: pair.i + 1, end: pair.j + 1, loop_length: loopLength });
      loops.push({ type: 'hairpin', start: pair.i + 1, end: pair.j + 1, loop_length: loopLength });
    } else if (padding.length === 1) {
      const child = padding[0];
      const left = child.i - pair.i - 1;
      const right = pair.j - child.j - 1;
      if (left === 0 && right === 0) continue; // stacked pair, not a loop
      const type = left > 0 && right > 0 ? 'internal' : 'bulge';
      loops.push({ type, start: pair.i + 1, end: pair.j + 1, loop_length: left + right });
    } else {
      let unpaired = pair.j - pair.i - 1;
      for (const child of padding) unpaired -= child.j - child.i + 1;
      loops.push({ type: 'multiloop', start: pair.i + 1, end: pair.j + 1, loop_length: unpaired });
    }
  }
  hairpins.sort((a, b) => a.start - b.start || a.end - b.end);
  loops.sort((a, b) => a.start - b.start || a.end - b.end);

  const basePairs = pairs.map((pair) => ({ start: pair.i + 1, end: pair.j + 1, type: pairType(sequence[pair.i], sequence[pair.j], allowWobble) }));
  const notes = [
    'Nussinov base-pair maximisation is unweighted: it maximizes the NUMBER of base pairs, not a thermodynamic free energy (no Turner parameters).',
    'Only nested (non-pseudoknotted) structures are considered; canonical AU/GC pairs' + (allowWobble ? ' and GU wobble pairs are allowed.' : ' are allowed (GU wobble disabled).'),
    `A hairpin needs at least ${minLoop} unpaired nucleotide(s) inside its closing pair; the DP is capped at ${RNA_FOLD_LIMITS.maxLength} nt.`,
  ];

  return {
    length: n,
    sequence,
    min_loop: minLoop,
    allow_wobble: allowWobble,
    ambiguous_bases: ambiguousBases,
    base_pair_count: pairCount,
    dot_bracket: bracket.join(''),
    base_pairs: basePairs,
    hairpins,
    loops,
    notes,
  };
}

/**
 * Render an arc diagram of a folded RNA (the dot-bracket structure as arcs
 * above the sequence). Letters are drawn when the horizontal spacing allows;
 * otherwise every nucleotide is a tick with periodic position labels.
 */
export function renderRnaStructureSvg(result, { title = 'RNA secondary structure (Nussinov)' } = {}) {
  const n = result.length;
  const plotWidth = Math.max(700, Math.min(2400, n * 12 + 120));
  const width = plotWidth;
  const height = 360;
  const marginX = 60;
  const baselineY = 250;
  const usable = plotWidth - marginX * 2;
  const xOf = (index) => marginX + (n <= 1 ? usable / 2 : (index / (n - 1)) * usable);
  const showLetters = n > 0 && usable / Math.max(1, n - 1) >= 6 && n <= 200;
  const showTicks = n > 0 && usable / Math.max(1, n - 1) >= 2;
  const parts = [];
  const subtitle = `${n} nt · ${result.base_pair_count} base pair(s) · ${result.hairpins.length} hairpin(s) · min loop ${result.min_loop}`;
  parts.push(`<text x="${width / 2}" y="26" font-size="16" font-weight="700" fill="#1f2328" text-anchor="middle">${escapeXml(title)}</text>`);
  parts.push(`<text x="${width / 2}" y="45" font-size="11" fill="#57606a" text-anchor="middle">${escapeXml(subtitle)}</text>`);
  parts.push(`<line x1="${marginX}" y1="${baselineY}" x2="${width - marginX}" y2="${baselineY}" stroke="#57606a" stroke-width="1.2"/>`);
  const colors = { AU: '#0969da', GC: '#1a7f37', GU: '#bc4c00' };
  const sortedPairs = [...result.base_pairs].sort((a, b) => (b.end - b.start) - (a.end - a.start));
  for (const pair of sortedPairs) {
    const x1 = xOf(pair.start - 1);
    const x2 = xOf(pair.end - 1);
    const span = pair.end - pair.start;
    const arch = 16 + (span / Math.max(1, n)) * 180;
    const top = baselineY - arch;
    parts.push(`<path d="M ${round2(x1)} ${baselineY} C ${round2(x1)} ${round2(top)} ${round2(x2)} ${round2(top)} ${round2(x2)} ${baselineY}" fill="none" stroke="${colors[pair.type] ?? '#8250df'}" stroke-width="1.4" opacity="0.85"/>`);
  }
  if (n > 0) {
    if (showLetters) {
      for (let index = 0; index < n; index++) {
        parts.push(`<text x="${round2(xOf(index))}" y="${baselineY + 18}" font-size="10" fill="#24292f" text-anchor="middle">${escapeXml(result.sequence[index])}</text>`);
      }
    } else if (showTicks) {
      for (let index = 0; index < n; index++) {
        const x = xOf(index);
        parts.push(`<line x1="${round2(x)}" y1="${baselineY - 4}" x2="${round2(x)}" y2="${baselineY + 4}" stroke="#24292f" stroke-width="1"/>`);
      }
    }
    const step = n > 100 ? 50 : n > 30 ? 10 : 5;
    for (let index = 0; index < n; index += step) {
      parts.push(`<text x="${round2(xOf(index))}" y="${baselineY + 36}" font-size="9" fill="#57606a" text-anchor="middle">${index + 1}</text>`);
    }
  }
  parts.push(`<text x="${marginX}" y="${height - 18}" font-size="10" fill="#57606a">dot-bracket: ${escapeXml(result.dot_bracket)}${result.dot_bracket.length > 180 ? ' …' : ''}</text>`);
  parts.push(`<text x="${marginX}" y="${height - 4}" font-size="9" fill="#57606a">blue AU · green GC · orange GU · unweighted Nussinov maximum-pairing diagram, not a free-energy prediction</text>`);
  return svgDocument({ width, height, title: `${title}: ${subtitle}`, description: 'RNA secondary-structure arc diagram (Nussinov base-pair maximisation)', body: parts.join('\n') });
}
