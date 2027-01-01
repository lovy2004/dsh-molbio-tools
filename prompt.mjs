// dsh-molbio-tools/prompt.mjs — the global molbio prompt section (Hard rules and Conventions).

// ── prompt guidance ─────────────────────────────────────────────────────────
//
// Routing and cross-tool rules ONLY. What a tool does, what its arguments mean
// and which model or table it uses live in that tool's own description, so each
// rule belongs in exactly one place. test/prompt.mjs enforces the split: it
// fails on a registered tool this list never names, on a release marker such as
// "(v19)", on a span copied from a tool description, on an over-long line, and
// on a section over its character budget.

// Hard rules and Conventions are one named block shared verbatim by every
// arm. The grouped and on-demand sections include this block directly; they
// must never derive it by slicing PROMPT_SECTION at an indexOf sentinel. A
// renamed or missing heading used to make indexOf return -1, so slice(-1)
// silently kept a single character and dropped both headings from the
// shipped section while every existing prompt check still passed.
const RULES_AND_CONVENTIONS = [
  '## Hard rules',
  '1. Coordinates, feature positions and insert orientation come from tool output. Never re-derive them by reasoning, and never rebuild a feature list by hand.',
  '2. Call a tool once with all the input it takes — every read, every allele, every row. Do not re-call it per record, and do not recompute what it already returned with another tool, a script or a shell command.',
  '3. Files a tool writes (SVG, PNG, CSV, FASTA, GenBank) are reported by path — but a path is not the answer: state the numbers the tool computed (sizes, counts, quality, verdict) in the reply too. Do not reproduce file content; when one run writes several, pass auto_view: false and list the paths.',
  '4. Image tools auto-open their SVG (auto_viewed reports it); tell the user it opened. png_path writes a PNG for read_image; attach_image shows it to you. Never claim to have seen a picture unless one of those delivered it.',
  '5. Estimates stay labelled as estimates: Tm (SantaLucia-1998 nearest-neighbour), pI, A280, GRAVY, and every heuristic ranking (guide score, antigenicity, signal peptide, hydropathy peaks). Never present them as SignalP/TMHMM/BepiPred/BLAST/TIDE output.',
  '6. Positions are 1-based inclusive unless the tool or format says otherwise: GFF3 is 1-based inclusive, BED is 0-based half-open, and molbio_feature_export reports which one it wrote.',
  '7. A MolbioInputError that names an argument: fix that argument and retry. One that says a service or network failed is not an argument problem — retry the same call later, never recompute the biology by hand.',
  '8. Skip a tool call for a conceptual or literature-only question: these tools compute on real input, they are not needed to explain a method.',
  '',
  '## Conventions',
  '- Pass *_path for workspace sequence files instead of retyping; multi-FASTA needs record.',
  '- When the numbers are already in a file, pass data_path with columns naming the roles. Do not retype a column into a call.',
  '- The reading library, protocols and experiments persist in papers.json, protocols.json and experiments.json in the workspace; every other tool is a pure computation.',
  '- Literature tools need the network: molbio_pubmed_search uses E-utilities when it has an NCBI key (api_key, credential store or environment) and otherwise falls back to the harness search.',
  '- Report numbers at the precision the tool returns, with units, and say which model produced them when it matters.',
].join('\n');


