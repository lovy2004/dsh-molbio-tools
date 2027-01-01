/**
 * dsh-molbio-tools/sanger.mjs
 *
 * Sanger sequencing support: ABIF (.ab1) binary parsing (base calls + quality
 * values), plain .seq/.txt trace reading, and clone verification against a
 * reference (circular-aware alignment via align.mjs).
 */

import { CODON_TABLE, MolbioInputError, normalizeSequence } from './lib.mjs';
import { alignToReference } from './align.mjs';

// ── ABIF parsing ────────────────────────────────────────────────────────────

/**
 * Upper bound on the elements one PBAS/PCON block may declare. A real Sanger
 * read is a few thousand bases, and the public parser rejects calls outside
 * 20..20000; a directory entry claiming hundreds of millions of elements is
 * corrupt, and must be rejected before the loop that would allocate one array
 * slot per declared base (a 64-byte file could otherwise exhaust memory).
 */
const MAX_ABIF_ELEMENTS = 1_000_000;

/**
 * Validate a PBAS/PCON directory entry against the bytes actually present.
 * `elementCount` and `dataOffset` come straight from the file and were trusted
 * before this check: the read loop then walked past the end of the buffer (or
 * allocated an array as large as the claimed count).
 */
function checkedCallEntry(bytes, entry, label) {
  if (entry.elementSize !== 1 && entry.elementSize !== 2) {
    throw new MolbioInputError(`unsupported ${label} element size ${entry.elementSize}; expected 1 or 2`);
  }
  if (!Number.isInteger(entry.elementCount) || entry.elementCount < 0) {
    throw new MolbioInputError(`${label} entry has an invalid element count (${entry.elementCount})`);
  }
  if (!Number.isInteger(entry.dataOffset) || entry.dataOffset < 0) {
    throw new MolbioInputError(`${label} entry has an invalid data offset (${entry.dataOffset})`);
  }
  if (entry.elementCount > MAX_ABIF_ELEMENTS) {
    throw new MolbioInputError(`${label} entry declares ${entry.elementCount} elements; the parser reads at most ${MAX_ABIF_ELEMENTS}`);
  }
  const end = entry.dataOffset + entry.elementCount * entry.elementSize;
  if (!Number.isSafeInteger(end) || end > bytes.length) {
    throw new MolbioInputError(`${label} entry reads past the end of the file (offset ${entry.dataOffset}, ${entry.elementCount} x ${entry.elementSize} bytes, file ${bytes.length} bytes)`);
  }
}

/**
 * Parse an ABIF file (.ab1): return called bases and, when present, per-base
 * quality values. Prefers PBAS2 (edited calls) over PBAS1, PCON2 over PCON1.
 * @param {Uint8Array} bytes
 */
function parseAbif(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 28) {
    throw new MolbioInputError('not an ABIF file (too short)');
  }
  if (String.fromCharCode(...bytes.slice(0, 4)) !== 'ABIF') {
    throw new MolbioInputError('not an ABIF file (missing magic)');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entryCount = view.getInt32(18);
  // Directory may start at 28 (ABI standard) with small variations in the wild.
  const candidates = [28, 26, 30, 32];
  let dirStart = -1;
  for (const candidate of candidates) {
    if (entryCount <= 0 || entryCount * 28 + candidate > bytes.length) continue;
    let namesOk = true;
    for (let i = 0; i < Math.min(3, entryCount); i++) {
      const name = String.fromCharCode(...bytes.slice(candidate + i * 28, candidate + i * 28 + 4));
      if (!/^[A-Za-z0-9 ]{4}$/.test(name)) {
        namesOk = false;
        break;
      }
    }
    if (namesOk) {
      dirStart = candidate;
      break;
    }
  }
  if (dirStart === -1) throw new MolbioInputError('could not locate the ABIF directory; unsupported variant');

  const entries = {};
  for (let i = 0; i < entryCount; i++) {
    const off = dirStart + i * 28;
    if (off + 28 > bytes.length) break;
    const name = String.fromCharCode(...bytes.slice(off, off + 4)).trim();
    const num = view.getInt32(off + 4);
    const elementType = view.getInt16(off + 8);
    const elementSize = view.getInt16(off + 10);
    const elementCount = view.getInt32(off + 12);
    const dataOffset = view.getInt32(off + 20);
    entries[`${name}.${num}`] = { elementType, elementSize, elementCount, dataOffset };
  }

  const basesEntry = entries['PBAS.2'] ?? entries['PBAS.1'];
  if (basesEntry === undefined) throw new MolbioInputError('no base calls found (PBAS1/PBAS2 missing)');
  const qualityEntry = entries['PCON.2'] ?? entries['PCON.1'];
  const { bases, qualities } = readCalls(bytes, basesEntry, qualityEntry);

  if (bases.length < 20 || bases.length > 20000) throw new MolbioInputError('ABIF base calls look invalid (unexpected length)');
  for (const base of bases) {
    if (!'ACGTNRYKMSWBDHV'.includes(base)) throw new MolbioInputError('ABIF base calls contain unexpected characters');
  }
  return { bases, qualities };
}

