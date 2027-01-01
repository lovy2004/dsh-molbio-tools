// dsh-molbio-tools/tools/sequencing.mjs — sequencing and qPCR data.

import { resolveTable, numericColumn, findColumn, numericColumns, renderHistogram, renderBoxPlot, renderViolinPlot, renderLineChart, renderVolcanoPlot, renderHeatmap, MAX_HEATMAP_CELLS } from '../charts.mjs';
import { MolbioInputError, analyzeQpcr, labMath, normalizeSequence } from '../lib.mjs';
import { workspaceFilePath, writeWorkspaceFile } from '../papers.mjs';
import { linearFit, renderScatterChart, renderBarChart, renderGel } from '../plot.mjs';
import { analyzeAmplificationCurve, analyzeMeltCurve, planQpcrPlate } from '../qpcr-curve.mjs';
import { readTraceFromBytes, verifySanger } from '../sanger.mjs';
import { parseFasta } from '../seqio.mjs';
import { assembleReads, callEditingOutcomes } from '../sequencing.mjs';
import { withPictureOutputs, writeSvgFile } from './picture.mjs';
import { ATTACHED_IMAGE_SCHEMA, PICTURE_OUTPUT_PARAMS, attachImageWithoutPicture, define, imageNote, mergePictureOutputs, optionalNumber, requiredString } from './toolkit.mjs';
import { resolveVector } from './vector.mjs';
import { autoViewWritten, fsService, readFileBytes, resolveSandboxPolicy, sanitizeFastaName, wrapFasta, writeTextOutput } from './workspace.mjs';

const qpcrTool = define({
  name: 'molbio_qpcr_analysis',
  description: 'Analyse qPCR Ct values with the ΔΔCt method: means and SDs per group, ΔCt, ΔΔCt, and fold change (efficiency^-ΔΔCt). Pass four lists: target Ct in treated and control samples, and reference (housekeeping) Ct in the same samples. Ct values must be positive numbers.',
  parameters: {
    type: 'object',
    required: ['target_treated', 'target_control', 'reference_treated', 'reference_control'],
    properties: {
      target_treated: { type: 'array', items: { type: 'number' }, description: 'Ct values of the target gene in treated samples.' },
      target_control: { type: 'array', items: { type: 'number' }, description: 'Ct values of the target gene in control samples.' },
      reference_treated: { type: 'array', items: { type: 'number' }, description: 'Ct values of the reference gene in treated samples.' },
      reference_control: { type: 'array', items: { type: 'number' }, description: 'Ct values of the reference gene in control samples.' },
      efficiency: optionalNumber('Amplification efficiency as the per-cycle factor (1.5–2.5); default 2.0 (perfect 100% doubling).'),
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'target_treated_mean', 'target_treated_sd', 'target_control_mean', 'target_control_sd',
      'reference_treated_mean', 'reference_treated_sd', 'reference_control_mean', 'reference_control_sd',
      'delta_ct_treated', 'delta_ct_control', 'delta_delta_ct', 'fold_change',
    ],
    properties: {
      target_treated_mean: { type: 'number' },
      target_treated_sd: { type: 'number' },
      target_control_mean: { type: 'number' },
      target_control_sd: { type: 'number' },
      reference_treated_mean: { type: 'number' },
      reference_treated_sd: { type: 'number' },
      reference_control_mean: { type: 'number' },
      reference_control_sd: { type: 'number' },
      delta_ct_treated: { type: 'number' },
      delta_ct_control: { type: 'number' },
      delta_delta_ct: { type: 'number' },
      fold_change: { type: 'number' },
    },
  },
  render(value) {
    return [
      `ΔCt treated  = ${value.delta_ct_treated} (target ${value.target_treated_mean} ± ${value.target_treated_sd} − reference ${value.reference_treated_mean} ± ${value.reference_treated_sd})`,
      `ΔCt control  = ${value.delta_ct_control} (target ${value.target_control_mean} ± ${value.target_control_sd} − reference ${value.reference_control_mean} ± ${value.reference_control_sd})`,
      `ΔΔCt = ${value.delta_delta_ct}`,
      `fold change (efficiency^-ΔΔCt) = ${value.fold_change}`,
    ].join('\n');
  },
  execute(args) {
    const efficiency = args.efficiency ?? 2.0;
    if (typeof efficiency !== 'number' || efficiency < 1.5 || efficiency > 2.5) {
      throw new MolbioInputError('efficiency must be a per-cycle factor between 1.5 and 2.5 (2.0 = perfect doubling)');
    }
    return analyzeQpcr({
      targetTreated: args.target_treated,
      targetControl: args.target_control,
      referenceTreated: args.reference_treated,
      referenceControl: args.reference_control,
      efficiency,
    });
  },
});

