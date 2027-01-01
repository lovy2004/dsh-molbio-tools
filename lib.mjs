/**
 * dsh-molbio-tools/lib.mjs
 *
 * Pure molecular-biology computation library. No runtime dependencies:
 * every function is deterministic, synchronous, and accepts/returns lossless
 * JSON data. Intended to be bundled beside the plugin entry (index.mjs) so the
 * whole package can travel with an agent preset directory.
 */

// ── IUPAC DNA alphabet ──────────────────────────────────────────────────────

export const DNA_BASES = new Set(['A', 'C', 'G', 'T']);

/**
 * Longest primer the structure-scoring tools accept. Self-end scoring and
 * hairpin enumeration grow faster than linearly, so a multi-kb "primer" would
 * block the event loop instead of producing a useful report. 200 is the same
 * limit the duplex model uses (thermo.mjs MAX_OLIGO_LENGTH).
 */
export const MAX_PRIMER_LENGTH = 200;

/**
 * The four bases a bitmask is built from, in bit order (A=1, C=2, G=4, T=8).
 * The order is load-bearing: `BASE_INDEX` and every `1 << …` derive from it.
 */
export const BASE_ORDER = ['A', 'C', 'G', 'T'];

/** The bit position of each base: `1 << BASE_INDEX[base]`. */
export const BASE_INDEX = Object.fromEntries(BASE_ORDER.map((base, index) => [base, index]));

/**
 * Symbol → the bases it matches. THE single source of the IUPAC alphabet.
 *
 * `pcr`, `crispr`, `logo` and `msa` each used to carry their own copy of this
 * table (seven encodings in all: arrays, strings, Sets, bitmasks, index maps).
 * They happened to agree — which is how a hand-copied reference table passes
 * review right up to the day one copy is edited and the toolset reads a symbol
 * two ways. The methylation table did exactly that in 0.16.0.
 */
export const IUPAC_EXPAND = {
  A: ['A'], C: ['C'], G: ['G'], T: ['T'],
  R: ['A', 'G'], Y: ['C', 'T'], S: ['C', 'G'], W: ['A', 'T'],
  K: ['G', 'T'], M: ['A', 'C'],
  B: ['C', 'G', 'T'], D: ['A', 'G', 'T'], H: ['A', 'C', 'T'],
  V: ['A', 'C', 'G'], N: ['A', 'C', 'G', 'T'],
};

/** One base set as a bitmask: `['A', 'G']` → 5. */
const maskOf = (bases) => bases.reduce((mask, base) => mask | (1 << BASE_INDEX[base]), 0);

/** `IUPAC_EXPAND` as a bitmask per symbol. U reads as T, the way `complement` does. */
export const IUPAC_MASKS = Object.fromEntries(
  Object.entries(IUPAC_EXPAND).map(([symbol, bases]) => [symbol, maskOf(bases)]),
);
IUPAC_MASKS.U = IUPAC_MASKS.T;

/** The inverse: bitmask → symbol (8 is 'T', never 'U'). */
export const MASK_SYMBOLS = Object.fromEntries(
  Object.entries(IUPAC_EXPAND).map(([symbol, bases]) => [maskOf(bases), symbol]),
);

// Self-inverse IUPAC complement; U is accepted in input and treated as T.
const COMPLEMENT = {
  A: 'T', T: 'A', G: 'C', C: 'G', U: 'A',
  R: 'Y', Y: 'R', S: 'S', W: 'W', K: 'M', M: 'K',
  B: 'V', V: 'B', D: 'H', H: 'D', N: 'N',
};

export class MolbioInputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MolbioInputError';
  }
}

/**
 * Normalize a raw sequence: uppercase, strip whitespace and digits (FASTA
 * residue numbers), reject characters outside the IUPAC DNA/RNA alphabet.
 * @param {string} raw - the raw input.
 * @param {string} label - used in error messages ("sequence", "primer1").
 * @returns {string} the normalized sequence.
 */
export function normalizeSequence(raw, label = 'sequence') {
  if (typeof raw !== 'string') throw new MolbioInputError(`${label} must be a string`);
  const cleaned = raw.toUpperCase().replace(/[\s\d]/g, '');
  if (cleaned.length === 0) throw new MolbioInputError(`${label} contains no bases after stripping whitespace and digits`);
  const limit = 1_000_000;
  if (cleaned.length > limit) throw new MolbioInputError(`${label} is too long (${cleaned.length} bases; limit ${limit})`);
  for (let i = 0; i < cleaned.length; i++) {
    const char = cleaned[i];
    if (!Object.hasOwn(COMPLEMENT, char)) {
      throw new MolbioInputError(`${label} contains invalid character ${JSON.stringify(char)} at position ${i + 1}; expected IUPAC DNA/RNA bases (A C G T U R Y S W K M B D H V N)`);
    }
  }
  return cleaned;
}

/** Complement (U treated as T). */
export function complement(seq) {
  let out = '';
  for (const char of seq) out += COMPLEMENT[char];
  return out;
}

/** Reverse complement (U treated as T). */
export function reverseComplement(seq) {
  let out = '';
  for (let i = seq.length - 1; i >= 0; i--) out += COMPLEMENT[seq[i]];
  return out;
}

/** GC percent over unambiguous bases, plus counts. */
export function baseCounts(seq) {
  let gc = 0, at = 0, n = 0;
  for (const char of seq) {
    if (char === 'G' || char === 'C') gc++;
    else if (char === 'A' || char === 'T' || char === 'U') at++;
    else n++;
  }
  return { gc, at, n };
}

function percent(part, whole) {
  return whole === 0 ? 0 : Math.round((part / whole) * 10000) / 100;
}

// ── translation ─────────────────────────────────────────────────────────────

export const CODON_TABLE = {}; // built from strings below

(function buildCodonTable() {
  const bases = ['T', 'C', 'A', 'G'];
  const standard = [
    'FFLLSSSSYY**CC*W', 'LLLLPPPPHHQQRRRR', 'IIIMTTTTNNKKSSRR', 'VVVVAAAADDEEGGGG',
  ];
  const rows = { standard };
  // Table 11 (bacterial/archaeal/plastid) has the standard TGA = stop, not
  // the mitochondrial TGA = Trp row. The internal assignments are the standard
  // ones; only the initiation codons differ, and ORF listing keeps ATG.
  rows.bacterial = standard;
  rows.mitochondrial_vertebrate = ['FFLLSSSSYY**CCWW', 'LLLLPPPPHHQQRRRR', 'IIMMTTTTNNKKSS**', 'VVVVAAAADDEEGGGG'];
  for (const [code, table] of Object.entries(rows)) {
    const map = {};
    for (let first = 0; first < 4; first++) {
      for (let second = 0; second < 4; second++) {
        for (let third = 0; third < 4; third++) {
          map[bases[first] + bases[second] + bases[third]] = table[first][second * 4 + third];
        }
      }
    }
    CODON_TABLE[code] = map;
  }
})();

export const GENETIC_CODES = Object.keys(CODON_TABLE);

/**
 * The codon→amino-acid maps themselves, keyed by code name (see
 * GENETIC_CODES). Exported so other modules can derive amino-acid families
 * from ONE table instead of re-typing the standard code (codon.mjs does
 * exactly that).
 */
export const CODON_TABLE_BY_NAME = CODON_TABLE;

function toDna(seq) {
  return seq.replaceAll('U', 'T');
}

function orfsInFrame(seq, minOrfAa, code) {
  const table = CODON_TABLE[code] ?? CODON_TABLE.standard;
  const orfs = [];
  let index = 0;
  while (index + 3 <= seq.length) {
    if (seq.slice(index, index + 3) !== 'ATG') {
      index += 3;
      continue;
    }
    let cursor = index;
    let length = 0;
    let end = -1;
    while (cursor + 3 <= seq.length) {
      const aa = table[seq.slice(cursor, cursor + 3)] ?? 'X';
      if (aa === '*') {
        end = cursor;
        break;
      }
      length++;
      cursor += 3;
    }
    if (end === -1) {
      // No stop anywhere downstream of this ATG. A later start cannot find one
      // either, so leave the frame now instead of re-scanning the same tail
      // from every ATG (which was O(n^2) on stop-free ATG repeats).
      break;
    }
    if (length >= minOrfAa) {
      let protein = '';
      for (let position = index; position < end; position += 3) protein += table[seq.slice(position, position + 3)] ?? 'X';
      orfs.push({
        start: index,
        end: end + 2, // inclusive, 0-based
        length_aa: length,
        sequence: protein,
      });
    }
    index = end + 3; // restart after the stop codon
  }
  return orfs;
}

/**
 * Translate a DNA/RNA sequence in one or more frames.
 * @returns {Array<{frame: string, protein: string, length: number, stops: number, first_stop: number|null}>}
 */
export function translateFrames(seq, frames, code, minOrfAa = 0) {
  const dna = toDna(seq);
  const selected = frames === 'all' ? [1, 2, 3, -1, -2, -3] : [frames];
  const results = [];
  for (const frame of selected) {
    const template = frame < 0 ? reverseComplement(dna) : dna;
    const offset = Math.abs(frame) - 1;
    let protein = '';
    let stops = 0;
    let firstStop = null;
    for (let i = offset; i + 3 <= template.length; i += 3) {
      // An ambiguous codon has no single amino acid. Emitting 'X' (one
      // residue) is honest; appending the JS value undefined (ten letters) and
      // counting it in the protein length was neither.
      const aa = CODON_TABLE[code][template.slice(i, i + 3)] ?? 'X';
      if (aa === '*') {
        stops++;
        if (firstStop === null) firstStop = i; // 0-based on the frame's template
      }
      protein += aa;
    }
    results.push({
      frame: String(frame),
      protein,
      length: protein.length,
      stops,
      first_stop: firstStop,
    });
  }
  const orfs = [];
  if (minOrfAa > 0) {
    const positive = selected.filter((f) => f > 0).map((f) => ({ f, seq: dna.slice(Math.abs(f) - 1) }));
    for (const { f, seq } of positive) {
      for (const orf of orfsInFrame(seq, minOrfAa, code)) {
        orfs.push({
          frame: String(f),
          start: orf.start + (Math.abs(f) - 1),
          end: orf.end + (Math.abs(f) - 1),
          length_aa: orf.length_aa,
          sequence: orf.sequence,
        });
      }
    }
    const negative = selected.filter((f) => f < 0).map((f) => ({ f, seq: reverseComplement(dna).slice(Math.abs(f) - 1) }));
    for (const { f, seq } of negative) {
      for (const orf of orfsInFrame(seq, minOrfAa, code)) {
        const length = dna.length;
        orfs.push({
          frame: String(f),
          start: length - 1 - (orf.end + (Math.abs(f) - 1)),
          end: length - 1 - (orf.start + (Math.abs(f) - 1)),
          length_aa: orf.length_aa,
          sequence: orf.sequence,
        });
      }
    }
    orfs.sort((a, b) => b.length_aa - a.length_aa || a.start - b.start);
  }
  return { results, orfs };
}

