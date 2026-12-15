/**
 * dsh-molbio-tools/benchmark/verifications.mjs
 *
 * The inputs that reproduce each task's `where: "tool"` expectations offline.
 *
 * A task carries the EXPECTED text; this module carries the INPUT that must
 * produce it. Both are needed, and keeping the input here (rather than inferring
 * it) is what turns "the expected value is stale" into a failing check with a
 * legible diff — the alternative, letting assertions assert on whatever the tool
 * happened to emit, would make the suite unfalsifiable.
 *
 * Two rules this table exists to enforce, both learned from a wrong result:
 *
 *  1. **The haystack is RENDERED text.** A live trace only ever carries the
 *     rendered projection, so an assertion written against the output VALUE
 *     (e.g. `"gc_percent": 50`) passes offline and can never match at runtime.
 *     `scoreSuiteOffline` renders; see `score.mjs` for the full story.
 *  2. **A `tool` assertion is only checked against the tools THIS TASK uses.**
 *     Every task names its own tools in `covers`, and only those invocations are
 *     run, so a pattern cannot be satisfied by an unrelated tool's output.
 */

import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { FIXTURES, V28_EDIT_READS, V28_EDIT_REF, NAMED_SEQUENCES, QPCR_TEMPLATE, makeTemplate, reverseComplementOf } from './sequences.mjs';

/** The committed GenBank fixture's text, read once at module scope. */
const GENBANK_TEXT = readFileSync(
  fileURLToPath(new URL(`../${FIXTURES.GENBANK_PATH}`, import.meta.url)),
  'utf8',
);




/** Inputs behind the v0.28.0 tasks; the same literals the task instructions carry. */
const V28_INSULIN = 'MALWMRLLPLLALLALWGPDPAAAFVNQHLCGSHLVEALYLVCGERGFFYTPKTRREAEDLQVGQVELGGGPGAGSLQPLALEGSLQKRGIVEQCCTSICSLYQLENYCN';
const V28_ASSEMBLY_REF = 'GCGTGGTTATAATACAAGTTGAGCATATAAGGTTTGACAGCCTCTGACGCCTGCGGCGAAGGCCCATAATGGTACCGGAAGACTTCCGCCTCGATGCATCACTCACATCGGTGTCACCTGTTGTCGTCCGTTAACAAGTAGCAGGTTAGATCCGATCCGCGTCTAGGAGTGATCCTTATCAAATTGACTCAAAGGCGATATACAGCGAAAACATCAACCGTGGACTTCAGGAACACGGTGTGAGGGTTGGTCTCTTTTGAGAGATATTACAGACACTTTCTGGAGGACAACCGTGGTTTGGAACTGAATTGTCAAGGCGACATTACCTTAAAGCGTAGTTGGGTGGTGACTTTGAGCTGATGATAACGTAGGGACCAGCAATGTTTATACCGAACATGGA';
const V28_ASSEMBLY_READS = [
  { name: 'r1', sequence: V28_ASSEMBLY_REF.slice(0, 220) },
  { name: 'r2', sequence: V28_ASSEMBLY_REF.slice(150, 370) },
  { name: 'r3', sequence: 'TCCATGTTCGGTATAAACATTGCTGGTCCCTACGTTATCATCAGCTCAAAGTCACCACCCAACTACGCTTTAAGGTAATGTCGCCTTGACAATTCAGTTCCAAACCACGGTTGTCCTCCA' },
];

/** The plasmid sequence, loaded once per offline run. */
let puc118;

/** Bind the parsed pUC118 fixture (the offline grader loads it before scoring). */
export function usePlasmid(parsed) {
  puc118 = parsed;
}

function plasmid() {
  if (puc118 === undefined) throw new Error('benchmark: the pUC118 fixture was not loaded before this verification');
  return puc118.sequence;
}

/** Reverse complement, for building primers that act on the top strand. */
export function revComp(sequence) {
  const pairs = { A: 'T', C: 'G', G: 'C', T: 'A' };
  return [...sequence].reverse().map((base) => pairs[base]).join('');
}

