// dsh-molbio-tools/tools/primers.mjs — primer and probe design.

import { designPrimers, designIntronPrimers } from '../design.mjs';
import { normalizeSequence, primerTm, baseCounts, selfComplementarity, hairpinThermo, findRuns, findRepeats, findHairpins, selfAnyScore, selfEndScore, endStability5, endGcCount5, dimerPotential, dimerThermo, MolbioInputError, MAX_PRIMER_LENGTH } from '../lib.mjs';
import { checkMultiplex } from '../multiplex.mjs';
import { workspaceFilePath, writeWorkspaceFile } from '../papers.mjs';
import { PROBE_CHEMISTRY, resolveProbeOptions, designTaqmanProbes, taqmanOrderRows, taqmanOrderCsv } from '../taqman.mjs';
import { analyzeDuplex } from '../thermo.mjs';
import { define, optionalNumber, requiredString } from './toolkit.mjs';
import { loadSequenceFromPath } from './sequence-input.mjs';
import { fsService, resolveSandboxPolicy } from './workspace.mjs';

// ── shared output fragments ─────────────────────────────────────────────────

const RUN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['base', 'count', 'start'],
  properties: {
    base: { type: 'string' },
    count: { type: 'integer' },
    start: { type: 'integer' },
  },
};

const REPEAT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['motif', 'count', 'start'],
  properties: {
    motif: { type: 'string' },
    count: { type: 'integer' },
    start: { type: 'integer' },
  },
};

const HAIRPIN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'stem', 'loop', 'pairs', 'score'],
  properties: {
    start: { type: 'integer' },
    stem: { type: 'integer' },
    loop: { type: 'integer' },
    pairs: { type: 'integer' },
    score: { type: 'integer' },
  },
};

const PRIMER_REPORT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['length', 'gc_percent', 'runs', 'repeats', 'self_complement_score', 'self_consecutive', 'self_3prime_pairs', 'hairpins'],
  properties: {
    length: { type: 'integer' },
    gc_percent: { type: 'number' },
    runs: { type: 'array', items: RUN_SCHEMA },
    repeats: { type: 'array', items: REPEAT_SCHEMA },
    self_complement_score: { type: 'integer' },
    self_consecutive: { type: 'integer' },
    self_3prime_pairs: { type: 'integer' },
    hairpins: { type: 'array', items: HAIRPIN_SCHEMA },
    self_any_score: { type: 'number', description: 'Primer3-style self-complementarity alignment score (match +1/mismatch -1/gap -0.25; threshold 8.0).' },
    self_end_score: { type: 'number', description: 'Primer3-style 3\'-anchored self-complementarity score (threshold 3.0).' },
    hairpin_tm: { type: 'number', description: 'Melting temperature of the most stable hairpin (°C, 0 = none; Primer3 threshold 47).' },
    end_stability_kcal: { type: 'number', description: 'ΔG(37 °C) of the last five 3\' bases in kcal/mol (more negative = more stable; Primer3 limit 9.0).' },
    end_gc_count: { type: 'integer', description: 'G/C bases among the last five 3\' bases.' },
  },
};

const primerTmTool = define({
  name: 'molbio_primer_tm',
  description: 'Estimate primer melting temperature with the SantaLucia (1998) nearest-neighbour model, salt-corrected for monovalent cations and magnesium (von Ahsen 2001). Defaults: 50 mM Na+, 0 mM Mg2+, 0.8 mM dNTP, 500 nM primer. Treat the result as a design estimate (rounded to 0.01 °C), not a replacement for an instrument calibration.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Unambiguous DNA primer (A/C/G/T; U is read as T), 5\'→3\', at least 4 bases. Ambiguity codes have no nearest-neighbour parameters and are refused.'),
      na_mm: optionalNumber('Monovalent cation concentration in mM (default 50).'),
      mg_mm: optionalNumber('Magnesium concentration in mM (default 0).'),
      dntp_mm: optionalNumber('Total dNTP concentration in mM (default 0.8; only affects the Mg equivalence term when Mg > dNTP).'),
      primer_nm: optionalNumber('Primer concentration in nM (default 500).'),
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['tm_celsius', 'length', 'gc_percent', 'na_equivalent_mm'],
    properties: {
      tm_celsius: { type: 'number' },
      length: { type: 'integer' },
      gc_percent: { type: 'number' },
      na_equivalent_mm: { type: 'number' },
    },
  },
  render(value) {
    return `Tm ≈ ${value.tm_celsius} °C (${value.length} bp, GC ${value.gc_percent}%, Na+ equivalent ${value.na_equivalent_mm} mM) — SantaLucia 1998 NN estimate, salt-corrected.`;
  },
  execute(args) {
    const seq = normalizeSequence(args.sequence, 'primer sequence');
    const { tm_celsius, na_equivalent_mm } = primerTm(seq, {
      naMm: args.na_mm ?? 50,
      mgMm: args.mg_mm ?? 0,
      dntpMm: args.dntp_mm ?? 0.8,
      primerNm: args.primer_nm ?? 500,
    });
    const { gc, at } = baseCounts(seq);
    const unambiguous = gc + at;
    return {
      tm_celsius,
      length: seq.length,
      gc_percent: unambiguous === 0 ? 0 : Math.round((gc / unambiguous) * 10000) / 100,
      na_equivalent_mm,
    };
  },
});

function primerReport(seq) {
  const { gc, at } = baseCounts(seq);
  const unambiguous = gc + at;
  const sc = selfComplementarity(seq);
  const hairpinTm = hairpinThermo(seq, 200e-9)[0]?.tm ?? 0;
  return {
    length: seq.length,
    gc_percent: unambiguous === 0 ? 0 : Math.round((gc / unambiguous) * 10000) / 100,
    runs: findRuns(seq),
    repeats: findRepeats(seq),
    self_complement_score: sc.bestScore,
    self_consecutive: sc.bestConsecutive,
    self_3prime_pairs: sc.threePrimePairs,
    hairpins: findHairpins(seq),
    self_any_score: Math.round(selfAnyScore(seq) * 100) / 100,
    self_end_score: Math.round(selfEndScore(seq) * 100) / 100,
    hairpin_tm: hairpinTm,
    end_stability_kcal: endStability5(seq),
    end_gc_count: endGcCount5(seq),
  };
}

/** Refuse primers past the length the structure scorer is offered for. */
function limitPrimerLength(seq, label) {
  if (seq.length > MAX_PRIMER_LENGTH) {
    throw new MolbioInputError(`${label} is ${seq.length} bases; the limit is ${MAX_PRIMER_LENGTH} bases (self-complementarity and hairpin scoring is not a genome-scale model)`);
  }
  return seq;
}

