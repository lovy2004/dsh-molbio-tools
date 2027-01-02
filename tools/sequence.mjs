// dsh-molbio-tools/tools/sequence.mjs — sequence analysis and restriction.

import { screenContamination } from '../contamination.mjs';
import { dotplot, renderDotplot } from '../dotplot.mjs';
import { complement, normalizeSequence, reverseComplement, baseCounts, MolbioInputError, GENETIC_CODES, translateFrames, ENZYME_NAMES, digest, enzymeCatalog } from '../lib.mjs';
import { analyzeMethylation, planDoubleDigest } from '../methylation.mjs';
import { exportFeatures, editSequence } from '../sequence-ops.mjs';
import { RNA_FOLD_LIMITS, foldRnaNussinov, renderRnaStructureSvg } from '../rna-structure.mjs';
import { writeSvgFile } from './picture.mjs';
import { ATTACHED_IMAGE_SCHEMA, PICTURE_OUTPUT_PARAMS, define, imageNote, mergePictureOutputs, requiredString } from './toolkit.mjs';
import { resolveVector } from './vector.mjs';
import { loadSequenceRecords } from './sequence-input.mjs';
import { sanitizeFastaName, wrapFasta, writeTextOutput } from './workspace.mjs';

// ── tools ───────────────────────────────────────────────────────────────────

const reverseComplementTool = define({
  name: 'molbio_reverse_complement',
  description: 'Compute the complement and reverse complement of a DNA/RNA sequence (IUPAC codes supported; whitespace and digits are ignored). The reverse complement of the bottom strand is the top strand — use it to convert between strand conventions or to orient an insert.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('DNA or RNA sequence (IUPAC: A C G T U R Y S W K M B D H V N).'),
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['original', 'complement', 'reverse_complement', 'length', 'gc_percent'],
    properties: {
      original: { type: 'string' },
      complement: { type: 'string' },
      reverse_complement: { type: 'string' },
      length: { type: 'integer' },
      gc_percent: { type: 'number' },
    },
  },
  render(value) {
    return [
      `original (${value.length} bp): ${value.original}`,
      `complement:            ${value.complement}`,
      `reverse complement:    ${value.reverse_complement}`,
      `GC content: ${value.gc_percent}%`,
    ].join('\n');
  },
  execute(args) {
    const seq = normalizeSequence(args.sequence);
    const rev = reverseComplement(seq);
    const { gc, at } = baseCounts(seq);
    const gcPercent = gc + at === 0 ? 0 : Math.round((gc / (gc + at)) * 10000) / 100;
    return {
      original: seq,
      complement: complement(seq),
      reverse_complement: rev,
      length: seq.length,
      gc_percent: gcPercent,
    };
  },
});

