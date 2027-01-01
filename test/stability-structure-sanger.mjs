/**
 * dsh-molbio-tools/test/stability-structure-sanger.mjs
 *
 * Regression tests for the stability audit:
 *   - H9: bond inference must refuse degenerate atom clouds instead of
 *         enumerating millions of bonds / scanning O(n^2) pairs on the panel's
 *         main thread.
 *   - H11: ABIF parsing must validate PBAS/PCON directory entries before it
 *         trusts elementCount/dataOffset, so a 64-byte corrupt file cannot
 *         exhaust memory or loop for seconds.
 *
 * Run with: node test/stability-structure-sanger.mjs
 */
import assert from 'node:assert/strict';
import { MolbioInputError } from '../lib.mjs';
import * as structureRender from '../structure-render.mjs';

const { MAX_RENDER_ATOMS, inferStructureBonds, renderStructureImage } = structureRender;
// The fixed cap is 40000 (same as the parser). Fall back to that number when
// the export is missing so the pre-fix module still runs the behavioural
// assertions instead of failing at import time.
const RENDER_BOND_CAP = structureRender.MAX_STRUCTURE_BONDS ?? 40000;
import { parseStructureText } from '../structure-preview.mjs';
import { readTraceFromBytes } from '../sanger.mjs';

const timeBudgetMs = 2000;

/** Assert that `fn` throws a MolbioInputError matching `pattern`, quickly. */
function assertMolbioErrorFast(fn, pattern, label) {
  const started = performance.now();
  assert.throws(fn, (error) => {
    assert.ok(
      error instanceof MolbioInputError,
      `${label}: expected MolbioInputError, got ${error?.name}: ${error?.message}`,
    );
    assert.match(error.message, pattern, label);
    return true;
  }, label);
  const elapsed = performance.now() - started;
  assert.ok(elapsed < timeBudgetMs, `${label}: took ${elapsed.toFixed(1)} ms (budget ${timeBudgetMs} ms)`);
}

// ── H9: dense structures ────────────────────────────────────────────────────

/** Heavy atoms packed into a sub-angstrom lattice: every pair is a 'bond'. */
function denseCluster(count = 600) {
  return Array.from({ length: count }, (_, index) => ({
    serial: index + 1,
    element: 'C',
    name: 'CA',
    residue: 'ALA',
    chain: 'A',
    residue_number: '1',
    x: (index % 8) * 0.1,
    y: (Math.floor(index / 8) % 8) * 0.1,
    z: Math.floor(index / 64) * 0.1,
    hetatm: false,
  }));
}

const dense = denseCluster(600);
assertMolbioErrorFast(
  () => inferStructureBonds(dense),
  /too dense/,
  'inferStructureBonds refuses 600 overlapping C atoms',
);
assertMolbioErrorFast(
  () => renderStructureImage({ format: 'pdb', atoms: dense, bonds: [] }, { width: 64, height: 64, supersample: 1 }),
  /too dense/,
  'renderStructureImage refuses the dense model instead of rasterizing it',
);

// Coincident atoms produce no bonds (distance 0 is filtered) but still cost
// O(n^2) distance checks; the scan budget must end that scan.
const coincident = Array.from({ length: 3000 }, (_, index) => ({
  serial: index + 1,
  element: 'C',
  name: 'CA',
  residue: 'ALA',
  chain: 'A',
  residue_number: '1',
  x: 0,
  y: 0,
  z: 0,
  hetatm: false,
}));
assert.ok(coincident.length * (coincident.length - 1) / 2 > 4_000_000, 'the coincident cloud is large enough to hit the scan budget');
assertMolbioErrorFast(
  () => inferStructureBonds(coincident),
  /too dense to infer bonds/,
  'the pair-scan budget ends a coincident atom cloud',
);

// Normal sparse geometry still infers its chain and renders.
const chainAtoms = Array.from({ length: 20 }, (_, index) => ({
  serial: index + 1,
  element: 'C',
  name: 'CA',
  residue: 'ALA',
  chain: 'A',
  residue_number: '1',
  x: index * 1.54,
  y: 0,
  z: 0,
  hetatm: false,
}));
const chain = { format: 'pdb', atoms: chainAtoms, bonds: [] };
assert.equal(inferStructureBonds(chainAtoms).length, chainAtoms.length - 1, 'a 1.54 A chain has one bond per neighbour pair');
const sparseImage = renderStructureImage(chain, { width: 64, height: 64, supersample: 1 });
assert.equal(sparseImage.atoms, chainAtoms.length);
assert.equal(sparseImage.bonds, chainAtoms.length - 1);
assert.equal(sparseImage.rgb.length, 64 * 64 * 3);