/**
 * Read PBAS and PCON in ONE pass, so every quality value stays attached to the
 * base it was recorded with.
 *
 * Reading them separately and then trimming the base string — which is what this
 * used to do — shifts every quality after the first character it removes (PBAS2
 * can carry leading padding, and `.trim()` deleted it). The quality would then
 * land on the wrong position, and `verdict` is computed from exactly those
 * numbers. Padding is skipped on both sides of the pair instead.
 *
 * @returns {{bases: string, qualities: number[]|undefined}} qualities come back
 *   only when one was read for EVERY base: a shorter or longer list cannot be
 *   attributed, and "no quality" is honest where a shifted one is not.
 */
function readCalls(bytes, basesEntry, qualityEntry) {
  checkedCallEntry(bytes, basesEntry, 'base-call');
  const qualityUsable = qualityEntry !== undefined;
  if (qualityUsable) checkedCallEntry(bytes, qualityEntry, 'quality-score');
  const decodeAt = (entry, index) => (entry.elementSize === 1
    ? bytes[entry.dataOffset + index]
    : bytes[entry.dataOffset + index * 2] | bytes[entry.dataOffset + index * 2 + 1] << 8);
  const bases = [];
  const qualities = [];
  for (let i = 0; i < basesEntry.elementCount; i++) {
    const code = decodeAt(basesEntry, i);
    if (code === 0) break; // the writer's end marker
    const base = String.fromCharCode(code).toUpperCase();
    if (/\s/.test(base)) continue; // padding travels with its quality
    bases.push(base);
    if (qualityUsable && i < qualityEntry.elementCount) qualities.push(decodeAt(qualityEntry, i));
  }
  return {
    bases: bases.join(''),
    qualities: qualityUsable && qualities.length === bases.length && qualities.length > 0 ? qualities : undefined,
  };
}

// ── trace reading ───────────────────────────────────────────────────────────

/**
 * Read a Sanger trace file by extension:
 * .ab1/.abif → ABIF; .seq/.txt/.fasta → plain text bases.
 * @param {Uint8Array} bytes - raw file content.
 * @param {string} path - used to pick the format.
 */
export function readTraceFromBytes(bytes, path) {
  const lower = path.toLowerCase();
  if (lower.endsWith('.ab1') || lower.endsWith('.abif')) {
    return parseAbif(bytes);
  }
  if (lower.endsWith('.seq') || lower.endsWith('.txt') || lower.endsWith('.fasta') || lower.endsWith('.fa')) {
    const text = new TextDecoder().decode(bytes);
    const headers = text.match(/^>.*$/gm) ?? [];
    if (headers.length > 1) {
      // Stripping every header line and concatenating the rest would silently
      // fuse several reads into one trace.
      throw new MolbioInputError(`the trace file holds ${headers.length} FASTA records; a trace is a single read`);
    }
    const stripped = text.replace(/^>.*$/gm, '').replace(/[\s\d]+/g, '');
    if (stripped === '') throw new MolbioInputError('the trace file contains no sequence');
    return { bases: normalizeSequence(stripped, 'trace'), qualities: undefined };
  }
  throw new MolbioInputError(`unsupported trace format ${JSON.stringify(lower)}; expected .ab1, .abif, .seq, .txt, .fasta`);
}

// ── verification ────────────────────────────────────────────────────────────

/** Translate a reference window in frame (frame 1 of the window start). */
function translateWindow(seq) {
  let protein = '';
  for (let k = 0; k + 3 <= seq.length; k += 3) protein += codonToAa(seq.slice(k, k + 3));
  return protein;
}

/** Cap on reported amino-acid consequences. The count of the rest is reported. */
const AA_CHANGE_LIMIT = 50;

/**
 * Report amino-acid consequences of trace differences inside a CDS window
 * (frame 1 relative to cdsStart, top strand). Consecutive single-base
 * deletions in the difference list are merged into one event: a deletion
 * whose length is NOT a multiple of 3 shifts the reading frame, while an
 * in-frame deletion removes whole codons and is reported as such.
 *
 * @returns {{changes: object[], truncated: boolean}} the changes, and whether
 *   the cap cut the list short — a capped list that does not say so reads as
 *   "these are all the consequences".
 */
