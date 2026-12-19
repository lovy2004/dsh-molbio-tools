// dsh-molbio-tools/tools/plasmids.mjs — plasmid files and maps.

import { uniqueCutters } from '../cloning.mjs';
import { parseGenBank } from '../genbank.mjs';
import { MolbioInputError, normalizeSequence, ENZYME_NAMES, digest } from '../lib.mjs';
import { renderPlasmidMap } from '../plasmid.mjs';
import { parseSnapGeneBytes } from '../snapgene.mjs';
import { CARD_SVG_MAX_BYTES, cardSvgFor, rememberCardSvg } from './cards.mjs';
import { writeSvgFile } from './picture.mjs';
import { ATTACHED_IMAGE_SCHEMA, PICTURE_OUTPUT_PARAMS, define, imageNote, mergePictureOutputs, requiredString } from './toolkit.mjs';
import { readFileBytes } from './workspace.mjs';

// ── GenBank parsing and plasmid maps ────────────────────────────────────────

const FEATURE_IN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['label', 'start', 'end'],
  properties: {
    label: { type: 'string' },
    type: { type: 'string', description: 'Feature type used for the color: CDS, gene, rep_origin, promoter, terminator, misc_feature, ...' },
    start: { type: 'integer', description: '1-based start position.' },
    end: { type: 'integer', description: '1-based end position (inclusive). For a multi-part location this is the OUTER bound, so it includes the gaps between the parts.' },
    strand: { type: 'integer', enum: [1, -1], description: '1 = forward, -1 = reverse complement (default 1).' },
    location: { type: 'string', description: 'The location exactly as the source file wrote it (e.g. "join(1..10,50..60)"); start/end are only its outer bounds.' },
    multi_part: { type: 'boolean', description: 'True when the location names several ranges, so that start-end spans a gap.' },
  },
};

/**
 * One feature line's span for a parser's rendered text. A multi-part location
 * says so inline: its start-end is the OUTER bound and covers the gaps, which
 * is the number a reader would otherwise mistake for the feature's length.
 */
function featureSpan(feature) {
  return feature.multi_part === true
    ? `${feature.start}-${feature.end} [multi-part ${feature.location}]`
    : `${feature.start}-${feature.end}`;
}

/** The trailing note a parser render adds when at least one feature was flattened. */
function multiPartNote(features) {
  const count = features.filter((feature) => feature.multi_part === true).length;
  return count === 0
    ? undefined
    : `note: ${count} feature(s) have a multi-part location (join/order, or several segments); start-end is their OUTER bound and includes the gaps — read "location" for the parts.`;
}