const labMathTool = define({
  name: 'molbio_lab_math',
  description: 'Everyday bench calculations. dilution: give exactly 3 of {c1, v1, c2, v2} and the fourth is solved (C1·V1 = C2·V2). molarity: mass_mg, mw_g_per_mol, volume_ml → mM. copy_number: mass_ng and length_bp → template copies.',
  parameters: {
    type: 'object',
    required: ['operation'],
    properties: {
      operation: { type: 'string', enum: ['dilution', 'molarity', 'copy_number'], description: 'Which calculation to run.' },
      c1: optionalNumber('Starting concentration (dilution).'),
      v1: optionalNumber('Starting volume (dilution).'),
      c2: optionalNumber('Final concentration (dilution).'),
      v2: optionalNumber('Final volume (dilution).'),
      mass_mg: optionalNumber('Solute mass in mg (molarity).'),
      mw_g_per_mol: optionalNumber('Molecular weight in g/mol (molarity).'),
      volume_ml: optionalNumber('Final volume in mL (molarity).'),
      mass_ng: optionalNumber('DNA mass in ng (copy_number).'),
      length_bp: optionalNumber('DNA length in bp (copy_number).'),
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['operation', 'result', 'unit', 'detail'],
    properties: {
      operation: { type: 'string' },
      result: { type: 'number' },
      unit: { type: 'string' },
      detail: { type: 'string' },
    },
  },
  render(value) {
    return `${value.operation}: result = ${value.result} ${value.unit} (${value.detail})`;
  },
  execute(args) {
    return { operation: args.operation, ...labMath(args.operation, args) };
  },
});

const verifySangerTool = (ctx) => define({
  name: 'molbio_verify_sanger',
  description: 'Verify a clone by Sanger sequencing: read a trace file (.ab1 with quality values, or .seq/.txt/.fasta plain text), align it against a reference (sequence or .dna/.gb plasmid file, circular-aware), and report mismatches, deletions, insertions, coverage, identity, and amino-acid consequences inside a CDS window. Low-quality (<20) positions are flagged and excluded from a "differences found" verdict. The trace must be a sequencing read: an input as long as the reference is refused, because a partial alignment window is not a whole-molecule comparison (use molbio_align for that).',
  parameters: {
    type: 'object',
    required: ['trace_path'],
    properties: {
      trace_path: requiredString('Path to the .ab1 / .seq / .txt / .fasta trace file.'),
      reference: { type: 'string', description: 'Reference sequence (alternative to reference_path).' },
      reference_path: { type: 'string', description: 'Reference as a .dna/.gb/.fa file (alternative to reference).' },
      cds_start: { type: 'integer', description: '1-based start of the CDS on the reference for amino-acid reporting.' },
      cds_end: { type: 'integer', description: '1-based end of the CDS.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['verdict', 'trace_length', 'reference_length', 'aligned_span', 'identity_percent', 'differences'],
    properties: {
      verdict: { type: 'string', enum: ['match', 'match_with_low_quality_positions', 'differences_found'] },
      trace_length: { type: 'integer' },
      reference_length: { type: 'integer' },
      aligned_span: {
        type: 'object',
        additionalProperties: false,
        required: ['start', 'end'],
        properties: {
          start: { type: 'integer' },
          end: { type: 'integer' },
          wraps_origin: { type: 'boolean', description: 'true when the aligned span crosses the origin: it runs from start to reference_length and then 1 to end.' },
        },
      },
      identity_percent: { type: 'number' },
      quality_mean: { type: 'number' },
      differences: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'ref_pos', 'ref_base', 'trace_base'],
          properties: {
            kind: { type: 'string', enum: ['mismatch', 'deletion', 'insertion'] },
            ref_pos: { type: 'integer' },
            ref_base: { type: 'string' },
            trace_base: { type: 'string' },
            trace_pos: { type: 'integer' },
            quality: { type: 'integer' },
          },
        },
      },
      aa_changes: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['ref_pos', 'kind'],
          properties: {
            ref_pos: { type: 'integer' },
            kind: { type: 'string', enum: ['silent', 'missense', 'stop_codon_change', 'frameshift', 'in_frame_deletion', 'in_frame_insertion'] },
            length: { type: 'integer' },
            codon_before: { type: 'string' },
            codon_after: { type: 'string' },
            aa_before: { type: 'string' },
            aa_after: { type: 'string' },
            deleted_bases: { type: 'string' },
            note: { type: 'string' },
          },
        },
      },
      aa_changes_truncated: { type: 'boolean' },
    },
  },
  render(value) {
    const spanLength = value.aligned_span.wraps_origin === true
      ? value.reference_length - value.aligned_span.start + 1 + value.aligned_span.end
      : value.aligned_span.end - value.aligned_span.start + 1;
    const lines = [
      `verdict: ${value.verdict}`,
      `aligned ${value.aligned_span.start}-${value.aligned_span.end}${value.aligned_span.wraps_origin === true ? ' (wraps origin)' : ''} of ${value.reference_length} bp reference; identity ${value.identity_percent}%`,
      ...spanLength < value.reference_length
        ? [`note: the aligned window is ${spanLength} of ${value.reference_length} bp — a PARTIAL window, not a whole-molecule comparison`]
        : [],
      ...value.trace_length === value.reference_length
        ? ['note: the trace is as long as the reference — if this is a whole molecule rather than a read, use molbio_align']
        : [],
    ];
    if (value.quality_mean !== undefined) lines.push(`mean trace quality: ${value.quality_mean}`);
    const confident = value.differences.filter((d) => !(d.quality !== undefined && d.quality < 20));
    const low = value.differences.filter((d) => d.quality !== undefined && d.quality < 20);
    lines.push(`${confident.length} difference(s) at high confidence, ${low.length} at low quality:`);
    for (const d of [...confident, ...low].slice(0, 50)) {
      lines.push(`  ${d.kind} @ref ${d.ref_pos}: ${d.ref_base} → ${d.trace_base}${d.quality !== undefined ? ` (q${d.quality})` : ''}`);
    }
    if (value.aa_changes !== undefined && value.aa_changes.length > 0) {
      lines.push('amino-acid consequences in the CDS window:');
      for (const change of value.aa_changes) {
        if (change.kind === 'frameshift') lines.push(`  @${change.ref_pos}: frameshift (${change.note})`);
        else if (change.kind === 'in_frame_deletion') lines.push(`  @${change.ref_pos}: in-frame deletion of ${change.length} bp (${change.deleted_bases ?? ''} removed; aa ${change.aa_before ?? ''} deleted)`);
        else if (change.kind === 'in_frame_insertion') lines.push(`  @${change.ref_pos}: in-frame insertion of ${change.length} bp (${change.codon_before ?? ''}→${change.codon_after ?? ''}; aa ${change.aa_after ?? ''})`);
        else lines.push(`  @${change.ref_pos}: ${change.kind} ${change.aa_before}${change.aa_before === change.aa_after ? '' : '→' + change.aa_after} (${change.codon_before}→${change.codon_after})`);
      }
      if (value.aa_changes_truncated === true) lines.push(`  … more consequences exist than the ${value.aa_changes.length} listed above (the list is capped)`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const traceBytes = await readFileBytes(ctx, exec, args.trace_path);
    const trace = readTraceFromBytes(traceBytes, args.trace_path);
    // The anchored Smith-Waterman scans trace.length x ~1221 cells per anchor
    // window against ALIGN_LIMITS.maxCells (50M); above ~40k bases every trace
    // fails with an opaque matrix-budget error. A Sanger read is far shorter —
    // refuse a genome-sized "trace" with a clear message instead.
    if (trace.bases.length > 40_000) {
      throw new MolbioInputError(`the trace is ${trace.bases.length} bases; verify_sanger supports Sanger reads up to 40,000 bases. Use molbio_align for longer sequences.`);
    }
    let reference;
    let circular = true;
    if (args.reference !== undefined && args.reference !== '') {
      reference = normalizeSequence(args.reference, 'reference');
    } else if (args.reference_path !== undefined && args.reference_path !== '') {
      const vector = await resolveVector(ctx, exec, args, 'reference_path');
      reference = vector.sequence;
      circular = vector.circular;
    } else {
      throw new MolbioInputError('provide either `reference` (a sequence) or `reference_path` (a .dna/.gb/.fa file)');
    }
    if (trace.bases.length > reference.length) {
      throw new MolbioInputError(`the trace is ${trace.bases.length} bp, longer than the ${reference.length} bp reference — a read cannot exceed its reference; use molbio_align for a two-sequence comparison`);
    }
    return verifySanger({
      traceBases: trace.bases,
      traceQualities: trace.qualities,
      reference,
      circular,
      cdsStart: args.cds_start,
      cdsEnd: args.cds_end,
    });
  },
});

const qpcrEfficiencyTool = (ctx) => define({
  safe: (args) => (args.plot_path === undefined || args.plot_path === '') && (args.png_path === undefined || args.png_path === ''),
  name: 'molbio_qpcr_efficiency',
  description: 'Fit a qPCR standard curve from a dilution series: dilution_factors (e.g. [1, 10, 100, 1000]) with the matching ct_values. Fits Ct vs log10(relative quantity), reports slope, intercept, R², and amplification efficiency E = 10^(−1/slope) − 1. Pass plot_path to write the scatter + fit line as an SVG file in the workspace.',
  parameters: {
    type: 'object',
    required: ['dilution_factors', 'ct_values'],
    properties: {
      dilution_factors: { type: 'array', items: { type: 'number' }, description: 'Dilution factors, e.g. [1, 10, 100, 1000].' },
      ct_values: { type: 'array', items: { type: 'number' }, description: 'Ct values matching the dilution factors.' },
      plot_path: { type: 'string', description: 'Optional path to write the standard-curve SVG plot.' },
      auto_view: { type: 'boolean', description: 'Open the plot automatically with the OS default application (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['n', 'slope', 'intercept', 'r_squared', 'efficiency', 'efficiency_percent', 'points'],
    properties: {
      n: { type: 'integer' },
      slope: { type: 'number' },
      intercept: { type: 'number' },
      r_squared: { type: 'number' },
      efficiency: { type: 'number' },
      efficiency_percent: { type: 'number' },
      points: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['x', 'y'],
          properties: {
            x: { type: 'number' },
            y: { type: 'number' },
          },
        },
      },
      plot_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `standard curve from ${value.n} points: Ct = ${value.intercept} + ${value.slope}·log10(relative quantity)`,
      `R² = ${value.r_squared} · efficiency = ${value.efficiency_percent}%`,
    ];
    if (value.plot_path !== undefined) lines.push(`plot written to ${value.plot_path}${value.auto_viewed === true ? ' and opened automatically in your default viewer' : ''}`);
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const factors = args.dilution_factors;
    const cts = args.ct_values;
    if (!Array.isArray(factors) || !Array.isArray(cts) || factors.length !== cts.length || factors.length < 3) {
      throw new MolbioInputError('dilution_factors and ct_values must be arrays of the same length (>= 3)');
    }
    const xs = factors.map((f) => {
      if (typeof f !== 'number' || !Number.isFinite(f) || f <= 0) throw new MolbioInputError('dilution_factors must be positive numbers');
      return Math.log10(1 / f);
    });
    for (const ct of cts) {
      if (typeof ct !== 'number' || !Number.isFinite(ct)) throw new MolbioInputError('ct_values must be finite numbers');
    }
    const fit = linearFit(xs, cts);
    const efficiency = Math.pow(10, -1 / fit.slope) - 1;
    const out = {
      n: factors.length,
      slope: Math.round(fit.slope * 10000) / 10000,
      intercept: Math.round(fit.intercept * 10000) / 10000,
      r_squared: Math.round(fit.r_squared * 10000) / 10000,
      efficiency: Math.round(efficiency * 10000) / 10000,
      efficiency_percent: Math.round(efficiency * 10000) / 100,
      points: xs.map((x, i) => ({ x: Math.round(x * 10000) / 10000, y: cts[i] })),
    };
    const wantsPlot = args.plot_path !== undefined && args.plot_path !== '';
    const wantsPng = typeof args.png_path === 'string' && args.png_path !== '';
    if (wantsPlot || wantsPng) {
      const svg = renderScatterChart({
        title: 'qPCR standard curve',
        x_label: 'log10(relative quantity)',
        y_label: 'Ct',
        x: xs,
        y: cts,
        fit,
      });
      if (wantsPlot) {
        const fs = fsService(ctx);
        const policy = resolveSandboxPolicy(ctx, exec);
        const file = workspaceFilePath(args.plot_path, exec, policy?.workspaceRoot);
        await writeWorkspaceFile(fs, file, svg, policy);
        out.plot_path = file;
        out.auto_viewed = await autoViewWritten(args, file);
      }
      Object.assign(out, await withPictureOutputs(ctx, exec, args, svg, 'qpcr-standard-curve') ?? {});
    } else Object.assign(out, attachImageWithoutPicture(args, 'this tool only draws when plot_path or png_path names the file to write'));
    return out;
  },
});

