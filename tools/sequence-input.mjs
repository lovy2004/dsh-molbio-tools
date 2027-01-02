// dsh-molbio-tools/tools/sequence-input.mjs — shared workspace-file sequence input.
//
// Long sequences belong in workspace files, not in a model-generated tool
// argument. This module adds a path sibling to the primary inline input of
// sequence-consuming tools and resolves it before the tool's own executor runs.
// The inline argument stays supported for callers that only have a literal.

import { parseGenBank } from '../genbank.mjs';
import { MolbioInputError } from '../lib.mjs';
import { parseFasta, parseFastq } from '../seqio.mjs';
import { parseSnapGeneBytes } from '../snapgene.mjs';
import { readFileBytes } from './workspace.mjs';
import { RAW_EXECUTE, validateArgsAgainstSchema } from './toolkit.mjs';

/**
 * The primary inline sequence/template field of every tool that gets a matching
 * `*_path` sibling. The registry applies this table after building definitions,
 * so the path key is derived once (`sequence` → `sequence_path`).
 */
const SEQUENCE_FILE_INPUTS = Object.freeze({
  molbio_reverse_complement: { inlineKey: 'sequence' },
  molbio_gc_content: { inlineKey: 'sequence' },
  molbio_translate: { inlineKey: 'sequence' },
  molbio_restriction_sites: { inlineKey: 'sequence' },
  molbio_enzyme_lookup: { inlineKey: 'sequence' },
  molbio_primer_tm: { inlineKey: 'sequence' },
  molbio_duplex_thermo: { inlineKey: 'sequence' },
  molbio_design_primers: { inlineKey: 'template' },
  molbio_design_taqman: { inlineKey: 'sequence' },
  molbio_methylation_check: { inlineKey: 'sequence' },
  molbio_double_digest: { inlineKey: 'sequence' },
  molbio_clone_primers: { inlineKey: 'template' },
  molbio_mutagenesis_primers: { inlineKey: 'template' },
  molbio_silent_site_mutagenesis: { inlineKey: 'sequence' },
  molbio_protein_props: { inlineKey: 'sequence' },
  molbio_protein_charge: { inlineKey: 'sequence' },
  molbio_peptide_digest: { inlineKey: 'sequence' },
  molbio_codon_optimize: { inlineKey: 'sequence' },
  molbio_helical_wheel: { inlineKey: 'sequence' },
  molbio_hydropathy_plot: { inlineKey: 'sequence' },
  molbio_dotplot: { inlineKey: 'sequence' },
  molbio_codon_usage: { inlineKey: 'sequence' },
  molbio_protein_features: { inlineKey: 'sequence' },
  molbio_signal_peptide: { inlineKey: 'sequence' },
  molbio_antigenicity: { inlineKey: 'sequence' },
  molbio_coiled_coil_disorder: { inlineKey: 'sequence' },
  molbio_rna_structure: { inlineKey: 'sequence' },
});

const FASTA_FILE = /\.(fa|fasta|fna|fas|faa|ffn|frn)$/i;
const FASTQ_FILE = /\.(fastq|fq)$/i;
const PLAIN_FILE = /\.(txt|text|seq)$/i;
const GB_FILE = /\.(gb|gbk|genbank)$/i;

const cleanSequence = (value) => String(value).toUpperCase().replace(/[\s\d]+/g, '');

/** Strip FASTA-style comments and whitespace/digits from a plain-text sequence. */
function plainSequence(text, path, label) {
  const body = text.split(/\r?\n/).filter((line) => !/^\s*[;#]/.test(line)).join('');
  const sequence = cleanSequence(body);
  if (sequence === '') throw new MolbioInputError(`${label} file "${path}" contains no residue characters`);
  return sequence;
}

function availableRecords(entries) {
  const shown = entries.slice(0, 5).map((entry, index) => `${index + 1}=${entry.id}`).join(', ');
  return shown + (entries.length > 5 ? ', ...' : '');
}

/** Basename used for extension checks: a directory name may itself contain a dot. */
function baseNameOf(path) {
  return String(path).split(/[\\/]/).pop() ?? '';
}

/**
 * Whether the first meaningful line is a FASTA header. Blank lines and ';'
 * comment lines may precede it (parseFasta accepts both), so testing only
 * `trimStart().startsWith('>')` misclassified commented FASTA as plain text.
 */
function looksLikeFasta(text) {
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith(';')) continue;
    return line.startsWith('>');
  }
  return false;
}