function mutatedCdsFromAlignment(reference, alignment, cdsStart, cdsEnd) {
  if (alignment === undefined || alignment.wraps_origin === true) return undefined;
  const start0 = cdsStart - 1;
  if (alignment.b_start > start0 || alignment.b_end < cdsEnd) return undefined;
  let bPosition = alignment.b_start;
  let cds = '';
  for (let i = 0; i < alignment.b_aligned.length; i++) {
    const b = alignment.b_aligned[i];
    const a = alignment.a_aligned[i];
    if (b === '-') {
      if (bPosition > start0 && bPosition <= cdsEnd) cds += a;
    } else {
      if (bPosition >= start0 && bPosition < cdsEnd) cds += a === '-' ? '' : a;
      bPosition++;
    }
  }
  return cds;
}

function isSimpleCodonDeletion(inside, inserted, cdsStart) {
  if (inserted.length > 0 || inside.length === 0) return false;
  if (!inside.every((d) => d.kind === 'deletion')) return false;
  if ((inside[0].ref_pos - cdsStart) % 3 !== 0) return false;
  if (inside.length % 3 !== 0) return false;
  for (let i = 1; i < inside.length; i++) {
    if (inside[i].ref_pos !== inside[i - 1].ref_pos + 1) return false;
  }
  return true;
}

function aaConsequences(reference, differences, cdsStart, cdsEnd, alignment) {
  const inside = differences.filter((d) => d.kind !== 'insertion' && d.ref_pos >= cdsStart && d.ref_pos <= cdsEnd);
  const inserted = differences.filter((d) => d.kind === 'insertion' && d.ref_pos >= cdsStart && d.ref_pos <= cdsEnd);
  const hasIndel = inserted.length > 0 || inside.some((d) => d.kind === 'deletion');
  // Indels are classified from the actual mutated CDS. The old per-difference
  // loop dropped every insertion, and for a deletion crossing a codon boundary
  // it produced a 2-base codon_after. A deletion split over several repeated
  // bases could be reported as two frameshifts even when the net change is 3 bp.
  // The simple aligned-codon deletion keeps the historical compact fields.
  if (hasIndel && !isSimpleCodonDeletion(inside, inserted, cdsStart)) {
    const mutatedCds = mutatedCdsFromAlignment(reference, alignment, cdsStart, cdsEnd);
    if (mutatedCds !== undefined) {
      const referenceCds = reference.slice(cdsStart - 1, cdsEnd);
      const delta = mutatedCds.length - referenceCds.length;
      const first = [...inside, ...inserted].reduce((lowest, d) => Math.min(lowest, d.ref_pos), Infinity);
      if (delta % 3 !== 0) {
        return {
          changes: [{
            ref_pos: first,
            kind: 'frameshift',
            length: Math.abs(delta),
            note: `${Math.abs(delta)} bp ${delta < 0 ? 'deletion' : 'insertion'} is not a multiple of 3 and shifts the reading frame`,
          }],
          truncated: false,
        };
      }
      if (delta !== 0) {
        const codonIndex = Math.floor((first - cdsStart) / 3);
        const windowStart = cdsStart - 1 + codonIndex * 3;
        const before = reference.slice(windowStart, windowStart + 3);
        const after = mutatedCds.slice(codonIndex * 3, codonIndex * 3 + 3);
        return {
          changes: [{
            ref_pos: first,
            kind: delta < 0 ? 'in_frame_deletion' : 'in_frame_insertion',
            length: Math.abs(delta),
            codon_before: before,
            codon_after: after,
            aa_before: translateWindow(before),
            aa_after: translateWindow(after),
            note: `${Math.abs(delta)} bp ${delta < 0 ? 'deletion' : 'insertion'} is a multiple of 3; the reading frame is preserved`,
          }],
          truncated: false,
        };
      }
    }
  }
  const out = [];
  let i = 0;
  while (i < inside.length && out.length < AA_CHANGE_LIMIT) {
    const d = inside[i];
    if (d.kind === 'deletion') {
      // Merge consecutive single-base deletions into one deletion event.
      let j = i;
      while (j + 1 < inside.length && inside[j + 1].kind === 'deletion' && inside[j + 1].ref_pos === inside[j].ref_pos + 1) j++;
      const delLen = j - i + 1;
      const delStart = d.ref_pos;
      const delEnd = delStart + delLen - 1;
      const windowStart = cdsStart - 1 + Math.floor((delStart - cdsStart) / 3) * 3;
      const windowEnd = Math.min(reference.length, windowStart + Math.ceil(delLen / 3) * 3);
      const before = reference.slice(windowStart, windowEnd);
      const after = before.slice(0, delStart - 1 - windowStart) + before.slice(delEnd - windowStart);
      if (delLen % 3 !== 0) {
        out.push({
          ref_pos: delStart,
          kind: 'frameshift',
          length: delLen,
          note: `${delLen} bp deletion is not a multiple of 3 and shifts the reading frame`,
        });
      } else {
        out.push({
          ref_pos: delStart,
          kind: 'in_frame_deletion',
          length: delLen,
          codon_before: before,
          codon_after: after,
          aa_before: translateWindow(before),
          aa_after: translateWindow(after),
          deleted_bases: reference.slice(delStart - 1, delEnd),
          note: `${delLen} bp deletion is a multiple of 3; the reading frame is preserved`,
        });
      }
      i = j + 1;
      continue;
    }
    // substitution: translate the original and mutated codon (frame relative to cdsStart)
    const codonIndex = Math.floor((d.ref_pos - cdsStart) / 3);
    const codonStart = cdsStart - 1 + codonIndex * 3;
    const codonEnd = codonStart + 3;
    if (codonEnd > reference.length) {
      i++;
      continue;
    }
    const originalCodon = reference.slice(codonStart, codonEnd);
    const within = d.ref_pos - cdsStart - codonIndex * 3; // position of the mutation within its codon (0-2)
    const mutatedCodon = originalCodon.slice(0, within) + d.trace_base + originalCodon.slice(within + 1);
    const aaBefore = codonToAa(originalCodon);
    const aaAfter = codonToAa(mutatedCodon);
    out.push({
      ref_pos: d.ref_pos,
      kind: aaBefore === aaAfter ? 'silent' : aaBefore === '*' || aaAfter === '*' ? 'stop_codon_change' : 'missense',
      codon_before: originalCodon,
      codon_after: mutatedCodon,
      aa_before: aaBefore,
      aa_after: aaAfter,
    });
    i++;
  }
  // `i < inside.length` means the loop stopped on the cap, not on the data.
  return { changes: out, truncated: i < inside.length };
}


