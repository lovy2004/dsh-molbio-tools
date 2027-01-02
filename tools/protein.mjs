// dsh-molbio-tools/tools/protein.mjs — protein analysis.

import { scanProteinFeatures, signalPeptideAnalysis, renderSignalPeptideProfile, antigenicityProfile } from '../protein-annotate.mjs';
import { chargeCurve, renderChargeCurve } from '../protein-charge.mjs';
import { helicalWheel, renderHelicalWheel, hydropathyProfile, renderHydropathyPlot } from '../protein-structure.mjs';
import { proteinProperties, peptideDigest, CODON_HOSTS, codonOptimize } from '../protein.mjs';
import { proteinDisorderProfile } from '../protein-disorder.mjs';
import { writeSvgFile } from './picture.mjs';
import { ATTACHED_IMAGE_SCHEMA, PICTURE_OUTPUT_PARAMS, define, imageNote, mergePictureOutputs, requiredString } from './toolkit.mjs';

// ── protein and quantitative tools (batch 2) ────────────────────────────────

const proteinPropsTool = define({
  name: 'molbio_protein_props',
  description: 'Compute physicochemical properties of a protein sequence (one-letter codes): molecular weight (average residue masses + water), isoelectric point (Bjellqvist 1993 pK values), A280 extinction coefficients (reduced and with disulfides), A280(0.1%) absorbance, GRAVY hydropathy (Kyte-Doolittle) and the aliphatic index (Ikai 1980). All values are estimates.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence (one-letter amino acid codes).'),
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'mw_da', 'pi', 'extinction_reduced_m1cm1', 'extinction_oxidized_m1cm1', 'absorbance_0_1_percent', 'gravy', 'aliphatic_index'],
    properties: {
      length: { type: 'integer' },
      mw_da: { type: 'number' },
      pi: { type: 'number' },
      extinction_reduced_m1cm1: { type: 'integer' },
      extinction_oxidized_m1cm1: { type: 'integer' },
      absorbance_0_1_percent: { type: 'number' },
      gravy: { type: 'number' },
      aliphatic_index: { type: 'number' },
    },
  },
  render(value) {
    return [
      `${value.length} aa · MW ${value.mw_da} Da · pI ${value.pi}`,
      `A280 extinction: ${value.extinction_reduced_m1cm1} M⁻¹cm⁻¹ (reduced), ${value.extinction_oxidized_m1cm1} M⁻¹cm⁻¹ (all Cys as disulfides); A280(0.1%) ≈ ${value.absorbance_0_1_percent}`,
      `GRAVY ${value.gravy} · aliphatic index ${value.aliphatic_index}`,
      'Estimates: Bjellqvist pK values, Kyte-Doolittle hydropathy, average residue masses.',
    ].join('\n');
  },
  execute(args) {
    return proteinProperties(args.sequence);
  },
});

const proteinChargeTool = (ctx) => define({
  // Always writes protein-charge.svg and may open a viewer.
  safe: false,
  name: 'molbio_protein_charge',
  description: 'Plot a protein\'s net charge across a pH range and report the isoelectric point on the same curve (Henderson-Hasselbalch summation over the terminal groups, K/R/H positive and D/E/C/Y negative). pka_set selects the pK table: bjellqvist (the set molbio_protein_props uses, so the pI matches) or emboss (the Epk.dat values). The SVG is written to the workspace and opened with the OS default viewer (auto_view, default true); the sampled curve and the charge at pH 7.4 are returned too. pI is an estimate and is only meaningful together with the named pK set.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence (one-letter amino acid codes).'),
      pka_set: { type: 'string', enum: ['bjellqvist', 'emboss'], description: 'pK table: bjellqvist (default, matches molbio_protein_props) or emboss (Epk.dat).' },
      ph_min: { type: 'number', description: 'Lowest pH sampled (0-14, default 0).' },
      ph_max: { type: 'number', description: 'Highest pH sampled (0-14, default 14).' },
      steps: { type: 'integer', description: 'Number of sampled points including both ends (2-141, default 29 = 0.5 pH).' },
      title: { type: 'string', description: 'Title drawn on the SVG (default "Net charge vs pH").' },
      output_path: { type: 'string', description: 'Optional SVG file path; default protein-charge.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'pka_set', 'pka_label', 'pI', 'charge_at_7_4', 'charge_min', 'charge_max', 'ph_min', 'ph_max', 'steps', 'points', 'svg_path', 'auto_viewed'],
    properties: {
      length: { type: 'integer' },
      pka_set: { type: 'string', enum: ['bjellqvist', 'emboss'] },
      pka_label: { type: 'string' },
      pI: { type: 'number', description: 'Isoelectric point on the sampled pK set.' },
      charge_at_7_4: { type: 'number', description: 'Net charge at pH 7.4 (e).' },
      charge_min: { type: 'number' },
      charge_max: { type: 'number' },
      ph_min: { type: 'number' },
      ph_max: { type: 'number' },
      steps: { type: 'integer' },
      points: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['ph', 'charge'],
          properties: {
            ph: { type: 'number' },
            charge: { type: 'number' },
          },
        },
      },
      svg_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const direction = value.charge_at_7_4 > 0 ? 'net positive' : value.charge_at_7_4 < 0 ? 'net negative' : 'neutral';
    return [
      value.length + ' aa · ' + value.pka_label + ' pK set · pI ' + value.pI + ' · charge at pH 7.4 ' + value.charge_at_7_4 + ' e (' + direction + ')',
      'Curve over pH ' + value.ph_min + '-' + value.ph_max + ' (' + value.steps + ' points; range ' + value.charge_min + ' .. ' + value.charge_max + ' e), SVG written to ' + value.svg_path + (value.auto_viewed === true ? ' and opened automatically' : '') + '.',
      'Henderson-Hasselbalch estimate: the pI belongs to the named pK set and is not interchangeable with another calculator.',
      imageNote(value).trim(),
    ].filter((line) => line !== '').join('\n');
  },
  async execute(args, exec) {
    const curve = chargeCurve(args.sequence, {
      pkaSet: args.pka_set ?? 'bjellqvist',
      phMin: args.ph_min,
      phMax: args.ph_max,
      steps: args.steps,
    });
    const svg = renderChargeCurve(curve, { title: args.title });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, 'protein-charge.svg');
    return mergePictureOutputs({ ...curve, svg_path: file, auto_viewed: viewed }, attached);
  },
});