const duplexThermoTool = define({
  name: 'molbio_duplex_thermo',
  description: 'Full nearest-neighbour thermodynamics of ONE DNA duplex: enthalpy (ΔH), entropy (ΔS, raw and salt-corrected), ΔG at 37 °C, and Tm, using the SAME SantaLucia (1998) parameters and von Ahsen (2001) salt/magnesium model as molbio_primer_tm and molbio_primer_check. Also reports the 3\'-end stability and the structure checks the primer tools score: hairpin stems (3-8 bp stems, 3-10 nt loops) and self-dimer / hetero-dimer melting temperatures. A partner may be supplied only when it is the exact reverse complement of sequence; mismatched duplexes have separate published parameter sets this tool does not carry, so they are REFUSED (with the mismatching positions named) rather than estimated. All values are design estimates, not measurements.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('One strand, 5\'→3\', A/C/G/T only, 4-200 bases.'),
      partner: { type: 'string', description: 'Optional opposite strand (5\'→3\'). Must be the exact reverse complement of sequence; a mismatched partner is refused rather than estimated.' },
      na_mm: optionalNumber('Monovalent cation concentration in mM (default 50).'),
      mg_mm: optionalNumber('Magnesium concentration in mM (default 1.5).'),
      dntp_mm: optionalNumber('Total dNTP concentration in mM (default 0.8; only affects the Mg equivalence term when Mg > dNTP).'),
      oligo_nm: optionalNumber('Strand concentration in nM used for Tm and the structure checks (default 250).'),
      hairpins: { type: 'integer', description: 'How many hairpin stems to report, highest Tm first (0-10, default 3; 0 disables the scan).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['sequence', 'length', 'gc_percent', 'conditions', 'duplex', 'end_stability_3p_kcal', 'hairpins', 'dimers', 'model'],
    properties: {
      sequence: { type: 'string' },
      partner: { type: 'string' },
      length: { type: 'integer' },
      gc_percent: { type: 'number' },
      conditions: {
        type: 'object',
        additionalProperties: false,
        required: ['na_mm', 'mg_mm', 'dntp_mm', 'oligo_nm', 'na_equivalent_mm'],
        properties: {
          na_mm: { type: 'number' },
          mg_mm: { type: 'number' },
          dntp_mm: { type: 'number' },
          oligo_nm: { type: 'number' },
          na_equivalent_mm: { type: 'number' },
        },
      },
      duplex: {
        type: 'object',
        additionalProperties: false,
        required: ['delta_h_kcal', 'delta_s_cal', 'delta_s_salt_cal', 'delta_g37_kcal', 'tm_celsius'],
        properties: {
          delta_h_kcal: { type: 'number' },
          delta_s_cal: { type: 'number' },
          delta_s_salt_cal: { type: 'number' },
          delta_g37_kcal: { type: 'number' },
          tm_celsius: { type: 'number' },
        },
      },
      end_stability_3p_kcal: { type: 'number' },
      hairpins: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'stem', 'loop', 'tm_celsius', 'delta_g37_kcal'],
          properties: {
            start: { type: 'integer' },
            stem: { type: 'integer' },
            loop: { type: 'integer' },
            tm_celsius: { type: 'number' },
            delta_g37_kcal: { type: 'number' },
          },
        },
      },
      dimers: {
        type: 'object',
        additionalProperties: false,
        required: ['homodimer_any_tm', 'homodimer_end_tm'],
        properties: {
          homodimer_any_tm: { type: 'number' },
          homodimer_end_tm: { type: 'number' },
          heterodimer_any_tm: { type: 'number' },
          heterodimer_end_tm: { type: 'number' },
        },
      },
      model: { type: 'string' },
    },
  },
  render(value) {
    const { duplex, conditions } = value;
    const lines = [
      `${value.length} bp, GC ${value.gc_percent}% — Tm ${duplex.tm_celsius} °C, ΔG°37 ${duplex.delta_g37_kcal} kcal/mol (ΔH ${duplex.delta_h_kcal} kcal/mol, ΔS ${duplex.delta_s_cal} cal/mol·K; salt-corrected ΔS ${duplex.delta_s_salt_cal})`,
      `conditions: ${conditions.na_mm} mM Na+, ${conditions.mg_mm} mM Mg2+, ${conditions.dntp_mm} mM dNTP, ${conditions.oligo_nm} nM strand (Na+ equivalent ${conditions.na_equivalent_mm} mM); 3'-end stability ΔG ${value.end_stability_3p_kcal} kcal/mol`,
    ];
    if (value.partner !== undefined) lines.push('partner: exact reverse complement (Watson–Crick duplex)');
    if (value.hairpins.length === 0) {
      lines.push('hairpins: none in the 3-8 bp stem / 3-10 nt loop window');
    } else {
      for (const hit of value.hairpins) {
        lines.push(`hairpin: stem ${hit.stem} bp + loop ${hit.loop} nt from position ${hit.start} — Tm ${hit.tm_celsius} °C, ΔG°37 ${hit.delta_g37_kcal} kcal/mol`);
      }
    }
    const d = value.dimers;
    lines.push(`dimers: homodimer Tm any ${d.homodimer_any_tm} °C / 3'-end ${d.homodimer_end_tm} °C${d.heterodimer_any_tm === undefined ? '' : `; heterodimer any ${d.heterodimer_any_tm} °C / 3'-end ${d.heterodimer_end_tm} °C`}`);
    lines.push('SantaLucia 1998 nearest-neighbour estimate, salt-corrected (von Ahsen 2001); Watson–Crick duplexes only, not a measurement.');
    return lines.join('\n');
  },
  execute(args) {
    return analyzeDuplex(args.sequence, {
      partner: args.partner,
      na_mm: args.na_mm,
      mg_mm: args.mg_mm,
      dntp_mm: args.dntp_mm,
      oligo_nm: args.oligo_nm,
      hairpins: args.hairpins,
    });
  },
});

const primerCheckTool = define({
  name: 'molbio_primer_check',
  description: 'Screen one primer (or a primer pair) for PCR design red flags: mononucleotide runs, short tandem repeats, self-complementarity (3\' end weighted), hairpins, and — for a pair — dimer potential via complementary alignment of the two primers. v12 adds Primer3-style thermodynamic metrics: self_any_score/self_end_score (alignment scores, thresholds 8.0/3.0), hairpin_tm (°C, threshold 47), end stability/end GC of the last five 3\' bases, and for pairs dimer_tm/dimer_end_tm (°C, thresholds 47). Interpret scores relatively: higher 3\'-weighted scores are riskier. Each primer is limited to 200 bases; longer input is refused before scoring.',
  parameters: {
    type: 'object',
    required: ['primer1'],
    properties: {
      primer1: requiredString('First primer sequence (5\'→3\').'),
      primer2: { type: 'string', description: 'Optional second primer (5\'→3\') for dimer analysis.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['primer1'],
    properties: {
      primer1: PRIMER_REPORT_SCHEMA,
      primer2: PRIMER_REPORT_SCHEMA,
      pair: {
        type: 'object',
        additionalProperties: false,
        required: ['score', 'max_consecutive', 'three_prime_pairs'],
        properties: {
          score: { type: 'integer' },
          max_consecutive: { type: 'integer' },
          three_prime_pairs: { type: 'integer' },
          dimer_tm: { type: 'number', description: 'Melting temperature of the most stable primer dimer (°C; Primer3 threshold 47).' },
          dimer_end_tm: { type: 'number', description: 'Dimer Tm when a 3\' end participates (°C; Primer3 threshold 47).' },
        },
      },
    },
  },
  render(value) {
    const lines = [];
    const fmt = (label, report) => {
      lines.push(`${label}: ${report.length} bp, GC ${report.gc_percent}%`);
      if (report.runs.length > 0) lines.push(`  runs: ${report.runs.map((r) => `${r.base}x${r.count}@${r.start}`).join(', ')}`);
      if (report.repeats.length > 0) lines.push(`  repeats: ${report.repeats.map((r) => `(${r.motif})x${r.count}@${r.start}`).join(', ')}`);
      lines.push(`  self-complementarity: score ${report.self_complement_score}, max consecutive ${report.self_consecutive}, 3\' pairs ${report.self_3prime_pairs}/6`);
      lines.push(`  Primer3-style: self-any ${report.self_any_score} (≤8), self-end ${report.self_end_score} (≤3), hairpin Tm ${report.hairpin_tm} °C (≤47), 3'-end ΔG ${report.end_stability_kcal} kcal/mol (≥ -9), 3'-end GC ${report.end_gc_count}/5`);
      if (report.hairpins.length > 0) lines.push(`  hairpins: ${report.hairpins.map((h) => `stem ${h.stem}/loop ${h.loop}@${h.start} (score ${h.score})`).join(', ')}`);
    };
    fmt('primer1', value.primer1);
    if (value.primer2 !== undefined) fmt('primer2', value.primer2);
    if (value.pair !== undefined) {
      lines.push(`pair (dimer): score ${value.pair.score}, max consecutive ${value.pair.max_consecutive}, 3\' pairs ${value.pair.three_prime_pairs}/6`);
      lines.push(`pair Primer3-style: dimer Tm ${value.pair.dimer_tm} °C (≤47), 3'-end dimer Tm ${value.pair.dimer_end_tm} °C (≤47)`);
    }
    return lines.join('\n');
  },
  execute(args) {
    const p1 = limitPrimerLength(normalizeSequence(args.primer1, 'primer1'), 'primer1');
    const out = { primer1: primerReport(p1) };
    if (args.primer2 !== undefined && args.primer2 !== null) {
      const p2 = limitPrimerLength(normalizeSequence(args.primer2, 'primer2'), 'primer2');
      out.primer2 = primerReport(p2);
      const d = dimerPotential(p1, p2);
      const dt = dimerThermo(p1, p2, 200e-9);
      out.pair = { score: d.score, max_consecutive: d.maxConsecutive, three_prime_pairs: d.threePrimePairs, dimer_tm: dt.any_tm, dimer_end_tm: dt.end_tm };
    }
    return out;
  },
});

// ── primer design ───────────────────────────────────────────────────────────

const MISMATCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'template_base', 'primer_base', 'template_position', 'distance_from_3prime'],
  properties: {
    position: { type: 'integer', description: '1-based position of the mismatch in the primer (5\'→3\').' },
    template_base: { type: 'string', description: 'The base a perfectly matching primer would carry at this position (forward primers: the template base; reverse primers: its complement).' },
    primer_base: { type: 'string', description: 'The base the reported primer actually carries (' + '"primer_base !== template_base"' + ' marks a real mismatch).' },
    template_position: { type: 'integer', description: '1-based position on the template (forward strand) where the primer binds.' },
    distance_from_3prime: { type: 'integer', description: 'Number of bases between this mismatch and the primer 3\' end (0 = terminal base).' },
  },
};

const MISPRIMING_SITE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'strand', 'matches'],
  properties: {
    position: { type: 'integer', description: '1-based position on the template where the 3\' tail can anneal.' },
    strand: { type: 'string', enum: ['top', 'bottom'], description: 'The template strand the primer would bind at this site.' },
    matches: { type: 'integer', description: 'Complementary bases between the 3\' tail and this site.' },
  },
};

const PRIMER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['sequence', 'start', 'end', 'length', 'tm', 'gc_percent'],
  properties: {
    sequence: { type: 'string' },
    start: { type: 'integer' },
    end: { type: 'integer' },
    length: { type: 'integer' },
    tm: { type: 'number' },
    gc_percent: { type: 'number' },
    self_any: { type: 'number', description: 'Primer3-style self-complementarity alignment score.' },
    self_end: { type: 'number', description: 'Primer3-style 3\'-anchored self-complementarity score.' },
    hairpin_tm: { type: 'number', description: 'Melting temperature of the most stable hairpin (°C, 0 = none).' },
    end_stability_kcal: { type: 'number', description: 'ΔG(37 °C) of the last five 3\' bases in kcal/mol.' },
    end_gc_count: { type: 'integer', description: 'G/C bases among the last five 3\' bases.' },
    mismatch_count: { type: 'integer', description: 'Number of primer-template mismatches this primer carries (0 = exact match).' },
    mismatches: { type: 'array', items: MISMATCH_SCHEMA },
    mispriming_count: { type: 'integer', description: 'Extra template sites where the 3\' tail can anneal (mispriming check).' },
    mispriming_sites: { type: 'array', items: MISPRIMING_SITE_SCHEMA },
    target_distance: { type: 'integer', description: 'v13: bp between the primer 3\' end and target_position (present only when target_position is given).' },
  },
};

