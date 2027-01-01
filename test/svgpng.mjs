/**
 * dsh-molbio-tools/test/svgpng.mjs
 *
 * The SVG→PNG rasterizer's own suite. It answers a different question from the
 * other tests: `smoke.mjs` proves the TOOLS compute right, `contract.mjs`
 * proves the harness still offers the seams we use — this file proves the
 * PICTURE is real. A PNG that no decoder accepts, or that draws the wrong
 * pixels, would make the model "look" at a blank or wrong plot while every
 * other suite stayed green.
 *
 * The pixel assertions decode the bytes back (a separate, table-free CRC and a
 * plain inflate) instead of trusting the encoder, and the known-value cases
 * (rect/circle/line/dash/text anchor/rotate/textLength) are geometry the test
 * can check by hand. The last group rasterizes every document the four real
 * renderers produce and requires that nothing fell outside the supported
 * subset, so a new SVG construct fails here instead of vanishing silently from
 * the picture.
 *
 * Usage:
 *   node test/svgpng.mjs                  # run the suite
 *   node test/svgpng.mjs --sheet <png>    # write the glyph sheet (font eyeball check)
 *   node test/svgpng.mjs --preview <dir>  # render one document per plot type
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';

import { DEFAULT_SUPERSAMPLE, FONT_CHARACTERS, MAX_RASTER_PIXELS, encodePng, parseColor, renderSvgToPng } from '../svgpng.mjs';
import { renderPlasmidMap } from '../plasmid.mjs';
import { linearFit, renderBarChart, renderGel, renderScatterChart } from '../plot.mjs';
import { columnComposition, renderSequenceLogo } from '../logo.mjs';
import { helicalWheel, hydropathyProfile, renderHelicalWheel, renderHydropathyPlot } from '../protein-structure.mjs';
import { renderSignalPeptideProfile, signalPeptideAnalysis } from '../protein-annotate.mjs';
import { fastqQcReport, renderFastqQcReport } from '../fastq-qc.mjs';
import { renderTreeSvg } from '../phylo.mjs';
import { pcrGel } from '../pcr.mjs';
import { gcComposition, renderCompositionSvg } from '../composition.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, '..');

// ── a decoder that shares no code with the encoder ──────────────────────────

/** Table-free CRC32 (the encoder uses a table, so this is an independent check). */
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Decode an 8-bit truecolour PNG produced by this package back into pixels. */
function decodePng(bytes) {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  assert.deepEqual([...bytes.subarray(0, 8)], signature, 'PNG signature');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = [];
  let offset = 8;
  while (offset < bytes.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    const declared = view.getUint32(offset + 8 + length);
    const actual = crc32(bytes.subarray(offset + 4, offset + 8 + length));
    assert.equal(declared, actual, `chunk ${type} CRC`);
    chunks.push({ type, data });
    offset += 12 + length;
  }
  assert.equal(offset, bytes.length, 'chunk lengths add up to the file length');
  assert.equal(chunks.at(-1).type, 'IEND', 'the file ends with IEND');
  const header = chunks.find((chunk) => chunk.type === 'IHDR');
  assert.ok(header !== undefined, 'IHDR present');
  assert.equal(header.data.length, 13, 'IHDR is 13 bytes');
  const headerView = new DataView(header.data.buffer, header.data.byteOffset, 13);
  const width = headerView.getUint32(0);
  const height = headerView.getUint32(4);
  assert.equal(header.data[8], 8, 'bit depth 8');
  assert.equal(header.data[9], 2, 'colour type 2 (truecolour)');
  assert.equal(header.data[12], 0, 'no interlace');
  const raw = new Uint8Array(inflateSync(Buffer.concat(chunks.filter((chunk) => chunk.type === 'IDAT').map((chunk) => Buffer.from(chunk.data)))));
  const stride = width * 3;
  assert.equal(raw.length, (stride + 1) * height, 'inflated scanline bytes');
  const rgb = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * (stride + 1)], 0, `row ${y} uses filter type 0`);
    rgb.set(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), y * stride);
  }
  return { width, height, rgb };
}

const pixel = (image, x, y) => [...image.rgb.subarray((y * image.width + x) * 3, (y * image.width + x) * 3 + 3)];
const WHITE = [255, 255, 255];

/** Non-white pixels inside a rectangle. Used to ask "is there ink HERE?". */
const countInk = (image, x0, y0, x1, y1) => {
  let count = 0;
  for (let y = Math.max(0, y0); y < Math.min(y1, image.height); y++) {
    for (let x = Math.max(0, x0); x < Math.min(x1, image.width); x++) {
      const [r, g, b] = pixel(image, x, y);
      if (r !== 255 || g !== 255 || b !== 255) count++;
    }
  }
  return count;
};

/** Bounding box of every non-white pixel, or undefined for a blank raster. */
function inkBox(image) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const [r, g, b] = pixel(image, x, y);
      if (r === 255 && g === 255 && b === 255) continue;
      count++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return count === 0 ? undefined : { minX, minY, maxX, maxY, width: maxX - minX + 1, height: maxY - minY + 1, count };
}

