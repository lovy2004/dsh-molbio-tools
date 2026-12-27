// dsh-molbio-tools/tools/vector.mjs — shared vector-file resolution.

import { normalizeSequence, MolbioInputError } from '../lib.mjs';
import { loadSequenceFromPath } from './sequence-input.mjs';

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
  const loaded = await loadSequenceFromPath(ctx, exec, path, { record: args.record, label: 'vector' });
  return {
    sequence: loaded.sequence,
    features: loaded.features ?? [],
    name: loaded.name ?? 'reference',
    circular: loaded.circular ?? true,
  };
}

export { resolveVector };
