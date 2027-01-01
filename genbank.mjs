/**
 * dsh-molbio-tools/genbank.mjs
 *
 * Minimal GenBank flatfile parser: LOCUS / DEFINITION / ACCESSION / FEATURES /
 * ORIGIN. Locations are reduced to a start/end span plus strand
 * (complement()/join()/order() handled for span purposes); a MULTI-PART
 * location is reduced to its OUTER bounds and flagged `multi_part`, with the
 * original string kept as `location`, so a caller can tell a spliced feature
 * from a contiguous one. Qualifiers keep /gene, /product, /label, /note.
 * Pure text processing, no dependencies.
 */

import { MolbioInputError, normalizeSequence } from './lib.mjs';

/** Parse one LOCUS header line. */
function parseLocus(line) {
  const match = /^LOCUS\s+(\S+)\s+(\d+)\s+bp\s+(?:ss-|ds-|ms-)?(\S+)\s*(?:linear|circular)?/i.exec(line);
  if (match === null) return undefined;
  const topology = /circular/i.test(line) ? 'circular' : /linear/i.test(line) ? 'linear' : undefined;
  return {
    name: match[1],
    length: Number(match[2]),
    topology,
  };
}

/**
 * Parse a raw feature location into a numeric span and strand.
 * Handles: plain spans, complement(), join(), order(), one-of, single bases,
 * and partial markers (<, >, ?). A `^` junction (`123^124`, the point between
 * two bases) is normalised to a range BEFORE the digits are read: deleting the
 * caret instead glues the two numbers together (`123^124` -> `123124`), which
 * is not a coordinate that exists on the sequence.
 *
 * `multiPart` is true when the location names more than one range, i.e. the
 * returned `start`/`end` are OUTER bounds that also cover the gaps between the
 * parts. `raw` always carries the location exactly as written.
 */
function parseLocation(raw) {
  const cleaned = raw.replace(/[<>\?]/g, '').replace(/\^/g, '..');
  const parts = [...cleaned.matchAll(/\d+(?:\.\.\d+)?/g)];
  const numbers = [...cleaned.matchAll(/\d+/g)].map((match) => Number(match[0]));
  if (numbers.length === 0) return undefined;
  // Reduce with a loop, never `Math.min(...numbers)`: a 20 Mb join() with a few
  // hundred thousand parts is a real NCBI record shape, and spreading it into
  // the argument list throws `RangeError: Maximum call stack size exceeded`
  // instead of returning a span.
  let start = numbers[0];
  let end = numbers[0];
  for (const number of numbers) {
    if (number < start) start = number;
    if (number > end) end = number;
  }
  return {
    start,
    end,
    strand: /complement/i.test(raw) ? -1 : 1,
    raw: raw.trim(),
    multiPart: parts.length > 1,
  };
}

/** Does this location still have an unclosed `(` (i.e. it wraps onto the next line)? */
function isLocationOpen(text) {
  let depth = 0;
  for (const character of text) {
    if (character === '(') depth += 1;
    else if (character === ')') depth = Math.max(0, depth - 1);
  }
  return depth > 0;
}