const designPrimersTool = define({
  name: 'molbio_design_primers',
  description: 'Design PCR primer pairs on a template. Scans forward and reverse primers that satisfy Tm (SantaLucia 1998 NN; defaults 50 mM Na+, 1.5 mM Mg2+, 200 nM primer — adjustable via na_mm/mg_mm/dntp_mm/primer_nm), GC content, length, GC clamp, mononucleotide runs, end stability and Primer3-style structural constraints (self-complementarity local alignment, hairpin and primer-dimer Tm at 47 °C), then ranks the pairs inside the amplicon window; lower penalty is better. One call returns the ranked pairs with their Tm, GC and penalties, so a follow-up primer_tm or primer_check pass is not needed. max_mismatches > 0 also allows a few positional mismatches (never at the 3\'-terminal base); check_mispriming penalises primers whose 3\' tail anneals at extra template sites; target_position prefers pairs whose nearer 3\' end lands close to that position. When nothing is returned, the parameters you set are the filters — relax the tightest one and call again.',
  parameters: {
    type: 'object',
    required: ['template'],
    properties: {
      template: requiredString('Template sequence to design primers on (IUPAC; the scanned window is at most 5000 bp — use region_start/region_end on larger templates).'),
      region_start: { type: 'integer', description: '1-based start of the region the amplicon must lie in (default 1).' },
      region_end: { type: 'integer', description: '1-based end of the region (default template end).' },
      primer_len_min: { type: 'integer', description: 'Minimum primer length (default 18).' },
      primer_len_max: { type: 'integer', description: 'Maximum primer length (default 28, max 40).' },
      tm_min: { type: 'number', description: 'Minimum primer Tm °C (default 55).' },
      tm_max: { type: 'number', description: 'Maximum primer Tm °C (default 65).' },
      gc_min: { type: 'number', description: 'Minimum primer GC% (default 40).' },
      gc_max: { type: 'number', description: 'Maximum primer GC% (default 60).' },
      amplicon_min: { type: 'integer', description: 'Minimum amplicon length bp (default 80).' },
      amplicon_max: { type: 'integer', description: 'Maximum amplicon length bp (default 1000).' },
      gc_clamp: { type: 'integer', description: 'Consecutive G/C bases required at the primer 3\' end (0-3, default 1). Replaces require_gc_clamp.' },
      require_gc_clamp: { type: 'boolean', description: 'Deprecated alias for gc_clamp: true = 1, false = 0. gc_clamp wins when both are given.' },
      max_run: { type: 'integer', description: 'Maximum allowed run of identical bases (default 3).' },
      max_self_any: { type: 'number', description: 'Maximum self-complementarity alignment score (match +1/mismatch -1/gap -0.25; default 8, the Primer3 default).' },
      max_self_end: { type: 'number', description: 'Maximum 3\'-anchored self-complementarity score (default 3, the Primer3 default).' },
      max_hairpin_tm: { type: 'number', description: 'Maximum hairpin folding Tm in °C (default 47, the Primer3 default).' },
      max_dimer_tm: { type: 'number', description: 'Maximum primer-dimer duplex Tm in °C (default 47, the Primer3 default).' },
      max_dimer_end_tm: { type: 'number', description: 'Maximum dimer Tm when a 3\' end participates in °C (default 47, the Primer3 default).' },
      max_end_stability: { type: 'number', description: 'Maximum |ΔG(37 °C)| of the last five 3\' bases in kcal/mol (default 9.0, the Primer3 default).' },
      max_end_gc: { type: 'integer', description: 'Maximum G/C bases allowed in the last five 3\' bases (default 5, the Primer3 default).' },
      max_tm_delta: { type: 'number', description: 'Maximum |Tm(forward) - Tm(reverse)| in °C (default 3).' },
      max_mismatches: { type: 'integer', description: 'Maximum primer-template mismatches the designer may introduce (0-5, default 0 = exact match required). Only used when no exact primer passes the constraints in a window; mismatches are never placed on the 3\'-terminal base.' },
      max_3prime_mismatches: { type: 'integer', description: 'Maximum mismatches tolerated inside the 3\'-terminal critical zone (mismatch_3prime_zone bases before the terminal base); default 0 (none).' },
      mismatch_3prime_zone: { type: 'integer', description: 'Length of the 3\'-terminal critical zone in bases (1-10, default 5); mismatches inside it require max_3prime_mismatches > 0.' },
      check_mispriming: { type: 'boolean', description: 'Check that the 3\' tail of each primer has no extra annealing sites on the template (either strand); default false. Extra sites are reported and penalized, and pairs beyond mispriming_max_sites are rejected.' },
      mispriming_3prime_bases: { type: 'integer', description: 'Length of the 3\' tail checked for non-specific annealing (6-10, default 8).' },
      mispriming_max_mismatches: { type: 'integer', description: 'Mismatches tolerated between the 3\' tail and a site for it to count as annealing (0-2, default 1); the terminal base must always pair.' },
      mispriming_max_sites: { type: 'integer', description: 'Maximum extra annealing sites allowed per primer (0-20, default 1); pairs with more are rejected.' },
      max_results: { type: 'integer', description: 'Maximum pairs to return (default 5).' },
      na_mm: { type: 'number', description: 'v13: monovalent cation concentration in mM for the Tm model (default 50; von Ahsen 2001 magnesium equivalence).' },
      mg_mm: { type: 'number', description: 'v13: Mg2+ concentration in mM (default 1.5).' },
      dntp_mm: { type: 'number', description: 'v13: dNTP concentration in mM (default 0.8).' },
      primer_nm: { type: 'number', description: 'v13: primer concentration in nM (default 200).' },
      target_position: { type: 'integer', description: 'v13: 1-based template position the primer 3\' ends should land near (SNP / site-directed design); pairs are ranked by the distance of the nearer 3\' end.' },
      target_penalty: { type: 'number', description: 'v13: ranking penalty per bp of 3\'-end-to-target distance (default 0.5).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['pairs', 'conditions'],
    properties: {
      conditions: {
        type: 'object',
        additionalProperties: false,
        required: ['na_mm', 'mg_mm', 'dntp_mm', 'primer_nm'],
        properties: {
          na_mm: { type: 'number', description: 'Monovalent cations used by the Tm model, mM.' },
          mg_mm: { type: 'number', description: 'Mg2+ used by the Tm model, mM.' },
          dntp_mm: { type: 'number', description: 'dNTP used by the Tm model, mM.' },
          primer_nm: { type: 'number', description: 'Primer concentration used by the Tm model, nM.' },
        },
      },
      pairs: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['forward', 'reverse', 'amplicon', 'penalty'],
          properties: {
            forward: PRIMER_SCHEMA,
            reverse: PRIMER_SCHEMA,
            amplicon: {
              type: 'object',
              additionalProperties: false,
              required: ['start', 'end', 'length'],
              properties: {
                start: { type: 'integer' },
                end: { type: 'integer' },
                length: { type: 'integer' },
              },
            },
            target_distance: { type: 'integer', description: 'v13: bp between the nearer primer 3\' end and target_position (present only when target_position is given).' },
            penalty: { type: 'number' },
          },
        },
      },
    },
  },
  render(value) {
    if (value.pairs.length === 0) {
      return 'no primer pair satisfied all constraints — relax Tm/GC/amplicon windows or disable the GC clamp and retry.';
    }
    const lines = [
      `Tm model conditions: ${value.conditions.na_mm} mM Na+ / ${value.conditions.mg_mm} mM Mg2+ / ${value.conditions.dntp_mm} mM dNTP / ${value.conditions.primer_nm} nM primer (SantaLucia 1998 NN — an estimate).`,
      `${value.pairs.length} candidate primer pair(s), best first:`,
    ];
    const mismatchLine = (label, primer) => {
      if (primer.mismatch_count > 0) {
        const details = primer.mismatches
          .map((m) => `5'-pos ${m.position} ${m.template_base}→${m.primer_base} (template bp ${m.template_position}, ${m.distance_from_3prime} bp from 3')`)
          .join('; ');
        lines.push(`  ${label} carries ${primer.mismatch_count} mismatch(es) vs template: ${details}`);
      }
    };
    const misprimingLine = (label, primer) => {
      if (primer.mispriming_count > 0) {
        const details = primer.mispriming_sites
          .map((s) => `bp ${s.position} (${s.strand} strand, ${s.matches} matches)`)
          .join('; ');
        lines.push(`  ${label} 3' tail anneals at ${primer.mispriming_count} extra site(s): ${details}`);
      }
    };
    for (const [index, pair] of value.pairs.entries()) {
      lines.push(`#${index + 1} amplicon ${pair.amplicon.start}-${pair.amplicon.end} (${pair.amplicon.length} bp)${pair.target_distance !== undefined ? `, nearer 3' end ${pair.target_distance} bp from target_position` : ''}, penalty ${pair.penalty}`);
      lines.push(`  F ${pair.forward.sequence}  (${pair.forward.start}-${pair.forward.end}, Tm ${pair.forward.tm} °C, GC ${pair.forward.gc_percent}%, self ${pair.forward.self_any}/${pair.forward.self_end}, hairpin ${pair.forward.hairpin_tm} °C)`);
      lines.push(`  R ${pair.reverse.sequence}  (${pair.reverse.start}-${pair.reverse.end}, Tm ${pair.reverse.tm} °C, GC ${pair.reverse.gc_percent}%, self ${pair.reverse.self_any}/${pair.reverse.self_end}, hairpin ${pair.reverse.hairpin_tm} °C)`);
      mismatchLine('F', pair.forward);
      mismatchLine('R', pair.reverse);
      misprimingLine('F', pair.forward);
      misprimingLine('R', pair.reverse);
    }
    return lines.join('\n');
  },
  execute(args) {
    const { pairs, opts } = designPrimers(args.template, {
      regionStart: args.region_start,
      regionEnd: args.region_end,
      lenMin: args.primer_len_min,
      lenMax: args.primer_len_max,
      tmMin: args.tm_min,
      tmMax: args.tm_max,
      gcMin: args.gc_min,
      gcMax: args.gc_max,
      ampliconMin: args.amplicon_min,
      ampliconMax: args.amplicon_max,
      gcClamp: args.gc_clamp ?? (args.require_gc_clamp === true ? 1 : args.require_gc_clamp === false ? 0 : undefined),
      maxRun: args.max_run,
      maxSelfAny: args.max_self_any,
      maxSelfEnd: args.max_self_end,
      maxHairpinTm: args.max_hairpin_tm,
      maxDimerTm: args.max_dimer_tm,
      maxDimerEndTm: args.max_dimer_end_tm,
      maxEndStability: args.max_end_stability,
      maxEndGc: args.max_end_gc,
      maxTmDelta: args.max_tm_delta,
      maxMismatches: args.max_mismatches,
      max3PrimeMismatches: args.max_3prime_mismatches,
      mismatch3PrimeZone: args.mismatch_3prime_zone,
      checkMispriming: args.check_mispriming,
      mispriming3PrimeBases: args.mispriming_3prime_bases,
      misprimingMaxMismatches: args.mispriming_max_mismatches,
      misprimingMaxSites: args.mispriming_max_sites,
      maxResults: args.max_results,
      naMm: args.na_mm,
      mgMm: args.mg_mm,
      dntpMm: args.dntp_mm,
      primerNm: args.primer_nm,
      targetPosition: args.target_position,
      targetPenalty: args.target_penalty,
    });
    return {
      pairs,
      conditions: {
        na_mm: opts.naMm,
        mg_mm: opts.mgMm,
        dntp_mm: opts.dntpMm,
        primer_nm: opts.primerNm,
      },
    };
  },
});

// ── v17: TaqMan probe design and multiplex compatibility ────────────────────

const PROBE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['sequence', 'start', 'end', 'length', 'orientation', 'tm', 'gc_percent', 'five_prime_g', 'three_prime_g', 'self_any', 'self_end', 'hairpin_tm', 'repeats', 'runs', 'distance_from_primer_3prime', 'penalty', 'notes'],
  properties: {
    sequence: { type: 'string', description: 'Probe sequence 5\'→3\' as it should be ordered (reverse-oriented probes are reported reverse-complemented).' },
    chemistry: { type: 'string', enum: Object.keys(PROBE_CHEMISTRY), description: 'Probe chemistry this candidate was designed for.' },
    chemistry_label: { type: 'string' },
    tm_model: { type: 'string', description: 'What the reported Tm is (and, for MGB, what it is not).' },
    start: { type: 'integer', description: '1-based top-strand start of the probe binding site on the template.' },
    end: { type: 'integer', description: '1-based top-strand end of the probe binding site.' },
    length: { type: 'integer' },
    orientation: { type: 'string', enum: ['forward', 'reverse'], description: 'forward = read on the top strand (the preferred orientation, same direction as the forward primer); reverse = the probe is read on the bottom strand.' },
    tm: { type: 'number', description: 'NN Tm in °C (SantaLucia 1998 with the primer engine\'s salt and concentration correction) — an estimate.' },
    gc_percent: { type: 'number' },
    tm_delta_vs_primer: { type: 'number', description: 'Probe Tm minus the hotter primer Tm, °C; the design target is a positive margin (default ≥ 5).' },
    five_prime_g: { type: 'boolean', description: 'A 5\' terminal G quenches the reporter before cleavage; such probes are filtered out unless nothing else exists.' },
    three_prime_g: { type: 'boolean', description: 'A 3\' terminal G lets a short probe extend without cleavage; filtered out unless allow_3prime_g is set.' },
    self_any: { type: 'number' },
    self_end: { type: 'number' },
    hairpin_tm: { type: 'number' },
    dimer_tm_vs_forward: { type: 'number', description: 'Most stable duplex Tm between the probe and the forward primer, °C.' },
    dimer_tm_vs_reverse: { type: 'number', description: 'Most stable duplex Tm between the probe and the reverse primer, °C.' },
    repeats: { type: 'integer' },
    runs: { type: 'array', items: RUN_SCHEMA },
    distance_from_primer_3prime: { type: 'integer', description: 'Bases between the probe\'s near end and the 3\' end of the primer it follows in the amplicon (the primer base itself is not counted).' },
    midpoint_offset: { type: 'number', description: 'Signed distance of the probe midpoint from the amplicon centre, bp.' },
    penalty: { type: 'number', description: 'Ranking penalty (lower is better); the components are all visible in the other fields.' },
    notes: { type: 'array', items: { type: 'string' } },
  },
};

