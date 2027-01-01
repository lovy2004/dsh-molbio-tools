// dsh-molbio-tools/tools/crispr.mjs — CRISPR guide design.

import { CRISPR_LIMITS, CAS_FAMILY_NAMES, resolveCasFamily, designGrnas } from '../crispr.mjs';
import { MolbioInputError, normalizeSequence, DNA_BASES } from '../lib.mjs';
import { workspaceFilePath, writeWorkspaceFile } from '../papers.mjs';
import { renderPlasmidMap } from '../plasmid.mjs';
import { cardSvgFor, figureCardMeta, rememberCardSvg } from './cards.mjs';
import { withPictureOutputs, writeSvgFile } from './picture.mjs';
import { ATTACHED_IMAGE_SCHEMA, PICTURE_OUTPUT_PARAMS, define, imageNote, mergePictureOutputs } from './toolkit.mjs';
import { resolveVector } from './vector.mjs';
import { fsService, resolveSandboxPolicy } from './workspace.mjs';

/**
 * Resolve the gRNA design target: a raw `sequence` or a `sequence_path` file.
 * Guides are only searchable on unambiguous bases, so a plasmid with N/R/Y
 * runs is rejected with a pointer to the offending position instead of
 * silently skipping PAM sites.
 */
async function crisprTarget(ctx, exec, args) {
  const hasSequence = args.sequence !== undefined && args.sequence !== '';
  const hasPath = args.sequence_path !== undefined && args.sequence_path !== '';
  if (hasSequence === hasPath) {
    throw new MolbioInputError('molbio_grna_design: provide exactly one of "sequence" (raw) or "sequence_path" (a .dna/.gb/FASTA/text file)');
  }
  let sequence;
  let name;
  if (hasSequence) {
    sequence = normalizeSequence(args.sequence, 'sequence');
    name = 'sequence';
  } else {
    const vector = await resolveVector(ctx, exec, { vector_path: args.sequence_path }, 'vector_path');
    sequence = vector.sequence;
    name = vector.name;
  }
  if (sequence.length < 23) {
    throw new MolbioInputError(`the target is only ${sequence.length} bp; a 20 nt protospacer plus a 3 nt PAM needs at least 23 bp`);
  }
  if (sequence.length > CRISPR_LIMITS.maxSequenceLength) {
    throw new MolbioInputError(`the target is ${sequence.length} bp; the limit is ${CRISPR_LIMITS.maxSequenceLength} bp per call (the off-target index and the variant enumeration are both quadratic-ish in this length)`);
  }
  for (let i = 0; i < sequence.length; i++) {
    if (!DNA_BASES.has(sequence[i])) {
      throw new MolbioInputError(`the target contains the ambiguous base ${sequence[i]} at position ${i + 1}; gRNA design needs an unambiguous A/C/G/T target (extract the region or resolve the ambiguity first)`);
    }
  }
  return { sequence, name };
}

