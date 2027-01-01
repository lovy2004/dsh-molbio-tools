/**
 * dsh-molbio-tools/records.mjs
 *
 * Lightweight protocol library and experiment log: JSON files in the session
 * workspace (protocols.json / experiments.json), read and written through the
 * harness fs service under the standing sandbox policy — same pattern as the
 * paper library.
 */

import { MolbioInputError } from './lib.mjs';
import { workspaceFilePath, writeWorkspaceFile, attachLibraryMeta, LIBRARY_VERSION, LIBRARY_EXISTS, isStaleVersionError } from './papers.mjs';

const MAX_RECORD_FILE_BYTES = 10 * 1024 * 1024;


/** Load a JSON record file; a missing file is an empty collection. */
const RECORD_FIELDS = {
  protocols: {
    required: ['id', 'name', 'created_at'],
    strings: ['category', 'source_paper_id'],
    arrays: ['steps'],
    objects: ['parameters'],
  },
  experiments: {
    required: ['id', 'title', 'date', 'logged_at'],
    strings: ['protocol_id', 'notes', 'results'],
    arrays: ['paper_ids'],
    objects: [],
  },
};

/** Reject a hand-edited record whose field types would fail later with a raw TypeError. */
function validateRecordEntry(entry, index, key) {
  const spec = RECORD_FIELDS[key];
  if (spec === undefined) return;
  const at = `${key} entry ${index + 1}`;
  for (const field of spec.required) {
    if (typeof entry[field] !== 'string' || entry[field].trim() === '') throw new Error(`${at}: "${field}" must be a non-empty string`);
  }
  for (const field of spec.strings) {
    if (entry[field] !== undefined && typeof entry[field] !== 'string') throw new Error(`${at}: "${field}" must be a string`);
  }
  for (const field of spec.arrays) {
    if (entry[field] !== undefined && (!Array.isArray(entry[field]) || entry[field].some((item) => typeof item !== 'string'))) {
      throw new Error(`${at}: "${field}" must be an array of strings`);
    }
  }
  for (const field of spec.objects) {
    if (entry[field] !== undefined && (typeof entry[field] !== 'object' || entry[field] === null || Array.isArray(entry[field]))) {
      throw new Error(`${at}: "${field}" must be an object`);
    }
  }
  const allowed = new Set([...spec.required, ...spec.strings, ...spec.arrays, ...spec.objects]);
  for (const field of Object.keys(entry)) {
    if (!allowed.has(field)) throw new Error(`${at}: unknown field ${JSON.stringify(field)}`);
  }
}