// The parsed-PDB path used by the panel keeps working on ordinary files.
const pdb = parseStructureText('pdb', [
  'ATOM      1  N   GLY A   1      -1.200   0.000   0.000  1.00 20.00           N',
  'ATOM      2  CA  GLY A   1       0.000   0.000   0.000  1.00 20.00           C',
  'ATOM      3  C   GLY A   1       1.200   0.200   0.000  1.00 20.00           C',
  'ATOM      4  O   GLY A   1       2.000  -0.400   0.000  1.00 20.00           O',
  'ATOM      5  CA  ALA A   2       3.800   0.000   0.000  1.00 20.00           C',
  'END',
].join('\n'), 'tiny.pdb');
const pdbImage = renderStructureImage(pdb, { width: 64, height: 64, supersample: 1 });
assert.ok(pdbImage.bonds > 0, 'the small peptide still gets its bond graph');

// Explicit bonds are capped too: SDF uses only the file's bond list.
const explicitAtoms = Array.from({ length: 300 }, (_, index) => ({
  serial: index + 1,
  element: 'C',
  name: 'C',
  residue: 'LIG',
  chain: 'A',
  residue_number: '1',
  x: index * 10,
  y: 0,
  z: 0,
  hetatm: false,
}));
function allPairs(limit, skip) {
  const pairs = [];
  for (let a = 0; a < explicitAtoms.length && pairs.length <= limit; a++) {
    for (let b = a + 1; b < explicitAtoms.length && pairs.length <= limit; b++) {
      if (skip !== undefined && skip(a, b)) continue;
      pairs.push({ a, b });
    }
  }
  return pairs;
}
const tooManyBonds = allPairs(RENDER_BOND_CAP);
assert.equal(tooManyBonds.length, RENDER_BOND_CAP + 1);
assertMolbioErrorFast(
  () => renderStructureImage({ format: 'sdf', atoms: explicitAtoms, bonds: tooManyBonds }, { width: 64, height: 64, supersample: 1 }),
  new RegExp(`more than ${RENDER_BOND_CAP} bonds`),
  'explicit bonds above the cap are refused',
);

// Inferred + explicit bonds share the same cap: one inferred bond plus enough
// unique explicit ones must not push the merged list past the limit.
const bonded = explicitAtoms.map((atom, index) => (index === 1 ? { ...atom, x: 1.54 } : atom));
const merged = allPairs(RENDER_BOND_CAP - 1, (a, b) => a === 0 && b === 1);
assert.equal(merged.length, RENDER_BOND_CAP, 'the explicit part alone stays within the cap');
assertMolbioErrorFast(
  () => renderStructureImage({ format: 'pdb', atoms: bonded, bonds: merged }, { width: 64, height: 64, supersample: 1 }),
  /more than .* bonds after adding the file's explicit bonds/,
  'the inferred + explicit bond merge is capped',
);

// Sanity: the atom cap still wins for a large but sparse structure (unchanged).
assert.ok(
  Number.isInteger(structureRender.MAX_STRUCTURE_BONDS)
    && structureRender.MAX_STRUCTURE_BONDS >= 40000
    && structureRender.MAX_STRUCTURE_BONDS <= 60000,
  'the renderer exports a bond cap between the parser cap (40000) and 60000',
);
assert.throws(
  () => renderStructureImage({ format: 'pdb', atoms: Array.from({ length: MAX_RENDER_ATOMS + 1 }, () => chainAtoms[0]), bonds: [] }),
  new RegExp(`at most ${MAX_RENDER_ATOMS}`),
);

// ── H11: ABIF directory validation ──────────────────────────────────────────

/** 64-byte ABIF: header + one PBAS directory entry, no real base data. */
function tinyAbif64({ elementCount = 200_000_000, dataOffset = 56, elementSize = 1 } = {}) {
  const buffer = Buffer.alloc(64);
  buffer.write('ABIF', 0, 'latin1');
  buffer.writeInt16BE(101, 4);
  buffer.writeInt32BE(1, 18);
  const off = 28;
  buffer.write('PBAS', off, 'latin1');
  buffer.writeInt32BE(1, off + 4);
  buffer.writeInt16BE(2, off + 8);
  buffer.writeInt16BE(elementSize, off + 10);
  buffer.writeInt32BE(elementCount, off + 12);
  buffer.writeInt32BE(0, off + 16);
  buffer.writeInt32BE(dataOffset, off + 20);
  buffer.writeInt32BE(0, off + 24);
  return new Uint8Array(buffer);
}