// ── restriction enzymes ─────────────────────────────────────────────────────

/**
 * Common restriction enzymes, recognition site in IUPAC code, `^` marks the
 * phosphodiester cut. Only unambiguous sequence bases match pattern letters;
 * a pattern letter that is an ambiguity code expands to its base set.
 */
export const ENZYMES = {
  AgeI: 'A^CCGGT',
  ApaI: 'GGGCC^C',
  AscI: 'GG^CGCGCC',
  AvrII: 'C^CTAGG',
  BamHI: 'G^GATCC',
  BclI: 'T^GATCA',
  BglII: 'A^GATCT',
  BstBI: 'TT^CGAA',
  BstEII: 'G^GTNACC',
  BstXI: 'CCANNNNN^NTGG',
  Bsu36I: 'CC^TNAGG',
  ClaI: 'AT^CGAT',
  DraI: 'TTT^AAA',
  EagI: 'C^GGCCG',
  EcoNI: 'CCTNN^NNNAGG',
  EcoRI: 'G^AATTC',
  EcoRV: 'GAT^ATC',
  FseI: 'GGCCGG^CC',
  HindIII: 'A^AGCTT',
  HpaI: 'GTT^AAC',
  KpnI: 'GGTAC^C',
  MfeI: 'C^AATTG',
  MluI: 'A^CGCGT',
  NcoI: 'C^CATGG',
  NdeI: 'CA^TATG',
  NheI: 'G^CTAGC',
  NotI: 'GC^GGCCGC',
  NruI: 'TCG^CGA',
  NsiI: 'ATGCA^T',
  PacI: 'TTAAT^TAA',
  PmeI: 'GTTT^AAAC',
  PmlI: 'CAC^GTG',
  PshAI: 'GACNN^NNGTC',
  PspOMI: 'G^GGCCC',
  PstI: 'CTGCA^G',
  PvuII: 'CAG^CTG',
  RsrII: 'CG^GWCCG',
  SacI: 'GAGCT^C',
  SacII: 'CCGC^GG',
  SalI: 'G^TCGAC',
  SbfI: 'CCTGCA^GG',
  ScaI: 'AGT^ACT',
  SexAI: 'A^CCWGGT',
  SfiI: 'GGCCNNNN^NGGCC',
  SgrAI: 'CR^CCGGYG',
  SmaI: 'CCC^GGG',
  SpeI: 'A^CTAGT',
  SphI: 'GCATG^C',
  StuI: 'AGG^CCT',
  XbaI: 'T^CTAGA',
  XhoI: 'C^TCGAG',
  XmaI: 'C^CCGGG',
  XmnI: 'GAANN^NNTTC',
  // additional common enzymes
  AatII: 'GACGT^C',
  Acc65I: 'G^GTACC',
  AflII: 'C^TTAAG',
  AleI: 'CACNN^NNGTG',
  AseI: 'AT^TAAT',
  BglI: 'GCCNNNN^NGGC',
  BmtI: 'GCTAG^C',
  BsaAI: 'YAC^GTR',
  BspEI: 'T^CCGGA',
  BsrGI: 'T^GTACA',
  BssHII: 'G^CGCGC',
  BstAPI: 'GCANNNN^NTGC',
  BstYI: 'R^GATCY',
  BstZ17I: 'GTA^TAC',
  BtgI: 'C^CRYGG',
  DraIII: 'CACNNN^GTG',
  FspI: 'TGC^GCA',
  HincII: 'GTY^RAC',
  KasI: 'G^GCGCC',
  MscI: 'TGG^CCA',
  NaeI: 'GCC^GGC',
  NarI: 'GG^CGCC',
  NgoMIV: 'G^CCGGC',
  PaeR7I: 'C^TCGAG',
  PciI: 'A^CATGT',
  PluTI: 'GGCGC^C',
  PpuMI: 'RG^GWCCY',
  PsiI: 'TTA^TAA',
  PvuI: 'CGAT^CG',
  SfoI: 'GGC^GCC',
  SnaBI: 'TAC^GTA',
  SrfI: 'GCCC^GGGC',
  SspI: 'AAT^ATT',
  TspMI: 'C^CCGGG',
  XcmI: 'CCANNNNN^NNNNTGG',
  ZraI: 'GAC^GTC',
  // type IIS enzymes: { site, cut (top-strand cut offset from site start), bottom }
  // e.g. BsaI GGTCTC(1/5) cuts 1 base after the site on top, 5 on the bottom.
  BsaI: { site: 'GGTCTC', cut: 7, bottom: 5 },
  BsmBI: { site: 'CGTCTC', cut: 7, bottom: 5 },
  Esp3I: { site: 'CGTCTC', cut: 7, bottom: 5 },
  BbsI: { site: 'GAAGAC', cut: 8, bottom: 6 },
  BspQI: { site: 'GCTCTTC', cut: 8, bottom: 4 },
  SapI: { site: 'GCTCTTC', cut: 8, bottom: 4 },
  LguI: { site: 'GCTCTTC', cut: 8, bottom: 4 },
  PaqCI: { site: 'CACCTGC', cut: 11, bottom: 8 },
  AarI: { site: 'CACCTGC', cut: 11, bottom: 8 },
  BfuAI: { site: 'ACCTGC', cut: 10, bottom: 8 },
  BveI: { site: 'ACCTGC', cut: 10, bottom: 8 },
  BtgZI: { site: 'GCGATG', cut: 16, bottom: 14 },
  BsmFI: { site: 'GGGAC', cut: 15, bottom: 14 },
  FokI: { site: 'GGATG', cut: 14, bottom:13 },
};

export const ENZYME_NAMES = Object.keys(ENZYMES).sort();

/**
 * Recognition pattern + top-strand cut for one enzyme.
 * Ordinary enzymes: string 'G^AATTC' (cut marked inside the site).
 * Type IIS enzymes: { site, cut, bottom } with the cut offset possibly beyond
 * the site end; the display uses the standard (top/bottom) notation.
 */
export function enzymePattern(name) {
  const entry = ENZYMES[name];
  if (entry === undefined) return undefined;
  if (typeof entry === 'string') {
    const cut = entry.indexOf('^');
    return { pattern: entry.replace('^', ''), cutOffset: cut, display: entry, iis: false };
  }
  const overhang = entry.cut - entry.site.length;
  return {
    pattern: entry.site,
    cutOffset: entry.cut,
    display: `${entry.site}(${overhang}/${entry.bottom})`,
    iis: true,
    bottom: entry.bottom,
  };
}

/** True when the enzyme is a type IIS enzyme (cut outside the recognition site). */
export function isIisEnzyme(name) {
  return typeof ENZYMES[name] === 'object';
}

/**
 * Every recognition event of one enzyme on `seq`, both strand orientations
 * (v13). Forward = the recognition pattern appears on the top strand (the
 * enzyme cuts downstream of the site); reverse = its reverse complement
 * appears on the top strand (the enzyme binds the bottom strand and cuts
 * upstream of the site in top-strand coordinates). Palindromic patterns are
 * scanned once. This is the enzyme's complete cut set — a type IIS enzyme
 * such as BsaI also cuts at reverse-complemented recognition sites — and
 * digest() now derives its cuts from the same events. With `circular` true,
 * recognition sites that cross the origin are found and cut positions wrap.
 * `cut_position` is always the TOP-strand cut so fragment arithmetic stays on
 * one strand: for a type IIS enzyme the reverse-site top cut sits `bottom`
 * (N₂) bases 5' of the site start (the overhang plus the filler lie between
 * the two cuts); for an ordinary non-palindromic enzyme it mirrors inside the
 * site (start + L − cutOffset).
 * @returns {Array<{start, orientation, cut_position}>} 0-based positions.
 */
export function enzymeCuts(seq, name, circular = false) {
  return enzymeRecognitionEvents(seq, name, circular).events.map((event) => ({
    start: event.start,
    orientation: event.orientation,
    cut_position: event.cut_position,
  }));
}

/**
 * Recognition events on both strands, with the top-strand cut of each. Linear
 * search uses seq; circular search also finds sites crossing the origin, and
 * wraps cut positions modulo the sequence length. Shared by enzymeCuts and
 * digest so the two can no longer disagree about the cut set.
 */
