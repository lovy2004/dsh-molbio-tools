// dsh-molbio-tools/tools/bench.mjs — bench analysis.

import { codonUsageAnalysis } from '../codon.mjs';
import { gcComposition, renderCompositionSvg } from '../composition.mjs';
import { fastqQcReport, renderFastqQcReport } from '../fastq-qc.mjs';
import { trimFastq } from '../fastq-trim.mjs';
import { MolbioInputError } from '../lib.mjs';
import { progressiveAlign, normalizeMsaSequence } from '../msa.mjs';
import { workspaceFilePath, writeWorkspaceFile } from '../papers.mjs';
import { simulatePcr, PCR_DEFAULTS, pcrGel } from '../pcr.mjs';
import { TREE_METHODS, DISTANCE_MODELS, LAYOUTS, coverageShortfall, PHYLO_LIMITS, distanceMatrix, upgmaTree, neighbourJoiningTree, bootstrapSupport, applySupport, consensusTree, toNewick, renderTreeSvg } from '../phylo.mjs';
import { CODON_HOSTS } from '../protein.mjs';
import { parseFasta, parseFastq, toFasta, toFastq } from '../seqio.mjs';
import { writeSvgFile } from './picture.mjs';
import { loadSequenceFromPath, loadSequenceRecords } from './sequence-input.mjs';
import { ATTACHED_IMAGE_SCHEMA, PICTURE_OUTPUT_PARAMS, define, imageNote, mergePictureOutputs, requiredString } from './toolkit.mjs';
import { fsService, readFileBytes, resolveSandboxPolicy } from './workspace.mjs';

// ── v19: bench analysis (FASTQ QC, codon usage, phylogeny, PCR, GC/CpG) ─────
// ── v19: bench analysis (FASTQ QC, codon usage, phylogeny, PCR, GC/CpG) ─────

const PCR_SITE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'end', 'mismatches', 'mismatch_positions'],
  properties: {
    start: { type: 'integer' },
    end: { type: 'integer' },
    mismatches: { type: 'integer' },
    mismatch_positions: { type: 'array', items: { type: 'integer' } },
  },
};

const PCR_AMPLICON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['size', 'forward_site', 'reverse_site', 'total_mismatches', 'wraps_origin', 'in_range', 'sequence'],
  properties: {
    size: { type: 'integer' },
    forward_site: PCR_SITE_SCHEMA,
    reverse_site: PCR_SITE_SCHEMA,
    total_mismatches: { type: 'integer' },
    wraps_origin: { type: 'boolean' },
    in_range: { type: 'boolean' },
    sequence: { type: 'string' },
  },
};

const PCR_PAIR_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'forward', 'reverse', 'forward_sites', 'reverse_sites', 'forward_sites_truncated', 'reverse_sites_truncated', 'amplicons', 'amplicon_count', 'truncated', 'out_of_range', 'on_target_count', 'off_target_count', 'verdict'],
  properties: {
    name: { type: 'string' },
    forward: { type: 'string' },
    reverse: { type: 'string' },
    forward_sites: { type: 'array', items: { type: 'object', additionalProperties: true } },
    reverse_sites: { type: 'array', items: { type: 'object', additionalProperties: true } },
    forward_sites_truncated: { type: 'boolean' },
    reverse_sites_truncated: { type: 'boolean' },
    amplicons: { type: 'array', items: PCR_AMPLICON_SCHEMA },
    amplicon_count: { type: 'integer' },
    truncated: { type: 'boolean' },
    out_of_range: { type: 'integer' },
    on_target_count: { type: 'integer' },
    off_target_count: { type: 'integer' },
    verdict: { type: 'string', enum: ['specific', 'specific_with_mismatches', 'multiple_bands', 'no_product'] },
    // Optional: a pair with no product has nothing to point at (a JSON value
    // cannot be `undefined` at a required key).
    best_amplicon: PCR_AMPLICON_SCHEMA,
  },
};

const PCR_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['template_length', 'circular', 'pairs', 'screens', 'settings', 'verdicts', 'gel_path', 'auto_viewed'],
  properties: {
    template_length: { type: 'integer' },
    circular: { type: 'boolean' },
    pairs: { type: 'array', items: PCR_PAIR_SCHEMA },
    screens: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'products'],
        properties: {
          name: { type: 'string' },
          products: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['pair', 'amplicon_count', 'sizes', 'verdict'],
              properties: {
                pair: { type: 'string' },
                amplicon_count: { type: 'integer' },
                sizes: { type: 'array', items: { type: 'integer' } },
                verdict: { type: 'string' },
              },
            },
          },
        },
      },
    },
    settings: {
      type: 'object',
      additionalProperties: false,
      required: ['mismatches', 'three_prime_exact', 'min_size', 'max_size', 'circular'],
      properties: {
        mismatches: { type: 'integer' },
        three_prime_exact: { type: 'integer' },
        min_size: { type: 'integer' },
        max_size: { type: 'integer' },
        circular: { type: 'boolean' },
      },
    },
    verdicts: { type: 'array', items: { type: 'string' } },
    gel_path: { type: 'string' },
    auto_viewed: { type: 'boolean' },
  },
};

const PCR_PAIR_IN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['forward', 'reverse'],
  properties: {
    name: { type: 'string' },
    forward: { type: 'string' },
    reverse: { type: 'string' },
  },
};

