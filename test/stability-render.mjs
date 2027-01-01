/**
 * dsh-molbio-tools/test/stability-render.mjs
 *
 * Regression checks for the rendering stability audit (H3, H4, M19): tick
 * loops must terminate when `value + step` stops advancing, and composition
 * extremes must not spread a large array into Math.min/Math.max. The inputs
 * below used to OOM or throw RangeError; each one is sized to finish quickly.
 *
 * Usage: node test/stability-render.mjs
 */
import assert from 'node:assert/strict';

import { niceTicks } from '../svgio.mjs';
import { renderBarChart, renderScatterChart } from '../plot.mjs';
import { renderCompositionSvg } from '../composition.mjs';

let passed = 0;
function ok(name, run) {
  run();
  passed++;
  console.log(`  ok   ${name}`);
}

console.log('render stability checks');

ok('H3: niceTicks terminates for large offsets with tiny spans', () => {
  const domains = [
    [1e16, 1e16 + 2],
    [-1e16 - 2, -1e16],
    [1e15, 1e15 + 1],
  ];
  for (const domain of domains) {
    const ticks = niceTicks(domain, 6);
    assert.ok(Array.isArray(ticks), `ticks for ${domain}`);
    assert.ok(ticks.length >= 1 && ticks.length <= 1000, `a small tick count for ${domain}, got ${ticks.length}`);
    assert.ok(ticks.every(Number.isFinite), `finite ticks for ${domain}`);
    assert.ok(ticks.every((tick, index) => index === 0 || tick >= ticks[index - 1]), `monotone ticks for ${domain}`);
  }
});

ok('H3: niceTicks caps the tick count even when count is enormous', () => {
  const ticks = niceTicks([0, 1], 1e9);
  assert.ok(ticks.length > 0 && ticks.length <= 1000, `hard cap, got ${ticks.length}`);
  assert.ok(ticks.every(Number.isFinite));
});

ok('H4: scatter renders a large y offset with tiny span without hanging', () => {
  const svg = renderScatterChart({ title: 'offset y', x: [1, 2], y: [1e16, 1e16 + 2] });
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('<circle'));
  assert.ok(svg.includes('>10000000000000000</text>'), 'the large-offset y gridline is still labelled');
  assert.ok(svg.endsWith('</svg>'));
  assert.ok(svg.length < 200000, `a compact document, got ${svg.length} chars`);
});

ok('H4: scatter renders a large x offset with tiny span without hanging', () => {
  const svg = renderScatterChart({ title: 'offset x', x: [1e16, 1e16 + 2], y: [1, 2] });
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('<circle'));
  assert.ok(svg.includes('>10000000000000000</text>'), 'the large-offset x gridline is still labelled');
  assert.ok(svg.endsWith('</svg>'));
  assert.ok(svg.length < 200000, `a compact document, got ${svg.length} chars`);
});

ok('H4: bar renders large-offset tiny-span values quickly', () => {
  for (const values of [[1e16, 1e16 + 2], [-1e16 - 2, -1e16]]) {
    const svg = renderBarChart({ labels: ['a', 'b'], values });
    assert.ok(svg.startsWith('<svg'), `svg for ${values}`);
    assert.ok(svg.includes('<rect'));
    assert.ok(svg.endsWith('</svg>'));
    assert.ok(svg.length < 200000, `a compact document for ${values}, got ${svg.length} chars`);
  }
});

// A minimal report around the shape renderCompositionSvg reads. 150,000
// windows is past the engine's spread argument limit, so the old
// `Math.min(0, ...values)` threw RangeError before drawing panel 2.
function compositionFixture(windowCount) {
  const gcWindows = new Array(windowCount);
  const cumulative = new Array(windowCount);
  for (let index = 0; index < windowCount; index++) {
    gcWindows[index] = { start: index * 10 + 1, end: index * 10 + 10, gc_percent: 40 + (index % 21) };
    cumulative[index] = Math.sin(index / 500) * 100;
  }
  return {
    length: windowCount * 10,
    gc_percent: 50,
    gc_windows: gcWindows,
    cumulative_gc_skew: cumulative,
    ori_hint: { window: 1, value: cumulative[0] },
    ter_hint: { window: windowCount, value: cumulative[windowCount - 1] },
    cpg_islands: [],
    criteria: { name: 'gardiner', window: 10, min_length: 200, gc_threshold: 50, cpg_oe_threshold: 0.6, reference: 'test' },
    observed_expected_cpg: 1,
    dinucleotides: [
      { pair: 'AA', observed_expected: 1.25 },
      { pair: 'CG', observed_expected: 0.5 },
    ],
    entropy_bits: 2,
    linguistic_complexity: 1,
  };
}

ok('M19: composition SVG handles 150,000 gc_windows without a spread RangeError', () => {
  const report = compositionFixture(150000);
  const svg = renderCompositionSvg(report);
  assert.ok(svg.startsWith('<svg'));
  assert.ok(svg.includes('GC content'));
  assert.ok(svg.includes('Cumulative GC skew'));
  assert.ok(svg.includes('Dinucleotide observed/expected'), 'all three panels rendered');
  assert.ok(svg.endsWith('</svg>'));
  assert.ok(svg.length > 100000, 'the large GC series is present in the output');
});

console.log(`\nrender stability checks passed: ${passed}`);