const peptideDigestTool = define({
  name: 'molbio_peptide_digest',
  description: 'In silico protease digestion for mass spectrometry: trypsin, chymotrypsin, LysC or GluC cleavage rules (no cleavage before proline where applicable), optional missed cleavages (0-3), monoisotopic or average [M+H]+ peptide masses, and optional mass-range filtering.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence to digest.'),
      enzyme: { type: 'string', enum: ['trypsin', 'chymotrypsin', 'lysc', 'gluc'], description: 'Protease; default "trypsin".' },
      missed: { type: 'integer', description: 'Missed cleavages to include (0-3, default 0).' },
      mass_type: { type: 'string', enum: ['monoisotopic', 'average'], description: 'Mass type; default "monoisotopic".' },
      min_mass: { type: 'number', description: 'Optional minimum [M+H]+ mass filter (Da).' },
      max_mass: { type: 'number', description: 'Optional maximum [M+H]+ mass filter (Da).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['enzyme', 'missed_cleavages', 'mass_type', 'peptides'],
    properties: {
      enzyme: { type: 'string', enum: ['trypsin', 'chymotrypsin', 'lysc', 'gluc'] },
      missed_cleavages: { type: 'integer' },
      mass_type: { type: 'string', enum: ['monoisotopic', 'average'] },
      peptides: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'end', 'sequence', 'length', 'mh_mass', 'missed'],
          properties: {
            start: { type: 'integer' },
            end: { type: 'integer' },
            sequence: { type: 'string' },
            length: { type: 'integer' },
            mh_mass: { type: 'number' },
            missed: { type: 'integer' },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [`${value.enzyme} digest, ${value.missed_cleavages} missed cleavage(s), ${value.mass_type} [M+H]+ masses: ${value.peptides.length} peptide(s)`];
    for (const peptide of value.peptides.slice(0, 80)) {
      lines.push(`  ${peptide.start}-${peptide.end} ${peptide.sequence}  [M+H]+ ${peptide.mh_mass}${peptide.missed > 0 ? ` (${peptide.missed} missed)` : ''}`);
    }
    if (value.peptides.length > 80) lines.push(`  … ${value.peptides.length - 80} more`);
    return lines.join('\n');
  },
  execute(args) {
    return peptideDigest(args.sequence, {
      enzyme: args.enzyme ?? 'trypsin',
      missed: args.missed ?? 0,
      massType: args.mass_type ?? 'monoisotopic',
      minMass: args.min_mass,
      maxMass: args.max_mass,
    });
  },
});