const pcrSimulateTool = (ctx) => define({
  safe: false,
  name: 'molbio_pcr_simulate',
  description: 'In-silico PCR: every amplicon a primer pair produces on a template, both strands, with product sizes, coordinates and mismatch detail. Answers where else a pair amplifies and what band to expect. Pass ALL pairs in one `primer_pairs` call, one template per call — re-calling per pair only repeats the same scan. Mismatch tolerance (`max_mismatches`) and the exact-match requirement at the primer 3\' end (`three_prime_exact`, default 3 bases) are separate knobs: a middle mismatch still extends, a 3\' mismatch usually does not. Handles circular templates (products across the origin) and extra templates, and draws the expected gel. For a whole multiplex panel use molbio_multiplex_check instead of running this pair by pair. Matches the WHOLE primer, so a 5\' cloning or restriction tail cannot anneal — for tailed primers verify the binding part, or pass the bare binding sequence.',
  parameters: {
    type: 'object',
    properties: {
      template: { type: 'string', description: 'Template sequence (both strands are searched).' },
      path: { type: 'string', description: 'Workspace path to a FASTA/sequence file, instead of `template`.' },
      primer_pairs: { type: 'array', items: PCR_PAIR_IN_SCHEMA, description: 'Primer pairs, each {name?, forward, reverse} written 5\'->3\' as ordered.' },
      max_mismatches: { type: 'integer', description: 'Mismatches allowed per primer (default 0).' },
      three_prime_exact: { type: 'integer', description: 'Bases at the primer\'s 3\' end that must match exactly (default 3); 0 ignores the 3\' end.' },
      min_size: { type: 'integer', description: 'Smallest product to report (default 0).' },
      max_size: { type: 'integer', description: 'Largest product to report (default 100000).' },
      circular: { type: 'boolean', description: 'Treat the template as circular so a product can cross the origin (default false).' },
      max_products: { type: 'integer', description: 'Cap on reported products per pair (default 200).' },
      include_sequence: { type: 'boolean', description: 'Return each product sequence inline (default true; products longer than 5000 bp are left empty with their size).' },
      screen_templates: {
        type: 'array',
        description: 'Extra templates to screen the same pairs against (e.g. a vector backbone): [{name, sequence, circular?}].',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'sequence'],
          properties: {
            name: { type: 'string' },
            sequence: { type: 'string' },
            circular: { type: 'boolean' },
          },
        },
      },
      gel_path: { type: 'string', description: 'SVG gel path; default pcr-gel.svg in the workspace.' },
      auto_view: { type: 'boolean', description: 'Open the gel automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: [...PCR_TOOL_SCHEMA.required],
    properties: {
      ...PCR_TOOL_SCHEMA.properties,
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `${value.template_length} bp ${value.circular ? 'circular' : 'linear'} template; mismatch tolerance ${value.settings.mismatches}, 3' exact match ${value.settings.three_prime_exact} base(s), size window ${value.settings.min_size}-${value.settings.max_size} bp`,
    ];
    for (const pair of value.pairs) {
      const sizes = pair.amplicons.map((amplicon) => amplicon.size);
      const siteNote = pair.forward_sites_truncated === true || pair.reverse_sites_truncated === true ? ' (site lists truncated)' : '';
      lines.push(`${pair.name}: ${pair.verdict.replace(/_/g, ' ')} — ${pair.forward_sites.length} forward site(s), ${pair.reverse_sites.length} reverse site(s), ${pair.amplicon_count} product(s)${sizes.length === 0 ? '' : ` of ${sizes.join(', ')} bp`}${siteNote}`);
      for (const amplicon of pair.amplicons.slice(0, 8)) {
        lines.push(`  ${amplicon.size} bp: ${amplicon.forward_site.start}-${amplicon.forward_site.end} → ${amplicon.reverse_site.start}-${amplicon.reverse_site.end}${amplicon.wraps_origin ? ' (crosses the origin)' : ''}${amplicon.total_mismatches === 0 ? '' : `, ${amplicon.total_mismatches} mismatch(es)`}`);
      }
      if (pair.truncated) lines.push(`  more products exist than the listing cap (${pair.amplicon_count} shown)`);
      if (pair.out_of_range > 0) lines.push(`  ${pair.out_of_range} product(s) fell outside the size window`);
      if (pair.amplicon_count === 0 && pair.forward_sites.length === 0 && pair.reverse_sites.length === 0) {
        lines.push("  no full-length primer site: this tool matches the WHOLE primer, so a 5' cloning tail (protection bases + restriction site) never anneals — verify the binding part alone, or rely on molbio_clone_primers' own warning.");
      }
    }
    for (const screen of value.screens) {
      const hits = screen.products.filter((entry) => entry.amplicon_count > 0);
      lines.push(`screen ${screen.name}: ${hits.length === 0 ? 'no pair amplifies' : hits.map((entry) => `${entry.pair} (${entry.sizes.join(', ')} bp)`).join('; ')}`);
    }
    lines.push(`expected gel written to ${value.gel_path}`);
    return lines.join('\n') + imageNote(value);
  },
  async execute(args, exec) {
    if ((args.template === undefined || args.template === '') === (args.path === undefined || args.path === '')) {
      throw new MolbioInputError('provide exactly one of template (a sequence) or path (a workspace file)');
    }
    let templateText;
    if (args.template !== undefined && args.template !== '') {
      templateText = args.template;
    } else {
      templateText = (await loadSequenceFromPath(ctx, exec, args.path, { label: 'template' })).sequence;
    }
    const outcome = simulatePcr(templateText, args.primer_pairs ?? [], {
      mismatches: args.max_mismatches ?? PCR_DEFAULTS.mismatches,
      three_prime_exact: args.three_prime_exact ?? PCR_DEFAULTS.three_prime_exact,
      min_size: args.min_size ?? PCR_DEFAULTS.min_size,
      max_size: args.max_size ?? PCR_DEFAULTS.max_size,
      max_products: args.max_products ?? PCR_DEFAULTS.max_products,
      max_returned_sequence: args.include_sequence === false ? 0 : PCR_DEFAULTS.max_returned_sequence,
      circular: args.circular === true,
      screen_templates: args.screen_templates ?? [],
    });
    const gel = pcrGel(outcome.pairs, { title: `In-silico PCR (${outcome.template_length} bp${outcome.circular ? ', circular' : ''})` });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, { ...args, output_path: args.gel_path ?? 'pcr-gel.svg' }, gel, 'pcr-gel');
    return mergePictureOutputs({
      ...outcome,
      verdicts: outcome.pairs.map((pair) => pair.verdict),
      gel_path: file,
      auto_viewed: viewed,
    }, attached);
  },
});

const GC_ISLAND_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'end', 'length', 'gc_percent', 'cpg_observed', 'cpg_expected', 'cpg_oe'],
  properties: {
    start: { type: 'integer' },
    end: { type: 'integer' },
    length: { type: 'integer' },
    gc_percent: { type: 'number' },
    cpg_observed: { type: 'integer' },
    cpg_expected: { type: 'number' },
    cpg_oe: { type: 'number' },
  },
};

const COMPOSITION_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['length', 'gc_percent', 'at_percent', 'n_percent', 'gc_windows', 'gc_skew_windows', 'at_skew_windows', 'cumulative_gc_skew', 'cumulative_at_skew', 'ori_hint', 'ter_hint', 'cpg_islands', 'criteria', 'observed_expected_cpg', 'dinucleotides', 'top_words', 'entropy_bits', 'linguistic_complexity', 'n50', 'l50', 'notes', 'svg_path', 'auto_viewed'],
  properties: {
    length: { type: 'integer' },
    gc_percent: { type: 'number' },
    at_percent: { type: 'number' },
    n_percent: { type: 'number' },
    gc_windows: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['start', 'end', 'gc_percent'],
        properties: {
          start: { type: 'integer' },
          end: { type: 'integer' },
          gc_percent: { type: 'number' },
        },
      },
    },
    gc_skew_windows: { type: 'array', items: { type: 'object', additionalProperties: true } },
    at_skew_windows: { type: 'array', items: { type: 'object', additionalProperties: true } },
    cumulative_gc_skew: { type: 'array', items: { type: 'number' } },
    cumulative_at_skew: { type: 'array', items: { type: 'number' } },
    ori_hint: { type: 'object', additionalProperties: true },
    ter_hint: { type: 'object', additionalProperties: true },
    cpg_islands: { type: 'array', items: GC_ISLAND_SCHEMA },
    criteria: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'window', 'min_length', 'gc_threshold', 'cpg_oe_threshold', 'reference'],
      properties: {
        name: { type: 'string' },
        window: { type: 'integer' },
        min_length: { type: 'integer' },
        gc_threshold: { type: 'number' },
        cpg_oe_threshold: { type: 'number' },
        reference: { type: 'string' },
      },
    },
    observed_expected_cpg: { type: 'number' },
    dinucleotides: { type: 'array', items: { type: 'object', additionalProperties: true } },
    top_words: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['word', 'length', 'count', 'frequency_per_kb'],
        properties: {
          word: { type: 'string' },
          length: { type: 'integer' },
          count: { type: 'integer' },
          frequency_per_kb: { type: 'number' },
        },
      },
    },
    entropy_bits: { type: 'number' },
    linguistic_complexity: { type: 'number' },
    n50: { type: 'integer' },
    l50: { type: 'integer' },
    notes: { type: 'array', items: { type: 'string' } },
    svg_path: { type: 'string' },
    auto_viewed: { type: 'boolean' },
  },
};

