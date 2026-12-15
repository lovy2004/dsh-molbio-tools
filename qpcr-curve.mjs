/**
 * qpcr-curve.mjs — advanced qPCR curve analysis (roadmap #15).
 *
 * Pure, dependency-free calculations used by molbio_qpcr_curve:
 *   amplification — baseline-correct raw fluorescence, call Cq by a relative
 *                    threshold and by the second derivative, fit a 4-parameter
 *                    logistic curve;
 *   melt           — call peaks in the negative first derivative of a melt curve;
 *   plate_setup    — scale a one-reaction master mix to a 96-well layout.
 *
 * The functions are deterministic and never touch files or the network. All
 * numerical results are rounded here to keep the tool output readable.
 */

import { MolbioInputError } from './lib.mjs';

export const QPCR_CURVE_LIMITS = {
  maxCycles: 500,
  maxMeltPoints: 2000,
  maxPlateWells: 96,
  maxSamples: 24,
  maxTargets: 24,
  maxReplicates: 24,
};

function round(value, digits = 4) {
  if (!Number.isFinite(value)) return value;
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function finiteNumbers(value, label, minLength, maxLength) {
  if (!Array.isArray(value)) throw new MolbioInputError(label + ' must be an array of numbers');
  if (value.length < minLength) throw new MolbioInputError(label + ' needs at least ' + minLength + ' points');
  if (value.length > maxLength) throw new MolbioInputError(label + ' has ' + value.length + ' points; the limit is ' + maxLength);
  for (const item of value) {
    if (typeof item !== 'number' || !Number.isFinite(item)) throw new MolbioInputError(label + ' must contain only finite numbers');
  }
  return value;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function standardDeviation(values) {
  if (values.length === 0) return 0;
  let mean = 0;
  for (const value of values) mean += value;
  mean /= values.length;
  let sum = 0;
  for (const value of values) sum += (value - mean) ** 2;
  return Math.sqrt(sum / values.length);
}

function logistic(z) {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

/**
 * Fit an increasing 4-parameter logistic: y = bottom + (top-bottom)/(1+exp(-slope*(x-ec50))).
 * Fitted by deterministic coordinate search over (ec50, log slope); for each
 * candidate the two asymptotes are solved by linear least squares. No random
 * starts, no dependency on an optimiser package.
 */
export function fitFourParameterLogistic(xs, ys) {
  const n = xs.length;
  let minY = Infinity;
  let maxY = -Infinity;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    if (ys[i] < minY) minY = ys[i];
    if (ys[i] > maxY) maxY = ys[i];
    sy += ys[i];
  }
  if (!(maxY > minY)) throw new MolbioInputError('the fluorescence is flat; a 4PL fit needs a rising signal');
  const meanY = sy / n;
  let sst = 0;
  for (let i = 0; i < n; i++) sst += (ys[i] - meanY) ** 2;
  if (!(sst > 0)) throw new MolbioInputError('the fluorescence is flat; a 4PL fit needs a rising signal');

  const mid = minY + (maxY - minY) / 2;
  let half = 0;
  while (half < n && ys[half] < mid) half++;
  if (half >= n) half = n - 1;
  let xInit = xs[half];
  if (half > 0 && ys[half] !== ys[half - 1]) {
    xInit = xs[half - 1] + ((mid - ys[half - 1]) / (ys[half] - ys[half - 1])) * (xs[half] - xs[half - 1]);
  }
  const span = Math.max(1e-9, xs[n - 1] - xs[0]);

  const evaluate = (x0, logSlope) => {
    const slope = Math.exp(logSlope);
    const f = new Array(n);
    let sf = 0;
    let sff = 0;
    let sfy = 0;
    for (let i = 0; i < n; i++) {
      const value = logistic(slope * (xs[i] - x0));
      f[i] = value;
      sf += value;
      sff += value * value;
      sfy += value * ys[i];
    }
    const denom = n * sff - sf * sf;
    if (denom < 1e-18) return { sse: Infinity };
    const a = (n * sfy - sf * sy) / denom;
    if (!(a > 1e-12)) return { sse: Infinity };
    const bottom = (sy - a * sf) / n;
    const top = bottom + a;
    let sse = 0;
    for (let i = 0; i < n; i++) {
      const residual = ys[i] - (bottom + a * f[i]);
      sse += residual * residual;
    }
    return { sse, bottom, top, slope, x0 };
  };

  let best;
  for (const startLogSlope of [Math.log(0.7), 0, Math.log(1.5), Math.log(4)]) {
    let x0 = xInit;
    let logSlope = startLogSlope;
    let current = evaluate(x0, logSlope);
    let stepX = span / 8;
    let stepU = 0.7;
    for (let iteration = 0; iteration < 250; iteration++) {
      let improved = false;
      for (const [dx, du] of [[stepX, 0], [-stepX, 0], [0, stepU], [0, -stepU]]) {
        const nextX = x0 + dx;
        const nextU = logSlope + du;
        if (nextX < xs[0] - span || nextX > xs[n - 1] + span || nextU < -9.2 || nextU > 9.2) continue;
        const candidate = evaluate(nextX, nextU);
        if (candidate.sse < current.sse) { x0 = nextX; logSlope = nextU; current = candidate; improved = true; break; }
      }
      if (!improved) {
        stepX /= 2;
        stepU /= 2;
        if (stepX < span * 1e-5 && stepU < 1e-4) break;
      }
    }
    if (Number.isFinite(current.sse) && (best === undefined || current.sse < best.sse)) best = { ...current };
  }
  if (best === undefined) throw new MolbioInputError('a 4-parameter logistic fit could not be computed for this curve');
  return {
    bottom: round(best.bottom, 4),
    top: round(best.top, 4),
    ec50_cycle: round(best.x0, 3),
    slope: round(best.slope, 4),
    r_squared: round(1 - best.sse / sst, 6),
  };
}

/**
 * Baseline-correct an amplification curve and call Cq two ways.
 * threshold_fraction is the fraction of the maximum baseline-subtracted signal
 * at which the first upward crossing is linearly interpolated.
 */
export function analyzeAmplificationCurve(options = {}) {
  const cycles = finiteNumbers(options.cycles, 'cycles', 8, QPCR_CURVE_LIMITS.maxCycles);
  const fluorescence = finiteNumbers(options.fluorescence, 'fluorescence', 1, QPCR_CURVE_LIMITS.maxCycles);
  if (fluorescence.length !== cycles.length) throw new MolbioInputError('cycles and fluorescence must have the same length');
  for (let i = 1; i < cycles.length; i++) {
    if (!(cycles[i] > cycles[i - 1])) throw new MolbioInputError('cycles must be strictly increasing');
  }
  const n = cycles.length;
  const baselineCycles = options.baselineCycles ?? Math.min(5, n - 3);
  if (!Number.isInteger(baselineCycles) || baselineCycles < 1 || baselineCycles > n - 3) {
    throw new MolbioInputError('baseline_cycles must be an integer from 1 to ' + (n - 3) + ' (three or more cycles must remain)');
  }
  const thresholdFraction = options.thresholdFraction ?? 0.2;
  if (typeof thresholdFraction !== 'number' || !Number.isFinite(thresholdFraction) || thresholdFraction <= 0 || thresholdFraction >= 1) {
    throw new MolbioInputError('threshold_fraction must be a number greater than 0 and less than 1');
  }
  const baseline = median(fluorescence.slice(0, baselineCycles));
  const adjusted = fluorescence.map((value) => value - baseline);
  let maxSignal = -Infinity;
  for (let i = baselineCycles; i < n; i++) if (adjusted[i] > maxSignal) maxSignal = adjusted[i];
  const baselineSd = standardDeviation(fluorescence.slice(0, baselineCycles));
  const notes = [
    'Cq(threshold) is the first upward crossing of ' + round(thresholdFraction * 100, 2) + '% of the maximum baseline-subtracted signal, linearly interpolated between cycles.',
    'Cq(second derivative) is the cycle of the largest central second difference of the baseline-subtracted curve.',
    'The 4PL (increasing logistic) is fitted by deterministic least-squares coordinate search; its ec50_cycle is a curve midpoint, not a Cq call.',
  ];
  if (!(maxSignal > 0)) {
    notes.push('The fluorescence never rose above the baseline; no Cq was called.');
    return {
      mode: 'amplification',
      amp_status: 'no_amplification',
      baseline: round(baseline, 4),
      baseline_cycles: baselineCycles,
      baseline_sd: round(baselineSd, 4),
      threshold_fraction: thresholdFraction,
      notes,
    };
  }
  const thresholdAboveBaseline = maxSignal * thresholdFraction;
  let crossing = -1;
  for (let i = baselineCycles; i < n; i++) { if (adjusted[i] >= thresholdAboveBaseline) { crossing = i; break; } }
  let cqThreshold;
  if (crossing < 0) cqThreshold = cycles[n - 1];
  else if (crossing === 0) cqThreshold = cycles[0];
  else {
    const dy = adjusted[crossing] - adjusted[crossing - 1];
    cqThreshold = cycles[crossing - 1] + (dy === 0 ? 0 : (thresholdAboveBaseline - adjusted[crossing - 1]) / dy) * (cycles[crossing] - cycles[crossing - 1]);
  }
  let bestD2 = -Infinity;
  let cqSecond = cycles[Math.max(1, baselineCycles - 1)];
  for (let i = Math.max(1, baselineCycles - 1); i < n - 1; i++) {
    const hLeft = cycles[i] - cycles[i - 1];
    const hRight = cycles[i + 1] - cycles[i];
    const slopeLeft = (adjusted[i] - adjusted[i - 1]) / hLeft;
    const slopeRight = (adjusted[i + 1] - adjusted[i]) / hRight;
    const d2 = 2 * (slopeRight - slopeLeft) / (hLeft + hRight);
    if (d2 > bestD2) { bestD2 = d2; cqSecond = cycles[i]; }
  }
  const out = {
    mode: 'amplification',
    amp_status: 'amplified',
    baseline: round(baseline, 4),
    baseline_cycles: baselineCycles,
    baseline_sd: round(baselineSd, 4),
    max_signal: round(maxSignal, 4),
    threshold_fraction: thresholdFraction,
    threshold_above_baseline: round(thresholdAboveBaseline, 4),
    cq_threshold: round(cqThreshold, 3),
    cq_second_derivative: round(cqSecond, 3),
    notes,
  };
  try {
    out.fit_4pl = fitFourParameterLogistic(cycles, fluorescence);
  } catch (error) {
    out.notes = [...notes, '4PL fit was not returned: ' + error.message];
  }
  return out;
}

/**
 * Call melting-temperature peaks from the negative first derivative of a melt
 * curve. The temperature axis may be ascending or descending; it is sorted.
 */
export function analyzeMeltCurve(options = {}) {
  const temperatures = finiteNumbers(options.temperatures, 'temperatures', 5, QPCR_CURVE_LIMITS.maxMeltPoints);
  const fluorescence = finiteNumbers(options.fluorescence, 'fluorescence', 1, QPCR_CURVE_LIMITS.maxMeltPoints);
  if (fluorescence.length !== temperatures.length) throw new MolbioInputError('temperatures and fluorescence must have the same length');
  const minPeakFraction = options.minPeakFraction ?? 0.1;
  if (typeof minPeakFraction !== 'number' || !Number.isFinite(minPeakFraction) || minPeakFraction <= 0 || minPeakFraction > 1) {
    throw new MolbioInputError('min_peak_fraction must be greater than 0 and at most 1');
  }
  const pairs = temperatures.map((temperature, index) => ({ temperature, fluorescence: fluorescence[index] }));
  pairs.sort((a, b) => a.temperature - b.temperature);
  for (let i = 1; i < pairs.length; i++) {
    if (pairs[i].temperature === pairs[i - 1].temperature) throw new MolbioInputError('temperatures must be unique; duplicates cannot be differentiated');
  }
  const derivative = new Array(pairs.length).fill(-Infinity);
  let maxDerivative = -Infinity;
  for (let i = 1; i < pairs.length - 1; i++) {
    const slope = (pairs[i + 1].fluorescence - pairs[i - 1].fluorescence) / (pairs[i + 1].temperature - pairs[i - 1].temperature);
    derivative[i] = -slope;
    if (derivative[i] > maxDerivative) maxDerivative = derivative[i];
  }
  if (!(maxDerivative > 0)) throw new MolbioInputError('no melt peak: fluorescence does not decrease with temperature (the negative first derivative is never positive)');
  const peaks = [];
  const minHeight = maxDerivative * minPeakFraction;
  for (let i = 1; i < pairs.length - 1; i++) {
    if (derivative[i] >= derivative[i - 1] && derivative[i] > derivative[i + 1] && derivative[i] >= minHeight) {
      peaks.push({
        tm: round(pairs[i].temperature, 3),
        height: round(derivative[i], 4),
        relative_height: round(derivative[i] / maxDerivative, 4),
      });
    }
  }
  peaks.sort((a, b) => b.height - a.height || a.tm - b.tm);
  const notes = [
    'Melting peaks are local maxima of -dF/dT, computed by the central difference of the sorted temperatures.',
    'The reported height is on the fluorescence units of the input; it is not a concentration.',
  ];
  if (peaks.length === 0) notes.push('No interior local maximum reached min_peak_fraction; try a lower threshold.');
  const out = { mode: 'melt', peak_count: peaks.length, peaks, notes };
  if (peaks.length > 0) out.main_peak_tm = peaks[0].tm;
  return out;
}

/**
 * Plan a 96-well qPCR plate (column- or row-major) and scale a per-reaction
 * master mix by sample x target x replicates plus overage.
 */
export function planQpcrPlate(options = {}) {
  const names = (value, label, max) => {
    if (!Array.isArray(value) || value.length === 0) throw new MolbioInputError(label + ' must be a non-empty array of names');
    if (value.length > max) throw new MolbioInputError(label + ' has ' + value.length + ' names; the limit is ' + max);
    const out = value.map((item) => {
      if (typeof item !== 'string' || item.trim() === '') throw new MolbioInputError(label + ' must contain non-empty strings');
      return item.trim();
    });
    if (new Set(out).size !== out.length) throw new MolbioInputError(label + ' contains a duplicate name');
    return out;
  };
  const samples = names(options.samples, 'samples', QPCR_CURVE_LIMITS.maxSamples);
  const targets = names(options.targets, 'targets', QPCR_CURVE_LIMITS.maxTargets);
  const replicates = options.replicates ?? 3;
  if (!Number.isInteger(replicates) || replicates < 1 || replicates > QPCR_CURVE_LIMITS.maxReplicates) {
    throw new MolbioInputError('replicates must be an integer from 1 to ' + QPCR_CURVE_LIMITS.maxReplicates);
  }
  const volume = options.reactionVolumeUl;
  if (typeof volume !== 'number' || !Number.isFinite(volume) || volume <= 0 || volume > 1000) throw new MolbioInputError('reaction_volume_ul must be a number greater than 0 and at most 1000');
  const masterMix = options.masterMixPerReactionUl;
  if (typeof masterMix !== 'number' || !Number.isFinite(masterMix) || masterMix < 0) throw new MolbioInputError('master_mix_per_reaction_ul must be a non-negative number');
  const optionalVolume = (value, label) => {
    if (!(typeof value === 'number') || !Number.isFinite(value) || value < 0) throw new MolbioInputError(label + ' must be a non-negative number');
    return value;
  };
  const primer = optionalVolume(options.primerPerReactionUl ?? 0, 'primer_per_reaction_ul');
  const probe = optionalVolume(options.probePerReactionUl ?? 0, 'probe_per_reaction_ul');
  const template = optionalVolume(options.templatePerReactionUl ?? 0, 'template_per_reaction_ul');
  const overagePercent = options.overagePercent ?? 10;
  if (typeof overagePercent !== 'number' || !Number.isFinite(overagePercent) || overagePercent < 0 || overagePercent > 100) {
    throw new MolbioInputError('overage_percent must be a number from 0 to 100');
  }
  const fillOrder = options.fillOrder ?? 'column';
  if (fillOrder !== 'column' && fillOrder !== 'row') throw new MolbioInputError('fill_order must be either column or row');
  const used = masterMix + primer + probe + template;
  if (used > volume + 1e-9) throw new MolbioInputError('the per-reaction components sum to ' + round(used, 3) + ' uL, more than reaction_volume_ul ' + volume);
  const water = Math.max(0, volume - used);
  const nominal = samples.length * targets.length * replicates;
  if (nominal > QPCR_CURVE_LIMITS.maxPlateWells) {
    throw new MolbioInputError('the design needs ' + nominal + ' wells; a 96-well plate has 96. Reduce samples, targets or replicates.');
  }
  const prepared = Math.ceil(nominal * (1 + overagePercent / 100) - 1e-9);
  const wells = [];
  for (let s = 0; s < samples.length; s++) {
    for (let t = 0; t < targets.length; t++) {
      for (let r = 1; r <= replicates; r++) {
        const index = wells.length;
        const row = fillOrder === 'column' ? index % 8 : Math.floor(index / 12);
        const column = fillOrder === 'column' ? Math.floor(index / 8) + 1 : index % 12 + 1;
        wells.push({ well: 'ABCDEFGH'[row] + column, sample: samples[s], target: targets[t], replicate: r });
      }
    }
  }
  const component = (name, per) => ({ name, per_reaction_ul: round(per, 4), total_ul: round(per * prepared, 3) });
  const components = [
    component('master_mix', masterMix),
    component('primer', primer),
    component('probe', probe),
    component('template', template),
    component('water', water),
  ];
  return {
    mode: 'plate_setup',
    plate_format: '96-well',
    fill_order: fillOrder,
    total_reactions: nominal,
    prepared_reactions: prepared,
    overage_percent: overagePercent,
    reaction_volume_ul: round(volume, 3),
    water_per_reaction_ul: round(water, 4),
    components,
    wells,
    notes: [
      'Volumes scale with prepared_reactions = ceil(total_reactions * (1 + overage_percent/100)); water is the remainder of the reaction volume.',
      'Wells run ' + (fillOrder === 'column' ? 'down each column (A1..H1, then A2..)' : 'along each row (A1..A12, then B1..)') + ' in sample, then target, then replicate order.',
    ],
  };
}
