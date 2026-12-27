/**
 * Sequence-input contract tests.
 *
 * Long sequences must be usable from workspace files without being retyped
 * into a tool argument. This file checks the shared resolver + wrapper, the
 * schema coverage that keeps every primary sequence/template input paired with
 * a path alternative, and the benchmark guard that keeps long literals out of
 * task instructions.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createToolEntries } from '../tools/registry.mjs';
import { SEQUENCE_FILE_INPUTS } from '../tools/sequence-input.mjs';
import { SEQUENCE_FILE_FIXTURES } from '../benchmark/sequence-fixtures.mjs';
import { setupFor } from '../benchmark/verifications.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');

const files = new Map();
const put = (path, value) => files.set(path, typeof value === 'string' ? new TextEncoder().encode(value) : value);
put('/work/seq.fa', '>seq1\nACGTACGTAC\n');
put('/work/multi.fa', '>a\nACGT\n>b\nTTTT\n');
put('/work/protein.fa', '>p\nMKTAYIAK\n');
put('/work/plain.txt', '; comment\nacgt 12 acgt\n');
put('/work/pUC118.dna', readFileSync(join(repoRoot, 'test', 'fixtures', 'pUC118.dna')));
put('/work/pUC118.gb', readFileSync(join(repoRoot, 'test', 'fixtures', 'pUC118.gb'), 'utf8'));

const fsStub = {
  async resolve(path) { return path; },
  async readBytes(target) {
    const bytes = files.get(target);
    if (bytes === undefined) throw new Error(`missing fixture ${target}`);
    return bytes;
  },
};
const ctx = {
  get(name) {
    if (name === 'fs') return fsStub;
    if (name === 'sandboxPolicy') return { resolve: () => ({ workspaceRoot: '/work' }) };
    return undefined;
  },
};
const exec = { agent: { session: { header: { cwd: '/work' } } } };
const entries = createToolEntries(ctx);
const definitions = new Map(entries.map(({ definition }) => [definition.name, definition]));

// ── every mapped tool exposes a path sibling and record selection ───────────

for (const [name, spec] of Object.entries(SEQUENCE_FILE_INPUTS)) {
  const definition = definitions.get(name);
  assert.ok(definition !== undefined, `${name} is registered`);
  const pathKey = `${spec.inlineKey}_path`;
  const properties = definition.parameters.properties;
  assert.equal(properties[pathKey]?.type, 'string', `${name} declares ${pathKey}`);
  assert.ok(!(definition.parameters.required ?? []).includes(spec.inlineKey), `${name} no longer requires the inline key when a path exists`);
  assert.equal(properties.record?.type, 'string', `${name} declares record`);
  assert.ok(properties[pathKey].description.includes(spec.inlineKey), `${name} describes ${pathKey} as the file alternative`);
}

// ── schema audit: no primary sequence/template input may lack a file route ──

/** @param {Array<{definition: object}>} toolEntries */
function missingFileAlternatives(toolEntries) {
  const allowed = new Set(['molbio_plasmid_map']); // annotated files go through molbio_plasmid_map_file
  const problems = [];
  for (const { definition } of toolEntries) {
    const properties = definition.parameters?.properties ?? {};
    for (const key of ['sequence', 'template']) {
      if ((definition.parameters?.required ?? []).includes(key) && properties[`${key}_path`] === undefined && !allowed.has(definition.name)) {
        problems.push(`${definition.name}: required ${key} has no ${key}_path`);
      }
    }
  }
  return problems;
}

assert.deepEqual(missingFileAlternatives(entries), [], 'every required sequence/template input has a path alternative or an allowlist entry');
const syntheticMissing = [{ definition: { name: 'synthetic', parameters: { required: ['sequence'], properties: { sequence: { type: 'string' } } } } }];
assert.equal(missingFileAlternatives(syntheticMissing).length, 1, 'the audit catches a tool that loses its path alternative');

// ── resolver and wrapper behavior ───────────────────────────────────────────