const codonOptimizeTool = define({
  name: 'molbio_codon_optimize',
  description: 'Codon-optimize a protein sequence for a host (E. coli, yeast, or human) using published high-frequency codon tables (heuristic). Optionally avoid introducing restriction sites (avoid_enzymes): synonymous swaps remove them where possible, deterministically. The result already carries the optimised CDS with its GC, restriction-site screen and translation check, so re-verifying it with translate, gc_content or restriction_sites adds nothing.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence to back-translate (one-letter codes).'),
      host: { type: 'string', enum: CODON_HOSTS, description: 'Expression host; default "e_coli".' },
      avoid_enzymes: { type: 'array', items: { type: 'string' }, description: 'Restriction sites to avoid introducing (enzyme names from the built-in table).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['host', 'dna_sequence', 'length', 'gc_percent', 'avoided_sites_remaining', 'notes'],
    properties: {
      host: { type: 'string', enum: CODON_HOSTS },
      dna_sequence: { type: 'string' },
      length: { type: 'integer' },
      gc_percent: { type: 'number' },
      avoided_sites_remaining: { type: 'integer' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [
      `${value.host} codon-optimized DNA: ${value.length} bp, GC ${value.gc_percent}%`,
      value.dna_sequence,
    ];
    for (const note of value.notes) lines.push(`note: ${note}`);
    if (value.avoided_sites_remaining > 0) lines.push(`WARNING: ${value.avoided_sites_remaining} avoided site(s) could not be removed by synonymous codons`);
    lines.push('Optimization uses published high-frequency codon tables — heuristic, not a guarantee of expression level.');
    return lines.join('\n');
  },
  execute(args) {
    return codonOptimize(args.sequence, {
      host: args.host ?? 'e_coli',
      avoidEnzymes: args.avoid_enzymes ?? [],
    });
  },
});

// ── v17: protein sequence plots (helical wheel, hydropathy) ─────────────────

const WHEEL_RESIDUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'amino_acid', 'class', 'angle_degrees', 'x', 'y', 'hydropathy', 'hydrophobicity'],
  properties: {
    position: { type: 'integer', description: '1-based position in the protein.' },
    amino_acid: { type: 'string' },
    class: { type: 'string', enum: ['hydrophobic', 'polar', 'acidic', 'basic'] },
    angle_degrees: { type: 'number', description: 'Wheel angle, 0-360 (residue 1 at the top, clockwise).' },
    x: { type: 'number', description: 'Unit-circle x (-1..1) for replotting.' },
    y: { type: 'number', description: 'Unit-circle y (-1..1).' },
    hydropathy: { type: 'number', description: 'Kyte-Doolittle value of this residue.' },
    hydrophobicity: { type: 'number', description: 'Eisenberg consensus value used for the hydrophobic moment.' },
  },
};

const helicalWheelTool = (ctx) => define({
  // It always writes the SVG (output_path only chooses the name), so it is
  // never concurrency-safe; the old predicate marked the common case safe.
  safe: false,
  name: 'molbio_helical_wheel',
  description: 'Draw the helical wheel (Schiffer-Edmundson projection) of a peptide or protein stretch and analyse it: residues are placed 100° apart on the circle (3.6 residues per turn of an ideal alpha-helix), coloured by residue class (hydrophobic/polar/acidic/basic), with the Eisenberg hydrophobic moment μH of the stretch and the maximum μH over every window of moment_window residues (11 by default). An amphipathic helix shows one hydrophobic face and one polar face. The tool writes the SVG file itself (auto_view, default true); all values are sequence-propensity estimates from published scales, not a structure prediction.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein/peptide sequence (one-letter amino acid codes).'),
      start: { type: 'integer', description: '1-based first residue drawn (default 1).' },
      residues_per_turn: { type: 'number', description: 'Helical periodicity (2-6, default 3.6 for an alpha-helix).' },
      moment_window: { type: 'integer', description: 'Window for the maximum hydrophobic moment (2-40, default 11, Eisenberg\'s standard).' },
      rotations: { type: 'integer', description: 'How many turns to draw (1-6, default 4).' },
      title: { type: 'string', description: 'Title drawn on the SVG (default "Helical wheel").' },
      output_path: { type: 'string', description: 'Optional SVG file path; default helical-wheel.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['start', 'end', 'window', 'residues_shown', 'residues_per_turn', 'degrees_per_residue', 'moment_window', 'hydrophobic_moment', 'mean_hydrophobicity', 'maximum_window_moment', 'maximum_window_start', 'hydrophobic_fraction', 'class_counts', 'residues', 'notes', 'svg_path'],
    properties: {
      start: { type: 'integer' },
      end: { type: 'integer' },
      window: { type: 'string', description: 'The residues actually drawn.' },
      residues_shown: { type: 'integer' },
      residues_per_turn: { type: 'number' },
      degrees_per_residue: { type: 'number' },
      moment_window: { type: 'integer' },
      hydrophobic_moment: { type: 'number', description: 'Eisenberg μH of the drawn stretch (per residue).' },
      mean_hydrophobicity: { type: 'number', description: 'Mean Eisenberg hydrophobicity of the stretch.' },
      maximum_window_moment: { type: 'number', description: 'Highest μH over all windows of moment_window residues.' },
      maximum_window_start: { type: 'integer', description: '1-based start of the window with the highest μH.' },
      hydrophobic_fraction: { type: 'number', description: 'Fraction of drawn residues in the hydrophobic class.' },
      class_counts: {
        type: 'object',
        additionalProperties: false,
        required: ['hydrophobic', 'polar', 'acidic', 'basic'],
        properties: {
          hydrophobic: { type: 'integer' },
          polar: { type: 'integer' },
          acidic: { type: 'integer' },
          basic: { type: 'integer' },
        },
      },
      residues: { type: 'array', items: WHEEL_RESIDUE_SCHEMA },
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
      `helical wheel for residues ${value.start}-${value.end} (${value.residues_shown} residues, ${value.degrees_per_residue}°/residue, ${value.residues_per_turn} per turn) — SVG written to ${value.svg_path}`,
      `hydrophobic moment μH ${value.hydrophobic_moment} (mean hydrophobicity ${value.mean_hydrophobicity}); maximum ${value.maximum_window_moment} over ${value.moment_window}-residue windows starting at ${value.maximum_window_start}`,
      `residue classes: ${Object.entries(value.class_counts).map(([key, count]) => `${key} ${count}`).join(', ')} (hydrophobic fraction ${value.hydrophobic_fraction})`,
    ];
    for (const note of value.notes) lines.push(`note: ${note}`);
    lines.push(value.auto_viewed === true ? 'Opened automatically in your default viewer.' : 'Open the SVG file to view it.');
    lines.push('Residue classes and μH use published scales (Kyte-Doolittle, Eisenberg 1984) — sequence propensity, not a structure prediction.');
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const wheel = helicalWheel(args.sequence, {
      start: args.start,
      residuesPerTurn: args.residues_per_turn,
      momentWindow: args.moment_window,
      rotations: args.rotations,
    });
    const svg = renderHelicalWheel(wheel, { title: args.title ?? 'Helical wheel' });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, 'helical-wheel.svg');
    const classCounts = {
      hydrophobic: wheel.class_counts.hydrophobic ?? 0,
      polar: wheel.class_counts.polar ?? 0,
      acidic: wheel.class_counts.acidic ?? 0,
      basic: wheel.class_counts.basic ?? 0,
    };
    // `sequence` is the analysis input, not part of this tool's output schema.
    const { sequence: analyzedSequence, ...wheelFields } = wheel;
    void analyzedSequence;
    return mergePictureOutputs({
      ...wheelFields,
      class_counts: classCounts,
      svg_path: file,
      auto_viewed: viewed,
    }, attached);
  },
});