const CONDITIONS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['na_mm', 'mg_mm', 'dntp_mm', 'primer_nm'],
  properties: {
    na_mm: { type: 'number', description: 'Monovalent cations used by the Tm model, mM.' },
    mg_mm: { type: 'number', description: 'Mg2+ used by the Tm model, mM.' },
    dntp_mm: { type: 'number', description: 'dNTP used by the Tm model, mM.' },
    primer_nm: { type: 'number', description: 'Primer concentration used by the Tm model, nM.' },
  },
};

const taqmanTool = (ctx) => define({
  safe: (args) => args.save_path === undefined || args.save_path === '',
  name: 'molbio_design_taqman',
  description: 'Design a TaqMan (5\'-nuclease, hydrolysis probe) assay: it runs the standard primer-pair designer first (qPCR-sized amplicons, 70-200 bp by default), then places a probe inside the amplicon between the primers and applies the probe rules — no 5\' terminal G (it quenches the reporter), probe Tm at least min_tm_delta °C above the hotter primer, no mononucleotide run or repeat, bounded self-complementarity, and a check that the probe does not dimerize with either primer. Each assay reports the primer pair, the probe (sequence to order, position, orientation, Tm margin) and a transparent ranking penalty. Probe and primer Tm are the same SantaLucia-1998 nearest-neighbour estimates the other molbio tools use; they are design heuristics, not an efficiency prediction. The probe-Tm margin RANKS candidate amplicons and is reported with each one: when the top assay\'s margin falls short of min_tm_delta the result says so — pass that note on instead of re-ranking or tightening the Tm window, unless the user explicitly asks for a stricter margin.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Template sequence to design the assay on (IUPAC).'),
      probe_len_min: { type: 'integer', description: 'Minimum probe length (default 18).' },
      probe_len_max: { type: 'integer', description: 'Maximum probe length (default 27, max 40).' },
      probe_tm_min: { type: 'number', description: 'Minimum probe Tm °C (default 58).' },
      probe_tm_max: { type: 'number', description: 'Maximum probe Tm °C (default 72).' },
      probe_gc_min: { type: 'number', description: 'Minimum probe GC% (default 40).' },
      probe_gc_max: { type: 'number', description: 'Maximum probe GC% (default 65).' },
      min_tm_delta: { type: 'number', description: 'Required probe Tm margin above the hotter primer, °C (default 5). When nothing clears it, the best available probe is reported with a note.' },
      probe_max_run: { type: 'integer', description: 'Maximum mononucleotide run allowed in the probe (2-8, default 4).' },
      probe_max_self_any: { type: 'number', description: 'Maximum Primer3-style self-complementarity score for the probe (default 8).' },
      probe_min_distance_from_primer: { type: 'integer', description: 'Bases the probe keeps clear of each primer binding site (0-12, default 1).' },
      allow_3prime_g: { type: 'boolean', description: 'Allow a 3\' terminal G in the probe (default false: such a probe can extend without cleavage).' },
      max_probes_per_amplicon: { type: 'integer', description: 'Probe candidates reported per amplicon (1-10, default 3).' },
      max_amplicons: { type: 'integer', description: 'Amplicons reported (1-50, default 5).' },
      probe_chemistry: { type: 'string', enum: Object.keys(PROBE_CHEMISTRY), description: 'taqman (standard dual-labelled, 18-27 nt, Tm 58-72) or mgb (13-20 nt, unmodified NN Tm 48-60; the MGB modification raises the real Tm, which the NN model does not predict). Default taqman.' },
      reporter: { type: 'string', enum: ['FAM', 'HEX', 'VIC', 'JOE', 'TET', 'Cy5', 'ROX', 'Texas Red'], description: '5\' reporter dye for the ordering sheet (default FAM).' },
      quencher: { type: 'string', enum: ['BHQ1', 'BHQ2', 'TAMRA', 'NFQ-MGB'], description: '3\' quencher for the ordering sheet; defaults to NFQ-MGB for mgb and BHQ1 otherwise.' },
      primer_scale: { type: 'string', enum: ['25nm', '50nm', '100nm', '200nm'], description: 'Synthesis scale for primers (default 25nm).' },
      probe_scale: { type: 'string', enum: ['25nm', '50nm', '100nm', '200nm'], description: 'Synthesis scale for probes (default 25nm).' },
      primer_purification: { type: 'string', enum: ['standard', 'hplc', 'page'], description: 'Purification for primers (default standard).' },
      probe_purification: { type: 'string', enum: ['standard', 'hplc', 'page'], description: 'Purification for probes (default hplc).' },
      save_path: { type: 'string', description: 'Optional CSV path for the ordering sheet (primers + probes).' },
      primer_options: {
        type: 'object',
        additionalProperties: true,
        description: 'Optional primer-engine overrides (amplicon_min/amplicon_max/tm_min/tm_max/gc_min/gc_max/region_start/region_end/na_mm/mg_mm/dntp_mm/primer_nm/...): the assay designer defaults to 70-200 bp amplicons, which is what a hydrolysis-probe assay needs.',
        properties: {
          amplicon_min: { type: 'integer' },
          amplicon_max: { type: 'integer' },
          tm_min: { type: 'number' },
          tm_max: { type: 'number' },
          gc_min: { type: 'number' },
          gc_max: { type: 'number' },
          region_start: { type: 'integer' },
          region_end: { type: 'integer' },
          na_mm: { type: 'number' },
          mg_mm: { type: 'number' },
          dntp_mm: { type: 'number' },
          primer_nm: { type: 'number' },
        },
      },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['assays', 'conditions', 'probe_chemistry', 'probe_options', 'order', 'saved_to', 'notes'],
    properties: {
      conditions: CONDITIONS_SCHEMA,
      probe_chemistry: { type: 'string', enum: Object.keys(PROBE_CHEMISTRY) },
      order: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['assay', 'role', 'name', 'sequence', 'length', 'tm_celsius', 'gc_percent', 'modification', 'scale', 'purification', 'notes'],
          properties: {
            assay: { type: 'integer' },
            role: { type: 'string', enum: ['forward', 'reverse', 'probe'] },
            name: { type: 'string' },
            sequence: { type: 'string' },
            length: { type: 'integer' },
            tm_celsius: { type: 'number' },
            gc_percent: { type: 'number' },
            modification: { type: 'string' },
            scale: { type: 'string' },
            purification: { type: 'string' },
            notes: { type: 'string' },
          },
        },
      },
      saved_to: { type: 'string' },
      assays: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['forward', 'reverse', 'amplicon', 'probe', 'pair_penalty', 'assay_penalty'],
          properties: {
            forward: PRIMER_SCHEMA,
            reverse: PRIMER_SCHEMA,
            amplicon: {
              type: 'object',
              additionalProperties: false,
              required: ['start', 'end', 'length'],
              properties: { start: { type: 'integer' }, end: { type: 'integer' }, length: { type: 'integer' } },
            },
            probe: PROBE_SCHEMA,
            pair_penalty: { type: 'number', description: 'Penalty the primer engine gave this pair.' },
            assay_penalty: { type: 'number', description: 'Combined pair + probe penalty used to rank assays (lower is better).' },
          },
        },
      },
      probe_options: {
        type: 'object',
        additionalProperties: false,
        required: ['chemistry', 'chemistry_label', 'tm_model', 'length', 'tm', 'gc', 'min_tm_delta_vs_primer'],
        properties: {
          chemistry: { type: 'string', enum: Object.keys(PROBE_CHEMISTRY) },
          chemistry_label: { type: 'string' },
          tm_model: { type: 'string' },
          length: { type: 'array', items: { type: 'integer' } },
          tm: { type: 'array', items: { type: 'number' } },
          gc: { type: 'array', items: { type: 'number' } },
          min_tm_delta_vs_primer: { type: 'number' },
        },
      },
      primer_options: {
        type: 'object',
        additionalProperties: false,
        required: ['region', 'amplicon', 'tm', 'gc'],
        description: 'The primer-engine windows this assay design actually used.',
        properties: {
          region: { type: 'array', items: { type: 'integer' } },
          amplicon: { type: 'array', items: { type: 'integer' } },
          tm: { type: 'array', items: { type: 'number' } },
          gc: { type: 'array', items: { type: 'number' } },
        },
      },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    if (value.assays.length === 0) {
      return ['no TaqMan assay satisfied the constraints.', ...value.notes, 'Relax the probe Tm/GC/length windows or the primer amplicon window and retry.'].join('\n');
    }
    const lines = [
      `Tm model conditions: ${value.conditions.na_mm} mM Na+ / ${value.conditions.mg_mm} mM Mg2+ / ${value.conditions.dntp_mm} mM dNTP / ${value.conditions.primer_nm} nM primer (SantaLucia 1998 NN — an estimate).`,
      `Probe chemistry: ${value.probe_options.chemistry_label}; ${value.probe_options.tm_model}. Probe window ${value.probe_options.length[0]}-${value.probe_options.length[1]} nt, Tm ${value.probe_options.tm[0]}-${value.probe_options.tm[1]} °C.`,
      `${value.assays.length} TaqMan assay candidate(s), best first:`,
    ];
    for (const [index, assay] of value.assays.entries()) {
      const probe = assay.probe;
      lines.push(`#${index + 1} amplicon ${assay.amplicon.start}-${assay.amplicon.end} (${assay.amplicon.length} bp), penalty ${assay.assay_penalty}`);
      lines.push(`  F ${assay.forward.sequence}  (${assay.forward.start}-${assay.forward.end}, Tm ${assay.forward.tm} °C, GC ${assay.forward.gc_percent}%)`);
      lines.push(`  R ${assay.reverse.sequence}  (${assay.reverse.start}-${assay.reverse.end}, Tm ${assay.reverse.tm} °C, GC ${assay.reverse.gc_percent}%)`);
      const margin = probe.tm_delta_vs_primer === undefined
        ? ''
        : ` = ${probe.tm_delta_vs_primer >= 0 ? '+' : ''}${probe.tm_delta_vs_primer} °C vs the hotter primer`;
      lines.push(`  P ${probe.sequence}  (${probe.start}-${probe.end}, ${probe.orientation}-oriented, ${probe.length} nt, Tm ${probe.tm} °C${margin}, GC ${probe.gc_percent}%, ${probe.distance_from_primer_3prime} bp from the primer 3' end)`);
      if (probe.notes.length > 0) lines.push(`    probe flags: ${probe.notes.join('; ')}`);
    }
    for (const note of value.notes) lines.push(`note: ${note}`);
    if (value.saved_to !== '') lines.push(`ordering CSV (${value.order.length} oligo row(s)) saved to ${value.saved_to}`);
    lines.push('Label the probe 5\' with the reporter and 3\' with the quencher; Tm values are estimates, not an efficiency prediction.');
    if (value.probe_options.chemistry === 'mgb') lines.push('MGB probes: the reported probe Tm is the unmodified DNA NN estimate — the modification raises it, so verify the final Tm with the supplier before ordering.');
    return lines.join('\n');
  },
  async execute(args, exec) {
    const probeArgs = {
      probeChemistry: args.probe_chemistry,
      probeLenMin: args.probe_len_min,
      probeLenMax: args.probe_len_max,
      probeTmMin: args.probe_tm_min,
      probeTmMax: args.probe_tm_max,
      probeGcMin: args.probe_gc_min,
      probeGcMax: args.probe_gc_max,
      minTmDelta: args.min_tm_delta,
      maxRun: args.probe_max_run,
      maxSelfAny: args.probe_max_self_any,
      minDistanceFromPrimer: args.probe_min_distance_from_primer,
      allowThreePrimeG: args.allow_3prime_g,
      maxProbesPerAmplicon: args.max_probes_per_amplicon,
      maxAmplicons: args.max_amplicons,
    };
    // Validate the probe windows and the nested primer windows before designing,
    // so a bad option is reported as itself rather than as "no assay found".
    resolveProbeOptions({ ...probeArgs, primer_options: args.primer_options ?? {} });
    const design = designTaqmanProbes(args.sequence, { ...probeArgs, primer_options: args.primer_options ?? {} });
    const order = taqmanOrderRows(design.assays, {
      chemistry: design.probe_chemistry,
      reporter: args.reporter,
      quencher: args.quencher,
      primerScale: args.primer_scale,
      probeScale: args.probe_scale,
      primerPurification: args.primer_purification,
      probePurification: args.probe_purification,
    });
    let savedTo = '';
    if (args.save_path !== undefined && args.save_path !== '') {
      const fs = fsService(ctx);
      const policy = resolveSandboxPolicy(ctx, exec);
      const file = workspaceFilePath(args.save_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, taqmanOrderCsv(order), policy);
      savedTo = file;
    }
    return { ...design, order, saved_to: savedTo };
  },
});