const wrap = (body, width = 200, height = 100) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${body}</svg>`;
const render = (svg, options) => decodePng(renderSvgToPng(svg, options).data);

// ── suite ───────────────────────────────────────────────────────────────────

const tests = [];
const test = (name, run) => tests.push({ name, run });

test('the PNG container is what a decoder expects', () => {
  const result = renderSvgToPng('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#336699"/></svg>');
  assert.equal(result.width, 40);
  assert.equal(result.height, 20);
  const image = decodePng(result.data);
  assert.deepEqual(pixel(image, 0, 0), [0x33, 0x66, 0x99], 'the rect fills the canvas');
  assert.deepEqual(pixel(image, 39, 19), [0x33, 0x66, 0x99]);
  assert.deepEqual(result.unsupported, [], 'nothing in this document is unsupported');
});

test('a rect lands on the exact pixels asked for (known geometry)', () => {
  const svg = wrap('<rect x="10" y="20" width="20" height="10" fill="#ff0000"/>', 60, 50);
  const image = render(svg);
  assert.deepEqual(pixel(image, 10, 20), [255, 0, 0], 'top-left corner of the rect');
  assert.deepEqual(pixel(image, 29, 29), [255, 0, 0], 'bottom-right corner of the rect');
  assert.deepEqual(pixel(image, 9, 25), WHITE, 'one pixel left of the rect stays white');
  assert.deepEqual(pixel(image, 30, 25), WHITE, 'one pixel right of the rect stays white');
  assert.deepEqual(pixel(image, 15, 19), WHITE, 'one pixel above stays white');
  assert.deepEqual(pixel(image, 15, 30), WHITE, 'one pixel below stays white');
});

test('percentages resolve against the canvas, not to a literal 100', () => {
  const svg = wrap('<rect width="100%" height="100%" fill="#123456"/>', 64, 32);
  const image = render(svg);
  assert.deepEqual(pixel(image, 63, 31), [0x12, 0x34, 0x56], 'the full-canvas rect covers the far corner');
});

test('a filled circle is ink inside and white outside the radius', () => {
  const svg = wrap('<circle cx="50" cy="50" r="20" fill="#004400"/>', 100, 100);
  const image = render(svg);
  assert.deepEqual(pixel(image, 50, 50), [0, 0x44, 0], 'centre');
  assert.deepEqual(pixel(image, 68, 50), [0, 0x44, 0], 'just inside the right edge');
  assert.deepEqual(pixel(image, 75, 50), WHITE, 'well outside the radius');
  assert.deepEqual(pixel(image, 50, 25), WHITE, 'outside above');
  const box = inkBox(image);
  assert.ok(Math.abs(box.width - 40) <= 2, `ink width ${box.width} matches the 40 px diameter`);
  assert.ok(Math.abs(box.height - 40) <= 2, `ink height ${box.height} matches the 40 px diameter`);
});

test('a stroke is centred on the path and its dasharray leaves gaps', () => {
  const solid = render(wrap('<line x1="10" y1="50" x2="90" y2="50" stroke="#000000" stroke-width="6"/>', 100, 100));
  assert.deepEqual(pixel(solid, 50, 50), [0, 0, 0], 'the centre of the stroke');
  assert.deepEqual(pixel(solid, 50, 47), [0, 0, 0], 'half a width above the path is still ink');
  assert.deepEqual(pixel(solid, 50, 44), WHITE, 'two widths away is white');
  assert.deepEqual(pixel(solid, 5, 50), WHITE, 'the stroke starts at x=10 (butt cap)');
  const dashed = render(wrap('<line x1="10" y1="50" x2="90" y2="50" stroke="#000000" stroke-width="6" stroke-dasharray="10 10"/>', 100, 100));
  assert.deepEqual(pixel(dashed, 15, 50), [0, 0, 0], 'the first dash is drawn');
  assert.deepEqual(pixel(dashed, 25, 50), WHITE, 'the first gap is empty');
  assert.deepEqual(pixel(dashed, 35, 50), [0, 0, 0], 'the second dash is drawn');
});

test('fill-opacity blends towards the background instead of replacing it', () => {
  const svg = wrap('<rect width="100" height="100" fill="#ffffff"/><rect width="100" height="100" fill="#000000" fill-opacity="0.5"/>', 100, 100);
  const image = render(svg);
  const [r, g, b] = pixel(image, 50, 50);
  assert.ok(r >= 120 && r <= 136, `50% black over white lands near mid-grey, got ${r}`);
  assert.equal(r, g);
  assert.equal(g, b);
});

test('fill="none" paints nothing and an absent fill on a path paints nothing', () => {
  const image = render(wrap('<path d="M10 10L90 10L90 90Z" fill="none" stroke="#000000" stroke-width="2"/>', 100, 100));
  assert.deepEqual(pixel(image, 70, 40), WHITE, 'the interior of an unfilled triangle stays white');
  assert.deepEqual(pixel(image, 50, 10), [0, 0, 0], 'its edge is stroked');
  const openPath = render(wrap('<path d="M10 10L90 90" stroke="#000000"/>', 100, 100));
  assert.deepEqual(pixel(openPath, 10, 10), [0, 0, 0], 'a path with only a stroke still draws its line');
});

test('supersampling changes the edge quality, never the interior colour', () => {
  const svg = wrap('<circle cx="50" cy="50" r="30" fill="#c73a3a"/>', 100, 100);
  const one = render(svg, { supersample: 1 });
  const two = render(svg, { supersample: 2 });
  assert.deepEqual(pixel(one, 50, 50), [0xc7, 0x3a, 0x3a]);
  assert.deepEqual(pixel(two, 50, 50), [0xc7, 0x3a, 0x3a], 'the interior is identical');
  assert.equal(DEFAULT_SUPERSAMPLE, 2, 'the default stays 2 (4 samples per pixel)');
});

test('text honours font-size, text-anchor and dominant-baseline', () => {
  const start = render(wrap('<text x="10" y="50" font-size="20" fill="#000000" text-anchor="start">ABC</text>', 100, 100));
  const middle = render(wrap('<text x="50" y="50" font-size="20" fill="#000000" text-anchor="middle">ABC</text>', 100, 100));
  const end = render(wrap('<text x="90" y="50" font-size="20" fill="#000000" text-anchor="end">ABC</text>', 100, 100));
  const boxStart = inkBox(start);
  const boxMiddle = inkBox(middle);
  const boxEnd = inkBox(end);
  assert.ok(boxStart.minX >= 9 && boxStart.minX <= 12, `start anchor begins at x=10, got ${boxStart.minX}`);
  assert.ok(Math.abs((boxMiddle.minX + boxMiddle.maxX) / 2 - 50) <= 2, `middle anchor centres on x=50, got ${(boxMiddle.minX + boxMiddle.maxX) / 2}`);
  assert.ok(boxEnd.maxX <= 91 && boxEnd.maxX >= 88, `end anchor finishes at x=90, got ${boxEnd.maxX}`);
  // The baseline sits at y=50, so glyph ink occupies roughly one cap height above it.
  assert.ok(boxMiddle.maxY <= 51 && boxMiddle.maxY >= 48, `baseline at y=50, got ${boxMiddle.maxY}`);
  assert.ok(boxMiddle.height >= 12 && boxMiddle.height <= 16, `cap height ≈0.7 em of 20 px, got ${boxMiddle.height}`);
  const centred = inkBox(render(wrap('<text x="50" y="50" font-size="20" fill="#000000" text-anchor="middle" dominant-baseline="middle">ABC</text>', 100, 100)));
  assert.ok(Math.abs((centred.minY + centred.maxY) / 2 - 50) <= 2, `dominant-baseline=middle centres the ink on y=50, got ${(centred.minY + centred.maxY) / 2}`);
});

test('textLength squeezes the run into the requested width', () => {
  const natural = inkBox(render(wrap('<text x="10" y="50" font-size="20" fill="#000000" text-anchor="start">ACGTACGT</text>', 200, 100)));
  const squeezed = renderSvgToPng(wrap('<text x="10" y="50" font-size="20" fill="#000000" text-anchor="start" textLength="40" lengthAdjust="spacingAndGlyphs">ACGTACGT</text>', 200, 100));
  const box = inkBox(decodePng(squeezed.data));
  assert.ok(natural.width > 80, `the natural run is wide (${natural.width} px)`);
  assert.ok(Math.abs(box.width - 40) <= 3, `the squeezed run measures textLength (40), got ${box.width}`);
  assert.ok(box.minX >= 9 && box.minX <= 12, 'and still starts at the requested x');
});

test('rotate(-90) about a point turns a horizontal run vertical', () => {
  const image = render(wrap('<text x="20" y="50" font-size="16" fill="#000000" text-anchor="middle" transform="rotate(-90 20 50)">Kyte-Doolittle</text>', 100, 100));
  const box = inkBox(image);
  assert.ok(box.height > box.width * 2, `rotated ink is tall and narrow (${box.width}x${box.height})`);
  // Rotating -90° about (20,50) maps the baseline onto x=20 and the glyph ink
  // (which sits above the baseline) to its left.
  assert.ok(Math.abs(box.maxX - 20) <= 3, `the baseline lands on the rotation point x=20, got ${box.maxX}`);
  assert.ok(box.minX < box.maxX - 5, 'and the ink extends to the left of it');
});

test('the font covers every character the renderers emit', () => {
  const covered = new Set(FONT_CHARACTERS);
  for (const [name, svg] of sampleDocuments()) {
    const characters = new Set(svg.replace(/<[^>]*>/g, '').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'"));
    for (const character of characters) {
      if (character === '\n' || character === ' ') continue;
      assert.ok(covered.has(character), `${name}: the font has no glyph for ${JSON.stringify(character)} (U+${character.codePointAt(0).toString(16).toUpperCase()})`);
    }
  }
  for (const character of ['A', 'z', '0', '9', '·', '°', '±', '—', '–', '…', '≈', 'μ', 'α', '─']) {
    assert.ok(covered.has(character), `the font keeps ${character}`);
  }
});

test('every document the real renderers produce stays inside the supported subset', () => {
  for (const [name, svg] of sampleDocuments()) {
    const result = renderSvgToPng(svg);
    assert.deepEqual(result.unsupported, [], `${name}: unsupported constructs ${result.unsupported.join(', ')}`);
    assert.deepEqual(result.missing_glyphs, [], `${name}: missing glyphs ${result.missing_glyphs.join('')}`);
    const image = decodePng(result.data);
    const box = inkBox(image);
    assert.ok(box !== undefined && box.count > 500, `${name}: the raster has real content (${box?.count ?? 0} ink pixels)`);
    assert.equal(image.width, result.width);
    assert.equal(image.height, result.height);
  }
});

test('the v19 pictures put ink where the data is', () => {
  // The subset check above proves these documents RENDER. These assertions
  // prove they render the RIGHT THING, at the level a wrong scale or a
  // misplaced panel would break: sampling known rectangles and requiring ink
  // (or requiring none).

  // 1. The FASTQ report: six panels across three columns, and the quality-tail
  //    panel must have ink in the left column at the top of the grid.
  const report = v19FastqReport();
  const fastq = renderSvgToPng(renderFastqQcReport(report, { columns: 3 }));
  assert.equal(fastq.width, 16 * 2 + 3 * 470 + 2 * 16, 'three 470 px panels plus margins');
  const fastqImage = decodePng(fastq.data);
  assert.ok(countInk(fastqImage, 20, 100, 480, 300) > 500, 'the per-base quality panel has real content');
  assert.ok(countInk(fastqImage, 510, 100, 970, 300) > 500, 'the per-sequence quality panel too');
  assert.ok(countInk(fastqImage, 1000, 100, 1460, 300) > 500, 'and the per-base content panel');
  // Ink near the very top of the quality panel means the axis reaches Q40
  // rather than being squashed: sample the band just under the plot top.
  assert.ok(countInk(fastqImage, 60, 110, 460, 130) > 20, 'the quality axis spans the panel height');

  // 2. The tree: the leaf labels are at the right edge and the branches to
  //    their left, i.e. the phylogram runs left-to-right.
  const tree = renderSvgToPng(renderTreeSvg(v19Tree(), { layout: 'rectangular' }));
  const treeImage = decodePng(tree.data);
  assert.ok(countInk(treeImage, 40, 60, 300, treeImage.height - 40) > 200, 'the tree body is drawn');
  assert.ok(countInk(treeImage, 520, 60, treeImage.width - 20, treeImage.height - 40) > 200, 'and the branch tips with labels reach the right');
  // The fan layout must fill the panel too (a collapsed radius draws a dot).
  const fan = decodePng(renderSvgToPng(renderTreeSvg(v19Tree(), { layout: 'fan' })).data);
  let fanInk = 0;
  for (let y = 0; y < fan.height; y++) {
    for (let x = 0; x < fan.width; x++) {
      const [r, g, b] = pixel(fan, x, y);
      if (r !== 255 || g !== 255 || b !== 255) fanInk++;
    }
  }
  assert.ok(fanInk > 2000, `the fan layout draws a full tree, not a dot (${fanInk} ink pixels)`);

  // 3. The PCR gel: two lanes plus the ladder at the left, each with bands.
  const gel = decodePng(renderSvgToPng(pcrGel([
    { name: 'amp1', amplicons: [{ size: 100 }] },
    { name: 'amp2', amplicons: [{ size: 120 }, { size: 80 }] },
  ], { title: 'In-silico PCR' })).data);
  assert.ok(countInk(gel, 70, 60, 140, gel.height - 40) > 200, 'the ladder lane is drawn');
  assert.ok(countInk(gel, 140, 60, 210, gel.height - 40) > 50, 'the first sample lane has a band');
  assert.ok(countInk(gel, 210, 60, 280, gel.height - 40) > 100, 'and the second has two');

  // 4. Composition: the CpG island shading shades the left half of the GC
  //    panel (blue wash) while the AT tail half stays white at the top.
  const composition = decodePng(renderSvgToPng(renderCompositionSvg(v19CompositionReport(), { title: 'GC composition' })).data);
  const plotTop = 66 + 16 + 40 + 20;
  const leftWash = countInk(composition, 60, plotTop, 300, plotTop + 40);
  assert.ok(leftWash > 1000, `the island span is shaded across the left half (${leftWash} non-white pixels)`);
  // The GC curve reaches 100% in the island half and 0% in the AT half, so the
  // lower part of the right half is painted by the descending line.
  assert.ok(countInk(composition, 60, plotTop, 300, plotTop + 20) > countInk(composition, 400, plotTop, 620, plotTop + 20), 'the island half is drawn higher than the AT half');
});

test('a linear plasmid map is drawn at its own size (the track was clipped)', () => {
  // The renderer draws a 960x260 track; before v18 the root viewBox stayed
  // 840x840, so everything past x=840 — the 3' end of the ruler and the
  // backbone — was cut off. The picture is what surfaced the bug, so the
  // picture is what guards it.
  const svg = renderPlasmidMap({
    name: 'linear check',
    length: 2000,
    circular: false,
    features: [{ label: 'end', type: 'CDS', start: 1900, end: 2000, strand: 1 }],
    enzymes: [],
  });
  const result = renderSvgToPng(svg);
  assert.equal(result.width, 960, 'the raster is as wide as the linear track');
  assert.equal(result.height, 260, 'and as tall as the linear track');
  const image = decodePng(result.data);
  let rightBandInk = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 880; x < image.width; x++) {
      const [r, g, b] = pixel(image, x, y);
      if (r !== 255 || g !== 255 || b !== 255) rightBandInk++;
    }
  }
  assert.ok(rightBandInk > 0, 'the right-hand end of the track (x >= 880) is inside the picture');
  const circular = renderSvgToPng(renderPlasmidMap({ name: 'round', length: 2000, circular: true, features: [], enzymes: [] }));
  assert.equal(circular.width, 840, 'a circular map keeps its square canvas');
  assert.equal(circular.height, 840);
});

test('the rasterizer is deterministic', () => {
  const [name, svg] = sampleDocuments()[0];
  const first = renderSvgToPng(svg).data;
  const second = renderSvgToPng(svg).data;
  assert.deepEqual([...first], [...second], `${name} renders byte-identically twice`);
});

test('guard rails: what it cannot draw, it reports or refuses', () => {
  assert.throws(() => renderSvgToPng('not an svg'), /needs an SVG document/);
  assert.throws(() => renderSvgToPng('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>'), /declares neither width\/height nor a viewBox/);
  assert.throws(() => renderSvgToPng('<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 10 50 50"><rect width="1" height="1"/></svg>'), /viewBox origin/);
  const tooBig = Math.ceil(Math.sqrt(MAX_RASTER_PIXELS)) + 10;
  assert.throws(() => renderSvgToPng(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${tooBig} ${tooBig}"></svg>`), /cannot rasterize/);
  const unsupported = renderSvgToPng(wrap('<linearGradient id="g"></linearGradient><rect width="10" height="10" fill="#000000"/>', 20, 20));
  assert.ok(unsupported.unsupported.includes('<linearGradient>'), 'an unknown element is counted, not silently dropped');
  assert.equal(unsupported.unsupported.includes('<g>'), false, 'a document with no group does not report one');
  const group = renderSvgToPng(wrap('<g transform="translate(5 5)"><rect width="10" height="10" fill="#000000"/></g>', 20, 20));
  assert.ok(group.unsupported.includes('<g>'), 'a group transform is reported rather than mis-drawn');
  const missing = renderSvgToPng(wrap('<text x="5" y="15" font-size="12">質粒</text>', 40, 20));
  assert.deepEqual(missing.missing_glyphs, ['質', '粒'], 'CJK text is reported as missing glyphs, not drawn as garbage');
  assert.throws(() => encodePng({ width: 2, height: 2, rgb: new Uint8Array(4) }), /buffer is 4 bytes/);
  assert.throws(() => encodePng({ width: 0, height: 2, rgb: new Uint8Array(0) }), /invalid PNG size/);
  assert.deepEqual(parseColor('#abc'), [0xaa, 0xbb, 0xcc]);
  assert.deepEqual(parseColor('#336699'), [0x33, 0x66, 0x99]);
  assert.equal(parseColor('none'), undefined);
  assert.equal(parseColor('nonsense'), undefined);
  assert.deepEqual(parseColor('white'), [255, 255, 255]);
});

