/**
 * dsh-molbio-tools/silent-site.mjs
 *
 * Silent restriction-site mutagenesis: add or remove a recognition site by
 * changing codons only to synonyms, so the protein sequence is unchanged.
 *
 * The search is over CODONS, not nucleotides: for every codon that overlaps the
 * site window we enumerate the synonymous codons from the SAME genetic code the
 * translation tools use, rebuild only those codons, and keep the variants that
 * create/destroy the site. A variant is therefore silent by construction, and
 * the result lists every base change explicitly so it can be fed to
 * molbio_mutagenesis_primers.
 *
 * Limits, stated rather than hidden: only enzymes with an unambiguous A/C/G/T
 * recognition site are supported (a degenerate site such as GGTNACC would need
 * its IUPAC expansion enumerated), and the search is bounded by
 * SILENT_LIMITS. A silent change is silent for the protein, not necessarily for
 * mRNA structure, splicing or codon usage — the notes say so.
 */

import {
  CODON_TABLE,
  MolbioInputError,
  enzymePattern,
  normalizeSequence,
  reverseComplement,
} from './lib.mjs';
import { CODON_USAGE, CODON_HOSTS } from './protein.mjs';

export const SILENT_LIMITS = {
  maxSequenceLength: 100_000,
  maxSolutions: 20,
  maxCodonCombinations: 100_000,
  maxPositions: 50_000,
};

const BASES = new Set(['A', 'C', 'G', 'T']);

// A codon's synonymous list never changes, and the add search probes every
// position of the region: rebuilding it with Object.keys() per codon made the
// scan needlessly expensive. The cached arrays are read-only.
const SYNONYMOUS_CACHE = new Map();

/** All codons that translate to the same amino acid as \`codon\`. */
function synonymousCodons(codon, code = 'standard') {
  const table = CODON_TABLE[code];
  if (table === undefined) throw new MolbioInputError('unknown codon table ' + JSON.stringify(code));
  let byCodon = SYNONYMOUS_CACHE.get(code);
  if (byCodon === undefined) {
    byCodon = new Map();
    SYNONYMOUS_CACHE.set(code, byCodon);
  }
  let list = byCodon.get(codon);
  if (list === undefined) {
    const aa = table[codon];
    list = aa === undefined ? [] : Object.keys(table).filter((candidate) => table[candidate] === aa);
    byCodon.set(codon, list);
  }
  return list;
}

/** Unambiguous recognition site for an enzyme, or a clear refusal. */
function silentSitePattern(enzyme) {
  const spec = enzymePattern(enzyme);
  if (spec === undefined) throw new MolbioInputError('unknown enzyme ' + JSON.stringify(enzyme));
  if (![...spec.pattern].every((base) => BASES.has(base))) {
    throw new MolbioInputError('silent-site design needs an enzyme with an unambiguous A/C/G/T recognition site; ' + enzyme + ' has ' + spec.pattern);
  }
  return { site: spec.pattern, display: spec.display, reverse: reverseComplement(spec.pattern) };
}

function findOccurrences(sequence, site) {
  const reverse = reverseComplement(site);
  const palindromic = reverse === site;
  const found = [];
  for (const [pattern, strand] of [[site, 'forward'], [reverse, 'reverse']]) {
    // A palindromic site is ONE physical site, not two: the reverse-strand scan
    // finds the same bases. Counting both would report "remaining_sites: 2"
    // after adding a single BamHI site.
    if (palindromic && strand === 'reverse') continue;
    for (let start = 0; start + pattern.length <= sequence.length; start++) {
      if (sequence.slice(start, start + pattern.length) === pattern) {
        found.push({ start, end: start + pattern.length - 1, strand });
      }
    }
  }
  found.sort((a, b) => a.start - b.start || a.strand.localeCompare(b.strand));
  return found;
}

