// dsh-molbio-tools/tools/cloning.mjs — cloning and mutagenesis.

import { uniqueCutters, simulateClone, simulateGoldenGate, designClonePrimers, designMutagenesisPrimers } from '../cloning.mjs';
import { normalizeSequence, MolbioInputError, digest, reverseComplement, GENETIC_CODES, complement } from '../lib.mjs';
import { workspaceFilePath, writeWorkspaceFile } from '../papers.mjs';
import { renderPlasmidMap } from '../plasmid.mjs';
import { CODON_HOSTS } from '../protein.mjs';
import { designSilentSite } from '../silent-site.mjs';
import { withPictureOutputs } from './picture.mjs';
import { ATTACHED_IMAGE_SCHEMA, PICTURE_OUTPUT_PARAMS, attachImageWithoutPicture, define, imageNote, requiredString } from './toolkit.mjs';
import { resolveVector } from './vector.mjs';
import { autoViewWritten, fsService, resolveSandboxPolicy } from './workspace.mjs';

// ── cloning (batch 1) ───────────────────────────────────────────────────────

const CLONE_FEATURE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['type', 'start', 'end', 'strand', 'label'],
  properties: {
    type: { type: 'string' },
    start: { type: 'integer' },
    end: { type: 'integer' },
    strand: { type: 'integer', enum: [1, -1] },
    label: { type: 'string' },
    gene: { type: 'string' },
    product: { type: 'string' },
    note: { type: 'string' },
    spans_insertion: { type: 'boolean' },
    location: { type: 'string', description: 'The feature\'s location in the SOURCE file. Present on dropped_features (the vector\'s own annotations); the remapped `features` of the final construct omit it, because its coordinates no longer match that string.' },
    multi_part: { type: 'boolean' },
  },
};