const gcCompositionTool = (ctx) => define({
  safe: false,
  name: 'molbio_gc_composition',
  description: 'GC composition analysis: sliding-window GC, CpG island detection (Gardiner-Garden & Frommer 1987 by default, Takai & Jones 2002 optional), GC and AT skew with cumulative skew as the conventional origin/terminus indicator, dinucleotide observed/expected, word frequencies, Shannon entropy, linguistic complexity and N50/L50, plus a three-panel SVG. Use it for "is this a promoter region", "where is the origin of replication", and general composition questions. Every threshold is stated in the result, and the skew hints are labelled as indicators, not calls.',
  parameters: {
    type: 'object',
    properties: {
      sequence: { type: 'string', description: 'DNA sequence.' },
      path: { type: 'string', description: 'Workspace FASTA/sequence file, instead of `sequence`.' },
      window: { type: 'integer', description: 'Window length in bp for GC and skew (default 100).' },
      step: { type: 'integer', description: 'Step between windows (default = window, i.e. non-overlapping).' },
      criteria: { type: 'string', enum: ['gardiner', 'takai'], description: 'CpG island criteria: gardiner (>=200 bp, GC > 50, obs/exp > 0.6) or takai (>=500 bp, GC > 55, obs/exp > 0.65). Default gardiner.' },
      min_length: { type: 'integer', description: 'Override the minimum island length.' },
      gc_threshold: { type: 'number', description: 'Override the GC percent threshold for an island.' },
      cpg_oe_threshold: { type: 'number', description: 'Override the observed/expected CpG threshold for an island.' },
      top_words: { type: 'integer', description: 'How many of the most frequent words to report (default 20).' },
      svg_path: { type: 'string', description: 'SVG output path; default gc-composition.svg in the workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: [...COMPOSITION_TOOL_SCHEMA.required],
    properties: {
      ...COMPOSITION_TOOL_SCHEMA.properties,
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `${value.length} bp: GC ${value.gc_percent}%, AT ${value.at_percent}%, N ${value.n_percent}%`,
      `CpG observed/expected ${value.observed_expected_cpg}; ${value.cpg_islands.length} CpG island(s) by the ${value.criteria.name} criteria (window ${value.criteria.window}, >=${value.criteria.min_length} bp, GC > ${value.criteria.gc_threshold}%, obs/exp > ${value.criteria.cpg_oe_threshold})`,
    ];
    for (const island of value.cpg_islands.slice(0, 10)) {
      lines.push(`  island ${island.start}-${island.end} (${island.length} bp): GC ${island.gc_percent}%, CpG obs/exp ${island.cpg_oe}`);
    }
    if (value.ori_hint !== undefined && value.ori_hint.position !== undefined) {
      lines.push(`cumulative GC skew minimum at ${value.ori_hint.position} (${value.ori_hint.value}) — the conventional ori indicator; maximum at ${value.ter_hint.position} (${value.ter_hint.value})`);
    }
    lines.push(`entropy ${value.entropy_bits} bits/base, linguistic complexity ${value.linguistic_complexity}, N50 ${value.n50}, L50 ${value.l50}`);
    for (const note of value.notes) lines.push(`note: ${note}`);
    lines.push(`figure written to ${value.svg_path}`);
    return lines.join('\n') + imageNote(value);
  },
  async execute(args, exec) {
    if ((args.sequence === undefined || args.sequence === '') === (args.path === undefined || args.path === '')) {
      throw new MolbioInputError('provide exactly one of sequence or path');
    }
    let text;
    if (args.sequence !== undefined && args.sequence !== '') {
      text = args.sequence;
    } else {
      text = (await loadSequenceFromPath(ctx, exec, args.path, { label: 'sequence' })).sequence;
    }
    const report = gcComposition(text, {
      ...args.window === undefined ? {} : { window: args.window },
      ...args.step === undefined ? {} : { step: args.step },
      ...args.criteria === undefined ? {} : { criteria: args.criteria },
      ...args.min_length === undefined ? {} : { min_length: args.min_length },
      ...args.gc_threshold === undefined ? {} : { gc_threshold: args.gc_threshold },
      ...args.cpg_oe_threshold === undefined ? {} : { cpg_oe_threshold: args.cpg_oe_threshold },
      ...args.top_words === undefined ? {} : { top_words: args.top_words },
    });
    const svg = renderCompositionSvg(report, { title: 'GC composition' });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, { ...args, output_path: args.svg_path ?? 'gc-composition.svg' }, svg, 'gc-composition');
    return mergePictureOutputs({ ...report, svg_path: file, auto_viewed: viewed }, attached);
  },
});

const FASTQ_QC_PER_BASE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'observations', 'mean', 'median', 'lower_quartile', 'upper_quartile', 'percentile_10', 'percentile_90', 'min', 'max', 'a_percent', 'c_percent', 'g_percent', 't_percent', 'n_percent'],
  properties: {
    position: { type: 'integer' },
    observations: { type: 'integer' },
    mean: { type: 'number' },
    median: { type: 'number' },
    lower_quartile: { type: 'number' },
    upper_quartile: { type: 'number' },
    percentile_10: { type: 'number' },
    percentile_90: { type: 'number' },
    min: { type: 'number' },
    max: { type: 'number' },
    a_percent: { type: 'number' },
    c_percent: { type: 'number' },
    g_percent: { type: 'number' },
    t_percent: { type: 'number' },
    n_percent: { type: 'number' },
  },
};