/**
 * Files a task's tools read from the workspace, as {relativePath: text}.
 *
 * `genbank-parse` needs the committed `.gb` text, and `verifications.mjs` cannot
 * read the disk itself (it is imported by the pure-data path too), so the file's
 * text is loaded here through `node:fs` at module scope and seeded into the
 * in-memory workspace — the tools then see it exactly as a real run would.
 */
const FILE_SETUPS = {
  'fasta-tools': { 'seqs.fa': FIXTURES.FASTA_TEXT, 'reads.fq': FIXTURES.FASTQ_TEXT },
  'sanger-verify': { 'read.seq': FIXTURES.SANGER_TEXT },
  // The chart tasks read a table, and the runner seeds the SAME texts (see
  // FILE_FIXTURES in run.mjs), so the offline expectation is checked against
  // the output the tool really produces for the model's input.
  'chart-box-plot': { 'ct.csv': FIXTURES.CT_CSV },
  'chart-line-series': { 'growth.csv': FIXTURES.GROWTH_CSV },
  'chart-histogram': { 'ct.csv': FIXTURES.CT_CSV },
  'chart-violin': { 'ct.csv': FIXTURES.CT_CSV },
  'chart-volcano': { 'de.csv': FIXTURES.DE_CSV },
  'chart-heatmap': { 'expression.tsv': FIXTURES.HEATMAP_TSV },
  'batch-analysis': { 'pUC118.gb': GENBANK_TEXT },
  'fastq-trim': { 'reads.fq': FIXTURES.TRIM_FASTQ_TEXT },
};

/**
 * The workspace files a task's tools need, plus the pUC118 fixture.
 *
 * @param {object} task a suite entry.
 * @returns {Record<string, string>} workspace-relative path → text content.
 */
export function setupFor(task) {
  return FILE_SETUPS[task.id] ?? {};
}

/** The workspace-root-relative path a tool argument should use. */
function at(relative) {
  return join(puc118Root(), relative);
}

let resolvedRoot;
/** Set the workspace root used for path-taking tools. */
export function useWorkspaceRoot(root) {
  resolvedRoot = root;
}

function puc118Root() {
  if (resolvedRoot === undefined) throw new Error('benchmark: the workspace root was not set before this verification');
  return resolvedRoot;
}

/**
 * The invocations that reproduce one task's `where: "tool"` expectations.
 *
 * @param {object} task a suite entry.
 * @returns {Array<{tool: string, args: object}>}
 */