/** Choose one record from FASTA/FASTQ by id or 1-based index. Ambiguity is an error. */
function selectRecord(entries, record, path, label) {
  // An id that names two different records can never be resolved safely, even
  // if the caller selects by index; reject the ambiguity before any lookup.
  const seenIds = new Set();
  const duplicateIds = new Set();
  for (const entry of entries) {
    if (seenIds.has(entry.id)) duplicateIds.add(entry.id);
    seenIds.add(entry.id);
  }
  if (duplicateIds.size > 0) {
    throw new MolbioInputError(`${label} file "${path}" has duplicate record id(s): ${[...duplicateIds].join(', ')}; rename them so one id cannot mean two records`);
  }
  if (record === undefined || record === null || record === '') {
    if (entries.length === 1) return entries[0];
    throw new MolbioInputError(`${label} file "${path}" holds ${entries.length} records (${availableRecords(entries)}); pass record as an id or 1-based index`);
  }
  const wanted = String(record).trim();
  // Resolve the id and the numeric index independently. A purely numeric id
  // used to be treated as an index before any id lookup, so a file whose
  // first record was `>2` returned the SECOND record (whatever it was) for
  // record:"2". Exact ids now win, and if the same string also denotes a
  // different record by position the request is ambiguous and must fail.
  const exact = entries.find((entry) => entry.id === wanted);
  const numeric = /^\d+$/.test(wanted);
  const index = numeric ? Number(wanted) : undefined;
  const byIndex = numeric && index >= 1 && index <= entries.length ? entries[index - 1] : undefined;
  const ambiguity = (byId) => new MolbioInputError(`${label} file "${path}": record "${wanted}" is ambiguous — it is the id of record "${byId.id}" but 1-based index ${index} is record "${byIndex.id}"; rename the ids or pass a unique id`);
  if (exact !== undefined && byIndex !== undefined && exact !== byIndex) throw ambiguity(exact);
  if (exact !== undefined) return exact;
  const lower = wanted.toLowerCase();
  const caseInsensitive = entries.filter((entry) => entry.id.toLowerCase() === lower);
  if (caseInsensitive.length > 1) {
    throw new MolbioInputError(`${label} file "${path}": record "${wanted}" is ambiguous — ids differing only by case match several records (${caseInsensitive.map((entry) => entry.id).join(', ')}); rename them`);
  }
  const byId = caseInsensitive[0];
  if (byId !== undefined && byIndex !== undefined && byId !== byIndex) throw ambiguity(byId);
  if (byId !== undefined) return byId;
  if (numeric) {
    if (byIndex !== undefined) return byIndex;
    if (entries.length === 1) {
      throw new MolbioInputError(`${label} file "${path}" holds only record "${entries[0].id}"; record "${wanted}" was not found`);
    }
    throw new MolbioInputError(`${label} file "${path}" has no record ${index}; valid 1-based indexes are 1-${entries.length}`);
  }
  if (entries.length === 1) {
    throw new MolbioInputError(`${label} file "${path}" holds only record "${entries[0].id}"; record "${wanted}" was not found`);
  }
  throw new MolbioInputError(`${label} file "${path}" has no record id "${wanted}"; available: ${availableRecords(entries)}`);
}

/** A single-record format accepts only an omitted record or its id / index 1. */
function singleRecord(record, name, path, label) {
  if (record === undefined || record === null || record === '') return;
  const wanted = String(record).trim();
  if (wanted !== '1' && wanted.toLowerCase() !== String(name).toLowerCase()) {
    throw new MolbioInputError(`${label} file "${path}" holds one record ("${name}"); record "${wanted}" was not found`);
  }
}

/**
 * Read every sequence record from a workspace file, detecting the format by
 * extension and content. This is the single file-reading entry for generic
 * sequence tools; `.dna`/GenBank/SnapGene keep their metadata, FASTA/FASTQ
 * keep every record, and plain text becomes one sequence record.
 *
 * @param {object} ctx plugin context carrying `fs` and `sandboxPolicy`.
 * @param {object} exec tool execution input used for the session sandbox root.
 * @param {string} path absolute or workspace-relative input path.
 * @param {{ label?: string }} [options]
 */
async function loadSequenceRecords(ctx, exec, path, options = {}) {
  const label = options.label ?? 'sequence';
  const bytes = await readFileBytes(ctx, exec, path);
  const raw = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
  const lower = String(path).toLowerCase();
  // Extension checks use the basename: a dotted directory name is not an
  // extension, and a file named 'plainseq' inside 'dir.with.dot/' is still
  // a plain-text sequence file.
  const baseName = baseNameOf(lower);
  const trimmed = raw.trimStart();

  if (baseName.endsWith('.dna')) {
    const parsed = parseSnapGeneBytes(bytes);
    return {
      format: 'snapgene',
      name: parsed.name,
      circular: parsed.topology !== 'linear',
      features: parsed.features,
      records: [{ id: parsed.name, sequence: parsed.sequence, features: parsed.features }],
    };
  }
  if (GB_FILE.test(baseName) || /^LOCUS\s/.test(trimmed)) {
    const parsed = parseGenBank(raw);
    return {
      format: 'genbank',
      name: parsed.name,
      circular: parsed.topology !== 'linear',
      features: parsed.features,
      records: [{ id: parsed.name, sequence: parsed.sequence, features: parsed.features }],
    };
  }
  // The extension is authoritative for FASTA; without one, skip leading blank
  // and ';' comment lines before looking for the first header.
  if (FASTA_FILE.test(baseName) || looksLikeFasta(raw)) {
    return { format: 'fasta', records: parseFasta(raw) };
  }
  if (FASTQ_FILE.test(baseName) || (trimmed.startsWith('@') && raw.includes('\n+'))) {
    return { format: 'fastq', records: parseFastq(raw) };
  }
  const knownText = !baseName.includes('.') || PLAIN_FILE.test(baseName) || FASTA_FILE.test(baseName);
  if (!knownText) {
    throw new MolbioInputError(`${label} file "${path}" has an unsupported extension; use .fa/.fasta/.fna/.faa/.txt/.seq/.gb/.gbk/.dna/.fastq`);
  }
  return { format: 'text', records: [{ id: path, sequence: plainSequence(raw, path, label) }] };
}