const gcTool = define({
  name: 'molbio_gc_content',
  description: 'Compute overall GC content of a sequence and, optionally, per-window GC percentages for non-overlapping windows. Useful for checking amplicons, probes, and sequencing-library inserts.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('DNA/RNA sequence (IUPAC).'),
      window: { type: 'integer', description: 'Optional window size in bp (10–100000) for per-window GC percentages; omit for overall GC only.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'gc_count', 'at_count', 'ambiguous_count', 'gc_percent', 'gc_percent_excluding_ambiguous', 'windows'],
    properties: {
      length: { type: 'integer' },
      gc_count: { type: 'integer' },
      at_count: { type: 'integer' },
      ambiguous_count: { type: 'integer' },
      gc_percent: { type: 'number' },
      gc_percent_excluding_ambiguous: { type: 'number' },
      windows: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'end', 'gc_percent'],
          properties: {
            start: { type: 'integer' },
            end: { type: 'integer' },
            gc_percent: { type: 'number' },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [
      `length: ${value.length} bp`,
      `GC: ${value.gc_count}  AT: ${value.at_count}  ambiguous: ${value.ambiguous_count}`,
      `GC content: ${value.gc_percent}% (${value.gc_percent_excluding_ambiguous}% excluding ambiguous bases)`,
    ];
    if (value.windows.length > 0) {
      lines.push('per-window GC:');
      for (const w of value.windows) lines.push(`  ${w.start}-${w.end}: ${w.gc_percent}%`);
    }
    return lines.join('\n');
  },
  execute(args) {
    const seq = normalizeSequence(args.sequence);
    const { gc, at, n } = baseCounts(seq);
    const windows = [];
    const window = args.window;
    if (window !== undefined) {
      if (!Number.isInteger(window) || window < 10 || window > 100000) {
        throw new MolbioInputError('window must be an integer between 10 and 100000');
      }
      for (let start = 0; start < seq.length; start += window) {
        const end = Math.min(start + window, seq.length);
        const slice = seq.slice(start, end);
        const counts = baseCounts(slice);
        const unambiguous = counts.gc + counts.at;
        windows.push({
          start: start + 1,
          end,
          gc_percent: unambiguous === 0 ? 0 : Math.round((counts.gc / unambiguous) * 10000) / 100,
        });
      }
    }
    const unambiguous = gc + at;
    return {
      length: seq.length,
      gc_count: gc,
      at_count: at,
      ambiguous_count: n,
      gc_percent: seq.length === 0 ? 0 : Math.round((gc / seq.length) * 10000) / 100,
      gc_percent_excluding_ambiguous: unambiguous === 0 ? 0 : Math.round((gc / unambiguous) * 10000) / 100,
      windows,
    };
  },
});

const translateTool = define({
  name: 'molbio_translate',
  description: 'Translate a DNA/RNA sequence in one or more frames and report open reading frames. Choose frames 1/2/3 (forward), -1/-2/-3 (reverse), or all six. Stop codons appear as "*"; an ambiguous codon (N etc.) is one unknown residue, X. With min_orf_aa > 0 the tool also lists ORFs of at least that many amino acids (ATG starts, using the selected genetic code).',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Coding DNA/RNA sequence (IUPAC).'),
      frames: { type: 'string', enum: ['1', '2', '3', '-1', '-2', '-3', 'all'], description: 'Frame(s) to translate; default "all".' },
      code: { type: 'string', enum: GENETIC_CODES, description: 'Genetic code; default "standard".' },
      min_orf_aa: { type: 'integer', description: 'Minimum ORF length in amino acids to report (default 30; 0 disables ORF listing).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['frames', 'orfs'],
    properties: {
      frames: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['frame', 'protein', 'length', 'stops', 'first_stop'],
          properties: {
            frame: { type: 'string' },
            protein: { type: 'string' },
            length: { type: 'integer' },
            stops: { type: 'integer' },
            first_stop: { oneOf: [{ type: 'integer' }, { type: 'null' }] },
          },
        },
      },
      orfs: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['frame', 'start', 'end', 'length_aa', 'sequence'],
          properties: {
            frame: { type: 'string' },
            start: { type: 'integer' },
            end: { type: 'integer' },
            length_aa: { type: 'integer' },
            sequence: { type: 'string' },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [];
    for (const f of value.frames) {
      const first = f.first_stop === null ? 'no stop' : `first stop at template position ${f.first_stop + 1}`;
      lines.push(`frame ${f.frame} (${f.length} aa, ${f.stops} stop(s), ${first}):`);
      lines.push(`  ${f.protein}`);
    }
    if (value.orfs.length > 0) {
      lines.push(`ORFs (>= min_orf_aa):`);
      for (const orf of value.orfs) {
        lines.push(`  frame ${orf.frame}, bases ${orf.start + 1}-${orf.end + 1}, ${orf.length_aa} aa: ${orf.sequence}`);
      }
    }
    return lines.join('\n');
  },
  execute(args) {
    const seq = normalizeSequence(args.sequence);
    const frames = args.frames ?? 'all';
    const validFrames = ['1', '2', '3', '-1', '-2', '-3', 'all'];
    if (!validFrames.includes(frames)) throw new MolbioInputError(`frames must be one of ${validFrames.join(', ')}`);
    const code = args.code ?? 'standard';
    if (!GENETIC_CODES.includes(code)) throw new MolbioInputError(`code must be one of ${GENETIC_CODES.join(', ')}`);
    let minOrf = args.min_orf_aa ?? 30;
    if (!Number.isInteger(minOrf) || minOrf < 0) throw new MolbioInputError('min_orf_aa must be a non-negative integer');
    if (minOrf > 100000) minOrf = 100000;
    const { results, orfs } = translateFrames(seq, frames, code, minOrf);
    return { frames: results, orfs };
  },
});

const restrictionTool = define({
  name: 'molbio_restriction_sites',
  description: 'Find restriction enzyme recognition sites in a sequence and compute the expected digestion fragments (linear or circular). Both strands are searched: a reverse-complement site is reported with its orientation and top-strand cut, and a circular sequence also finds sites that cross the origin. Pass the enzyme names you care about, or ["common"] to scan every enzyme in the built-in table. Cut positions use the standard cut notation of each site (e.g. EcoRI G^AATTC). With ["common"] only the enzymes that actually cut are listed — pass only_cutting: false for the full table, or name the enzymes you care about. Duplicate names are reported once.',
  parameters: {
    type: 'object',
    required: ['sequence', 'enzymes'],
    properties: {
      sequence: requiredString('DNA sequence to digest (IUPAC; ambiguous bases in the sequence are treated as no-match).'),
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzyme names, or ["common"] for all built-in enzymes.' },
      circular: { type: 'boolean', description: 'True for circular DNA (plasmids): fragments wrap around the origin. Default false (linear).' },
      only_cutting: { type: 'boolean', description: 'Report only enzymes that cut at least once. Defaults to true when `enzymes` is ["common"] (the whole table), which otherwise prints 100+ lines of "no sites"; pass false to see the full table.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['circular', 'enzymes'],
    properties: {
      circular: { type: 'boolean' },
      only_cutting: { type: 'boolean' },
      checked: { type: 'integer' },
      enzymes: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'site', 'matches', 'cut_positions', 'fragments'],
          properties: {
            name: { type: 'string' },
            site: { type: 'string' },
            matches: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['start', 'end', 'sequence', 'orientation', 'cut_position'],
                properties: {
                  start: { type: 'integer' },
                  end: { type: 'integer' },
                  sequence: { type: 'string' },
                  orientation: { type: 'string', enum: ['forward', 'reverse'], description: 'forward = the recognition site itself is on the top strand; reverse = its reverse complement is (the enzyme binds the bottom strand).' },
                  cut_position: { type: 'integer', description: '0-based offset of this event\'s top-strand cut (add 1 for the 1-based cut position).' },
                },
              },
            },
            cut_positions: { type: 'array', items: { type: 'integer' } },
            fragments: { type: 'array', items: { type: 'integer' } },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [`digest of ${value.circular ? 'circular' : 'linear'} DNA:`];
    for (const enzyme of value.enzymes) {
      lines.push(`- ${enzyme.name} (${enzyme.site}):`);
      if (enzyme.matches.length === 0) {
        lines.push('    no sites; uncut: 1 fragment');
      } else {
        for (const m of enzyme.matches) lines.push(`    site at ${m.start + 1}-${m.end + 1} (${m.sequence}), cut at ${m.cut_position + 1}${m.orientation === 'reverse' ? ' (reverse strand)' : ''}`);
        lines.push(`    ${enzyme.fragments.length} fragment(s): ${enzyme.fragments.join(', ')} bp`);
      }
    }
    if (value.only_cutting === true && value.checked !== undefined && value.checked > value.enzymes.length) {
      lines.push(`note: showing only the ${value.enzymes.length} of ${value.checked} enzyme(s) that cut; pass only_cutting: false for the full table`);
    }
    return lines.join('\n');
  },
  execute(args) {
    const seq = normalizeSequence(args.sequence);
    let enzymes = args.enzymes;
    if (!Array.isArray(enzymes) || enzymes.length === 0) throw new MolbioInputError('enzymes must be a non-empty array of enzyme names');
    const expandAll = enzymes.length === 1 && enzymes[0] === 'common';
    if (expandAll) {
      enzymes = ENZYME_NAMES;
    } else {
      // Repeated names used to re-scan the whole sequence once per entry: 2000
      // copies of EcoRI on a 200kb template took 18 seconds. One name is one
      // report row, so de-duplicate and cap the list at the table size.
      enzymes = [...new Set(enzymes)];
      if (enzymes.length > ENZYME_NAMES.length) {
        throw new MolbioInputError(`enzymes names at most ${ENZYME_NAMES.length} unique enzymes (got ${enzymes.length} after de-duplication)`);
      }
    }
    const circular = args.circular === true;
    const results = digest(seq, enzymes, circular);
    const onlyCutting = args.only_cutting ?? expandAll;
    const kept = onlyCutting ? results.filter((entry) => entry.cut_positions.length > 0) : results;
    return { circular, enzymes: kept, only_cutting: onlyCutting, checked: results.length };
  },
});

// ── enzyme catalog lookup (v13) ─────────────────────────────────────────────

const ENZYME_CUT_EVENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'orientation', 'cut_position'],
  properties: {
    start: { type: 'integer', description: '1-based start of the recognition site on the top strand.' },
    orientation: { type: 'string', enum: ['forward', 'reverse'], description: 'forward = the recognition sequence itself; reverse = its reverse complement (the enzyme binds the bottom strand).' },
    cut_position: { type: 'integer', description: '1-based top-strand cut position.' },
  },
};