const FASTQ_QC_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reads', 'reads_total', 'truncated', 'bases', 'length', 'gc_percent', 'n_bases', 'n_percent', 'quality_mean', 'quality_q20_percent', 'quality_q30_percent', 'quality_tail_below_30', 'quality_tail_below_20', 'per_base', 'per_sequence_quality', 'gc_distribution', 'content_entropy_bits', 'duplication', 'adapter', 'overrepresented', 'thresholds'],
  properties: {
    reads: { type: 'integer' },
    reads_total: { type: 'integer' },
    truncated: { type: 'boolean' },
    bases: { type: 'integer' },
    length: {
      type: 'object',
      additionalProperties: false,
      required: ['min', 'max', 'mean', 'median', 'n50', 'distinct_lengths', 'histogram'],
      properties: {
        min: { type: 'integer' },
        max: { type: 'integer' },
        mean: { type: 'number' },
        median: { type: 'number' },
        n50: { type: 'integer' },
        distinct_lengths: { type: 'integer' },
        histogram: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['from', 'to', 'reads'],
            properties: {
              from: { type: 'integer' },
              to: { type: 'integer' },
              reads: { type: 'integer' },
            },
          },
        },
      },
    },
    gc_percent: { type: 'number' },
    n_bases: { type: 'integer' },
    n_percent: { type: 'number' },
    quality_mean: { type: 'number' },
    quality_q20_percent: { type: 'number' },
    quality_q30_percent: { type: 'number' },
    quality_tail_below_30: { type: 'integer' },
    quality_tail_below_20: { type: 'integer' },
    per_base: { type: 'array', items: FASTQ_QC_PER_BASE_SCHEMA },
    per_sequence_quality: {
      type: 'object',
      additionalProperties: false,
      required: ['histogram', 'mean', 'median', 'worst', 'best'],
      properties: {
        histogram: { type: 'array', items: { type: 'integer' } },
        mean: { type: 'number' },
        median: { type: 'number' },
        worst: { type: 'number' },
        best: { type: 'number' },
      },
    },
    gc_distribution: {
      type: 'object',
      additionalProperties: false,
      required: ['measured_percent', 'theoretical_percent', 'theoretical_model'],
      properties: {
        measured_percent: { type: 'array', items: { type: 'number' } },
        theoretical_percent: { type: 'array', items: { type: 'number' } },
        theoretical_model: { type: 'string' },
      },
    },
    content_entropy_bits: { type: 'number' },
    duplication: {
      type: 'object',
      additionalProperties: false,
      required: ['sampled_reads', 'unique_sequences', 'duplicate_reads', 'duplicate_groups', 'duplication_percent', 'remaining_percent', 'top_sequences', 'basis', 'estimate_only'],
      properties: {
        sampled_reads: { type: 'integer' },
        unique_sequences: { type: 'integer' },
        duplicate_reads: { type: 'integer' },
        duplicate_groups: { type: 'integer' },
        duplication_percent: { type: 'number' },
        remaining_percent: { type: 'number' },
        top_sequences: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['sequence', 'count', 'percent'],
            properties: {
              sequence: { type: 'string' },
              count: { type: 'integer' },
              percent: { type: 'number' },
            },
          },
        },
        basis: { type: 'string' },
        estimate_only: { type: 'boolean' },
      },
    },
    adapter: {
      type: 'object',
      additionalProperties: false,
      required: ['sampled_reads', 'hits', 'reads_with_adapter', 'per_base_percent'],
      properties: {
        sampled_reads: { type: 'integer' },
        hits: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['name', 'sequence', 'reads', 'percent'],
            properties: {
              name: { type: 'string' },
              sequence: { type: 'string' },
              reads: { type: 'integer' },
              percent: { type: 'number' },
            },
          },
        },
        reads_with_adapter: { type: 'integer' },
        per_base_percent: { type: 'array', items: { type: 'number' } },
      },
    },
    overrepresented: {
      type: 'object',
      additionalProperties: false,
      required: ['sampled_reads', 'minimum_count', 'rows', 'basis', 'minimum_fraction'],
      properties: {
        sampled_reads: { type: 'integer' },
        minimum_count: { type: 'integer' },
        rows: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['sequence', 'count', 'percent', 'possible_source'],
            properties: {
              sequence: { type: 'string' },
              count: { type: 'integer' },
              percent: { type: 'number' },
              possible_source: { type: 'string' },
            },
          },
        },
        basis: { type: 'string' },
        minimum_fraction: { type: 'number' },
      },
    },
    thresholds: {
      type: 'object',
      additionalProperties: false,
      required: ['q30_good', 'q20_acceptable', 'adapter_list', 'duplication_note'],
      properties: {
        q30_good: { type: 'integer' },
        q20_acceptable: { type: 'integer' },
        adapter_list: { type: 'array', items: { type: 'string' } },
        duplication_note: { type: 'string' },
      },
    },
    report_path: { type: 'string' },
    auto_viewed: { type: 'boolean' },
  },
};

const fastqQcTool = (ctx) => define({
  safe: false,
  name: 'molbio_fastq_qc',
  description: 'Read-level quality control for a FASTQ file (FastQC-style, but every number is returned as data, not only drawn): per-base quality with quartiles, per-sequence quality, per-base A/C/G/T/N content, per-sequence GC against the theoretical normal, read-length distribution, exact-sequence duplication, over-represented sequences, and an adapter-content screen against a built-in public fragment list. Also writes a multi-panel SVG report into the workspace. Use it to answer "is this sequencing run good, and where does quality fall off".',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Path to a .fastq/.fq file in the session workspace.' },
      fastq: { type: 'string', description: 'Inline FASTQ text, when the reads are already in the conversation and there is no file.' },
      max_reads: { type: 'integer', description: 'Analyse at most this many reads (default 0 = all, capped at 200000).' },
      max_plot_bases: { type: 'integer', minimum: 1, maximum: 100000, description: 'Bases shown on the per-position plots (default 150; 1-100000).' },
      duplication_reads: { type: 'integer', description: 'Reads used for the duplication estimate (default 100000).' },
      overrepresented_reads: { type: 'integer', description: 'Reads sampled for the over-represented-sequence scan (default 50000). Its minimum count is max(20, 0.1% of the sample), so a small sample legitimately reports nothing.' },
      output_path: { type: 'string', description: 'SVG report path; default <input>.qc.svg in the workspace.' },
      auto_view: { type: 'boolean', description: 'Open the report automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: [...FASTQ_QC_TOOL_SCHEMA.required],
    properties: {
      ...FASTQ_QC_TOOL_SCHEMA.properties,
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `${value.reads} read(s)${value.truncated ? ` sampled from ${value.reads_total}` : ''}, ${value.bases} bases, lengths ${value.length.min}-${value.length.max} (mean ${value.length.mean}, N50 ${value.length.n50})`,
      `quality: mean Phred ${value.quality_mean}, Q30 ${value.quality_q30_percent}%, Q20 ${value.quality_q20_percent}%`,
      value.quality_tail_below_30 === 0
        ? 'per-base mean quality never drops below Q30'
        : `per-base mean quality drops below Q30 from position ${value.quality_tail_below_30}${value.quality_tail_below_20 === 0 ? '' : ` (below Q20 from ${value.quality_tail_below_20})`}`,
      `GC ${value.gc_percent}%, N ${value.n_percent}%, content entropy ${value.content_entropy_bits} bits`,
      `duplication: ${value.duplication.duplication_percent}% of reads duplicated, ${value.duplication.remaining_percent}% unique (${value.duplication.basis})`,
    ];
    if (value.adapter.hits.length === 0) {
      lines.push(`adapter content: no fragment from the built-in list found in ${value.adapter.sampled_reads} sampled reads`);
    } else {
      lines.push(`adapter content: ${value.adapter.hits.map((hit) => `${hit.name} ${hit.percent}%`).join(', ')}`);
    }
    if (value.overrepresented.rows.length > 0) {
      lines.push(`over-represented sequences: ${value.overrepresented.rows.length} above ${value.overrepresented.minimum_count} reads (top: ${value.overrepresented.rows[0].percent}%${value.overrepresented.rows[0].possible_source === 'unknown' ? '' : ', ' + value.overrepresented.rows[0].possible_source})`);
    }
    if (value.report_path !== undefined && value.report_path !== '') lines.push(`report written to ${value.report_path}`);
    return lines.join('\n') + imageNote(value);
  },
  async execute(args, exec) {
    if ((args.path === undefined || args.path === '') === (args.fastq === undefined || args.fastq === '')) {
      throw new MolbioInputError('provide exactly one of path (a FASTQ file) or fastq (inline FASTQ text)');
    }
    let text;
    if (args.path !== undefined && args.path !== '') {
      const bytes = await readFileBytes(ctx, exec, args.path);
      text = new TextDecoder().decode(bytes);
    } else {
      text = args.fastq;
    }
    const trimmed = text.replace(/^\uFEFF/, '').trimStart();
    if (trimmed.startsWith('>')) throw new MolbioInputError('this looks like FASTA, not FASTQ: molbio_fastq_qc needs per-base quality strings (use molbio_fasta_fastq for FASTA statistics)');
    const entries = parseFastq(trimmed);
    const report = fastqQcReport(entries, {
      ...args.max_reads === undefined ? {} : { max_reads: args.max_reads },
      ...args.max_plot_bases === undefined ? {} : { max_plot_bases: args.max_plot_bases },
      ...args.duplication_reads === undefined ? {} : { duplication_reads: args.duplication_reads },
      ...args.overrepresented_reads === undefined ? {} : { overrepresented_reads: args.overrepresented_reads },
    });
    // `svgFileName` appends ".svg", so pass the stem WITHOUT an extension.
    const stem = (args.path !== undefined && args.path !== ''
      ? String(args.path).split(/[\\/]/).pop().replace(/\.[^.]*$/, '')
      : 'fastq').replace(/\.qc$/i, '');
    const defaultName = `${stem === '' ? 'reads' : stem}.qc`;
    const svg = renderFastqQcReport(report);
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, defaultName);
    return mergePictureOutputs({ ...report, report_path: file, auto_viewed: viewed }, attached);
  },
});