function enzymeRecognitionEvents(seq, name, circular) {
  const resolved = enzymePattern(name);
  if (resolved === undefined) throw new MolbioInputError(`unknown enzyme ${JSON.stringify(name)}; available: ${ENZYME_NAMES.join(', ')}`);
  const { pattern, cutOffset, bottom, iis } = resolved;
  const length = seq.length;
  const out = [];
  const search = (site) => circular ? findAllMatchesCircular(seq, site) : findAllMatches(seq, site);
  const topCut = (start, orientation) => {
    const raw = orientation === 'forward'
      ? start + cutOffset
      : start - (iis ? bottom : cutOffset - pattern.length);
    if (circular) return length === 0 ? 0 : ((raw % length) + length) % length;
    return Math.min(length, Math.max(0, raw));
  };
  for (const match of search(pattern)) {
    out.push({ ...match, orientation: 'forward', cut_position: topCut(match.start, 'forward') });
  }
  const rcPattern = reverseComplement(pattern);
  if (rcPattern !== pattern) {
    for (const match of search(rcPattern)) {
      out.push({ ...match, orientation: 'reverse', cut_position: topCut(match.start, 'reverse') });
    }
  }
  out.sort((a, b) => a.cut_position - b.cut_position || a.start - b.start || (a.orientation === 'forward' ? -1 : 1));
  return { resolved, events: out };
}

/** Fragment sizes from 0-based top-strand cut positions (digest semantics). */
function fragmentSizes(length, positions, circular) {
  if (positions.length === 0) return [length];
  if (circular) {
    if (positions.length === 1) return [length];
    const fragments = [];
    for (let i = 0; i < positions.length; i++) {
      const a = positions[i];
      const b = positions[(i + 1) % positions.length];
      fragments.push(i === positions.length - 1 ? length - a + b : b - a);
    }
    return fragments.sort((a, b) => b - a);
  }
  const fragments = [positions[0]];
  for (let i = 1; i < positions.length; i++) fragments.push(positions[i] - positions[i - 1]);
  fragments.push(length - positions[positions.length - 1]);
  return fragments.filter((f) => f > 0).sort((a, b) => b - a);
}

/**
 * Structured catalog entry for one enzyme (v13): recognition site, cut
 * geometry (standard (N/N) notation for type IIS), overhang length, and —
 * when a sequence is given — the complete cut set (both orientations) with
 * fragment sizes.
 */
export function enzymeCatalog(name, sequence, circular) {
  const resolved = enzymePattern(name);
  if (resolved === undefined) throw new MolbioInputError(`unknown enzyme ${JSON.stringify(name)}; available: ${ENZYME_NAMES.join(', ')}`);
  const entry = {
    name,
    site: resolved.display,
    recognition: resolved.pattern,
    iis: resolved.iis,
    cut_offset: resolved.cutOffset,
    palindromic: reverseComplement(resolved.pattern) === resolved.pattern,
  };
  if (resolved.iis) {
    entry.bottom_cut = resolved.bottom;
    entry.overhang_length = resolved.pattern.length + resolved.bottom - resolved.cutOffset;
  }
  if (sequence !== undefined) {
    const cuts = enzymeCuts(sequence, name, circular === true);
    entry.cuts = cuts.length;
    entry.cut_events = cuts.map((cut) => ({
      start: cut.start + 1,
      orientation: cut.orientation,
      cut_position: cut.cut_position + 1,
    }));
    entry.fragments = fragmentSizes(sequence.length, [...new Set(cuts.map((cut) => cut.cut_position))].sort((a, b) => a - b), circular === true);
  }
  return entry;
}

function matchAt(seq, pattern, start) {
  for (let i = 0; i < pattern.length; i++) {
    const base = seq[start + i];
    if (!DNA_BASES.has(base)) return false; // ambiguous bases in the target never match
    const allowed = IUPAC_EXPAND[pattern[i]];
    if (!allowed.includes(base)) return false;
  }
  return true;
}

function findAllMatches(seq, pattern) {
  const found = [];
  const last = seq.length - pattern.length;
  for (let start = 0; start <= last; start++) {
    if (matchAt(seq, pattern, start)) {
      found.push({ start, end: start + pattern.length - 1, sequence: seq.slice(start, start + pattern.length) });
    }
  }
  return found;
}

/**
 * Circular recognition: every start in [0, length) is tested against a
 * wrap-around window, so a site that runs off the 3' end is still found.
 * `end` is the unwrapped inclusive endpoint (it can be >= length for a site
 * crossing the origin); start stays a normal 0-based coordinate in the input.
 */
function findAllMatchesCircular(seq, pattern) {
  const found = [];
  const length = seq.length;
  if (length === 0) return found;
  for (let start = 0; start < length; start++) {
    let sequence = '';
    let ok = true;
    for (let i = 0; i < pattern.length; i++) {
      const base = seq[(start + i) % length];
      if (!DNA_BASES.has(base) || !IUPAC_EXPAND[pattern[i]].includes(base)) {
        ok = false;
        break;
      }
      sequence += base;
    }
    if (ok) found.push({ start, end: start + pattern.length - 1, sequence });
  }
  return found;
}

/**
 * Digest one sequence with one or more enzymes.
 * @returns {Array<{name, site, matches, cut_positions, fragments}>}
 */
export function digest(seq, enzymeNames, circular) {
  const out = [];
  for (const name of enzymeNames) {
    const { resolved, events } = enzymeRecognitionEvents(seq, name, circular === true);
    const cutPositions = [...new Set(events.map((event) => event.cut_position))].sort((a, b) => a - b);
    const matches = events.map(({ start, end, sequence, orientation, cut_position }) => ({
      start, end, sequence, orientation, cut_position,
    }));
    out.push({
      name,
      site: resolved.display,
      matches,
      cut_positions: cutPositions,
      fragments: fragmentSizes(seq.length, cutPositions, circular === true),
    });
  }
  return out;
}

// ── primer thermodynamics (SantaLucia 1998 nearest-neighbour) ──────────────

// Enthalpy kcal/mol, entropy cal/mol·K, 1 M NaCl, 37 °C.
const NN_DH = {
  AA: -7.9, AT: -7.2, TA: -7.2, CA: -8.5, GT: -8.4, CT: -7.8, GA: -8.2,
  CG: -10.6, GC: -9.8, GG: -8.0,
};
const NN_DS = {
  AA: -22.2, AT: -20.4, TA: -21.3, CA: -22.7, GT: -22.4, CT: -21.0, GA: -22.2,
  CG: -27.2, GC: -24.4, GG: -19.9,
};
const INIT_DH = 0.2;   // initiation, kcal/mol
const INIT_DS = -5.7;  // initiation, cal/mol·K
const TERM_AT_DH = 2.2;    // per terminal A/T pair, kcal/mol
const TERM_AT_DS = 6.9;    // per terminal A/T pair, cal/mol·K
const R = 1.9872; // cal/mol·K

// Complete 4×4 nearest-neighbour tables: the 10 canonical dimers plus their
// reverse-complement equivalents (NN(XY) ≡ NN(rc(YX)), e.g. AC = GT).
const NN_DH_FULL = {};
const NN_DS_FULL = {};
for (const pair of Object.keys(NN_DH)) {
  NN_DH_FULL[pair] = NN_DH[pair];
  NN_DS_FULL[pair] = NN_DS[pair];
  const rc = COMPLEMENT[pair[1]] + COMPLEMENT[pair[0]];
  NN_DH_FULL[rc] = NN_DH[pair];
  NN_DS_FULL[rc] = NN_DS[pair];
}

/**
 * Salt-adjusted nearest-neighbour melting temperature of one primer.
 * von Ahsen et al. (2001) magnesium equivalence, SantaLucia (1998) salt
 * correction on the duplex entropy. An ESTIMATE for primer design: it assumes
 * a non-self-complementary duplex and standard conditions.
 */
/**
 * Full nearest-neighbour thermodynamics of one DNA duplex: enthalpy, entropy,
 * the salt-corrected entropy, ΔG at 37 °C and the melting temperature.
 *
 * The salt/concentration model is the SAME one the primer tools use (von Ahsen
 * et al. (2001) magnesium equivalence, SantaLucia (1998) entropy correction), so
 * a Tm reported here is identical to molbio_primer_tm / molbio_primer_check for
 * the same sequence and conditions. Returned values are unrounded except where
 * noted; callers round for display.
 *
 * @param {string} seq canonical DNA (A/C/G/T), at least 4 bases.
 * @param {{naMm?: number, mgMm?: number, dntpMm?: number, primerNm?: number}} [conditions]
 * @returns {{dh_kcal: number, ds_cal: number, ds_salt_cal: number, delta_g37_kcal: number, tm_celsius: number, na_equivalent_mm: number}}
 */
export function duplexThermodynamics(seq, { naMm = 50, mgMm = 0, dntpMm = 0.8, primerNm = 500 } = {}) {
  // U is RNA's spelling of T. Any other ambiguity code has no nearest-neighbour
  // parameters: silently treating it as 0 gave a plausible but wrong Tm
  // (ACGTACGTNACGTACGT reported 48.05 instead of refusing).
  const sequence = String(seq).toUpperCase().replaceAll('U', 'T');
  const length = sequence.length;
  if (length < 4) throw new MolbioInputError(`primer must be at least 4 bases for a NN Tm estimate (got ${length})`);
  for (let i = 0; i < length; i++) {
    if (!DNA_BASES.has(sequence[i])) {
      throw new MolbioInputError(`nearest-neighbour Tm needs unambiguous A/C/G/T; ${sequence[i]} at position ${i + 1} has no thermodynamic parameters`);
    }
  }
  const na = Math.max(0, naMm);
  const mg = Math.max(0, mgMm);
  const dntp = Math.max(0, dntpMm);
  const naEquivalent = na + 120 * Math.sqrt(Math.max(0, mg - dntp));
  let dh = INIT_DH;
  let ds = INIT_DS;
  for (let i = 0; i + 1 < length; i++) {
    const pair = sequence[i] + sequence[i + 1];
    dh += NN_DH_FULL[pair] ?? 0;
    ds += NN_DS_FULL[pair] ?? 0;
  }
  for (const end of [sequence[0], sequence[length - 1]]) {
    if (end === 'A' || end === 'T') {
      dh += TERM_AT_DH;
      ds += TERM_AT_DS;
    }
  }
  const saltCorrectedDs = ds + 0.368 * (length - 1) * Math.log(Math.max(naEquivalent, 1e-6) / 1000);
  const ct = Math.max(primerNm, 0.01) * 1e-9;
  // Both numerator (ΔH < 0) and denominator (ΔS_salt < 0, R·ln(Ct/4) < 0 for
  // sub-molar primer) are negative for any physical duplex, yielding Tm > 0.
  // A non-negative denominator means the parameters left the physical regime.
  const denominator = saltCorrectedDs + R * Math.log(ct / 4);
  if (denominator >= 0) throw new MolbioInputError('thermodynamic parameters are outside the physical regime (non-negative denominator); the salt-corrected Tm is undefined for this input');
  const tm = (dh * 1000) / denominator - 273.15;
  if (!Number.isFinite(tm) || tm <= 0 || tm > 200) throw new MolbioInputError('Tm computation did not converge for this input');
  return {
    dh_kcal: dh,
    ds_cal: ds,
    ds_salt_cal: saltCorrectedDs,
    delta_g37_kcal: deltaG37(dh, saltCorrectedDs),
    tm_celsius: tm,
    na_equivalent_mm: naEquivalent,
  };
}