const gc = definitions.get('molbio_gc_content');
assert.deepEqual(await gc.execute({ sequence_path: '/work/seq.fa' }, exec), await gc.execute({ sequence: 'ACGTACGTAC' }, exec), 'a one-record FASTA file produces the same result as the inline sequence');
assert.equal((await gc.execute({ sequence_path: '/work/pUC118.dna' }, exec)).length, 3162, 'SnapGene files resolve through their parsed sequence');
assert.equal((await gc.execute({ sequence_path: '/work/pUC118.gb' }, exec)).length, 3162, 'GenBank files resolve through their parsed sequence');
assert.equal((await gc.execute({ sequence_path: '/work/plain.txt' }, exec)).length, 8, 'plain text strips comments, whitespace and digits');
await assert.rejects(() => gc.execute({ sequence_path: '/work/multi.fa' }, exec), /holds 2 records.*record/, 'multi-record FASTA without record is rejected');
assert.equal((await gc.execute({ sequence_path: '/work/multi.fa', record: '2' }, exec)).length, 4, 'record selects a FASTA entry by 1-based index');
assert.equal((await gc.execute({ sequence_path: '/work/multi.fa', record: 'b' }, exec)).length, 4, 'record selects a FASTA entry by id');
await assert.rejects(() => gc.execute({ sequence: 'ACGT', sequence_path: '/work/seq.fa' }, exec), /provide either sequence or sequence_path, not both/, 'inline and path are mutually exclusive');
await assert.rejects(() => gc.execute({ sequence_path: '/work/missing.xyz' }, exec), /unsupported extension|missing fixture/, 'an unsupported/missing path fails loudly');

const protein = definitions.get('molbio_protein_props');
assert.equal((await protein.execute({ sequence_path: '/work/protein.fa' }, exec)).length, 8, 'protein FASTA files also resolve through the shared loader');

// ── existing inline validation is preserved ─────────────────────────────────

assert.equal((await gc.execute({ sequence: 'ACGTACGTAC' }, exec)).length, 10, 'inline input continues to work');
await assert.rejects(() => definitions.get('molbio_codon_usage').execute({ sequence: '   ' }, exec), /coding sequence is empty/, 'an explicitly empty inline value reaches the original validator');

const templateTool = definitions.get('molbio_design_primers');
assert.equal(templateTool.parameters.properties.template_path?.type, 'string', 'template-based tools get template_path');

// ── benchmark instructions must not embed long literal sequences ────────────

/** @param {Array<{id: string, instruction: string}>} tasks */
function longInlineRuns(tasks) {
  const problems = [];
  for (const task of tasks) {
    for (const match of String(task.instruction ?? '').matchAll(/[ACGTU]{30,}/g)) {
      problems.push(`${task.id}: ${match[0].length} nt literal`);
    }
  }
  return problems;
}

const taskDir = join(repoRoot, 'benchmark', 'tasks');
const tasks = readdirSync(taskDir).filter((file) => file.endsWith('.json')).flatMap((file) => {
  const document = JSON.parse(readFileSync(join(taskDir, file), 'utf8'));
  return (document.tasks ?? []).map((task) => ({ ...task, file }));
});
assert.deepEqual(longInlineRuns(tasks), [], 'benchmark instructions reference workspace files instead of embedding long sequences');
assert.equal(longInlineRuns([{ id: 'synthetic', instruction: 'ACGT'.repeat(10) }]).length, 1, 'the long-inline guard catches a regression');

// Every migrated task's files are seeded identically by the runner and offline grader.
for (const [taskId, expected] of Object.entries(SEQUENCE_FILE_FIXTURES)) {
  const task = tasks.find((candidate) => candidate.id === taskId);
  assert.ok(task !== undefined, `fixture task ${taskId} exists`);
  const seeded = setupFor(task);
  for (const [relative, text] of Object.entries(expected)) {
    assert.equal(seeded[relative], text, `${taskId} seeds ${relative} identically offline`);
    assert.ok(task.instruction.includes(relative), `${taskId} names ${relative} in its instruction`);
  }
}

console.log('sequence input checks passed: file paths, multi-record selection, schema coverage, benchmark fixtures');