const FASTQ_TRIM_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reads_in', 'total_reads', 'reads_out', 'bases_in', 'bases_out', 'trimmed_reads', 'dropped_reads', 'trim_counts', 'drop_counts', 'truncated', 'criteria', 'saved_to', 'output_format'],
  properties: {
    reads_in: { type: 'integer' },
    total_reads: { type: 'integer' },
    reads_out: { type: 'integer' },
    bases_in: { type: 'integer' },
    bases_out: { type: 'integer' },
    trimmed_reads: { type: 'integer' },
    dropped_reads: { type: 'integer' },
    trim_counts: {
      type: 'object',
      additionalProperties: false,
      required: ['quality', 'adapter', 'poly_g', 'poly_a', 'primer'],
      properties: {
        quality: { type: 'integer' },
        adapter: { type: 'integer' },
        poly_g: { type: 'integer' },
        poly_a: { type: 'integer' },
        primer: { type: 'integer' },
      },
    },
    drop_counts: {
      type: 'object',
      additionalProperties: false,
      required: ['length', 'n'],
      properties: {
        length: { type: 'integer' },
        n: { type: 'integer' },
      },
    },
    truncated: { type: 'boolean' },
    criteria: {
      type: 'object',
      additionalProperties: false,
      required: ['min_quality', 'quality_window', 'poly_min', 'min_length', 'max_n_percent', 'phred', 'max_reads', 'adapter', 'primer', 'poly_g', 'poly_a'],
      properties: {
        min_quality: { type: 'integer' },
        quality_window: { type: 'integer' },
        poly_min: { type: 'integer' },
        min_length: { type: 'integer' },
        max_n_percent: { type: 'number' },
        phred: { type: 'integer', enum: [33, 64] },
        max_reads: { type: 'integer' },
        adapter: { type: 'string' },
        primer: { type: 'string' },
        poly_g: { type: 'boolean' },
        poly_a: { type: 'boolean' },
      },
    },
    saved_to: { type: 'string' },
    output_format: { type: 'string', enum: ['fastq', 'fasta'] },
  },
};

const fastqTrimTool = (ctx) => define({
  safe: false,
  name: 'molbio_fastq_trim',
  description: 'Trim and filter a FASTQ file, then WRITE the surviving reads as FASTQ or FASTA. Supported operations, applied in this order: remove an exact 5\' primer, remove an exact 3\' adapter and everything after it, trim a low-quality 3\' tail with a sliding mean-quality window, trim a trailing poly-G or poly-A run, then drop reads below min_length or above max_n_percent. Phred+33 and Phred+64 are supported (quality characters are preserved). This is not a paired-end merger, not a semiglobal adapter aligner, and not a UMI pipeline; those are deliberately out of scope. Returns before/after counts, per-stage trim counts, and the written path.',
  parameters: {
    type: 'object',
    required: ['path', 'output_path'],
    properties: {
      path: { type: 'string', description: 'Path to the input .fastq/.fq file.' },
      output_path: { type: 'string', description: 'Path to write the trimmed reads (FASTQ or FASTA, per output_format).' },
      output_format: { type: 'string', enum: ['fastq', 'fasta'], description: 'Output format (default fastq).' },
      min_quality: { type: 'integer', description: 'Minimum mean Phred in the sliding window (0-60, default 20). Set 0 to disable quality trimming.' },
      quality_window: { type: 'integer', description: 'Sliding-window width in bases (1-100, default 4).' },
      poly_g: { type: 'boolean', description: 'Trim a trailing poly-G run (default false; useful for NovaSeq/NextSeq).' },
      poly_a: { type: 'boolean', description: 'Trim a trailing poly-A run (default false).' },
      poly_min: { type: 'integer', description: 'Minimum trailing run length to trim (2-100, default 8).' },
      adapter: { type: 'string', description: 'Exact 3\' adapter sequence; it and everything after it are removed. Empty = no adapter trim.' },
      primer: { type: 'string', description: 'Exact 5\' primer sequence; it is removed when the read starts with it. Empty = no primer trim.' },
      min_length: { type: 'integer', description: 'Drop reads shorter than this after trimming (default 0).' },
      max_n_percent: { type: 'number', description: 'Drop reads whose trimmed sequence has more than this percent of non-ACGT bases (0-100, default 100 = no filter).' },
      phred: { type: 'integer', enum: [33, 64], description: 'Quality encoding of the input (33 = Sanger/Illumina 1.8+, 64 = old Illumina). Output keeps the same encoding.' },
      max_reads: { type: 'integer', description: 'Process at most this many reads (default 0 = all, capped at 200000).' },
    },
  },
  outputSchema: FASTQ_TRIM_TOOL_SCHEMA,
  render(value) {
    const counts = value.trim_counts;
    const lines = [
      'FASTQ trim: ' + value.reads_in + ' of ' + value.total_reads + ' read(s) scanned (' + value.bases_in + ' bases) -> ' + value.reads_out + ' read(s) (' + value.bases_out + ' bases); ' + value.trimmed_reads + ' trimmed, ' + value.dropped_reads + ' dropped.',
      '  quality ' + counts.quality + ' · adapter ' + counts.adapter + ' · poly-G ' + counts.poly_g + ' · poly-A ' + counts.poly_a + ' · primer ' + counts.primer + '; dropped by length ' + value.drop_counts.length + ', by N ' + value.drop_counts.n,
      'Saved ' + value.output_format.toUpperCase() + ' to ' + value.saved_to + '.',
    ];
    if (value.truncated) lines.push('Only the first ' + value.reads_in + ' read(s) were processed; max_reads capped the input.');
    lines.push('Settings: Phred+' + value.criteria.phred + ', min Q' + value.criteria.min_quality + ' over ' + value.criteria.quality_window + ' base(s), poly >= ' + value.criteria.poly_min + ', min length ' + value.criteria.min_length + ', max N ' + value.criteria.max_n_percent + '%.');
    if (value.criteria.adapter !== '') lines.push('Adapter: ' + value.criteria.adapter + '.');
    if (value.criteria.primer !== '') lines.push('Primer: ' + value.criteria.primer + '.');
    return lines.join('\n');
  },
  async execute(args, exec) {
    const bytes = await readFileBytes(ctx, exec, args.path);
    const text = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
    if (text.trimStart().startsWith('>')) throw new MolbioInputError('this looks like FASTA, not FASTQ: molbio_fastq_trim needs per-base quality strings');
    const entries = parseFastq(text);
    const trimmed = trimFastq(entries, {
      minQuality: args.min_quality,
      qualityWindow: args.quality_window,
      polyG: args.poly_g,
      polyA: args.poly_a,
      polyMin: args.poly_min,
      adapter: args.adapter,
      primer: args.primer,
      minLength: args.min_length,
      maxNPercent: args.max_n_percent,
      phred: args.phred,
      maxReads: args.max_reads,
    });
    const outputFormat = args.output_format ?? 'fastq';
    const fs = fsService(ctx);
    const policy = resolveSandboxPolicy(ctx, exec);
    const file = workspaceFilePath(args.output_path, exec, policy?.workspaceRoot);
    await writeWorkspaceFile(fs, file, outputFormat === 'fasta' ? toFasta(trimmed.entries) : toFastq(trimmed.entries), policy);
    return { ...trimmed.stats, saved_to: file, output_format: outputFormat };
  },
});

