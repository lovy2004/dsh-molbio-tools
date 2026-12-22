// dsh-molbio-tools/tools/toolboxes.mjs — toolbox metadata, the starter set and Config.
//
// This file is data + pure helpers only. It imports nothing, so both the host
// runtime and the tests can read the catalog without booting a composition.

/** The 14 tools visible from the start in on-demand mode (benchmark core tier). */
export const STARTER_TOOL_NAMES = Object.freeze([
  'molbio_align',
  'molbio_design_primers',
  'molbio_double_digest',
  'molbio_enzyme_lookup',
  'molbio_fastq_qc',
  'molbio_gc_composition',
  'molbio_gc_content',
  'molbio_lab_math',
  'molbio_methylation_check',
  'molbio_qpcr_analysis',
  'molbio_reverse_complement',
  'molbio_translate',
  'molbio_unique_cutters',
  'molbio_verify_sanger',
]);

/**
 * One definition per toolbox. `id` equals the domain module name; `guidance` is
 * the old Route-by-question text for that domain, moved out of the always-on
 * prompt section. The member list is derived from the ordered registry, not
 * repeated here (one tool belongs to exactly one toolbox).
 */
export const TOOLBOXES = Object.freeze([
  Object.freeze({
    id: 'sequence',
    title: 'Sequence analysis and restriction',
    summary: 'Sequence basics, restriction enzymes, methylation blocking, double digests, dotplot, contamination screening, feature export and sequence edit.',
    guidance: [
      '- sequence basics — reverse complement, GC, translation and ORFs, where enzymes cut: molbio_reverse_complement, molbio_gc_content, molbio_translate, molbio_restriction_sites.',
      '- enzymes — catalog entry and cut geometry, Dam/Dcm blocking, two-enzyme plans: molbio_enzyme_lookup, molbio_methylation_check, molbio_double_digest.',
      '- dotplot — exact k-mer self dotplot: molbio_dotplot.',
      '- contamination screening — vector/adapter signatures: molbio_contamination_screen.',
      '- formats and sequence edits — feature export (GFF3/BED/CSV), sequence surgery: molbio_feature_export, molbio_sequence_edit.',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'primers',
    title: 'Primers, probes and multiplexing',
    summary: 'Pair design, cross-intron qPCR primers, Tm and primer checks, duplex thermodynamics, TaqMan probes and multiplex compatibility.',
    guidance: [
      '- primers — automatic pair design, a qPCR pair across an exon junction, Tm, red-flag screen: molbio_design_primers, molbio_design_intron_primers, molbio_primer_tm, molbio_primer_check.',
      '- probe assays and multiplexing — hydrolysis probe with an ordering CSV, several pairs in one tube: molbio_design_taqman, molbio_multiplex_check.',
      '- thermodynamics of one exact duplex: molbio_duplex_thermo.',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'plasmids',
    title: 'Plasmid files and maps',
    summary: 'Parse GenBank or SnapGene files and render annotated plasmid maps.',
    guidance: [
      '- plasmids — open a GenBank text or a SnapGene .dna file, draw and annotate the map: molbio_parse_genbank, molbio_parse_snapgene, molbio_plasmid_map_file, molbio_plasmid_map.',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'cloning',
    title: 'Cloning and mutagenesis',
    summary: 'Unique cutters, restriction/Gibson/Golden Gate simulation, cloning and mutagenesis primers, silent-site edits and region extraction.',
    guidance: [
      '- cloning — unique cutters, restriction or Gibson simulation, Golden Gate, tails on primers: molbio_unique_cutters, molbio_clone_simulate, molbio_golden_gate, molbio_clone_primers.',
      '- mutagenesis — QuickChange-style primers, add or drop a site without changing the protein: molbio_mutagenesis_primers, molbio_silent_site_mutagenesis.',
      '- region extraction — pull a feature or span out of a plasmid: molbio_extract_region.',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'sequencing',
    title: 'Sequencing, qPCR and figures',
    summary: 'Sanger verification, read assembly, editing outcomes, qPCR analysis/efficiency/curves, lab math, plots and virtual gels.',
    guidance: [
      '- qPCR numbers and bench math — Ct to fold change, standard curve, fluorescence curves/melt peaks/plate setup, dilutions and molarity: molbio_qpcr_analysis, molbio_qpcr_efficiency, molbio_qpcr_curve, molbio_lab_math.',
      '- sequencing — verify a trace against the reference, assemble reads into a contig, classify editing outcomes: molbio_verify_sanger, molbio_sanger_assemble, molbio_editing_outcome.',
      '- figures — experiment-data charts, expected gel: molbio_plot, molbio_virtual_gel.',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'protein',
    title: 'Protein analysis',
    summary: 'Protein properties and charge, peptide digest, codon optimization, helical wheel, hydropathy, protein features, signal peptide and antigenicity.',
    guidance: [
      '- proteins — properties and charge curve, peptide digest, codon optimisation, wheel, hydropathy: molbio_protein_props, molbio_protein_charge, molbio_peptide_digest, molbio_codon_optimize, molbio_helical_wheel, molbio_hydropathy_plot.',
      '- protein annotation — PTM motifs and low-complexity regions, signal peptide, antigenicity: molbio_protein_features, molbio_signal_peptide, molbio_antigenicity.',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'alignment',
    title: 'Alignment, conservation and sequence files',
    summary: 'Pairwise and multiple alignment, conservation, alignment post-processing, logos, FASTA/FASTQ access and batch analysis.',
    guidance: [
      '- alignments — pairwise, multiple, conservation, consensus and column trimming, logo: molbio_align, molbio_msa_align, molbio_conservation, molbio_alignment_postprocess, molbio_sequence_logo.',
      '- files — FASTA/FASTQ stats and conversion: molbio_fasta_fastq.',
      '- batch analysis — one table for a whole directory: molbio_batch_analyze.',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'crispr',
    title: 'CRISPR guide design',
    summary: 'Family-aware gRNA candidates with off-target search, ordering CSV and a marked map.',
    guidance: [
      '- CRISPR guide candidates with off-target search: molbio_grna_design.',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'records',
    title: 'Literature and records',
    summary: 'PubMed search and abstracts, BibTeX, reading library, protocols and experiment log.',
    guidance: [
      '- literature and records — search, abstracts, BibTeX, reading library, protocols, experiment log: molbio_pubmed_search, molbio_pubmed_abstract, molbio_paper_export_bibtex, molbio_paper_add, molbio_paper_list, molbio_paper_update, molbio_paper_remove, molbio_protocol_add, molbio_protocol_list, molbio_protocol_update, molbio_experiment_log, molbio_experiment_list.',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'bench',
    title: 'Bench analysis',
    summary: 'Read-level FASTQ QC and trimming, in-silico PCR, GC composition/CpG islands, phylogeny and codon usage.',
    guidance: [
      '- read QC and trimming — read-level FASTQ quality, trimming/filtering: molbio_fastq_qc, molbio_fastq_trim.',
      '- predictions over a sequence — in-silico PCR and expected bands, composition and CpG islands, phylogeny, codon usage: molbio_pcr_simulate, molbio_gc_composition, molbio_phylogenetic_tree, molbio_codon_usage.',
    ].join('\n'),
  }),
]);

/** The one always-visible loader tool name. */
export const TOOLBOX_LOADER_NAME = 'molbio_toolbox';

/**
 * The loader guidance: the catalog the model reads before choosing a toolbox.
 * One line per toolbox: id, title, one-sentence purpose, member count.
 * @param {Map<string, number>} [counts] toolbox id -> tool count
 * @returns {string}
 */
export function toolboxCatalogText(counts = new Map()) {
  const lines = [
    '## Molbio toolboxes',
    'Only the molbio_* tools listed in your current tool list are visible; every other one stays hidden until it is prefetched or its toolbox is loaded with molbio_toolbox. Loads are cumulative and last for this agent. A loaded toolbox becomes callable from the next model step.',
  ];
  for (const box of TOOLBOXES) {
    const count = counts.get(box.id);
    lines.push(`- ${box.id} — ${box.title}: ${box.summary}${count === undefined ? '' : ` (${count} tools)`}`);
  }
  return lines.join('\n');
}

/** Section names are prefixed by their slot so the order stays stable under MCP_SERVERS. */
export function toolboxGuidanceSection(index, id) {
  return `molbio:${index}:${id}`;
}

/**
 * One guidance object shared by EVERY tool of a toolbox (DSH keeps only the last
 * registration's definition for a shared section; a per-tool closure would
 * diverge). text(visibleNames) stays useful before a group is fully loaded:
 * it keeps the topic lines that mention at least one visible tool and trims
 * those lines' tool list to the visible members only. A hidden tool is never
 * named. When the whole group is visible the original text is returned verbatim.
 * @param {{id:string, guidance:string}} box metadata
 * @param {string[]} memberNames all member tool names
 * @param {number} index slot index (loader is 0)
 */
export function groupGuidance(box, memberNames, index) {
  const members = new Set(memberNames);
  const topics = box.guidance.split('\n').map((line) => ({
    line,
    names: line.match(/molbio_[a-z0-9_]+/g) ?? [],
  }));
  const text = (visibleNames) => {
    const visible = new Set(visibleNames.filter((name) => members.has(name)));
    if (visible.size === 0) return '';
    if (visible.size === members.size) return box.guidance;
    const lines = [];
    for (const topic of topics) {
      if (topic.names.length === 0) continue;
      const shown = topic.names.filter((name) => visible.has(name));
      if (shown.length === 0) continue;
      if (shown.length === topic.names.length) lines.push(topic.line);
      else lines.push(`${topic.line.slice(0, topic.line.indexOf(topic.names[0]))}${shown.join(', ')}.`);
    }
    return lines.join('\n');
  };
  return { section: toolboxGuidanceSection(index, box.id), order: 'MCP_SERVERS', text };
}

// ── Config (standard-schema + callable, like the harness's own zod schemas) ──

const CONFIG_KEYS = new Set(['toolLoading', 'initialToolboxes', 'guidanceMode', 'prefetchMode']);
const TOOLBOX_IDS = new Set(TOOLBOXES.map((box) => box.id));

/**
 * Validate and normalize the plugin config. `eager` is the no-config default so
 * programmatic apply(ctx) behaves exactly as before; the shipped molbio-lab
 * preset sets on-demand + initialToolboxes: [] + prefetchMode: 'tools' since
 * 2026-12-20 (zero-starter concrete-tool prefetch).
 * @param {unknown} value raw row config (undefined when omitted)
 * @returns {{toolLoading: 'eager'|'on-demand', initialToolboxes: string[], guidanceMode: 'legacy'|'grouped', prefetchMode: 'off'|'rule'|'tools'}}
 */
export function validateConfig(value) {
  const config = value === undefined || value === null ? {} : value;
  if (typeof config !== 'object' || Array.isArray(config)) throw new TypeError('molbio config must be an object');
  for (const key of Object.keys(config)) if (!CONFIG_KEYS.has(key)) throw new TypeError(`molbio config: unknown key "${key}" (valid: ${[...CONFIG_KEYS].join(', ')})`);
  const toolLoading = config.toolLoading ?? 'eager';
  if (toolLoading !== 'eager' && toolLoading !== 'on-demand') {
    throw new TypeError('molbio config: toolLoading must be "eager" or "on-demand"');
  }
  const initialToolboxes = config.initialToolboxes ?? ['starter'];
  if (!Array.isArray(initialToolboxes)) throw new TypeError('molbio config: initialToolboxes must be an array of toolbox ids');
  for (const id of initialToolboxes) {
    if (typeof id !== 'string' || (id !== 'starter' && !TOOLBOX_IDS.has(id))) {
      throw new TypeError(`molbio config: initialToolboxes has unknown id ${JSON.stringify(id)} (valid: starter, ${[...TOOLBOX_IDS].join(', ')})`);
    }
  }
  let guidanceMode = config.guidanceMode ?? (toolLoading === 'on-demand' ? 'grouped' : 'legacy');
  if (guidanceMode !== 'legacy' && guidanceMode !== 'grouped') {
    throw new TypeError('molbio config: guidanceMode must be "legacy" or "grouped"');
  }
  if (toolLoading === 'on-demand' && guidanceMode !== 'grouped') {
    throw new TypeError('molbio config: toolLoading "on-demand" always uses grouped guidance; omit guidanceMode or set it to "grouped"');
  }
  const prefetchMode = config.prefetchMode ?? 'off';
  if (prefetchMode !== 'off' && prefetchMode !== 'rule' && prefetchMode !== 'tools') {
    throw new TypeError('molbio config: prefetchMode must be "off", "rule" or "tools"');
  }
  if (prefetchMode !== 'off' && toolLoading !== 'on-demand') {
    throw new TypeError('molbio config: prefetchMode requires toolLoading "on-demand"');
  }
  return { toolLoading, initialToolboxes: [...new Set(initialToolboxes)], guidanceMode, prefetchMode };
}


/** Callable schema (preset-health calls Config(config)) with the standard-schema face. */
export function Config(value) {
  return validateConfig(value);
}
Config['~standard'] = {
  version: 1,
  vendor: 'dsh-molbio-tools',
  validate(value) {
    try {
      return { value: validateConfig(value) };
    } catch (error) {
      return { issues: [{ message: error instanceof Error ? error.message : String(error) }] };
    }
  },
};
