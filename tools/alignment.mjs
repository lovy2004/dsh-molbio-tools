// dsh-molbio-tools/tools/alignment.mjs — alignment, conservation and sequence files.

import { CONSENSUS_MODES, ALIGN_POST_LIMITS, alignmentPostprocess } from '../align-post.mjs';
import { smithWaterman } from '../align.mjs';
import { BATCH_LIMITS, globMatches, detectBatchFormat, analyzeSequenceFile, batchColumns, batchTable } from '../batch.mjs';
import { MolbioInputError, normalizeSequence, round1, gcPercentOf, GENETIC_CODES, ENZYME_NAMES } from '../lib.mjs';
import { columnComposition, renderSequenceLogo } from '../logo.mjs';
import { normalizeMsaSequence, normalizeAlignedRow, progressiveAlign, pairwiseIdentities, conservationAnalysis } from '../msa.mjs';
import { workspaceFilePath, writeWorkspaceFile } from '../papers.mjs';
import { toFasta, entryStats } from '../seqio.mjs';
import { relative, sep } from 'node:path';
import { cardSvgFor, figureCardMeta, rememberCardSvg } from './cards.mjs';
import { writeSvgFile } from './picture.mjs';
import { ATTACHED_IMAGE_SCHEMA, PICTURE_OUTPUT_PARAMS, define, imageNote, mergePictureOutputs, requiredString } from './toolkit.mjs';
import { loadSequenceFromPath, loadSequenceRecords } from './sequence-input.mjs';
import { fsService, resolveSandboxPolicy } from './workspace.mjs';