function codonToAa(codon) {
  return CODON_TABLE.standard[codon] ?? 'X';
}

/**
 * Verify a Sanger trace against a reference sequence.
 * @returns {object} aligned span, identity, differences (annotated with
 *   quality), amino-acid consequences when a CDS window is given, and a verdict.
 */
export function verifySanger({ traceBases, traceQualities, reference, circular = true, cdsStart, cdsEnd }) {
  if (traceBases.length < 20) throw new MolbioInputError('trace is too short to verify');
  const alignment = alignToReference(traceBases, reference, circular);
  const qualityAt = (tracePos) => traceQualities === undefined ? undefined : traceQualities[tracePos - 1];
  const differences = alignment.differences.map((d) => {
    const quality = d.trace_pos !== undefined ? qualityAt(d.trace_pos) : undefined;
    return quality === undefined ? { ...d } : { ...d, quality };
  });
  const lowQuality = differences.filter((d) => d.quality !== undefined && d.quality < 20);
  const highConfidence = differences.filter((d) => !(d.quality !== undefined && d.quality < 20));
  let verdict;
  if (highConfidence.length === 0 && differences.length === 0) verdict = 'match';
  else if (highConfidence.length === 0) verdict = 'match_with_low_quality_positions';
  else verdict = 'differences_found';

  const aaChanges = cdsStart !== undefined && cdsEnd !== undefined
    ? aaConsequences(reference, differences, cdsStart, cdsEnd, alignment)
    : undefined;

  const qualityMean = traceQualities === undefined || traceQualities.length === 0
    ? undefined
    : Math.round(traceQualities.reduce((sum, q) => sum + q, 0) / traceQualities.length * 10) / 10;

  return {
    verdict,
    trace_length: traceBases.length,
    reference_length: reference.length,
    aligned_span: { start: alignment.b_start + 1, end: alignment.b_end, wraps_origin: alignment.wraps_origin === true },
    identity_percent: alignment.identity_percent,
    differences,
    ...qualityMean !== undefined ? { quality_mean: qualityMean } : {},
    ...aaChanges !== undefined ? { aa_changes: aaChanges.changes, aa_changes_truncated: aaChanges.truncated } : {},
  };
}
