/**
 * dsh-molbio-tools/protein-disorder.mjs
 *
 * Coiled-coil and disorder heuristics (#22).
 *
 * Three documented sequence heuristics, all estimates:
 *   1. COILS-style coiled-coil scan: a 28-residue window scored against a
 *      seven-position heptad log-odds-like matrix (a/d hydrophobic, e/g
 *      electrostatic, b/c/f permissive) over all seven heptad registers.
 *      This is a simplified heptad-propensity matrix, NOT the original Lupas
 *      COILS weight matrix and its logistic value is not a calibrated
 *      probability.
 *   2. IUPred-style disorder: a local composition pairwise-energy core using
 *      Kyte-Doolittle contact energies, with a sigmoid mapping. It is an
 *      approximation of the IUPred idea, not IUPred / IUPred2A.
 *   3. Charge-hydropathy / FoldIndex boundary: FoldIndex = 2.785 * H_norm -
 *      |mean net charge at pH 7| - 1.151 (Prilusky et al. 2005), where H_norm
 *      is the Kyte-Doolittle mean scaled to [0, 1].
 *
 * No external data, network, or trained weights are used.
 */

import { MolbioInputError, round2 } from './lib.mjs';
import { countAminoAcids, netCharge, normalizeProtein } from './protein.mjs';

/** Shared input ceiling for the heuristic annotation tools. */
export const PROTEIN_DISORDER_LIMITS = Object.freeze({ maxSequenceLength: 20000 });

const AA20 = [...'ACDEFGHIKLMNPQRSTVWY'];
const round3 = (value) => Math.round(value * 1000) / 1000;

/** Kyte-Doolittle hydropathy (identical to the scale protein.mjs uses for GRAVY). */
const KYTE_DOOLITTLE = {
  A: 1.8, R: -4.5, N: -3.5, D: -3.5, C: 2.5, Q: -3.5, E: -3.5, G: -0.4,
  H: -3.2, I: 4.5, L: 3.8, K: -3.9, M: 1.9, F: 2.8, P: -1.6, S: -0.8,
  T: -0.7, W: -0.9, Y: -1.3, V: 4.2,
};

/** Normalize Kyte-Doolittle [-4.5, 4.5] to [0, 1]. */
const CONTACT_SCALE = Object.fromEntries(AA20.map((aa) => [aa, (KYTE_DOOLITTLE[aa] + 4.5) / 9]));

/**
 * Simplified heptad propensity matrix (rows a, b, c, d, e, f, g; columns in
 * AA20 order). Values express canonical coiled-coil biases: positions a/d
 * favor hydrophobic residues, e/g favor charged residues, and b/c/f are
 * permissive. Each row is centered at module load so random sequence expects
 * a window score near zero. These are heuristic weights, not the published
 * Lupas COILS matrix.
 */
const COIL_ROWS = [
  // a
  [0.6, 0.2, -3.0, -3.0, 1.0, -2.0, -1.0, 1.5, -3.0, 1.6, 1.2, -2.0, -3.0, -2.0, -3.0, -1.5, -1.0, 1.3, 0.5, 0.8],
  // b
  [0.1, 0.0, 0.3, 0.4, -0.5, -0.5, 0.1, -0.5, 0.3, -0.5, -0.4, 0.2, -1.2, 0.3, 0.3, 0.2, 0.1, -0.5, -0.4, -0.3],
  // c
  [0.1, 0.0, 0.3, 0.4, -0.5, -0.5, 0.1, -0.5, 0.3, -0.5, -0.4, 0.2, -1.2, 0.3, 0.3, 0.2, 0.1, -0.5, -0.4, -0.3],
  // d
  [0.5, 0.2, -3.0, -3.0, 1.1, -2.0, -1.0, 1.4, -3.0, 1.6, 1.1, -2.0, -3.0, -2.0, -3.0, -1.5, -1.0, 1.3, 0.4, 0.7],
  // e
  [0.2, 0.0, 0.9, 1.3, -0.8, -0.8, 0.3, -0.8, 1.3, -0.9, -0.6, 0.3, -2.0, 0.7, 1.1, 0.2, 0.0, -0.8, -0.7, -0.5],
  // f
  [0.0, 0.0, 0.2, 0.3, -0.5, -0.5, 0.1, -0.6, 0.3, -0.6, -0.4, 0.2, -1.3, 0.2, 0.3, 0.2, 0.1, -0.5, -0.4, -0.3],
  // g
  [0.2, 0.0, 0.8, 1.3, -0.8, -0.8, 0.3, -0.8, 1.2, -0.9, -0.6, 0.3, -2.0, 0.7, 1.1, 0.2, 0.0, -0.8, -0.6, -0.5],
];
const COIL_MATRIX = COIL_ROWS.map((row) => {
  const mean = row.reduce((sum, value) => sum + value, 0) / row.length;
  return Object.freeze(Object.fromEntries(AA20.map((aa, index) => [aa, row[index] - mean])));
});

/** CC_WINDOW residues = four heptads; all seven registers are scanned. */
export const CC_WINDOW = 28;
export const CC_REGISTERS = 7;
/** Logistic mapping of the window log-odds-like sum (heuristic, not calibrated). */
const CC_OFFSET = 11;
const CC_SCALE = 4;