// ── advanced qPCR curves (roadmap #15) ──────────────────────────────────────

const qpcrCurveTool = define({
  name: 'molbio_qpcr_curve',
  description: 'Advanced qPCR bench calculator with three modes. amplification: baseline-correct raw fluorescence (cycles + fluorescence, >=8 points), call Cq by a relative threshold and by the second derivative, and fit an increasing 4-parameter logistic (bottom, top, EC50 cycle, slope, R²). melt: call melting-temperature peaks from temperatures + fluorescence (central -dF/dT). plate_setup: lay out a 96-well plate from samples x targets x replicates and scale per-reaction master-mix, primer, probe and template volumes for an overage percentage; water is the remainder of reaction_volume_ul. Pick mode and supply the fields for that mode.',
  parameters: {
    type: 'object',
    required: ['mode'],
    properties: {
      mode: { type: 'string', enum: ['amplification', 'melt', 'plate_setup'], description: 'amplification: cycles + fluorescence; melt: temperatures + fluorescence; plate_setup: samples + targets + reaction volumes.' },
      cycles: { type: 'array', items: { type: 'number' }, description: 'amplification: cycle numbers, strictly increasing, at least 8 points.' },
      fluorescence: { type: 'array', items: { type: 'number' }, description: 'amplification: fluorescence matched 1:1 with cycles. melt: fluorescence matched 1:1 with temperatures (falls as the duplex melts).' },
      baseline_cycles: { type: 'integer', description: 'amplification: how many leading cycles set the baseline (median); default min(5, n-3), at least 3 cycles must remain.' },
      threshold_fraction: { type: 'number', description: 'amplification: call Cq where baseline-subtracted signal first crosses this fraction of its maximum (0 < x < 1, default 0.2).' },
      temperatures: { type: 'array', items: { type: 'number' }, description: 'melt: at least 5 unique temperatures; ascending or descending is accepted and sorted internally.' },
      min_peak_fraction: { type: 'number', description: 'melt: keep local -dF/dT maxima at least this fraction of the largest derivative (0 < x <= 1, default 0.1).' },
      samples: { type: 'array', items: { type: 'string' }, description: 'plate_setup: distinct sample names (1-24).' },
      targets: { type: 'array', items: { type: 'string' }, description: 'plate_setup: distinct target names (1-24).' },
      replicates: { type: 'integer', description: 'plate_setup: replicates per sample x target (default 3, 1-24).' },
      reaction_volume_ul: { type: 'number', description: 'plate_setup: total reaction volume in µL (required, >0 and <=1000).' },
      overage_percent: { type: 'number', description: 'plate_setup: extra percentage of reactions to prepare (default 10; 0-100); prepared_reactions rounds up.' },
      master_mix_per_reaction_ul: { type: 'number', description: 'plate_setup: master mix volume per reaction in µL (required).' },
      primer_per_reaction_ul: { type: 'number', description: 'plate_setup: combined primer volume per reaction in µL (default 0).' },
      probe_per_reaction_ul: { type: 'number', description: 'plate_setup: probe volume per reaction in µL (default 0).' },
      template_per_reaction_ul: { type: 'number', description: 'plate_setup: template volume per reaction in µL (default 0). Water fills the rest.' },
      fill_order: { type: 'string', enum: ['column', 'row'], description: 'plate_setup: well order. column = A1..H1 then A2.. (default); row = A1..A12 then B1...' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['mode', 'notes'],
    properties: {
      mode: { type: 'string', enum: ['amplification', 'melt', 'plate_setup'] },
      notes: { type: 'array', items: { type: 'string' } },
      amp_status: { type: 'string' },
      baseline: { type: 'number' },
      baseline_cycles: { type: 'integer' },
      baseline_sd: { type: 'number' },
      max_signal: { type: 'number' },
      threshold_fraction: { type: 'number' },
      threshold_above_baseline: { type: 'number' },
      cq_threshold: { type: 'number' },
      cq_second_derivative: { type: 'number' },
      fit_4pl: {
        type: 'object',
        additionalProperties: false,
        required: ['bottom', 'top', 'ec50_cycle', 'slope', 'r_squared'],
        properties: {
          bottom: { type: 'number' },
          top: { type: 'number' },
          ec50_cycle: { type: 'number' },
          slope: { type: 'number' },
          r_squared: { type: 'number' },
        },
      },
      peak_count: { type: 'integer' },
      peaks: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['tm', 'height', 'relative_height'],
          properties: {
            tm: { type: 'number' },
            height: { type: 'number' },
            relative_height: { type: 'number' },
          },
        },
      },
      main_peak_tm: { type: 'number' },
      plate_format: { type: 'string' },
      fill_order: { type: 'string' },
      total_reactions: { type: 'integer' },
      prepared_reactions: { type: 'integer' },
      overage_percent: { type: 'number' },
      reaction_volume_ul: { type: 'number' },
      water_per_reaction_ul: { type: 'number' },
      components: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'per_reaction_ul', 'total_ul'],
          properties: {
            name: { type: 'string' },
            per_reaction_ul: { type: 'number' },
            total_ul: { type: 'number' },
          },
        },
      },
      wells: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['well', 'sample', 'target', 'replicate'],
          properties: {
            well: { type: 'string' },
            sample: { type: 'string' },
            target: { type: 'string' },
            replicate: { type: 'integer' },
          },
        },
      },
    },
  },
  render(value) {
    if (value.mode === 'amplification') {
      if (value.amp_status === 'no_amplification') {
        return 'amplification: fluorescence never rose above the baseline; no Cq was called. baseline ' + value.baseline + ' (first ' + value.baseline_cycles + ' cycles, SD ' + value.baseline_sd + ').';
      }
      const lines = [
        'Cq by threshold (' + Math.round(value.threshold_fraction * 10000) / 100 + '% of max): ' + value.cq_threshold + '; Cq by second derivative: ' + value.cq_second_derivative,
        'baseline ' + value.baseline + ' (first ' + value.baseline_cycles + ' cycles, SD ' + value.baseline_sd + '); max signal ' + value.max_signal + '; threshold ' + value.threshold_above_baseline + ' above baseline',
      ];
      if (value.fit_4pl !== undefined) {
        lines.push('4PL: bottom ' + value.fit_4pl.bottom + ', top ' + value.fit_4pl.top + ', EC50 cycle ' + value.fit_4pl.ec50_cycle + ', slope ' + value.fit_4pl.slope + ', R² ' + value.fit_4pl.r_squared);
      }
      return lines.join('\n');
    }
    if (value.mode === 'melt') {
      if (value.peak_count === 0) return 'melt: no peak passed min_peak_fraction; peak_count 0.';
      return 'melt: ' + value.peak_count + ' peak(s); main Tm ' + value.main_peak_tm + '°C — ' + value.peaks.map((peak) => peak.tm + '°C (' + peak.relative_height + ' relative height)').join(', ');
    }
    const lines = [
      'plate setup: ' + value.total_reactions + ' reactions -> ' + value.prepared_reactions + ' prepared (' + value.overage_percent + '% overage); ' + value.reaction_volume_ul + ' µL each; water ' + value.water_per_reaction_ul + ' µL per reaction',
      value.components.map((item) => item.name + ' ' + item.per_reaction_ul + ' µL/reaction = ' + item.total_ul + ' µL').join('; '),
      'wells: ' + value.wells.map((well) => well.well + '=' + well.sample + '/' + well.target + '#' + well.replicate).join(', '),
    ];
    return lines.join('\n');
  },
  execute(args) {
    if (args.mode === 'amplification') {
      return analyzeAmplificationCurve({
        cycles: args.cycles,
        fluorescence: args.fluorescence,
        baselineCycles: args.baseline_cycles,
        thresholdFraction: args.threshold_fraction,
      });
    }
    if (args.mode === 'melt') {
      return analyzeMeltCurve({
        temperatures: args.temperatures,
        fluorescence: args.fluorescence,
        minPeakFraction: args.min_peak_fraction,
      });
    }
    if (args.mode === 'plate_setup') {
      return planQpcrPlate({
        samples: args.samples,
        targets: args.targets,
        replicates: args.replicates,
        reactionVolumeUl: args.reaction_volume_ul,
        overagePercent: args.overage_percent,
        masterMixPerReactionUl: args.master_mix_per_reaction_ul,
        primerPerReactionUl: args.primer_per_reaction_ul,
        probePerReactionUl: args.probe_per_reaction_ul,
        templatePerReactionUl: args.template_per_reaction_ul,
        fillOrder: args.fill_order,
      });
    }
    throw new MolbioInputError('mode must be amplification, melt or plate_setup');
  },
});