test('a <tspan> run lands on its own baseline (multi-line labels)', () => {
  // v20: a long leaf name used to be drawn as one run straight through its
  // neighbours. The fix is <tspan> lines, so this test measures the PIXELS of
  // that mechanism rather than trusting the markup: three explicit lines at
  // y = 20/40/60 must produce ink in three separate bands, and nothing in the
  // bands between them.
  const lines = ['first line', 'second line', 'third line'];
  const document = wrap(
    `<text x="10" y="20" font-size="12" fill="#000000">`
    + `<tspan x="10" y="20">${lines[0]}</tspan>`
    + `<tspan x="10" y="40">${lines[1]}</tspan>`
    + `<tspan x="10" y="60">${lines[2]}</tspan>`
    + '</text>',
    160,
    80,
  );
  const result = renderSvgToPng(document);
  assert.deepEqual(result.unsupported, [], 'a tspan run is inside the supported subset');
  assert.deepEqual(result.missing_glyphs, [], 'and needs no glyphs the font lacks');
  const image = decodePng(result.data);
  // Cap height is 0.7 em = 8.4 px at font-size 12, drawn upward from the
  // baseline: each line occupies roughly [y-9, y].
  assert.ok(countInk(image, 5, 11, 150, 21) > 50, 'the first line is inked at its own baseline');
  assert.ok(countInk(image, 5, 31, 150, 41) > 50, 'the second line is inked 20 px lower, not on top of the first');
  assert.ok(countInk(image, 5, 51, 150, 61) > 50, 'and the third too');
  // The mechanism is what matters: the band between line 1 and line 2 must be
  // empty, or the runs are collapsing onto one baseline (the v19 failure mode).
  assert.equal(countInk(image, 5, 24, 150, 30), 0, 'nothing is drawn between the lines');
});