const HYDROPATHY_POINT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'amino_acid', 'hydropathy', 'window'],
  properties: {
    position: { type: 'integer' },
    amino_acid: { type: 'string' },
    hydropathy: { type: 'number', description: 'Kyte-Doolittle window average centred on this residue.' },
    window: { type: 'array', items: { type: 'integer' }, description: '1-based inclusive residue range averaged.' },
  },
};

const HYDROPATHY_PEAK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'end', 'length', 'maximum', 'maximum_position'],
  properties: {
    start: { type: 'integer', description: '1-based first residue of the peak.' },
    end: { type: 'integer' },
    length: { type: 'integer' },
    maximum: { type: 'number', description: 'Highest window average in the peak.' },
    maximum_position: { type: 'integer' },
  },
};

const hydropathyTool = (ctx) => define({
  // Always writes the SVG; see the helical-wheel note.
  safe: false,
  name: 'molbio_hydropathy_plot',
  description: 'Plot the Kyte-Doolittle hydropathy profile of a protein: a sliding-window average (window, default 9; use 19-21 for transmembrane spans), the GRAVY value, and every peak whose window average reaches the threshold (default 1.6, the classic membrane-spanning cutoff). The tool writes the SVG file itself (auto_view, default true); the per-residue profile is also returned so it can feed further analysis. Values are the Kyte-Doolittle propensity scale, not a topology prediction.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence (one-letter amino acid codes).'),
      window: { type: 'integer', description: 'Sliding-window length in residues (3-51, default 9; 19-21 for transmembrane spans).' },
      threshold: { type: 'number', description: 'Window average that counts as a hydrophobic peak (-4.5..4.5, default 1.6).' },
      title: { type: 'string', description: 'Title drawn on the SVG (default "Kyte-Doolittle hydropathy").' },
      output_path: { type: 'string', description: 'Optional SVG file path; default hydropathy.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'window', 'threshold', 'gravy', 'mean_profile', 'minimum_hydropathy', 'maximum_hydropathy', 'peaks', 'points', 'svg_path'],
    properties: {
      length: { type: 'integer' },
      window: { type: 'integer' },
      threshold: { type: 'number' },
      gravy: { type: 'number', description: 'Grand average of hydropathy over the whole protein.' },
      mean_profile: { type: 'number', description: 'Mean of the windowed profile.' },
      minimum_hydropathy: { type: 'number' },
      maximum_hydropathy: { type: 'number' },
      peaks: { type: 'array', items: HYDROPATHY_PEAK_SCHEMA },
      points: { type: 'array', items: HYDROPATHY_POINT_SCHEMA },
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
      `Kyte-Doolittle hydropathy: ${value.length} aa, window ${value.window}, threshold ${value.threshold}; GRAVY ${value.gravy} (SVG written to ${value.svg_path})`,
      `profile range ${value.minimum_hydropathy} .. ${value.maximum_hydropathy} (mean ${value.mean_profile})`,
    ];
    if (value.peaks.length === 0) {
      lines.push(`no window average reaches the ${value.threshold} threshold — no candidate membrane-spanning stretch at this window size`);
    } else {
      lines.push(`${value.peaks.length} peak(s) at or above the threshold:`);
      for (const peak of value.peaks) lines.push(`  ${peak.start}-${peak.end} (${peak.length} aa, max ${peak.maximum} at ${peak.maximum_position})`);
    }
    lines.push(value.auto_viewed === true ? 'Opened automatically in your default viewer.' : 'Open the SVG file to view it.');
    lines.push('Kyte-Doolittle values are a sequence propensity scale — a peak is a candidate span, not a proven topology.');
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const profile = hydropathyProfile(args.sequence, { window: args.window, threshold: args.threshold });
    const svg = renderHydropathyPlot(profile, { title: args.title ?? 'Kyte-Doolittle hydropathy' });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, 'hydropathy.svg');
    return mergePictureOutputs({ ...profile, svg_path: file, auto_viewed: viewed }, attached);
  },
});