/**
 * Salt-adjusted nearest-neighbour melting temperature of one primer.
 * Thin rounding wrapper over duplexThermodynamics — the primer tools keep their
 * published output shape, and every value they report comes from the same model
 * molbio_duplex_thermo exposes.
 */
export function primerTm(seq, opts = {}) {
  const { tm_celsius, na_equivalent_mm } = duplexThermodynamics(seq, opts);
  return {
    tm_celsius: Math.round(tm_celsius * 100) / 100,
    na_equivalent_mm: Math.round(na_equivalent_mm * 100) / 100,
  };
}

// ── primer structure checks ─────────────────────────────────────────────────

export function findRuns(seq, minLength = 4) {
  const runs = [];
  let i = 0;
  while (i < seq.length) {
    const base = seq[i];
    let j = i + 1;
    while (j < seq.length && seq[j] === base) j++;
    const count = j - i;
    if (count >= minLength) runs.push({ base, count, start: i + 1 });
    i = j;
  }
  return runs;
}

export function findRepeats(seq, minUnit = 2, maxUnit = 5, minCount = 3) {
  const repeats = [];
  for (let unit = minUnit; unit <= maxUnit; unit++) {
    for (let start = 0; start + unit * minCount <= seq.length; start++) {
      const motif = seq.slice(start, start + unit);
      let count = 1;
      let cursor = start + unit;
      while (cursor + unit <= seq.length && seq.slice(cursor, cursor + unit) === motif) {
        count++;
        cursor += unit;
      }
      if (count >= minCount && count * unit >= 6) {
        repeats.push({ motif, count, start: start + 1 });
        start = cursor - unit - 1; // skip the repeat run; loop increment moves on
      }
    }
  }
  return repeats;
}

/** Count complementary pairs when two equal-length strings are aligned. */
function complementaryPairs(a, b) {
  let n = 0;
  for (let i = 0; i < a.length && i < b.length; i++) {
    const x = a[i];
    const y = b[i];
    if (!DNA_BASES.has(x) || !DNA_BASES.has(y)) continue;
    if (COMPLEMENT[x] === y) n++;
  }
  return n;
}

function maxConsecutivePairs(a, b) {
  let best = 0;
  let run = 0;
  for (let i = 0; i < a.length && i < b.length; i++) {
    const x = a[i];
    const y = b[i];
    if (DNA_BASES.has(x) && DNA_BASES.has(y) && COMPLEMENT[x] === y) {
      run++;
      if (run > best) best = run;
    } else {
      run = 0;
    }
  }
  return best;
}

/**
 * Alignment-based self-complementarity. Pairs near the 3' end are weighted
 * double because 3' complementarity drives extension artifacts.
 */
export function selfComplementarity(seq) {
  const rc = reverseComplement(seq);
  const length = seq.length;
  const threePrimeZone = Math.min(5, length);
  let bestScore = 0;
  let bestConsecutive = 0;
  let threePrimePairs = 0;
  for (let offset = 1; offset < length; offset++) {
    const a = seq.slice(offset);
    const b = rc.slice(0, length - offset);
    let score = 0;
    let consecutive = 0;
    for (let i = 0; i < a.length; i++) {
      if (DNA_BASES.has(a[i]) && DNA_BASES.has(b[i]) && COMPLEMENT[a[i]] === b[i]) {
        consecutive++;
        const fromThreePrime = length - 1 - (offset + i);
        score += fromThreePrime < threePrimeZone ? 2 : 1;
      } else {
        consecutive = 0;
      }
      if (consecutive > bestConsecutive) bestConsecutive = consecutive;
    }
    if (score > bestScore) bestScore = score;
  }
  // Classic 3'-end self-complementarity: last 6 bases vs reverse complement of the whole primer tail.
  const tail = seq.slice(-6);
  for (let i = 0; i < tail.length; i++) {
    if (DNA_BASES.has(tail[i]) && DNA_BASES.has(rc[i]) && COMPLEMENT[tail[i]] === rc[i]) threePrimePairs++;
  }
  return { bestScore, bestConsecutive, threePrimePairs };
}

/**
 * Scan for hairpin stems (≥3 bp) with loops of 3–10 bases.
 * @returns top hairpins sorted by score.
 */
export function findHairpins(seq, limit = 3) {
  const rc = reverseComplement(seq);
  const found = [];
  for (let loop = 3; loop <= 10; loop++) {
    for (let stem = 3; stem <= 6; stem++) {
      const span = 2 * stem + loop;
      if (span > seq.length) continue;
      for (let start = 0; start + span <= seq.length; start++) {
        const arm1 = seq.slice(start, start + stem);
        const arm2 = seq.slice(start + stem + loop, start + span);
        const expected = rc.slice(seq.length - (start + span), seq.length - (start + stem + loop));
        const pairs = complementaryPairs(arm1, expected);
        if (pairs < stem) continue;
        let gc = 0;
        for (const base of arm1) if (base === 'G' || base === 'C') gc++;
        const score = pairs * 2 + gc + (loop <= 5 ? 1 : 0);
        found.push({ start: start + 1, stem, loop, pairs, score });
      }
    }
  }
  found.sort((a, b) => b.score - a.score);
  return found.slice(0, limit);
}

/**
 * Inter-primer (dimer) potential: best complementary alignment between primer1
 * and the reverse complement of primer2, with 3'-end pairs weighted double.
 */
export function dimerPotential(p1, p2) {
  const rc2 = reverseComplement(p2);
  const length = p1.length;
  let bestScore = 0;
  let bestConsecutive = 0;
  let threePrimePairs = 0;
  // slide p1 over rc2 (p2's 3' end at offset 0), and rc2 over p1 (p1's 3' end at offset 0)
  for (const [a, b, tailOf] of [
    [p1, rc2, 'p2'],
    [rc2, p1, 'p1'],
  ]) {
    const tail = tailOf === 'p2' ? p2.slice(-6) : p1.slice(-6);
    let count = 0;
    for (let i = 0; i < tail.length && i < a.length; i++) {
      if (DNA_BASES.has(tail[i]) && DNA_BASES.has(a[i]) && COMPLEMENT[tail[i]] === a[i]) count++;
    }
    threePrimePairs = Math.max(threePrimePairs, count);
    for (let offset = 0; offset < length; offset++) {
      let score = 0;
      let consecutive = 0;
      const span = Math.min(a.length - offset, b.length);
      for (let i = 0; i < span; i++) {
        if (DNA_BASES.has(a[offset + i]) && DNA_BASES.has(b[i]) && COMPLEMENT[a[offset + i]] === b[i]) {
          consecutive++;
          const nearA3 = offset + i >= a.length - 5;
          const nearB3 = i <= 4; // b[0] is the 3' end of the second primer
          score += nearA3 || nearB3 ? 2 : 1;
        } else {
          consecutive = 0;
        }
        if (consecutive > bestConsecutive) bestConsecutive = consecutive;
      }
      if (score > bestScore) bestScore = score;
    }
  }
  return { score: bestScore, maxConsecutive: bestConsecutive, threePrimePairs };
}

// ── Primer3-style thermodynamic structure checks ────────────────────────────
//
// These mirror the models the Primer3 manual documents for its structural
// filters (https://primer3.org/manual.html): self-complementarity is a local
// alignment scored +1 match / -1 mismatch / -0.25 gap; hairpins and primer
// dimers are reported as the melting temperature of the most stable
// structure computed with the same SantaLucia nearest-neighbour parameters as
// primerTm (default thresholds 47 °C); end stability is the ΔG(37 °C) of the
// last five 3' bases. All values are design estimates.

const THERMO_CELSIUS = 310.15; // 37 °C in K

/** Uncorrected NN duplex thermodynamics of one canonical sequence. */
function duplexThermo(seq) {
  let dh = INIT_DH;
  let ds = INIT_DS;
  for (let i = 0; i + 1 < seq.length; i++) {
    const pair = seq[i] + seq[i + 1];
    dh += NN_DH_FULL[pair] ?? 0;
    ds += NN_DS_FULL[pair] ?? 0;
  }
  for (const end of [seq[0], seq[seq.length - 1]]) {
    if (end === 'A' || end === 'T') {
      dh += TERM_AT_DH;
      ds += TERM_AT_DS;
    }
  }
  return { dh, ds };
}

/** ΔG at 37 °C in kcal/mol from NN enthalpy (kcal/mol) and entropy (cal/mol·K). */
function deltaG37(dh, ds) {
  return dh - (THERMO_CELSIUS * ds) / 1000;
}

/** NN Tm (°C) of a bimolecular duplex at molar concentration `ct` (formula as in primerTm). */
function duplexTmFromThermo({ dh, ds }, ctMolar) {
  const denominator = ds + R * Math.log(Math.max(ctMolar, 1e-12) / 4);
  if (denominator >= 0) return 0; // outside the physical regime — treat as no duplex
  const tm = (dh * 1000) / denominator - 273.15;
  return Number.isFinite(tm) && tm > 0 ? tm : 0;
}