const MULTIPLEX_PRIMER_IN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'sequence'],
  properties: {
    name: { type: 'string', description: 'Target/amplicon name used in the report.' },
    sequence: { type: 'string', description: 'Template the pair was designed on (each target may have its own).' },
    forward: { type: 'string', description: 'Forward primer 5\'→3\'.' },
    reverse: { type: 'string', description: 'Reverse primer 5\'→3\'.' },
    forward_tm: { type: 'number', description: 'Known forward-primer Tm °C; recomputed from the sequence when omitted.' },
    reverse_tm: { type: 'number', description: 'Known reverse-primer Tm °C; recomputed from the sequence when omitted.' },
    amplicon_start: { type: 'integer', description: '1-based amplicon start on the template (used for the size-separation check).' },
    amplicon_end: { type: 'integer', description: '1-based amplicon end (used for the size-separation check).' },
  },
};

const multiplexTool = define({
  name: 'molbio_multiplex_check',
  description: 'Check whether several primer pairs can share one multiplex tube — one call answers the whole panel: every primer-primer interaction with the most stable (any) and 3\'-anchored duplex Tm (flagged above dimer_tm_threshold), unintended 3\'-tail annealing in the primer\'s own template and in the other targets\' templates, amplicon sizes too close to resolve on a gel, plus concrete redesign advice. Design the pairs first (molbio_design_primers) and pass them all in `targets`; do not pre-screen the panel pair-by-pair with align, primer_tm, primer_check or pcr_simulate — that recomputes what this call reports. Every Tm comes from the primer designer\'s NN model and is a risk estimate, not a prediction of the multiplex result. Each primer is limited to 200 bases; longer input is refused before scoring.',
  parameters: {
    type: 'object',
    required: ['targets'],
    properties: {
      targets: { type: 'array', items: MULTIPLEX_PRIMER_IN_SCHEMA, description: 'One entry per amplicon: template sequence + the primer pair (and optional amplicon coordinates).' },
      dimer_tm_threshold: { type: 'number', minimum: 0, description: 'Duplex Tm above which a primer-primer interaction is a conflict, °C (greater than 0, default 47, the Primer3 default).' },
      min_size_separation_bp: { type: 'integer', minimum: 0, description: 'Amplicon size difference below which two bands are called indistinguishable (default 20).' },
      warn_size_separation_bp: { type: 'integer', minimum: 0, description: 'Amplicon size difference below which two bands are called close (default 40; must be at least min_size_separation_bp).' },
      mispriming_3prime_bases: { type: 'integer', minimum: 6, maximum: 10, description: 'Length of the 3\' tail checked for unintended annealing (6-10, default 8).' },
      mispriming_max_mismatches: { type: 'integer', minimum: 0, maximum: 2, description: 'Mismatches tolerated for an own-template annealing site to count (0-2, default 1). Cross-template hits always require a perfect tail.' },
      annealing_offset_c: { type: 'number', minimum: 0, maximum: 15, description: 'Recommendation offset below the lowest primer Tm, °C (0-15, default 3).' },
      annealing_window_c: { type: 'number', minimum: 0, maximum: 5, description: 'Half-width of the recommended annealing range, °C (0-5, default 1).' },
      tm_spread_warn_c: { type: 'number', minimum: 0, maximum: 20, description: 'Primer-Tm spread above which one annealing temperature is called a compromise (°C, default 5).' },
      primer_concentration_nm: { type: 'number', minimum: 20, maximum: 1000, description: 'Starting primer concentration for the plan, nM (20-1000, default 200).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['compatible', 'target_count', 'template_count', 'primer_count', 'primers', 'interactions', 'conflicting_interactions', 'cross_target_conflicts', 'mispriming', 'cross_template_mispriming', 'amplicons', 'size_conflicts', 'annealing', 'primer_concentrations', 'concentration_note', 'advice', 'notes'],
    properties: {
      compatible: { type: 'boolean', description: 'False when any cross-target dimer, cross-template anneal or indistinguishable amplicon size was found.' },
      target_count: { type: 'integer' },
      template_count: { type: 'integer', description: 'Distinct template sequences (targets sharing a template are counted once).' },
      primer_count: { type: 'integer' },
      primers: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['target', 'role', 'sequence', 'tm', 'gc_percent', 'hairpin_tm', 'self_any', 'self_end', 'runs'],
          properties: {
            target: { type: 'string' },
            role: { type: 'string', enum: ['forward', 'reverse'] },
            sequence: { type: 'string' },
            tm: { type: 'number' },
            gc_percent: { type: 'number' },
            hairpin_tm: { type: 'number' },
            self_any: { type: 'number' },
            self_end: { type: 'number' },
            runs: { type: 'integer' },
          },
        },
      },
      interactions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['a', 'b', 'cross_target', 'any_tm', 'end_tm', 'conflict'],
          properties: {
            a: { type: 'string', description: 'First primer, as "target/role".' },
            b: { type: 'string' },
            cross_target: { type: 'boolean' },
            any_tm: { type: 'number', description: 'Most stable duplex Tm between the two primers, °C.' },
            end_tm: { type: 'number', description: 'Most stable duplex Tm that involves a 3\' end, °C (the extension-relevant number).' },
            conflict: { type: 'boolean' },
          },
        },
      },
      conflicting_interactions: { type: 'integer' },
      cross_target_conflicts: { type: 'integer' },
      mispriming: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['primer', 'scope', 'target', 'count', 'perfect_count', 'sites'],
          properties: {
            primer: { type: 'string' },
            scope: { type: 'string', enum: ['own_template', 'other_templates'] },
            target: { type: 'string' },
            count: { type: 'integer' },
            perfect_count: { type: 'integer' },
            templates: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['template', 'positions', 'count'],
                properties: {
                  template: { type: 'integer', description: 'Index (1-based) into the distinct template list.' },
                  positions: { type: 'array', items: { type: 'integer' } },
                  count: { type: 'integer' },
                },
              },
            },
            sites: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['strand', 'position', 'matches'],
                properties: {
                  strand: { type: 'string', enum: ['top', 'bottom'] },
                  position: { type: 'integer' },
                  matches: { type: 'integer' },
                },
              },
            },
          },
        },
      },
      cross_template_mispriming: { type: 'integer' },
      amplicons: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name'],
          properties: {
            name: { type: 'string' },
            start: { type: 'integer', description: '1-based amplicon start, when the caller supplied coordinates.' },
            end: { type: 'integer' },
            length: { type: 'integer', description: 'Amplicon length in bp, present only when coordinates were given.' },
          },
        },
      },
      size_conflicts: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['a', 'b', 'difference_bp', 'severity'],
          properties: {
            a: { type: 'string' },
            b: { type: 'string' },
            a_length: { type: 'integer' },
            b_length: { type: 'integer' },
            difference_bp: { type: 'integer' },
            severity: { type: 'string', enum: ['indistinguishable', 'close'] },
          },
        },
      },
      annealing: {
        description: 'Annealing-temperature recommendation, or null when no primer sequence was supplied.',
        oneOf: [
          {
            type: 'object',
            additionalProperties: false,
            required: ['min_primer_tm', 'max_primer_tm', 'spread_c', 'recommended_c', 'range_c', 'limiting_primer', 'offset_c', 'window_c', 'tm_spread_ok', 'note'],
            properties: {
              min_primer_tm: { type: 'number' },
              max_primer_tm: { type: 'number' },
              spread_c: { type: 'number' },
              recommended_c: { type: 'number' },
              range_c: { type: 'array', items: { type: 'number' } },
              limiting_primer: { type: 'string', description: 'The lowest-Tm primer, as "target/role".' },
              offset_c: { type: 'number' },
              window_c: { type: 'number' },
              tm_spread_ok: { type: 'boolean' },
              note: { type: 'string' },
            },
          },
          { type: 'null' },
        ],
      },
      primer_concentrations: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['target', 'recommended_nm', 'rationale'],
          properties: {
            target: { type: 'string' },
            recommended_nm: { type: 'number' },
            rationale: { type: 'string' },
          },
        },
      },
      concentration_note: { type: 'string' },
      advice: { type: 'array', items: { type: 'string' } },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [
      `multiplex panel: ${value.target_count} target(s) on ${value.template_count} template(s), ${value.primer_count} primer(s) — ${value.compatible ? 'no blocking conflict found' : 'NOT compatible as designed'}`,
      `primer-primer interactions above the dimer threshold: ${value.conflicting_interactions} (${value.cross_target_conflicts} cross-target)`,
      `unintended annealing: ${value.mispriming.length} primer(s) affected, ${value.cross_template_mispriming} matching another target's template`,
      `amplicon size conflicts: ${value.size_conflicts.length}`,
    ];
    for (const conflict of value.size_conflicts) {
      lines.push(`  ${conflict.a} (${conflict.a_length ?? '?'} bp) vs ${conflict.b} (${conflict.b_length ?? '?'} bp): ${conflict.difference_bp} bp apart — ${conflict.severity}`);
    }
    if (value.annealing !== null) {
      const annealing = value.annealing;
      lines.push(`annealing temperature: ${annealing.recommended_c} °C (range ${annealing.range_c[0]}-${annealing.range_c[1]} °C) — lowest-Tm primer ${annealing.limiting_primer} at ${annealing.min_primer_tm} °C, spread ${annealing.spread_c} °C${annealing.tm_spread_ok ? '' : ' (spread above the warning threshold)'}`);
    }
    if (value.primer_concentrations.length > 0) {
      lines.push(`primer concentration plan (nM): ${value.primer_concentrations.map((entry) => `${entry.target} ${entry.recommended_nm}`).join(', ')}`);
      if (value.concentration_note !== '') lines.push(`  ${value.concentration_note}`);
    }
    for (const entry of value.mispriming.slice(0, 8)) {
      const where = entry.scope === 'other_templates'
        ? `templates ${entry.templates.map((template) => `${template.template} @ ${template.positions.join('/')}`).join('; ')}`
        : `${entry.sites.map((site) => `${site.position} (${site.strand})`).join(', ')}`;
      lines.push(`  ${entry.primer}: ${entry.count} unintended site(s) — ${where}`);
    }
    for (const conflict of value.interactions.filter((entry) => entry.conflict).slice(0, 8)) {
      lines.push(`  dimer ${conflict.a} x ${conflict.b}: any Tm ${conflict.any_tm} °C, 3' Tm ${conflict.end_tm} °C${conflict.cross_target ? ' (cross-target)' : ''}`);
    }
    for (const item of value.advice) lines.push(`advice: ${item}`);
    for (const note of value.notes) lines.push(`note: ${note}`);
    return lines.join('\n');
  },
  execute(args) {
    const options = {
      dimerTmThreshold: args.dimer_tm_threshold,
      minSizeSeparationBp: args.min_size_separation_bp,
      warnSizeSeparationBp: args.warn_size_separation_bp,
      mispriming3PrimeBases: args.mispriming_3prime_bases,
      misprimingMaxMismatches: args.mispriming_max_mismatches,
      annealingOffsetC: args.annealing_offset_c,
      annealingWindowC: args.annealing_window_c,
      tmSpreadWarnC: args.tm_spread_warn_c,
      primerConcentrationNm: args.primer_concentration_nm,
    };
    for (const [key, value] of Object.entries(options)) {
      if (value === undefined) delete options[key];
    }
    return checkMultiplex(args.targets, options);
  },
});