// ── plugin apply ────────────────────────────────────────────────────────────

// ── v0.28.0: protein annotation (#13/#14/#21) ───────────────────────────────

const PTM_SITE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'motif', 'position', 'context'],
  properties: {
    type: { type: 'string' },
    motif: { type: 'string' },
    position: { type: 'integer' },
    context: { type: 'string' },
  },
};

const proteinFeaturesTool = define({
  name: 'molbio_protein_features',
  description: 'Scan a protein for post-translational-modification motifs (N-glycosylation N-{P}-[S/T], C-mannosylation W-x-x-W, N-terminal N-myristoylation, SUMOylation [LIVFM]-K-x-E, PKA R-R-x-[S/T], CK2 [S/T]-x-x-[D/E], proline-directed [S/T]-P), SEG-style low-complexity regions from an entropy window, and composition flags (aromaticity, instability index with its stable/unstable call). Motifs are linear consensus patterns and low complexity is an entropy approximation — a match is a candidate, not evidence that the site is modified.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence (one-letter amino acid codes).'),
      window: { type: 'integer', description: 'Low-complexity entropy window in residues (4-50, default 12).' },
      entropy_threshold: { type: 'number', description: 'Entropy threshold in bits (0-4.5, default 2.2); windows below it are low complexity.' },
      max_sites: { type: 'integer', description: 'Maximum reported PTM sites (1-2000, default 200).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'ptm_sites', 'low_complexity_regions', 'composition', 'window', 'entropy_threshold', 'truncated', 'notes'],
    properties: {
      length: { type: 'integer' },
      ptm_sites: { type: 'array', items: PTM_SITE_SCHEMA },
      low_complexity_regions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'end', 'length', 'entropy', 'min_window_entropy'],
          properties: {
            start: { type: 'integer' },
            end: { type: 'integer' },
            length: { type: 'integer' },
            entropy: { type: 'number' },
            min_window_entropy: { type: 'number' },
          },
        },
      },
      composition: {
        type: 'object',
        additionalProperties: false,
        required: ['aromaticity', 'instability_index', 'instability_class'],
        properties: {
          aromaticity: { type: 'number' },
          instability_index: { type: 'number' },
          instability_class: { type: 'string', enum: ['stable', 'unstable'] },
        },
      },
      window: { type: 'integer' },
      entropy_threshold: { type: 'number' },
      truncated: { type: 'boolean' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`${value.length} aa · ${value.ptm_sites.length} PTM site(s) · ${value.low_complexity_regions.length} low-complexity region(s)`];
    if (value.ptm_sites.length === 0) lines.push('PTM sites: none matched the built-in motifs');
    else {
      lines.push('PTM sites:');
      for (const site of value.ptm_sites.slice(0, 20)) lines.push(`  ${site.position}: ${site.type} (${site.motif}) ${site.context}`);
      if (value.ptm_sites.length > 20) lines.push(`  ... ${value.ptm_sites.length - 20} more`);
    }
    if (value.low_complexity_regions.length > 0) {
      lines.push(`low-complexity regions (entropy < ${value.entropy_threshold} bits, window ${value.window}):`);
      for (const region of value.low_complexity_regions.slice(0, 10)) lines.push(`  ${region.start}-${region.end} (${region.length} aa, entropy ${region.entropy} bits)`);
    }
    lines.push(`aromaticity ${value.composition.aromaticity} · instability index ${value.composition.instability_index} (${value.composition.instability_class}; >40 is conventionally unstable)`);
    lines.push('Heuristics: linear motif matches and an entropy-window low-complexity approximation (SEG-style, not SEG); not a modification predictor.');
    return lines.join('\n');
  },
  execute(args) {
    return scanProteinFeatures(args.sequence, {
      window: args.window,
      entropyThreshold: args.entropy_threshold,
      maxSites: args.max_sites,
    });
  },
});

const SIGNAL_CANDIDATE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['cleavage_after', 'score'],
  properties: {
    cleavage_after: { type: 'integer' },
    score: { type: 'number' },
  },
};

const TM_SEGMENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'end', 'length', 'mean_hydropathy', 'peak_position'],
  properties: {
    start: { type: 'integer' },
    end: { type: 'integer' },
    length: { type: 'integer' },
    mean_hydropathy: { type: 'number' },
    peak_position: { type: 'integer' },
  },
};

