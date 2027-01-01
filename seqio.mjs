/**
 * dsh-molbio-tools/seqio.mjs
 *
 * FASTA / FASTQ parsing and FASTA writing. Pure text processing; the tools
 * read files through the harness fs service and pass the decoded text here.
 */

import { MolbioInputError } from './lib.mjs';

function cleanSequence(text) {
  return text.toUpperCase().replace(/[\s\d]+/g, '');
}

/**
 * Cap on records materialised from one 50 MB file. Tiny headers (" >a\nA\n") can
 * otherwise create ~10M objects from a legal file and exhaust the host heap; a
 * real 50 MB FASTQ holds ~150k reads, so 500k is generous.
 */
export const MAX_SEQ_RECORDS = 500_000;

function tooManyRecords() {
  return new MolbioInputError(`the file has more than ${MAX_SEQ_RECORDS} sequence records; split it into smaller files`);
}

/**
 * Parse FASTA text.
 * @returns {Array<{id: string, description: string, sequence: string}>}
 */
export function parseFasta(text) {
  const entries = [];
  let current = undefined;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '') continue;
    // FASTA's comment convention: a line starting with ';' is a comment, not
    // sequence. It used to be appended verbatim (cleanSequence keeps letters),
    // so a commented file reported a longer sequence and a wrong GC% with no
    // warning — the most expensive kind of wrong answer.
    if (line.startsWith(';')) continue;
    if (line.startsWith('>')) {
      // Keep every header that has been seen, even when its sequence is empty.
      // Dropping an empty record shifted the 1-based record numbers of every
      // later entry, so `record: "2"` on a file whose first record was empty
      // selected the second header's sequence under the first header's index.
      // An empty sequence is still rejected where it is used (the normalizers
      // raise MolbioInputError), but it no longer corrupts record selection.
      if (current !== undefined) {
        if (entries.length >= MAX_SEQ_RECORDS) throw tooManyRecords();
        entries.push(current);
      }
      const header = line.slice(1).trim();
      const space = header.search(/\s/);
      current = {
        id: space === -1 ? header : header.slice(0, space),
        description: space === -1 ? '' : header.slice(space + 1),
        sequence: '',
      };
      continue;
    }
    if (current === undefined) throw new MolbioInputError('not valid FASTA: sequence data before the first header');
    current.sequence += cleanSequence(line);
  }
  if (current !== undefined) {
    if (entries.length >= MAX_SEQ_RECORDS) throw tooManyRecords();
    entries.push(current);
  }
  if (entries.length === 0) throw new MolbioInputError('no FASTA entries found');
  return entries;
}

/**
 * Parse FASTQ text (4-line blocks; tolerates multi-line sequences).
 * @returns {Array<{id: string, description: string, sequence: string, quality: string}>}
 */
export function parseFastq(text) {
  const lines = text.split(/\r?\n/);
  const entries = [];
  let i = 0;
  while (i < lines.length) {
    const header = lines[i];
    if (header === undefined) break;
    // A blank line between records (or one before the first / after the last
    // record) is a separator, not the end of the file. The old `break` here
    // silently dropped every read after the first blank separator, so QC and
    // trimming processed only a prefix and still reported no truncation.
    if (header.trim() === '') {
      i++;
      continue;
    }
    if (!header.startsWith('@')) throw new MolbioInputError(`not valid FASTQ at line ${i + 1}: expected a header starting with "@"`);
    i++;
    let sequence = '';
    while (i < lines.length && !lines[i].startsWith('+')) {
      sequence += cleanSequence(lines[i]);
      i++;
    }
    if (i >= lines.length) throw new MolbioInputError(`not valid FASTQ: missing "+" line for ${header}`);
    i++;
    let quality = '';
    while (quality.length < sequence.length && i < lines.length) {
      quality += lines[i].trim();
      i++;
    }
    if (quality.length < sequence.length) throw new MolbioInputError(`not valid FASTQ: quality shorter than sequence for ${header}`);
    if (entries.length >= MAX_SEQ_RECORDS) throw tooManyRecords();
    const idPart = header.slice(1).trim();
    const space = idPart.search(/\s/);
    entries.push({
      id: space === -1 ? idPart : idPart.slice(0, space),
      description: space === -1 ? '' : idPart.slice(space + 1),
      sequence,
      quality: quality.slice(0, sequence.length),
    });
  }
  if (entries.length === 0) throw new MolbioInputError('no FASTQ entries found');
  return entries;
}