// ── charts from experiment data (molbio_plot) ───────────────────────────────

/**
 * Build the table a table-backed chart reads, honouring the "file OR inline
 * text" choice and naming which one is missing when neither is given.
 *
 * `data_path` is resolved against the session workspace before it reaches the fs
 * seam, exactly as the write path does: `ctx.fs.resolve` is handed whatever
 * spelling the model used, so a bare `ct.csv` would otherwise be looked up
 * outside the workspace. The read itself goes through `readFileBytes` (the
 * sandboxed fs seam with the session policy) — never `node:fs`.
 */
async function resolveChartTable(ctx, exec, args) {
  const fs = fsService(ctx);
  const policy = resolveSandboxPolicy(ctx, exec);
  const table = await resolveTable(args, async (path) => {
    const target = workspaceFilePath(path, exec, policy?.workspaceRoot);
    // Check existence first: a missing file otherwise reaches the parser as an
    // empty string and is reported as "the data has no rows", which sends the
    // caller looking for a formatting problem instead of a wrong path.
    const info = await fs.stat(await fs.resolve(target));
    if (info === undefined) {
      throw new MolbioInputError(`no file at ${target} — data_path is resolved against the session workspace, so pass a workspace-relative name or an absolute path inside it`);
    }
    const bytes = await readFileBytes(ctx, exec, target);
    return new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
  });
  if (table === null) {
    throw new MolbioInputError(`molbio_plot kind=${args.kind} needs data: pass data_path (a workspace CSV/TSV file) or data (inline CSV/TSV text), plus columns saying which column feeds the chart`);
  }
  return table;
}

/** Pick the single numeric series for a histogram or a one-column box plot. */
function singleValueSeries(table, requested, kindLabel) {
  if (requested !== undefined) return numericColumn(table, findColumn(table, requested, 'value_column'));
  const candidates = numericColumns(table);
  if (candidates.length === 1) return numericColumn(table, candidates[0]);
  if (candidates.length === 0) {
    throw new MolbioInputError(`the table has no numeric column for ${kindLabel}; columns are: ${table.column_names.map((name) => JSON.stringify(name)).join(', ')}`);
  }
  throw new MolbioInputError(`the table has ${candidates.length} numeric columns, so ${kindLabel} must say which one to use: pass value_column as one of ${candidates.map((column) => JSON.stringify(column.name)).join(', ')}`);
}

/** Row labels for a group column, in stable first-appearance order. */
function groupValues(table, column) {
  const order = [];
  for (const value of column.values) {
    const label = value === null ? '(missing)' : String(value);
    if (!order.includes(label)) order.push(label);
  }
  return order;
}