/** Linear-gap local alignment score of two strings (match +1, mismatch -1, gap -0.25). */
function localAlignScore(a, b) {
  const n = a.length;
  const m = b.length;
  const MATCH = 1.0;
  const MISMATCH = -1.0;
  const GAP = -0.25;
  let prev = new Float64Array(m + 1);
  let best = 0;
  for (let i = 1; i <= n; i++) {
    const cur = new Float64Array(m + 1);
    for (let j = 1; j <= m; j++) {
      const diag = prev[j - 1] + (a[i - 1] === b[j - 1] ? MATCH : MISMATCH);
      const up = prev[j] + GAP;
      const left = cur[j - 1] + GAP;
      cur[j] = Math.max(0, diag, up, left);
      if (cur[j] > best) best = cur[j];
    }
    prev = cur;
  }
  return best;
}

/**
 * Primer3-style ANY self-complementarity: local alignment score between the
 * primer and its own reverse complement. In the anti-parallel register a
 * plain identity seq[i] === RC[j] means seq[i] pairs complementarily with
 * seq[n-1-j] — so standard identity scoring on (seq, RC) measures
 * self-complementary duplexes. Threshold in Primer3: 8.0.
 */
export function selfAnyScore(seq) {
  return localAlignScore(seq, reverseComplement(seq));
}

/**
 * Primer3-style 3'-anchored (END) self-complementarity: the best GLOBAL
 * alignment score in which the primer's 3'-terminal base is paired
 * complementarily with a base of a second anti-parallel copy of the primer.
 * The second copy is walked 3'→5' (anti-parallel register) and stored as
 * complements so that plain sequence identity marks a pair. Threshold in
 * Primer3: 3.0.
 */
export function selfEndScore(seq) {
  const n = seq.length;
  if (n < 2) return 0;
  // Equivalent to the old per-j loop — for every j whose base pairs with the
  // terminal base, align seq[0..n-2] globally against the anti-parallel copy
  // with that one position deleted — but done as one O(n^2) DP instead of n
  // alignments (O(n^3)). The second sequence here is the full reverse
  // complement; a "deleted" column is one where a partner position is matched
  // to a gap, which is allowed exactly once and only at a base that pairs with
  // the terminal one. The extra GAP is the deleted column's own cost; add it
  // back, then the +1 for the terminal pair itself.
  const GAP = -0.25;
  const NEG = -Infinity;
  const partnerBase = COMPLEMENT[seq[n - 1]];
  const head = seq.slice(0, n - 1);
  const reverse = reverseComplement(seq);
  let prevNo = new Float64Array(n + 1).fill(NEG);
  let prevYes = new Float64Array(n + 1).fill(NEG);
  prevNo[0] = 0;
  for (let q = 1; q <= n; q++) {
    prevNo[q] = prevNo[q - 1] + GAP;
    prevYes[q] = prevYes[q - 1] + GAP;
    if (seq[n - q] === partnerBase) prevYes[q] = Math.max(prevYes[q], prevNo[q - 1] + GAP);
  }
  for (let i = 1; i <= n - 1; i++) {
    const curNo = new Float64Array(n + 1).fill(NEG);
    const curYes = new Float64Array(n + 1).fill(NEG);
    curNo[0] = prevNo[0] + GAP;
    curYes[0] = prevYes[0] + GAP;
    for (let q = 1; q <= n; q++) {
      const substitution = head[i - 1] === reverse[q - 1] ? 1 : -1;
      curNo[q] = Math.max(prevNo[q - 1] + substitution, prevNo[q] + GAP, curNo[q - 1] + GAP);
      curYes[q] = Math.max(prevYes[q - 1] + substitution, prevYes[q] + GAP, curYes[q - 1] + GAP);
      if (seq[n - q] === partnerBase) curYes[q] = Math.max(curYes[q], curNo[q - 1] + GAP);
    }
    prevNo = curNo;
    prevYes = curYes;
  }
  if (!Number.isFinite(prevYes[n])) return 0;
  return prevYes[n] - GAP + 1.0;
}

/**
 * Hairpin stability as a folding Tm: enumerate stems (3-8 bp, perfectly
 * complementary arms) with loops of 3-10 bases, compute the stem duplex NN
 * thermodynamics, fold a loop entropy penalty (≈ 3.4 kcal/mol initiation +
 * 0.4 kcal/mol per extra loop base, folded into ΔS) and convert with the same
 * duplex-Tm formula as primerTm at concentration `ctMolar`. Returns the top
 * hairpins sorted by Tm (highest first).
 */
export function hairpinThermo(seq, ctMolar = 5e-7) {
  const rc = reverseComplement(seq);
  const found = [];
  for (let loop = 3; loop <= 10; loop++) {
    for (let stem = 3; stem <= 8; stem++) {
      const span = 2 * stem + loop;
      if (span > seq.length) continue;
      for (let start = 0; start + span <= seq.length; start++) {
        const arm1 = seq.slice(start, start + stem);
        const arm2 = seq.slice(start + stem + loop, start + span);
        if (reverseComplement(arm1) !== arm2) continue;
        const { dh, ds } = duplexThermo(arm1);
        // loop entropy penalty as a ΔG(37°C) folded into ΔS
        const loopDg = 3.4 + 0.4 * Math.max(0, loop - 3);
        const dsLoop = ds + (loopDg * 1000) / THERMO_CELSIUS;
        const tm = duplexTmFromThermo({ dh, ds: dsLoop }, ctMolar);
        found.push({
          start: start + 1,
          stem,
          loop,
          tm: Math.round(tm * 100) / 100,
          dg37_kcal: Math.round(deltaG37(dh, dsLoop) * 100) / 100,
        });
      }
    }
  }
  found.sort((a, b) => b.tm - a.tm);
  return found;
}

/**
 * Primer3-style primer-dimer analysis: the melting temperature of the most
 * stable duplex between two primers, computed with the NN parameters over the
 * longest perfectly complementary stretch of every relative alignment. In the
 * anti-parallel duplex geometry p1[i] must EQUAL RC(p2)[i], so runs of
 * identity between p1 and RC(p2) are the complementary duplexes. Returns
 * { any_tm, end_tm } where `end_tm` only counts duplexes that include one of
 * the primers' 3' ends (the extension-relevant case). Thresholds in Primer3:
 * 47 °C for both.
 */