const parseGenbankTool = (ctx) => define({
  name: 'molbio_parse_genbank',
  description: 'Parse a GenBank flatfile record into structured data: locus name, accession, definition, topology (circular/linear), features (type, 1-based span, strand, label from /product or /gene), and the origin sequence. A feature whose location has several parts (join/order) comes back with `multi_part: true` and its original location string: `start`/`end` are then only the OUTER bounds and include the gaps, so read `location` before calling it a length. Feed the returned features to molbio_plasmid_map to draw the map.',
  parameters: {
    type: 'object',
    required: [],
    properties: {
      genbank: { type: 'string', description: 'Complete GenBank record text (LOCUS ... //).' },
      path: { type: 'string', description: 'Workspace path to a .gb/.gbk file; alternative to `genbank`. Prefer this for a file: retyping a record can corrupt the sequence (a dropped base changes the ORIGIN length, and a lost complement() flips a strand).' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'length', 'features', 'sequence'],
    properties: {
      name: { type: 'string' },
      accession: { type: 'string' },
      definition: { type: 'string' },
      topology: { type: 'string', enum: ['circular', 'linear'] },
      length: { type: 'integer' },
      length_declared: { type: 'integer' },
      features_skipped: { type: 'integer' },
      features: {
        type: 'array',
        items: {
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
            location: { type: 'string' },
            multi_part: { type: 'boolean' },
          },
        },
      },
      sequence: { type: 'string' },
    },
  },
  render(value) {
    const lines = [
      `${value.name}${value.accession !== undefined ? ' (' + value.accession + ')' : ''}: ${value.length} bp${value.topology !== undefined ? ', ' + value.topology : ''}`,
      `${value.features.length} feature(s):`,
    ];
    for (const feature of value.features) {
      lines.push(`  ${feature.type} ${featureSpan(feature)} (${feature.strand === -1 ? 'complement' : 'forward'}): ${feature.label}`);
    }
    const note = multiPartNote(value.features);
    if (note !== undefined) lines.push(note);
    if (value.features_skipped !== undefined) lines.push(`note: ${value.features_skipped} feature(s) were dropped because their location could not be read.`);
    if (value.length_declared !== undefined) lines.push(`note: the LOCUS line declares ${value.length_declared} bp but ORIGIN holds ${value.length} bp; the sequence is what the tools use.`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const hasText = args.genbank !== undefined && args.genbank !== '';
    const hasPath = args.path !== undefined && args.path !== '';
    if (hasText === hasPath) throw new MolbioInputError('provide exactly one of genbank (the record text) or path (a .gb/.gbk file in the workspace)');
    const text = hasPath ? new TextDecoder().decode(await readFileBytes(ctx, exec, args.path)) : args.genbank;
    return parseGenBank(text);
  },
});

const plasmidMapTool = (ctx) => define({
  safe: false,
  name: 'molbio_plasmid_map',
  description: 'Render a plasmid map (circular by default, or linear) from a sequence plus features (from molbio_parse_genbank / molbio_parse_snapgene or hand-written) and WRITE it as a standalone SVG file in the session workspace. The tool writes the file itself and returns its path. When the user asks about the plasmid itself, relay the topology, feature count and cut-mark count the result states.',
  parameters: {
    type: 'object',
    required: ['sequence'],
    properties: {
      sequence: requiredString('Full plasmid sequence (IUPAC).'),
      name: { type: 'string', description: 'Plasmid name shown in the map center (default "plasmid").' },
      circular: { type: 'boolean', description: 'Circular map (default true); false renders a linear track.' },
      features: { type: 'array', items: FEATURE_IN_SCHEMA, description: 'Features to draw with 1-based spans.' },
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Restriction enzymes to mark (names from the built-in table).' },
      gc_skew: { type: 'boolean', description: 'Draw the GC skew ring (default false).' },
      show_unique_cutters: { type: 'boolean', description: 'Mark enzymes that cut this sequence exactly once (green labels, default false).' },
      output_path: { type: 'string', description: 'Optional SVG file path; default: <name>.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application after writing (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['svg_path', 'name', 'length', 'circular', 'feature_count', 'enzyme_count'],
    properties: {
      svg_path: { type: 'string' },
      name: { type: 'string' },
      length: { type: 'integer' },
      circular: { type: 'boolean' },
      feature_count: { type: 'integer' },
      enzyme_count: { type: 'integer' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const enzymeNote = value.enzyme_count > 0
      ? `${value.enzyme_count} restriction enzyme cut site(s) marked.`
      : 'no restriction enzymes requested; pass `enzymes` to mark cut sites.';
    const viewNote = value.auto_viewed === true ? 'Opened automatically in your default viewer.' : 'Open the SVG file to view it.';
    return `SVG plasmid map saved to ${value.svg_path} (${value.name}, ${value.length} bp, ${value.circular ? 'circular' : 'linear'}, ${value.feature_count} feature(s)). ${enzymeNote} ${viewNote}${imageNote(value)}`;
  },
  // The map card in the transcript/panel reads this meta (see mapCardMeta).
  presentationMeta(_args, value) {
    return mapCardMeta(value, cardSvgFor(value.svg_path));
  },
  async execute(args, exec) {
    const sequence = normalizeSequence(args.sequence, 'plasmid sequence');
    const features = (args.features ?? []).map((feature) => {
      if (!Number.isInteger(feature.start) || !Number.isInteger(feature.end) || feature.start < 1 || feature.end > sequence.length || feature.start > feature.end) {
        throw new MolbioInputError(`feature ${JSON.stringify(feature.label)} has invalid span ${feature.start}-${feature.end} (sequence length ${sequence.length})`);
      }
      return {
        label: feature.label,
        type: feature.type,
        start: feature.start,
        end: feature.end,
        strand: feature.strand ?? 1,
      };
    });
    const enzymes = [];
    if (args.enzymes !== undefined) {
      const enzymeNames = args.enzymes.length === 1 && args.enzymes[0] === 'common' ? ENZYME_NAMES : args.enzymes;
      for (const result of digest(sequence, enzymeNames, args.circular !== false)) {
        enzymes.push({ name: result.name, cut_offsets: result.cut_positions });
      }
    }
    const circular = args.circular !== false;
    const marks = [];
    if (args.show_unique_cutters === true) {
      for (const entry of uniqueCutters(sequence, '', undefined, circular).ideal.slice(0, 20)) {
        marks.push({ label: entry.name, positions: [entry.cut_position - 1], color: '#1f883d' });
      }
    }
    const name = args.name ?? 'plasmid';
    const svg = renderPlasmidMap({
      name,
      length: sequence.length,
      circular,
      features,
      enzymes,
      marks,
      sequence,
      gc_skew: args.gc_skew === true,
    });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, name);
    rememberCardSvg(file, svg);
    return mergePictureOutputs({
      svg_path: file,
      name,
      length: sequence.length,
      circular,
      feature_count: features.length,
      enzyme_count: enzymes.reduce((sum, enzyme) => sum + enzyme.cut_offsets.length, 0),
      auto_viewed: viewed,
    }, attached);
  },
});

const parseSnapgeneTool = (ctx) => define({
  name: 'molbio_parse_snapgene',
  description: 'Parse a SnapGene .dna file (binary) into structured data: map label, length, topology (circular/linear), annotated features (type, 1-based span, strand from SnapGene directionality, label), the full sequence, optional description/accession and any saved primers. A feature stored as several segments comes back with `multi_part: true` and its ranges in `location`: `start`/`end` are then only the OUTER bounds, so read `location` before calling it a length. `features_skipped` counts annotations that were dropped because their location could not be read. Feed the returned features to molbio_plasmid_map to draw the map, or use molbio_plasmid_map_file to read a file and draw it in one call.',
  parameters: {
    type: 'object',
    required: ['path'],
    properties: {
      path: requiredString('Path to the .dna file on disk.'),
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'length', 'topology', 'features', 'sequence'],
    properties: {
      name: { type: 'string' },
      length: { type: 'integer' },
      topology: { type: 'string', enum: ['circular', 'linear'] },
      description: { type: 'string' },
      accession: { type: 'string' },
      features: {
        type: 'array',
        items: {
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
            location: { type: 'string' },
            multi_part: { type: 'boolean' },
          },
        },
      },
      features_skipped: { type: 'integer' },
      sequence: { type: 'string' },
      primers: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name'],
          properties: {
            name: { type: 'string' },
            location: { type: 'string' },
            bound_strand: { type: 'string' },
            sequence: { type: 'string' },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [
      `${value.name}${value.accession !== undefined ? ' (' + value.accession + ')' : ''}: ${value.length} bp, ${value.topology}`,
      ...value.description !== undefined ? [value.description] : [],
      `${value.features.length} feature(s):`,
    ];
    for (const feature of value.features) {
      lines.push(`  ${feature.type} ${featureSpan(feature)} (${feature.strand === -1 ? 'reverse' : 'forward'}): ${feature.label}`);
    }
    const note = multiPartNote(value.features);
    if (note !== undefined) lines.push(note);
    if (value.features_skipped !== undefined) lines.push(`note: ${value.features_skipped} feature(s) were dropped because their location could not be read.`);
    if (value.primers !== undefined && value.primers.length > 0) {
      lines.push(`${value.primers.length} saved primer(s):`);
      for (const primer of value.primers) lines.push(`  ${primer.name}${primer.sequence !== undefined ? ': ' + primer.sequence : ''}`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const bytes = await readFileBytes(ctx, exec, args.path);
    return parseSnapGeneBytes(bytes);
  },
});

const plasmidMapFileTool = (ctx) => define({
  safe: false,
  name: 'molbio_plasmid_map_file',
  description: 'Read a plasmid file (.dna SnapGene, or .gb/.gbk GenBank) from disk and render its map, WRITING it as a standalone SVG file in the session workspace in one call. Features come from the file\'s annotations; optionally mark restriction enzyme cut sites. The tool writes the file itself and returns its path. When the user asks about the plasmid itself, relay the topology, feature count and cut-mark count the result states.',
  parameters: {
    type: 'object',
    required: ['path'],
    properties: {
      path: requiredString('Path to the .dna / .gb / .gbk file on disk.'),
      name: { type: 'string', description: 'Override the map title (default: the file\'s own name).' },
      circular: { type: 'boolean', description: 'Override topology: true = circular map, false = linear (default: the file\'s topology).' },
      enzymes: { type: 'array', items: { type: 'string' }, description: 'Restriction enzymes to mark (names from the built-in table).' },
      gc_skew: { type: 'boolean', description: 'Draw the GC skew ring (default false).' },
      show_unique_cutters: { type: 'boolean', description: 'Mark enzymes that cut this plasmid exactly once (green labels, default false).' },
      output_path: { type: 'string', description: 'Optional SVG file path; default: <name>.svg in the session workspace.' },
      auto_view: { type: 'boolean', description: 'Open the SVG automatically with the OS default application after writing (default true; set false to skip).' },
      ...PICTURE_OUTPUT_PARAMS,
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['svg_path', 'name', 'length', 'circular', 'feature_count', 'enzyme_count'],
    properties: {
      svg_path: { type: 'string' },
      name: { type: 'string' },
      length: { type: 'integer' },
      circular: { type: 'boolean' },
      feature_count: { type: 'integer' },
      enzyme_count: { type: 'integer' },
      auto_viewed: { type: 'boolean' },
      png_path: { type: 'string' },
      image: ATTACHED_IMAGE_SCHEMA,
      image_note: { type: 'string' },
      raster_warnings: { type: 'array', items: { type: 'string' }, description: 'Plain-language warnings from the PNG rasterizer (missing glyphs, unsupported SVG constructs). Absent when the raster is clean.' },
    },
  },
  render(value) {
    const viewNote = value.auto_viewed === true ? 'Opened automatically in your default viewer.' : 'Open the SVG file to view it.';
    return `SVG plasmid map saved to ${value.svg_path} (${value.name}, ${value.length} bp, ${value.circular ? 'circular' : 'linear'}, ${value.feature_count} feature(s), ${value.enzyme_count} enzyme cut mark(s)). ${viewNote}${imageNote(value)}`;
  },
  // The map card in the transcript/panel reads this meta (see mapCardMeta).
  presentationMeta(_args, value) {
    return mapCardMeta(value, cardSvgFor(value.svg_path));
  },
  async execute(args, exec) {
    const lower = args.path.toLowerCase();
    const isDna = lower.endsWith('.dna');
    const isGenbank = lower.endsWith('.gb') || lower.endsWith('.gbk') || lower.endsWith('.genbank');
    if (!isDna && !isGenbank) {
      throw new MolbioInputError('unsupported file type; expected a .dna (SnapGene) or .gb/.gbk (GenBank) file');
    }
    const bytes = await readFileBytes(ctx, exec, args.path);
    const parsed = isDna
      ? parseSnapGeneBytes(bytes)
      : parseGenBank(new TextDecoder().decode(bytes));
    if (parsed.sequence === '') throw new MolbioInputError('the file contains no sequence');
    const circular = args.circular ?? parsed.topology !== 'linear';
    const enzymes = [];
    if (args.enzymes !== undefined) {
      const enzymeNames = args.enzymes.length === 1 && args.enzymes[0] === 'common' ? ENZYME_NAMES : args.enzymes;
      for (const result of digest(parsed.sequence, enzymeNames, circular)) {
        enzymes.push({ name: result.name, cut_offsets: result.cut_positions });
      }
    }
    const name = args.name ?? parsed.name;
    const marks = [];
    if (args.show_unique_cutters === true) {
      for (const entry of uniqueCutters(parsed.sequence, '', undefined, circular).ideal.slice(0, 20)) {
        marks.push({ label: entry.name, positions: [entry.cut_position - 1], color: '#1f883d' });
      }
    }
    const svg = renderPlasmidMap({
      name,
      length: parsed.length,
      circular,
      features: parsed.features,
      enzymes,
      marks,
      sequence: parsed.sequence,
      gc_skew: args.gc_skew === true,
    });
    const { file, viewed, attached } = await writeSvgFile(ctx, exec, args, svg, name);
    rememberCardSvg(file, svg);
    return mergePictureOutputs({
      svg_path: file,
      name,
      length: parsed.length,
      circular,
      feature_count: parsed.features.length,
      enzyme_count: enzymes.reduce((sum, enzyme) => sum + enzyme.cut_offsets.length, 0),
      auto_viewed: viewed,
    }, attached);
  },
});

/**
 * Build the meta a map tool's card reads. `svg` is the markup the tool just
 * wrote, kept only when it is small enough to be worth carrying.
 */
function mapCardMeta(value, svg) {
  return {
    kind: 'molbio-map',
    name: value.name,
    svg_path: value.svg_path,
    length: value.length,
    circular: value.circular,
    feature_count: value.feature_count,
    enzyme_count: value.enzyme_count,
    svg_bytes: svg.length,
    ...svg.length <= CARD_SVG_MAX_BYTES ? { svg } : { svg_omitted: true },
  };
}

export { parseGenbankTool, plasmidMapTool, parseSnapgeneTool, plasmidMapFileTool };