const plotTool = (ctx) => define({
  safe: false,
  name: 'molbio_plot',
  description: [
    'Draw an experiment-data chart as a standalone SVG file in the workspace.',
    'Data comes either from arrays in this call (bar, scatter) or from a workspace CSV/TSV table named by data_path — or inline table text via data — with `columns` saying which column feeds the chart.',
    'kinds: bar = labelled values with optional error bars; scatter = x/y points with an optional least-squares line; line = one or more series against a numeric x (group_column splits them); histogram = distribution of one numeric column (bins default to the Freedman-Diaconis rule); box = box-and-whisker per group (Q1-Q3 box, median, 1.5xIQR whiskers, outliers as dots); violin = the same samples as a kernel-density silhouette with the box summary inside it; volcano = effect size against significance from log2 fold-change and p columns (this computes no statistics — it plots the p-values the table already carries); heatmap = a row-by-column matrix, one cell per value, with a colour bar.',
    'Every computed statistic is returned in the result, so report those numbers instead of re-deriving them from the picture.',
    'output_path is required. The tool writes the SVG itself and then opens it with the OS default application (auto_view default true; set false to skip) — never reproduce the SVG text in the conversation.',
  ].join(' '),
  parameters: {
    type: 'object',
    required: ['kind', 'output_path'],
    properties: {
      kind: { type: 'string', enum: ['bar', 'scatter', 'line', 'histogram', 'box', 'violin', 'volcano', 'heatmap'], description: 'Chart type.' },
      output_path: requiredString('SVG file path in the workspace.'),
      title: { type: 'string', description: 'Chart title.' },
      x_label: { type: 'string', description: 'X axis label.' },
      y_label: { type: 'string', description: 'Y axis label.' },
      // ── data source ──────────────────────────────────────────────────────
      data_path: { type: 'string', description: 'Workspace CSV/TSV file holding the data (every table kind).' },
      data: { type: 'string', description: 'Inline CSV/TSV text, when the table is small enough to pass directly (alternative to data_path).' },
      columns: {
        type: 'object',
        additionalProperties: false,
        description: 'Which column feeds which role. Names must match the table header; when only one numeric column exists it may be omitted.',
        properties: {
          x: { type: 'string', description: 'line/histogram: the x (or sample) column. volcano: the log2 fold-change column.' },
          y: { type: 'string', description: 'line: the y column. volcano: the p-value column.' },
          group: { type: 'string', description: 'line/violin/box: split into one series (or box) per value.' },
          value: { type: 'string', description: 'histogram/box/violin: the column of values to summarise. heatmap long form: the cell value.' },
          label: { type: 'string', description: 'volcano: per-point label (e.g. a gene name); the top hits are annotated.' },
          row: { type: 'string', description: 'heatmap long form: the row label column.' },
          column: { type: 'string', description: 'heatmap long form: the column label column.' },
        },
      },
      delimiter: { type: 'string', enum: ['auto', 'comma', 'tab', 'semicolon', 'pipe'], description: 'Field separator; default auto (detected from the header line).' },
      header: { type: 'boolean', description: 'Whether the first row holds column names (default true).' },
      // ── per-kind knobs ───────────────────────────────────────────────────
      bins: { type: 'integer', description: 'histogram: number of bins; default the Freedman-Diaconis rule.' },
      markers: { type: 'boolean', description: 'line: draw a dot at each point (default true).' },
      bandwidth: { type: 'number', description: 'violin: kernel bandwidth; default Silverman rule of thumb.' },
      fold_change_threshold: { type: 'number', description: 'volcano: |log2FC| at or above which a point counts as changed (default 1).' },
      p_threshold: { type: 'number', description: 'volcano: p at or below which a point counts as significant (default 0.05).' },
      label_top: { type: 'integer', description: 'volcano: annotate this many top hits by significance (default 0).' },
      scale: { type: 'string', enum: ['none', 'row_zscore', 'log2'], description: 'heatmap: a DISPLAY transform applied before colouring (default none). row_zscore compares profiles whose levels differ; it is not a test.' },
      color_scale: { type: 'string', enum: ['auto', 'divergingRedBlue', 'viridis', 'blues', 'greys'], description: 'heatmap: colour ramp; default auto (diverging when the data has negative values, sequential otherwise).' },
      // ── inline forms (bar, scatter) ──────────────────────────────────────
      labels: { type: 'array', items: { type: 'string' }, description: 'bar: category labels.' },
      values: { type: 'array', items: { type: 'number' }, description: 'bar: values.' },
      errors: { type: 'array', items: { type: 'number' }, description: 'bar: optional error-bar half-widths (SD).' },
      x: { type: 'array', items: { type: 'number' }, description: 'scatter: x values.' },
      y: { type: 'array', items: { type: 'number' }, description: 'scatter: y values.' },
      fit: { type: 'boolean', description: 'scatter: draw the least-squares line (default false).' },
      auto_view: { type: 'boolean', description: 'Open the chart automatically with the OS default application (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['plot_path', 'kind', 'stats'],
    properties: {
      plot_path: { type: 'string' },
      kind: { type: 'string', enum: ['bar', 'scatter', 'line', 'histogram', 'box', 'violin', 'volcano', 'heatmap'] },
      // Whatever the chart computed: the five-number summary, the bin edges, the
      // per-series extents. `additionalProperties: true` because the shape is
      // kind-specific, and every value in it is lossless JSON.
      stats: { type: 'object', additionalProperties: true },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const viewNote = value.auto_viewed === true ? 'Opened automatically in your default viewer.' : 'Open the SVG file to view it.';
    // Only the rendered projection reaches a live trace, so the numbers a chart
    // actually computed are summarised HERE as well as returned in `stats`;
    // otherwise the model has a picture it cannot read values off and no text
    // to quote. Histograms are the exception: their bin edges are already in
    // `stats`, and pasting 200 of them into the transcript is noise.
    const round2 = (number) => (Number.isInteger(number) ? String(number) : String(Math.round(number * 100) / 100));
    let detail;
    if (value.kind === 'histogram') {
      detail = `${value.stats.count} values in ${value.stats.bin_count} bins (${value.stats.rule}), range ${round2(value.stats.min)} to ${round2(value.stats.max)}`;
    } else if (value.kind === 'box' || value.kind === 'violin') {
      detail = `${value.stats.series.length} series, ${value.stats.total_values} values`;
      for (const series of value.stats.series) {
        const outliers = series.outliers === undefined
          ? ''
          : `, outliers ${series.outliers.length === 0 ? 'none' : series.outliers.map(round2).join(', ')}`;
        detail += ` | ${series.label}: ${series.count} values, median ${round2(series.median)}, IQR ${round2(series.q1)}-${round2(series.q3)}, range ${round2(series.min)}-${round2(series.max)}${outliers}`;
      }
    } else if (value.kind === 'line') {
      detail = `${value.stats.series.length} series, ${value.stats.point_count} points, x ${round2(value.stats.x_range[0])} to ${round2(value.stats.x_range[1])}, y ${round2(value.stats.y_range[0])} to ${round2(value.stats.y_range[1])}`;
    } else if (value.kind === 'volcano') {
      detail = `${value.stats.count} points, ${value.stats.significant_count} significant (|log2FC| >= ${round2(value.stats.fold_change_threshold)} and p <= ${round2(value.stats.p_threshold)}): ${value.stats.up_count} up, ${value.stats.down_count} down, max -log10 p ${round2(value.stats.max_significance)}`;
    } else if (value.kind === 'heatmap') {
      detail = `${value.stats.rows} rows x ${value.stats.columns} columns, ${value.stats.cells} cells, values ${round2(value.stats.min)} to ${round2(value.stats.max)}, scale ${value.stats.scale}, colour ${value.stats.color_scale}`;
    } else {
      detail = `${value.stats.points} points`;
    }
    return `chart written to ${value.plot_path} (${value.kind}): ${detail}. ${viewNote}${imageNote(value)}`;
  },
  async execute(args, exec) {
    const kind = args.kind;
    let svg;
    let stats;
    let defaultName;
    if (kind === 'bar') {
      if (!Array.isArray(args.labels) || !Array.isArray(args.values) || args.labels.length !== args.values.length) {
        throw new MolbioInputError('kind=bar needs labels and values arrays of the same length');
      }
      svg = renderBarChart({ title: args.title, x_label: args.x_label, y_label: args.y_label, labels: args.labels, values: args.values, errors: args.errors });
      stats = { points: args.values.length };
      defaultName = 'bar-chart';
    } else if (kind === 'scatter') {
      if (!Array.isArray(args.x) || !Array.isArray(args.y) || args.x.length !== args.y.length) {
        throw new MolbioInputError('kind=scatter needs x and y arrays of the same length');
      }
      const fit = args.fit === true ? linearFit(args.x, args.y) : undefined;
      svg = renderScatterChart({ title: args.title, x_label: args.x_label, y_label: args.y_label, x: args.x, y: args.y, fit });
      stats = { points: args.x.length, ...fit === undefined ? {} : { fit } };
      defaultName = 'scatter';
    } else if (kind === 'histogram') {
      const table = await resolveChartTable(ctx, exec, args);
      const values = singleValueSeries(table, args.columns?.value, 'a histogram');
      const chart = renderHistogram({ title: args.title, x_label: args.x_label, y_label: args.y_label, values, bins: args.bins });
      svg = chart.svg;
      stats = { ...chart.stats, dropped_missing: table.row_count - chart.stats.count };
      defaultName = 'histogram';
    } else if (kind === 'box' || kind === 'violin') {
      const table = await resolveChartTable(ctx, exec, args);
      const kindLabel = kind === 'box' ? 'a box plot' : 'a violin plot';
      let series;
      if (args.columns?.group !== undefined) {
        const groupColumn = findColumn(table, args.columns.group, 'columns.group');
        const valueColumn = args.columns?.value !== undefined
          ? findColumn(table, args.columns.value, 'columns.value')
          : (() => {
              const numeric = numericColumns(table).filter((column) => column !== groupColumn);
              if (numeric.length !== 1) {
                throw new MolbioInputError(`kind=${kind} must say which column holds the values: pass columns.value as one of ${numeric.map((column) => JSON.stringify(column.name)).join(', ')}`);
              }
              return numeric[0];
            })();
        series = groupValues(table, groupColumn).map((label) => ({
          label,
          values: valueColumn.values.filter((_, index) => {
            const group = groupColumn.values[index];
            return (group === null ? '(missing)' : String(group)) === label;
          }).filter((value) => typeof value === 'number'),
        })).filter((entry) => entry.values.length > 0);
        if (series.length === 0) throw new MolbioInputError(`column ${JSON.stringify(valueColumn.name)} has no numeric values in any ${JSON.stringify(groupColumn.name)} group`);
      } else if (args.columns?.value !== undefined) {
        series = [{ label: args.columns.value, values: singleValueSeries(table, args.columns.value, kindLabel) }];
      } else {
        const numeric = numericColumns(table);
        if (numeric.length === 0) {
          throw new MolbioInputError(`the table has no numeric column for ${kindLabel}; columns are: ${table.column_names.map((name) => JSON.stringify(name)).join(', ')}`);
        }
        series = numeric.map((column) => ({ label: column.name, values: numericColumn(table, column) }));
      }
      const chart = kind === 'box'
        ? renderBoxPlot({ title: args.title, x_label: args.x_label, y_label: args.y_label, series })
        : renderViolinPlot({ title: args.title, x_label: args.x_label, y_label: args.y_label, series, bandwidth: args.bandwidth });
      svg = chart.svg;
      stats = { series: chart.stats, total_values: chart.marks, series_count: chart.stats.length };
      defaultName = kind === 'box' ? 'box-plot' : 'violin-plot';
    } else if (kind === 'line') {
      const table = await resolveChartTable(ctx, exec, args);
      const numeric = numericColumns(table);
      if (numeric.length === 0) {
        throw new MolbioInputError(`the table has no numeric column for a line chart; columns are: ${table.column_names.map((name) => JSON.stringify(name)).join(', ')}`);
      }
      const xColumn = args.columns?.x !== undefined ? findColumn(table, args.columns.x, 'columns.x') : numeric[0];
      const yColumn = args.columns?.y !== undefined
        ? findColumn(table, args.columns.y, 'columns.y')
        : numeric.find((column) => column !== xColumn) ?? (() => {
            throw new MolbioInputError(`kind=line must say which column holds the y values: pass columns.y as one of ${numeric.filter((column) => column !== xColumn).map((column) => JSON.stringify(column.name)).join(', ') || '(none — the table has only one numeric column)'}`);
          })();
      if (xColumn === yColumn) throw new MolbioInputError('kind=line needs two different columns for x and y');
      // Text x values are read as their row order, and the tool says so rather
      // than silently pretending a category is a number.
      const categoricalX = !xColumn.numeric;
      const axisLabel = categoricalX ? xColumn.values.map((value) => (value === null ? '' : String(value))) : undefined;
      const buildSeries = (label, indices) => {
        const pairs = indices
          .map((index) => ({ x: categoricalX ? index : xColumn.values[index], y: yColumn.values[index] }))
          .filter((pair) => typeof pair.y === 'number' && (categoricalX || typeof pair.x === 'number'))
          .sort((a, b) => a.x - b.x);
        return { label, x: pairs.map((pair) => pair.x), y: pairs.map((pair) => pair.y) };
      };
      let series;
      if (args.columns?.group !== undefined) {
        const groupColumn = findColumn(table, args.columns.group, 'columns.group');
        series = groupValues(table, groupColumn)
          .map((label) => buildSeries(label, groupColumn.values.map((value, index) => ((value === null ? '(missing)' : String(value)) === label ? index : -1)).filter((index) => index >= 0)))
          .filter((entry) => entry.x.length >= 2);
        if (series.length === 0) throw new MolbioInputError('no group in columns.group has at least 2 numeric points to draw');
      } else {
        const one = buildSeries(yColumn.name, xColumn.values.map((_, index) => index));
        if (one.x.length < 2) throw new MolbioInputError(`kind=line needs at least 2 rows where both ${JSON.stringify(xColumn.name)} and ${JSON.stringify(yColumn.name)} are numbers`);
        series = [one];
      }
      const xLabel = args.x_label !== undefined ? args.x_label : (categoricalX ? xColumn.name : undefined);
      const chart = renderLineChart({ title: args.title, x_label: xLabel, y_label: args.y_label, series, markers: args.markers });
      svg = chart.svg;
      stats = { ...chart.stats, x_column: xColumn.name, y_column: yColumn.name, categorical_x: categoricalX };
      if (categoricalX) stats.note = `column ${JSON.stringify(xColumn.name)} is not numeric, so rows are spaced evenly in their file order and labelled with their values`;
      defaultName = 'line-chart';
    } else if (kind === 'volcano') {
      const table = await resolveChartTable(ctx, exec, args);
      const numeric = numericColumns(table);
      if (numeric.length < 2) {
        throw new MolbioInputError(`kind=volcano needs two numeric columns (log2 fold change and p); this table has ${numeric.length}: columns are ${table.column_names.map((name) => JSON.stringify(name)).join(', ')}`);
      }
      const foldColumn = args.columns?.x !== undefined ? findColumn(table, args.columns.x, 'columns.x') : numeric[0];
      const pColumn = args.columns?.y !== undefined
        ? findColumn(table, args.columns.y, 'columns.y')
        : numeric.find((column) => column !== foldColumn) ?? (() => {
            throw new MolbioInputError(`kind=volcano must say which column holds the p-values: pass columns.y as one of ${numeric.filter((column) => column !== foldColumn).map((column) => JSON.stringify(column.name)).join(', ')}`);
          })();
      if (foldColumn === pColumn) throw new MolbioInputError('kind=volcano needs two different columns for the fold change and the p-value');
      const labelColumn = args.columns?.label === undefined ? undefined : findColumn(table, args.columns.label, 'columns.label');
      const points = [];
      for (let index = 0; index < table.row_count; index++) {
        const fold = foldColumn.values[index];
        const p = pColumn.values[index];
        // A row missing either number is skipped, and the count is reported:
        // silently treating a missing p as 1 would invent "not significant".
        if (typeof fold !== 'number' || typeof p !== 'number') continue;
        points.push({
          label: labelColumn === undefined ? '' : String(labelColumn.values[index] ?? ''),
          log2fc: fold,
          p,
        });
      }
      if (points.length === 0) throw new MolbioInputError(`no row has both ${JSON.stringify(foldColumn.name)} and ${JSON.stringify(pColumn.name)} as numbers`);
      const chart = renderVolcanoPlot({
        title: args.title,
        x_label: args.x_label,
        y_label: args.y_label,
        points,
        fold_change_threshold: args.fold_change_threshold,
        p_threshold: args.p_threshold,
        label_top: args.label_top,
      });
      svg = chart.svg;
      stats = { ...chart.stats, fold_column: foldColumn.name, p_column: pColumn.name, skipped_rows: table.row_count - points.length };
      if (labelColumn !== undefined) stats.label_column = labelColumn.name;
      defaultName = 'volcano';
    } else if (kind === 'heatmap') {
      const table = await resolveChartTable(ctx, exec, args);
      const rowName = args.columns?.row;
      const columnName = args.columns?.column;
      const valueName = args.columns?.value;
      let rows;
      let columns;
      let matrix;
      let layout;
      if (rowName !== undefined || columnName !== undefined) {
        // Long form: one row per (row, column) pair.
        if (rowName === undefined || columnName === undefined || valueName === undefined) {
          throw new MolbioInputError('the long heatmap form needs columns.row, columns.column AND columns.value together');
        }
        const rowColumn = findColumn(table, rowName, 'columns.row');
        const columnColumn = findColumn(table, columnName, 'columns.column');
        const cellColumn = findColumn(table, valueName, 'columns.value');
        const rowLabels = groupValues(table, rowColumn);
        const columnLabels = groupValues(table, columnColumn);
        const lookup = new Map();
        for (let index = 0; index < table.row_count; index++) {
          const value = cellColumn.values[index];
          if (typeof value !== 'number') continue;
          const key = `${rowColumn.values[index] === null ? '(missing)' : String(rowColumn.values[index])}\u0000${columnColumn.values[index] === null ? '(missing)' : String(columnColumn.values[index])}`;
          // A duplicated cell keeps the LAST reading and is reported, rather
          // than silently summing or overwriting without a trace.
          lookup.set(key, value);
        }
        if (rowLabels.length * columnLabels.length > MAX_HEATMAP_CELLS) {
          throw new MolbioInputError(`the long-form heatmap grid is ${rowLabels.length} x ${columnLabels.length} = ${rowLabels.length * columnLabels.length} cells; the limit is ${MAX_HEATMAP_CELLS} (a larger grid cannot be drawn legibly in one figure)`);
        }
        rows = rowLabels;
        columns = columnLabels;
        matrix = rowLabels.map((row) => columnLabels.map((column) => {
          const value = lookup.get(`${row}\u0000${column}`);
          return value === undefined ? null : value;
        }));
        layout = 'long';
      } else {
        // Wide form: the first non-numeric column is the row labels (or none)
        // and every numeric column is a matrix column.
        const numeric = numericColumns(table);
        if (numeric.length === 0) {
          throw new MolbioInputError(`kind=heatmap needs numeric columns; this table has none: columns are ${table.column_names.map((name) => JSON.stringify(name)).join(', ')}`);
        }
        const labelColumn = table.columns.find((column) => !column.numeric);
        let selected;
        if (valueName === undefined) {
          selected = numeric;
        } else {
          const chosen = findColumn(table, valueName, 'columns.value');
          if (!chosen.numeric) throw new MolbioInputError(`columns.value ${JSON.stringify(valueName)} is not a numeric column`);
          selected = [chosen];
        }
        rows = labelColumn === undefined
          ? Array.from({ length: table.row_count }, (_, index) => `row ${index + 1}`)
          : labelColumn.values.map((value) => (value === null ? '' : String(value)));
        columns = selected.map((column) => column.name);
        if (rows.length * columns.length > MAX_HEATMAP_CELLS) {
          throw new MolbioInputError(`the heatmap grid is ${rows.length} x ${columns.length} = ${rows.length * columns.length} cells; the limit is ${MAX_HEATMAP_CELLS} (a larger grid cannot be drawn legibly in one figure)`);
        }
        matrix = selected.map((column) => column.values).reduce((acc, values) => {
          values.forEach((value, index) => {
            if (acc[index] === undefined) acc[index] = [];
            acc[index].push(value);
          });
          return acc;
        }, []);
        layout = 'wide';
      }
      const chart = renderHeatmap({
        title: args.title,
        x_label: args.x_label,
        y_label: args.y_label,
        rows,
        columns,
        matrix,
        scale: args.scale,
        color_scale: args.color_scale === 'auto' ? undefined : args.color_scale,
      });
      svg = chart.svg;
      stats = { ...chart.stats, layout };
      defaultName = 'heatmap';
    } else {
      throw new MolbioInputError(`kind must be one of ${['bar', 'scatter', 'line', 'histogram', 'box', 'violin', 'volcano', 'heatmap'].map((value) => JSON.stringify(value)).join(', ')}`);
    }
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, defaultName);
    return mergePictureOutputs({ plot_path: file, kind, stats, auto_viewed: viewed }, attached);
  },
});

// ── sequence analysis and records (batch 3) ────────────────────────────────

// ── virtual agarose gel (v13) ──────────────────────────────────────────────

const virtualGelTool = (ctx) => define({
  safe: false,
  name: 'molbio_virtual_gel',
  description: 'Render a virtual agarose gel as an SVG file in the workspace. Each lane lists the EXPECTED DNA fragment sizes in bp (e.g. a restriction digest, a PCR, or a ligation check) and the tool draws the band pattern with a size ladder so the expected picture can be compared against a real gel. The tool writes the SVG file itself.',
  parameters: {
    type: 'object',
    required: ['lanes'],
    properties: {
      lanes: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['label', 'fragments'],
          properties: {
            label: { type: 'string', description: 'Lane label (e.g. "EcoRI digest" or a sample name).' },
            fragments: { type: 'array', items: { type: 'integer' }, description: 'Expected fragment sizes in bp (1-50000).' },
          },
        },
        description: '1-12 lanes, each with a label and the expected fragment sizes.',
      },
      ladder: { type: 'string', enum: ['1kb', '100bp'], description: 'Size ladder; default "1kb" (250 bp - 10 kb).' },
      title: { type: 'string', description: 'Gel title (default "Agarose gel").' },
      output_path: { type: 'string', description: 'Optional SVG file path; default: <title>.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the gel automatically with the OS default application (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['svg_path', 'lane_count', 'band_count', 'ladder'],
    properties: {
      svg_path: { type: 'string' },
      lane_count: { type: 'integer' },
      band_count: { type: 'integer' },
      ladder: { type: 'string', enum: ['1kb', '100bp'] },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const viewNote = value.auto_viewed === true ? 'Opened automatically in your default viewer.' : 'Open the SVG file to view it.';
    return `Virtual gel SVG saved to ${value.svg_path}: ${value.lane_count} lane(s), ${value.band_count} band(s), ladder ${value.ladder}. ${viewNote}${imageNote(value)}`;
  },
  async execute(args, exec) {
    if (!Array.isArray(args.lanes) || args.lanes.length < 1 || args.lanes.length > 12) {
      throw new MolbioInputError('lanes must be an array of 1-12 lane objects');
    }
    const lanes = args.lanes.map((lane) => {
      const fragments = (lane.fragments ?? []).map((size) => {
        if (!Number.isInteger(size) || size < 1 || size > 50000) {
          throw new MolbioInputError(`fragment sizes must be integers between 1 and 50000 bp, got ${JSON.stringify(size)}`);
        }
        return size;
      });
      return { label: String(lane.label ?? ''), fragments };
    });
    const ladder = args.ladder ?? '1kb';
    const title = args.title ?? 'Agarose gel';
    const svg = renderGel({ title, lanes, ladder, showLadder: true });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, { output_path: args.output_path, auto_view: args.auto_view, attach_image: args.attach_image, png_path: args.png_path }, svg, title);
    return mergePictureOutputs({
      svg_path: file,
      lane_count: lanes.length,
      band_count: lanes.reduce((sum, lane) => sum + lane.fragments.length, 0),
      ladder,
      auto_viewed: viewed,
    }, attached);
  },
});

// ── v0.28.0: sequencing read sets (#27/#31) ─────────────────────────────────

const READ_IN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['sequence'],
  properties: {
    name: { type: 'string', description: 'Read name (default readN).' },
    sequence: { type: 'string', description: 'Read bases (IUPAC DNA).' },
    qualities: { type: 'array', items: { type: 'number' }, description: 'Optional per-base Phred qualities (0-100).' },
  },
};

async function readSequencingInputs(ctx, exec, args) {
  const reads = [];
  for (const path of args.paths ?? []) {
    const bytes = await readFileBytes(ctx, exec, path);
    const lower = String(path).toLowerCase();
    // A multi-record FASTA is a read SET, not a malformed trace: expand it into
    // one named read per record so a file can be handed over as-is.
    if (lower.endsWith('.fasta') || lower.endsWith('.fa') || lower.endsWith('.fna')) {
      const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
      const entries = text.trimStart().startsWith('>') ? parseFasta(text) : [];
      if (entries.length > 1) {
        for (const entry of entries) reads.push({ name: entry.id, sequence: normalizeSequence(entry.sequence, `read ${entry.id}`) });
        continue;
      }
    }
    const trace = readTraceFromBytes(bytes, path);
    const name = String(path).split(/[\\/]/).pop().replace(/\.[^.]*$/, '') || 'read';
    reads.push({ name, sequence: trace.bases, qualities: trace.qualities });
  }
  for (const read of args.reads ?? []) reads.push(read);
  if (reads.length === 0) throw new MolbioInputError('provide paths (sequencing files) and/or an inline reads array');
  return reads;
}

const ASSEMBLED_READ_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'orientation', 'start', 'end', 'length', 'trimmed_bases', 'overlap_left', 'overlap_right', 'mismatches'],
  properties: {
    name: { type: 'string' },
    orientation: { type: 'string', enum: ['forward', 'reverse'] },
    start: { type: 'integer' },
    end: { type: 'integer' },
    length: { type: 'integer' },
    trimmed_bases: { type: 'integer' },
    overlap_left: { type: 'integer' },
    overlap_right: { type: 'integer' },
    mismatches: { type: 'integer' },
  },
};