const signalPeptideTool = (ctx) => define({
  safe: false,
  name: 'molbio_signal_peptide',
  description: 'Score N-terminal signal-peptide cleavage with the von Heijne 1986 position weights (the EMBOSS sigcleave table, eukaryote or gram-negative) and list candidate transmembrane segments with the same Kyte-Doolittle window molbio_hydropathy_plot uses. Returns the best cleavage position (residues in the signal peptide), the signal peptide itself, candidate cleavage sites above the threshold, and a score-profile SVG written to the workspace. A score above the threshold is a candidate, NOT a SignalP prediction; topology/orientation is not predicted.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence (one-letter amino acid codes).'),
      organism: { type: 'string', enum: ['eukaryote', 'gram_negative'], description: 'Which von Heijne table to use (default eukaryote).' },
      threshold: { type: 'number', description: 'Minimum score to report a cleavage site (-20 to 20, default 3.5 = EMBOSS sigcleave minweight).' },
      max_cleavage: { type: 'integer', description: 'Only score cleavage positions up to this residue (15-200, default 50; signal peptides are N-terminal).' },
      tm_window: { type: 'integer', description: 'Kyte-Doolittle window for transmembrane segments (3-51, default 19).' },
      tm_threshold: { type: 'number', description: 'Kyte-Doolittle threshold for transmembrane segments (-4.5 to 4.5, default 1.6).' },
      title: { type: 'string', description: 'Title drawn on the SVG (default "Signal-peptide score profile").' },
      output_path: { type: 'string', description: 'Optional SVG file path; default signal-peptide.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application (default true).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'organism', 'threshold', 'cleavable', 'best_score', 'cleavage_after', 'scanned_to', 'window_start', 'window_end', 'signal_peptide', 'mature_sequence', 'candidates', 'transmembrane_segments', 'tm_window', 'tm_threshold', 'svg_path', 'auto_viewed', 'notes'],
    properties: {
      length: { type: 'integer' },
      organism: { type: 'string', enum: ['eukaryote', 'gram_negative'] },
      threshold: { type: 'number' },
      cleavable: { type: 'boolean' },
      best_score: { type: 'number' },
      cleavage_after: { type: 'integer' },
      scanned_to: { type: 'integer' },
      window_start: { type: 'integer' },
      window_end: { type: 'integer' },
      signal_peptide: { type: 'string' },
      mature_sequence: { type: 'string' },
      candidates: { type: 'array', items: SIGNAL_CANDIDATE_SCHEMA },
      transmembrane_segments: { type: 'array', items: TM_SEGMENT_SCHEMA },
      tm_window: { type: 'integer' },
      tm_threshold: { type: 'number' },
      svg_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`${value.length} aa · ${value.organism} weights · threshold ${value.threshold}`];
    if (value.cleavable) {
      lines.push(`candidate signal peptide: cleavage after residue ${value.cleavage_after} (score ${value.best_score}, window ${value.window_start}-${value.window_end})`);
      lines.push(`signal peptide (${value.signal_peptide.length} aa): ${value.signal_peptide}`);
      lines.push(`mature protein starts at residue ${value.cleavage_after + 1} (${value.mature_sequence.length} aa)`);
    } else lines.push(`no cleavage site above ${value.threshold} (best score ${value.best_score} over the first ${value.scanned_to} residues)`);
    if (value.candidates.length > 1) lines.push(`other candidates: ${value.candidates.slice(1, 6).map((c) => `${c.cleavage_after} (${c.score})`).join(', ')}`);
    if (value.transmembrane_segments.length === 0) lines.push(`no candidate transmembrane segment above ${value.tm_threshold} (window ${value.tm_window})`);
    else lines.push(`candidate transmembrane segments: ${value.transmembrane_segments.map((s) => `${s.start}-${s.end} (${s.length} aa)`).join(', ')}`);
    lines.push('Heuristics: von Heijne 1986 weights and Kyte-Doolittle runs — candidates, not SignalP/TMHMM predictions; topology is not predicted.');
    lines.push(`score profile: ${value.svg_path}${value.auto_viewed ? ' (opened in the default viewer)' : ''}`);
    return lines.join('\n') + imageNote(value);
  },
  async execute(args, exec) {
    const analysis = signalPeptideAnalysis(args.sequence, {
      organism: args.organism,
      threshold: args.threshold,
      maxCleavage: args.max_cleavage,
      tmWindow: args.tm_window,
      tmThreshold: args.tm_threshold,
    });
    const { profile, ...value } = analysis;
    const svg = renderSignalPeptideProfile(analysis, { title: args.title });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, 'signal-peptide');
    return mergePictureOutputs({ ...value, svg_path: file, auto_viewed: viewed }, attached);
  },
});

const ANTIGENIC_REGION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'end', 'length', 'peak_position', 'peak_propensity', 'parker_mean', 'emini_mean', 'flexibility_mean'],
  properties: {
    start: { type: 'integer' },
    end: { type: 'integer' },
    length: { type: 'integer' },
    peak_position: { type: 'integer' },
    peak_propensity: { type: 'number' },
    parker_mean: { type: 'number' },
    emini_mean: { type: 'number' },
    flexibility_mean: { type: 'number' },
  },
};