test('a <tspan> dy offset stacks lines (and dx shifts them)', () => {
  const dy = renderSvgToPng(wrap(
    '<text x="10" y="20" font-size="12" fill="#000000">'
    + '<tspan x="10">one</tspan><tspan x="10" dy="14">two</tspan><tspan x="10" dy="14">three</tspan>'
    + '</text>',
    160, 90,
  ));
  assert.deepEqual(dy.unsupported, [], 'the relative form stays inside the subset');
  const image = decodePng(dy.data);
  // Baselines are 20, 34, 48. Glyphs occupy [baseline-8.4, baseline+2.4] at
  // font-size 12 (ascenders reach the cap line, descenders dip ~0.2 em).
  assert.ok(countInk(image, 5, 11, 100, 21) > 20, 'the first run sits on the element baseline');
  assert.ok(countInk(image, 5, 25, 100, 47) > 20, 'each dy step moves the next run down');
  // The proof that dy moved anything: the two bands between the baselines are
  // empty. Measure rows that are inside neither glyph band.
  assert.equal(countInk(image, 5, 23, 100, 26), 0, 'the first dy step left a blank band, so the run moved instead of overprinting');
  assert.equal(countInk(image, 5, 37, 100, 39), 0, 'and so did the second');

  // An empty self-closing tspan carrying only a dy still advances the cursor:
  // that is how a caller emits a blank line without emitting a blank run.
  const gapped = renderSvgToPng(wrap(
    '<text x="10" y="20" font-size="12" fill="#000000"><tspan x="10">top</tspan><tspan x="10" dy="14"/><tspan x="10" dy="14">bottom</tspan></text>',
    160, 90,
  ));
  const gapImage = decodePng(gapped.data);
  assert.ok(countInk(gapImage, 5, 11, 100, 21) > 0, 'the first run is drawn');
  assert.ok(countInk(gapImage, 5, 39, 100, 49) > 0, 'the run after a blank tspan lands two steps down');
  assert.equal(countInk(gapImage, 5, 23, 100, 38), 0, 'the blank line stays blank');
});