/** Parse one qualifier line:  /key="value"  (or unquoted value). */
function parseQualifier(line) {
  const match = /^\s*\/?([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.*)$/.exec(line);
  if (match === null) return undefined;
  const key = match[1].toLowerCase();
  const rest = match[2].trim();
  if (rest.startsWith('"')) {
    let value = '';
    let closed = false;
    for (let i = 1; i < rest.length; i++) {
      if (rest[i] === '"') {
        if (rest[i + 1] === '"') { value += '"'; i++; continue; }
        closed = true;
        break;
      }
      value += rest[i];
    }
    return { key, value, open: !closed };
  }
  return { key, value: rest, open: false };
}

/**
 * Parse a GenBank flatfile.
 * @param {string} text - the whole record.
 * @returns {object} { name, accession, definition, length, topology, features, sequence }
 */
export function parseGenBank(text) {
  if (typeof text !== 'string' || text.trim().length === 0) {
    throw new MolbioInputError('genbank text must be a non-empty string');
  }
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  const locusIndex = lines.findIndex((line) => /^LOCUS\s/.test(line));
  if (locusIndex === -1) throw new MolbioInputError('not a GenBank record: missing LOCUS line');
  const locus = parseLocus(lines[locusIndex]);
  if (locus === undefined) throw new MolbioInputError('could not parse the LOCUS line');

  let accession = '';
  let definition = '';
  const features = [];
  const sequenceChunks = [];
  let skippedFeatures = 0;

  let inFeatures = false;
  let inOrigin = false;
  let currentFeature = undefined;
  let currentQualifier = undefined;
  let currentLocation = '';
  let locationOpen = false;
  let qualifierOpen = false;
  let placed = false;

  /** Publish the current feature once its location can be placed. */
  const placeCurrentFeature = () => {
    if (currentFeature === undefined) return;
    const parsedLocation = parseLocation(currentLocation);
    if (parsedLocation === undefined) return;
    currentFeature.location = parsedLocation;
    if (!placed) {
      features.push(currentFeature);
      placed = true;
    }
  };

  /** Count a feature that never got a placeable location, then reset per-feature state. */
  const finishFeature = () => {
    if (currentFeature !== undefined && !placed) skippedFeatures += 1;
    currentFeature = undefined;
    currentQualifier = undefined;
    currentLocation = '';
    locationOpen = false;
    qualifierOpen = false;
    placed = false;
  };

  for (let i = locusIndex; i < lines.length; i++) {
    const line = lines[i];
    if (inOrigin) {
      if (/^\/\//.test(line)) break;
      sequenceChunks.push(line.replace(/[\s\d]/g, ''));
      continue;
    }
    // ORIGIN is checked before the inFeatures branch on purpose. It is both
    // the terminator of FEATURES when that section exists and the only source
    // of the sequence when a record has no FEATURES section at all. Keeping
    // this test inside `if (inFeatures)` made a features-less GenBank record
    // parse with an empty sequence, ignoring every ORIGIN line silently.
    if (/^ORIGIN/.test(line)) {
      finishFeature();
      inFeatures = false;
      inOrigin = true;
      continue;
    }
    if (inFeatures) {
      if (/^\s{5}\S/.test(line)) {
        // New feature: 5 spaces, then type and location.
        finishFeature();
        const match = /^\s{5}(\S+)\s*(.*)$/.exec(line);
        if (match === null) {
          skippedFeatures += 1;
          continue;
        }
        currentFeature = { type: match[1], location: undefined, qualifiers: {} };
        currentLocation = match[2] ?? '';
        locationOpen = isLocationOpen(currentLocation);
        placeCurrentFeature();
        continue;
      }
      // A location wider than the column wraps onto 21-space continuation lines
      // (`join(1..10,30..40,` + `50..60,70..80)`), which is how NCBI writes any
      // long join(). Such a line belongs to the LOCATION. It used to be read as
      // a qualifier continuation only, so the span silently stopped at the first
      // line and every downstream coordinate (map, batch table, feature counts)
      // sat on the wrong bases.
      if (locationOpen && /^\s{21}\S/.test(line) && !/^\s{21}\//.test(line)) {
        currentLocation += line.trim();
        locationOpen = isLocationOpen(currentLocation);
        placeCurrentFeature();
        continue;
      }
      if (/^\s{21}\//.test(line) && currentFeature !== undefined) {
        const parsed = parseQualifier(line);
        if (parsed === undefined) continue;
        currentQualifier = { key: parsed.key, value: parsed.value };
        qualifierOpen = parsed.open;
        if (currentFeature.qualifiers[currentQualifier.key] === undefined) {
          currentFeature.qualifiers[currentQualifier.key] = currentQualifier.value;
        }
        continue;
      }
      if (/^\s{21}[^\s/]/.test(line) && currentQualifier !== undefined && currentFeature !== undefined) {
        // Continuation of a quoted qualifier value. GenBank removes the line
        // break and its indentation; the words on either side are separated by
        // a space. The opening quote can be on the first line and the closing
        // quote on a later continuation line.
        let text = line.trim();
        let closes = false;
        if (qualifierOpen && text.endsWith('"')) { text = text.slice(0, -1); closes = true; }
        currentFeature.qualifiers[currentQualifier.key] += ' ' + text.replaceAll('""', '"');
        if (closes) qualifierOpen = false;
        continue;
      }
      continue;
    }
    // Header fields before FEATURES.
    if (/^FEATURES/.test(line)) {
      inFeatures = true;
      continue;
    }
    if (/^ACCESSION\s/.test(line)) {
      accession = line.replace(/^ACCESSION\s+/, '').split(/\s+/)[0];
      continue;
    }
    if (/^DEFINITION\s/.test(line)) {
      definition = line.replace(/^DEFINITION\s+/, '').trim();
      // Wrapped continuation lines keep the same leading column.
      let j = i + 1;
      while (j < lines.length && /^\s{12}\S/.test(lines[j])) {
        definition += ' ' + lines[j].trim();
        j++;
      }
      i = j - 1;
      continue;
    }
  }

  let sequence = '';
  if (sequenceChunks.length > 0) {
    try {
      sequence = normalizeSequence(sequenceChunks.join(''), 'genbank sequence');
    } catch (error) {
      throw new MolbioInputError(`ORIGIN sequence could not be read: ${error.message}`);
    }
  }

  const projected = features.map((feature) => {
    const q = feature.qualifiers;
    const label = q.product ?? q.gene ?? q.label ?? q.locus_tag ?? feature.type;
    return {
      type: feature.type,
      start: feature.location.start,
      end: feature.location.end,
      strand: feature.location.strand,
      label,
      location: feature.location.raw,
      multi_part: feature.location.multiPart,
      ...q.gene !== undefined ? { gene: q.gene } : {},
      ...q.product !== undefined ? { product: q.product } : {},
      ...q.note !== undefined ? { note: q.note } : {},
    };
  });

  return {
    name: locus.name,
    ...accession !== '' ? { accession } : {},
    ...definition !== '' ? { definition } : {},
    length: sequence !== '' ? sequence.length : locus.length,
    // The LOCUS line declares a length and ORIGIN carries the sequence; every
    // downstream calculation uses the sequence, so a disagreement is reported
    // rather than settled silently in favour of one of the two numbers.
    ...sequence !== '' && locus.length !== sequence.length ? { length_declared: locus.length } : {},
    ...locus.topology !== undefined ? { topology: locus.topology } : {},
    features: projected,
    ...skippedFeatures > 0 ? { features_skipped: skippedFeatures } : {},
    sequence,
  };
}