const PROMPT_SECTION = [
  'Molecular-biology tools (dsh-molbio-tools) are available with the molbio_* prefix. Route by the question being asked: each tool description carries its arguments, its model and its limits, so read it before filling parameters.',
  '',
  '## Route by question',
  '- sequence basics — reverse complement, GC, translation and ORFs, where enzymes cut: molbio_reverse_complement, molbio_gc_content, molbio_translate, molbio_restriction_sites.',
  '- enzymes — catalog entry and cut geometry, Dam/Dcm blocking, two-enzyme plans: molbio_enzyme_lookup, molbio_methylation_check, molbio_double_digest.',
  '- primers — automatic pair design, a qPCR pair across an exon junction, Tm, red-flag screen: molbio_design_primers, molbio_design_intron_primers, molbio_primer_tm, molbio_primer_check.',
  '- probe assays and multiplexing — hydrolysis probe with an ordering CSV, several pairs in one tube: molbio_design_taqman, molbio_multiplex_check.',
  '- thermodynamics of one exact duplex: molbio_duplex_thermo.',
  '- qPCR numbers and bench math — Ct to fold change, standard curve, fluorescence curves/melt peaks/plate setup, dilutions and molarity: molbio_qpcr_analysis, molbio_qpcr_efficiency, molbio_qpcr_curve, molbio_lab_math.',
  '- plasmids — open a GenBank text or a SnapGene .dna file, draw and annotate the map: molbio_parse_genbank, molbio_parse_snapgene, molbio_plasmid_map_file, molbio_plasmid_map.',
  '- cloning — unique cutters, restriction or Gibson simulation, Golden Gate, tails on primers: molbio_unique_cutters, molbio_clone_simulate, molbio_golden_gate, molbio_clone_primers.',
  '- mutagenesis — QuickChange-style primers, add or drop a site without changing the protein: molbio_mutagenesis_primers, molbio_silent_site_mutagenesis.',
  '- sequencing — verify a trace against the reference, assemble reads into a contig, classify editing outcomes: molbio_verify_sanger, molbio_sanger_assemble, molbio_editing_outcome.',
  '- proteins — properties and charge curve, peptide digest, codon optimisation, wheel, hydropathy: molbio_protein_props, molbio_protein_charge, molbio_peptide_digest, molbio_codon_optimize, molbio_helical_wheel, molbio_hydropathy_plot.',
  '- protein annotation — PTM motifs and low-complexity regions, signal peptide, antigenicity: molbio_protein_features, molbio_signal_peptide, molbio_antigenicity.',
  '- figures — experiment-data charts, expected gel: molbio_plot, molbio_virtual_gel.',
  '- alignments — pairwise, multiple, conservation, consensus and column trimming, logo, dotplot: molbio_align, molbio_msa_align, molbio_conservation, molbio_alignment_postprocess, molbio_sequence_logo, molbio_dotplot.',
  '- CRISPR guide candidates with off-target search: molbio_grna_design.',
  '- files — FASTA/FASTQ stats and conversion, read QC, trimming, vector/adapter screen: molbio_fasta_fastq, molbio_fastq_qc, molbio_fastq_trim, molbio_contamination_screen.',
  '- batch and formats — one table for a whole directory, region extraction, feature export (GFF3/BED/CSV), sequence surgery: molbio_batch_analyze, molbio_extract_region, molbio_feature_export, molbio_sequence_edit.',
  '- predictions over a sequence — in-silico PCR and expected bands, composition and CpG islands, phylogeny, codon usage: molbio_pcr_simulate, molbio_gc_composition, molbio_phylogenetic_tree, molbio_codon_usage.',
  '- literature and records — search, abstracts, BibTeX, reading library, protocols, experiment log: molbio_pubmed_search, molbio_pubmed_abstract, molbio_paper_export_bibtex, molbio_paper_add, molbio_paper_list, molbio_paper_update, molbio_paper_remove, molbio_protocol_add, molbio_protocol_list, molbio_protocol_update, molbio_experiment_log, molbio_experiment_list.',
  '',
  RULES_AND_CONVENTIONS,
].join('\n');


/**
 * Arm-B / grouped-guidance global section: the same domain-independent material
 * without the Route block (the Route text lives on each toolbox's guidance), and
 * without any loader sentence (arm B is eager: all 73 tools are visible).
 */
const GROUPED_PROMPT_SECTION = [
  'Molecular-biology tools (dsh-molbio-tools) are available with the molbio_* prefix. Each tool description carries its arguments, its model and its limits, so read it before filling parameters.',
  '',
  RULES_AND_CONVENTIONS,
].join('\n');

/**
 * The on-demand global section: grouped guidance plus the loader catalog sentence.
 */
const ON_DEMAND_PROMPT_SECTION = [
  'Molecular-biology tools (dsh-molbio-tools) are available with the molbio_* prefix. Each tool description carries its arguments, its model and its limits, so read it before filling parameters. The molbio_toolbox catalog lists the toolboxes whose tools are not currently visible: load a toolbox when the tool you need is not in your tool list.',
  '',
  RULES_AND_CONVENTIONS,
].join('\n');

export { PROMPT_SECTION, ON_DEMAND_PROMPT_SECTION, GROUPED_PROMPT_SECTION };