function siteSpans(start0, end0, frame, sequenceLength) {
  const offset = frame - 1;
  if (start0 < offset) return undefined;
  const first = Math.floor((start0 - offset) / 3);
  const last = Math.floor((end0 - offset) / 3);
  const spans = [];
  for (let index = first; index <= last; index++) {
    const start = offset + index * 3;
    if (start + 3 <= sequenceLength) spans.push({ index, start, end: start + 2 });
  }
  if (spans.length !== last - first + 1) return undefined;
  return { first, spans };
}

function codonChoices(sequence, spans, code) {
  const options = [];
  for (const span of spans) {
    const codon = sequence.slice(span.start, span.end + 1);
    if (![...codon].every((base) => BASES.has(base))) return undefined;
    const candidates = synonymousCodons(codon, code);
    if (candidates.length === 0) return undefined;
    options.push({ ...span, codon, candidates });
  }
  return options;
}

function cartesianChoices(options) {
  let combinations = [{ codons: [], choices: [] }];
  for (const option of options) {
    const next = [];
    for (const prefix of combinations) {
      for (const candidate of option.candidates) {
        next.push({ codons: [...prefix.codons, candidate], choices: [...prefix.choices, { ...option, chosen: candidate }] });
        if (next.length > SILENT_LIMITS.maxCodonCombinations) return undefined;
      }
    }
    combinations = next;
  }
  return combinations;
}

/**
 * The same cartesian product as `cartesianChoices`, but only the chosen codon
 * strings. The add search tests many combinations per position and only keeps
 * a bounded top-K, so materialising `{ ...option, chosen }` objects for every
 * combination (the old shape) was pure garbage.
 */
function cartesianCodonCombos(options) {
  let combinations = [[]];
  for (const option of options) {
    const next = [];
    for (const prefix of combinations) {
      for (const candidate of option.candidates) {
        next.push([...prefix, candidate]);
        if (next.length > SILENT_LIMITS.maxCodonCombinations) return undefined;
      }
    }
    combinations = next;
  }
  return combinations;
}

function replaceCodons(sequence, choices) {
  let out = sequence;
  for (const choice of choices) out = out.slice(0, choice.start) + choice.chosen + out.slice(choice.end + 1);
  return out;
}

function describeChanges(options, codons, code) {
  const table = CODON_TABLE[code];
  const changes = [];
  for (let k = 0; k < options.length; k++) {
    const choice = options[k];
    const chosen = codons[k];
    if (chosen === choice.codon) continue;
    for (let offset = 0; offset < 3; offset++) {
      const before = choice.codon[offset];
      const after = chosen[offset];
      if (before === after) continue;
      changes.push({
        position: choice.start + offset + 1,
        from: before,
        to: after,
        codon_index: choice.index + 1,
        codon_before: choice.codon,
        codon_after: chosen,
        amino_acid: table[choice.codon],
      });
    }
  }
  changes.sort((a, b) => a.position - b.position);
  return changes;
}

function mutationTexts(changes) {
  return changes.map((change) => change.from + change.position + change.to);
}

function codonPreference(host, options, codons, code) {
  if (host === undefined || host === null || host === '') return 0;
  const usage = CODON_USAGE[host];
  if (usage === undefined) throw new MolbioInputError('unknown host ' + JSON.stringify(host) + '; known: ' + CODON_HOSTS.join(', '));
  let score = 0;
  for (let k = 0; k < options.length; k++) {
    const choice = options[k];
    const chosen = codons[k];
    if (chosen === choice.codon) continue;
    const preferred = usage[changeAminoAcid(choice.codon, code)] ?? [];
    const rank = preferred.indexOf(chosen);
    score += rank === -1 ? preferred.length : rank;
  }
  return score;
}

function changeAminoAcid(codon, code) {
  return CODON_TABLE[code][codon];
}

/** Same ordering as the final `solutions.sort(...)` in designSilentSite. */
function compareSolutions(a, b) {
  return a.change_count - b.change_count || a.codon_usage_penalty - b.codon_usage_penalty || a.site_start - b.site_start;
}

/**
 * Insert into a list kept sorted by compareSolutions and capped at `limit`.
 * Equal keys stay in insertion order (a stable sort did the same), so for
 * inputs below the search caps the bounded result equals the old full-sort +
 * slice(maxSolutions) result.
 */