/**
 * Read one sequence from a workspace file and choose its record explicitly.
 * Multi-record FASTA/FASTQ files require `record`; single-record formats accept
 * only an omitted record or the matching id / index 1.
 *
 * @param {object} ctx plugin context carrying `fs` and `sandboxPolicy`.
 * @param {object} exec tool execution input used for the session sandbox root.
 * @param {string} path absolute or workspace-relative input path.
 * @param {{ record?: string|number, label?: string }} [options]
 */
async function loadSequenceFromPath(ctx, exec, path, options = {}) {
  const label = options.label ?? 'sequence';
  const record = options.record;
  const loaded = await loadSequenceRecords(ctx, exec, path, { label });
  if (loaded.format === 'snapgene' || loaded.format === 'genbank') {
    singleRecord(record, loaded.name, path, label);
    return {
      sequence: loaded.records[0].sequence,
      name: loaded.name,
      format: loaded.format,
      circular: loaded.circular,
      features: loaded.features,
    };
  }
  const chosen = selectRecord(loaded.records, record, path, label);
  return { sequence: chosen.sequence, name: chosen.id, format: loaded.format, record: chosen.id };
}


/** Resolve one primary sequence input (inline or path) into the inline key. */
async function resolveSequenceInput(ctx, exec, args, spec, inlineRequired) {
  const inlineKey = spec.inlineKey;
  const pathKey = spec.pathKey;
  const inline = args[inlineKey];
  const path = args[pathKey];
  // An explicitly supplied inline value, even an empty string, goes through the
  // tool's own validator so its domain-specific error is preserved. Only a
  // genuinely absent inline key falls through to the missing-input error.
  const hasInline = inline !== undefined && inline !== null;
  const hasPath = typeof path === 'string' && path.trim() !== '';
  if (hasInline && hasPath) throw new MolbioInputError(`provide either ${inlineKey} or ${pathKey}, not both`);
  if (!hasInline && !hasPath) {
    if (!inlineRequired) return args;
    throw new MolbioInputError(`provide either ${inlineKey} (inline) or ${pathKey} (a workspace sequence file)`);
  }
  if (hasPath) {
    const loaded = await loadSequenceFromPath(ctx, exec, path, { record: args[spec.recordKey], label: inlineKey === 'template' ? 'template' : 'sequence' });
    return { ...args, [inlineKey]: loaded.sequence };
  }
  return args;
}

function patchParameters(original, spec) {
  const properties = { ...(original.properties ?? {}) };
  const inline = properties[spec.inlineKey];
  if (properties[spec.pathKey] === undefined) {
    properties[spec.pathKey] = {
      type: 'string',
      description: `Workspace sequence file (.fa/.gb/.gbk/.dna/.txt); replaces ${spec.inlineKey}.`,
    };
  }
  if (properties.record === undefined) {
    properties.record = {
      type: 'string',
      description: 'Record id or 1-based index for multi-record files.',
    };
  }
  return {
    ...original,
    properties,
    required: (original.required ?? []).filter((key) => key !== spec.inlineKey),
  };
}

/**
 * Wrap a tool definition with workspace-file alternatives for its primary
 * sequence/template input. The wrapper validates the patched schema, resolves
 * the path into the inline key, and then runs the original executor.
 */
function withSequenceFileInput(ctx, definition, inputSpec) {
  if (typeof definition[RAW_EXECUTE] !== 'function') {
    throw new TypeError(`sequence-input: ${definition.name} was not built with define()`);
  }
  const spec = { inlineKey: inputSpec.inlineKey, pathKey: inputSpec.pathKey ?? `${inputSpec.inlineKey}_path`, recordKey: inputSpec.recordKey ?? 'record' };
  const parameters = patchParameters(definition.parameters, spec);
  return {
    ...definition,
    parameters,
    async execute(args, exec) {
      validateArgsAgainstSchema(parameters, args);
      const prepared = await resolveSequenceInput(ctx, exec, args, spec, (definition.parameters.required ?? []).includes(spec.inlineKey));
      validateArgsAgainstSchema(parameters, prepared);
      return definition[RAW_EXECUTE](prepared, exec);
    },
  };
}

export { SEQUENCE_FILE_INPUTS, loadSequenceRecords, loadSequenceFromPath, resolveSequenceInput, withSequenceFileInput };