const ENZYME_LOOKUP_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'site', 'recognition', 'iis', 'cut_offset', 'palindromic'],
  properties: {
    name: { type: 'string' },
    site: { type: 'string', description: 'Recognition site with the cut marked (type IIS uses the standard (N/N) notation).' },
    recognition: { type: 'string', description: 'Recognition sequence (IUPAC; without the cut mark).' },
    iis: { type: 'boolean', description: 'True for type IIS enzymes (cut outside the recognition site).' },
    cut_offset: { type: 'integer', description: 'Top-strand cut offset from the site start (0-based).' },
    palindromic: { type: 'boolean', description: 'Whether the recognition sequence equals its reverse complement.' },
    bottom_cut: { type: 'integer', description: 'Type IIS only: bottom-strand cut offset from the site END.' },
    overhang_length: { type: 'integer', description: 'Type IIS only: 5\' overhang length in bases.' },
    cuts: { type: 'integer', description: 'Cut events found in the given sequence (present only with `sequence`).' },
    cut_events: { type: 'array', items: ENZYME_CUT_EVENT_SCHEMA },
    fragments: { type: 'array', items: { type: 'integer' }, description: 'Fragment sizes in bp from the cut positions (present only with `sequence`).' },
  },
};

const enzymeLookupTool = define({
  name: 'molbio_enzyme_lookup',
  description: 'Look up restriction enzymes in the built-in table (90+ entries including type IIS): recognition site, cut geometry, overhang length, and — when a sequence is given — every cut event with fragment sizes. Both strand orientations are reported: a type IIS enzyme such as BsaI also cuts at REVERSE-COMPLEMENTED recognition sites (e.g. GAGACC on the top strand); molbio_restriction_sites uses the same complete cut set. Use this to check whether an enzyme cuts an insert/vector before cloning. Duplicate names are reported once and a lookup can name at most the size of the built-in table.',
  parameters: {
    type: 'object',
    properties: {
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzyme names to look up; omit (or pass ["common"]) for the whole table, sorted.' },
      sequence: { type: 'string', description: 'Optional sequence (IUPAC) to count cuts and compute fragment sizes on.' },
      circular: { type: 'boolean', description: 'Treat the sequence as circular for the fragment math (default false).' },
      only_cutting: { type: 'boolean', description: 'Report only enzymes that cut the given sequence at least once (default false). Use it when looking for alternatives — the full table prints 100+ enzymes.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['enzymes', 'total'],
    properties: {
      total: { type: 'integer' },
      sequence_length: { type: 'integer' },
      circular: { type: 'boolean' },
      enzymes: { type: 'array', items: ENZYME_LOOKUP_SCHEMA },
    },
  },
  render(value) {
    const lines = [`${value.total} enzyme(s)${value.sequence_length !== undefined ? ` checked against a ${value.sequence_length} bp ${value.circular ? 'circular' : 'linear'} sequence` : ''}:`];
    for (const entry of value.enzymes) {
      const geometry = entry.iis
        ? `type IIS ${entry.site}, cut ${entry.cut_offset}/${entry.bottom_cut}, ${entry.overhang_length} bp 5' overhang`
        : `cut ${entry.site}`;
      lines.push(`  ${entry.name}: ${geometry}${entry.cuts !== undefined ? ` — ${entry.cuts} cut(s) in the sequence` : ''}`);
      if (entry.cut_events !== undefined && entry.cut_events.length > 0) {
        lines.push(`    cuts: ${entry.cut_events.map((cut) => `bp ${cut.cut_position} (${cut.orientation})`).join(', ')}; fragments: ${entry.fragments.join('+')} bp`);
      }
    }
    return lines.join('\n');
  },
  execute(args) {
    let names;
    if (args.enzymes !== undefined && args.enzymes.length > 0 && !(args.enzymes.length === 1 && args.enzymes[0] === 'common')) {
      names = [...new Set(args.enzymes)];
      if (names.length > ENZYME_NAMES.length) {
        throw new MolbioInputError(`enzymes names at most ${ENZYME_NAMES.length} unique enzymes (got ${names.length} after de-duplication)`);
      }
    } else {
      names = ENZYME_NAMES;
    }
    const sequence = args.sequence !== undefined && args.sequence !== '' ? normalizeSequence(args.sequence) : undefined;
    const circular = args.circular === true;
    let entries = names.map((name) => enzymeCatalog(name, sequence, circular));
    if (args.only_cutting === true && sequence !== undefined) entries = entries.filter((entry) => (entry.cuts ?? 0) > 0);
    return {
      total: entries.length,
      ...(sequence !== undefined ? { sequence_length: sequence.length, circular } : {}),
      enzymes: entries,
    };
  },
});

// ── v17: methylation-aware digests and double digests ───────────────────────

const METHYLATION_STATUS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['enzyme', 'site', 'sites', 'cut_positions', 'status', 'blocked_by', 'impaired_by'],
  properties: {
    enzyme: { type: 'string' },
    site: { type: 'string', description: 'Recognition site with the cut marked ((N/N) notation for type IIS).' },
    sites: { type: 'integer', description: 'Number of recognition events in this sequence (both strands).' },
    cut_positions: { type: 'array', items: { type: 'integer' }, description: '1-based top-strand cut positions.' },
    status: { type: 'string', enum: ['cuts', 'impaired', 'blocked', 'no_site'], description: 'cuts = usable; impaired = partial digest risk; blocked = will not cut this methylated template; no_site = no recognition site at all.' },
    blocked_by: { type: 'array', items: { type: 'string' }, description: 'Methylation marks that block this enzyme at one of its sites here.' },
    impaired_by: { type: 'array', items: { type: 'string' } },
    in_methylation_table: { type: 'boolean', description: 'True when the hand-transcribed methylation table carries this enzyme (false means "not known to be methylation-sensitive" rather than "insensitive").' },
  },
};

const methylationTool = define({
  name: 'molbio_methylation_check',
  description: 'Check whether Dam/Dcm methylation blocks a restriction digest, and pick enzymes that survive it. It finds every Dam (GATC) and Dcm (CCWGG, either strand) site in the sequence, reports which enzymes\' recognition sites those marks overlap, and classifies each enzyme as cuts / impaired / blocked / no_site — the classic "the enzyme is fine but the digest did not work" case is DNA prepared from a dam+/dcm+ E. coli host. Returns the usable enzyme list with cut positions and fragment sizes, the blocked and impaired ones, and advice. The methylation sensitivity table is a hand-transcribed quick reference (NEB/REBASE-style): verify against the supplier\'s current table before an experiment depends on it.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Template sequence (IUPAC).'),
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzymes to check; omit for the methylation-sensitive set the table covers, or pass ["common"] for the whole built-in enzyme table.' },
      marks: { type: 'array', items: { type: 'string', enum: ['dam', 'dcm'] }, description: 'Methylation marks to consider (default both).' },
      circular: { type: 'boolean', description: 'Treat the template as circular when computing fragment sizes (default false).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'circular', 'marks_checked', 'methylation_sites', 'sites_by_mark', 'enzymes_checked', 'blocked', 'impaired', 'usable', 'risky', 'recommended', 'per_enzyme', 'advice', 'notes'],
    properties: {
      length: { type: 'integer' },
      circular: { type: 'boolean' },
      marks_checked: { type: 'array', items: { type: 'string' } },
      methylation_sites: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['mark', 'site', 'start', 'sequence', 'strand', 'overlapping_enzymes'],
          properties: {
            mark: { type: 'string', enum: ['dam', 'dcm'] },
            site: { type: 'string', description: 'Recognition pattern of the mark (GATC / CCWGG).' },
            start: { type: 'integer', description: '1-based start of the methylated site on the top strand.' },
            sequence: { type: 'string', description: 'The actual bases at that site.' },
            strand: { type: 'string', enum: ['top', 'bottom'] },
            overlapping_enzymes: { type: 'array', items: { type: 'string' }, description: 'Methylation-sensitive enzymes whose own site overlaps this mark.' },
          },
        },
      },
      sites_by_mark: {
        type: 'object',
        additionalProperties: false,
        description: 'Site count per methylation mark actually checked (only the requested marks appear).',
        properties: {
          dam: { type: 'integer' },
          dcm: { type: 'integer' },
        },
      },
      enzymes_checked: { type: 'integer' },
      blocked: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['enzyme', 'by', 'sites'],
          properties: {
            enzyme: { type: 'string' },
            by: { type: 'array', items: { type: 'string' } },
            sites: { type: 'integer' },
          },
        },
      },
      impaired: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['enzyme', 'by', 'sites'],
          properties: {
            enzyme: { type: 'string' },
            by: { type: 'array', items: { type: 'string' } },
            sites: { type: 'integer' },
          },
        },
      },
      usable: { type: 'array', items: { type: 'string' }, description: 'Enzymes that cut this template and are not affected by its methylation.' },
      risky: { type: 'array', items: { type: 'string' }, description: 'Enzymes that cut the sequence but are blocked or impaired by its methylation.' },
      recommended: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['enzyme', 'cut_positions', 'fragments'],
          properties: {
            enzyme: { type: 'string' },
            cut_positions: { type: 'array', items: { type: 'integer' } },
            fragments: { type: 'array', items: { type: 'integer' }, description: 'Fragment sizes, largest first.' },
          },
        },
      },
      per_enzyme: { type: 'array', items: METHYLATION_STATUS_SCHEMA },
      advice: { type: 'array', items: { type: 'string' } },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [
      `${value.length} bp (${value.circular ? 'circular' : 'linear'}); methylation marks checked: ${value.marks_checked.join(', ')} — ${value.marks_checked.map((mark) => `${mark} ${value.sites_by_mark[mark] ?? 0}`).join(', ')} site(s)`,
      `${value.enzymes_checked} enzyme(s) checked: ${value.usable.length} usable, ${value.blocked.length} blocked, ${value.impaired.length} impaired`,
    ];
    if (value.blocked.length > 0) lines.push(`BLOCKED: ${value.blocked.map((entry) => `${entry.enzyme} (${entry.by.join('/')}, ${entry.sites} site(s))`).join(', ')}`);
    if (value.impaired.length > 0) lines.push(`impaired: ${value.impaired.map((entry) => `${entry.enzyme} (${entry.by.join('/')})`).join(', ')}`);
    if (value.usable.length > 0) {
      lines.push(`usable: ${value.usable.join(', ')}`);
      for (const entry of value.recommended.slice(0, 10)) {
        lines.push(`  ${entry.enzyme}: cut(s) ${entry.cut_positions.join(', ') || '—'} → fragments ${entry.fragments.join(', ')} bp`);
      }
    }
    for (const item of value.advice) lines.push(`advice: ${item}`);
    for (const note of value.notes) lines.push(`note: ${note}`);
    return lines.join('\n');
  },
  execute(args) {
    return analyzeMethylation(args.sequence, {
      enzymes: args.enzymes,
      marks: args.marks,
      circular: args.circular,
    });
  },
});