const RARE_CODON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'codon', 'amino_acid', 'host_frequency', 'relative_adaptiveness'],
  properties: {
    position: { type: 'integer' },
    codon: { type: 'string' },
    amino_acid: { type: 'string' },
    host_frequency: { type: 'number' },
    relative_adaptiveness: { type: 'number' },
  },
};

const CODON_USAGE_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['host', 'length', 'analysed_codons', 'ignored_trailing_bases', 'cai', 'cai_interpretation', 'cai_codons', 'cai_by_codon', 'cai_counted_codons', 'cai_profile', 'zero_frequency_codons', 'n_codon', 'n_codon_interpretation', 'gc3', 'gc123', 'gc3_distribution', 'rscu', 'codon_counts', 'amino_acid_counts', 'rare_codons', 'rare_codon_count', 'cpg', 'internal_stops', 'internal_stop_count', 'has_start_codon', 'has_stop_codon', 'standard_code', 'warnings'],
  properties: {
    host: { type: 'string' },
    length: { type: 'integer' },
    analysed_codons: { type: 'integer' },
    ignored_trailing_bases: { type: 'integer' },
    cai: { type: 'number' },
    cai_interpretation: { type: 'string' },
    cai_codons: { type: 'integer' },
    cai_by_codon: { type: 'object', additionalProperties: true },
    cai_counted_codons: { type: 'object', additionalProperties: true },
    cai_profile: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['start_codon', 'end_codon', 'cai'],
        properties: {
          start_codon: { type: 'integer' },
          end_codon: { type: 'integer' },
          cai: { type: 'number' },
        },
      },
    },
    zero_frequency_codons: { type: 'array', items: { type: 'string' } },
    n_codon: { type: 'number' },
    n_codon_interpretation: { type: 'string' },
    gc3: { type: 'number' },
    gc123: { type: 'array', items: { type: 'number' } },
    gc3_distribution: {
      type: 'object',
      additionalProperties: false,
      required: ['A', 'C', 'G', 'T'],
      properties: {
        A: { type: 'integer' },
        C: { type: 'integer' },
        G: { type: 'integer' },
        T: { type: 'integer' },
      },
    },
    rscu: { type: 'object', additionalProperties: true },
    codon_counts: { type: 'object', additionalProperties: true },
    amino_acid_counts: { type: 'object', additionalProperties: true },
    rare_codons: { type: 'array', items: RARE_CODON_SCHEMA },
    rare_codon_count: { type: 'integer' },
    cpg: {
      type: 'object',
      additionalProperties: false,
      required: ['observed', 'expected', 'observed_expected', 'interpretation'],
      properties: {
        observed: { type: 'integer' },
        expected: { type: 'number' },
        observed_expected: { type: 'number' },
        interpretation: { type: 'string' },
      },
    },
    internal_stops: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['codon', 'position'],
        properties: {
          codon: { type: 'string' },
          position: { type: 'integer' },
        },
      },
    },
    internal_stop_count: { type: 'integer' },
    has_start_codon: { type: 'boolean' },
    has_stop_codon: { type: 'boolean' },
    standard_code: { type: 'string' },
    warnings: { type: 'array', items: { type: 'string' } },
  },
};

const codonUsageTool = define({
  name: 'molbio_codon_usage',
  description: 'Codon-usage analysis of a coding sequence against a host (E. coli / yeast / human): CAI (Sharp & Li, geometric mean of relative adaptiveness), RSCU per codon, Nc (effective number of codons), GC3/GC123, a rare-codon list with positions, CDS CpG observed/expected, and a hidden-stop scan. Complements molbio_codon_optimize: this one explains what is wrong with the sequence, that one rewrites it. Every model and threshold is named in the result; CAI and Nc are ESTIMATES from published usage tables, not expression measurements.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Coding sequence (ACGT; U is read as T).'),
      host: { type: 'string', enum: CODON_HOSTS, description: 'Host whose codon usage to compare against (default "e_coli").' },
      region_window: { type: 'integer', description: 'Optional sliding window in codons for a local CAI profile (minimum 3).' },
    },
  },
  outputSchema: CODON_USAGE_TOOL_SCHEMA,
  render(value) {
    const lines = [
      `${value.host}: ${value.analysed_codons} codon(s) analysed${value.ignored_trailing_bases === 0 ? '' : `, ${value.ignored_trailing_bases} trailing base(s) ignored`}`,
      `CAI ${value.cai} (${value.cai_interpretation}) over ${value.cai_codons} codon(s)`,
      `Nc ${value.n_codon} (${value.n_codon_interpretation}), GC3 ${value.gc3}%, GC123 ${value.gc123.join('/')}%`,
      `CpG observed/expected ${value.cpg.observed_expected} (${value.cpg.interpretation})`,
      `start codon ATG: ${value.has_start_codon ? 'yes' : 'no'}; terminal stop codon: ${value.has_stop_codon ? 'yes' : 'no'}`,
    ];
    if (value.zero_frequency_codons.length > 0) lines.push(`codons with zero frequency in ${value.host} (w set to 0.5/f_max): ${value.zero_frequency_codons.join(', ')}`);
    if (value.internal_stop_count > 0) {
      lines.push(`internal stop codons: ${value.internal_stops.map((stop) => `${stop.codon}@${stop.position}`).join(', ')}`);
    }
    if (value.rare_codons.length > 0) {
      const worst = value.rare_codons.slice().sort((a, b) => a.relative_adaptiveness - b.relative_adaptiveness).slice(0, 8);
      lines.push(`${value.rare_codon_count} rare codon(s) (w < 0.2); rarest: ${worst.map((codon) => `${codon.codon}@${codon.position} (${codon.amino_acid}, w=${codon.relative_adaptiveness})`).join(', ')}`);
    } else {
      lines.push('no rare codons (no sense codon with relative adaptiveness below 0.2)');
    }
    if (value.cai_profile.length > 0) {
      const lowest = value.cai_profile.slice().sort((a, b) => a.cai - b.cai).slice(0, 3);
      lines.push(`local CAI (window ${value.cai_profile[0].end_codon - value.cai_profile[0].start_codon + 1} codons): weakest at ${lowest.map((row) => `${row.start_codon}-${row.end_codon} (${row.cai})`).join(', ')}`);
    }
    for (const warning of value.warnings) lines.push(`warning: ${warning}`);
    return lines.join('\n');
  },
  execute(args) {
    return codonUsageAnalysis(args.sequence, {
      host: args.host ?? 'e_coli',
      ...args.region_window === undefined ? {} : { region_window: args.region_window },
    });
  },
});

const NODE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'length'],
  properties: {
    name: { type: 'string' },
    length: { type: 'number' },
    support: { type: 'number' },
    children: { type: 'array', items: { type: 'object', additionalProperties: true } },
  },
};