export function invocationsFor(task) {
  const builders = {
    // core
    orientation: () => [{ tool: 'molbio_reverse_complement', args: { sequence: 'ATGCGTACGTTAGCCTAGGCAT' } }],
    'qpcr-primers': () => [
      { tool: 'molbio_design_primers', args: { template: QPCR_TEMPLATE, amplicon_min: 80, amplicon_max: 150, tm_min: 58, tm_max: 62, max_results: 1 } },
    ],
    'plasmid-single-cutter': () => [{ tool: 'molbio_unique_cutters', args: { vector: plasmid() } }],
    'fastq-qc': () => [{ tool: 'molbio_fastq_qc', args: { fastq: NAMED_SEQUENCES.qc_reads } }],
    'plasmid-digest': () => [
      { tool: 'molbio_restriction_sites', args: { sequence: plasmid(), enzymes: ['EcoRI', 'HindIII', 'PvuII'], circular: true } },
    ],
    'pcr-simulation': () => [
      {
        tool: 'molbio_pcr_simulate',
        args: {
          template: FIXTURES.CONSTRUCT,
          primer_pairs: [
            { name: 'pair1', forward: FIXTURES.CONSTRUCT.slice(100, 120), reverse: reverseComplementOf(FIXTURES.CONSTRUCT.slice(281, 301)) },
          ],
        },
      },
    ],
    'gel-preview': () => [
      { tool: 'molbio_virtual_gel', args: { lanes: [{ label: 'digest', fragments: [3111, 51] }], ladder: '1kb' } },
    ],
    'plasmid-map-file': () => [
      { tool: 'molbio_plasmid_map_file', args: { path: at('pUC118.dna'), enzymes: ['EcoRI', 'HindIII'] } },
    ],
    'plasmid-map-draw': () => [
      {
        tool: 'molbio_plasmid_map',
        args: {
          sequence: FIXTURES.CONSTRUCT,
          name: 'mini',
          circular: true,
          features: [{ type: 'CDS', start: 10, end: 200, label: 'testCDS' }],
          enzymes: ['EcoRI'],
        },
      },
    ],
    'double-digest-buffer': () => [
      { tool: 'molbio_double_digest', args: { sequence: FIXTURES.CONSTRUCT, first: 'EcoRI', second: 'HindIII', circular: false } },
    ],
    'methylation-block': () => [
      { tool: 'molbio_methylation_check', args: { sequence: plasmid(), enzymes: ['BamHI', 'KpnI'], circular: true } },
    ],
    'qpcr-ddct': () => [
      {
        tool: 'molbio_qpcr_analysis',
        args: {
          target_treated: [22.1, 22.3, 22.0],
          target_control: [25.0, 25.2, 24.9],
          reference_treated: [18.0, 18.1, 18.0],
          reference_control: [18.2, 18.1, 18.3],
        },
      },
    ],
    'align-mismatch': () => [
      // sequence1 = READ on purpose: either argument order is correct, and the
      // task's assertion accepts both. Running only one order offline would test
      // half of what the scorer allows.
      { tool: 'molbio_align', args: { sequence1: NAMED_SEQUENCES.align_read, sequence2: NAMED_SEQUENCES.align_reference } },
    ],
    'gc-cpg-islands': () => [
      { tool: 'molbio_gc_composition', args: { sequence: NAMED_SEQUENCES.puc118_cpg_region, criteria: 'gardiner', min_length: 200, gc_threshold: 50, cpg_oe_threshold: 0.6 } },
    ],
    'translate-orf': () => [
      { tool: 'molbio_translate', args: { sequence: 'GGGATGGCTGCTGCTGCTGCTGCTGCTGCTGCTTAACCC', frames: '1', min_orf_aa: 5 } },
    ],
    'enzyme-catalog': () => [{ tool: 'molbio_enzyme_lookup', args: { enzymes: ['BsaI', 'EcoRI'] } }],

    // primers
    'duplex-thermo': () => [{ tool: 'molbio_duplex_thermo', args: { sequence: 'GTAAAACGACGGCCAGTGCC' } }],
    'primer-qc': () => [
      { tool: 'molbio_primer_check', args: { primer1: 'ATTACTCCTGCTCTTCCCATAC', primer2: 'CACTACTCCTCTGTACGCAC' } },
      { tool: 'molbio_primer_tm', args: { sequence: 'ATTACTCCTGCTCTTCCCATAC' } },
    ],
    'taqman-assay': () => [
      { tool: 'molbio_design_taqman', args: { sequence: QPCR_TEMPLATE, probe_tm_min: 60, probe_tm_max: 72, max_amplicons: 1, max_probes_per_amplicon: 1 } },
    ],
    'taqman-mgb': () => [
      { tool: 'molbio_design_taqman', args: { sequence: makeTemplate(400, 7), probe_chemistry: 'mgb', save_path: at('mgb-order.csv') } },
    ],
    'intron-qpcr': () => [
      {
        tool: 'molbio_design_intron_primers',
        args: {
          genomic: FIXTURES.INTRON_GENOMIC,
          exons: FIXTURES.INTRON_EXONS,
          tm_min: 40,
          tm_max: 80,
          gc_min: 20,
          gc_max: 80,
          ...FIXTURES.INTRON_OPTIONS,
          max_results: 1,
        },
      },
    ],
    'multiplex-panel': () => [
      {
        tool: 'molbio_multiplex_check',
        args: {
          targets: [
            { name: 'A', sequence: QPCR_TEMPLATE, forward: 'ATTACTCCTGCTCTTCCCATAC', reverse: 'CACTACTCCTCTGTACGCAC', forward_tm: 58.4, reverse_tm: 58.9 },
            { name: 'B', sequence: makeTemplate(400, 8), forward: 'GGGTTTCCCAAATTTGGGCCCA', reverse: 'TTTGGGCCCAAATTTGGGAAAC' },
          ],
        },
      },
    ],

    // cloning
    'region-extract': () => [
      { tool: 'molbio_extract_region', args: { sequence: FIXTURES.CONSTRUCT, start: 101, end: 200 } },
    ],
    mutagenesis: () => [
      { tool: 'molbio_mutagenesis_primers', args: { template: FIXTURES.MUTAGENESIS_TEMPLATE, mutations: [FIXTURES.MUTAGENESIS_MUTATION], tm_min: 60, tm_max: 90, max_results: 1 } },
    ],
    'silent-site': () => [
      { tool: 'molbio_silent_site_mutagenesis', args: { sequence: NAMED_SEQUENCES.silent_cds, enzyme: 'EcoRI', action: 'remove', max_solutions: 5 } },
    ],
    'clone-primers': () => [
      { tool: 'molbio_clone_primers', args: { template: FIXTURES.CLONE_INSERT, mode: 'restriction', enzymes: ['EcoRI', 'HindIII'] } },
    ],
    'clone-simulate': () => [
      {
        tool: 'molbio_clone_simulate',
        args: { vector: FIXTURES.CONSTRUCT, insert: FIXTURES.CLONE_INSERT, method: 'restriction', enzymes: ['EcoRI', 'HindIII'], add_flanks: true, verify_enzymes: ['EcoRI', 'HindIII'] },
      },
    ],
    'golden-gate': () => [
      { tool: 'molbio_golden_gate', args: { vector: FIXTURES.GG_VECTOR, inserts: FIXTURES.GG_INSERTS, enzyme: 'BsaI', replace_region: FIXTURES.GG_REPLACE_REGION } },
    ],

    // sequencing
    'sanger-verify': () => [
      { tool: 'molbio_verify_sanger', args: { trace_path: at('read.seq'), reference: FIXTURES.CONSTRUCT } },
      { tool: 'molbio_verify_sanger', args: { trace_path: at('read.seq'), reference: `${FIXTURES.CONSTRUCT.slice(0, 149)}A${FIXTURES.CONSTRUCT.slice(150)}` } },
    ],

    // protein
    'protein-props': () => [{ tool: 'molbio_protein_props', args: { sequence: FIXTURES.DIGEST_PEPTIDE } }],
    'peptide-digest': () => [{ tool: 'molbio_peptide_digest', args: { sequence: FIXTURES.DIGEST_PEPTIDE, enzyme: 'trypsin', missed: 0 } }],
    'helical-wheel': () => [{ tool: 'molbio_helical_wheel', args: { sequence: FIXTURES.AMPHIPATHIC_PEPTIDE, title: 'amphipathic test' } }],
    hydropathy: () => [{ tool: 'molbio_hydropathy_plot', args: { sequence: FIXTURES.DIGEST_PEPTIDE } }],
    'protein-charge': () => [
      { tool: 'molbio_protein_charge', args: { sequence: FIXTURES.DIGEST_PEPTIDE, output_path: at('charge.svg') } },
    ],
    dotplot: () => [
      { tool: 'molbio_dotplot', args: { sequence: FIXTURES.DOTPLOT_SEQUENCE, word: 5, output_path: at('dot.svg') } },
    ],
    'contamination-screen': () => [
      { tool: 'molbio_contamination_screen', args: { sequence: FIXTURES.CONTAMINATION_SEQUENCE } },
    ],
    'fastq-trim': () => [
      { tool: 'molbio_fastq_trim', args: { path: at('reads.fq'), output_path: at('trimmed.fq'), min_quality: 30, quality_window: 3, poly_g: true, adapter: 'AGATCGGAAGAG', min_length: 20 } },
    ],

    // bench analysis
    'codon-optimize': () => [{ tool: 'molbio_codon_optimize', args: { sequence: FIXTURES.CDS, host: 'e_coli' } }],
    'reading-frames': () => [{ tool: 'molbio_translate', args: { sequence: `GGG${FIXTURES.CDS}`, frames: 'all', min_orf_aa: 20 } }],
    'qpcr-efficiency': () => [
      { tool: 'molbio_qpcr_efficiency', args: { dilution_factors: [1, 10, 100, 1000], ct_values: [15.0, 18.3, 21.6, 24.9] } },
    ],
    'qpcr-amplification-curve': () => [
      { tool: 'molbio_qpcr_curve', args: { mode: 'amplification', cycles: Array.from({ length: 40 }, (_, index) => index + 1), fluorescence: Array.from({ length: 40 }, (_, index) => 1000 + 9000 / (1 + Math.exp(-1.5 * (index + 1 - 24)))) } },
    ],
    plotting: () => [
      { tool: 'molbio_plot', args: { kind: 'bar', labels: ['ctrl', 'kd'], values: [1, 6.65], errors: [0.1, 0.9], output_path: join(puc118Root(), 'fold.svg') } },
      { tool: 'molbio_plot', args: { kind: 'scatter', x: [1, 2, 3, 4], y: [2.1, 3.9, 6.2, 7.8], fit: true, output_path: join(puc118Root(), 'fit.svg') } },
    ],
    // The chart tasks read their table from the workspace, so the invocation has
    // to point at the same seeded file the task instruction names (`at`).
    'chart-box-plot': () => [
      { tool: 'molbio_plot', args: { kind: 'box', data_path: at('ct.csv'), columns: { value: 'ct', group: 'strain' }, output_path: at('ct-box.svg'), title: 'Ct by strain', y_label: 'Ct' } },
    ],
    'chart-line-series': () => [
      { tool: 'molbio_plot', args: { kind: 'line', data_path: at('growth.csv'), columns: { x: 'time_h', y: 'od600', group: 'strain' }, output_path: at('growth.svg'), title: 'Growth curves' } },
    ],
    'chart-histogram': () => [
      { tool: 'molbio_plot', args: { kind: 'histogram', data_path: at('ct.csv'), columns: { value: 'ct' }, output_path: at('ct-hist.svg'), title: 'Ct distribution' } },
    ],
    'chart-violin': () => [
      { tool: 'molbio_plot', args: { kind: 'violin', data_path: at('ct.csv'), columns: { value: 'ct', group: 'strain' }, output_path: at('ct-violin.svg'), title: 'Ct by strain', y_label: 'Ct' } },
    ],
    'chart-volcano': () => [
      { tool: 'molbio_plot', args: { kind: 'volcano', data_path: at('de.csv'), columns: { x: 'log2fc', y: 'p', label: 'gene' }, label_top: 2, output_path: at('de.svg'), title: 'Differential expression' } },
    ],
    'chart-heatmap': () => [
      { tool: 'molbio_plot', args: { kind: 'heatmap', data_path: at('expression.tsv'), scale: 'row_zscore', output_path: at('heatmap.svg'), title: 'Expression by gene' } },
    ],

    // alignment and composition
    'msa-align': () => [
      { tool: 'molbio_msa_align', args: { sequences: [FIXTURES.CONSTRUCT.slice(0, 60), `${FIXTURES.CONSTRUCT.slice(0, 59)}G`, FIXTURES.CONSTRUCT.slice(0, 58)] } },
    ],
    conservation: () => [
      { tool: 'molbio_conservation', args: { sequences: ['ACGTACGTAC', 'ACGTACGTAC', 'ACGTTCGTAC'] } },
    ],
    // The four rows are the committed fixture, and the args here are the SAME
    // four rows the instruction carries — a second copy would let the task text
    // and the expectation diverge without either looking wrong.
    'alignment-post': () => [
      {
        tool: 'molbio_alignment_postprocess',
        args: {
          alignment: [
            NAMED_SEQUENCES.align_post_reference,
            NAMED_SEQUENCES.align_post_mutant,
            NAMED_SEQUENCES.align_post_deleted,
            NAMED_SEQUENCES.align_post_partial,
          ],
        },
      },
    ],
    'sequence-logo': () => [
      { tool: 'molbio_sequence_logo', args: { sequences: ['ACGTACGTAC', 'ACGTACGTAC', 'ACGTTCGTAC'], title: 'conservation test' } },
    ],
    'fasta-tools': () => [
      { tool: 'molbio_fasta_fastq', args: { path: at('seqs.fa'), action: 'stats' } },
      { tool: 'molbio_fasta_fastq', args: { path: at('reads.fq'), action: 'qc' } },
    ],
    'composition-skew': () => [
      { tool: 'molbio_gc_composition', args: { sequence: FIXTURES.CONSTRUCT, window: 100, step: 50 } },
    ],
    'batch-analysis': () => [
      { tool: 'molbio_batch_analyze', args: { paths: [at('pUC118.gb'), at('pUC118.dna')], analysis: 'summary', output_path: at('batch-report.csv') } },
    ],

    // crispr
    'crispr-guide': () => [
      { tool: 'molbio_grna_design', args: { sequence: plasmid(), max_guides: 3 } },
    ],
    'crispr-cas12a': () => [
      { tool: 'molbio_grna_design', args: { sequence: NAMED_SEQUENCES.cas12a_target, cas_family: 'cas12a', check_off_target: false, max_guides: 3 } },
    ],
    'crispr-cas13': () => [
      { tool: 'molbio_grna_design', args: { sequence: NAMED_SEQUENCES.cas13_target, cas_family: 'cas13a', region_start: 5, region_end: 32, check_off_target: false, max_guides: 3 } },
    ],
    // records
    'lab-notebook': () => [
      { tool: 'molbio_protocol_add', args: { name: 'Gibson assembly', category: 'cloning', steps: ['Mix', 'Incubate', 'Transform'] } },
      { tool: 'molbio_protocol_list', args: {} },
      { tool: 'molbio_protocol_update', args: { id: 'rec1', category: 'molecular cloning' } },
      { tool: 'molbio_experiment_log', args: { title: 'First assembly attempt', date: '2026-01-02', notes: 'colonies on plate 2' } },
      { tool: 'molbio_experiment_list', args: {} },
    ],
    'literature-library': () => [
      { tool: 'molbio_paper_add', args: { papers: [{ title: 'SPLICER: a highly efficient base editing toolbox', pmid: '39609418', year: '2024', tags: ['crispr'] }] } },
      { tool: 'molbio_paper_list', args: {} },
      // The id is the QUALIFIED form the list command reports (`pmid:39609418`),
      // not the bare PMID: update/remove accept only the former, and a model that
      // guesses the bare PMID is exactly the usability finding this task covers.
      { tool: 'molbio_paper_update', args: { id: 'pmid:39609418', note: 'read the methods' } },
      { tool: 'molbio_paper_export_bibtex', args: { output_path: join(puc118Root(), 'lib.bib') } },
      { tool: 'molbio_paper_remove', args: { id: 'pmid:39609418' } },
      { tool: 'molbio_paper_list', args: {} },
    ],

    'dilution-math': () => [
      { tool: 'molbio_lab_math', args: { operation: 'dilution', c1: 10, c2: 0.5, v2: 1000 } },
    ],
    'codon-usage': () => [
      { tool: 'molbio_codon_usage', args: { sequence: FIXTURES.CDS, host: 'e_coli' } },
    ],
    'phylogeny': () => [
      {
        tool: 'molbio_phylogenetic_tree',
        args: {
          sequences: [
            'ACGTACGTACGTACGTACGTACGTACGTACGT',
            'ACGTACGTACGTACGTACGTACGTACGTACGA',
            'TTTTGGGGCCCCAAAATTTTGGGGCCCCAAAA',
            'TTTTGGGGCCCCAAAATTTTGGGGCCCCAAAT',
          ],
          ids: ['a', 'b', 'c', 'd'],
          method: 'nj',
        },
      },
    ],
    'genbank-parse': () => [
      { tool: 'molbio_parse_genbank', args: { genbank: GENBANK_TEXT } },
      { tool: 'molbio_parse_snapgene', args: { path: at('pUC118.dna') } },
    ],

    // v0.28.0
    'protein-features': () => [
      { tool: 'molbio_protein_features', args: { sequence: 'AANASWAAWGEASTALKAERRASAAE' + 'A'.repeat(16) } },
    ],
    'signal-peptide': () => [
      { tool: 'molbio_signal_peptide', args: { sequence: V28_INSULIN.slice(0, 40) } },
    ],
    'antigenicity': () => [
      { tool: 'molbio_antigenicity', args: { sequence: V28_INSULIN } },
    ],
    'feature-export': () => [
      {
        tool: 'molbio_feature_export',
        args: {
          sequence: 'ACGTACGTAC',
          features: [{ type: 'CDS', start: 2, end: 6, strand: 1, label: 'gene1' }],
          format: 'gff3',
        },
      },
    ],
    'sequence-edit': () => [
      { tool: 'molbio_sequence_edit', args: { sequence: 'AACCGGTT', operation: 'rotate', position: 3 } },
    ],
    'sanger-assemble': () => [
      { tool: 'molbio_sanger_assemble', args: { reads: V28_ASSEMBLY_READS, min_overlap: 40, trim_quality: 0 } },
    ],
    'editing-outcome': () => [
      {
        tool: 'molbio_editing_outcome',
        args: { reads: V28_EDIT_READS, reference: V28_EDIT_REF, circular: false, cds_start: 1, cds_end: V28_EDIT_REF.length },
      },
    ],

    // v0.29.0: the same picture as a file, through ctx.fs.writeBytes.
    'png-output': () => [
      {
        tool: 'molbio_virtual_gel',
        args: {
          lanes: [{ label: '1', fragments: [3000, 1000] }, { label: '2', fragments: [1500] }],
          ladder: '1kb',
          output_path: at('gel.svg'),
          png_path: at('gel.png'),
          auto_view: false,
        },
      },
    ],

    // network (see NETWORK_TASKS: online-only assertions, `where: "answer"`)
    'literature-search': () => [
      { tool: 'molbio_pubmed_search', args: { query: 'CRISPR base editing', max_results: 5 } },
      { tool: 'molbio_pubmed_abstract', args: { pmids: ['39609418'] } },
    ],
  };

  const build = builders[task.id];
  if (build === undefined) {
    // A task with no `tool` assertions needs no invocation; anything else is an
    // authoring mistake that must fail rather than silently skip verification.
    return task.assertions.some((assertion) => assertion.where === 'tool') ? undefined : [];
  }
  return build();
}

/**
 * Tasks whose `tool` assertions cannot be verified offline.
 *
 * `molbio_pubmed_search` and `molbio_pubmed_abstract` reach the live PubMed
 * API, so what they return is whatever PubMed answers today — there is no
 * recorded value to pin. Their tasks therefore assert ONLY on the model's final
 * answer (structural facts: a PMID appears, a title appears), which is why this
 * module returns no invocations for them and why the offline gate tolerates that
 * specific case while failing every other task that forgets to declare one.
 *
 * The NCBI-API-key path added in 0.22.0 is covered by `test/smoke.mjs` instead:
 * a keyed call is two E-utilities requests (esearch + esummary) whose responses
 * the mock returns, including the invalid-key error. A benchmark must not need a
 * real NCBI key or pin live PubMed data, so this task stays network-only.
 */
export const NETWORK_TASKS = new Set(['literature-search']);