const uniqueCuttersTool = (ctx) => define({
  name: 'molbio_unique_cutters',
  description: 'Pick restriction enzymes for cloning: list enzymes that cut the vector exactly once (optionally inside a region such as the MCS) and NEVER cut the insert, plus enzymes that cut a vector region twice (fragment excision). Give the vector as a sequence or a .dna/.gb file path.',
  parameters: {
    type: 'object',
    properties: {
      vector: { type: 'string', description: 'Vector sequence (alternative to vector_path).' },
      vector_path: { type: 'string', description: 'Path to a .dna/.gb vector file (alternative to vector).' },
      insert: { type: 'string', description: 'Insert sequence; enzymes cutting it are excluded.' },
      region_start: { type: 'integer', description: '1-based start of the region (e.g. MCS) to prefer cuts in.' },
      region_end: { type: 'integer', description: '1-based end of the region.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['vector_length', 'insert_length', 'circular', 'ideal', 'region_double', 'insert_cutters', 'multi_cutters'],
    properties: {
      vector_length: { type: 'integer' },
      insert_length: { type: 'integer' },
      circular: { type: 'boolean' },
      ideal: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'site', 'cut_position', 'in_region'],
          properties: {
            name: { type: 'string' },
            site: { type: 'string' },
            cut_position: { type: 'integer' },
            in_region: { type: 'boolean' },
          },
        },
      },
      region_double: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'site', 'cut_positions', 'excised_fragment', 'backbone_fragment'],
          properties: {
            name: { type: 'string' },
            site: { type: 'string' },
            cut_positions: { type: 'array', items: { type: 'integer' } },
            excised_fragment: { type: 'integer' },
            backbone_fragment: { type: 'integer' },
          },
        },
      },
      insert_cutters: { type: 'array', items: { type: 'string' } },
      multi_cutters: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const inRegion = value.ideal.filter((entry) => entry.in_region);
    const outside = value.ideal.filter((entry) => !entry.in_region);
    const lines = [`vector ${value.vector_length} bp (${value.circular ? 'circular' : 'linear'}), insert ${value.insert_length} bp.`];
    lines.push(`ideal single cutters (cut vector once, never cut insert): ${value.ideal.length}`);
    for (const entry of [...inRegion, ...outside]) lines.push(`  ${entry.name} (${entry.site}) at ${entry.cut_position}${entry.in_region ? ' [in region]' : ''}`);
    if (value.region_double.length > 0) {
      lines.push('region double cutters (excise a fragment from the region):');
      for (const entry of value.region_double) lines.push(`  ${entry.name} at ${entry.cut_positions.join('/')}: fragment ${entry.excised_fragment} bp, backbone ${entry.backbone_fragment} bp`);
    }
    if (value.insert_cutters.length > 0) lines.push(`${value.insert_cutters.length} enzyme(s) also cut the insert and were excluded: ${value.insert_cutters.join(', ')}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args);
    const insert = args.insert !== undefined && args.insert !== '' ? normalizeSequence(args.insert, 'insert') : '';
    const region = args.region_start !== undefined && args.region_end !== undefined
      ? { start: args.region_start, end: args.region_end }
      : undefined;
    const result = uniqueCutters(vector.sequence, insert, region, vector.circular);
    return {
      vector_length: vector.sequence.length,
      insert_length: insert.length,
      circular: vector.circular,
      ideal: result.ideal,
      region_double: result.region_double,
      insert_cutters: result.summary.insert_cutters,
      multi_cutters: result.summary.multi_cutters,
    };
  },
});

const cloneSimulateTool = (ctx) => define({
  safe: (args) => args.save_path === undefined && args.map_path === undefined && (args.png_path === undefined || args.png_path === ''),
  name: 'molbio_clone_simulate',
  description: 'Simulate a cloning reaction in silico and return the final plasmid sequence with its remapped features. method=restriction: the tool itself checks that each enzyme cuts the vector exactly once (do not pre-verify by thinking), digests the insert with the same enzymes, ligates, remaps feature coordinates, and predicts verification digests; add_flanks: true lets the tool add the enzyme sites to a bare insert; orientation=auto (default) reverse-complements an inverted insert automatically. method=gibson: replace the vector region (region_start..region_end) with the insert and report the insert-to-order with homology arms. Save the final plasmid with save_path (FASTA) and/or draw the new plasmid map directly with map_path (SVG), .',
  parameters: {
    type: 'object',
    required: ['insert'],
    properties: {
      vector: { type: 'string', description: 'Vector sequence (alternative to vector_path).' },
      vector_path: { type: 'string', description: 'Path to a .dna/.gb vector file (alternative to vector).' },
      insert: requiredString('Insert sequence (with enzyme sites on the flanks for restriction mode).'),
      method: { type: 'string', enum: ['restriction', 'gibson'], description: 'Cloning method; default "restriction".' },
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Restriction enzymes (1 or 2); required for method=restriction. The tool itself checks that each enzyme cuts the vector exactly once — no need to pre-verify.' },
      add_flanks: { type: 'boolean', description: 'Restriction mode: pass the BARE insert and let the tool add the enzyme recognition sites to its flanks (upstream enzyme 5\', downstream enzyme 3\'). Default false.' },
      orientation: { type: 'string', enum: ['auto', 'forward', 'reverse'], description: 'Insert orientation for restriction mode: auto (default) reverse-complements the insert if its enzyme sites are in the opposite order to the vector; forward forces the insert as written; reverse forces the reverse complement.' },
      region_start: { type: 'integer', minimum: 1, description: '1-based start of the vector region being replaced; required for method=gibson (1 <= start <= end <= vector length).' },
      region_end: { type: 'integer', minimum: 1, description: '1-based end of the replaced region; required for method=gibson.' },
      overhang: { type: 'integer', minimum: 1, maximum: 100, description: 'Gibson homology arm length in bp (default 20; 1-100).' },
      verify_enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzymes for the verification digest (default: automatically chosen diagnostic enzymes).' },
      save_path: { type: 'string', description: 'Optional path to save the final plasmid as FASTA in the workspace.' },
      map_path: { type: 'string', description: 'Optional path to also draw the new plasmid map (SVG) with the remapped features and the top verification enzymes marked.' },
      auto_view: { type: 'boolean', description: 'Open the generated map SVG automatically with the OS default application (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['method', 'final_sequence', 'length', 'delta', 'junctions', 'features', 'dropped_features', 'verify', 'notes'],
    properties: {
      method: { type: 'string', enum: ['restriction', 'gibson'] },
      final_sequence: { type: 'string' },
      length: { type: 'integer' },
      delta: { type: 'integer' },
      insert_to_order: { type: 'string' },
      junctions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['position', 'sequence'],
          properties: {
            position: { type: 'integer' },
            sequence: { type: 'string' },
          },
        },
      },
      features: { type: 'array', items: CLONE_FEATURE_SCHEMA },
      dropped_features: { type: 'array', items: CLONE_FEATURE_SCHEMA },
      verify: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'final_fragments', 'vector_fragments'],
          properties: {
            name: { type: 'string' },
            final_fragments: { type: 'array', items: { type: 'integer' } },
            vector_fragments: { type: 'array', items: { type: 'integer' } },
            reverse_orientation_fragments: { type: 'array', items: { type: 'integer' } },
          },
        },
      },
      notes: { type: 'array', items: { type: 'string' } },
      save_path: { type: 'string' },
      map_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      insert_reverse_complemented: { type: 'boolean' },
      insert_with_flanks: { type: 'string' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `${value.method} clone simulated: final plasmid ${value.length} bp (Δ ${value.delta > 0 ? '+' : ''}${value.delta} bp).`,
      `${value.features.length} feature(s) after coordinate remapping; ${value.dropped_features.length} dropped inside the replaced region.`,
    ];
    if (value.insert_reverse_complemented === true) lines.push('the insert was reverse-complemented to match the vector orientation.');
    if (value.insert_with_flanks !== undefined) lines.push(`insert with enzyme flanks added by the tool: ${value.insert_with_flanks}`);
    if (value.insert_to_order !== undefined) lines.push(`insert to order (with homology arms, ${value.insert_to_order.length} bp): ${value.insert_to_order}`);
    for (const junction of value.junctions) lines.push(`junction @${junction.position}: …${junction.sequence}…`);
    lines.push('verification digests (final vs original vector):');
    for (const entry of value.verify.slice(0, 5)) {
      lines.push(`  ${entry.name}: final ${entry.final_fragments.join('+')} bp vs vector ${entry.vector_fragments.join('+')} bp${entry.reverse_orientation_fragments !== undefined ? `; reverse orientation ${entry.reverse_orientation_fragments.join('+')} bp` : ''}`);
    }
    for (const note of value.notes) lines.push(`note: ${note}`);
    if (value.save_path !== undefined) lines.push(`final plasmid saved to ${value.save_path}`);
    if (value.map_path !== undefined) lines.push(`plasmid map SVG written to ${value.map_path}${value.auto_viewed === true ? ' and opened automatically in your default viewer' : ''}`);
    lines.push('The remapped `features` and `final_sequence` in the output value are ready for molbio_plasmid_map — do not recompute coordinates by hand.');
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args);
    const insert = normalizeSequence(args.insert, 'insert');
    const method = args.method ?? 'restriction';
    if (method === 'restriction') {
      if (!Array.isArray(args.enzymes) || args.enzymes.length < 1 || args.enzymes.length > 2) {
        throw new MolbioInputError('method=restriction needs 1 or 2 enzymes');
      }
    } else if (method === 'gibson') {
      if (args.region_start === undefined || args.region_end === undefined) {
        throw new MolbioInputError('method=gibson needs region_start and region_end (the vector region being replaced)');
      }
    } else {
      throw new MolbioInputError('method must be "restriction" or "gibson"');
    }
    const result = simulateClone({
      vectorSeq: vector.sequence,
      vectorFeatures: vector.features,
      insert,
      method,
      enzymes: args.enzymes,
      orientation: args.orientation ?? 'auto',
      addFlanks: args.add_flanks === true,
      region: args.region_start !== undefined ? { start: args.region_start, end: args.region_end } : undefined,
      overhang: args.overhang ?? 20,
      circular: vector.circular,
      verifyEnzymes: args.verify_enzymes,
    });
    const out = {
      method: result.method,
      final_sequence: result.final_sequence,
      length: result.final_sequence.length,
      delta: result.delta,
      ...result.insert_to_order !== undefined ? { insert_to_order: result.insert_to_order } : {},
      ...result.insert_with_flanks !== undefined ? { insert_with_flanks: result.insert_with_flanks } : {},
      junctions: result.junctions,
      features: result.features,
      dropped_features: result.dropped_features,
      verify: result.verify,
      notes: result.notes,
      ...result.insert_reverse_complemented !== undefined ? { insert_reverse_complemented: result.insert_reverse_complemented } : {},
    };
    const fs = fsService(ctx);
    const policy = resolveSandboxPolicy(ctx, exec);
    if (args.save_path !== undefined && args.save_path !== '') {
      const file = workspaceFilePath(args.save_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, `>${vector.name}_clone ${method}\n${result.final_sequence}\n`, policy);
      out.save_path = file;
    }
    const wantsMap = args.map_path !== undefined && args.map_path !== '';
    const wantsPng = typeof args.png_path === 'string' && args.png_path !== '';
    if (wantsMap || wantsPng) {
      const marks = result.verify.slice(0, 3).map((entry) => ({
        name: entry.name,
        cut_offsets: digest(result.final_sequence, [entry.name], vector.circular)[0].cut_positions,
      }));
      const svg = renderPlasmidMap({
        name: `${vector.name}_clone`,
        length: result.final_sequence.length,
        circular: vector.circular,
        features: result.features,
        enzymes: marks,
      });
      if (wantsMap) {
        const file = workspaceFilePath(args.map_path, exec, policy?.workspaceRoot);
        await writeWorkspaceFile(fs, file, svg, policy);
        out.map_path = file;
        out.auto_viewed = await autoViewWritten(args, file);
      }
      Object.assign(out, await withPictureOutputs(ctx, exec, args, svg, `${vector.name}_clone`) ?? {});
    } else Object.assign(out, attachImageWithoutPicture(args, 'this tool only draws when map_path or png_path names the file to write'));
    return out;
  },
});

// ── Golden Gate assembly (v13) ──────────────────────────────────────────────

const GG_JUNCTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['position', 'sequence'],
  properties: {
    position: { type: 'integer', description: '1-based position of the junction in the final sequence.' },
    sequence: { type: 'string', description: 'The 4 bp junction (overhang) sequence.' },
  },
};

const GG_FRAGMENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['index', 'sequence', 'length', 'left_overhang', 'right_overhang', 'insert_length'],
  properties: {
    index: { type: 'integer', description: '1-based fragment position in assembly order.' },
    sequence: { type: 'string', description: 'The fragment to order: recognition site + filler + left overhang + insert + right overhang + filler + reverse-complemented site.' },
    length: { type: 'integer' },
    left_overhang: { type: 'string', description: '4 bp 5\' overhang carried at the fragment\'s 5\' end after digestion.' },
    right_overhang: { type: 'string', description: '4 bp overhang carried at the fragment\'s 3\' end after digestion.' },
    insert_length: { type: 'integer', description: 'Length of the bare insert body.' },
  },
};

const goldenGateTool = (ctx) => define({
  safe: false,
  name: 'molbio_golden_gate',
  description: 'Simulate a Golden Gate assembly (type IIS enzyme, e.g. BsaI) in silico. Pass the vector (with its own inward BsaI-style cassette, or BARE with replace_region so the tool adds the cassette and designs both vector junctions) and the BARE fragment sequences in assembly order: the tool designs unique, non-palindromic, non-complementary 4 bp junctions, checks that the enzyme never cuts inside a fragment or the bare vector, builds the fragments-to-order with recognition sites and filler bases, assembles the final plasmid (no recognition site appears at any junction; the vector cassette sites stay in the backbone, as in standard destination vectors), remaps feature coordinates, and predicts verification digests. Save the final plasmid with save_path (FASTA) and/or draw the map with map_path (SVG), .',
  parameters: {
    type: 'object',
    required: ['inserts'],
    properties: {
      vector: { type: 'string', description: 'Vector sequence (alternative to vector_path).' },
      vector_path: { type: 'string', description: 'Path to a .dna/.gb vector file (alternative to vector).' },
      inserts: { type: 'array', items: { type: 'string' }, description: 'BARE fragment sequences in assembly order (1-24 fragments, unambiguous ACGT, >= 12 bp each). The tool adds the enzyme flanks itself.' },
      enzyme: { type: 'string', description: 'Type IIS enzyme from the built-in table; default "BsaI" (also: BsmBI, Esp3I, BbsI, PaqCI, AarI, BfuAI, BveI, BtgZI, BsmFI, FokI — this simulator builds the standard 4 bp junctions, so 3 bp-overhang enzymes such as SapI, BspQI and LguI are refused).' },
      replace_region: {
        type: 'object',
        additionalProperties: false,
        properties: {
          start: { type: 'integer', description: '1-based start of the vector region being replaced by the fragments.' },
          end: { type: 'integer', description: '1-based inclusive end of the replaced region.' },
        },
        description: 'Bare-vector mode: the tool adds the inward cassette around this region and designs both vector junctions. Omit it when the vector already carries its own cassette (exactly one forward and one reverse-complemented recognition site).',
      },
      verify_enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzymes for the verification digest (default: automatically chosen diagnostic enzymes).' },
      save_path: { type: 'string', description: 'Optional path to save the final plasmid as FASTA in the workspace.' },
      map_path: { type: 'string', description: 'Optional path to also draw the new plasmid map (SVG) with the remapped features and the top verification enzymes marked.' },
      auto_view: { type: 'boolean', description: 'Open the generated map SVG automatically with the OS default application (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['method', 'enzyme', 'enzyme_site', 'overhang_length', 'fragments_to_order', 'junctions', 'final_sequence', 'length', 'delta', 'features', 'dropped_features', 'verify', 'notes'],
    properties: {
      method: { type: 'string', enum: ['golden_gate'] },
      enzyme: { type: 'string' },
      enzyme_site: { type: 'string', description: 'Recognition site with the standard (N/N) cut notation.' },
      overhang_length: { type: 'integer' },
      fragments_to_order: { type: 'array', items: GG_FRAGMENT_SCHEMA },
      junctions: { type: 'array', items: GG_JUNCTION_SCHEMA },
      final_sequence: { type: 'string' },
      length: { type: 'integer' },
      delta: { type: 'integer' },
      features: { type: 'array', items: CLONE_FEATURE_SCHEMA },
      dropped_features: { type: 'array', items: CLONE_FEATURE_SCHEMA },
      verify: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'final_fragments', 'vector_fragments'],
          properties: {
            name: { type: 'string' },
            final_fragments: { type: 'array', items: { type: 'integer' } },
            vector_fragments: { type: 'array', items: { type: 'integer' } },
          },
        },
      },
      notes: { type: 'array', items: { type: 'string' } },
      save_path: { type: 'string' },
      map_path: { type: 'string' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const lines = [
      `Golden Gate assembly with ${value.enzyme} (${value.enzyme_site}): final plasmid ${value.length} bp (Δ ${value.delta > 0 ? '+' : ''}${value.delta} bp).`,
      `${value.fragments_to_order.length} fragment(s) to order; ${value.junctions.length} junction(s) designed (unique, non-palindromic 4 bp).`,
      `${value.features.length} feature(s) after coordinate remapping; ${value.dropped_features.length} dropped inside the replaced region.`,
    ];
    for (const junction of value.junctions) lines.push(`junction @${junction.position}: ${junction.sequence}`);
    lines.push('fragments to order (synthetic orders):');
    for (const fragment of value.fragments_to_order) {
      lines.push(`  #${fragment.index} ${fragment.sequence}  (${fragment.length} bp, overhangs ${fragment.left_overhang} / ${fragment.right_overhang})`);
    }
    lines.push('verification digests (final vs original vector):');
    for (const entry of value.verify.slice(0, 5)) {
      lines.push(`  ${entry.name}: final ${entry.final_fragments.join('+')} bp vs vector ${entry.vector_fragments.join('+')} bp`);
    }
    for (const note of value.notes) lines.push(`note: ${note}`);
    if (value.save_path !== undefined) lines.push(`final plasmid saved to ${value.save_path}`);
    if (value.map_path !== undefined) lines.push(`plasmid map SVG written to ${value.map_path}${value.auto_viewed === true ? ' and opened automatically in your default viewer' : ''}`);
    lines.push('The remapped `features` and `final_sequence` are ready for molbio_plasmid_map — do not recompute coordinates by hand.');
    if (imageNote(value) !== '') lines.push(imageNote(value).trim());
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args);
    let replaceRegion;
    if (args.replace_region !== undefined) {
      if (!Number.isInteger(args.replace_region.start) || !Number.isInteger(args.replace_region.end)) {
        throw new MolbioInputError('replace_region needs both start and end (1-based integers)');
      }
      replaceRegion = { start: args.replace_region.start, end: args.replace_region.end };
    }
    const result = simulateGoldenGate({
      vectorSeq: vector.sequence,
      vectorFeatures: vector.features,
      inserts: args.inserts,
      enzyme: args.enzyme ?? 'BsaI',
      circular: vector.circular,
      replaceRegion,
    });
    const out = {
      method: 'golden_gate',
      enzyme: result.enzyme,
      enzyme_site: result.enzyme_site,
      overhang_length: result.overhang_length,
      fragments_to_order: result.fragments_to_order,
      junctions: result.junctions,
      final_sequence: result.final_sequence,
      length: result.final_sequence.length,
      delta: result.delta,
      features: result.features,
      dropped_features: result.dropped_features,
      verify: result.verify,
      notes: result.notes,
    };
    const fs = fsService(ctx);
    const policy = resolveSandboxPolicy(ctx, exec);
    if (args.save_path !== undefined && args.save_path !== '') {
      const file = workspaceFilePath(args.save_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, `>${vector.name}_golden_gate ${result.enzyme}\n${result.final_sequence}\n`, policy);
      out.save_path = file;
    }
    const wantsMap = args.map_path !== undefined && args.map_path !== '';
    const wantsPng = typeof args.png_path === 'string' && args.png_path !== '';
    if (wantsMap || wantsPng) {
      const marks = result.verify.slice(0, 3).map((entry) => ({
        name: entry.name,
        cut_offsets: digest(result.final_sequence, [entry.name], vector.circular)[0].cut_positions,
      }));
      const svg = renderPlasmidMap({
        name: `${vector.name}_golden_gate`,
        length: result.final_sequence.length,
        circular: vector.circular,
        features: result.features,
        enzymes: marks,
      });
      if (wantsMap) {
        const file = workspaceFilePath(args.map_path, exec, policy?.workspaceRoot);
        await writeWorkspaceFile(fs, file, svg, policy);
        out.map_path = file;
        out.auto_viewed = await autoViewWritten(args, file);
      }
      Object.assign(out, await withPictureOutputs(ctx, exec, args, svg, `${vector.name}_golden_gate`) ?? {});
    } else Object.assign(out, attachImageWithoutPicture(args, 'this tool only draws when map_path or png_path names the file to write'));
    return out;
  },
});