const DIGEST_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'cut_positions', 'fragments'],
  properties: {
    name: { type: 'string' },
    cut_positions: { type: 'array', items: { type: 'integer' } },
    fragments: { type: 'array', items: { type: 'integer' } },
  },
};

const BUFFER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['key', 'label', 'nacl_mm', 'legacy'],
  properties: {
    key: { type: 'string' },
    label: { type: 'string' },
    nacl_mm: { type: 'number' },
    legacy: { type: 'boolean' },
  },
};

const doubleDigestTool = define({
  name: 'molbio_double_digest',
  description: 'Plan a double digest with two restriction enzymes: each enzyme\'s cut positions and fragments alone, the combined cut set and fragments (linear or circular), and whether the two enzymes share a reaction buffer in the reference table — when they do not, the answer is a sequential digest (cut, purify, cut) or a manufacturer\'s double-digest buffer. Use it instead of reasoning about two enzymes at once; buffer data is a hand-transcribed quick reference for the standard NEB series.',
  parameters: {
    type: 'object',
    required: ['sequence', 'first', 'second'],
    properties: {
      sequence: requiredString('Template sequence (IUPAC).'),
      first: requiredString('First enzyme name (from the built-in table).'),
      second: requiredString('Second enzyme name (must differ from the first).'),
      circular: { type: 'boolean', description: 'Circular template (default false).' },
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Extra enzyme names to include in the shared-buffer check (e.g. a third enzyme in the same tube).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['first', 'second', 'combined_cut_positions', 'combined_fragments', 'buffers', 'all_shared_buffers', 'sequential_required', 'advice', 'notes'],
    properties: {
      first: DIGEST_SCHEMA,
      second: DIGEST_SCHEMA,
      combined_cut_positions: { type: 'array', items: { type: 'integer' } },
      combined_fragments: { type: 'array', items: { type: 'integer' }, description: 'Fragment sizes of the double digest, largest first.' },
      buffers: { type: 'array', items: BUFFER_SCHEMA, description: 'Shared buffers to use (current colour-coded set preferred).' },
      all_shared_buffers: { type: 'array', items: BUFFER_SCHEMA, description: 'Every buffer the enzymes share, legacy ones included.' },
      sequential_required: { type: 'boolean' },
      advice: { type: 'array', items: { type: 'string' } },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [
      `${value.first.name}: cut(s) ${value.first.cut_positions.join(', ') || '—'} → ${value.first.fragments.join(', ')} bp`,
      `${value.second.name}: cut(s) ${value.second.cut_positions.join(', ') || '—'} → ${value.second.fragments.join(', ')} bp`,
      `double digest ${value.first.name} + ${value.second.name}: ${value.combined_cut_positions.length} cut(s) → ${value.combined_fragments.join(', ')} bp`,
      value.sequential_required
        ? 'no shared buffer in the reference table — sequential digest required'
        : `shared buffer(s): ${value.buffers.map((buffer) => buffer.label).join(', ')}`,
    ];
    for (const item of value.advice) lines.push(`advice: ${item}`);
    for (const note of value.notes) lines.push(`note: ${note}`);
    return lines.join('\n');
  },
  execute(args) {
    return planDoubleDigest(args.sequence, args.first, args.second, {
      circular: args.circular === true,
      enzymes: args.enzymes,
    });
  },
});

const dotplotTool = (ctx) => define({
  // Always writes dotplot.svg and may open a viewer.
  safe: false,
  name: 'molbio_dotplot',
  description: 'Compute and draw a self-comparison dotplot of a DNA sequence by exact word matching: a black cell at (i,j) means the k-mer at i equals the k-mer at j (direct repeat); a red cell means it equals the REVERSE COMPLEMENT of the k-mer at j (inverted repeat). word defaults to 8 (4-12); lower words find shorter repeats and produce more dots. The plot is binned to a fixed grid so a repetitive sequence cannot produce an enormous file; direct/inverted match counts and any scan/plot caps are reported. The SVG is written and opened with the OS default viewer (auto_view, default true). Exact k-mer view — not a windowed identity/scoring dotplot.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('DNA sequence (IUPAC; ambiguous k-mers are skipped and counted).'),
      word: { type: 'integer', description: 'Word (k-mer) length, 4-12 (default 8).' },
      mode: { type: 'string', enum: ['both', 'direct', 'inverted'], description: 'Which repeats to plot: both (default), direct only, or inverted only.' },
      title: { type: 'string', description: 'Title drawn on the SVG (default "Sequence dotplot").' },
      output_path: { type: 'string', description: 'Optional SVG file path; default dotplot.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'word', 'mode', 'direct_matches', 'inverted_matches', 'direct_cells', 'inverted_cells', 'ambiguous_bases', 'truncated', 'plot_truncated', 'svg_path', 'auto_viewed'],
    properties: {
      length: { type: 'integer' },
      word: { type: 'integer' },
      mode: { type: 'string', enum: ['both', 'direct', 'inverted'] },
      direct_matches: { type: 'integer' },
      inverted_matches: { type: 'integer' },
      direct_cells: { type: 'integer', description: 'Occupied grid cells for direct repeats (the plotted count, not the match count).' },
      inverted_cells: { type: 'integer' },
      ambiguous_bases: { type: 'integer', description: 'Ambiguous k-mers skipped (IUPAC bases other than A/C/G/T).' },
      truncated: { type: 'boolean', description: 'The match scan hit the work cap; counts are lower bounds.' },
      plot_truncated: { type: 'boolean', description: 'The grid hit the cell cap; some dots are not drawn.' },
      grid: { type: 'integer', description: 'Grid resolution used for binning the plot (cells per axis).' },
      svg_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      value.length + ' bp · word ' + value.word + ' · ' + value.direct_matches + ' direct / ' + value.inverted_matches + ' inverted match(es); ' + value.direct_cells + ' + ' + value.inverted_cells + ' occupied cell(s)',
      'SVG written to ' + value.svg_path + (value.auto_viewed === true ? ' and opened automatically' : '') + '.',
    ];
    if (value.ambiguous_bases > 0) lines.push(value.ambiguous_bases + ' ambiguous k-mer(s) skipped (IUPAC bases other than A/C/G/T).');
    if (value.truncated) lines.push('The match scan hit its work cap: the counts are lower bounds. Raise word to focus on longer, rarer repeats.');
    if (value.plot_truncated) lines.push('The plotted grid hit its cell cap: some dots are not drawn.');
    lines.push('Exact k-mer view (black = direct, red = inverted); the diagonal is the sequence against itself.');
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const data = dotplot(args.sequence, {
      word: args.word ?? 8,
      mode: args.mode ?? 'both',
    });
    const svg = renderDotplot(data, { title: args.title });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, 'dotplot.svg');
    const { directGrid, invertedGrid, ...stats } = data;
    return mergePictureOutputs({ ...stats, svg_path: file, auto_viewed: viewed }, attached);
  },
});

const contaminationScreenTool = (ctx) => define({
  name: 'molbio_contamination_screen',
  description: 'Screen a DNA sequence, or every entry in a FASTA/FASTQ file, for common vector-backbone/promoter/origin and Illumina/Nextera adapter signatures. The signature table is SHORT and embedded (no reference database, no network): a hit is evidence worth following up, and a negative result does NOT prove the sample is clean. Matching is both-strand and substitution-only (no gaps); max_mismatches adds a seed-and-verify search (0-2). Reports per-signature read counts, the best example position/strand, and the criteria that produced them. Use it for "is this assembly contaminated with vector backbone or adapter" — not as a BLAST replacement.',
  parameters: {
    type: 'object',
    properties: {
      sequence: { type: 'string', description: 'Inline DNA sequence to screen. Provide exactly one of sequence or path.' },
      path: { type: 'string', description: 'Path to a FASTA/FASTQ file, or a plain sequence file. Provide exactly one of sequence or path.' },
      max_mismatches: { type: 'integer', description: 'Substitutions allowed per signature (0-2, default 0). A hit still needs one exact seed chunk.' },
      max_reads: { type: 'integer', description: 'Scan at most this many entries (default 0 = all, capped at 200000).' },
      kinds: { type: 'string', enum: ['both', 'adapter', 'vector'], description: 'Restrict the table to adapters, vectors, or both (default both).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['input_type', 'total_entries', 'scanned_entries', 'bases', 'ambiguous_bases', 'hits', 'hit_count', 'reads_with_hit', 'truncated', 'criteria'],
    properties: {
      input_type: { type: 'string', enum: ['sequence', 'fasta', 'fastq'] },
      total_entries: { type: 'integer' },
      scanned_entries: { type: 'integer' },
      bases: { type: 'integer' },
      ambiguous_bases: { type: 'integer' },
      hits: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'kind', 'category', 'signature', 'reads', 'percent', 'best_mismatches', 'example'],
          properties: {
            name: { type: 'string' },
            kind: { type: 'string', enum: ['adapter', 'vector'] },
            category: { type: 'string' },
            signature: { type: 'string' },
            reads: { type: 'integer' },
            percent: { type: 'number' },
            best_mismatches: { type: 'integer' },
            example: {
              type: 'object',
              additionalProperties: false,
              required: ['id', 'start', 'end', 'strand', 'mismatches'],
              properties: {
                id: { type: 'string' },
                start: { type: 'integer' },
                end: { type: 'integer' },
                strand: { type: 'string', enum: ['+', '-'] },
                mismatches: { type: 'integer' },
              },
            },
          },
        },
      },
      hit_count: { type: 'integer' },
      reads_with_hit: { type: 'integer' },
      truncated: { type: 'boolean' },
      criteria: {
        type: 'object',
        additionalProperties: false,
        required: ['max_mismatches', 'kinds', 'signature_count', 'max_reads', 'match_basis'],
        properties: {
          max_mismatches: { type: 'integer' },
          kinds: { type: 'string', enum: ['both', 'adapter', 'vector'] },
          signature_count: { type: 'integer' },
          max_reads: { type: 'integer' },
          match_basis: { type: 'string' },
        },
      },
    },
  },
  render(value) {
    const lines = [
      value.input_type + ' input: ' + value.scanned_entries + ' of ' + value.total_entries + ' entr' + (value.total_entries === 1 ? 'y' : 'ies') + ', ' + value.bases + ' bp; ' + value.hit_count + ' signature(s) hit, ' + value.reads_with_hit + ' entr' + (value.total_entries === 1 ? 'y' : 'ies') + ' with a hit.',
    ];
    if (value.hits.length === 0) {
      lines.push('No embedded vector/adapter signature matched.');
    } else {
      for (const hit of value.hits) {
        lines.push('  ' + hit.name + ' [' + hit.kind + '/' + hit.category + '] ' + hit.reads + '/' + value.scanned_entries + ' (' + hit.percent + '%), best ' + hit.best_mismatches + ' mismatch(es); e.g. ' + hit.example.id + ' ' + hit.example.start + '-' + hit.example.end + ' (' + hit.example.strand + ')');
      }
    }
    if (value.ambiguous_bases > 0) lines.push(value.ambiguous_bases + ' ambiguous base(s) were scanned literally (they can only match a signature at an unambiguous position).');
    if (value.truncated) lines.push('Only the first ' + value.scanned_entries + ' entr' + (value.scanned_entries === 1 ? 'y was' : 'ies were') + ' scanned; max_reads capped the input.');
    lines.push('Short embedded signatures, both strands, substitutions only (no gaps). A negative result does not prove the sample is clean.');
    return lines.join('\n');
  },
  async execute(args, exec) {
    const hasSequence = typeof args.sequence === 'string' && args.sequence !== '';
    const hasPath = typeof args.path === 'string' && args.path !== '';
    if (hasSequence === hasPath) throw new MolbioInputError('provide exactly one of sequence or path');
    let entries;
    let inputType;
    if (hasSequence) {
      entries = [{ id: 'input', sequence: normalizeSequence(args.sequence, 'sequence') }];
      inputType = 'sequence';
    } else {
      const loaded = await loadSequenceRecords(ctx, exec, args.path, { label: 'sequence' });
      if (loaded.format === 'fastq') {
        entries = loaded.records;
        inputType = 'fastq';
      } else if (loaded.format === 'fasta') {
        entries = loaded.records;
        inputType = 'fasta';
      } else if (loaded.format === 'text') {
        entries = [{ id: 'input', sequence: loaded.records[0].sequence }];
        inputType = 'sequence';
      } else {
        throw new MolbioInputError('the input file must be FASTA, FASTQ or a plain sequence file');
      }
    }
    const result = screenContamination(entries, {
      maxMismatches: args.max_mismatches,
      maxReads: args.max_reads,
      kinds: args.kinds,
    });
    return { input_type: inputType, ...result };
  },
});