const PHYLO_TOOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['method', 'distance_model', 'taxa', 'alignment_columns', 'aligned_by_tool', 'tree', 'newick', 'distance_labels', 'distance_matrix', 'composition', 'saturated_pairs', 'bootstrap_replicates', 'bootstrap_seed', 'support', 'consensus', 'notes', 'nwk_path', 'svg_path', 'auto_viewed'],
  properties: {
    method: { type: 'string', enum: [...TREE_METHODS] },
    distance_model: { type: 'string' },
    taxa: { type: 'integer' },
    alignment_columns: { type: 'integer' },
    aligned_by_tool: { type: 'boolean' },
    tree: NODE_SCHEMA,
    newick: { type: 'string' },
    distance_labels: { type: 'array', items: { type: 'string' } },
    distance_matrix: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
    composition: { type: 'object', additionalProperties: true },
    saturated_pairs: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['pair', 'reason'],
        properties: {
          pair: { type: 'array', items: { type: 'string' } },
          reason: { type: 'string' },
          clipped_to: { type: 'number' },
        },
      },
    },
    bootstrap_replicates: { type: 'integer' },
    bootstrap_seed: { type: 'integer' },
    support: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['clade', 'support'],
        properties: {
          clade: { type: 'array', items: { type: 'string' } },
          support: { type: 'number' },
        },
      },
    },
    consensus: {
      type: 'object',
      additionalProperties: false,
      required: ['mode', 'threshold', 'clades', 'newick'],
      properties: {
        mode: { type: 'string' },
        threshold: { type: 'number' },
        clades: { type: 'integer' },
        newick: { type: 'string' },
      },
    },
    notes: { type: 'array', items: { type: 'string' } },
    nwk_path: { type: 'string' },
    svg_path: { type: 'string' },
    auto_viewed: { type: 'boolean' },
  },
};

/** Flatten a tree into the schema's recursive shape (support only when set). */
function serializeTreeNode(node) {
  return {
    name: node.name ?? '',
    length: Math.round((node.length ?? 0) * 1e6) / 1e6,
    ...Number.isFinite(node.support) ? { support: node.support } : {},
    ...node.children.length > 0 ? { children: node.children.map(serializeTreeNode) } : {},
  };
}

