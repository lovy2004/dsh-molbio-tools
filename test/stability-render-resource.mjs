/**
 * dsh-molbio-tools/test/stability-render-resource.mjs
 *
 * Regression checks for the render-resource part of the stability audit
 * (M17 and the Low view.mjs spawn-failure item):
 *
 * - the rasterizer must budget for the SUPERSAMPLED canvas before allocating
 *   it, lowering the supersample factor rather than allocating 4x the canvas;
 * - line/volcano charts must not emit one <circle> per point for huge tables,
 *   and must report the sampling in their stats; small charts stay untouched;
 * - a failed desktop opener (spawn error, non-zero exit, injected failure) must
 *   return false so `auto_viewed` cannot be reported as true.
 *
 * The inputs are sized to finish quickly and cheaply: the 1700-column logo is
 * checked through the pure budget resolver + its SVG geometry, and the
 * end-to-end downgrade uses a 4.2Mpx document instead of rasterizing the
 * 15.4Mpx logo (this test must not itself allocate hundreds of MB).
 *
 * Usage: node test/stability-render-resource.mjs
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import {
  DEFAULT_SUPERSAMPLE,
  MAX_RASTER_PIXELS,
  MAX_RASTER_SAMPLES,
  renderSvgToPng,
  resolveRasterSupersample,
} from '../svgpng.mjs';
import { MAX_DRAWN_MARKERS, renderLineChart, renderVolcanoPlot } from '../charts.mjs';
import { columnComposition, renderSequenceLogo } from '../logo.mjs';
import { openDefaultViewer } from '../view.mjs';

let passed = 0;
async function ok(name, run) {
  await run();
  passed++;
  console.log(`  ok   ${name}`);
}

const countCircles = (svg) => (svg.match(/<circle\b/g) ?? []).length;

console.log('render resource stability checks');

await ok('M17: the raster budget counts supersampled samples, not only output pixels', () => {
  // Real 1700-column logo geometry: width = 74 + 1700*26 + 28, height = 82+220+46.
  const logoWidth = 44302;
  const logoHeight = 348;
  assert.ok(logoWidth * logoHeight <= MAX_RASTER_PIXELS, 'the logo is inside the output-pixel limit');
  assert.ok(logoWidth * logoHeight * 4 > MAX_RASTER_SAMPLES, 'at 2x it would allocate 61.7M samples, 4x the budget');
  assert.equal(resolveRasterSupersample(logoWidth, logoHeight, DEFAULT_SUPERSAMPLE), 1, 'the logo degrades to 1x');
  assert.equal(resolveRasterSupersample(2000, 1500, 4), 2, 'a large explicit 4x request is lowered until it fits');
  assert.equal(resolveRasterSupersample(720, 440, DEFAULT_SUPERSAMPLE), 2, 'ordinary charts keep the default');
  assert.equal(resolveRasterSupersample(720, 440, 99), 4, 'requested factors are still clamped to 4');
  assert.equal(resolveRasterSupersample(720, 440, 0), 1, 'requested factors are still clamped to 1');
  for (const [width, height] of [[44302, 348], [2100, 2000], [4000, 4000], [4000, 4001], [1280, 720]]) {
    if (width * height > MAX_RASTER_PIXELS) continue;
    const factor = resolveRasterSupersample(width, height, DEFAULT_SUPERSAMPLE);
    assert.ok(width * height * factor * factor <= MAX_RASTER_SAMPLES, `${width}x${height} at ${factor}x fits ${MAX_RASTER_SAMPLES} samples`);
  }
});

await ok('M17: a 4.2Mpx raster degrades to 1x end to end before allocating the 2x canvas', () => {
  const width = 2100;
  const height = 2000;
  assert.ok(width * height <= MAX_RASTER_PIXELS);
  assert.ok(width * height * 4 > MAX_RASTER_SAMPLES, 'the default 2x would exceed the sample budget');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<rect width="${width}" height="${height}" fill="#ffffff"/>`
    + '<rect x="10" y="10" width="20" height="20" fill="#ff0000"/></svg>';
  const result = renderSvgToPng(svg);
  assert.equal(result.width, width);
  assert.equal(result.height, height);
  assert.equal(result.supersample, 1, 'the returned factor is the one actually used');
  assert.ok(width * height * result.supersample ** 2 <= MAX_RASTER_SAMPLES);
  assert.deepEqual([...result.data.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], 'a real PNG is still produced');
  // A normal chart still uses the default 2x and reports it.
  const small = renderSvgToPng('<svg xmlns="http://www.w3.org/2000/svg" width="720" height="440" viewBox="0 0 720 440"><rect width="720" height="440" fill="#ffffff"/></svg>');
  assert.equal(small.supersample, DEFAULT_SUPERSAMPLE);
});

await ok('M17: a 1700-column logo is constructible and its raster budget is 1x', () => {
  const columns = 1700;
  const rows = [0, 1, 2, 3].map((offset) => Array.from({ length: columns }, (_, c) => 'ACGT'[(c + offset) % 4]).join(''));
  const logo = renderSequenceLogo(columnComposition(rows), { title: 'wide logo' });
  const width = Number(/width="(\d+)"/.exec(logo)[1]);
  const height = Number(/height="(\d+)"/.exec(logo)[1]);
  assert.equal(width, 44302);
  assert.equal(height, 348);
  const factor = resolveRasterSupersample(width, height, DEFAULT_SUPERSAMPLE);
  assert.equal(factor, 1, 'the 1700-column logo no longer asks for a 185 MB canvas');
  assert.ok(width * height * factor * factor <= MAX_RASTER_SAMPLES);
});

await ok('M17: a 200,000-point line chart samples markers and says so', () => {
  const n = 200000;
  const x = new Array(n);
  const y = new Array(n);
  for (let index = 0; index < n; index++) {
    x[index] = index;
    y[index] = Math.sin(index / 2500);
  }
  const chart = renderLineChart({ title: 'large', series: [{ label: 'big', x, y }] });
  assert.ok(chart.svg.startsWith('<svg'));
  assert.ok(chart.svg.endsWith('</svg>'));
  assert.equal(chart.stats.point_count, n);
  assert.equal(chart.marks, n, 'marks still counts data points, not drawn dots');
  const circles = countCircles(chart.svg);
  assert.ok(circles > 0, 'an evenly spread sample of markers is still drawn');
  assert.ok(circles <= MAX_DRAWN_MARKERS, `at most ${MAX_DRAWN_MARKERS} markers, got ${circles}`);
  assert.equal(chart.stats.markers_drawn, circles);
  assert.match(chart.stats.marker_note, /markers sampled/);
  assert.ok(chart.svg.length < 8_000_000, `the markers no longer add 14 MB of circles (got ${chart.svg.length} chars)`);
  // The line still joins every point: the data polyline has one coordinate per row.
  const line = /<polyline points="([^"]*)"/.exec(chart.svg);
  assert.ok(line !== null, 'the line is drawn');
  assert.equal(line[1].split(' ').length, n, 'the polyline still joins all 200,000 points');
  // Explicitly disabling markers stays supported and adds no note.
  const hidden = renderLineChart({ title: 'large', series: [{ label: 'big', x, y }], markers: false });
  assert.equal(countCircles(hidden.svg), 0);
  assert.equal('marker_note' in hidden.stats, false);
});

await ok('M17: a small line chart keeps every marker and gains no stats keys', () => {
  const chart = renderLineChart({ title: 'small', series: [{ label: 'wt', x: [0, 1, 2, 3, 4], y: [0.1, 0.4, 0.2, 0.8, 0.6] }] });
  assert.equal(countCircles(chart.svg), 5, 'one marker per point');
  assert.equal('marker_note' in chart.stats, false);
  assert.equal('markers_drawn' in chart.stats, false);
});

await ok('M17: a dense volcano samples dots but keeps all statistics and top labels', () => {
  const count = MAX_DRAWN_MARKERS * 3;
  const points = new Array(count);
  for (let index = 0; index < count; index++) {
    points[index] = {
      log2fc: (index % 2 === 0 ? -1 : 1) * (1 + (index % 97) / 10),
      p: ((index % 100) + 1) / 1000,
      label: index === 0 ? 'top' : '',
    };
  }
  const chart = renderVolcanoPlot({ title: 'dense', points, label_top: 1 });
  const circles = countCircles(chart.svg);
  assert.ok(circles > 0 && circles <= MAX_DRAWN_MARKERS, `sampled to at most ${MAX_DRAWN_MARKERS} dots, got ${circles}`);
  assert.equal(chart.stats.points_drawn, circles);
  assert.match(chart.stats.point_note, /points sampled/);
  const significant = points.filter((point) => Math.abs(point.log2fc) >= 1 && point.p <= 0.05).length;
  assert.equal(chart.stats.count, count, 'all points are still counted');
  assert.equal(chart.stats.significant_count, significant, 'significance is computed from the full table');
  assert.ok(chart.stats.labelled.includes('top'));
  assert.ok(chart.svg.includes('>top</text>'), 'the labelled top hit keeps its dot and label');
  const small = renderVolcanoPlot({ points: [{ log2fc: 2, p: 0.01 }, { log2fc: -3, p: 0.2 }, { log2fc: 0.2, p: 0.5 }] });
  assert.equal(countCircles(small.svg), 3, 'small volcano charts are unchanged');
  assert.equal('point_note' in small.stats, false);
  assert.equal('points_drawn' in small.stats, false);
});

await ok('Low(view): a spawn error is a failed hand-off, not auto_viewed success', async () => {
  const errorSpawn = () => {
    const child = new EventEmitter();
    child.unref = () => {};
    queueMicrotask(() => child.emit('error', Object.assign(new Error('spawn powershell.exe ENOENT'), { code: 'ENOENT' })));
    return child;
  };
  assert.equal(
    await openDefaultViewer('C:/tmp/map.svg', { platform: 'win32', env: {}, spawn: errorSpawn }),
    false,
    'the old code resolved the spawn error to undefined and still returned true',
  );
  const spawnOk = () => {
    const child = new EventEmitter();
    child.unref = () => {};
    queueMicrotask(() => child.emit('spawn'));
    return child;
  };
  assert.equal(await openDefaultViewer('C:/tmp/map.svg', { platform: 'win32', env: {}, spawn: spawnOk }), true, 'a successful spawn still reports true');
});

await ok('Low(view): injected opener failures return false, and success still returns true', async () => {
  const calls = [];
  const failingRun = (cmd) => {
    calls.push(cmd);
    return false;
  };
  assert.equal(
    await openDefaultViewer('/tmp/map.svg', { platform: 'linux', env: { BROWSER: 'firefox', DISPLAY: ':0' }, run: failingRun }),
    false,
    'a browser/xdg-open that cannot start is not a successful view',
  );
  assert.deepEqual(calls, ['firefox', 'xdg-open'], 'a failed $BROWSER falls back to xdg-open, and both failures are reported');
  assert.equal(
    await openDefaultViewer('/tmp/map.svg', { platform: 'linux', env: { BROWSER: 'firefox', DISPLAY: ':0' }, run: () => undefined }),
    true,
    'the historical injected run seam (undefined on success) still works',
  );
  assert.equal(
    await openDefaultViewer('/tmp/map.svg', { platform: 'win32', env: {}, run: () => { throw new Error('spawn ENOENT'); } }),
    false,
    'a throwing injected opener is a failure',
  );
});

console.log(`\nrender resource stability checks passed: ${passed}`);