// ── v0.28.0: format interchange and sequence surgery (#10) ──────────────────

const EXPORT_FEATURE_IN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'end'],
  properties: {
    type: { type: 'string', description: 'Feature type written to the type column (default misc_feature).' },
    start: { type: 'integer', description: '1-based inclusive start.' },
    end: { type: 'integer', description: '1-based inclusive end.' },
    strand: { type: 'integer', enum: [1, -1], description: '1 = forward (default), -1 = reverse.' },
    label: { type: 'string', description: 'Feature name; defaults to the type.' },
    gene: { type: 'string' },
    product: { type: 'string' },
    note: { type: 'string' },
    location: { type: 'string', description: 'Raw location string (e.g. join(1..10,50..60)); kept in the export.' },
    multi_part: { type: 'boolean', description: 'True when start-end is only the outer bound of a multi-part location.' },
  },
};

const featureExportTool = (ctx) => define({
  safe: (args) => args.output_path === undefined || args.output_path === '',
  name: 'molbio_feature_export',
  description: 'Export a plasmid/genome annotation as GFF3, BED or CSV, with each format\'s coordinate convention kept explicit: GFF3 and CSV are 1-based inclusive, BED is 0-based half-open (start-1 .. end). Features come from a .dna/.gb file (source_path) or from an inline sequence plus a features array. Multi-part features are written as their OUTER span with the raw location preserved; CDS phase is NOT computed (the transcript frame is not modelled), so that column is \'.\'. Writes the file when output_path is given and returns the text either way.',
  parameters: {
    type: 'object',
    properties: {
      source_path: { type: 'string', description: 'Path to a .dna/.gb/.gbk file whose features are exported (alternative to sequence + features).' },
      sequence: { type: 'string', description: 'Inline sequence (used with features when no source_path is given).' },
      features: { type: 'array', items: EXPORT_FEATURE_IN_SCHEMA, description: 'Features to export (1-based inclusive); required with an inline sequence.' },
      format: { type: 'string', enum: ['gff3', 'bed', 'csv'], description: 'Output format (required).' },
      output_path: { type: 'string', description: 'Optional file path; when omitted the content is returned inline only.' },
    },
    required: ['format'],
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['format', 'coordinate_system', 'count', 'content', 'saved_to', 'notes'],
    properties: {
      format: { type: 'string', enum: ['gff3', 'bed', 'csv'] },
      coordinate_system: { type: 'string' },
      count: { type: 'integer' },
      content: { type: 'string' },
      saved_to: { type: 'string' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`exported ${value.count} feature(s) as ${value.format} (${value.coordinate_system})`];
    for (const line of value.content.split('\n').filter((line) => line !== '').slice(0, 4)) lines.push(`  ${line.length > 160 ? line.slice(0, 160) + '…' : line}`);
    if (value.saved_to !== '') lines.push(`written to ${value.saved_to}`);
    else lines.push('content returned inline (no output_path given)');
    for (const note of value.notes) lines.push(`note: ${note}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args, 'source_path');
    const features = args.features ?? vector.features;
    if (features.length === 0) throw new MolbioInputError('no features to export; pass a file with annotations or a features array');
    const result = exportFeatures({ name: vector.name, sequence: vector.sequence, features, format: args.format });
    const savedTo = args.output_path === undefined || args.output_path === '' ? '' : await writeTextOutput(ctx, exec, args.output_path, result.content);
    return { ...result, saved_to: savedTo };
  },
});

const sequenceEditTool = (ctx) => define({
  safe: (args) => args.output_path === undefined || args.output_path === '',
  name: 'molbio_sequence_edit',
  description: 'Edit a DNA sequence: rotate (circular), insert, delete, replace, split or join (with an optional exact overlap). All coordinates are 1-based inclusive; insert.position and split.position count the bases kept before the cut (0 = prepend, length = append). Optionally write the result(s) as FASTA. Features are NOT remapped — re-export annotations against the new coordinates if an edit moves them.',
  parameters: {
    type: 'object',
    properties: {
      source_path: { type: 'string', description: 'Path to a .dna/.gb/.fa file (alternative to sequence).' },
      sequence: { type: 'string', description: 'Inline DNA sequence (alternative to source_path).' },
      operation: { type: 'string', enum: ['rotate', 'insert', 'delete', 'replace', 'split', 'join'], description: 'Which edit to perform (required).' },
      position: { type: 'integer', description: 'rotate: the 1-based base that becomes base 1. insert: bases kept before the insertion (0..length). split: split after this base.' },
      start: { type: 'integer', description: 'delete/replace: 1-based inclusive start.' },
      end: { type: 'integer', description: 'delete/replace: 1-based inclusive end.' },
      inserted: { type: 'string', description: 'insert: the sequence to insert.' },
      replacement: { type: 'string', description: 'replace: the replacement sequence.' },
      join_with: { type: 'string', description: 'join: the second sequence.' },
      overlap: { type: 'integer', description: 'join: exact suffix/prefix overlap to merge (0-…, default 0).' },
      name: { type: 'string', description: 'FASTA record name (default edited).' },
      output_path: { type: 'string', description: 'Optional FASTA output path; split writes one record per part.' },
    },
    required: ['operation'],
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['operation', 'input_length', 'output_length', 'sequences', 'saved_to', 'notes'],
    properties: {
      operation: { type: 'string', enum: ['rotate', 'insert', 'delete', 'replace', 'split', 'join'] },
      input_length: { type: 'integer' },
      output_length: { type: 'integer' },
      sequences: { type: 'array', items: { type: 'string' } },
      saved_to: { type: 'string' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`${value.operation}: ${value.input_length} bp → ${value.sequences.length === 1 ? value.output_length + ' bp' : value.sequences.length + ' parts'}`];
    value.sequences.forEach((sequence, index) => {
      lines.push(value.sequences.length === 1 ? sequence : `part ${index + 1} (${sequence.length} bp): ${sequence}`);
    });
    if (value.saved_to !== '') lines.push(`written to ${value.saved_to}`);
    for (const note of value.notes) lines.push(`note: ${note}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args, 'source_path');
    const result = editSequence({
      sequence: vector.sequence,
      operation: args.operation,
      position: args.position,
      start: args.start,
      end: args.end,
      inserted: args.inserted,
      replacement: args.replacement,
      joinWith: args.join_with,
      overlap: args.overlap,
    });
    let savedTo = '';
    if (args.output_path !== undefined && args.output_path !== '') {
      const stem = sanitizeFastaName(args.name ?? 'edited');
      const records = result.sequences.map((sequence, index) => `>${stem}${result.sequences.length > 1 ? `_part${index + 1}` : ''} (${args.operation})\n${wrapFasta(sequence)}`).join('');
      savedTo = await writeTextOutput(ctx, exec, args.output_path, records);
    }
    return { ...result, saved_to: savedTo };
  },
});

const rnaStructureTool = (ctx) => define({
  safe: false,
  name: 'molbio_rna_structure',
  description: `Predict a nested RNA secondary structure by Nussinov base-pair maximisation (dynamic programming with traceback), returning the dot-bracket string, base pairs, hairpins and loop listing, and an optional arc-diagram SVG (written and auto-opened by default). Canonical AU/GC pairs and optional GU wobble are allowed; a hairpin needs at least min_loop unpaired nucleotides. The score is the unweighted NUMBER of base pairs (NOT a thermodynamic/Turner free-energy prediction), pseudoknots are excluded, and input is capped at ${RNA_FOLD_LIMITS.maxLength} nt (O(n^3) DP).`,
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('RNA sequence (A/C/G/U; T is accepted as U; IUPAC ambiguous bases never pair).'),
      min_loop: { type: 'integer', minimum: 0, maximum: 20, description: 'Minimum unpaired nucleotides inside a hairpin closing pair (0-20, default 3).' },
      allow_wobble: { type: 'boolean', description: 'Allow GU wobble base pairs (default true).' },
      title: { type: 'string', description: 'Title drawn on the SVG (default "RNA secondary structure (Nussinov)").' },
      output_path: { type: 'string', description: 'Optional SVG file path; default rna-structure.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'sequence', 'min_loop', 'allow_wobble', 'ambiguous_bases', 'base_pair_count', 'dot_bracket', 'base_pairs', 'hairpins', 'loops', 'notes', 'svg_path', 'auto_viewed'],
    properties: {
      length: { type: 'integer' },
      sequence: { type: 'string' },
      min_loop: { type: 'integer' },
      allow_wobble: { type: 'boolean' },
      ambiguous_bases: { type: 'integer' },
      base_pair_count: { type: 'integer' },
      dot_bracket: { type: 'string' },
      base_pairs: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'end', 'type'],
          properties: {
            start: { type: 'integer' },
            end: { type: 'integer' },
            type: { type: 'string', enum: ['AU', 'GC', 'GU'] },
          },
        },
      },
      hairpins: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'end', 'loop_length'],
          properties: {
            start: { type: 'integer' },
            end: { type: 'integer' },
            loop_length: { type: 'integer' },
          },
        },
      },
      loops: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['type', 'start', 'end', 'loop_length'],
          properties: {
            type: { type: 'string', enum: ['hairpin', 'bulge', 'internal', 'multiloop'] },
            start: { type: 'integer' },
            end: { type: 'integer' },
            loop_length: { type: 'integer' },
          },
        },
      },
      notes: { type: 'array', items: { type: 'string' } },
      svg_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `${value.length} nt · ${value.base_pair_count} base pair(s) · ${value.hairpins.length} hairpin(s) · min loop ${value.min_loop}${value.allow_wobble ? ' · GU wobble allowed' : ' · GU wobble disabled'}`,
      `dot-bracket: ${value.dot_bracket}`,
    ];
    if (value.hairpins.length === 0) lines.push('hairpins: none');
    else {
      lines.push('hairpins:');
      for (const hairpin of value.hairpins.slice(0, 20)) lines.push(`  ${hairpin.start}-${hairpin.end} (loop ${hairpin.loop_length} nt)`);
      if (value.hairpins.length > 20) lines.push(`  ... ${value.hairpins.length - 20} more`);
    }
    const counts = { hairpin: 0, bulge: 0, internal: 0, multiloop: 0 };
    for (const loop of value.loops) counts[loop.type] += 1;
    lines.push(`loops: ${counts.hairpin} hairpin, ${counts.bulge} bulge, ${counts.internal} internal, ${counts.multiloop} multiloop`);
    if (value.ambiguous_bases > 0) lines.push(`${value.ambiguous_bases} ambiguous base(s) treated as unpaired`);
    lines.push(`SVG written to ${value.svg_path}${value.auto_viewed === true ? ' and opened automatically' : ''}.`);
    lines.push('Nussinov base-pair maximisation (unweighted, no pseudoknots); maximum pairing, not a thermodynamic free-energy prediction.');
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const folded = foldRnaNussinov(args.sequence, { minLoop: args.min_loop, allowWobble: args.allow_wobble });
    const svg = renderRnaStructureSvg(folded, { title: args.title });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, 'rna-structure.svg');
    return mergePictureOutputs({ ...folded, svg_path: file, auto_viewed: viewed }, attached);
  },
});

export { reverseComplementTool, gcTool, translateTool, restrictionTool, enzymeLookupTool, methylationTool, doubleDigestTool, dotplotTool, contaminationScreenTool, featureExportTool, sequenceEditTool, rnaStructureTool };