const phylogeneticTreeTool = (ctx) => define({
  safe: false,
  name: 'molbio_phylogenetic_tree',
  description: 'Build a distance-based phylogenetic tree from sequences: corrected distances (p-distance / Jukes-Cantor / Kimura 2P / Tamura-Nei), UPGMA or neighbour-joining, bootstrap support with an explicit seed, a strict or majority-rule consensus, Newick I/O, and an SVG tree (rectangular, circular or fan layout; long leaf names wrap onto multiple lines in the rectangular layout rather than overlapping). Raw sequences are aligned first with the same progressive aligner as molbio_msa_align, which places every supplied residue. This is a DISTANCE method, not maximum likelihood: bootstrap percentages are resampling support, NOT p-values, and the output says so.',
  parameters: {
    type: 'object',
    properties: {
      sequences: { type: 'array', items: { type: 'string' }, description: 'Sequences (2-200). Either this or fasta/path is required.' },
      ids: { type: 'array', items: { type: 'string' }, description: 'Optional names for `sequences`, in the same order (defaults to seq1, seq2, …).' },
      fasta: { type: 'string', description: 'FASTA text (alternative to `sequences`).' },
      path: { type: 'string', description: 'Path to a FASTA file in the workspace (alternative to `sequences`).' },
      aligned: { type: 'boolean', description: 'Set true when the input is already an alignment (same length). Equal-length inputs are treated as aligned by default; set false to force progressive re-alignment of equal-length raw sequences. Unequal-length raw sequences are aligned automatically.' },
      method: { type: 'string', enum: [...TREE_METHODS], description: 'upgma (assumes a molecular clock) or nj (neighbour-joining, default).' },
      distance_model: { type: 'string', enum: [...DISTANCE_MODELS], description: 'Distance correction (default kimura-2p). Saturated pairs are reported and clamped.' },
      bootstrap: { type: 'integer', description: 'Bootstrap replicates (default 100, 0 disables). Same seed always gives the same numbers.' },
      seed: { type: 'integer', description: 'Bootstrap RNG seed (default 1).' },
      consensus: { type: 'string', enum: ['none', 'strict', 'majority'], description: 'Also build a consensus tree from the bootstrap replicates (default none).' },
      layout: { type: 'string', enum: [...LAYOUTS], description: 'Tree drawing layout (default rectangular).' },
      support_threshold: { type: 'number', description: 'Support (%) below which branches are drawn as dashed in the SVG (default 50).' },
      nwk_path: { type: 'string', description: 'Path for the Newick file; default tree.nwk in the workspace.' },
      svg_path: { type: 'string', description: 'Path for the SVG tree; default tree.svg in the workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: [...PHYLO_TOOL_SCHEMA.required],
    properties: {
      ...PHYLO_TOOL_SCHEMA.properties,
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `${value.taxa} taxa x ${value.alignment_columns} columns (${value.aligned_by_tool ? 'aligned by this tool' : 'input alignment'}), ${value.method} with ${value.distance_model}`,
      `tree: ${value.newick}`,
    ];
    if (value.bootstrap_replicates > 0) {
      const strong = value.support.filter((entry) => entry.support >= 70);
      const weak = value.support.filter((entry) => entry.support < 50);
      lines.push(`bootstrap (${value.bootstrap_replicates} replicates, seed ${value.bootstrap_seed}): ${strong.length} clade(s) at >=70%, ${weak.length} below 50%`);
      for (const entry of value.support.slice().sort((a, b) => b.support - a.support)) {
        lines.push(`  ${entry.support}%  ${entry.clade.join(' + ')}`);
      }
    }
    if (value.consensus.mode !== 'none') {
      lines.push(`${value.consensus.mode} consensus (${value.consensus.clades} clade(s)): ${value.consensus.newick}`);
    }
    if (value.saturated_pairs.length > 0) {
      lines.push(`${value.saturated_pairs.length} pair(s) are saturated for ${value.distance_model} and were clamped: ${value.saturated_pairs.slice(0, 5).map((entry) => entry.pair.join('/')).join(', ')}${value.saturated_pairs.length > 5 ? ', …' : ''}`);
    }
    for (const note of value.notes) lines.push(`note: ${note}`);
    lines.push(`Newick written to ${value.nwk_path}; tree drawn to ${value.svg_path}`);
    return lines.join('\n') + imageNote(value);
  },
  async execute(args, exec) {
    const fs = fsService(ctx);
    const policy = resolveSandboxPolicy(ctx, exec);
    // 1. Collect the input rows.
    let entries;
    if (args.sequences !== undefined && args.sequences.length > 0) {
      if (args.fasta !== undefined || args.path !== undefined) {
        throw new MolbioInputError('provide sequences, fasta or path — not more than one');
      }
      const ids = args.ids ?? [];
      entries = args.sequences.map((sequence, index) => ({
        id: ids[index] ?? `seq${index + 1}`,
        sequence: String(sequence).toUpperCase().replace(/[\s\d]+/g, '').replace(/U/g, 'T'),
      }));
    } else if (args.fasta !== undefined) {
      entries = parseFasta(args.fasta).map((entry) => ({ id: entry.id, sequence: entry.sequence.replace(/U/g, 'T') }));
    } else if (args.path !== undefined) {
      const loaded = await loadSequenceRecords(ctx, exec, args.path, { label: 'FASTA' });
      entries = loaded.records.map((entry) => ({ id: entry.id, sequence: entry.sequence.replace(/U/g, 'T') }));
    } else {
      throw new MolbioInputError('provide sequences, fasta or path');
    }
    if (entries.length < 2) throw new MolbioInputError(`phylogenetics needs at least 2 sequences (got ${entries.length})`);
    if (new Set(entries.map((entry) => entry.id)).size !== entries.length) {
      throw new MolbioInputError('sequence names must be unique — duplicate ids would make the tree ambiguous');
    }
    const notes = [
      'distance-based tree: this is not a maximum-likelihood or Bayesian analysis',
      'bootstrap support is a resampling percentage, not a p-value',
    ];
    // 2. Align if needed.
    let rows = entries;
    let alignedByTool = false;
    const lengths = new Set(entries.map((entry) => entry.sequence.length));
    const alreadyAligned = lengths.size === 1;
    if (args.aligned === true && !alreadyAligned) {
      throw new MolbioInputError('aligned=true but the sequences have different lengths; drop the flag to have them aligned automatically');
    }
    // Align raw sequences with molbio_msa_align. Coverage check: an alignment
    // that drops residues would build a tree from data the user never supplied,
    // so say so instead of letting a shortened row pass unnoticed. v20 fixed
    // the aligner's trailing overhang (`coverageShortfall` lives in phylo.mjs
    // so the test can drive the guard directly).
    const alignRaw = (message) => {
      const alignment = progressiveAlign(entries.map((entry) => ({ id: entry.id, sequence: normalizeMsaSequence(entry.sequence) })));
      rows = alignment.alignment;
      alignedByTool = true;
      notes.push(`${message} (${alignment.columns} columns)`);
      const lost = coverageShortfall(rows, entries);
      if (lost.length > 0) {
        notes.push(`WARNING: the alignment did not place every residue — ${lost.join(', ')}. The tree was built from the aligned columns, so those residues are NOT represented. Verify the alignment (molbio_msa_align) before trusting this tree.`);
      }
    };
    if (!alreadyAligned) {
      if (args.aligned !== false) alignRaw('raw sequences were aligned with the progressive aligner in molbio_msa_align');
      else throw new MolbioInputError('aligned=false but the sequences are not all the same length; align them first or omit `aligned`');
    } else if (args.aligned === false) {
      // Explicit aligned:false forces alignment even for equal-length raw
      // sequences (the old code silently ignored the flag and treated them as
      // an alignment, giving shifted equal-length inputs a wrong tree).
      alignRaw('raw equal-length sequences were re-aligned on request with the progressive aligner in molbio_msa_align');
    } else if (args.aligned === undefined) {
      // The default keeps historical callers working but no longer stays
      // silent about the assumption: equal-length input is treated as aligned.
      notes.push('input sequences have equal length and were treated as an alignment; pass aligned:false to force progressive re-alignment');
    }
    // 3. Distances and the tree. buildTree() enforces PHYLO_LIMITS, but this
    // execute path calls distanceMatrix directly and skipped those guards: with
    // aligned=true and bootstrap=0, 201 rows slipped through to an O(n^3) NJ.
    if (rows.length > PHYLO_LIMITS.max_sequences) {
      throw new MolbioInputError(`at most ${PHYLO_LIMITS.max_sequences} sequences per tree (got ${rows.length})`);
    }
    let longestRow = 0;
    for (const row of rows) longestRow = Math.max(longestRow, (typeof row === 'string' ? row : row.sequence).length);
    if (longestRow > PHYLO_LIMITS.max_alignment_length) {
      throw new MolbioInputError(`alignment length ${longestRow} exceeds the supported ${PHYLO_LIMITS.max_alignment_length} columns`);
    }
    const method = args.method ?? 'nj';
    const model = args.distance_model ?? 'kimura-2p';
    const { matrix, compared, saturated, composition } = distanceMatrix(rows, { model });
    const names = rows.map((row) => row.id);
    const flat = new Float64Array(names.length * names.length);
    for (let i = 0; i < names.length; i++) {
      for (let j = 0; j < names.length; j++) flat[i * names.length + j] = matrix[i][j];
    }
    const tree = method === 'upgma' ? upgmaTree(flat, names) : neighbourJoiningTree(matrix, names);
    void compared;
    // 4. Bootstrap + consensus.
    const bootstrap = args.bootstrap ?? 100;
    let support = [];
    let consensus = { mode: 'none', threshold: 0, clades: 0, newick: '' };
    let replicateTrees = [];
    if (bootstrap > 0) {
      const outcome = bootstrapSupport(rows, tree, { method, model, replicates: bootstrap, seed: args.seed ?? 1 });
      applySupport(tree, outcome.support);
      // The ROOT's split is an artefact of where the tree was rooted, not a
      // testable clade, so it gets no support label (Newick readers and
      // reviewers alike object to a number there).
      tree.support = undefined;
      replicateTrees = outcome.replicateTrees;
      support = [...outcome.support.entries()]
        .map(([key, value]) => ({ clade: key.split('\u0000'), support: value }))
        .sort((a, b) => b.support - a.support || a.clade.join().localeCompare(b.clade.join()));
      notes.push(`support values come from ${bootstrap} column-resampling replicates (seed ${args.seed ?? 1}); the same seed reproduces them exactly`);
      if (args.consensus !== undefined && args.consensus !== 'none') {
        const consensusResult = consensusTree(rows, replicateTrees, { mode: args.consensus, threshold: 0.5 });
        consensus = {
          mode: args.consensus,
          threshold: 0.5,
          clades: consensusResult.clades,
          newick: toNewick(consensusResult.tree),
        };
      }
    } else if (args.consensus !== undefined && args.consensus !== 'none') {
      throw new MolbioInputError('consensus needs bootstrap replicates (set bootstrap > 0)');
    }
    // 5. Write the Newick and the picture.
    const baseName = (args.path !== undefined && args.path !== ''
      ? String(args.path).split(/[\\/]/).pop().replace(/\.[^.]*$/, '')
      : 'tree') || 'tree';
    const newickText = toNewick(tree);
    const nwkPath = workspaceFilePath(args.nwk_path ?? `${baseName}.nwk`, exec, policy?.workspaceRoot);
    await writeWorkspaceFile(fs, nwkPath, `${newickText}\n`, policy);
    const svg = renderTreeSvg(tree, {
      layout: args.layout ?? 'rectangular',
      title: args.path !== undefined && args.path !== '' ? `${baseName}: phylogenetic tree` : 'Phylogenetic tree',
      subtitle: `${method.toUpperCase()} · ${model} · ${names.length} taxa${bootstrap > 0 ? ` · ${bootstrap} bootstrap replicates` : ''}`,
      supportThreshold: args.support_threshold ?? 50,
    });
    const { file: svgPath, viewed, attached } = await writeSvgFile(ctx, exec, { ...args, output_path: args.svg_path ?? `${baseName}-tree.svg` }, svg, `${baseName}-tree`);
    return mergePictureOutputs({
      method,
      distance_model: model,
      taxa: names.length,
      alignment_columns: rows[0].sequence.length,
      aligned_by_tool: alignedByTool,
      tree: serializeTreeNode(tree),
      newick: newickText,
      distance_labels: names,
      distance_matrix: matrix.map((row) => row.map((value) => Math.round(value * 1e6) / 1e6)),
      composition: Object.fromEntries(Object.entries(composition).map(([base, value]) => [base, Math.round(value * 1e4) / 1e4])),
      saturated_pairs: saturated,
      bootstrap_replicates: bootstrap > 0 ? bootstrap : 0,
      bootstrap_seed: bootstrap > 0 ? (args.seed ?? 1) : 0,
      support,
      consensus,
      notes,
      nwk_path: nwkPath,
      svg_path: svgPath,
      auto_viewed: viewed,
    }, attached);
  },
});

export { pcrSimulateTool, gcCompositionTool, fastqQcTool, fastqTrimTool, codonUsageTool, phylogeneticTreeTool };