function insertBoundedSolution(sorted, entry, limit) {
  let at = sorted.length;
  for (let i = 0; i < sorted.length; i++) {
    if (compareSolutions(entry, sorted[i]) < 0) {
      at = i;
      break;
    }
  }
  if (at >= limit) return;
  sorted.splice(at, 0, entry);
  if (sorted.length > limit) sorted.pop();
}

/**
 * Design silent site changes.
 * @param {string} rawSequence coding sequence (frame 1 unless frame is given).
 * @param {{enzyme: string, action: 'remove'|'add', frame?: number,
 *   codonTable?: string, host?: string, regionStart?: number, regionEnd?: number,
 *   maxSolutions?: number}} rawOptions
 */
export function designSilentSite(rawSequence, rawOptions = {}) {
  const sequence = normalizeSequence(rawSequence, 'sequence');
  if (sequence.length > SILENT_LIMITS.maxSequenceLength) {
    throw new MolbioInputError('sequence is ' + sequence.length + ' bp; the silent-site search limit is ' + SILENT_LIMITS.maxSequenceLength);
  }
  const action = rawOptions.action ?? 'remove';
  if (action !== 'remove' && action !== 'add') throw new MolbioInputError('action must be "remove" or "add"');
  const frame = rawOptions.frame ?? 1;
  if (!Number.isInteger(frame) || frame < 1 || frame > 3) throw new MolbioInputError('frame must be 1, 2 or 3');
  const code = rawOptions.codonTable ?? 'standard';
  if (CODON_TABLE[code] === undefined) throw new MolbioInputError('unknown codon_table ' + JSON.stringify(code));
  const host = rawOptions.host;
  if (host !== undefined && host !== '' && CODON_USAGE[host] === undefined) throw new MolbioInputError('unknown host ' + JSON.stringify(host));
  const pattern = silentSitePattern(rawOptions.enzyme);
  const maxSolutions = Math.min(Math.max(rawOptions.maxSolutions ?? 5, 1), SILENT_LIMITS.maxSolutions);
  const regionStart = rawOptions.regionStart ?? 1;
  const regionEnd = rawOptions.regionEnd ?? sequence.length;
  const before = findOccurrences(sequence, pattern.site);
  const notes = [];
  if (before.length === 0 && action === 'remove') notes.push('no ' + rawOptions.enzyme + ' recognition site was found; nothing to remove');
  const solutions = [];
  const seen = new Set();

  // Remove-mode search. Add mode uses the bounded top-K search below: remove
  // is already capped at maxSolutions * 50 solutions, and sites to remove are
  // sparse, so the full-string checks there stay small.
  const consider = (siteStart0, siteEnd0, topSite, strand) => {
    if (siteStart0 + 1 < regionStart || siteEnd0 + 1 > regionEnd) return;
    const spansInfo = siteSpans(siteStart0, siteEnd0, frame, sequence.length);
    if (spansInfo === undefined || spansInfo.spans.length === 0) return;
    const choices = codonChoices(sequence, spansInfo.spans, code);
    if (choices === undefined) return;
    const combinations = cartesianChoices(choices);
    if (combinations === undefined) return;
    for (const combination of combinations) {
      // The site is at a known offset inside the first codon's span. Check the
      // variant window BEFORE building the whole molecule; a full-string scan
      // per codon combination is what would make an 8-cutter slow.
      const firstSpan = spansInfo.spans[0];
      const concat = combination.codons.join('');
      const offset = siteStart0 - firstSpan.start;
      const candidateSite = concat.slice(offset, offset + topSite.length);
      if (action === 'remove' && candidateSite === topSite) continue;
      if (action === 'add' && candidateSite !== topSite) continue;
      const mutated = replaceCodons(sequence, combination.choices);
      const after = findOccurrences(mutated, pattern.site);
      if (action === 'remove') {
        const removed = after.length < before.length;
        if (!removed) continue;
        if (after.some((entry) => entry.start === siteStart0 && entry.strand === strand)) continue;
      } else {
        const present = after.some((entry) => entry.start === siteStart0 && entry.strand === strand);
        if (!present) continue;
        if (before.some((entry) => entry.start === siteStart0 && entry.strand === strand)) continue;
      }
      const changes = describeChanges(combination.choices, combination.codons, code);
      if (changes.length === 0) continue;
      if (seen.has(mutated)) continue;
      seen.add(mutated);
      const preference = codonPreference(host, combination.choices, combination.codons, code);
      solutions.push({
        site_start: siteStart0 + 1,
        site_end: siteEnd0 + 1,
        strand,
        site: topSite,
        change_count: changes.length,
        codon_usage_penalty: preference,
        changes,
        mutation_texts: mutationTexts(changes),
        mutated_sequence: mutated,
        remaining_sites: after.length,
      });
    }
  };

  if (action === 'remove') {
    for (const occurrence of before) {
      const topSite = sequence.slice(occurrence.start, occurrence.end + 1);
      consider(occurrence.start, occurrence.end, topSite, occurrence.strand);
      if (solutions.length >= maxSolutions * 50) break;
    }
  } else {
    // The scan starts at region_start (1-based), not at position 0: a 50 kb
    // sequence with region_start=50001 used to consume the whole 50,000-position
    // cap before reaching the requested window, then advise narrowing the region.
    const siteLen = pattern.site.length;
    const firstStart = Math.max(0, regionStart - 1);
    const lastStart = Math.min(sequence.length - siteLen, regionEnd - siteLen);
    const limitedEnd = Math.min(lastStart, firstStart + SILENT_LIMITS.maxPositions - 1);
    if (lastStart < firstStart) throw new MolbioInputError('the region is shorter than the recognition site');
    if (lastStart > limitedEnd) notes.push('the requested region is long enough that only the first ' + SILENT_LIMITS.maxPositions + ' positions were searched; narrow region_start/region_end');
    // The add search used to accumulate EVERY solution, each holding a full
    // copy of the mutated sequence, and rescanned the whole molecule per codon
    // combination: a 30 kb repeat produced thousands of solutions and took
    // ~40 s. Keep only a bounded top-K of compact candidates (same ordering as
    // the output), accept from the local window, and materialise
    // mutated_sequence / remaining_sites only for the final top-K.
    const existingSites = new Set(before.map((entry) => entry.start + ':' + entry.strand));
    const top = [];
    const seenSignatures = new Set();
    const candidateCap = maxSolutions * 50; // the same bound the remove branch uses
    let accepted = 0;
    let stoppedEarly = false;

    const considerAdd = (siteStart0, siteEnd0, topSite, strand) => {
      if (siteStart0 + 1 < regionStart || siteEnd0 + 1 > regionEnd) return;
      if (existingSites.has(siteStart0 + ':' + strand)) return;
      const spansInfo = siteSpans(siteStart0, siteEnd0, frame, sequence.length);
      if (spansInfo === undefined || spansInfo.spans.length === 0) return;
      const options = codonChoices(sequence, spansInfo.spans, code);
      if (options === undefined) return;
      const combinations = cartesianCodonCombos(options);
      if (combinations === undefined) return;
      const firstSpan = spansInfo.spans[0];
      const offset = siteStart0 - firstSpan.start;
      for (const codons of combinations) {
        // The site sits at a known offset inside the first codon's span, so
        // acceptance depends only on the local window. The old code rebuilt
        // and rescanned the whole sequence for every combination here.
        const concat = codons.join('');
        if (concat.slice(offset, offset + topSite.length) !== topSite) continue;
        let changeCount = 0;
        const signatureParts = [];
        for (let s = 0; s < spansInfo.spans.length; s++) {
          const span = options[s];
          const chosen = codons[s];
          if (chosen === span.codon) continue;
          signatureParts.push(span.start + ':' + chosen);
          for (let o = 0; o < 3; o++) {
            if (span.codon[o] !== chosen[o]) changeCount++;
          }
        }
        if (changeCount === 0) continue;
        // The changed codons uniquely determine the mutated molecule, so this
        // signature replaces the old whole-string `seen` set.
        const signature = signatureParts.join(';');
        if (seenSignatures.has(signature)) continue;
        seenSignatures.add(signature);
        accepted++;
        insertBoundedSolution(top, {
          site_start: siteStart0 + 1,
          site_end: siteEnd0 + 1,
          strand,
          site: topSite,
          change_count: changeCount,
          codon_usage_penalty: codonPreference(host, options, codons, code),
          options,
          codons,
        }, maxSolutions);
        if (accepted >= candidateCap) {
          stoppedEarly = true;
          return;
        }
      }
    };

    // A palindromic site is checked on both strands with the same topSite, so
    // every reverse-strand candidate is an exact duplicate of a forward one;
    // skipping the reverse pass only removes duplicate work.
    const strands = [[pattern.site, 'forward']];
    if (pattern.reverse !== pattern.site) strands.push([pattern.reverse, 'reverse']);
    search: for (const [topSite, strand] of strands) {
      for (let start = firstStart; start <= limitedEnd; start++) {
        // Once the K-th best candidate is a one-change, zero-penalty design, a
        // later candidate can only tie or lose: positions are scanned in
        // ascending site_start order within a strand and ties keep the earlier
        // insertion, so the rest of the scan cannot change the top-K.
        const worst = top.length >= maxSolutions ? top[top.length - 1] : undefined;
        if (worst !== undefined && worst.change_count === 1 && worst.codon_usage_penalty === 0 && start + 1 >= worst.site_start) break;
        if (sequence.slice(start, start + topSite.length) === topSite) continue;
        considerAdd(start, start + topSite.length - 1, topSite, strand);
        if (stoppedEarly) break search;
      }
    }
    if (stoppedEarly) {
      notes.push('the add search stopped after ' + accepted + ' distinct candidate designs (cap ' + candidateCap + ' = 50 x max_solutions); narrow region_start/region_end or lower max_solutions for an exhaustive scan');
    }
    // Materialise full solutions only for the final bounded top-K.
    for (const entry of top) {
      const choices = entry.options.map((option, i) => ({ ...option, chosen: entry.codons[i] }));
      const mutated = replaceCodons(sequence, choices);
      const after = findOccurrences(mutated, pattern.site);
      const changes = describeChanges(entry.options, entry.codons, code);
      solutions.push({
        site_start: entry.site_start,
        site_end: entry.site_end,
        strand: entry.strand,
        site: entry.site,
        change_count: entry.change_count,
        codon_usage_penalty: entry.codon_usage_penalty,
        changes,
        mutation_texts: mutationTexts(changes),
        mutated_sequence: mutated,
        remaining_sites: after.length,
      });
    }
    if (before.some((entry) => entry.strand === 'forward')) notes.push('the site already exists on the forward strand; the solutions add another copy');
    if (before.some((entry) => entry.strand === 'reverse')) notes.push('the site already exists on the reverse strand; the solutions add another copy');
  }

  solutions.sort((a, b) => a.change_count - b.change_count || a.codon_usage_penalty - b.codon_usage_penalty || a.site_start - b.site_start);
  const best = solutions.slice(0, maxSolutions);
  if (best.length === 0) notes.push(action === 'remove' ? 'no silent codon change could remove the site in this frame/region' : 'no silent codon change could add the site in this frame/region; widen the region or check the frame');
  notes.push('A silent change preserves the protein sequence; it can still change codon usage, mRNA structure or splicing — review before ordering.');
  notes.push('The site may also be blocked by Dam/Dcm methylation; check molbio_methylation_check before concluding a digest failed.');
  return {
    enzyme: rawOptions.enzyme,
    site: pattern.site,
    display: pattern.display,
    action,
    frame,
    codon_table: code,
    host: host ?? '',
    sites_before: before.length,
    solutions: best,
    notes,
  };
}