const UNPLACED_READ_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'reason'],
  properties: {
    name: { type: 'string' },
    reason: { type: 'string' },
  },
};

const sangerAssembleTool = (ctx) => define({
  safe: (args) => args.output_path === undefined || args.output_path === '',
  name: 'molbio_sanger_assemble',
  description: 'Assemble a handful of Sanger reads (1-24 .ab1/.seq/.fasta files, or inline reads) into one quality-weighted consensus contig by greedy overlap-layout. Each read is tried in both orientations; quality trimming (default Phred 20 at the ends), overlap length/mismatch limits and exact-overlap circular closure (opt-in) are configurable. Reports every read\'s placement, coverage, conflicts and any unplaced read, and can write the contig as FASTA. This is not a genome assembler and does not merge paired-end reads.',
  parameters: {
    type: 'object',
    properties: {
      paths: { type: 'array', items: { type: 'string' }, description: 'Sequencing files: .ab1 (with qualities), .seq/.txt/.fasta (plain bases).' },
      reads: { type: 'array', items: READ_IN_SCHEMA, description: 'Inline reads (alternative or in addition to paths).' },
      name: { type: 'string', description: 'Contig name (default contig).' },
      min_overlap: { type: 'integer', description: 'Minimum acceptable overlap in bases (5-500, default 20).' },
      max_overlap: { type: 'integer', description: 'Longest overlap tested (min_overlap-2000, default 250).' },
      max_mismatch_fraction: { type: 'number', description: 'Mismatch fraction allowed inside an overlap (0-0.5, default 0.1).' },
      trim_quality: { type: 'number', description: 'Trim read ends below this Phred value (0-60, default 20; 0 disables).' },
      circular: { type: 'boolean', description: 'Try exact-overlap circular closure of the finished contig (default false).' },
      output_path: { type: 'string', description: 'Optional FASTA output path for the contig.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'sequence', 'length', 'read_count', 'placed_count', 'coverage_mean', 'coverage_min', 'conflicts', 'conflict_positions', 'circular_requested', 'circularized', 'circular_overlap', 'reads', 'unplaced', 'saved_to', 'notes'],
    properties: {
      name: { type: 'string' },
      sequence: { type: 'string' },
      length: { type: 'integer' },
      read_count: { type: 'integer' },
      placed_count: { type: 'integer' },
      coverage_mean: { type: 'number' },
      coverage_min: { type: 'integer' },
      conflicts: { type: 'integer' },
      conflict_positions: { type: 'array', items: { type: 'integer' } },
      circular_requested: { type: 'boolean' },
      circularized: { type: 'boolean' },
      circular_overlap: { type: 'integer' },
      reads: { type: 'array', items: ASSEMBLED_READ_SCHEMA },
      unplaced: { type: 'array', items: UNPLACED_READ_SCHEMA },
      saved_to: { type: 'string' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`${value.name}: ${value.length} bp from ${value.placed_count}/${value.read_count} read(s) · coverage ${value.coverage_mean}× (min ${value.coverage_min}×) · ${value.conflicts} conflict(s)`];
    for (const read of value.reads) lines.push(`  ${read.name} ${read.orientation} ${read.start}-${read.end} (${read.length} bp, overlaps ${read.overlap_left}/${read.overlap_right}, ${read.mismatches} mismatch(es), ${read.trimmed_bases} trimmed)`);
    if (value.unplaced.length > 0) lines.push(`unplaced: ${value.unplaced.map((read) => `${read.name} (${read.reason})`).join('; ')}`);
    if (value.circular_requested) lines.push(value.circularized ? `circularized by removing a ${value.circular_overlap} bp exact end overlap` : 'circular closure requested but no acceptable end overlap was found');
    if (value.saved_to !== '') lines.push(`contig written to ${value.saved_to}`);
    for (const note of value.notes) lines.push(`note: ${note}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const reads = await readSequencingInputs(ctx, exec, args);
    const result = assembleReads(reads, {
      name: args.name,
      minOverlap: args.min_overlap,
      maxOverlap: args.max_overlap,
      maxMismatchFraction: args.max_mismatch_fraction,
      trimQuality: args.trim_quality,
      circular: args.circular,
    });
    const savedTo = args.output_path === undefined || args.output_path === ''
      ? ''
      : await writeTextOutput(ctx, exec, args.output_path, `>${sanitizeFastaName(result.name)}\n${wrapFasta(result.sequence)}`);
    return { ...result, saved_to: savedTo };
  },
});

const VARIANT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'position', 'ref', 'alt', 'length'],
  properties: {
    kind: { type: 'string', enum: ['mismatch', 'deletion', 'insertion'] },
    position: { type: 'integer' },
    end: { type: 'integer' },
    ref: { type: 'string' },
    alt: { type: 'string' },
    length: { type: 'integer' },
  },
};

const ALLELE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['signature', 'label', 'count', 'frequency', 'variants', 'variant_count', 'edited_from', 'edited_to', 'effect', 'protein_change', 'representative', 'mean_identity'],
  properties: {
    signature: { type: 'string' },
    label: { type: 'string' },
    count: { type: 'integer' },
    frequency: { type: 'number' },
    variants: { type: 'array', items: VARIANT_SCHEMA },
    variant_count: { type: 'integer' },
    edited_from: { type: 'integer' },
    edited_to: { type: 'integer' },
    effect: { type: 'string', enum: ['wild_type', 'silent', 'missense', 'nonsense', 'frameshift', 'in_frame_indel', 'outside_cds', 'not_evaluated'] },
    protein_change: { type: 'string' },
    representative: { type: 'string' },
    mean_identity: { type: 'number' },
  },
};

const editingOutcomeTool = (ctx) => define({
  name: 'molbio_editing_outcome',
  description: 'Cluster ALL reads against the reference in ONE call and report each allele\'s frequency and (inside an optional CDS) its protein effect — do not call this once per read and do not re-derive the effect with molbio_translate, a script, or a shell command; the result already carries frameshift/missense/nonsense/silent/in_frame_indel. Pass every read in `reads` as [{name, sequence}] with sequences copied exactly (or pass `paths` for .ab1/.seq/.fasta files instead of retyping them), and pass the COMPLETE reference molecule in `reference` — not the CDS and not one of the reads; `cds_start`/`cds_end` are 1-based inclusive coordinates ON that reference. Reads align in both orientations; reads below the identity/span thresholds are reported as unaligned rather than forced into an allele. Frequencies are fractions of the ALIGNED reads (read-fraction clustering, NOT TIDE peak decomposition). A `wild_type` allele means a read identical to the reference; if you expected wild-type reads and none appear, check that `reference` is the full molecule. One call answers the whole read set: the CDS effect is already classified, so a translate pass, a shell script or a per-allele re-call adds nothing. Read fidelity decides the answer: prefer `paths`, and if you retype a sequence check its length against the reference first — one missing base turns a 3 bp in-frame deletion into a frameshift.',
  parameters: {
    type: 'object',
    properties: {
      paths: { type: 'array', items: { type: 'string' }, description: 'Sequencing files (.ab1/.seq/.fasta); prefer this over retyping inline sequences when the reads are files.' },
      reads: { type: 'array', items: READ_IN_SCHEMA, description: 'Inline reads; each item needs sequence (IUPAC DNA, copied exactly) and accepts name/qualities. Pass all reads in one call.' },
      reference: { type: 'string', description: 'The COMPLETE reference molecule (alternative to reference_path), not the CDS; cds_start/cds_end index into it.' },
      reference_path: { type: 'string', description: 'Path to the reference .dna/.gb/.fa file.' },
      circular: { type: 'boolean', description: 'Treat the reference as circular (default true); pass false for a linear amplicon, because the wrong topology misplaces reads that span the ends.' },
      min_frequency: { type: 'number', description: 'Omit alleles below this aligned-read fraction (0-1, default 0.01).' },
      identity_threshold: { type: 'number', description: 'Minimum alignment identity for a read to count (0-1, default 0.6).' },
      cds_start: { type: 'integer', description: 'Optional CDS start (1-based inclusive) ON the reference; give both cds_start and cds_end or neither.' },
      cds_end: { type: 'integer', description: 'Optional CDS end (1-based inclusive) ON the reference.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['reference_length', 'circular', 'total_reads', 'aligned_reads', 'unaligned_reads', 'unaligned', 'alleles', 'allele_count', 'cds_start', 'cds_end', 'notes'],
    properties: {
      reference_length: { type: 'integer' },
      circular: { type: 'boolean' },
      total_reads: { type: 'integer' },
      aligned_reads: { type: 'integer' },
      unaligned_reads: { type: 'integer' },
      unaligned: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'identity'], properties: { name: { type: 'string' }, identity: { type: 'number' } } } },
      alleles: { type: 'array', items: ALLELE_SCHEMA },
      allele_count: { type: 'integer' },
      cds_start: { type: 'integer' },
      cds_end: { type: 'integer' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`${value.aligned_reads}/${value.total_reads} read(s) aligned to a ${value.reference_length} bp ${value.circular ? 'circular' : 'linear'} reference · ${value.allele_count} allele(s)`];
    for (const allele of value.alleles) {
      const span = allele.edited_from === 0 ? '' : ` @${allele.edited_from}-${allele.edited_to}`;
      lines.push(`  ${(allele.frequency * 100).toFixed(1)}% (${allele.count}) ${allele.label}${span}${allele.effect === 'not_evaluated' ? '' : ` → ${allele.effect}${allele.protein_change === '' ? '' : ' ' + allele.protein_change}`}`);
    }
    if (value.unaligned_reads > 0) lines.push(`${value.unaligned_reads} read(s) did not align (${value.unaligned.map((read) => `${read.name} ${read.identity}%`).join(', ')})`);
    lines.push('Read-fraction clustering, not TIDE: mixed Sanger peaks are not decomposed; frequencies are fractions of the aligned reads.');
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args, 'reference_path');
    const reads = await readSequencingInputs(ctx, exec, args);
    return callEditingOutcomes(reads, vector.sequence, {
      circular: args.circular,
      minFrequency: args.min_frequency,
      identityThreshold: args.identity_threshold,
      cdsStart: args.cds_start,
      cdsEnd: args.cds_end,
    });
  },
});

export { qpcrTool, labMathTool, verifySangerTool, qpcrEfficiencyTool, qpcrCurveTool, plotTool, virtualGelTool, sangerAssembleTool, editingOutcomeTool };