const clonePrimersTool = (ctx) => define({
  name: 'molbio_clone_primers',
  description: 'Design primers that amplify a template with cloning tails. mode=restriction: adds 5\' protection bases and restriction site(s) (1 or 2 enzymes) to the primer ends and re-checks Tm/GC/dimers; warns when an enzyme also cuts inside the template. mode=gibson: adds the vector homology arms flanking the replaced region to the primer ends. The render gives the reverse primer\'s 3\' binding part AS ORDERED — pass that string, not its reverse complement, when you verify the pair with molbio_pcr_simulate.',
  parameters: {
    type: 'object',
    required: ['template'],
    properties: {
      template: requiredString('The sequence to amplify (the insert, with any template context you want copied).'),
      mode: { type: 'string', enum: ['restriction', 'gibson'], description: 'Tail type; default "restriction".' },
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Enzyme(s) for restriction mode (1 or 2).' },
      protect_bases: { type: 'boolean', description: 'Add recommended 5\' protection bases (default true).' },
      extra_bases: { type: 'integer', minimum: 0, maximum: 100, description: 'Extra C bases beyond the protection bases (default 0; 0-100).' },
      binding_length: { type: 'integer', description: 'Template-binding length per primer (default 20 bp, 12-40).' },
      vector: { type: 'string', description: 'Vector sequence for gibson arms (alternative to vector_path).' },
      vector_path: { type: 'string', description: 'Vector file for gibson arms (alternative to vector).' },
      region_start: { type: 'integer', minimum: 1, description: '1-based start of the vector region being replaced (gibson; 1 <= start <= end <= vector length).' },
      region_end: { type: 'integer', minimum: 1, description: '1-based end of the replaced region (gibson).' },
      overhang: { type: 'integer', minimum: 1, maximum: 100, description: 'Gibson homology arm length (default 20; 1-100 bp).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['mode', 'forward', 'reverse', 'forward_binding', 'reverse_binding', 'checks'],
    properties: {
      mode: { type: 'string', enum: ['restriction', 'gibson'] },
      forward: { type: 'string' },
      reverse: { type: 'string' },
      forward_binding: { type: 'string' },
      reverse_binding: { type: 'string' },
      checks: {
        type: 'object',
        additionalProperties: false,
        required: ['forward_tm', 'reverse_tm', 'binding_tm_forward', 'binding_tm_reverse', 'gc_forward', 'gc_reverse', 'dimer_score', 'forward_self_score', 'reverse_self_score', 'warnings'],
        properties: {
          forward_tm: { type: 'number' },
          reverse_tm: { type: 'number' },
          binding_tm_forward: { type: 'number' },
          binding_tm_reverse: { type: 'number' },
          gc_forward: { type: 'number' },
          gc_reverse: { type: 'number' },
          dimer_score: { type: 'integer' },
          forward_self_score: { type: 'integer' },
          reverse_self_score: { type: 'integer' },
          warnings: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
  render(value) {
    const c = value.checks;
    const lines = [
      `cloning primers (${value.mode}):`,
      `  forward: ${value.forward}  (binding ${value.forward_binding})`,
      `  reverse: ${value.reverse}  (3' binding part as ordered ${reverseComplement(value.reverse_binding)}; template site ${value.reverse_binding})`,
      `Tm: forward ${c.forward_tm} °C / reverse ${c.reverse_tm} °C (binding parts: ${c.binding_tm_forward} / ${c.binding_tm_reverse} °C)`,
      `GC: ${c.gc_forward}% / ${c.gc_reverse}% · dimer score ${c.dimer_score} · self scores ${c.forward_self_score}/${c.reverse_self_score}`,
    ];
    for (const warning of c.warnings) lines.push(`WARNING: ${warning}`);
    lines.push('Tm values are SantaLucia-1998 NN estimates of the FULL primer; the tail does not anneal in the first cycles.');
    return lines.join('\n');
  },
  async execute(args, exec) {
    const mode = args.mode ?? 'restriction';
    let vectorSeq;
    if (mode === 'gibson') {
      const vector = await resolveVector(ctx, exec, args);
      vectorSeq = vector.sequence;
    }
    return designClonePrimers({
      template: args.template,
      mode,
      enzymes: args.enzymes,
      protectBases: args.protect_bases ?? true,
      extraBases: args.extra_bases ?? 0,
      bindingLength: args.binding_length ?? 20,
      vectorSeq,
      region: args.region_start !== undefined ? { start: args.region_start, end: args.region_end } : undefined,
      overhang: args.overhang ?? 20,
    });
  },
});

const mutagenesisTool = define({
  name: 'molbio_mutagenesis_primers',
  description: 'Design QuickChange-style site-directed mutagenesis primer pairs. Mutations use the original template coordinates: substitutions "A123G" or "123A>G", deletions "123_125del", insertions "after123insGCT". Pass ALL mutations of the experiment in one `mutations` call: it returns one pair per mutation with Tm (NN estimate), GC, G/C ends, runs and self-complementarity, plus the amino-acid change from the template read in frame 1, so neither a per-mutation re-run nor a separate translate call is needed. The mutation position and the amino-acid change come back in the same result, so do not rebuild or translate the mutant to confirm them; if the result says no pair satisfied the constraints, widen primer_len_min/max or tm_min/max once and retry.',
  parameters: {
    type: 'object',
    required: ['template', 'mutations'],
    properties: {
      template: requiredString('Template sequence to mutate.'),
      mutations: { type: 'array', minItems: 1, items: { type: 'string' }, description: 'Mutation descriptions (at least one), e.g. ["A123G"], ["123_125del"], ["after123insGCT"].' },
      primer_len_min: { type: 'integer', minimum: 12, maximum: 40, description: 'Minimum primer length (default 25; 12-40).' },
      primer_len_max: { type: 'integer', minimum: 12, maximum: 40, description: 'Maximum primer length (default 40; 12-40, >= primer_len_min).' },
      tm_min: { type: 'number', description: 'Minimum primer Tm °C (default 75).' },
      tm_max: { type: 'number', description: 'Maximum primer Tm °C (default 85).' },
      max_results: { type: 'integer', description: 'Maximum pairs to return (default 2).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['mutated_sequence', 'mutation_span', 'amino_acid_change', 'pairs'],
    properties: {
      mutated_sequence: { type: 'string' },
      mutation_span: {
        type: 'object',
        additionalProperties: false,
        required: ['start', 'end'],
        properties: {
          start: { type: 'integer' },
          end: { type: 'integer' },
        },
      },
      amino_acid_change: {
        type: 'object',
        additionalProperties: false,
        required: ['before', 'after', 'silent'],
        properties: {
          before: { type: 'string' },
          after: { type: 'string' },
          silent: { type: 'boolean' },
        },
      },
      pairs: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['forward', 'reverse', 'length', 'tm', 'gc_percent', 'start', 'penalty'],
          properties: {
            forward: { type: 'string' },
            reverse: { type: 'string' },
            length: { type: 'integer' },
            tm: { type: 'number' },
            gc_percent: { type: 'number' },
            start: { type: 'integer' },
            penalty: { type: 'number' },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [
      `mutation span ${value.mutation_span.start}-${value.mutation_span.end} on the mutated template (${value.mutated_sequence.length} bp).`,
      `amino-acid change (frame 1 assumption): ${value.amino_acid_change.before || '(none)'} → ${value.amino_acid_change.after || '(none)'}${value.amino_acid_change.silent ? ' (silent)' : ''}`,
    ];
    if (value.pairs.length === 0) {
      lines.push('no primer pair satisfied the constraints — widen the length/Tm ranges and retry.');
    } else {
      lines.push(`${value.pairs.length} candidate pair(s):`);
      for (const [index, pair] of value.pairs.entries()) {
        lines.push(`#${index + 1} (${pair.length} bp, starts at ${pair.start}, Tm ${pair.tm} °C, GC ${pair.gc_percent}%)`);
        lines.push(`  F ${pair.forward}`);
        lines.push(`  R ${pair.reverse}`);
      }
    }
    return lines.join('\n');
  },
  execute(args) {
    return designMutagenesisPrimers(args.template, args.mutations, {
      lenMin: args.primer_len_min,
      lenMax: args.primer_len_max,
      tmMin: args.tm_min,
      tmMax: args.tm_max,
      maxResults: args.max_results,
    });
  },
});

const silentSiteTool = define({
  name: 'molbio_silent_site_mutagenesis',
  description: 'Add or remove a restriction site by changing CODONS ONLY to synonyms, so the protein sequence is unchanged. Give a coding sequence, the enzyme and action=remove|add: the tool enumerates synonymous codons for every codon overlapping the site, keeps the variants that destroy/create the site, and returns the exact base changes, the mutation texts (for molbio_mutagenesis_primers) and the mutated sequence. frame selects the reading frame (1-3); host ranks synonymous choices by that host\'s codon usage. Only enzymes with an unambiguous A/C/G/T recognition site are supported; a degenerate site (e.g. GGTNACC) is refused instead of guessed. A silent change is silent for the protein, not necessarily for mRNA structure, splicing or codon usage — review the note before ordering.',
  parameters: {
    type: 'object',
    required: ['sequence', 'enzyme'],
    properties: {
      sequence: requiredString('Coding sequence (IUPAC; must resolve to A/C/G/T only).'),
      enzyme: requiredString('Enzyme name from the catalogue, e.g. EcoRI, BamHI, HindIII.'),
      action: { type: 'string', enum: ['remove', 'add'], description: 'Remove an existing site or add a new one (default remove).' },
      frame: { type: 'integer', description: 'Reading frame of the coding sequence: 1, 2 or 3 (default 1).' },
      codon_table: { type: 'string', enum: GENETIC_CODES, description: 'Genetic code (default standard).' },
      host: { type: 'string', enum: CODON_HOSTS, description: 'Optional host for ranking synonymous codons by usage (e_coli/yeast/human).' },
      region_start: { type: 'integer', description: '1-based start of the region to search (default whole sequence).' },
      region_end: { type: 'integer', description: '1-based inclusive end of the region.' },
      max_solutions: { type: 'integer', description: 'Solutions returned (1-20, default 5).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['enzyme', 'site', 'display', 'action', 'frame', 'codon_table', 'host', 'sites_before', 'solutions', 'notes'],
    properties: {
      enzyme: { type: 'string' },
      site: { type: 'string', description: 'Recognition sequence without the cut mark.' },
      display: { type: 'string', description: 'Recognition sequence with the cut mark.' },
      action: { type: 'string', enum: ['remove', 'add'] },
      frame: { type: 'integer' },
      codon_table: { type: 'string', enum: GENETIC_CODES },
      host: { type: 'string' },
      sites_before: { type: 'integer', description: 'Physical recognition sites before the change (palindromic sites counted once).' },
      solutions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['site_start', 'site_end', 'strand', 'site', 'change_count', 'codon_usage_penalty', 'changes', 'mutation_texts', 'mutated_sequence', 'remaining_sites'],
          properties: {
            site_start: { type: 'integer' },
            site_end: { type: 'integer' },
            strand: { type: 'string', enum: ['forward', 'reverse'] },
            site: { type: 'string', description: 'Site sequence as it reads on the top strand (forward or reverse-complemented).' },
            change_count: { type: 'integer' },
            codon_usage_penalty: { type: 'number', description: 'Sum of host codon-preference ranks (lower is better; 0 without a host).' },
            changes: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['position', 'from', 'to', 'codon_index', 'codon_before', 'codon_after', 'amino_acid'],
                properties: {
                  position: { type: 'integer', description: '1-based position in the input sequence.' },
                  from: { type: 'string' },
                  to: { type: 'string' },
                  codon_index: { type: 'integer', description: '1-based codon number in the selected frame.' },
                  codon_before: { type: 'string' },
                  codon_after: { type: 'string' },
                  amino_acid: { type: 'string' },
                },
              },
            },
            mutation_texts: { type: 'array', items: { type: 'string' }, description: 'Forms like A123G, directly accepted by molbio_mutagenesis_primers.' },
            mutated_sequence: { type: 'string' },
            remaining_sites: { type: 'integer' },
          },
        },
      },
      notes: { type: 'array', items: { type: 'string' } },
    },
  },
  render(value) {
    const lines = [
      value.enzyme + ' (' + value.display + ') ' + value.action + ': ' + value.sites_before + ' site(s) before; ' + value.solutions.length + ' silent solution(s), frame ' + value.frame + ', code ' + value.codon_table + (value.host === '' ? '' : ', host ' + value.host),
    ];
    for (const [index, solution] of value.solutions.entries()) {
      lines.push('#' + (index + 1) + ' site ' + solution.site_start + '-' + solution.site_end + ' (' + solution.strand + ', ' + solution.site + '), ' + solution.change_count + ' base change(s), remaining site(s) ' + solution.remaining_sites);
      for (const change of solution.changes) {
        lines.push('    ' + change.from + change.position + change.to + ': codon ' + change.codon_index + ' ' + change.codon_before + ' -> ' + change.codon_after + ' (' + change.amino_acid + ')');
      }
      lines.push('    mutation texts: ' + solution.mutation_texts.join(' ') + '  (feed to molbio_mutagenesis_primers)');
      lines.push('    mutated sequence: ' + solution.mutated_sequence);
    }
    for (const note of value.notes) lines.push('note: ' + note);
    return lines.join('\n');
  },
  execute(args) {
    return designSilentSite(args.sequence, {
      enzyme: args.enzyme,
      action: args.action ?? 'remove',
      frame: args.frame ?? 1,
      codonTable: args.codon_table ?? 'standard',
      host: args.host,
      regionStart: args.region_start,
      regionEnd: args.region_end,
      maxSolutions: args.max_solutions ?? 5,
    });
  },
});

const extractRegionTool = (ctx) => define({
  safe: (args) => args.output_path === undefined || args.output_path === '',
  name: 'molbio_extract_region',
  description: 'Extract a sub-sequence from a plasmid (a .dna/.gb file or a raw sequence) by coordinates and/or feature name — e.g. pull a CDS, a promoter, or the MCS for downstream cloning or design. Optionally return the reverse complement and save the region as FASTA.',
  parameters: {
    type: 'object',
    properties: {
      source_path: { type: 'string', description: 'Path to a .dna/.gb plasmid file (alternative to sequence).' },
      sequence: { type: 'string', description: 'Raw sequence (alternative to source_path).' },
      feature: { type: 'string', description: 'Feature label to extract (e.g. "AmpR", "MCS"); overrides start/end.' },
      start: { type: 'integer', description: '1-based start (used when feature is not given).' },
      end: { type: 'integer', description: '1-based inclusive end.' },
      complement: { type: 'boolean', description: 'Return the reverse complement (e.g. the coding strand of a reverse-strand feature).' },
      output_path: { type: 'string', description: 'Optional FASTA output file in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['source', 'start', 'end', 'length', 'sequence', 'complement', 'saved_to'],
    properties: {
      source: { type: 'string' },
      feature_label: { type: 'string' },
      start: { type: 'integer' },
      end: { type: 'integer' },
      length: { type: 'integer' },
      sequence: { type: 'string' },
      complement: { type: 'boolean' },
      saved_to: { type: 'string' },
    },
  },
  render(value) {
    const lines = [
      `extracted ${value.source}${value.feature_label !== undefined ? ' feature ' + JSON.stringify(value.feature_label) : ''} ${value.start}-${value.end} (${value.length} bp${value.complement ? ', reverse complement' : ''}):`,
      value.sequence,
    ];
    if (value.saved_to !== '') lines.push(`saved to ${value.saved_to}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const vector = await resolveVector(ctx, exec, args, 'source_path');
    let start;
    let end;
    let featureLabel;
    if (args.feature !== undefined && args.feature !== '') {
      const label = args.feature.toLowerCase();
      const matches = vector.features.filter((f) => f.label.toLowerCase().includes(label));
      if (matches.length === 0) throw new MolbioInputError(`no feature matches ${JSON.stringify(args.feature)}; available: ${vector.features.map((f) => f.label).join(', ') || '(none)'}`);
      const exact = matches.find((f) => f.label.toLowerCase() === label) ?? matches[0];
      start = exact.start;
      end = exact.end;
      featureLabel = exact.label;
    } else {
      if (args.start === undefined || args.end === undefined) throw new MolbioInputError('provide feature, or start and end');
      start = args.start;
      end = args.end;
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end > vector.sequence.length || start > end) {
      throw new MolbioInputError(`invalid span ${start}-${end} (source length ${vector.sequence.length})`);
    }
    let fragment = vector.sequence.slice(start - 1, end);
    if (args.complement === true) fragment = reverseComplement(fragment);
    let savedTo = '';
    if (args.output_path !== undefined && args.output_path !== '') {
      const fs = fsService(ctx);
      const policy = resolveSandboxPolicy(ctx, exec);
      const file = workspaceFilePath(args.output_path, exec, policy?.workspaceRoot);
      await writeWorkspaceFile(fs, file, `>${vector.name}_${start}-${end}\n${fragment}\n`, policy);
      savedTo = file;
    }
    return {
      source: vector.name,
      ...featureLabel !== undefined ? { feature_label: featureLabel } : {},
      start,
      end,
      length: fragment.length,
      sequence: fragment,
      complement: args.complement === true,
      saved_to: savedTo,
    };
  },
});

export { uniqueCuttersTool, cloneSimulateTool, goldenGateTool, clonePrimersTool, mutagenesisTool, silentSiteTool, extractRegionTool };