/** Heuristic coiled-coil probability-like score in (0, 1). */
export function coilProbability(score) {
  return 1 / (1 + Math.exp(-(score - CC_OFFSET) / CC_SCALE));
}

function windowCoilScore(sequence, start, register) {
  let score = 0;
  for (let offset = 0; offset < CC_WINDOW; offset++) {
    const heptad = (offset + register) % 7;
    score += COIL_MATRIX[heptad][sequence[start + offset]];
  }
  return score;
}

function scanCoiledCoil(sequence, threshold, maxRegions) {
  if (sequence.length < CC_WINDOW) {
    return { evaluated: false, window: CC_WINDOW, registers_scanned: CC_REGISTERS, best_score: 0, best_probability: 0, best_start: 0, best_end: 0, best_register: 0, regions: [], truncated: false };
  }
  const windows = [];
  let best = { score: -Infinity, register: 0, start: 0 };
  for (let start = 0; start + CC_WINDOW <= sequence.length; start++) {
    let windowBest = -Infinity;
    let windowRegister = 0;
    for (let register = 0; register < CC_REGISTERS; register++) {
      const score = windowCoilScore(sequence, start, register);
      if (score > windowBest) {
        windowBest = score;
        windowRegister = register;
      }
    }
    const probability = coilProbability(windowBest);
    windows.push({ start, end: start + CC_WINDOW - 1, register: windowRegister, score: windowBest, probability });
    if (windowBest > best.score) best = { score: windowBest, register: windowRegister, start };
  }
  const regions = [];
  let current = null;
  for (const window of windows) {
    if (window.probability < threshold) {
      if (current !== null) {
        regions.push(current);
        current = null;
      }
      continue;
    }
    if (current === null) {
      current = { start: window.start, end: window.end, peak: window };
    } else {
      current.end = Math.max(current.end, window.end);
      if (window.score > current.peak.score) current.peak = window;
    }
  }
  if (current !== null) regions.push(current);
  const truncated = regions.length > maxRegions;
  const kept = (truncated ? regions.slice(0, maxRegions) : regions).map((region) => ({
    start: region.start + 1,
    end: region.end + 1,
    length: region.end - region.start + 1,
    peak_window_start: region.peak.start + 1,
    peak_window_end: region.peak.end + 1,
    register: region.peak.register,
    score: round3(region.peak.score),
    probability: round3(region.peak.probability),
  }));
  return {
    evaluated: true,
    window: CC_WINDOW,
    registers_scanned: CC_REGISTERS,
    best_score: round3(best.score),
    best_probability: round3(coilProbability(best.score)),
    best_start: best.start + 1,
    best_end: best.start + CC_WINDOW,
    best_register: best.register,
    regions: kept,
    truncated,
  };
}

/** Disorder energy midpoint/scale on the normalized contact scale (heuristic). */
const DISORDER_MID = -0.22;
const DISORDER_SCALE = 0.04;

function localDisorderPoints(sequence, window) {
  const half = Math.floor(window / 2);
  const points = [];
  for (let index = 0; index < sequence.length; index++) {
    const from = Math.max(0, index - half);
    const to = Math.min(sequence.length, index + half + 1);
    let sum = 0;
    let sumSquares = 0;
    const width = to - from;
    for (let position = from; position < to; position++) {
      const h = CONTACT_SCALE[sequence[position]];
      sum += h;
      sumSquares += h * h;
    }
    const energy = width > 1 ? -((sum * sum - sumSquares) / (width * (width - 1))) : 0;
    const score = 1 / (1 + Math.exp(-(energy - DISORDER_MID) / DISORDER_SCALE));
    points.push({ position: index + 1, amino_acid: sequence[index], score: round3(score) });
  }
  return points;
}

function disorderRegions(points, threshold, minLength, maxRegions) {
  const regions = [];
  let current = null;
  for (const point of points) {
    if (point.score >= threshold) {
      if (current === null) current = { start: point.position, end: point.position, sum: point.score, max: point.score, maxPosition: point.position, count: 1 };
      else {
        current.end = point.position;
        current.sum += point.score;
        current.count += 1;
        if (point.score > current.max) {
          current.max = point.score;
          current.maxPosition = point.position;
        }
      }
    } else if (current !== null) {
      if (current.count >= minLength) regions.push(current);
      current = null;
    }
  }
  if (current !== null && current.count >= minLength) regions.push(current);
  const truncated = regions.length > maxRegions;
  const kept = (truncated ? regions.slice(0, maxRegions) : regions).map((region) => ({
    start: region.start,
    end: region.end,
    length: region.count,
    mean_score: round3(region.sum / region.count),
    max_score: round3(region.max),
    max_position: region.maxPosition,
  }));
  return { regions: kept, truncated };
}

/**
 * Coiled-coil, disorder and FoldIndex heuristics for one protein sequence.
 *
 * @param {string} rawSequence protein one-letter codes
 * @param {{disorderWindow?: number, disorderThreshold?: number, minRegionLength?: number, coiledCoilThreshold?: number, maxRegions?: number}} [options]
 */