test('a tspan form this subset cannot place is reported, never mis-drawn', () => {
  // Approximating these would put glyphs somewhere plausible and wrong, which is
  // exactly the silent-failure mode this module exists to avoid.
  const transformed = renderSvgToPng(wrap(
    '<text x="10" y="20" font-size="12" fill="#000000"><tspan x="10" transform="rotate(30)">tilted</tspan></text>',
    80, 40,
  ));
  assert.ok(transformed.unsupported.includes('transform on <tspan>'), `a tspan transform is reported (${transformed.unsupported.join(', ')})`);
});

test('the wrapped tree labels really do not overlap their neighbours', () => {
  // The v19 symptom was a long leaf name running into the row above. Render a
  // tree of long names and assert the label column holds SEPARATE ink bands,
  // one per leaf, with clear space between them.
  const longLeaf = (name) => ({ name, children: [], length: 0.01, support: undefined });
  const names = [
    'Escherichia_coli_K12_MG1655_chromosome_isolate_one',
    'Escherichia_coli_K12_MG1655_chromosome_isolate_two',
    'Escherichia_coli_K12_MG1655_chromosome_isolate_three',
    'Escherichia_coli_K12_MG1655_chromosome_isolate_four',
  ];
  const tree = {
    name: '', length: 0, support: undefined,
    children: [
      { name: '', length: 0.01, support: 88, children: [longLeaf(names[0]), longLeaf(names[1])] },
      { name: '', length: 0.02, support: 41, children: [longLeaf(names[2]), longLeaf(names[3])] },
    ],
  };
  const svg = renderTreeSvg(tree, { layout: 'rectangular' });
  const result = renderSvgToPng(svg);
  assert.deepEqual(result.unsupported, [], 'the wrapped tree stays inside the supported subset');
  assert.deepEqual(result.missing_glyphs, []);
  const image = decodePng(result.data);
  // Find the label column from the DOCUMENT rather than guessing: the first
  // wrapped run's x is exactly where the labels begin, and every branch tip ends
  // before it. Scanning to the left of that would count branch tips, support
  // values and the title as "label" rows.
  const firstRun = /<tspan x="([\d.]+)"/.exec(svg);
  assert.ok(firstRun !== null, 'the wrapped tree emits tspan runs');
  const labelLeft = Math.ceil(Number.parseFloat(firstRun[1]));
  // A text line puts dozens of dark pixels on a row; the panel border and the
  // tail of the title are sparse there. The density threshold is what separates
  // "a label line is here" from "something merely passes through".
  const dense = [];
  for (let y = 0; y < image.height; y++) dense.push(countInk(image, labelLeft, y, image.width, y + 1) > 20);
  const bands = [];
  for (let y = 0; y < dense.length; y++) {
    if (dense[y] && !dense[y - 1]) bands.push(y);
  }
  // Every leaf name here wraps to TWO lines, so the label column holds one band
  // per LINE (8), not per leaf. Assert that the wrapping actually happened,
  // rather than pinning the exact count.
  assert.ok(bands.length >= names.length * 2, `each long name wraps to at least two lines (found ${bands.length} bands: ${bands.join(', ')})`);
  // THE POINT OF THE TEST: count blank gaps between the first and last label
  // band. Four leaves occupy four vertical blocks, so there must be at least
  // three clear gaps between them. When the v19 bug was present the labels were
  // drawn as single long runs that ran into each other and this count collapsed
  // to zero or one — which is precisely the overlap being guarded against.
  let gaps = 0;
  let inGap = false;
  for (let y = bands[0]; y <= bands.at(-1); y++) {
    if (!dense[y] && !inGap) {
      gaps++;
      inGap = true;
    } else if (dense[y]) {
      inGap = false;
    }
  }
  assert.ok(gaps >= names.length - 1, `blank gaps separate the ${names.length} label blocks (found ${gaps}, need >= ${names.length - 1})`);
  const tail = bands.at(-1);
  assert.ok([...dense.slice(tail)].some((value) => !value), 'the last line is followed by blank rows, not clipped at the canvas edge');
});