export async function loadRecords(fs, path, key, signal) {
  let raw;
  let version;
  try {
    const target = await fs.resolve(path, { signal });
    const info = await fs.stat(target, signal);
    if (info === undefined) return attachLibraryMeta({ [key]: [] }, false, undefined);
    if (typeof info.size === 'number' && info.size > MAX_RECORD_FILE_BYTES) {
      throw new Error(`the file is ${info.size} bytes; record libraries are limited to ${MAX_RECORD_FILE_BYTES} bytes`);
    }
    version = info.version;
    raw = await fs.readText(target, signal);
  } catch (error) {
    throw new MolbioInputError(`could not read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || !Array.isArray(parsed[key])) {
      throw new Error(`expected an object with a "${key}" array`);
    }
    parsed[key].forEach((record, index) => {
      if (typeof record !== 'object' || record === null || Array.isArray(record)) throw new Error(`entry ${index + 1} in "${key}" must be an object`);
      validateRecordEntry(record, index, key);
    });
    return attachLibraryMeta(parsed, true, version);
  } catch (error) {
    throw new MolbioInputError(`${path} is not a valid record file: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Write a JSON record file atomically with the standing policy. */
export async function saveRecords(fs, path, data, sandboxPolicy, signal) {
  const version = data?.[LIBRARY_VERSION];
  const exists = data?.[LIBRARY_EXISTS];
  const expected = exists === true && version !== undefined
    ? { kind: 'replaceIfVersion', version }
    : exists === false ? { kind: 'createIfAbsent' } : undefined;
  try {
    await writeWorkspaceFile(fs, path, JSON.stringify(data, null, 2) + '\n', sandboxPolicy, expected, signal);
  } catch (error) {
    if (isStaleVersionError(error)) {
      throw new MolbioInputError(`the record file at ${path} changed while it was being updated by another session or editor; retry so that change is not overwritten`);
    }
    throw error;
  }
}

/** Resolve the record file path (absolute stays, relative joins the workspace). */
export function recordPath(args, exec, workspaceRoot, defaultFile) {
  return workspaceFilePath(args.file ?? defaultFile, exec, workspaceRoot);
}

function nextId(records) {
  let n = records.length + 1;
  while (records.some((record) => record.id === `rec${n}`)) n++;
  return `rec${n}`;
}

/** Add one protocol. */
export function addProtocol(records, entry) {
  if (typeof entry !== 'object' || entry === null || typeof entry.name !== 'string' || entry.name.trim() === '') {
    throw new MolbioInputError('each protocol needs a non-empty "name"');
  }
  if (records.some((record) => typeof record?.name === 'string' && record.name.trim().toLowerCase() === entry.name.trim().toLowerCase())) {
    throw new MolbioInputError(`a protocol named ${JSON.stringify(entry.name)} already exists`);
  }
  const protocol = {
    id: nextId(records),
    name: entry.name.trim(),
    created_at: new Date().toISOString().slice(0, 10),
  };
  if (typeof entry.category === 'string' && entry.category.trim() !== '') protocol.category = entry.category.trim();
  if (Array.isArray(entry.steps)) {
    protocol.steps = entry.steps.filter((step) => typeof step === 'string').map((step) => step.trim()).filter((step) => step !== '');
  }
  if (typeof entry.parameters === 'object' && entry.parameters !== null && !Array.isArray(entry.parameters)) {
    protocol.parameters = entry.parameters;
  }
  if (typeof entry.source_paper_id === 'string' && entry.source_paper_id.trim() !== '') protocol.source_paper_id = entry.source_paper_id.trim();
  records.push(protocol);
  return protocol;
}

/** Update one protocol by id. */
export function updateProtocol(records, id, changes) {
  const protocol = records.find((record) => record.id === id);
  if (protocol === undefined) return undefined;
  if (typeof changes.name === 'string' && changes.name.trim() !== '') {
    const nextName = changes.name.trim();
    // addProtocol enforces unique names; update must too, or a rename can
    // create a duplicate the next add refuses to explain.
    if (records.some((record) => record !== protocol
      && typeof record?.name === 'string'
      && record.name.trim().toLowerCase() === nextName.toLowerCase())) {
      throw new MolbioInputError(`a protocol named ${JSON.stringify(nextName)} already exists`);
    }
    protocol.name = nextName;
  }
  if (typeof changes.category === 'string' && changes.category.trim() !== '') protocol.category = changes.category.trim();
  if (Array.isArray(changes.steps)) {
    protocol.steps = changes.steps.filter((step) => typeof step === 'string').map((step) => step.trim()).filter((step) => step !== '');
  }
  if (typeof changes.parameters === 'object' && changes.parameters !== null && !Array.isArray(changes.parameters)) {
    protocol.parameters = changes.parameters;
  }
  if (typeof changes.source_paper_id === 'string' && changes.source_paper_id.trim() !== '') protocol.source_paper_id = changes.source_paper_id.trim();
  return protocol;
}

/** Append one experiment log entry. */
export function addExperiment(records, entry) {
  if (typeof entry !== 'object' || entry === null || typeof entry.title !== 'string' || entry.title.trim() === '') {
    throw new MolbioInputError('each experiment needs a non-empty "title"');
  }
  const experiment = {
    id: nextId(records),
    title: entry.title.trim(),
    date: typeof entry.date === 'string' && entry.date.trim() !== '' ? entry.date.trim() : new Date().toISOString().slice(0, 10),
    logged_at: new Date().toISOString(),
  };
  for (const key of ['protocol_id', 'notes', 'results']) {
    if (typeof entry[key] === 'string' && entry[key].trim() !== '') experiment[key] = entry[key].trim();
  }
  if (Array.isArray(entry.paper_ids)) {
    experiment.paper_ids = entry.paper_ids.filter((id) => typeof id === 'string').map((id) => id.trim()).filter((id) => id !== '');
  }
  records.push(experiment);
  return experiment;
}