// ── cross-intron primer design ──────────────────────────────────────────────

const INTRON_MISMATCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'template_base', 'primer_base', 'spliced_position', 'genomic_position', 'distance_from_3prime'],
  properties: {
    position: { type: 'integer', description: '1-based position of the mismatch in the primer (5\'→3\').' },
    template_base: { type: 'string', description: 'The base a perfectly matching primer would carry at this position: the spliced-transcript base for the forward primer, its complement for the reverse primer (which is reported as the molecule to order).' },
    primer_base: { type: 'string', description: 'The base the reported primer actually carries (primer_base !== template_base marks a real mismatch).' },
    spliced_position: { type: 'integer', description: '1-based position on the spliced transcript.' },
    genomic_position: { type: 'integer', description: '1-based position on the genomic sequence.' },
    distance_from_3prime: { type: 'integer', description: 'Number of bases between this mismatch and the primer 3\' end (0 = terminal base).' },
  },
};

const INTRON_MISPRIMING_SITE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'genomic_position', 'strand', 'matches'],
  properties: {
    position: { type: 'integer', description: '1-based position on the spliced transcript where the 3\' tail can anneal.' },
    genomic_position: { type: 'integer', description: '1-based position on the genomic sequence.' },
    strand: { type: 'string', enum: ['top', 'bottom'], description: 'The transcript strand the primer would bind at this site.' },
    matches: { type: 'integer', description: 'Complementary bases between the 3\' tail and this site.' },
  },
};