export function proteinDisorderProfile(rawSequence, options = {}) {
  const sequence = normalizeProtein(rawSequence);
  if (sequence.length > PROTEIN_DISORDER_LIMITS.maxSequenceLength) {
    throw new MolbioInputError(`the protein is ${sequence.length} residues; the limit is ${PROTEIN_DISORDER_LIMITS.maxSequenceLength} per scan`);
  }
  const disorderWindow = options.disorderWindow ?? 25;
  if (!Number.isInteger(disorderWindow) || disorderWindow < 5 || disorderWindow > 101 || disorderWindow % 2 === 0) {
    throw new MolbioInputError('disorder_window must be an odd integer between 5 and 101 (default 25)');
  }
  const disorderThreshold = options.disorderThreshold ?? 0.5;
  if (typeof disorderThreshold !== 'number' || !Number.isFinite(disorderThreshold) || disorderThreshold < 0 || disorderThreshold > 1) {
    throw new MolbioInputError('disorder_threshold must be a number between 0 and 1 (default 0.5)');
  }
  const minRegionLength = options.minRegionLength ?? 3;
  if (!Number.isInteger(minRegionLength) || minRegionLength < 1 || minRegionLength > 1000) {
    throw new MolbioInputError('min_region_length must be an integer between 1 and 1000 (default 3)');
  }
  const coiledCoilThreshold = options.coiledCoilThreshold ?? 0.5;
  if (typeof coiledCoilThreshold !== 'number' || !Number.isFinite(coiledCoilThreshold) || coiledCoilThreshold < 0 || coiledCoilThreshold > 1) {
    throw new MolbioInputError('coiled_coil_threshold must be a number between 0 and 1 (default 0.5)');
  }
  const maxRegions = options.maxRegions ?? 200;
  if (!Number.isInteger(maxRegions) || maxRegions < 1 || maxRegions > 2000) {
    throw new MolbioInputError('max_regions must be an integer between 1 and 2000 (default 200)');
  }

  const coiledCoil = scanCoiledCoil(sequence, coiledCoilThreshold, maxRegions);
  const points = localDisorderPoints(sequence, disorderWindow);
  const disorder = disorderRegions(points, disorderThreshold, minRegionLength, maxRegions);

  let meanHydropathy = 0;
  for (const aa of sequence) meanHydropathy += KYTE_DOOLITTLE[aa];
  meanHydropathy /= sequence.length;
  const normalizedHydropathy = Math.min(1, Math.max(0, (meanHydropathy + 4.5) / 9));
  const counts = countAminoAcids(sequence);
  const totalCharge = netCharge(sequence, counts, 7.0, 'bjellqvist');
  const meanCharge = totalCharge / sequence.length;
  const absCharge = Math.abs(meanCharge);
  const boundaryCharge = 2.785 * normalizedHydropathy - 1.151;
  const foldIndex = 2.785 * normalizedHydropathy - absCharge - 1.151;
  const folded = foldIndex >= 0;

  let sumScore = 0;
  let maxScore = -1;
  let maxPosition = 1;
  for (const point of points) {
    sumScore += point.score;
    if (point.score > maxScore) {
      maxScore = point.score;
      maxPosition = point.position;
    }
  }

  const notes = [
    'Coiled-coil: COILS-style 28-residue window log-odds over a simplified heptad propensity matrix across all seven registers; NOT the original Lupas COILS matrix and not a calibrated probability.',
    'Disorder: IUPred-style local pairwise-energy approximation using Kyte-Doolittle contact energies; NOT IUPred/IUPred2A.',
    'FoldIndex = 2.785 * normalized mean hydropathy - |mean net charge at pH 7| - 1.151 (heuristic boundary; not a structural prediction).',
  ];
  if (!coiledCoil.evaluated) notes.push(`the protein is shorter than the 28-residue coiled-coil window; no coiled-coil scan was run`);

  return {
    length: sequence.length,
    disorder_window: disorderWindow,
    disorder_threshold: disorderThreshold,
    min_region_length: minRegionLength,
    coiled_coil_threshold: coiledCoilThreshold,
    coiled_coil: coiledCoil,
    disorder: {
      window: disorderWindow,
      threshold: disorderThreshold,
      min_region_length: minRegionLength,
      mean_score: round3(sumScore / points.length),
      max_score: round3(maxScore),
      max_position: maxPosition,
      regions: disorder.regions,
      truncated: disorder.truncated,
      points,
    },
    fold_index: {
      mean_hydropathy: round3(meanHydropathy),
      mean_hydropathy_normalized: round3(normalizedHydropathy),
      mean_net_charge_ph7: round3(meanCharge),
      abs_mean_net_charge_ph7: round3(absCharge),
      charge_hydropathy_boundary: round3(boundaryCharge),
      fold_index: round3(foldIndex),
      fold_index_class: folded ? 'folded_tendency' : 'disordered_tendency',
      charge_hydropathy_class: folded ? 'folded_tendency' : 'disordered_tendency',
      pka_set: 'bjellqvist',
    },
    notes,
  };
}