const antigenicityTool = define({
  name: 'molbio_antigenicity',
  description: 'Rank candidate surface-exposed (antigenic) regions with the Kolaskar & Tongaonkar 1990 7-mer antigenic propensity, and report Parker hydrophilicity, Emini accessibility and Vihinen flexibility as region means. A residue is selected when its 7-mer <A(p)> reaches the protein mean (or 1.0 when that mean is at least 1.0); a region needs at least min_region_length consecutive selected residues. This is a documented propensity ranking, NOT an epitope predictor (BepiPred/NetMHC are trained models with different semantics).',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence (one-letter amino acid codes).'),
      min_region_length: { type: 'integer', description: 'Minimum consecutive selected residues for a region (1-100, default 6).' },
      max_regions: { type: 'integer', description: 'Maximum reported regions (1-200, default 20).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'window', 'mean_propensity', 'threshold', 'regions', 'parker_mean', 'emini_mean', 'flexibility_mean', 'truncated', 'notes'],
    properties: {
      length: { type: 'integer' },
      window: { type: 'integer' },
      mean_propensity: { type: 'number' },
      threshold: { type: 'number' },
      regions: { type: 'array', items: ANTIGENIC_REGION_SCHEMA },
      parker_mean: { type: 'number' },
      emini_mean: { type: 'number' },
      flexibility_mean: { type: 'number' },
      truncated: { type: 'boolean' },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [`${value.length} aa · mean A(p) ${value.mean_propensity} · selection threshold ${value.threshold} · ${value.regions.length} candidate region(s)`];
    for (const region of value.regions.slice(0, 10)) {
      lines.push(`  ${region.start}-${region.end} (${region.length} aa, peak ${region.peak_propensity} at ${region.peak_position}; Parker ${region.parker_mean}, Emini ${region.emini_mean}, flexibility ${region.flexibility_mean})`);
    }
    if (value.regions.length > 10) lines.push(`  ... ${value.regions.length - 10} more`);
    lines.push('Heuristic ranking (Kolaskar-Tongaonkar 1990 propensity), not an epitope predictor; the three scales are reported separately, not combined into one score.');
    return lines.join('\n');
  },
  execute(args) {
    return antigenicityProfile(args.sequence, {
      minRegionLength: args.min_region_length,
      maxRegions: args.max_regions,
    });
  },
});

const coiledCoilDisorderTool = define({
  name: 'molbio_coiled_coil_disorder',
  description: 'Estimate coiled-coil, disorder and FoldIndex heuristics for a protein sequence: a COILS-style 28-residue window log-odds scan over all seven heptad registers (simplified heptad-propensity matrix, not the original Lupas COILS matrix), an IUPred-style local pairwise-energy disorder profile (Kyte-Doolittle contact energies, window default 25; NOT IUPred/IUPred2A), and the charge-hydropathy / FoldIndex boundary (2.785 * normalized mean hydropathy - |mean net charge at pH 7| - 1.151). Returns candidate coiled-coil regions, disorder regions, the whole-protein FoldIndex, and per-residue disorder scores. All numbers are sequence heuristics, not trained structure predictors.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Protein sequence (one-letter amino acid codes).'),
      disorder_window: { type: 'integer', minimum: 5, maximum: 101, description: 'Odd local window in residues for the disorder energy average (5-101, default 25).' },
      disorder_threshold: { type: 'number', minimum: 0, maximum: 1, description: 'Disorder score threshold for a region (0-1, default 0.5).' },
      min_region_length: { type: 'integer', minimum: 1, maximum: 1000, description: 'Minimum consecutive residues for a reported disorder region (default 3).' },
      coiled_coil_threshold: { type: 'number', minimum: 0, maximum: 1, description: 'Heuristic coiled-coil probability-like score threshold (0-1, default 0.5).' },
      max_regions: { type: 'integer', minimum: 1, maximum: 2000, description: 'Maximum reported coiled-coil and disorder regions (default 200 each).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['length', 'disorder_window', 'disorder_threshold', 'min_region_length', 'coiled_coil_threshold', 'coiled_coil', 'disorder', 'fold_index', 'notes'],
    properties: {
      length: { type: 'integer' },
      disorder_window: { type: 'integer' },
      disorder_threshold: { type: 'number' },
      min_region_length: { type: 'integer' },
      coiled_coil_threshold: { type: 'number' },
      coiled_coil: {
        type: 'object',
        additionalProperties: false,
        required: ['evaluated', 'window', 'registers_scanned', 'best_score', 'best_probability', 'best_start', 'best_end', 'best_register', 'regions', 'truncated'],
        properties: {
          evaluated: { type: 'boolean' },
          window: { type: 'integer' },
          registers_scanned: { type: 'integer' },
          best_score: { type: 'number' },
          best_probability: { type: 'number' },
          best_start: { type: 'integer' },
          best_end: { type: 'integer' },
          best_register: { type: 'integer' },
          regions: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['start', 'end', 'length', 'peak_window_start', 'peak_window_end', 'register', 'score', 'probability'],
              properties: {
                start: { type: 'integer' },
                end: { type: 'integer' },
                length: { type: 'integer' },
                peak_window_start: { type: 'integer' },
                peak_window_end: { type: 'integer' },
                register: { type: 'integer' },
                score: { type: 'number' },
                probability: { type: 'number' },
              },
            },
          },
          truncated: { type: 'boolean' },
        },
      },
      disorder: {
        type: 'object',
        additionalProperties: false,
        required: ['window', 'threshold', 'min_region_length', 'mean_score', 'max_score', 'max_position', 'regions', 'truncated', 'points'],
        properties: {
          window: { type: 'integer' },
          threshold: { type: 'number' },
          min_region_length: { type: 'integer' },
          mean_score: { type: 'number' },
          max_score: { type: 'number' },
          max_position: { type: 'integer' },
          regions: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['start', 'end', 'length', 'mean_score', 'max_score', 'max_position'],
              properties: {
                start: { type: 'integer' },
                end: { type: 'integer' },
                length: { type: 'integer' },
                mean_score: { type: 'number' },
                max_score: { type: 'number' },
                max_position: { type: 'integer' },
              },
            },
          },
          truncated: { type: 'boolean' },
          points: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['position', 'amino_acid', 'score'],
              properties: {
                position: { type: 'integer' },
                amino_acid: { type: 'string' },
                score: { type: 'number' },
              },
            },
          },
        },
      },
      fold_index: {
        type: 'object',
        additionalProperties: false,
        required: ['mean_hydropathy', 'mean_hydropathy_normalized', 'mean_net_charge_ph7', 'abs_mean_net_charge_ph7', 'charge_hydropathy_boundary', 'fold_index', 'fold_index_class', 'charge_hydropathy_class', 'pka_set'],
        properties: {
          mean_hydropathy: { type: 'number' },
          mean_hydropathy_normalized: { type: 'number' },
          mean_net_charge_ph7: { type: 'number' },
          abs_mean_net_charge_ph7: { type: 'number' },
          charge_hydropathy_boundary: { type: 'number' },
          fold_index: { type: 'number' },
          fold_index_class: { type: 'string', enum: ['folded_tendency', 'disordered_tendency'] },
          charge_hydropathy_class: { type: 'string', enum: ['folded_tendency', 'disordered_tendency'] },
          pka_set: { type: 'string' },
        },
      },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [];
    const coil = value.coiled_coil;
    if (!coil.evaluated) lines.push(`${value.length} aa · coiled-coil: not evaluated (shorter than the 28-residue window)`);
    else {
      lines.push(`${value.length} aa · coiled-coil: best 28-residue window ${coil.best_start}-${coil.best_end} (register ${coil.best_register}, score ${coil.best_score}, p≈${coil.best_probability}); ${coil.regions.length} candidate region(s) at threshold ${value.coiled_coil_threshold}`);
      for (const region of coil.regions.slice(0, 10)) lines.push(`  coiled-coil ${region.start}-${region.end} (${region.length} aa; peak ${region.peak_window_start}-${region.peak_window_end}, register ${region.register}, score ${region.score}, p≈${region.probability})`);
      if (coil.regions.length > 10) lines.push(`  ... ${coil.regions.length - 10} more`);
      if (coil.truncated) lines.push('  coiled-coil region list truncated');
    }
    const disorder = value.disorder;
    lines.push(`disorder (IUPred-style local pairwise energy, window ${disorder.window}): mean ${disorder.mean_score}, max ${disorder.max_score} at ${disorder.max_position}; ${disorder.regions.length} region(s) at or above ${value.disorder_threshold} (min length ${value.min_region_length})`);
    for (const region of disorder.regions.slice(0, 10)) lines.push(`  disorder ${region.start}-${region.end} (${region.length} aa, mean ${region.mean_score}, max ${region.max_score} at ${region.max_position})`);
    if (disorder.regions.length > 10) lines.push(`  ... ${disorder.regions.length - 10} more`);
    if (disorder.truncated) lines.push('  disorder region list truncated');
    const fi = value.fold_index;
    lines.push(`FoldIndex ${fi.fold_index} (${fi.fold_index_class}); mean hydropathy ${fi.mean_hydropathy} (normalized ${fi.mean_hydropathy_normalized}), mean charge at pH 7 ${fi.mean_net_charge_ph7} (|q| ${fi.abs_mean_net_charge_ph7}); charge-hydropathy boundary ${fi.charge_hydropathy_boundary}`);
    for (const note of value.notes) lines.push(`note: ${note}`);
    return lines.join('\n');
  },
  execute(args) {
    return proteinDisorderProfile(args.sequence, {
      disorderWindow: args.disorder_window,
      disorderThreshold: args.disorder_threshold,
      minRegionLength: args.min_region_length,
      coiledCoilThreshold: args.coiled_coil_threshold,
      maxRegions: args.max_regions,
    });
  },
});

export { proteinPropsTool, proteinChargeTool, peptideDigestTool, codonOptimizeTool, helicalWheelTool, hydropathyTool, proteinFeaturesTool, signalPeptideTool, antigenicityTool, coiledCoilDisorderTool };