const INTRON_PRIMER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['sequence', 'length', 'tm', 'gc_percent', 'spliced_start', 'spliced_end', 'genomic_start', 'genomic_end'],
  properties: {
    sequence: { type: 'string' },
    length: { type: 'integer' },
    tm: { type: 'number' },
    gc_percent: { type: 'number' },
    self_any: { type: 'number', description: 'Primer3-style self-complementarity alignment score.' },
    self_end: { type: 'number', description: 'Primer3-style 3\'-anchored self-complementarity score.' },
    hairpin_tm: { type: 'number', description: 'Melting temperature of the most stable hairpin (°C, 0 = none).' },
    end_stability_kcal: { type: 'number', description: 'ΔG(37 °C) of the last five 3\' bases in kcal/mol.' },
    end_gc_count: { type: 'integer', description: 'G/C bases among the last five 3\' bases.' },
    spliced_start: { type: 'integer' },
    spliced_end: { type: 'integer' },
    genomic_start: { type: 'integer' },
    genomic_end: { type: 'integer' },
    exons: { type: 'array', items: { type: 'string' } },
    exon: { type: 'integer' },
    junction_left: { type: 'integer' },
    junction_right: { type: 'integer' },
    mismatch_count: { type: 'integer', description: 'Number of primer-template mismatches this primer carries (0 = exact match).' },
    mismatches: { type: 'array', items: INTRON_MISMATCH_SCHEMA },
    mispriming_count: { type: 'integer', description: 'Extra transcript sites where the 3\' tail can anneal (mispriming check).' },
    mispriming_sites: { type: 'array', items: INTRON_MISPRIMING_SITE_SCHEMA },
    target_distance: { type: 'integer', description: 'v13: spliced bp between the primer 3\' end and target_position (present only when target_position is given).' },
  },
};

