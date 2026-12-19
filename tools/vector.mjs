// dsh-molbio-tools/tools/vector.mjs — shared vector-file resolution.

import { parseGenBank } from '../genbank.mjs';
import { normalizeSequence, MolbioInputError } from '../lib.mjs';
import { parseSnapGeneBytes } from '../snapgene.mjs';
import { readFileBytes } from './workspace.mjs';

/** Resolve a vector from either a raw sequence or a .dna/.gb file. */
async function resolveVector(ctx, exec, args, pathKey = 'vector_path') {
  // Different tools name the inline sequence differently (vector, sequence,
  // reference). resolveVector used to look only at `args.vector`, while
  // molbio_extract_region advertises `sequence` and molbio_verify_sanger
  // advertises `reference` — so the documented argument was silently ignored
  // and the tool answered "provide either vector or vector_path". The benchmark
  // found it as an argument failure; accept every declared alias here.
  const inline = args.vector ?? args.sequence ?? args.reference;
  if (inline !== undefined && inline !== null && inline !== '') {
    const sequence = normalizeSequence(inline, 'sequence');
    const inlineName = args.vector !== undefined ? 'vector' : args.sequence !== undefined ? 'sequence' : 'reference';
    return { sequence, features: [], name: inlineName, circular: true };
  }
  const path = args[pathKey];
  if (path === undefined || path === '') throw new MolbioInputError('provide an inline sequence (vector/sequence/reference) or ' + pathKey + ' (a .dna/.gb/.fa file)');
  const bytes = await readFileBytes(ctx, exec, path);
  const lower = path.toLowerCase();
  if (lower.endsWith('.dna')) {
    const parsed = parseSnapGeneBytes(bytes);
    return { sequence: parsed.sequence, features: parsed.features, name: parsed.name, circular: parsed.topology !== 'linear' };
  }
  if (lower.endsWith('.gb') || lower.endsWith('.gbk') || lower.endsWith('.genbank')) {
    const parsed = parseGenBank(new TextDecoder().decode(bytes));
    return { sequence: parsed.sequence, features: parsed.features, name: parsed.name, circular: parsed.topology !== 'linear' };
  }
  if (lower.endsWith('.fa') || lower.endsWith('.fasta') || lower.endsWith('.txt')) {
    const text = new TextDecoder().decode(bytes);
    const sequence = normalizeSequence(text.replace(/^>.*$/gm, ''), 'reference');
    return { sequence, features: [], name: 'reference', circular: true };
  }
  throw new MolbioInputError('unsupported vector file type; expected .dna / .gb / .gbk / .fa');
}

export { resolveVector };