/** Render entries as FASTA text. */
export function toFasta(entries) {
  return entries.map((entry) => `>${entry.id}${entry.description !== '' ? ' ' + entry.description : ''}\n${entry.sequence}`).join('\n') + '\n';
}

/** Render entries as four-line FASTQ text (quality is preserved verbatim). */
export function toFastq(entries) {
  return entries.map((entry) => {
    if (typeof entry.quality !== 'string' || entry.quality.length !== entry.sequence.length) {
      throw new MolbioInputError(`entry ${entry.id}: sequence and quality lengths differ`);
    }
    return `@${entry.id}${entry.description !== undefined && entry.description !== '' ? ' ' + entry.description : ''}\n${entry.sequence}\n+\n${entry.quality}`;
  }).join('\n') + '\n';
}

/** Summary statistics over parsed entries. */
export function entryStats(entries, qualityMode = false) {
  // Count in a loop instead of spreading into Math.min/Math.max: a large FASTQ
  // can hold hundreds of thousands of reads (and millions of quality
  // characters), and spreading such an array overflows the engine's argument
  // limit with a RangeError. The numbers are identical; only the failure mode
  // changes.
  let totalBases = 0;
  let minLength = entries.length === 0 ? 0 : Infinity;
  let maxLength = 0;
  let longest = 0;
  let gc = 0;
  let at = 0;
  for (const entry of entries) {
    const length = entry.sequence.length;
    totalBases += length;
    if (length < minLength) minLength = length;
    if (length > maxLength) maxLength = length;
    if (length > longest) longest = length;
    for (const base of entry.sequence) {
      if (base === 'G' || base === 'C') gc++;
      else if (base === 'A' || base === 'T') at++;
    }
  }
  const stats = {
    entries: entries.length,
    total_bases: totalBases,
    min_length: minLength,
    max_length: maxLength,
    mean_length: entries.length === 0 ? 0 : Math.round((totalBases / entries.length) * 100) / 100,
    gc_percent: gc + at === 0 ? 0 : Math.round((gc / (gc + at)) * 1000) / 10,
  };
  if (qualityMode) {
    let qualitySum = 0;
    let qualityCount = 0;
    let lowCount = 0;
    let qualityMin = Infinity;
    let qualityMax = -Infinity;
    for (const entry of entries) {
      for (const ch of entry.quality) {
        const q = ch.charCodeAt(0) - 33;
        qualitySum += q;
        qualityCount++;
        if (q < 20) lowCount++;
        if (q < qualityMin) qualityMin = q;
        if (q > qualityMax) qualityMax = q;
      }
    }
    if (qualityCount > 0) {
      stats.quality_mean = Math.round((qualitySum / qualityCount) * 100) / 100;
      stats.quality_min = qualityMin;
      stats.quality_max = qualityMax;
      stats.low_quality_fraction = Math.round((lowCount / qualityCount) * 1000) / 1000;
      const maxLen = Math.min(150, longest);
      const perPosition = [];
      for (let pos = 0; pos < maxLen; pos++) {
        const values = entries.filter((e) => e.sequence.length > pos).map((e) => e.quality.charCodeAt(pos) - 33);
        if (values.length === 0) break;
        perPosition.push(Math.round((values.reduce((s, q) => s + q, 0) / values.length) * 100) / 100);
      }
      stats.quality_per_position_mean = perPosition;
    }
  }
  return stats;
}