const intronPrimersTool = (ctx) => define({
  name: 'molbio_design_intron_primers',
  description: 'Design qPCR primer pairs where ONE primer spans an exon-exon junction (>= min_junction_bases on each side) so genomic DNA cannot be amplified. In the returned pair the junction is carried by the REVERSE primer (the assay sits 5\' of the junction): the forward primer is upstream inside a single exon, and the reverse sequence is the molecule to order (the reverse complement of its spliced site), so F is upstream of R and the pair amplifies as printed. Provide the genomic sequence and the exon spans (1-based, inclusive). min_genomic_span enforces a minimal genomic distance between the primers (making gDNA amplification impossible or easily detectable). Coordinates come back both on the spliced transcript and on the genomic sequence. v12: Primer3-style structural filters (self-complementarity alignment scores, hairpin/dimer folding Tm at 47 °C defaults, end stability/end GC, GC clamp levels); pass max_mismatches > 0 to allow mismatched primers (never on the 3\'-terminal base) with spliced+genomic mismatch reports; pass check_mispriming: true to reject/penalize non-specific 3\'-tail annealing on the transcript. Spliced exon sequence is limited to 5000 bp.',
  parameters: {
    type: 'object',
    required: ['exons'],
    properties: {
      genomic: { type: 'string', description: 'Genomic sequence containing the exons (alternative to genomic_path).' },
      genomic_path: { type: 'string', description: 'Path to a .fa/.fasta/.txt genomic sequence file (alternative to genomic).' },
      exons: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'end'],
          properties: {
            start: { type: 'integer', description: '1-based exon start on the genomic sequence.' },
            end: { type: 'integer', description: '1-based inclusive exon end.' },
          },
        },
        description: 'Exon spans, in genomic order.',
      },
      amplicon_min: { type: 'integer', description: 'Minimum spliced amplicon length (default 80).' },
      amplicon_max: { type: 'integer', description: 'Maximum spliced amplicon length (default 200).' },
      primer_len_min: { type: 'integer', description: 'Minimum primer length (default 18).' },
      primer_len_max: { type: 'integer', description: 'Maximum primer length (default 28).' },
      tm_min: { type: 'number', description: 'Minimum primer Tm (default 55).' },
      tm_max: { type: 'number', description: 'Maximum primer Tm (default 65).' },
      gc_min: { type: 'number', description: 'Minimum primer GC% (default 40).' },
      gc_max: { type: 'number', description: 'Maximum primer GC% (default 60).' },
      min_junction_bases: { type: 'integer', description: 'Bases required on each side of the junction (default 6).' },
      min_genomic_span: { type: 'integer', description: 'Minimum genomic distance between the primers (default 0).' },
      gc_clamp: { type: 'integer', description: 'Consecutive G/C bases required at the primer 3\' end (0-3, default 1). Replaces require_gc_clamp.' },
      require_gc_clamp: { type: 'boolean', description: 'Deprecated alias for gc_clamp: true = 1, false = 0. gc_clamp wins when both are given.' },
      max_run: { type: 'integer', description: 'Maximum allowed run of identical bases (default 3).' },
      max_self_any: { type: 'number', description: 'Maximum self-complementarity alignment score (match +1/mismatch -1/gap -0.25; default 8, the Primer3 default).' },
      max_self_end: { type: 'number', description: 'Maximum 3\'-anchored self-complementarity score (default 3, the Primer3 default).' },
      max_hairpin_tm: { type: 'number', description: 'Maximum hairpin folding Tm in °C (default 47, the Primer3 default).' },
      max_dimer_tm: { type: 'number', description: 'Maximum primer-dimer duplex Tm in °C (default 47, the Primer3 default).' },
      max_dimer_end_tm: { type: 'number', description: 'Maximum dimer Tm when a 3\' end participates in °C (default 47, the Primer3 default).' },
      max_end_stability: { type: 'number', description: 'Maximum |ΔG(37 °C)| of the last five 3\' bases in kcal/mol (default 9.0, the Primer3 default).' },
      max_end_gc: { type: 'integer', description: 'Maximum G/C bases allowed in the last five 3\' bases (default 5, the Primer3 default).' },
      max_tm_delta: { type: 'number', description: 'Maximum |Tm(forward) - Tm(reverse)| in °C (default 3).' },
      max_mismatches: { type: 'integer', description: 'Maximum primer-template mismatches the designer may introduce (0-5, default 0 = exact match required). Never placed on the 3\'-terminal base.' },
      max_3prime_mismatches: { type: 'integer', description: 'Maximum mismatches tolerated inside the 3\'-terminal critical zone (mismatch_3prime_zone bases before the terminal base); default 0 (none).' },
      mismatch_3prime_zone: { type: 'integer', description: 'Length of the 3\'-terminal critical zone in bases (1-10, default 5); mismatches inside it require max_3prime_mismatches > 0.' },
      check_mispriming: { type: 'boolean', description: 'Check that the 3\' tail of each primer has no extra annealing sites on the spliced transcript (either strand); default false. Extra sites are reported and penalized, and pairs beyond mispriming_max_sites are rejected.' },
      mispriming_3prime_bases: { type: 'integer', description: 'Length of the 3\' tail checked for non-specific annealing (6-10, default 8).' },
      mispriming_max_mismatches: { type: 'integer', description: 'Mismatches tolerated between the 3\' tail and a site for it to count as annealing (0-2, default 1); the terminal base must always pair.' },
      mispriming_max_sites: { type: 'integer', description: 'Maximum extra annealing sites allowed per primer (0-20, default 1); pairs with more are rejected.' },
      max_results: { type: 'integer', description: 'Maximum pairs to return (default 5).' },
      na_mm: { type: 'number', description: 'v13: monovalent cation concentration in mM for the Tm model (default 50; von Ahsen 2001 magnesium equivalence).' },
      mg_mm: { type: 'number', description: 'v13: Mg2+ concentration in mM (default 1.5).' },
      dntp_mm: { type: 'number', description: 'v13: dNTP concentration in mM (default 0.8).' },
      primer_nm: { type: 'number', description: 'v13: primer concentration in nM (default 200).' },
      target_position: { type: 'integer', description: 'v13: 1-based position on the SPLICED transcript the primer 3\' ends should land near; pairs are ranked by the distance of the nearer 3\' end.' },
      target_penalty: { type: 'number', description: 'v13: ranking penalty per bp of 3\'-end-to-target distance (default 0.5).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['spliced_length', 'genomic_length', 'exons', 'pairs', 'conditions'],
    properties: {
      conditions: {
        type: 'object',
        additionalProperties: false,
        required: ['na_mm', 'mg_mm', 'dntp_mm', 'primer_nm'],
        properties: {
          na_mm: { type: 'number', description: 'Monovalent cations used by the Tm model, mM.' },
          mg_mm: { type: 'number', description: 'Mg2+ used by the Tm model, mM.' },
          dntp_mm: { type: 'number', description: 'dNTP used by the Tm model, mM.' },
          primer_nm: { type: 'number', description: 'Primer concentration used by the Tm model, nM.' },
        },
      },
      spliced_length: { type: 'integer' },
      genomic_length: { type: 'integer' },
      exons: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['start', 'end'],
          properties: {
            start: { type: 'integer' },
            end: { type: 'integer' },
          },
        },
      },
      pairs: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['forward', 'reverse', 'spliced_amplicon', 'genomic_amplicon_length', 'penalty'],
          properties: {
            forward: INTRON_PRIMER_SCHEMA,
            reverse: INTRON_PRIMER_SCHEMA,
            spliced_amplicon: {
              type: 'object',
              additionalProperties: false,
              required: ['start', 'end', 'length'],
              properties: {
                start: { type: 'integer' },
                end: { type: 'integer' },
                length: { type: 'integer' },
              },
            },
            genomic_amplicon_length: { type: 'integer' },
            target_distance: { type: 'integer', description: 'v13: bp between the nearer primer 3\' end and target_position (spliced coordinates; present only when target_position is given).' },
            penalty: { type: 'number' },
          },
        },
      },
    },
  },
  render(value) {
    if (value.pairs.length === 0) {
      return 'no primer pair satisfied the constraints — relax Tm/GC/amplicon windows or reduce min_junction_bases/min_genomic_span and retry.';
    }
    const lines = [
      `Tm model conditions: ${value.conditions.na_mm} mM Na+ / ${value.conditions.mg_mm} mM Mg2+ / ${value.conditions.dntp_mm} mM dNTP / ${value.conditions.primer_nm} nM primer (SantaLucia 1998 NN — an estimate).`,
      `${value.pairs.length} candidate pair(s); the REVERSE primer spans an exon-exon junction, so genomic DNA will not amplify (forward is upstream of it):`,
    ];
    const mismatchLine = (label, primer) => {
      if (primer.mismatch_count > 0) {
        const details = primer.mismatches
          .map((m) => `5'-pos ${m.position} ${m.template_base}→${m.primer_base} (spliced bp ${m.spliced_position}, genomic bp ${m.genomic_position}, ${m.distance_from_3prime} bp from 3')`)
          .join('; ');
        lines.push(`  ${label} carries ${primer.mismatch_count} mismatch(es) vs transcript: ${details}`);
      }
    };
    const misprimingLine = (label, primer) => {
      if (primer.mispriming_count > 0) {
        const details = primer.mispriming_sites
          .map((s) => `spliced bp ${s.position} / genomic bp ${s.genomic_position} (${s.strand} strand, ${s.matches} matches)`)
          .join('; ');
        lines.push(`  ${label} 3' tail anneals at ${primer.mispriming_count} extra site(s): ${details}`);
      }
    };
    for (const [index, pair] of value.pairs.entries()) {
      lines.push(`#${index + 1} spliced amplicon ${pair.spliced_amplicon.start}-${pair.spliced_amplicon.end} (${pair.spliced_amplicon.length} bp), genomic span ${pair.genomic_amplicon_length} bp${pair.target_distance !== undefined ? `, nearer 3' end ${pair.target_distance} spliced bp from target_position` : ''}, penalty ${pair.penalty}`);
      lines.push(`  F ${pair.forward.sequence}  (spliced ${pair.forward.spliced_start}-${pair.forward.spliced_end}; genomic ${pair.forward.genomic_start}-${pair.forward.genomic_end}; exon ${pair.forward.exon}; Tm ${pair.forward.tm} °C, self ${pair.forward.self_any}/${pair.forward.self_end}, hairpin ${pair.forward.hairpin_tm} °C)`);
      lines.push(`  R ${pair.reverse.sequence}  (spliced ${pair.reverse.spliced_start}-${pair.reverse.spliced_end}; genomic ${pair.reverse.genomic_start}-${pair.reverse.genomic_end}; exons ${pair.reverse.exons.join('/')}, junction ${pair.reverse.junction_left}+${pair.reverse.junction_right} bp; Tm ${pair.reverse.tm} °C, self ${pair.reverse.self_any}/${pair.reverse.self_end}, hairpin ${pair.reverse.hairpin_tm} °C)`);
      mismatchLine('F', pair.forward);
      mismatchLine('R', pair.reverse);
      misprimingLine('F', pair.forward);
      misprimingLine('R', pair.reverse);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    let genomic;
    if (args.genomic !== undefined && args.genomic !== '') {
      genomic = normalizeSequence(args.genomic, 'genomic');
    } else if (args.genomic_path !== undefined && args.genomic_path !== '') {
      const loaded = await loadSequenceFromPath(ctx, exec, args.genomic_path, { label: 'genomic' });
      genomic = normalizeSequence(loaded.sequence, 'genomic');
    } else {
      throw new MolbioInputError('provide either `genomic` (a sequence) or `genomic_path` (a .fa/.fasta/.txt file)');
    }
    const exons = args.exons.map((exon) => ({ start: exon.start, end: exon.end }));
    const { pairs, opts } = designIntronPrimers(genomic, exons, {
      ampliconMin: args.amplicon_min,
      ampliconMax: args.amplicon_max,
      lenMin: args.primer_len_min,
      lenMax: args.primer_len_max,
      tmMin: args.tm_min,
      tmMax: args.tm_max,
      gcMin: args.gc_min,
      gcMax: args.gc_max,
      minJunctionBases: args.min_junction_bases,
      minGenomicSpan: args.min_genomic_span,
      gcClamp: args.gc_clamp ?? (args.require_gc_clamp === true ? 1 : args.require_gc_clamp === false ? 0 : undefined),
      maxRun: args.max_run,
      maxSelfAny: args.max_self_any,
      maxSelfEnd: args.max_self_end,
      maxHairpinTm: args.max_hairpin_tm,
      maxDimerTm: args.max_dimer_tm,
      maxDimerEndTm: args.max_dimer_end_tm,
      maxEndStability: args.max_end_stability,
      maxEndGc: args.max_end_gc,
      maxTmDelta: args.max_tm_delta,
      maxMismatches: args.max_mismatches,
      max3PrimeMismatches: args.max_3prime_mismatches,
      mismatch3PrimeZone: args.mismatch_3prime_zone,
      checkMispriming: args.check_mispriming,
      mispriming3PrimeBases: args.mispriming_3prime_bases,
      misprimingMaxMismatches: args.mispriming_max_mismatches,
      misprimingMaxSites: args.mispriming_max_sites,
      maxResults: args.max_results,
      naMm: args.na_mm,
      mgMm: args.mg_mm,
      dntpMm: args.dntp_mm,
      primerNm: args.primer_nm,
      targetPosition: args.target_position,
      targetPenalty: args.target_penalty,
    });
    return {
      spliced_length: exons.reduce((sum, exon) => sum + (exon.end - exon.start + 1), 0),
      genomic_length: genomic.length,
      exons,
      pairs,
      conditions: {
        na_mm: opts.naMm,
        mg_mm: opts.mgMm,
        dntp_mm: opts.dntpMm,
        primer_nm: opts.primerNm,
      },
    };
  },
});

export { primerTmTool, duplexThermoTool, primerCheckTool, designPrimersTool, taqmanTool, multiplexTool, intronPrimersTool };
