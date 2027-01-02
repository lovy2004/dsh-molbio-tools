// dsh-molbio-tools/benchmark/sequence-fixtures.mjs — shared long-sequence workspace files.
//
// The model runner (run.mjs) and the offline grader (verifications.mjs) must
// seed the exact same files. Keeping the FASTA text in one module makes that
// identity structural instead of a comment that can drift.

import { FIXTURES, TRANSLATE_TEMPLATE, MSA_SEQUENCES, PHYLO_SEQUENCES, PHYLO_IDS, V28_ASSEMBLY_READS, fastaText, v28EditReadsFasta } from './sequences.mjs';

/** A 76-nt RNA whose Nussinov fold has two hairpins (roadmap #24). */
export const RNA_STRUCTURE_SEQUENCE = 'GCGGAUUUAGCUCAGUUGGGAGAGCGCCAGACUGAAGAUCUGGAGGUCCUGUGUUCGAUCCACAGAAUUCGCACCA';

export const SEQUENCE_FILE_FIXTURES = Object.freeze({
  'translate-orf': Object.freeze({ 'orf.fa': fastaText([{ id: 'template', sequence: TRANSLATE_TEMPLATE }]) }),
  dotplot: Object.freeze({ 'sequence.fa': fastaText([{ id: 'sequence', sequence: FIXTURES.DOTPLOT_SEQUENCE }]) }),
  'msa-align': Object.freeze({ 'seqs.fa': fastaText(MSA_SEQUENCES.map((sequence, index) => ({ id: `seq${index + 1}`, sequence }))) }),
  phylogeny: Object.freeze({ 'phylo.fa': fastaText(PHYLO_SEQUENCES.map((sequence, index) => ({ id: PHYLO_IDS[index], sequence }))) }),
  'sanger-assemble': Object.freeze({ 'reads.fa': fastaText(V28_ASSEMBLY_READS) }),
  'editing-outcome': Object.freeze({ 'reads.fa': v28EditReadsFasta() }),
  'rna-structure': Object.freeze({ 'rna.fa': fastaText([{ id: 'rna', sequence: RNA_STRUCTURE_SEQUENCE }]) }),
});

/** The shared sequence files seeded for one task id. */
export function sequenceFilesFor(taskId) {
  return SEQUENCE_FILE_FIXTURES[taskId] ?? {};
}