const alignTool = (ctx) => define({
  name: 'molbio_align',
  description: 'Locally align two sequences (Smith-Waterman). Returns the aligned strings, the aligned span, identity %, and a list of mismatches/gaps. NOTE the span fields: a_start/b_start are 0-BASED offsets and a_end/b_end are 0-based EXCLUSIVE ends — the 1-based inclusive span is a_start+1..a_end, which is what the rendered text prints. The pairwise matrix is capped at 50,000,000 cells (sequence1 x sequence2, roughly 7,000 x 7,000 bases); a larger pair is refused with an error rather than exhausting host memory, so align a window or use molbio_verify_sanger, which anchors a read to a reference. Use it to compare two sequences, check a primer against a template, or verify an edited region. Either side may instead be a workspace file (path1/path2), which makes this the pairwise comparison for two long sequences where the MSA has a 3000 bp cap.',
  parameters: {
    type: 'object',
    required: [],
    properties: {
      sequence1: { type: 'string', description: 'First sequence (typically the query/read).' },
      path1: { type: 'string', description: 'Workspace file holding sequence1 (FASTA or plain text); alternative to `sequence1`.' },
      sequence2: { type: 'string', description: 'Second sequence (typically the reference).' },
      path2: { type: 'string', description: 'Workspace file holding sequence2; alternative to `sequence2`.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['a_aligned', 'b_aligned', 'a_start', 'b_start', 'a_end', 'b_end', 'score', 'identity_percent', 'aligned_columns', 'differences'],
    properties: {
      a_aligned: { type: 'string' },
      b_aligned: { type: 'string' },
      a_start: { type: 'integer', description: '0-based offset where the aligned region starts in sequence1.' },
      b_start: { type: 'integer', description: '0-based offset where the aligned region starts in sequence2.' },
      a_end: { type: 'integer', description: '0-based EXCLUSIVE end in sequence1, so the 1-based inclusive span is a_start+1..a_end.' },
      b_end: { type: 'integer', description: '0-based EXCLUSIVE end in sequence2, so the 1-based inclusive span is b_start+1..b_end.' },
      score: { type: 'integer' },
      identity_percent: { type: 'number' },
      aligned_columns: { type: 'integer' },
      differences: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'pos1', 'pos2', 'base1', 'base2'],
          properties: {
            kind: { type: 'string', enum: ['mismatch', 'deletion', 'insertion'] },
            pos1: { type: 'integer' },
            pos2: { type: 'integer' },
            base1: { type: 'string' },
            base2: { type: 'string' },
          },
        },
      },
    },
  },
  render(value) {
    const show = (s) => (s.length > 240 ? s.slice(0, 120) + ` …[${s.length - 240} bp]… ` + s.slice(-120) : s);
    let matchLine = '';
    const a = value.a_aligned;
    const b = value.b_aligned;
    for (let i = 0; i < a.length; i++) matchLine += a[i] === b[i] ? '|' : ' ';
    const lines = [
      `identity ${value.identity_percent}% over ${value.aligned_columns} aligned columns; sequence1 ${value.a_start + 1}-${value.a_end}, sequence2 ${value.b_start + 1}-${value.b_end}`,
      `seq1 ${show(a)}`,
      `     ${show(matchLine)}`,
      `seq2 ${show(b)}`,
    ];
    const confident = value.differences.slice(0, 60);
    if (confident.length > 0) {
      lines.push(`${value.differences.length} difference(s):`);
      for (const d of confident) lines.push(`  ${d.kind} @seq1 ${d.pos1} / seq2 ${d.pos2}: ${d.base1} vs ${d.base2}`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const readSide = async (sequence, path, label, pathLabel) => {
      const hasSequence = sequence !== undefined && sequence !== '';
      const hasPath = path !== undefined && path !== '';
      if (hasSequence === hasPath) throw new MolbioInputError(`provide exactly one of ${label} (a sequence) or ${pathLabel} (a workspace file)`);
      if (hasSequence) return sequence;
      return (await loadSequenceFromPath(ctx, exec, path, { label })).sequence;
    };
    const a = normalizeSequence(await readSide(args.sequence1, args.path1, 'sequence1', 'path1'), 'sequence1');
    const b = normalizeSequence(await readSide(args.sequence2, args.path2, 'sequence2', 'path2'), 'sequence2');
    const result = smithWaterman(a, b);
    const differences = result.differences.map((d) => ({
      kind: d.kind,
      // Every difference kind smithWaterman emits records trace_pos (align.mjs).
      // The old `?? (d.kind === 'deletion' ? d.trace_pos + 1 : d.trace_pos)`
      // fallback could only ever produce NaN, because it re-read the very value
      // that was undefined.
      pos1: d.trace_pos,
      pos2: d.ref_pos,
      base1: d.trace_base,
      base2: d.ref_base,
    }));
    return {
      a_aligned: result.a_aligned,
      b_aligned: result.b_aligned,
      a_start: result.a_start,
      b_start: result.b_start,
      a_end: result.a_end,
      b_end: result.b_end,
      score: result.score,
      identity_percent: result.identity_percent,
      aligned_columns: result.aligned_columns,
      differences,
    };
  },
});

// ── v15: multiple sequence alignment and conservation analysis ──────────────

/**
 * Collect the sequence list for the MSA tools from either the inline
 * `sequences` array or a workspace FASTA file — exactly one must be given.
 */
async function msaEntries(ctx, exec, args, toolName) {
  const hasSequences = args.sequences !== undefined;
  const hasPath = args.fasta_path !== undefined && args.fasta_path !== '';
  if (hasSequences === hasPath) throw new MolbioInputError(`${toolName}: provide exactly one of "sequences" (array) or "fasta_path"`);
  if (hasSequences) {
    if (args.sequences.length < 2) throw new MolbioInputError(`${toolName} needs at least 2 sequences (got ${args.sequences.length})`);
    return args.sequences.map((raw, k) => ({ id: `seq${k + 1}`, sequence: normalizeMsaSequence(raw, `sequences[${k}]`) }));
  }
  const loaded = await loadSequenceRecords(ctx, exec, args.fasta_path, { label: 'FASTA' });
  const parsed = loaded.records;
  if (loaded.format !== 'fasta' || parsed.length < 2) {
    throw new MolbioInputError(`${toolName}: the FASTA file must contain at least 2 sequences (got ${loaded.format === 'fasta' ? parsed.length : 0})`);
  }
  return parsed.map((entry) => ({ id: entry.id, sequence: normalizeMsaSequence(entry.sequence, `FASTA entry ${JSON.stringify(entry.id)}`) }));
}

function showMsaSlice(sequence) {
  return sequence.length > 120 ? sequence.slice(0, 60) + ` …[${sequence.length - 120} bp]… ` + sequence.slice(-60) : sequence;
}

/**
 * Resolve an alignment for the post-processing tool: pre-aligned `alignment` rows
 * or unaligned `sequences` / `fasta_path` that are aligned first (exactly one
 * source). The `alignment` branch shares `normalizeAlignedRow` with
 * `molbio_msa_align` and `molbio_conservation`, so all three agree on what a row
 * may contain and on U→T.
 */
const MAX_PREALIGNED_SEQUENCES = 500;

const MAX_PREALIGNED_CELLS = 20_000_000;

/**
 * Conservation analysis and alignment post-processing both compare every pair
 * of rows across every column (pairwise identities, identity matrix), which is
 * O(rows^2 * columns) — not the rows * columns the cell cap counted. 500 rows x
 * 40,000 columns is only 20M cells but ~5e9 pairwise column comparisons, so
 * that cap let a 30-45 s call through. Bound the real work instead: 200M
 * comparisons is roughly 1-2 s and still admits e.g. 500 rows x 1,600 columns.
 */
const MAX_PREALIGNED_PAIRWISE_COMPARISONS = 200_000_000;

/** Guard pre-aligned inputs: pairwise work is O(n^2 * columns). */
function assertPrealignedLimits(rows, toolName) {
  if (rows.length > MAX_PREALIGNED_SEQUENCES) {
    throw new MolbioInputError(`${toolName}: at most ${MAX_PREALIGNED_SEQUENCES} pre-aligned sequences (got ${rows.length}); shorten the alignment or start from unaligned sequences (max 50).`);
  }
  const cells = rows.length * (rows[0]?.length ?? 0);
  if (cells > MAX_PREALIGNED_CELLS) {
    throw new MolbioInputError(`${toolName}: the pre-aligned input has ${cells} cells (limit ${MAX_PREALIGNED_CELLS}); split it into smaller alignments.`);
  }
}

/**
 * Shared by molbio_conservation and molbio_alignment_postprocess: both run
 * pairwiseIdentities-style scans over every pair of rows, so both must pass
 * the same pairwise-work budget before doing any O(n^2 * columns) work.
 */
function assertPairwiseComparisonBudget(rows, toolName) {
  const n = rows.length;
  const columns = rows[0]?.length ?? 0;
  const pairs = (n * (n - 1)) / 2;
  const comparisons = pairs * columns;
  if (comparisons <= MAX_PREALIGNED_PAIRWISE_COMPARISONS) return;
  const maxColumns = Math.max(1, Math.floor(MAX_PREALIGNED_PAIRWISE_COMPARISONS / pairs));
  let maxRows = 2;
  while (((maxRows + 1) * maxRows) / 2 * columns <= MAX_PREALIGNED_PAIRWISE_COMPARISONS) maxRows++;
  throw new MolbioInputError(
    `${toolName}: ${n} sequences x ${columns} columns needs about ${comparisons} pairwise column comparisons (budget ${MAX_PREALIGNED_PAIRWISE_COMPARISONS}); `
    + 'every pair of rows is compared across every column, so the work grows with rows^2 x columns. '
    + `Shrink the input: at ${n} sequences keep at most ${maxColumns} columns, at ${columns} columns keep at most ${maxRows} sequences, or split the alignment into smaller groups.`,
  );
}

async function alignmentRowsFor(ctx, exec, args, toolName) {
  const hasAlignment = args.alignment !== undefined;
  const hasSequences = args.sequences !== undefined;
  const hasPath = args.fasta_path !== undefined && args.fasta_path !== '';
  if ((hasAlignment ? 1 : 0) + (hasSequences ? 1 : 0) + (hasPath ? 1 : 0) !== 1) {
    throw new MolbioInputError(`${toolName}: provide exactly one of "alignment", "sequences", or "fasta_path"`);
  }
  if (hasAlignment) {
    const rows = args.alignment.map((raw, k) => normalizeAlignedRow(raw, `alignment[${k}]`));
    assertPrealignedLimits(rows, toolName);
    return { rows, source: 'alignment' };
  }
  const entries = await msaEntries(ctx, exec, args, toolName);
  return { rows: progressiveAlign(entries).alignment.map((row) => row.sequence), source: 'msa' };
}

const msaAlignTool = (ctx) => define({
  safe: (args) => args.save_path === undefined || args.save_path === '',
  name: 'molbio_msa_align',
  description: 'Progressive multiple sequence alignment of 2-50 IUPAC DNA sequences (up to 3000 bases each, 30000 bases total). Pairwise/profile global alignment uses affine gaps with free terminal gaps (match +4 / mismatch -4 / gap open -6 / extend -2); the merge order comes from a UPGMA tree over 5-mer distances and profiles are aligned with sum-of-pairs scoring ("once a gap, always a gap"). FREE END GAPS NEVER DROP A RESIDUE: when the best-scoring path stops before the end of a sequence, the residues past that point are emitted as overhang columns, so every output row ungapped equals its input sequence (shorter sequences simply show trailing gaps). Returns the aligned sequences in input order plus pairwise identity statistics. Provide either `sequences` (array of strings) or `fasta_path` (workspace FASTA); pass `save_path` to also write the aligned FASTA into the workspace. Deterministic heuristic — a working alignment for comparison, not phylogenetic ground truth.',
  parameters: {
    type: 'object',
    properties: {
      sequences: { type: 'array', items: { type: 'string' }, description: 'IUPAC DNA sequences to align (2-50; U treated as T).' },
      fasta_path: { type: 'string', description: 'Path to a workspace FASTA file with the sequences (alternative to sequences).' },
      save_path: { type: 'string', description: 'Optional FASTA output path for the aligned sequences.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['method', 'sequence_count', 'aligned_columns', 'ids', 'alignment', 'pairwise_identity_percent', 'score', 'saved_to'],
    properties: {
      method: { type: 'string' },
      sequence_count: { type: 'integer' },
      aligned_columns: { type: 'integer' },
      ids: { type: 'array', items: { type: 'string' } },
      alignment: { type: 'array', items: { type: 'string' } },
      pairwise_identity_percent: {
        type: 'object',
        additionalProperties: false,
        required: ['mean', 'min', 'max'],
        properties: {
          mean: { type: 'number' },
          min: { type: 'number' },
          max: { type: 'number' },
        },
      },
      score: { type: 'integer' },
      saved_to: { type: 'string' },
    },
  },
  render(value) {
    const lines = [
      `progressive multiple sequence alignment: ${value.sequence_count} sequences, ${value.aligned_columns} columns; pairwise identity mean ${value.pairwise_identity_percent.mean}% (min ${value.pairwise_identity_percent.min}%, max ${value.pairwise_identity_percent.max}%); score ${value.score}`,
    ];
    const count = Math.min(20, value.ids.length);
    const width = Math.max(...value.ids.slice(0, count).map((id) => id.length));
    for (let k = 0; k < count; k++) lines.push(`  ${value.ids[k].padEnd(width)} ${showMsaSlice(value.alignment[k])}`);
    if (value.ids.length > count) lines.push(`  … ${value.ids.length - count} more sequence(s) …`);
    if (value.saved_to !== '') lines.push(`aligned FASTA saved to ${value.saved_to}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const entries = await msaEntries(ctx, exec, args, 'molbio_msa_align');
    const result = progressiveAlign(entries);
    const alignment = result.alignment.map((row) => row.sequence);
    let savedTo = '';
    if (args.save_path !== undefined && args.save_path !== '') {
      const fs = fsService(ctx);
      const policy = resolveSandboxPolicy(ctx, exec);
      const file = workspaceFilePath(args.save_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, toFasta(result.alignment.map((row) => ({ id: row.id, description: '', sequence: row.sequence }))), policy);
      savedTo = file;
    }
    return {
      method: 'progressive MSA: UPGMA guide tree over 5-mer distances, affine-gap Needleman-Wunsch profile alignment (match +4/mismatch -4/gap open -6/extend -2, free terminal gaps)',
      sequence_count: alignment.length,
      aligned_columns: result.columns,
      ids: result.alignment.map((row) => row.id),
      alignment,
      pairwise_identity_percent: pairwiseIdentities(alignment),
      score: result.score,
      saved_to: savedTo,
    };
  },
});

const conservationTool = (ctx) => define({
  safe: true,
  name: 'molbio_conservation',
  description: 'Conservation analysis of a set of IUPAC DNA sequences: consensus sequence, per-column identity (fraction of residues matching the top residue), entropy-based conservation score, conserved/variable columns, and pairwise identity statistics. Provide exactly one of `alignment` (pre-aligned equal-length rows), `sequences` (unaligned) or `fasta_path`. `threshold` (default 0.8) is the column identity at or above which a column counts as conserved; columns below it are listed in variable_positions (capped at 200, see variable_positions_truncated). All-gap columns count as conserved; per_column details are returned for alignments up to 300 columns. Deterministic; all scores are heuristic estimates. Each sequence is capped at 3000 bases; for a two-sequence comparison above that, use molbio_align instead.',
  parameters: {
    type: 'object',
    properties: {
      alignment: { type: 'array', items: { type: 'string' }, description: 'Pre-aligned sequences of equal length ("-" for gaps).' },
      sequences: { type: 'array', items: { type: 'string' }, description: 'Unaligned IUPAC DNA sequences (2-50; U treated as T).' },
      fasta_path: { type: 'string', description: 'Workspace FASTA file with unaligned sequences.' },
      threshold: { type: 'number', description: 'Conserved-column identity threshold in (0, 1]; default 0.8.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['source', 'sequence_count', 'aligned_columns', 'consensus', 'identity_percent', 'conserved_columns', 'conserved_percent', 'variable_positions', 'variable_positions_truncated', 'pairwise_identity_percent'],
    properties: {
      source: { type: 'string', enum: ['msa', 'alignment'] },
      sequence_count: { type: 'integer' },
      aligned_columns: { type: 'integer' },
      consensus: { type: 'string' },
      identity_percent: { type: 'number' },
      conserved_columns: { type: 'integer' },
      conserved_percent: { type: 'number' },
      variable_positions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['column', 'consensus', 'identity'],
          properties: {
            column: { type: 'integer' },
            consensus: { type: 'string' },
            identity: { type: 'number' },
          },
        },
      },
      variable_positions_truncated: { type: 'boolean' },
      per_column: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['column', 'consensus', 'identity', 'conservation'],
          properties: {
            column: { type: 'integer' },
            consensus: { type: 'string' },
            identity: { type: 'number' },
            conservation: { type: 'number' },
          },
        },
      },
      pairwise_identity_percent: {
        type: 'object',
        additionalProperties: false,
        required: ['mean', 'min', 'max'],
        properties: {
          mean: { type: 'number' },
          min: { type: 'number' },
          max: { type: 'number' },
        },
      },
    },
  },
  render(value) {
    const lines = [
      `conservation over ${value.sequence_count} sequences × ${value.aligned_columns} columns (source: ${value.source}): column identity ${value.identity_percent}%, ${value.conserved_columns} conserved column(s) (${value.conserved_percent}%), pairwise identity mean ${value.pairwise_identity_percent.mean}%`,
      `consensus ${showMsaSlice(value.consensus)}`,
    ];
    if (value.variable_positions.length > 0) {
      lines.push(`${value.variable_positions.length} variable position(s)${value.variable_positions_truncated ? ' (list truncated at 200)' : ''}:`);
      for (const v of value.variable_positions.slice(0, 20)) lines.push(`  column ${v.column}: consensus ${v.consensus}, identity ${v.identity}`);
    } else {
      lines.push('no variable positions at this threshold');
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const hasAlignment = args.alignment !== undefined;
    const hasSequences = args.sequences !== undefined;
    const hasPath = args.fasta_path !== undefined && args.fasta_path !== '';
    if ((hasAlignment ? 1 : 0) + (hasSequences ? 1 : 0) + (hasPath ? 1 : 0) !== 1) {
      throw new MolbioInputError('molbio_conservation: provide exactly one of "alignment", "sequences", or "fasta_path"');
    }
    const threshold = args.threshold ?? 0.8;
    let rows;
    let source;
    if (hasAlignment) {
      rows = args.alignment.map((raw, k) => normalizeAlignedRow(raw, `alignment[${k}]`));
      assertPrealignedLimits(rows, 'molbio_conservation');
      source = 'alignment';
    } else {
      const entries = await msaEntries(ctx, exec, args, 'molbio_conservation');
      try {
        rows = progressiveAlign(entries).alignment.map((row) => row.sequence);
      } catch (error) {
        if (error instanceof MolbioInputError && /3000/.test(error.message)) {
          throw new MolbioInputError(`${error.message} — for a TWO-sequence comparison above that limit use molbio_align (pairwise, up to 50M matrix cells).`);
        }
        throw error;
      }
      source = 'msa';
    }
    assertPairwiseComparisonBudget(rows, 'molbio_conservation');
    return { source, ...conservationAnalysis(rows, threshold) };
  },
});

const alignmentPostprocessTool = (ctx) => define({
  name: 'molbio_alignment_postprocess',
  description: 'Post-process an alignment: IUPAC consensus, gap-ratio column trimming, a pairwise identity matrix, and per-column coverage. One of `alignment` (pre-aligned rows), `sequences` (unaligned) or `fasta_path` (same inputs as molbio_conservation). '
    + '`consensus_mode` picks which consensus is reported, and they are genuinely different answers: "plurality" (default) gives the top residue when it reaches `consensus_threshold` (default 0.5) and otherwise the IUPAC code for everything observed; "union" always gives that IUPAC code; "strict" gives the top residue above the threshold and N otherwise, so a mixed position never masquerades as a base. '
    + '`max_gap_fraction` (default 0.5) marks columns to trim and reports the column numbers BEFORE trimming (original 1-based coordinates, so they stay comparable with the input); the trimmed alignment itself is not returned — only which columns would go and how many remain. '
    + '`coverage_threshold` (default 0.8, a non-gap fraction) lists poorly covered columns; `mean_coverage` and `fully_covered_columns` summarise the same numbers. '
    + 'NOTE ON THE IDENTITY MATRIX: its denominator is the columns where at least one of the two rows has a residue (double-gap columns excluded), which is NOT the convention molbio_conservation uses for its pairwise_identity_percent (that one divides by all columns). Both are documented and internally consistent; do not compare the two numbers directly. '
    + 'Heuristic reporting for working comparisons; deterministic. The four outputs come back together; a second call is only for a different alignment.',
  parameters: {
    type: 'object',
    properties: {
      alignment: { type: 'array', items: { type: 'string' }, description: 'Pre-aligned sequences of equal length ("-" for gaps).' },
      sequences: { type: 'array', items: { type: 'string' }, description: 'Unaligned IUPAC DNA sequences (2-50; U treated as T).' },
      fasta_path: { type: 'string', description: 'Workspace FASTA file with unaligned sequences.' },
      consensus_mode: { type: 'string', enum: [...CONSENSUS_MODES], description: `Consensus definition: ${CONSENSUS_MODES.join(', ')} (default plurality).` },
      consensus_threshold: { type: 'number', description: 'Residue fraction at or above which the top residue is reported as the consensus, in (0, 1]; default 0.5. Used by plurality and strict.' },
      max_gap_fraction: { type: 'number', description: 'Columns whose gap fraction exceeds this are reported as trimmed, in [0, 1]; default 0.5.' },
      coverage_threshold: { type: 'number', description: 'Columns whose non-gap fraction is below this are reported as low coverage, in [0, 1]; default 0.8.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'source', 'sequence_count', 'aligned_columns', 'consensus_mode', 'consensus_threshold',
      'consensus', 'conserved_columns', 'mean_column_identity',
      'gap_fraction_threshold', 'columns_before_trim', 'columns_after_trim', 'trimmed_columns', 'trimmed_columns_truncated',
      'coverage_threshold', 'mean_coverage', 'min_coverage', 'fully_covered_columns',
      'low_coverage_columns', 'low_coverage_columns_truncated',
      'per_column', 'per_column_truncated',
      'identity_matrix_included', 'identity_matrix', 'pairwise_identity_percent',
    ],
    properties: {
      source: { type: 'string', enum: ['msa', 'alignment'] },
      sequence_count: { type: 'integer' },
      aligned_columns: { type: 'integer' },
      consensus_mode: { type: 'string', enum: [...CONSENSUS_MODES] },
      consensus_threshold: { type: 'number' },
      consensus: { type: 'string' },
      conserved_columns: { type: 'integer' },
      mean_column_identity: { type: 'number' },
      gap_fraction_threshold: { type: 'number' },
      columns_before_trim: { type: 'integer' },
      columns_after_trim: { type: 'integer' },
      trimmed_columns: { type: 'array', items: { type: 'integer' } },
      trimmed_columns_truncated: { type: 'boolean' },
      coverage_threshold: { type: 'number' },
      mean_coverage: { type: 'number' },
      min_coverage: { type: 'number' },
      fully_covered_columns: { type: 'integer' },
      low_coverage_columns: { type: 'array', items: { type: 'integer' } },
      low_coverage_columns_truncated: { type: 'boolean' },
      per_column: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['column', 'coverage', 'residues'],
          properties: {
            column: { type: 'integer' },
            coverage: { type: 'number' },
            residues: { type: 'integer' },
          },
        },
      },
      per_column_truncated: { type: 'boolean' },
      identity_matrix_included: { type: 'boolean' },
      identity_matrix: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
      pairwise_identity_percent: {
        type: 'object',
        additionalProperties: false,
        required: ['mean', 'min', 'max'],
        properties: {
          mean: { type: 'number' },
          min: { type: 'number' },
          max: { type: 'number' },
        },
      },
    },
  },
  render(value) {
    const lines = [
      `${value.sequence_count} sequences x ${value.aligned_columns} columns (source: ${value.source}); consensus mode ${value.consensus_mode} at threshold ${value.consensus_threshold}`,
      `consensus ${showMsaSlice(value.consensus)}`,
    ];
    lines.push(`coverage: mean ${value.mean_coverage}, min ${value.min_coverage}, ${value.fully_covered_columns} fully covered column(s); ${value.low_coverage_columns.length} below ${value.coverage_threshold}${value.low_coverage_columns_truncated ? ' (list truncated)' : ''}`);
    if (value.low_coverage_columns.length > 0) {
      lines.push(`  low coverage: ${value.low_coverage_columns.slice(0, 20).join(', ')}${value.low_coverage_columns.length > 20 ? ', …' : ''}`);
    }
    lines.push(`trimming at gap fraction > ${value.gap_fraction_threshold}: ${value.trimmed_columns.length} column(s) would go, ${value.columns_after_trim} of ${value.columns_before_trim} remain${value.trimmed_columns_truncated ? ' (list truncated)' : ''}`);
    if (value.trimmed_columns.length > 0) {
      lines.push(`  trimmed columns (original 1-based): ${value.trimmed_columns.slice(0, 20).join(', ')}${value.trimmed_columns.length > 20 ? ', …' : ''}`);
    }
    lines.push(`identity (double-gap columns excluded from the denominator — NOT the same convention as molbio_conservation): mean ${value.pairwise_identity_percent.mean}%, min ${value.pairwise_identity_percent.min}%, max ${value.pairwise_identity_percent.max}%`);
    if (value.identity_matrix_included) {
      lines.push(`identity matrix (${value.sequence_count}x${value.sequence_count}, percent):`);
      for (const [index, row] of value.identity_matrix.entries()) lines.push(`  ${String(index + 1).padStart(3)} ${row.join(' ')}`);
    } else {
      lines.push(`identity matrix omitted: more than ${ALIGN_POST_LIMITS.maxMatrixSequences} sequences (the summary above still covers every pair)`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { rows, source } = await alignmentRowsFor(ctx, exec, args, 'molbio_alignment_postprocess');
    assertPairwiseComparisonBudget(rows, 'molbio_alignment_postprocess');
    return {
      source,
      ...alignmentPostprocess(rows, {
        consensusMode: args.consensus_mode ?? 'plurality',
        consensusThreshold: args.consensus_threshold ?? 0.5,
        maxGapFraction: args.max_gap_fraction ?? 0.5,
        coverageThreshold: args.coverage_threshold ?? 0.8,
      }),
    };
  },
});

// ── v16: sequence logo and CRISPR gRNA design ───────────────────────────────

/**
 * Resolve an alignment for the logo tool: either pre-aligned `alignment` rows
 * or unaligned `sequences` / `fasta_path` that are aligned first (exactly one
 * source). Returns per-column composition plus the metadata the SVG header
 * needs.
 */
async function logoComposition(ctx, exec, args) {
  const hasAlignment = args.alignment !== undefined;
  const hasSequences = args.sequences !== undefined;
  const hasPath = args.fasta_path !== undefined && args.fasta_path !== '';
  if ((hasAlignment ? 1 : 0) + (hasSequences ? 1 : 0) + (hasPath ? 1 : 0) !== 1) {
    throw new MolbioInputError('molbio_sequence_logo: provide exactly one of "alignment", "sequences", or "fasta_path"');
  }
  let rows;
  let source;
  if (hasAlignment) {
    rows = args.alignment.map((raw, k) => normalizeAlignedRow(raw, `alignment[${k}]`));
    assertPrealignedLimits(rows, 'molbio_sequence_logo');
    source = 'alignment';
  } else {
    const entries = await msaEntries(ctx, exec, args, 'molbio_sequence_logo');
    rows = progressiveAlign(entries).alignment.map((row) => row.sequence);
    source = 'msa';
  }
  return {
    rows,
    source,
    compositions: columnComposition(rows, { smallSample: args.small_sample !== false }),
  };
}

const sequenceLogoTool = (ctx) => define({
  // Writes an SVG (and may open it) — same rule as every other picture tool.
  // The default logo.svg path is shared by concurrent calls, so declaring this
  // safe let two parallel calls overwrite one file.
  safe: false,
  name: 'molbio_sequence_logo',
  description: 'Render a sequence logo (per-position base composition, letter height = information content in bits) as an SVG file in the session workspace, then open it with the OS default application. Accepts the same `alignment`, `sequences` or `fasta_path` inputs as molbio_conservation. Frequencies are computed over residues only (gaps excluded and reported per column); IUPAC ambiguity codes are expanded into their base sets. `small_sample` (default true) subtracts the conventional (K-1)/(2·ln2·n) entropy correction, which matters most for few sequences; `score_type: "frequency"` switches to a plain frequency plot (letters sum to 1, y axis 0-1) instead of bits (0-2). Heuristic visualisation of an alignment — it shows the data you give it, and says nothing about function on its own.',
  parameters: {
    type: 'object',
    properties: {
      alignment: { type: 'array', items: { type: 'string' }, description: 'Pre-aligned sequences of equal length ("-" for gaps).' },
      sequences: { type: 'array', items: { type: 'string' }, description: 'Unaligned IUPAC DNA sequences (2-50; aligned first).' },
      fasta_path: { type: 'string', description: 'Workspace FASTA file with unaligned sequences.' },
      title: { type: 'string', description: 'Title drawn at the top of the logo (default "Sequence logo").' },
      small_sample: { type: 'boolean', description: 'Apply the small-sample entropy correction (default true).' },
      score_type: { type: 'string', enum: ['bits', 'frequency'], description: 'Letter-height scale: information content in bits (default) or plain frequencies.' },
      output_path: { type: 'string', description: 'Optional SVG file path; default logo.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application after writing (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['svg_path', 'source', 'sequence_count', 'columns', 'small_sample', 'score_type', 'total_bits', 'mean_bits', 'most_conserved', 'gap_columns', 'auto_viewed'],
    properties: {
      svg_path: { type: 'string' },
      source: { type: 'string', enum: ['msa', 'alignment'] },
      sequence_count: { type: 'integer' },
      columns: { type: 'integer' },
      small_sample: { type: 'boolean' },
      score_type: { type: 'string', enum: ['bits', 'frequency'] },
      total_bits: { type: 'number' },
      mean_bits: { type: 'number' },
      most_conserved: { type: 'integer' },
      gap_columns: { type: 'integer' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    return [
      `sequence logo written to ${value.svg_path} (${value.sequence_count} sequences x ${value.columns} columns, ${value.score_type}${value.small_sample && value.score_type === 'bits' ? ', small-sample corrected' : ''}${value.auto_viewed ? ', opened in the default viewer' : ''})${imageNote(value)}`,
      `total information ${value.total_bits} bits (mean ${value.mean_bits} bits/column); most conserved column ${value.most_conserved}${value.gap_columns > 0 ? `; ${value.gap_columns} column(s) contain gaps (excluded from frequencies)` : ''}`,
    ].join('\n');
  },
  async execute(args, exec) {
    const { rows, source, compositions } = await logoComposition(ctx, exec, args);
    const svg = renderSequenceLogo(compositions, {
      title: args.title ?? 'Sequence logo',
      scoreType: args.score_type === 'frequency' ? 'frequency' : 'bits',
      sequenceCount: rows.length,
      smallSample: args.small_sample !== false,
    });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, 'logo.svg');
    rememberCardSvg(file, svg);
    const total = compositions.reduce((sum, column) => sum + column.bits, 0);
    const best = compositions.reduce((top, column) => (column.bits > top.bits ? column : top), compositions[0]);
    const round2 = (x) => Math.round(x * 100) / 100;
    return mergePictureOutputs({
      svg_path: file,
      source,
      sequence_count: rows.length,
      columns: compositions.length,
      small_sample: args.small_sample !== false,
      score_type: args.score_type === 'frequency' ? 'frequency' : 'bits',
      total_bits: round2(total),
      mean_bits: round2(total / compositions.length),
      most_conserved: best.column,
      gap_columns: compositions.filter((column) => column.gaps > 0).length,
      auto_viewed: viewed,
    }, attached);
  },
  // The transcript card draws the logo instead of asking the reader to open the
  // file. The meta is a projection: cheap, total, and bounded (the markup is
  // dropped when it exceeds CARD_SVG_MAX_BYTES).
  presentationMeta(args, value) {
    return figureCardMeta({
      figure: 'logo',
      summary: `Sequence logo · ${value.sequence_count} sequences × ${value.columns} columns · ${value.total_bits} bits (${value.score_type})`,
      svgPath: value.svg_path,
      extra: { title: args?.title ?? 'Sequence logo' },
    }, cardSvgFor(value.svg_path));
  },
});

const fastaFastqTool = (ctx) => define({
  // convert always writes; extract writes only when output_path is given, so
  // stats/qc (and extract without a path) are the pure cases.
  safe: (args) => !(args.action === 'convert'
    || (args.action === 'extract' && args.output_path !== undefined && args.output_path !== '')),
  name: 'molbio_fasta_fastq',
  description: 'Work with FASTA/FASTQ files in the workspace. action=stats: per-entry and overall statistics (length/GC). action=extract: pull entries by id (exact or substring) and optionally write them to a FASTA file. action=convert: FASTQ → FASTA (output_path required). action=qc: FASTQ quality statistics (mean/min/max Phred, low-quality fraction, per-position means). The result carries the per-file counts and quality numbers: quote them in the answer instead of only pointing at the files. When the request is a QC question, the read count and mean quality ARE the answer: a reply that only lists the written files is incomplete.',
  parameters: {
    type: 'object',
    required: ['path'],
    properties: {
      path: requiredString('Path to the .fasta/.fa/.fastq/.fq file.'),
      action: { type: 'string', enum: ['stats', 'extract', 'convert', 'qc'], description: 'What to do; default "stats".' },
      id: { type: 'string', description: 'Entry id (exact or substring) for action=extract.' },
      output_path: { type: 'string', description: 'FASTA output file for extract/convert.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['action', 'format', 'entries', 'stats', 'saved_to'],
    properties: {
      action: { type: 'string', enum: ['stats', 'extract', 'convert', 'qc'] },
      format: { type: 'string', enum: ['fasta', 'fastq'] },
      entries: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'length', 'gc_percent'],
          properties: {
            id: { type: 'string' },
            length: { type: 'integer' },
            gc_percent: { type: 'number' },
            sequence: { type: 'string' },
          },
        },
      },
      stats: {
        type: 'object',
        additionalProperties: false,
        required: ['entries', 'total_bases', 'min_length', 'max_length', 'mean_length', 'gc_percent'],
        properties: {
          entries: { type: 'integer' },
          total_bases: { type: 'integer' },
          min_length: { type: 'integer' },
          max_length: { type: 'integer' },
          mean_length: { type: 'number' },
          gc_percent: { type: 'number' },
          quality_mean: { type: 'number' },
          quality_min: { type: 'integer' },
          quality_max: { type: 'integer' },
          low_quality_fraction: { type: 'number' },
          quality_per_position_mean: { type: 'array', items: { type: 'number' } },
        },
      },
      saved_to: { type: 'string' },
    },
  },
  render(value) {
    const s = value.stats;
    const lines = [
      `${value.format} ${value.action}: ${s.entries} entries, ${s.total_bases} bases, lengths ${s.min_length}-${s.max_length} (mean ${s.mean_length}), GC ${s.gc_percent}%`,
    ];
    if (s.quality_mean !== undefined) lines.push(`quality: mean ${s.quality_mean}, min ${s.quality_min}, max ${s.quality_max}, low-quality (<20) fraction ${s.low_quality_fraction}`);
    if (value.action === 'extract') {
      for (const entry of value.entries) lines.push(`  ${entry.id} (${entry.length} bp, GC ${entry.gc_percent}%)${entry.sequence !== undefined ? ': ' + entry.sequence : ''}`);
    } else if (value.entries.length > 0 && value.entries.length <= 20) {
      for (const entry of value.entries) lines.push(`  ${entry.id} (${entry.length} bp, GC ${entry.gc_percent}%)`);
    }
    if (value.saved_to !== undefined && value.saved_to !== '') lines.push(`saved to ${value.saved_to}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const action = args.action ?? 'stats';
    const loaded = await loadSequenceRecords(ctx, exec, args.path, { label: 'input' });
    if (loaded.format !== 'fasta' && loaded.format !== 'fastq') {
      throw new MolbioInputError('expected a FASTA or FASTQ file');
    }
    const parsed = loaded.records;
    const format = loaded.format;
    if (action === 'qc' && format !== 'fastq') throw new MolbioInputError('action=qc needs a FASTQ file');
    let savedTo = '';
    const fs = fsService(ctx);
    const policy = resolveSandboxPolicy(ctx, exec);
    if (action === 'extract') {
      if (args.id === undefined || args.id === '') throw new MolbioInputError('action=extract needs an id');
      const exact = parsed.filter((entry) => entry.id === args.id);
      const matches = exact.length > 0 ? exact : parsed.filter((entry) => entry.id.includes(args.id));
      const outEntries = matches.map((entry) => ({
        id: entry.id,
        length: entry.sequence.length,
        gc_percent: round1(gcPercentOf(entry.sequence)),
        sequence: entry.sequence,
      }));
      if (args.output_path !== undefined && args.output_path !== '') {
        const file = workspaceFilePath(args.output_path, exec, policy?.workspaceRoot);
        await writeWorkspaceFile(fs, file, toFasta(matches), policy);
        savedTo = file;
      }
      return {
        action,
        format,
        entries: outEntries.slice(0, 100),
        stats: entryStats(parsed),
        saved_to: savedTo,
      };
    }
    if (action === 'convert') {
      if (args.output_path === undefined || args.output_path === '') throw new MolbioInputError('action=convert needs an output_path');
      const file = workspaceFilePath(args.output_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, toFasta(parsed), policy);
      return {
        action,
        format,
        entries: parsed.slice(0, 100).map((entry) => ({
          id: entry.id,
          length: entry.sequence.length,
          gc_percent: round1(gcPercentOf(entry.sequence)),
        })),
        stats: entryStats(parsed),
        saved_to: file,
      };
    }
    return {
      action,
      format,
      entries: parsed.slice(0, 100).map((entry) => ({
        id: entry.id,
        length: entry.sequence.length,
        gc_percent: round1(gcPercentOf(entry.sequence)),
      })),
      stats: entryStats(parsed, action === 'qc'),
      saved_to: '',
    };
  },
});

/** One error row; a bad file must not abort the batch. */
function batchErrorRow(path, format, error) {
  return {
    path,
    format: ['fasta', 'fastq', 'genbank', 'snapgene', 'text'].includes(format) ? format : 'unknown',
    topology: 'unknown',
    entries: 0,
    total_bases: 0,
    gc_percent: 0,
    n_percent: 0,
    feature_count: 0,
    enzyme_sites: [],
    error: error instanceof Error ? error.message : String(error),
  };
}

/** Resolve the files a batch call will read, without reading their contents. */
async function batchFileList(ctx, exec, args, policy, root) {
  const fs = fsService(ctx);
  const maxBytes = Math.round((args.max_file_mb ?? 50) * 1024 * 1024);
  const files = [];
  let truncated = false;
  let totalBytes = 0;
  if (Array.isArray(args.paths) && args.paths.length > 0) {
    // The directory walk enforces max_files; the explicit list must too, or the
    // documented 1-500 bound disappears for the easier input form. The total
    // byte budget applies here as well (it used to be enforced only by walk()).
    const maxFiles = Math.min(args.max_files ?? 50, BATCH_LIMITS.maxFiles);
    for (const supplied of args.paths.slice(0, maxFiles)) {
      const absolute = workspaceFilePath(supplied, exec, root);
      const label = relative(root, absolute).split(sep).join('/');
      try {
        const target = await fs.resolve(absolute);
        let size;
        try {
          const info = await fs.stat(target);
          if (info !== undefined && typeof info.size === 'number') size = info.size;
        } catch { /* unknown size; proceed without charging it */ }
        if (typeof size === 'number' && totalBytes + size > BATCH_LIMITS.maxTotalBytes) {
          truncated = true;
          break;
        }
        files.push(size === undefined ? { target, label } : { target, label, size });
        if (typeof size === 'number') totalBytes += size;
      } catch (error) {
        // A bad explicit path is one error ROW, not a failed batch: the same
        // contract the directory walk provides for files it cannot parse.
        files.push({ label, resolveError: error instanceof Error ? error.message : String(error) });
      }
    }
    return { fs, files, truncated: truncated || args.paths.length > files.length, maxBytes };
  }

  if (typeof fs.listDir !== 'function') {
    throw new MolbioInputError('this harness fs service has no listDir; pass an explicit paths array instead of a directory');
  }
  const directory = workspaceFilePath(args.directory ?? '.', exec, root);
  const directoryTarget = await fs.resolve(directory);
  const info = await fs.stat(directoryTarget);
  if (info === undefined || info.type !== 'directory') {
    throw new MolbioInputError('batch directory ' + JSON.stringify(args.directory ?? '.') + ' is not a directory');
  }
  const pattern = args.pattern ?? '*';
  const recursive = args.recursive === true;
  const maxFiles = Math.min(args.max_files ?? 50, BATCH_LIMITS.maxFiles);
  const walk = async (target, prefix, depth) => {
    if (files.length >= maxFiles) {
      truncated = true;
      return;
    }
    const entries = await fs.listDir(target);
    for (const entry of [...entries].sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.')) continue;
      if (files.length >= maxFiles) {
        truncated = true;
        return;
      }
      const label = prefix === '' ? entry.name : prefix + '/' + entry.name;
      if (entry.type === 'directory') {
        if (recursive && depth < 8) await walk(entry.target, label, depth + 1);
        continue;
      }
      if (entry.type !== 'file') continue;
      const haystack = String(args.pattern ?? '').includes('/') ? label : entry.name;
      if (!globMatches(pattern, haystack)) continue;
      let size = entry.size;
      if (typeof size !== 'number') {
        try {
          const info = await fs.stat(entry.target);
          if (info !== undefined && typeof info.size === 'number') size = info.size;
        } catch { /* unknown size */ }
      }
      if (typeof size === 'number' && totalBytes + size > BATCH_LIMITS.maxTotalBytes) {
        truncated = true;
        return;
      }
      files.push(size === undefined ? { target: entry.target, label } : { target: entry.target, label, size });
      if (typeof size === 'number') totalBytes += size;
    }
  };
  const directoryLabel = relative(root, directory).split(sep).join('/');
  await walk(directoryTarget, directoryLabel === '.' ? '' : directoryLabel, 0);
  if (files.length >= maxFiles) truncated = true;
  return { fs, files, truncated, maxBytes };
}

const batchAnalyzeTool = (ctx) => define({
  safe: false,
  name: 'molbio_batch_analyze',
  description: 'Run the SAME summary analysis over many sequence files in a workspace directory (or an explicit paths array) and write one CSV/TSV table. It parses FASTA, FASTQ, GenBank and SnapGene .dna with the same parsers the single-file tools use, then reports per file: format, topology, entries, total bases, GC%, N%, feature count, mean length, and — when requested — ORF count/longest ORF and restriction-site counts for a named enzyme list. A file that cannot be parsed becomes an error ROW, not a failed batch, so one bad .dna cannot hide the other files. Use it for "check all 60 plasmids/reads" workflows; it does not replace the single-file tools when you need their detailed output. File reads and the table write go through ctx.fs under the session sandbox policy.',
  parameters: {
    type: 'object',
    properties: {
      paths: { type: 'array', items: { type: 'string' }, description: 'Explicit workspace-relative or absolute file paths; when given, directory/pattern are ignored.' },
      directory: { type: 'string', description: 'Directory to scan when paths is omitted (default ".").' },
      pattern: { type: 'string', description: 'Basename glob (*, ?) to select files (default "*"); include "/" to match the relative path.' },
      recursive: { type: 'boolean', description: 'Descend into subdirectories (default false, depth cap 8).' },
      max_files: { type: 'integer', description: 'Maximum files in one batch (1-500, default 50).' },
      max_file_mb: { type: 'number', description: 'Per-file size cap in MB (1-200, default 50).' },
      analysis: { type: 'string', enum: ['summary', 'orf', 'enzymes', 'all'], description: 'summary = length/GC/N/features; orf = summary + ORF counts; enzymes = summary + site counts (needs enzymes); all = both. Default summary.' },
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzyme names for analysis=enzymes/all (max 20).' },
      orf_min_aa: { type: 'integer', description: 'Minimum ORF length in amino acids for analysis=orf/all (default 30).' },
      codon_table: { type: 'string', enum: GENETIC_CODES, description: 'Genetic code for ORFs (default standard).' },
      circular: { type: 'boolean', description: 'Treat files without declared topology as circular for enzyme site counts (default false; GenBank/SnapGene topology always wins).' },
      format: { type: 'string', enum: ['csv', 'tsv'], description: 'Table delimiter (default csv).' },
      output_path: { type: 'string', description: 'Table path (default batch-report.csv, or batch-report.tsv for format=tsv).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['analysis', 'format', 'file_count', 'analyzed_count', 'error_count', 'truncated', 'columns', 'files', 'output_path', 'notes'],
    properties: {
      analysis: { type: 'string', enum: ['summary', 'orf', 'enzymes', 'all'] },
      format: { type: 'string', enum: ['csv', 'tsv'] },
      file_count: { type: 'integer' },
      analyzed_count: { type: 'integer' },
      error_count: { type: 'integer' },
      truncated: { type: 'boolean', description: 'True when the file or byte limit stopped the scan.' },
      columns: { type: 'array', items: { type: 'string' } },
      files: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['path', 'format', 'topology', 'entries', 'total_bases', 'gc_percent', 'n_percent', 'feature_count', 'enzyme_sites', 'error'],
          properties: {
            path: { type: 'string' },
            format: { type: 'string', enum: ['fasta', 'fastq', 'genbank', 'snapgene', 'text', 'unknown'] },
            topology: { type: 'string', enum: ['circular', 'linear', 'unknown'] },
            entries: { type: 'integer' },
            total_bases: { type: 'integer' },
            gc_percent: { type: 'number' },
            n_percent: { type: 'number' },
            feature_count: { type: 'integer' },
            mean_length: { type: 'number' },
            quality_mean: { type: 'number' },
            orf_count: { type: 'integer' },
            longest_orf_aa: { type: 'integer' },
            orf_skipped: { type: 'boolean' },
            enzyme_sites: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['name', 'sites'],
                properties: { name: { type: 'string' }, sites: { type: 'integer' } },
              },
            },
            error: { type: 'string' },
          },
        },
      },
      output_path: { type: 'string' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [
      'batch ' + value.analysis + ': ' + value.analyzed_count + '/' + value.file_count + ' file(s) analysed, ' + value.error_count + ' error(s)' + (value.truncated ? ' (file limit reached)' : ''),
      'table: ' + value.output_path + ' (' + value.columns.length + ' columns, ' + value.format + ')',
    ];
    for (const row of value.files.slice(0, 20)) {
      const parts = [row.total_bases + ' bp', 'GC ' + row.gc_percent + '%', 'N ' + row.n_percent + '%', row.feature_count + ' feature(s)'];
      if (row.orf_count !== undefined) parts.push(row.orf_count + ' ORF(s), longest ' + row.longest_orf_aa + ' aa');
      if (row.mean_length !== undefined) parts.push('mean ' + row.mean_length + ' bp');
      if (row.enzyme_sites.length > 0) parts.push(row.enzyme_sites.map((entry) => entry.name + ' ' + entry.sites).join(', '));
      lines.push('  ' + row.path + ' [' + row.format + ', ' + row.topology + ']: ' + parts.join(', ') + (row.error === '' ? '' : ' — ERROR: ' + row.error));
    }
    if (value.files.length > 20) lines.push('  ... ' + (value.files.length - 20) + ' more row(s) in ' + value.output_path);
    for (const note of value.notes) lines.push('note: ' + note);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const policy = resolveSandboxPolicy(ctx, exec);
    const root = policy?.workspaceRoot ?? exec?.agent?.session?.header?.cwd ?? process.cwd();
    const analysis = args.analysis ?? 'summary';
    const wantsOrf = analysis === 'orf' || analysis === 'all';
    const wantsEnzymes = analysis === 'enzymes' || analysis === 'all';
    const enzymes = wantsEnzymes ? (args.enzymes ?? []) : [];
    if (analysis === 'enzymes' && enzymes.length === 0) throw new MolbioInputError('analysis=enzymes needs a non-empty enzymes array');
    if (enzymes.length > BATCH_LIMITS.maxEnzymes) throw new MolbioInputError('enzymes has ' + enzymes.length + ' entries; the limit is ' + BATCH_LIMITS.maxEnzymes);
    for (const name of enzymes) {
      if (!ENZYME_NAMES.includes(name)) throw new MolbioInputError('unknown enzyme ' + JSON.stringify(name) + '; use molbio_enzyme_lookup to list names');
    }
    const maxFiles = args.max_files ?? 50;
    if (!Number.isInteger(maxFiles) || maxFiles < 1 || maxFiles > BATCH_LIMITS.maxFiles) throw new MolbioInputError('max_files must be an integer between 1 and ' + BATCH_LIMITS.maxFiles);
    const maxFileMb = args.max_file_mb ?? 50;
    if (typeof maxFileMb !== 'number' || !Number.isFinite(maxFileMb) || maxFileMb < 1 || maxFileMb > 200) throw new MolbioInputError('max_file_mb must be a number between 1 and 200');
    if (wantsOrf) {
      const orfMin = args.orf_min_aa ?? 30;
      if (!Number.isInteger(orfMin) || orfMin < 1 || orfMin > 100000) throw new MolbioInputError('orf_min_aa must be an integer between 1 and 100000');
    }
    const { fs, files, truncated, maxBytes } = await batchFileList(ctx, exec, args, policy, root);
    const rows = [];
    for (const file of files) {
      let format = detectBatchFormat(file.label, '');
      if (file.resolveError !== undefined) {
        rows.push(batchErrorRow(file.label, format, file.resolveError));
        continue;
      }
      try {
        const info = file.size === undefined ? await fs.stat(file.target) : { size: file.size };
        if (info?.size !== undefined && info.size > maxBytes) {
          rows.push(batchErrorRow(file.label, format, 'file is ' + info.size + ' bytes, above the ' + maxBytes + '-byte batch limit'));
          continue;
        }
        const text = format === 'snapgene' ? undefined : await fs.readText(file.target, exec?.signal);
        const bytes = format === 'snapgene' ? await fs.readBytes(file.target, exec?.signal, maxBytes) : undefined;
        // The content argument used to be '', so the documented extensionless
        // content detection never ran: a FASTA named .txt was an error row.
        if (format !== 'snapgene') format = detectBatchFormat(file.label, text);
        rows.push(analyzeSequenceFile({
          path: file.label,
          format,
          text,
          bytes,
          enzymes,
          orfMinAa: wantsOrf ? args.orf_min_aa ?? 30 : 0,
          circular: args.circular === true,
          codonTable: args.codon_table ?? 'standard',
        }));
      } catch (error) {
        rows.push(batchErrorRow(file.label, format, error));
      }
    }
    const columns = batchColumns({ orfs: wantsOrf, enzymes });
    const delimiter = args.format === 'tsv' ? '\t' : ',';
    const defaultName = args.format === 'tsv' ? 'batch-report.tsv' : 'batch-report.csv';
    const outputPath = workspaceFilePath(args.output_path ?? defaultName, exec, root);
    await writeWorkspaceFile(fs, outputPath, batchTable(rows, columns, delimiter), policy);
    const notes = [
      'A file that could not be parsed is an error row in the table; the other files were still analysed.',
      'Enzyme site counts use the file topology when GenBank/SnapGene declares one, otherwise the circular option.',
      wantsOrf ? 'ORFs use the selected genetic code and the standard ATG-start rule; a long ORF is not evidence of a real gene.' : 'ORF analysis was not requested.',
      'The table is the deliverable; use the single-file tools when their detailed output is needed.',
    ];
    return {
      analysis,
      format: args.format ?? 'csv',
      file_count: files.length,
      analyzed_count: rows.filter((row) => row.error === '').length,
      error_count: rows.filter((row) => row.error !== '').length,
      truncated,
      columns,
      files: rows,
      output_path: outputPath,
      notes,
    };
  },
});

export { alignTool, msaAlignTool, conservationTool, alignmentPostprocessTool, sequenceLogoTool, fastaFastqTool, batchAnalyzeTool };