test('the radial tree layouts wrap their labels and keep every one inside the panel', () => {
  // v19/v20 wrapped the RECTANGULAR layout's long leaf names and left the radial
  // ones as single unwrapped runs. On a circular or fan tree those runs are
  // rotated onto their own radius, so a long name starts at the tip and leaves
  // the panel — nothing clipped it, the ink simply landed outside, and the
  // drawing said nothing about it.
  //
  // The radial layouts now wrap the label to a fixed width, place it along the
  // leaf's radius, and shrink the font until the rotated block's four corners
  // are inside the plot rectangle. This test measures the RESULT rather than the
  // mechanism: rotated multi-line runs, no ink against the frame, and a wrapped
  // block in every direction.
  const longLeaf = (name) => ({ name, children: [], length: 0.01, support: undefined });
  const names = [
    'Escherichia_coli_K12_MG1655_chromosome_isolate_one',
    'Salmonella_enterica_subsp_enterica_serovar_Typhimurium_str_LT2',
    'Klebsiella_pneumoniae_subsp_pneumoniae_strain_HS11286_chromosome',
    'Pseudomonas_aeruginosa_PAO1_complete_genome_sequence',
    'Bacillus_subtilis_subsp_subtilis_str_168_complete_genome',
    'Staphylococcus_aureus_subsp_aureus_N315_chromosome',
    'Lactococcus_lactis_subsp_lactis_IL1403_complete_genome',
    'Mycobacterium_tuberculosis_H37Rv_complete_genome_sequence',
    'Vibrio_cholerae_O1_biovar_El_Tor_str_N16961_chromosome_I',
    'Yersinia_pestis_CO92_biovar_Orientalis_complete_genome',
    'Helicobacter_pylori_26695_complete_genome_sequence',
    'Campylobacter_jejuni_subsp_jejuni_NCTC_11168_genome',
  ];
  // TWELVE leaves, and the count is the point. With eight 50-character names —
  // 45° apart — the first font size tried already fits, so the test passed with
  // the font-shrinking loop disabled; that was tried, and this fixture is the
  // repair. At twelve (30° apart) the shrink is what makes the rotated corners
  // fit, so removing the loop now fails the assertions below.
  const pairs = [];
  for (let i = 0; i < names.length; i += 2) {
    pairs.push({ name: '', length: 0.005 + i * 0.001, support: 60 + i, children: [longLeaf(names[i]), longLeaf(names[i + 1])] });
  }
  const tree = { name: '', length: 0, support: undefined, children: pairs };
  for (const layout of ['circular', 'fan']) {
    const svg = renderTreeSvg(tree, { layout });
    const result = renderSvgToPng(svg);
    assert.deepEqual(result.unsupported, [], `${layout}: the radial tree stays inside the supported subset`);
    assert.deepEqual(result.missing_glyphs, [], `${layout}: and needs no glyphs the font lacks`);
    const image = decodePng(result.data);
    // 1. The labels really are wrapped multi-line runs, and each is rotated onto
    //    its own radius. A label pointing exactly right needs no transform — a
    //    zero rotation is a no-op and the helper omits it — so the assertion is
    //    that every label is EITHER rotated or axis-aligned, and that not all of
    //    them are the latter (the fixture has leaves pointing up, down and left,
    //    which a horizontal run cannot serve).
    const labels = [...svg.matchAll(/<text([^>]*)>((?:<tspan[^>]*>[^<]*<\/tspan>)+)<\/text>/g)];
    assert.equal(labels.length, names.length, `${layout}: one label per leaf`);
    let rotated = 0;
    for (const [, attributes, body] of labels) {
      const spans = (body.match(/<tspan /g) ?? []).length;
      assert.ok(spans >= 2, `${layout}: a 50-character leaf name wraps onto multiple <tspan> lines (got ${spans})`);
      if (/transform="rotate\(/.test(attributes)) rotated += 1;
      // The lines must be stacked in the ROTATED frame, i.e. all at the same x.
      const xs = [...body.matchAll(/<tspan x="([\d.]+)"/g)].map((m) => m[1]);
      assert.equal(new Set(xs).size, 1, `${layout}: every line of the block shares one baseline x`);
    }
    assert.ok(rotated >= names.length - 1, `${layout}: the off-axis labels are rotated onto their radii (rotated ${rotated})`);
    // The block is anchored so it reads OUTWARD: 'end' for the left-pointing
    // label, 'start' for the right-pointing one, 'middle' near vertical. Both
    // 'end' and 'middle' are non-default, so this also proves the anchor reaches
    // the document rather than being dropped on the way.
    const anchors = [...svg.matchAll(/<text[^>]*text-anchor="(\w+)"[^>]*>/g)].map((m) => m[1]);
    for (const anchor of anchors) {
      assert.ok(['start', 'middle', 'end'].includes(anchor), `${layout}: an emitted anchor is one the rasterizer places (${anchor})`);
    }
    assert.ok(anchors.includes('end') && anchors.includes('middle'), `${layout}: the left and vertical labels carry their anchors (${anchors.join(', ')})`);
    // And the request is honoured when it fits: this is the "no unnecessary
    // shrinking" side of the contract, so a caller asking for a readable size
    // does not silently get a smaller one. (The shrink loop itself is a safety
    // net for requests that cannot fit; what the assertions above pin is the
    // OUTCOME — every rotated block inside the plot rectangle — which is the
    // property that has to hold either way.)
    const bigger = renderTreeSvg(tree, { layout, leafFontSize: 15 });
    const biggerSizes = [...bigger.matchAll(/<text[^>]*font-size="([\d.]+)"[^>]*>(?=<tspan)/g)].map((m) => Number.parseFloat(m[1]));
    assert.ok(biggerSizes.length > 0, `${layout}: the larger-font tree still draws labels`);
    assert.ok(
      Math.min(...biggerSizes) >= 11,
      `${layout}: a bigger requested size is not silently shrunk below the default (smallest drawn ${Math.min(...biggerSizes)})`,
    );
    // 2. No LABEL ink against the panel frame. The frame is drawn at x=12 and
    //    x=width-12 with a 1 px stroke, so the 9 px band inside it is where a run
    //    that overran the plot rectangle would land. The whole perimeter is
    //    checked, because the labels point in four directions.
    //
    //    The panel's own chrome — title, border, the note line — lives in that
    //    band too, so this compares against the SAME tree drawn with one-letter
    //    leaf names: same panel, same branches, no wrapped labels. A pixel that
    //    is inked in both documents is chrome, not a label.
    const chromeTree = JSON.parse(JSON.stringify(tree, (key, value) => (key === 'name' && typeof value === 'string' && value.length > 4 ? 'x' : value)));
    const chrome = decodePng(renderSvgToPng(renderTreeSvg(chromeTree, { layout })).data);
    const band = [];
    for (let y = 13; y < 22; y++) for (let x = 13; x < image.width - 13; x++) band.push([x, y]);
    for (let y = image.height - 22; y < image.height - 13; y++) for (let x = 13; x < image.width - 13; x++) band.push([x, y]);
    for (let x = 13; x < 22; x++) for (let y = 13; y < image.height - 13; y++) band.push([x, y]);
    for (let x = image.width - 22; x < image.width - 13; x++) for (let y = 13; y < image.height - 13; y++) band.push([x, y]);
    const leaked = band.filter(([x, y]) => countInk(image, x, y, x + 1, y + 1) > 0 && countInk(chrome, x, y, x + 1, y + 1) === 0);
    assert.equal(
      leaked.length,
      0,
      `${layout}: no label ink inside the frame band (${leaked.length} px, first at ${JSON.stringify(leaked[0])})`,
    );
  }
});

test('the rasterizer stays out of the browser half', async () => {
  // It imports a Node built-in (zlib), so pulling it into the client bundle
  // would break the panel in a browser.
  //
  // This assertion is STRUCTURAL on purpose. It used to be
  // `bundle.includes('svgpng')`, and that substring search was a false-positive
  // machine: the rasterizer's filename appearing in a COMMENT in any bundled
  // module tripped it (which really happened — see `docs/roadmap.md` 3.5, and
  // the wording rule in `svgio.mjs` / `font-metrics.mjs` that it forced).
  // Registrations are what matter, so the artifact is read back through its own
  // loader table and the question asked of the module graph is "is the
  // rasterizer in it", answered by the same code the bundler uses.
  const { moduleIdsFromArtifact, createGenerator } = await import(
    pathToFileURL(join(packageRoot, 'build', 'client-bundle-core.mjs')).href
  );
  const generator = await createGenerator({
    entry: join(packageRoot, 'build', 'client-entry.mjs'),
    baseDir: packageRoot,
  });
  const rasterizer = generator.idOf(join(packageRoot, 'svgpng.mjs'));
  assert.equal(rasterizer, 'svgpng.mjs', 'the rasterizer has the id this check looks for');

  // 1. The artifact does not register it, and registers nothing else unexpected.
  const artifact = join(packageRoot, 'lib', 'client.js');
  const registered = moduleIdsFromArtifact(readFileSync(artifact, 'utf8'));
  assert.ok(registered.size > 0, 'the artifact registers modules (a parse that found none would pass vacuously)');
  assert.ok(!registered.has(rasterizer), `the client artifact does not bundle ${rasterizer}`);
  assert.ok(
    registered.has('svgio.mjs') && registered.has('font-metrics.mjs'),
    'and it DOES bundle the two modules that share the drawing path with it',
  );
  for (const id of registered) {
    assert.ok(generator.ids.includes(id), `the artifact registers only modules the bundler declares (${id} is not declared)`);
  }

  // 2. The module GRAPH does not reach it either, and the graph does reach the
  //    modules that live beside it. Both directions matter: a graph that
  //    contained nothing would satisfy direction one for the wrong reason.
  assert.ok(!generator.ids.includes(rasterizer), `the browser module graph does not reach ${rasterizer}`);
  for (const id of ['svgio.mjs', 'font-metrics.mjs', 'logo.mjs', 'plasmid.mjs']) {
    assert.ok(generator.ids.includes(id), `the browser module graph does reach ${id}`);
  }

  // 3. The mechanism that keeps it out still fires. Without this, an edit that
  //    quietly disabled the guard would leave every assertion above green,
  //    because they only observe the CURRENT graph.
  const probeDir = mkdtempSync(join(tmpdir(), 'molbio-nodefree-'));
  try {
    writeFileSync(join(probeDir, 'probe.mjs'), "import { deflateSync } from 'node:zlib';\nexport const x = deflateSync;\n");
    await assert.rejects(
      () => createGenerator({ entry: join(probeDir, 'probe.mjs'), baseDir: probeDir }),
      /must stay Node-free/,
      'a module importing a Node built-in is refused by the bundler',
    );
  } finally {
    rmSync(probeDir, { recursive: true, force: true });
  }
});

// ── samples: one document per plot type, exactly what a tool would write ─────

function sampleDocuments() {
  const sequence = 'ATGGCTAGCTTAACCGGATCCGAATTCGATATCGGTACCTCTAGAGTCGACCTGCAGGCATGCAAGCTTGGCA';
  const features = [
    { label: 'lac promoter', type: 'promoter', start: 1, end: 20, strand: 1 },
    { label: 'AmpR', type: 'CDS', start: 25, end: 58, strand: -1 },
    { label: 'ori', type: 'rep_origin', start: 60, end: 78, strand: 1 },
  ];
  const wheel = helicalWheel('MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAQFEVVHSLAKWKR');
  const hydropathy = hydropathyProfile('MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQAPILSRVGDGTQDNLSGAEKAVQVKVKALPDAQFEVVHSLAKWKR');
  return [
    ['plasmid circular', renderPlasmidMap({ name: 'pUC118', length: sequence.length, circular: true, features, enzymes: [{ name: 'EcoRI', cut_offsets: [22] }], sequence, gc_skew: true })],
    ['plasmid linear', renderPlasmidMap({ name: 'pUC118 linear', length: sequence.length, circular: false, features, enzymes: [{ name: 'EcoRI', cut_offsets: [22] }] })],
    ['virtual gel', renderGel({ title: 'Colony PCR screen', lanes: [{ label: '1', fragments: [3000, 1000, 500] }, { label: '2', fragments: [3000, 1500] }], ladder: '1kb' })],
    ['sequence logo', renderSequenceLogo(columnComposition(['ACGTACGTAC', 'ACGTTCGTAC', 'ACGTACGTGC', 'ACGAACGTAC', 'ACGTACGTAC']), { title: 'Conserved motif', score_type: 'bits' })],
    ['helical wheel', renderHelicalWheel(wheel, { title: 'Amphipathic helix' })],
    ['hydropathy plot', renderHydropathyPlot(hydropathy, { title: 'Kyte-Doolittle hydropathy' })],
    ['signal peptide profile', renderSignalPeptideProfile(signalPeptideAnalysis('MALWMRLLPLLALLALWGPDPAAAFVNQHLCGSHLVEALY'), { title: 'Signal peptide score' })],
    ['bar chart', renderBarChart({ title: 'Relative expression', x_label: 'condition', y_label: 'fold change', labels: ['control', 'treated', 'rescue'], values: [1, 8.4, 2.1], errors: [0.2, 1.1, 0.4] })],
    ['scatter chart', renderScatterChart({ title: 'Standard curve', x_label: 'log10 quantity', y_label: 'Ct', x: [0, 1, 2, 3, 4], y: [32.1, 28.9, 25.2, 21.6, 18.1], fit: linearFit([0, 1, 2, 3, 4], [32.1, 28.9, 25.2, 21.6, 18.1]) })],
    // v19 pictures: the six-panel FASTQ report, the phylogenetic tree (all
    // three layouts use the same primitives, so one is enough here), the
    // in-silico PCR gel and the three-panel GC/CpG composition figure.
    ['fastq qc report', renderFastqQcReport(v19FastqReport(), { columns: 3 })],
    ['phylogenetic tree', renderTreeSvg(v19Tree(), { layout: 'rectangular', subtitle: 'NJ, Kimura 2P, 20 replicates' })],
    ['pcr gel', pcrGel([
      { name: 'amp1', amplicons: [{ size: 100 }] },
      { name: 'amp2', amplicons: [{ size: 120 }, { size: 80 }] },
    ], { title: 'In-silico PCR' })],
    ['gc composition', renderCompositionSvg(v19CompositionReport(), { title: 'GC composition' })],
  ];
}

/** A small but complete FASTQ report for the rasterizer sample. */
function v19FastqReport() {
  const reads = Array.from({ length: 24 }, (_, index) => {
    const sequence = index === 0
      ? 'ACGTACGTACGTAGATCGGAAGAG'
      : 'ACGTACGTACGTACGTACGTACGT'.slice(0, 20 + (index % 4));
    return {
      id: `r${index}`,
      sequence,
      quality: [...sequence].map((_, position) => String.fromCharCode(33 + Math.max(3, 38 - Math.floor(position / 4) - (index % 4)))).join(''),
    };
  });
  return fastqQcReport(reads, { max_plot_bases: 24 });
}

/** A six-taxon tree with support values, for the rasterizer sample. */
function v19Tree() {
  const leaf = (name, length) => ({ name, children: [], length, support: undefined });
  return {
    name: '',
    length: 0,
    support: undefined,
    children: [
      {
        name: '',
        length: 0.01,
        support: 88,
        children: [leaf('sample A', 0.002), leaf('sample B', 0.004)],
      },
      {
        name: '',
        length: 0.02,
        support: 41,
        children: [
          leaf('sample C', 0.03),
          {
            name: '',
            length: 0.01,
            support: 74,
            children: [leaf('sample D', 0.02), leaf('sample E', 0.025)],
          },
        ],
      },
    ],
  };
}

/** A composition report with one island and a real skew profile. */
function v19CompositionReport() {
  return gcComposition(`${'CG'.repeat(125)}${'AT'.repeat(75)}${'GGGC'.repeat(50)}`, { window: 100, step: 50 });
}

// ── optional dev modes (font eyeball check and per-type previews) ───────────

function glyphSheetSvg() {
  const printable = [];
  for (let code = 33; code <= 126; code++) printable.push(String.fromCharCode(code));
  const lines = [];
  const rows = [];
  for (let i = 0; i < printable.length; i += 26) rows.push(printable.slice(i, i + 26).join(''));
  rows.push('0 O o 1 l I 5 S 8 B 9 g');
  rows.push(FONT_CHARACTERS.filter((character) => character.codePointAt(0) > 126).join(' '));
  rows.push('0123456789 .,:;+-*/=<>()[]{}|~!?#$%&@^_`\'"');
  rows.forEach((row, index) => {
    lines.push(`<text x="10" y="${32 + index * 26}" font-size="20" fill="#111111">${row.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</text>`);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 ${40 + rows.length * 26}"><rect width="100%" height="100%" fill="#ffffff"/>${lines.join('')}</svg>`;
}

const argv = process.argv.slice(2);
const flag = (name) => {
  const index = argv.indexOf(name);
  return index === -1 ? undefined : argv[index + 1];
};

if (flag('--sheet') !== undefined) {
  const out = resolve(flag('--sheet'));
  mkdirSync(dirname(out), { recursive: true });
  const result = renderSvgToPng(glyphSheetSvg(), { supersample: 2 });
  writeFileSync(out, result.data);
  console.log(`glyph sheet written to ${out} (${result.width}x${result.height}) — read it back with read_image and check every glyph`);
} else if (flag('--preview') !== undefined) {
  const out = resolve(flag('--preview'));
  mkdirSync(out, { recursive: true });
  for (const [name, svg] of sampleDocuments()) {
    const result = renderSvgToPng(svg);
    const file = join(out, `${name.replaceAll(' ', '-')}.png`);
    writeFileSync(file, result.data);
    console.log(`${file} (${result.width}x${result.height}, ${result.data.length} bytes)`);
  }
} else {
  let failed = 0;
  for (const { name, run } of tests) {
    try {
      await run();
      console.log(`  ok   ${name}`);
    } catch (error) {
      failed++;
      console.error(`  FAIL ${name}`);
      console.error(`       ${String(error?.message ?? error).split('\n')[0]}`);
    }
  }
  console.log('');
  if (failed > 0) {
    console.error(`svgpng checks FAILED: ${failed}/${tests.length} — the picture the model would see is wrong`);
    process.exit(1);
  }
  console.log(`svgpng checks passed: ${tests.length} — the rasterizer draws real, decodable pixels`);
}