const GRNA_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['rank', 'sequence', 'pam', 'strand', 'start', 'end', 'gc_percent', 'tm_celsius', 'self_any', 'self_end', 'seed_self_any', 'hairpin_tm', 'longest_t_run', 'score'],
  properties: {
    rank: { type: 'integer' },
    sequence: { type: 'string' },
    rna_sequence: { type: 'string', description: 'The guide as an RNA oligonucleotide (U for T); reported for Cas13 only.' },
    pam: { type: 'string', description: 'PAM as read on the guide strand; empty for Cas13, which has a PFS preference rather than a PAM.' },
    pfs: { type: 'string', description: 'Observed protospacer-flanking site (RNA alphabet), e.g. "A" or "A/GAT"; Cas13 only.' },
    pfs_ok: { type: 'boolean', description: 'Whether the observed PFS matches the preferred pattern; a preference, not a hard requirement.' },
    strand: { type: 'string', enum: ['forward', 'reverse'] },
    start: { type: 'integer' },
    end: { type: 'integer' },
    gc_percent: { type: 'number' },
    // The harness schema subset has no type unions and forbids `enum`/`const`
    // beside `oneOf`, so "number or null" is a two-branch oneOf with a bare
    // null branch (a `{ type: 'null', const: null }` branch would be rejected).
    tm_celsius: {
      description: 'NN Tm in °C, or null when the model has no physical solution for this sequence.',
      oneOf: [
        { type: 'number' },
        { type: 'null' },
      ],
    },
    self_any: { type: 'number' },
    self_end: { type: 'number' },
    seed_self_any: { type: 'number' },
    hairpin_tm: {
      description: 'Most stable hairpin Tm in °C, or null when the guide has no hairpin.',
      oneOf: [
        { type: 'number' },
        { type: 'null' },
      ],
    },
    longest_t_run: { type: 'integer' },
    score: { type: 'number' },
    off_target_count: { type: 'integer' },
    pam_disrupted_sites: { type: 'integer' },
    notes: { type: 'array', items: { type: 'string' } },
    off_target_sites: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['strand', 'start', 'end', 'pam', 'pam_intact', 'mismatches', 'mismatch_positions'],
        properties: {
          strand: { type: 'string', enum: ['forward', 'reverse'] },
          start: { type: 'integer' },
          end: { type: 'integer' },
          pam: { type: 'string' },
          pam_intact: { type: 'boolean' },
          pfs: { type: 'string' },
          pfs_ok: { type: 'boolean' },
          mismatches: { type: 'integer' },
          mismatch_positions: { type: 'array', items: { type: 'integer' } },
        },
      },
    },
  },
};