export function dimerThermo(p1, p2, ctMolar = 5e-7) {
  const rc2 = reverseComplement(p2);
  let anyTm = 0;
  let endTm = 0;
  // a[i] === b[i] marks a complementary pair (see above). `p1ThreeAtEnd` is
  // true when a's last base is p1's 3' end; `p2ThreeAtStart` is true when
  // b's first base is RC(p2)[0] (the complement of p2's 3' end).
  const consider = (a, b, p1ThreeAtEnd, p2ThreeAtStart) => {
    const span = Math.min(a.length, b.length);
    let i = 0;
    while (i < span) {
      if (a[i] !== b[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j < span && a[j] === b[j]) j++;
      if (j - i >= 3) {
        const { dh, ds } = duplexThermo(a.slice(i, j));
        const tm = duplexTmFromThermo({ dh, ds }, ctMolar);
        if (tm > anyTm) anyTm = tm;
        const includesP1Three = p1ThreeAtEnd && j === a.length;
        const includesP2Three = p2ThreeAtStart && i === 0;
        if ((includesP1Three || includesP2Three) && tm > endTm) endTm = tm;
      }
      i = j;
    }
  };
  for (let offset = 0; offset < p1.length; offset++) {
    consider(p1.slice(offset), rc2, true, true);
  }
  for (let offset = 0; offset < rc2.length; offset++) {
    consider(p1, rc2.slice(offset), true, offset === 0);
  }
  return { any_tm: Math.round(anyTm * 100) / 100, end_tm: Math.round(endTm * 100) / 100 };
}

/**
 * Primer3-style 3'-end stability: ΔG(37 °C) in kcal/mol of the duplex formed
 * by the last five 3' bases (NN parameters, terminal corrections included).
 * More negative = more stable 3' end. Primer3's default limit is 9.0 kcal/mol.
 */
export function endStability5(seq) {
  const tail = seq.slice(-5);
  const { dh, ds } = duplexThermo(tail);
  return Math.round(deltaG37(dh, ds) * 100) / 100;
}

/** Number of G/C bases among the last five 3' bases (Primer3 PRIMER_MAX_END_GC). */
export function endGcCount5(seq) {
  const tail = seq.slice(-5);
  let count = 0;
  for (const base of tail) {
    if (base === 'G' || base === 'C') count++;
  }
  return count;
}

// ── qPCR ────────────────────────────────────────────────────────────────────

function mean(values) {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function sd(values) {
  if (values.length < 2) return 0;
  const m = mean(values);
  const variance = values.reduce((sum, v) => sum + (v - m) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

export function analyzeQpcr({ targetTreated, targetControl, referenceTreated, referenceControl, efficiency = 2.0 }) {
  const all = [targetTreated, targetControl, referenceTreated, referenceControl];
  for (const values of all) {
    if (!Array.isArray(values) || values.length === 0) throw new MolbioInputError('all Ct lists must be non-empty arrays of numbers');
    for (const v of values) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) {
        throw new MolbioInputError(`Ct values must be positive finite numbers, got ${JSON.stringify(v)}`);
      }
    }
  }
  const tt = mean(targetTreated);
  const tc = mean(targetControl);
  const rt = mean(referenceTreated);
  const rc = mean(referenceControl);
  const deltaTreated = tt - rt;
  const deltaControl = tc - rc;
  const ddct = deltaTreated - deltaControl;
  const fold = efficiency ** -ddct;
  const round = (v) => Math.round(v * 10000) / 10000;
  return {
    target_treated_mean: round(tt), target_treated_sd: round(sd(targetTreated)),
    target_control_mean: round(tc), target_control_sd: round(sd(targetControl)),
    reference_treated_mean: round(rt), reference_treated_sd: round(sd(referenceTreated)),
    reference_control_mean: round(rc), reference_control_sd: round(sd(referenceControl)),
    delta_ct_treated: round(deltaTreated),
    delta_ct_control: round(deltaControl),
    delta_delta_ct: round(ddct),
    fold_change: round(fold),
  };
}

// ── methylation sensitivity and double-digest buffer compatibility (v17) ────
//
// Both tables are small published reference data sets, transcribed from the
// standard supplier tables (New England Biolabs and the REBASE-derived summaries
// every molecular-biology bench book reprints). They are a QUICK REFERENCE, not
// an authority: suppliers add/retire buffers and re-measure methylation
// sensitivity, so every derived result carries the note
// `METHYLATION_DATA_NOTE` / `BUFFER_DATA_NOTE` and callers must present these
// values as "check against the supplier's current table".
//
// The methylation table was re-derived from REBASE per-enzyme records in 0.16.0
// after a benchmark finding (see the block comment on `METHYLATION_SENSITIVITY`
// and `build/rebase-audit.mjs`); the buffer table is still hand-transcribed.

/** Note attached to every methylation-derived result. */
export const METHYLATION_DATA_NOTE = 'Methylation sensitivity is a curated quick reference checked against REBASE per-enzyme records and the NEB catalogue (build/rebase-audit.mjs re-dumps the evidence): dam/dcm blocking depends on the enzyme lot and the methylation state of the DNA — verify against the supplier\'s current table before choosing an enzyme.';

/** Note attached to every buffer-derived result. */
export const BUFFER_DATA_NOTE = 'Buffer compatibility is a hand-transcribed quick reference for the NEB buffer series; suppliers change buffer formulations, so confirm against the current supplier table (or run a pilot digest) before committing to a double digest.';

/**
 * Dam (GATC) and Dcm (CCWGG) are the two methylation marks a standard E. coli
 * cloning host puts on its own DNA, and they are the ones that silently block a
 * digest: an enzyme reported `blocked` here will not cut DNA prepared from a
 * dam+/dcm+ strain. `sensitive` = impaired but not necessarily abolished.
 */
export const METHYLATION_SITES = {
  dam: {
    site: 'GATC',
    label: 'Dam (GATC) — GATC methylated at the adenine by DNA adenine methyltransferase',
  },
  dcm: {
    site: 'CCWGG',
    label: 'Dcm (CCWGG) — the internal cytosine of CCWGG is methylated',
  },
};

/**
 * Enzyme → methylation marks it is sensitive to.
 * `blocked`: does not cut that methylated site. `sensitive`: cutting impaired
 * (overlapping-site / partial-digest cases are the usual reason).
 *
 * ── How an entry here is actually used (0.16.0) ─────────────────────────────
 * This table is a list of ENZYMES WORTH CHECKING, not a list of sites. The
 * `methylationSites` / `methylationImpact` pair scans the sequence for the real
 * Dam (GATC) and Dcm (CCWGG) sites and reports an enzyme only when one of those
 * sites **overlaps that enzyme's own recognition site**. So an enzyme whose site
 * merely *contains* the letters GATC is only reported when a genuine GATC is
 * present — and for the enzymes below whose site does contain GATC (BclI,
 * BstYI, BglII) that is precisely the intended behaviour.
 *
 * ── The 0.16.0 correction ───────────────────────────────────────────────────
 * The previous table over-reported Dam/Dcm sensitivity, and the pattern is now
 * diagnosable: an entry was written whenever the enzyme's RECOGNITION SITE
 * *contained* the methylase site, without checking whether the enzyme tolerates
 * the methylated base. 15 of 29 entries disagreed with the sources. The
 * distinction only matters for the enzymes that fail it, because for the others
 * the overlap check above already gates the report:
 *
 *   - **BamHI is the benchmark's own finding** (`benchmark/README.md`): GGATCC
 *     does contain GATC, but REBASE's record for BamHI on Dam-methylated phage
 *     and plasmid DNA is a *cleavage* (MS#909, tested on "Dam methylated phage
 *     and plasmid DNAs"), and the NEB catalogue lists BamHI as "Not sensitive to
 *     dam, dcm or mammalian CpG methylation". A BamHI mutant that *requires*
 *     N6-methyladenine for cleavage has even been isolated
 *     (J Mol Biol 285:1525, 1999). Site containment is not inhibition — it only
 *     means a methylated base *can* be presented to the enzyme.
 *   - **EcoRV cannot overlap a Dam site at all.** GATATC contains no GATC and no
 *     CCWGG, and no flanking base can create one (checked exhaustively in
 *     build/rebase-audit.mjs), so `blocked: ['dam'], sensitive: ['dcm']` was
 *     unreachable-but-wrong: it could only fire through a GATC that happens to
 *     sit next to a GATATC, where the mark is not in the enzyme's site.
 *   - The same "site contains it, therefore sensitive" mistake produced the
 *     removed MluI/PvuII/XhoI (dam) and KpnI/NaeI/BstNI/SacI (dcm) entries.
 *     KpnI is the instructive one: the Dcm sensitivity belongs to its
 *     isoschizomer Acc65I/Asp718, not to KpnI.
 *   - **HincII** was removed on the same reasoning as EcoRV: `GTYRAC` cannot
 *     contain `CCWGG`, `build/rebase-audit.mjs` finds no `m4` record for it at
 *     all, and the only HincII records REBASE carries are `m6` — so the
 *     `dcm: sensitive` claim was unsupported rather than merely overstated.
 *     (SmaI and ScaI are the contrast case and were KEPT despite also being
 *     unable to contain `CCWGG` in their own site: each has explicit REBASE
 *     records for the Dcm modification — six alternating impaired/not-cut for
 *     SmaI, a not-cut for ScaI — i.e. evidence, not inference. PspGI and SexAI
 *     are likewise kept on NEB's explicit "blocked by dcm methylation" chart,
 *     and SexAI's `ACCWGGT` in fact contains `CCWGG` outright.)
 *   - **BspHI** was over-stated rather than wrong: REBASE carries both a
 *     "not cut" and a "cut" record for it (MS#770 vs #935), and NEB describes it
 *     as "impaired", so it moved from `blocked` to `sensitive`.
 *
 * Entries deliberately NOT changed, to avoid over-correcting in the other
 * direction: **BglII and BstYI** (whose sites do contain GATC, and which REBASE
 * records as impaired on hemimethylated *and* fully Dam-methylated substrates —
 * MS#2329/#1168 and #2380/#2381/#835), **SmaI** (six Dcm records alternating
 * impaired/not-cut — genuine context dependence), **ScaI** (a not-cut record
 * under m4), and **AvaII/SexAI/StuI/ApaI** (each backed by its own m4 not-cut or
 * NEB "blocked by overlapping dcm methylation" record).
 *
 * KNOWN AUDIT OUTPUT, not a defect: `build/rebase-audit.mjs` reports **PspGI**
 * and **SexAI** as having no `m4` record of their own, because REBASE's page for
 * each happens to carry none. Both are nonetheless corrected Dcm entries and
 * both are structurally sound — PspGI's site *is* `CCWGG`, and SexAI's
 * `ACCWGGT` contains `CCWGG` — and NEB's chart lists both as "blocked by dcm
 * methylation". Treat those two as an expected line in the audit, not as a
 * claim to remove.
 *
 * `build/rebase-audit.mjs` dumps REBASE's per-enzyme records (and writes
 * `build/rebase-audit.json`) so this table can be re-checked without
 * re-transcribing it; it does NOT settle verdicts, because those pages carry
 * many disagreeing records per enzyme. Run it after any edit here.
 */
export const METHYLATION_SENSITIVITY = {
  // Dam: the recognition site is Dam-blocked only via an overlapping GATC —
  // for these enzymes that overlap is created by the flanking bases, not by the
  // site itself (ATCGAT+C, TCTAGA+TC, TCGCGA+A, TCGA+N, TCCGGA+TC), which is
  // exactly why the sequence overlap check has to exist.
  ClaI: { blocked: ['dam'] },
  XbaI: { blocked: ['dam'] },
  MboI: { blocked: ['dam'] },
  BclI: { blocked: ['dam'] },
  HphI: { blocked: ['dam'] },
  NruI: { blocked: ['dam'] },
  TaqI: { blocked: ['dam'] },
  BspEI: { blocked: ['dam'] },
  // Dam-impaired (the sites themselves contain GATC / RGATCY, and REBASE records
  // impaired cutting rather than a clean block).
  BstYI: { sensitive: ['dam'] },
  BglII: { sensitive: ['dam'] },
  BspHI: { sensitive: ['dam'] },
  // Dcm: blocked through an overlapping CCWGG.
  AvaII: { blocked: ['dcm'] },
  EcoRII: { blocked: ['dcm'] },
  StuI: { blocked: ['dcm'] },
  ApaI: { blocked: ['dcm'] },
  PspGI: { blocked: ['dcm'] },
  SexAI: { blocked: ['dcm'] },
  // Dcm-impaired (each has an explicit not-cut/impaired REBASE record AND a site
  // that a CCWGG can overlap in context: SmaI's six m4 records alternate
  // impaired/not-cut, ScaI has a not-cut record under m4).
  SmaI: { sensitive: ['dcm'] },
  ScaI: { sensitive: ['dcm'] },
};

/**
 * Standard NEB buffer series (the modern colour-coded set), by NaCl content.
 * `r1.1`/`r2.1`/`r3.1`/`cutsmart` share one instruction sheet; the legacy
 * H/O/N buffers are kept because bench protocols still cite them, but
 * `legacy: true` marks them so recommendations can prefer the current set.
 */
export const BUFFERS = {
  'r1.1': { label: 'NEBuffer r1.1', nacl_mm: 50 },
  'r2.1': { label: 'NEBuffer r2.1', nacl_mm: 50 },
  'r3.1': { label: 'NEBuffer r3.1', nacl_mm: 100 },
  cutsmart: { label: 'CutSmart', nacl_mm: 50 },
  h: { label: 'NEBuffer H (legacy)', nacl_mm: 50, legacy: true },
  o: { label: 'NEBuffer O (legacy)', nacl_mm: 50, legacy: true },
  n: { label: 'NEBuffer N (legacy)', nacl_mm: 0, legacy: true },
};

const BUFFER_ORDER = Object.keys(BUFFERS);

/**
 * Enzymes that are active in every buffer of the standard series: they can
 * never make a double digest incompatible, so they are omitted from the table
 * and treated as universally compatible.
 */
const ANY_BUFFER_ENZYMES = ['BamHI', 'BglII', 'EcoRI', 'HindIII', 'NdeI', 'NheI', 'PstI', 'SacI', 'SalI', 'ScaI', 'SpeI', 'XbaI', 'XhoI'];

/** Enzymes whose activity the table covers (plus {@link ANY_BUFFER_ENZYMES}). */
const ENZYME_BUFFERS = {
  AgeI: ['r1.1', 'cutsmart'],
  ApaI: ['cutsmart'],
  AscI: ['r3.1', 'cutsmart'],
  AvrII: ['r1.1', 'cutsmart'],
  BclI: ['r2.1', 'r3.1', 'cutsmart'],
  BstBI: ['r2.1', 'cutsmart'],
  BstEII: ['r2.1', 'r3.1', 'cutsmart'],
  BstXI: ['r3.1'],
  Bsu36I: ['r2.1', 'r3.1', 'cutsmart'],
  ClaI: ['r1.1', 'cutsmart'],
  DraI: ['r1.1', 'cutsmart'],
  EagI: ['r1.1', 'r3.1', 'cutsmart'],
  EcoNI: ['r3.1', 'cutsmart'],
  EcoRV: ['r2.1', 'r3.1', 'cutsmart'],
  FseI: ['r3.1', 'cutsmart'],
  HpaI: ['r1.1', 'cutsmart'],
  KpnI: ['r1.1', 'cutsmart'],
  MfeI: ['r1.1', 'cutsmart'],
  MluI: ['r1.1', 'r3.1', 'cutsmart'],
  NcoI: ['r1.1', 'r2.1', 'r3.1', 'cutsmart'],
  NotI: ['r3.1', 'cutsmart'],
  NruI: ['r3.1', 'cutsmart'],
  NsiI: ['r2.1', 'r3.1', 'cutsmart'],
  PacI: ['r1.1', 'cutsmart'],
  PmeI: ['r1.1', 'cutsmart'],
  PmlI: ['r3.1', 'cutsmart'],
  PshAI: ['r3.1', 'cutsmart'],
  PspOMI: ['r1.1', 'cutsmart'],
  PvuII: ['r1.1', 'r2.1', 'r3.1', 'cutsmart'],
  RsrII: ['r1.1', 'cutsmart'],
  SacII: ['r1.1', 'cutsmart'],
  SbfI: ['r3.1', 'cutsmart'],
  SexAI: ['r1.1', 'cutsmart'],
  SfiI: ['r1.1', 'cutsmart'],
  SgrAI: ['r1.1', 'cutsmart'],
  SmaI: ['r1.1', 'cutsmart'],
  SphI: ['r2.1', 'cutsmart'],
  StuI: ['r1.1', 'cutsmart'],
  XmaI: ['r1.1', 'cutsmart'],
  XmnI: ['r2.1', 'r3.1', 'cutsmart'],
  AatII: ['r1.1', 'r2.1', 'r3.1', 'cutsmart'],
  Acc65I: ['r1.1', 'cutsmart'],
  AflII: ['r2.1', 'cutsmart'],
  AleI: ['r1.1', 'cutsmart'],
  AseI: ['r1.1', 'r3.1', 'cutsmart'],
  BglI: ['r1.1', 'r3.1', 'cutsmart'],
  BmtI: ['r1.1', 'r2.1', 'cutsmart'],
  BsaAI: ['r2.1', 'cutsmart'],
  BspEI: ['r1.1', 'r2.1', 'r3.1', 'cutsmart'],
  BsrGI: ['r2.1', 'cutsmart'],
  BssHII: ['r1.1', 'r3.1', 'cutsmart'],
  BstAPI: ['r2.1', 'r3.1', 'cutsmart'],
  BstYI: ['r2.1', 'cutsmart'],
  BstZ17I: ['r3.1', 'cutsmart'],
  BtgI: ['r1.1', 'r2.1', 'cutsmart'],
  DraIII: ['r2.1', 'r3.1', 'cutsmart'],
  FspI: ['r1.1', 'r2.1', 'r3.1', 'cutsmart'],
  HincII: ['r1.1', 'r2.1', 'r3.1', 'cutsmart'],
  KasI: ['r2.1', 'cutsmart'],
  MscI: ['r1.1', 'cutsmart'],
  NaeI: ['r1.1', 'r3.1', 'cutsmart'],
  NarI: ['r1.1', 'cutsmart'],
  NgoMIV: ['r3.1', 'cutsmart'],
  PaeR7I: ['r1.1', 'cutsmart'],
  PciI: ['r1.1', 'r2.1', 'r3.1', 'cutsmart'],
  PluTI: ['r3.1', 'cutsmart'],
  PpuMI: ['r1.1', 'cutsmart'],
  PsiI: ['r1.1', 'cutsmart'],
  PvuI: ['r2.1', 'r3.1', 'cutsmart'],
  SfoI: ['r1.1', 'r2.1', 'cutsmart'],
  SnaBI: ['r1.1', 'r2.1', 'r3.1', 'cutsmart'],
  SrfI: ['r1.1', 'cutsmart'],
  SspI: ['r2.1', 'r3.1', 'cutsmart'],
  TspMI: ['r1.1', 'cutsmart'],
  XcmI: ['r2.1', 'r3.1', 'cutsmart'],
  ZraI: ['r1.1', 'r3.1', 'cutsmart'],
  BsaI: ['r1.1', 'cutsmart'],
  BsmBI: ['r3.1', 'cutsmart'],
  Esp3I: ['r3.1', 'cutsmart'],
  BbsI: ['r1.1', 'cutsmart'],
  BspQI: ['r3.1', 'cutsmart'],
  SapI: ['r1.1', 'cutsmart'],
  LguI: ['r1.1', 'cutsmart'],
  PaqCI: ['r1.1', 'r3.1', 'cutsmart'],
  AarI: ['r1.1', 'r3.1', 'cutsmart'],
  BfuAI: ['r3.1', 'cutsmart'],
  BveI: ['r3.1', 'cutsmart'],
  BtgZI: ['r3.1', 'cutsmart'],
  BsmFI: ['r3.1', 'cutsmart'],
  FokI: ['r1.1', 'cutsmart'],
};

/** Buffers one enzyme is active in, or undefined when the table does not cover it. */
function enzymeBuffers(name) {
  if (!Object.hasOwn(ENZYMES, name)) {
    throw new MolbioInputError(`unknown enzyme ${JSON.stringify(name)}; available: ${ENZYME_NAMES.join(', ')}`);
  }
  if (ANY_BUFFER_ENZYMES.includes(name)) return BUFFER_ORDER.slice();
  const entry = ENZYME_BUFFERS[name];
  return entry === undefined ? undefined : [...entry];
}

/** Buffers every enzyme in `names` is active in (order of {@link BUFFERS}). */
export function sharedBuffers(names) {
  const known = names.map((name) => enzymeBuffers(name));
  return BUFFER_ORDER.filter((buffer) => known.every((list) => list === undefined || list.includes(buffer)));
}

/** Enzymes whose buffer activity the table does not cover (empty when covered). */
export function enzymesMissingBufferData(names) {
  return names.filter((name) => enzymeBuffers(name) === undefined);
}

/**
 * Every Dam/Dcm site in `seq`, with the enzymes whose recognition site overlaps
 * it (the enzymes most likely to be affected by that particular mark).
 * @returns {Array<{mark, site, start, sequence, strand, overlapping_enzymes}>}
 */
export function methylationSites(seq, marks = Object.keys(METHYLATION_SITES)) {
  const out = [];
  const rc = reverseComplement(seq);
  const enzymeNames = Object.keys(ENZYMES);
  // Build the per-mark enzyme subset and the per-enzyme hit list ONCE. The old
  // loop re-ran findAllMatches for every (mark site x sensitive enzyme), a
  // quadratic rescan: 1440 bp took 230 ms and grew ~4x per doubling.
  const sensitiveByMark = new Map();
  for (const mark of marks) {
    if (METHYLATION_SITES[mark] === undefined) throw new MolbioInputError(`unknown methylation mark ${JSON.stringify(mark)}; available: ${Object.keys(METHYLATION_SITES).join(', ')}`);
    sensitiveByMark.set(mark, enzymeNames.filter((name) => {
      const sensitivity = METHYLATION_SENSITIVITY[name];
      if (sensitivity === undefined) return false;
      return (sensitivity.blocked ?? []).includes(mark) || (sensitivity.sensitive ?? []).includes(mark);
    }));
  }
  const hitCache = new Map();
  const hitsOf = (name) => {
    let cached = hitCache.get(name);
    if (cached === undefined) {
      const pattern = enzymePattern(name).pattern;
      cached = {
        pattern,
        starts: [
          ...findAllMatches(seq, pattern).map((hit) => hit.start),
          ...findAllMatches(seq, reverseComplement(pattern)).map((hit) => hit.start),
        ].sort((a, b) => a - b),
      };
      hitCache.set(name, cached);
    }
    return cached;
  };
  for (const mark of marks) {
    const definition = METHYLATION_SITES[mark];
    const found = [];
    for (const hit of findAllMatches(seq, definition.site)) {
      found.push({ strand: 'top', start: hit.start, sequence: hit.sequence, span: [hit.start, hit.end] });
    }
    // GATC is palindromic (the same site), but a non-palindromic mark such as
    // CCWGG must also be found on the bottom strand.
    if (reverseComplement(definition.site) !== definition.site) {
      for (const hit of findAllMatches(rc, definition.site)) {
        const start = seq.length - (hit.start + hit.sequence.length);
        found.push({ strand: 'bottom', start, sequence: seq.slice(start, start + hit.sequence.length), span: [start, start + hit.sequence.length - 1] });
      }
    }
    found.sort((a, b) => a.start - b.start || (a.strand === 'top' ? -1 : 1));
    const sensitiveNames = sensitiveByMark.get(mark);
    for (const site of found) {
      const overlapping = [];
      for (const name of sensitiveNames) {
        // Recognition-event overlap, not "cut position overlap": what matters is
        // whether the methylated base sits inside the enzyme's own site.
        const { pattern, starts } = hitsOf(name);
        // The starts are sorted, so an overlap query is a binary search for the
        // first start that could reach the mark site: start >= span[0]-len+1.
        // Re-scanning with .some() made every (site x enzyme) pair linear in the
        // number of enzyme hits (quadratic on repetitive GATC templates).
        const lowestStart = site.span[0] - pattern.length + 1;
        let low = 0;
        let high = starts.length;
        while (low < high) {
          const mid = (low + high) >> 1;
          if (starts[mid] < lowestStart) low = mid + 1; else high = mid;
        }
        if (low < starts.length && starts[low] <= site.span[1]) overlapping.push(name);
      }
      out.push({
        mark,
        site: definition.site,
        start: site.start + 1,
        sequence: site.sequence,
        strand: site.strand,
        overlapping_enzymes: overlapping.sort(),
      });
    }
  }
  return out.sort((a, b) => a.start - b.start || a.mark.localeCompare(b.mark));
}

/**
 * Which of `names` are blocked / impaired by a Dam or Dcm site in `seq`.
 * An enzyme appears under `blocked` only when the methylated site it is
 * sensitive to actually overlaps one of its own recognition sites — a Dam site
 * elsewhere in the sequence does not affect it.
 */
export function methylationImpact(seq, names, { marks = ['dam', 'dcm'] } = {}) {
  const sites = methylationSites(seq, marks);
  const sensitive = names.filter((name) => Object.hasOwn(METHYLATION_SENSITIVITY, name));
  const blocked = [];
  const impaired = [];
  for (const name of sensitive) {
    const sensitivity = METHYLATION_SENSITIVITY[name];
    const overlapping = new Set(sites.filter((site) => site.overlapping_enzymes.includes(name)).map((site) => site.mark));
    const marked = (sensitivity.blocked ?? []).filter((mark) => overlapping.has(mark));
    const partial = (sensitivity.sensitive ?? []).filter((mark) => overlapping.has(mark));
    if (marked.length > 0) blocked.push({ enzyme: name, marks: marked });
    else if (partial.length > 0) impaired.push({ enzyme: name, marks: partial });
  }
  return {
    sites,
    blocked,
    impaired,
    checked: names,
    not_in_table: names.filter((name) => !Object.hasOwn(METHYLATION_SENSITIVITY, name)),
  };
}

/**
 * Combined digest of two enzymes on one sequence, reporting the fragments each
 * enzyme gives alone and the combined fragment set, so a double digest can be
 * read off the same call as the single digests.
 */
export function doubleDigest(seq, first, second, circular) {
  if (first === second) throw new MolbioInputError('a double digest needs two different enzymes; use molbio_restriction_sites for a single enzyme');
  const single = (name) => {
    const cuts = enzymeCuts(seq, name, circular === true);
    return {
      name,
      cut_positions: cuts.map((cut) => cut.cut_position + 1),
      fragments: fragmentSizes(seq.length, [...new Set(cuts.map((cut) => cut.cut_position))], circular === true),
    };
  };
  const a = single(first);
  const b = single(second);
  const combined = [...new Set([...a.cut_positions.map((p) => p - 1), ...b.cut_positions.map((p) => p - 1)])].sort((x, y) => x - y);
  return {
    first: a,
    second: b,
    combined_cut_positions: combined.map((position) => position + 1),
    combined_fragments: fragmentSizes(seq.length, combined, circular === true),
  };
}

// ── lab math ────────────────────────────────────────────────────────────────

export function labMath(operation, inputs) {
  const num = (key, label) => {
    const value = inputs[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new MolbioInputError(`${label} must be a finite number`);
    return value;
  };
  if (operation === 'dilution') {
    const given = ['c1', 'v1', 'c2', 'v2'].filter((key) => inputs[key] !== undefined && inputs[key] !== null);
    if (given.length !== 3) throw new MolbioInputError('dilution needs exactly 3 of {c1, v1, c2, v2} to solve the fourth');
    const c1 = inputs.c1 !== undefined && inputs.c1 !== null ? num('c1', 'c1') : null;
    const v1 = inputs.v1 !== undefined && inputs.v1 !== null ? num('v1', 'v1') : null;
    const c2 = inputs.c2 !== undefined && inputs.c2 !== null ? num('c2', 'c2') : null;
    const v2 = inputs.v2 !== undefined && inputs.v2 !== null ? num('v2', 'v2') : null;
    let result, unit, detail;
    if (c1 === null) {
      result = (c2 * v2) / v1; unit = 'concentration units'; detail = `c1 = c2·v2/v1 = ${c2}·${v2}/${v1}`;
    } else if (v1 === null) {
      result = (c2 * v2) / c1; unit = 'volume units'; detail = `v1 = c2·v2/c1 = ${c2}·${v2}/${c1}`;
    } else if (c2 === null) {
      result = (c1 * v1) / v2; unit = 'concentration units'; detail = `c2 = c1·v1/v2 = ${c1}·${v1}/${v2}`;
    } else {
      result = (c1 * v1) / c2; unit = 'volume units'; detail = `v2 = c1·v1/c2 = ${c1}·${v1}/${c2}`;
    }
    if (!Number.isFinite(result)) throw new MolbioInputError('dilution produced a non-finite result; check the three given values');
    return { result: Math.round(result * 100000) / 100000, unit, detail };
  }
  if (operation === 'molarity') {
    const massMg = num('mass_mg', 'mass_mg');
    const mw = num('mw_g_per_mol', 'mw_g_per_mol');
    const volumeMl = num('volume_ml', 'volume_ml');
    if (mw <= 0 || volumeMl <= 0) throw new MolbioInputError('mw_g_per_mol and volume_ml must be positive');
    const molarity = (massMg / mw / volumeMl) * 1000; // mM
    return { result: Math.round(molarity * 10000) / 10000, unit: 'mM', detail: `mM = mass(mg)·1000 / (MW·volume(mL))` };
  }
  if (operation === 'copy_number') {
    const massNg = num('mass_ng', 'mass_ng');
    const lengthBp = num('length_bp', 'length_bp');
    if (lengthBp <= 0) throw new MolbioInputError('length_bp must be positive');
    const avogadro = 6.02214076e23;
    const copies = (massNg * 1e-9 * avogadro) / (lengthBp * 660);
    return { result: Math.round(copies * 100) / 100, unit: 'copies', detail: `copies = mass(g)·N_A / (bp·660)` };
  }
  throw new MolbioInputError(`unknown operation ${JSON.stringify(operation)}`);
}


// ── shared small helpers ─────────────────────────────────────────────────────
// These used to be copied into several analysis modules. They live here so the
// copies cannot drift; callers import this one definition instead.

/** Hamming distance over the common prefix (callers pass equal-length windows). */
export function hamming(a, b) {
  let distance = 0;
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) distance++;
  }
  return distance;
}

/** GC percentage of unambiguous A/C/G/T bases (unrounded; 0 for an empty sample). */
export function gcPercentOf(sequence) {
  let gc = 0;
  let at = 0;
  for (const base of sequence) {
    if (base === 'G' || base === 'C') gc++;
    else if (base === 'A' || base === 'T') at++;
  }
  return gc + at === 0 ? 0 : (gc / (gc + at)) * 100;
}

/** Linear-interpolation percentile over an ALREADY SORTED array. */
export function percentile(sortedValues, fraction) {
  if (sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) return sortedValues[0];
  const position = (sortedValues.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sortedValues[lower];
  return sortedValues[lower] + (sortedValues[upper] - sortedValues[lower]) * (position - lower);
}

/**
 * Index of every canonical k-mer of seq (a window with an IUPAC-ambiguous base
 * is skipped: it may or may not pair). Map value is the list of 0-based starts.
 */
export function buildKmerIndex(seq, k) {
  if (!Number.isInteger(k) || k < 1) throw new MolbioInputError(`k must be a positive integer (got ${String(k)})`);
  const index = new Map();
  for (let start = 0; start + k <= seq.length; start++) {
    const key = seq.slice(start, start + k);
    if (![...key].every((base) => DNA_BASES.has(base))) continue;
    const list = index.get(key);
    if (list === undefined) index.set(key, [start]);
    else list.push(start);
  }
  return index;
}

/** Round to one decimal place. */
export function round1(value) {
  return Math.round(value * 10) / 10;
}

/** Round to two decimal places. */
export function round2(value) {
  return Math.round(value * 100) / 100;
}

/** selfAnyScore for structurally unsafe input: 0 rather than throwing. */
export function safeSelfAny(seq) {
  try {
    return selfAnyScore(seq);
  } catch {
    return 0;
  }
}

/** selfEndScore for structurally unsafe input: 0 rather than throwing. */
export function safeSelfEnd(seq) {
  try {
    return selfEndScore(seq);
  } catch {
    return 0;
  }
}

/** Most stable hairpin Tm, or 0 when the sequence cannot be folded. */
export function safeHairpinTm(seq, ctMolar) {
  try {
    const hairpins = hairpinThermo(seq, ctMolar);
    return hairpins.length === 0 ? 0 : hairpins[0].tm;
  } catch {
    return 0;
  }
}