assertMolbioErrorFast(
  () => readTraceFromBytes(tinyAbif64(), 'huge.ab1'),
  /base-call entry (declares|reads past)/,
  'a 64-byte ABIF declaring 200,000,000 bases is refused',
);
assertMolbioErrorFast(
  () => readTraceFromBytes(tinyAbif64({ elementCount: 2_147_483_647 }), 'huge2.ab1'),
  /base-call entry (declares|reads past)/,
  'elementCount 2^31-1 is refused without a long loop',
);
assertMolbioErrorFast(
  () => readTraceFromBytes(tinyAbif64({ elementCount: 10, dataOffset: 60 }), 'small-count.ab1'),
  /base-call entry reads past the end/,
  'a small count whose dataOffset runs past the 64-byte file is refused',
);
assertMolbioErrorFast(
  () => readTraceFromBytes(tinyAbif64({ elementCount: 10, dataOffset: -1 }), 'negative-offset.ab1'),
  /base-call entry has an invalid data offset/,
  'a negative dataOffset is refused',
);
assertMolbioErrorFast(
  () => readTraceFromBytes(tinyAbif64({ elementSize: 4 }), 'bad-size.ab1'),
  /unsupported base-call element size/,
  'an elementSize other than 1 or 2 is refused',
);

/** Valid PBAS/PCON fixture, with optional directory-field overrides. */
function abifWithCalls(bases, qualities, overrides = {}) {
  const entries = [
    { name: 'PBAS', num: 2, etype: 2, esize: 1, data: Buffer.from(bases, 'latin1') },
    { name: 'PCON', num: 2, etype: 5, esize: 1, data: Buffer.from(qualities) },
  ];
  const headerSize = 28;
  const dataStart = headerSize + entries.length * 28;
  const total = dataStart + entries.reduce((sum, entry) => sum + entry.data.length, 0);
  const buffer = Buffer.alloc(total);
  buffer.write('ABIF', 0, 'latin1');
  buffer.writeInt16BE(101, 4);
  buffer.writeInt32BE(entries.length, 18);
  let writeAt = dataStart;
  entries.forEach((entry, index) => {
    const off = headerSize + index * 28;
    const override = overrides[entry.name.toLowerCase()] ?? {};
    buffer.write(entry.name, off, 'latin1');
    buffer.writeInt32BE(entry.num, off + 4);
    buffer.writeInt16BE(entry.etype, off + 8);
    buffer.writeInt16BE(override.elementSize ?? entry.esize, off + 10);
    buffer.writeInt32BE(override.elementCount ?? entry.data.length, off + 12);
    buffer.writeInt32BE(entry.data.length, off + 16);
    buffer.writeInt32BE(override.dataOffset ?? writeAt, off + 20);
    buffer.writeInt32BE(0, off + 24);
    entry.data.copy(buffer, writeAt);
    writeAt += entry.data.length;
  });
  return new Uint8Array(buffer);
}

// The same fixture shape as the existing smoke ABIF test must still parse.
const validBases = 'ACGT'.repeat(62) + 'AC';
const validQualities = new Array(validBases.length).fill(40);
const valid = readTraceFromBytes(abifWithCalls(validBases, validQualities), 'valid.ab1');
assert.equal(valid.bases, validBases);
assert.equal(valid.qualities.length, validBases.length);
assert.equal(valid.qualities[0], 40);

// Quality entry: huge elementCount and out-of-file offset must be refused too.
assertMolbioErrorFast(
  () => readTraceFromBytes(abifWithCalls(validBases, validQualities, { pcon: { elementCount: 200_000_000 } }), 'huge-q.ab1'),
  /quality-score entry (declares|reads past)/,
  'a PCON entry declaring 200,000,000 quality values is refused',
);
assertMolbioErrorFast(
  () => readTraceFromBytes(abifWithCalls(validBases, validQualities, { pcon: { dataOffset: 100_000 } }), 'oob-q.ab1'),
  /quality-score entry reads past the end/,
  'a PCON dataOffset outside the file is refused',
);
assertMolbioErrorFast(
  () => readTraceFromBytes(abifWithCalls(validBases, validQualities, { pcon: { elementSize: 4 } }), 'bad-q-size.ab1'),
  /unsupported quality-score element size/,
  'a PCON elementSize other than 1 or 2 is refused',
);

console.log('structure/sanger stability checks passed');