const grnaDesignTool = (ctx) => define({
  safe: (args) => (args.save_path === undefined || args.save_path === '') && (args.map_path === undefined || args.map_path === '') && (args.png_path === undefined || args.png_path === ''),
  name: 'molbio_grna_design',
  description: 'Design CRISPR guide RNAs and rank them. cas_family selects the geometry and the biology: spcas9 (3\' NGG PAM, 20 nt, 3\'-proximal seed), sacas9 (3\' NNGRRT, 21 nt), cas12a (5\' TTTV PAM, 23 nt crRNA, PAM-proximal 5\' seed), cas13a/cas13b/cas13d (RNA targets; Cas13a 3\' H PFS / 28 nt, Cas13b 5\' D + 3\' NAN PFS / 30 nt, Cas13d no PFS / 22 nt). It reports per guide: 1-based top-strand coordinates, strand, GC%, NN Tm (DNA families only; null for Cas13 because the guide is RNA), self-complementarity, family-specific seed self-complementarity, hairpin Tm, longest poly-T run, the observed PFS for Cas13, and a documented heuristic score. Hard filters (rejected guides are counted, not returned): GC bounds, poly-T, 3\' self-complementarity, G/C runs — tune with gc_min/gc_max/max_t_run/max_self_end. WITH check_off_target: true (default) it indexes the supplied sequence, searches each candidate within max_mismatches substitutions (0-4; the variant cap is sized so 0-4 is enumerable for every supported guide length, though 3-4 mismatches on long guides are slow), checks the family PAM on the correct side (or no PAM for Cas13), and folds the hit count into the score. A Cas13 PFS is a preference, not a PAM: guides without it are penalised and flagged, and only filtered when require_pfs=true. Substitution off-targets only — no bulges/indels, and a whole-genome search means passing the genome as the target. Output is a ranked list, optionally a CSV (save_path) and a plasmid map (map_path). Every score is a heuristic ranking aid, not a validated efficiency or specificity prediction.',
  parameters: {
    type: 'object',
    properties: {
      sequence: { type: 'string', description: 'Target sequence (IUPAC; must resolve to A/C/G/T only). For Cas13, pass the sense (RNA-equivalent) strand unless you set target_strand.' },
      sequence_path: { type: 'string', description: 'Target file (.dna/.gb/FASTA/text), alternative to sequence.' },
      cas_family: { type: 'string', enum: CAS_FAMILY_NAMES, description: 'Cas family: spcas9 (default), sacas9, cas12a, cas13a, cas13b, cas13d. Selects PAM/PFS side, guide length and seed definition.' },
      pam: { type: 'string', description: 'PAM pattern override. Defaults per cas_family: NGG (SpCas9), NNGRRT (SaCas9), TTTV (Cas12a, 5\' of the protospacer). Cas13 has no PAM; leave unset and use require_pfs.' },
      guide_length: { type: 'integer', description: 'Protospacer length in nt. Defaults per family: 20 (SpCas9), 21 (SaCas9), 23 (Cas12a), 28/30/22 (Cas13a/b/d).' },
      target_strand: { type: 'string', enum: ['both', 'forward', 'reverse'], description: 'Which strand to scan. Default both for DNA-targeting families; forward for Cas13 (the sense transcript).' },
      require_pfs: { type: 'boolean', description: 'Cas13 only: reject guides without the preferred PFS (default false — the PFS is a preference and is penalised/reported instead).' },
      max_guides: { type: 'integer', description: 'Maximum number of guides returned (default 20).' },
      region_start: { type: 'integer', description: '1-based start of the region to target (default: whole sequence).' },
      region_end: { type: 'integer', description: '1-based inclusive end of the region to target.' },
      gc_min: { type: 'number', description: 'Minimum GC percent (default 40).' },
      gc_max: { type: 'number', description: 'Maximum GC percent (default 70).' },
      tm_min: { type: 'number', description: 'Preferred minimum Tm in °C (default 50).' },
      tm_max: { type: 'number', description: 'Preferred maximum Tm in °C (default 70).' },
      max_t_run: { type: 'integer', description: 'Maximum consecutive T allowed (default 4; longer runs terminate U6 transcription).' },
      max_self_end: { type: 'number', description: 'Maximum accepted 3\' self-complementarity score (default 3).' },
      max_hairpin_tm: { type: 'number', description: 'Hairpin Tm threshold in °C (default 47).' },
      check_off_target: { type: 'boolean', description: 'Search the target for off-target sites (default true).' },
      max_mismatches: { type: 'integer', description: 'Off-target mismatch tolerance, 0-4 (default 2).' },
      max_off_target_guides: { type: 'integer', description: 'How many top candidates get the off-target search (default 200).' },
      save_path: { type: 'string', description: 'Optional CSV path listing the guides for ordering.' },
      map_path: { type: 'string', description: 'Optional SVG path for a plasmid map with the guides drawn on it.' },
      map_title: { type: 'string', description: 'Map title; defaults to "<target name> gRNAs".' },
      circular: { type: 'boolean', description: 'Draw the map as circular (default true; pass false for a linear construct).' },
      auto_view: { type: 'boolean', description: 'Open the map automatically after writing (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['target_name', 'target_length', 'cas_family', 'cas_label', 'pam', 'pam_side', 'pfs', 'target', 'target_strand', 'require_pfs', 'guide_length', 'candidate_count', 'rejected_count', 'off_target_checked', 'off_target_scanned', 'max_mismatches', 'guides', 'guides_truncated', 'saved_to', 'map_path', 'auto_viewed'],
    properties: {
      target_name: { type: 'string' },
      target_length: { type: 'integer' },
      cas_family: { type: 'string', enum: CAS_FAMILY_NAMES },
      cas_label: { type: 'string' },
      pam: { type: 'string', description: 'PAM as read on the guide strand; empty for Cas13.' },
      pam_side: { type: 'string', enum: ['5prime', '3prime', 'none'] },
      pfs: { type: 'string', description: 'Preferred PFS description for Cas13; empty for DNA-targeting families.' },
      target: { type: 'string', enum: ['DNA', 'RNA'] },
      target_strand: { type: 'string', enum: ['both', 'forward', 'reverse'] },
      require_pfs: { type: 'boolean' },
      guide_length: { type: 'integer' },
      candidate_count: { type: 'integer' },
      rejected_count: { type: 'integer' },
      off_target_checked: { type: 'boolean' },
      off_target_scanned: { type: 'integer' },
      max_mismatches: { type: 'integer' },
      guides: { type: 'array', items: GRNA_SCHEMA },
      guides_truncated: { type: 'boolean' },
      saved_to: { type: 'string' },
      map_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const recognition = value.pam === '' ? 'no PAM (Cas13)' : `${value.pam} PAM (${value.pam_side === '5prime' ? "5'" : "3'"} of the protospacer)`;
    const lines = [
      `${value.candidate_count} candidate(s) for ${value.cas_label} [${recognition}] over ${value.target_name} (${value.target_length} bp; target ${value.target}, scanning ${value.target_strand}), ${value.rejected_count} filtered out; showing ${value.guides.length}${value.guides_truncated ? ' (more available — raise max_guides)' : ''}`,
    ];
    if (value.pfs !== '') lines.push(`PFS preference: ${value.pfs}; require_pfs=${value.require_pfs} (a PFS is a preference, not a PAM).`);
    for (const guide of value.guides) {
      const offTarget = guide.off_target_count === undefined ? '' : `, off-targets ${guide.off_target_count}`;
      const tm = guide.tm_celsius === null ? 'n/a (RNA guide)' : `${guide.tm_celsius} °C`;
      const pfs = guide.pfs === undefined ? '' : `, PFS ${guide.pfs}${guide.pfs_ok ? '' : ' (not preferred)'}`;
      const rna = guide.rna_sequence === undefined ? '' : ` [RNA ${guide.rna_sequence}]`;
      lines.push(`  ${guide.rank}. ${guide.sequence}${rna} ${guide.pam || '—'} (${guide.strand} ${guide.start}-${guide.end}) score ${guide.score} — GC ${guide.gc_percent}%, Tm ${tm}${pfs}${offTarget}`);
      for (const note of guide.notes ?? []) lines.push(`       note: ${note}`);
      for (const site of guide.off_target_sites ?? []) {
        const sitePam = site.pam === '' ? 'no PAM' : `${site.pam}${site.pam_intact ? '' : ' (PAM disrupted)'}`;
        const sitePfs = site.pfs === undefined ? '' : `, PFS ${site.pfs}${site.pfs_ok ? '' : ' (not preferred)'}`;
        lines.push(`       off-target: ${site.strand} ${site.start}-${site.end} ${sitePam}${sitePfs} — ${site.mismatches} mismatch(es) at guide position(s) ${site.mismatch_positions.join(', ') || 'none'}`);
      }
    }
    if (value.saved_to !== '') lines.push(`guide CSV saved to ${value.saved_to}`);
    if (value.map_path !== '') lines.push(`plasmid map with guides written to ${value.map_path}${value.auto_viewed ? ' (opened)' : ''}`);
    lines.push('Ranking is a heuristic: validate top candidates experimentally.');
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { sequence, name } = await crisprTarget(ctx, exec, args);
    const family = resolveCasFamily(args.cas_family ?? 'spcas9');
    if (family.pam === null && args.pam !== undefined) {
      throw new MolbioInputError(`${family.label} has no PAM; leave pam unset and use require_pfs (the PFS is a preference, not a PAM)`);
    }
    if (family.pfs === null && args.require_pfs === true) {
      throw new MolbioInputError(`${family.label} has no PFS to require; require_pfs only applies to Cas13a/Cas13b`);
    }
    validateGrnaOptions(args, family);
    const result = designGrnas(sequence, {
      casFamily: family.id,
      ...args.pam !== undefined ? { pam: args.pam } : {},
      ...args.guide_length !== undefined ? { guideLength: args.guide_length } : {},
      ...args.target_strand !== undefined ? { targetStrand: args.target_strand } : {},
      requirePfs: args.require_pfs === true,
      maxGuides: args.max_guides ?? 20,
      regionStart: args.region_start ?? 1,
      regionEnd: args.region_end ?? sequence.length,
      gcMin: args.gc_min ?? 40,
      gcMax: args.gc_max ?? 70,
      tmMin: args.tm_min ?? 50,
      tmMax: args.tm_max ?? 70,
      maxTRun: args.max_t_run ?? 4,
      maxSelfEnd: args.max_self_end ?? 3,
      maxHairpinTm: args.max_hairpin_tm ?? 47,
      checkOffTarget: args.check_off_target !== false,
      maxMismatches: args.max_mismatches ?? 2,
      maxOffTargetGuides: args.max_off_target_guides ?? CRISPR_LIMITS.maxOffTargetGuides,
    });
    // `max_guides` truncates the RETURNED list; candidate_count already tells
    // the caller how many existed, so guides_truncated is the explicit signal.
    const guides = result.guides.map((guide, index) => ({
      rank: index + 1,
      sequence: guide.sequence,
      ...guide.rna_sequence !== undefined ? { rna_sequence: guide.rna_sequence } : {},
      pam: guide.pam,
      ...guide.pfs !== undefined ? { pfs: guide.pfs, pfs_ok: guide.pfs_ok } : {},
      strand: guide.strand,
      start: guide.start,
      end: guide.end,
      gc_percent: guide.gc_percent,
      tm_celsius: guide.tm_celsius,
      self_any: guide.self_any,
      self_end: guide.self_end,
      seed_self_any: guide.seed_self_any,
      hairpin_tm: guide.hairpin_tm,
      longest_t_run: guide.longest_t_run,
      score: guide.score,
      ...guide.off_target_count !== undefined ? { off_target_count: guide.off_target_count } : {},
      ...guide.pam_disrupted_sites !== undefined ? { pam_disrupted_sites: guide.pam_disrupted_sites } : {},
      notes: guide.notes,
      ...guide.off_target_sites !== undefined ? { off_target_sites: guide.off_target_sites } : {},
    }));
    let savedTo = '';
    if (args.save_path !== undefined && args.save_path !== '') {
      const fs = fsService(ctx);
      const policy = resolveSandboxPolicy(ctx, exec);
      const file = workspaceFilePath(args.save_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, guideCsv(guides, result.cas_family), policy);
      savedTo = file;
    }
    let mapPath = '';
    let viewed = false;
    let attached;
    const wantsMap = args.map_path !== undefined && args.map_path !== '';
    const wantsPng = typeof args.png_path === 'string' && args.png_path !== '';
    if (wantsMap || wantsPng) {
      const features = guides.map((guide) => ({
        label: `gRNA ${guide.rank} (${guide.strand === 'forward' ? '+' : '-'})`,
        start: guide.start,
        end: guide.end,
        strand: guide.strand === 'forward' ? 1 : -1,
        type: 'guide',
      }));
      const svg = renderPlasmidMap({
        name: args.map_title ?? `${name} gRNAs`,
        length: sequence.length,
        circular: args.circular !== false,
        features,
        enzymes: [],
      });
      if (wantsMap) {
        const written = await writeSvgFile(ctx, exec, { ...args, output_path: args.map_path }, svg, 'grna-map.svg');
        mapPath = written.file;
        viewed = written.viewed;
        attached = written.attached;
        rememberCardSvg(written.file, svg);
      } else {
        attached = await withPictureOutputs(ctx, exec, args, svg, 'grna-map');
      }
    }
    return mergePictureOutputs({
      target_name: name,
      target_length: sequence.length,
      cas_family: result.cas_family,
      cas_label: result.cas_label,
      pam: result.pam,
      pam_side: result.pam_side,
      pfs: result.pfs,
      target: result.target,
      target_strand: result.target_strand,
      require_pfs: result.require_pfs,
      guide_length: result.guide_length,
      candidate_count: result.candidate_count,
      rejected_count: result.rejected_count,
      off_target_checked: args.check_off_target !== false,
      off_target_scanned: result.off_target_scanned,
      max_mismatches: args.max_mismatches ?? 2,
      guides,
      guides_truncated: result.guides.length < result.accepted_count,
      saved_to: savedTo,
      map_path: mapPath,
      auto_viewed: viewed,
    }, attached);
  },
  // The transcript card shows the ranked guides (top five) and, when the caller
  // asked for map_path, the map itself. The summary is built here so the card
  // stays a pure function of this projection.
  presentationMeta(_args, value) {
    const guides = value.guides.slice(0, 5).map((guide) => ({
      rank: guide.rank,
      sequence: guide.sequence,
      pam: guide.pam,
      strand: guide.strand,
      start: guide.start,
      end: guide.end,
      score: guide.score,
      off_target_count: guide.off_target_count ?? 0,
    }));
    const recognition = value.pam === '' ? 'no PAM (Cas13)' : value.pam + ' PAM';
    return figureCardMeta({
      figure: 'grna',
      summary: `${value.cas_label} · ${value.guides.length} of ${value.candidate_count} guide(s) · ${recognition} · ${value.target_name} (${value.target_length} bp)`,
      svgPath: value.map_path,
      extra: {
        guides,
        guide_count: value.guides.length,
        candidate_count: value.candidate_count,
        csv_path: value.saved_to,
        map_path: value.map_path,
        cas_family: value.cas_family,
        pam: value.pam,
      },
    }, value.map_path === '' ? '' : cardSvgFor(value.map_path));
  },
});

/** CSV of the returned guides, for pasting into an ordering sheet. */
function guideCsv(guides, casFamily) {
  const header = 'rank,cas_family,sequence,rna_sequence,pam,pfs,pfs_ok,strand,start,end,gc_percent,tm_celsius,self_any,self_end,longest_t_run,off_target_count,score';
  const rows = guides.map((guide) => [
    guide.rank,
    casFamily,
    guide.sequence,
    guide.rna_sequence ?? '',
    guide.pam,
    guide.pfs ?? '',
    guide.pfs_ok === undefined ? '' : guide.pfs_ok,
    guide.strand,
    guide.start,
    guide.end,
    guide.gc_percent,
    guide.tm_celsius === null ? '' : guide.tm_celsius,
    guide.self_any,
    guide.self_end,
    guide.longest_t_run,
    guide.off_target_count ?? '',
    guide.score,
  ].join(','));
  return `${[header, ...rows].join('\n')}\n`;
}

/** Range checks for the gRNA options (the schema only checks types/enums). */
function validateGrnaOptions(args) {
  const integer = (value, min, max, label) => {
    if (value === undefined) return;
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new MolbioInputError(`${label} must be an integer between ${min} and ${max} (got ${value})`);
    }
  };
  integer(args.guide_length, 15, 30, 'guide_length');
  integer(args.max_guides, 1, 200, 'max_guides');
  integer(args.max_t_run, 1, 10, 'max_t_run');
  integer(args.max_mismatches, 0, CRISPR_LIMITS.maxMismatches, 'max_mismatches');
  integer(args.max_off_target_guides, 0, CRISPR_LIMITS.maxOffTargetGuides, 'max_off_target_guides');
  integer(args.region_start, 1, 1_000_000_000, 'region_start');
  integer(args.region_end, 1, 1_000_000_000, 'region_end');
  const range = (value, min, max, label) => {
    if (value === undefined) return;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new MolbioInputError(`${label} must be a number between ${min} and ${max} (got ${value})`);
    }
  };
  range(args.gc_min, 0, 100, 'gc_min');
  range(args.gc_max, 0, 100, 'gc_max');
  range(args.tm_min, 0, 120, 'tm_min');
  range(args.tm_max, 0, 120, 'tm_max');
  range(args.max_self_end, 0, 40, 'max_self_end');
  range(args.max_hairpin_tm, 0, 120, 'max_hairpin_tm');
  if (args.gc_min !== undefined && args.gc_max !== undefined && args.gc_min > args.gc_max) {
    throw new MolbioInputError(`gc_min (${args.gc_min}) must not exceed gc_max (${args.gc_max})`);
  }
}

export { grnaDesignTool };
