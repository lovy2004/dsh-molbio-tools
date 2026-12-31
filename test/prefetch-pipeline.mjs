/**
 * dsh-molbio-tools/test/prefetch-pipeline.mjs
 *
 * Pass-level checks for the prefetch pipeline split, plus the behavior lock:
 * every score[]/predict[] output for the 75 benchmark tasks, the held-out set
 * and fixed probes must hash to test/fixtures/prefetch-behavior-lock.json
 * (captured from tools/prefetch.mjs before the split). Any mismatch means the
 * refactor changed behavior, not just structure.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { loadTasks } from '../benchmark/score.mjs';
import { analyzeToolboxes, analyzeTools, budgetOptions, predictToolboxes, predictTools, rankScores, resolveScores, scoreToolboxes, scoreTools, segmentMatches, segmentToolboxes, segmentTools, selectTop } from '../tools/prefetch/pipeline.mjs';
import { CUE_RULES, TOOL_CUE_RULES, PREFETCH_DEFAULT_LIMIT, PREFETCH_MIN_SCORE, TOOL_PREFETCH_DEFAULT_LIMIT, TOOL_PREFETCH_MIN_SCORE } from '../tools/prefetch/vocab.mjs';
import { MAX_TEXT_CHARS, normalizeText } from '../tools/prefetch/normalize.mjs';
import { analyzeClauses, applySuppressions, filterNegated, isNegatedMatch, segmentConcepts, splitClauses } from '../tools/prefetch/semantics.mjs';
import { analyzeToolboxes as facadeAnalyzeToolboxes, analyzeTools as facadeAnalyzeTools, predictToolboxes as facadePredictToolboxes, predictTools as facadePredictTools, scoreToolboxes as facadeScoreToolboxes, scoreTools as facadeScoreTools } from '../tools/prefetch.mjs';

// ── pass 1: normalize ───────────────────────────────────────────────────────

assert.equal(normalizeText('  ＡＢＣ\n  Gc%  '), 'abc gc%', 'NFKC + whitespace collapse + lowercase + trim');
assert.equal(normalizeText('a'.repeat(MAX_TEXT_CHARS + 50)).length, MAX_TEXT_CHARS, 'length cap');
assert.equal(MAX_TEXT_CHARS, 32000);

// ── pass 2: segment ─────────────────────────────────────────────────────────

const segmented = segmentTools(normalizeText('Reverse complement this and compute GC content.'));
const rc = segmented.find((entry) => entry.key === 'molbio_reverse_complement');
assert.ok(rc !== undefined);
assert.deepEqual(rc.matches.map((m) => m.term), ['reverse complement', 'complement'], 'overlapping cues both hit, in table order');
assert.equal(rc.matches[0].weight, 5);
assert.equal(rc.matches[0].index, 0, 'first match offset is recorded');
assert.equal(rc.matches[1].index, 8, 'the overlapping shorter cue records its own offset');
assert.equal(new Set(rc.matches.map((m) => m.term)).size, rc.matches.length, 'a cue term contributes at most once');
assert.equal(segmentTools(normalizeText('')).every((entry) => entry.matches.length === 0), true);
assert.equal(segmentToolboxes(normalizeText('Search PubMed for abstracts about CRISPR.')).some((entry) => entry.key === 'records' && entry.matches.length > 0), true);
const synthetic = segmentMatches('x', [{ key: 'k', order: 7, cues: [{ term: 't', weight: 2, needle: 'x', regex: /x/ }] }]);
assert.deepEqual(synthetic, [{ key: 'k', order: 7, matches: [{ term: 't', weight: 2, index: 0, indices: [0] }] }]);
assert.deepEqual(rc.matches[0].indices, [0], 'every occurrence offset is recorded for negation scope');
assert.equal(CUE_RULES.every((rule) => rule.cues.length > 0), true);
assert.equal(TOOL_CUE_RULES.every((rule) => rule.cues.length > 0), true);

// ── pass 3: resolve (weights) ───────────────────────────────────────────────

const resolved = resolveScores([
  { key: 'a', order: 2, matches: [{ term: 'one', weight: 5, index: 0 }, { term: 'two', weight: 3, index: 4 }] },
  { key: 'b', order: 1, matches: [] },
], 'name');
assert.deepEqual(resolved, [{ name: 'a', score: 8, matched: ['one', 'two'], order: 2 }]);

// ── pass 4: rank ────────────────────────────────────────────────────────────

assert.deepEqual(rankScores([
  { name: 'low', score: 3, matched: [], order: 0 },
  { name: 'first-tie', score: 5, matched: [], order: 1 },
  { name: 'second-tie', score: 5, matched: [], order: 2 },
  { name: 'zero', score: 0, matched: [], order: 3 },
]), [
  { name: 'first-tie', score: 5, matched: [] },
  { name: 'second-tie', score: 5, matched: [] },
  { name: 'low', score: 3, matched: [] },
  { name: 'zero', score: 0, matched: [] },
], 'score desc, declaration order tie-break, internal order dropped');

// ── pass 5: budget ──────────────────────────────────────────────────────────

const ranked = [
  { id: 'a', score: 20, matched: [] },
  { id: 'b', score: 5, matched: [] },
  { id: 'c', score: 4, matched: [] },
  { id: 'd', score: 5, matched: [] },
];
assert.deepEqual(selectTop(ranked, 'id', budgetOptions({}, { limit: 2, minScore: 5 })), ['a', 'b']);
assert.deepEqual(selectTop(ranked, 'id', budgetOptions({ limit: 0 }, { limit: 2, minScore: 5 })), []);
assert.deepEqual(selectTop(ranked, 'id', budgetOptions({ minScore: 100 }, { limit: 2, minScore: 5 })), []);
assert.throws(() => budgetOptions({ limit: -1 }, { limit: 2, minScore: 5 }), /non-negative integer/);
assert.throws(() => budgetOptions({ minScore: Number.NaN }, { limit: 2, minScore: 5 }), /finite number/);
assert.equal(PREFETCH_MIN_SCORE, 4);
assert.equal(PREFETCH_DEFAULT_LIMIT, 2);
assert.equal(TOOL_PREFETCH_MIN_SCORE, 5);
assert.equal(TOOL_PREFETCH_DEFAULT_LIMIT, 2);

// ── public facade + stage analysis ──────────────────────────────────────────

const sample = 'Design a TaqMan (5\' nuclease) assay with a hydrolysis probe.';
const toolAnalysis = analyzeTools(sample);
assert.ok(toolAnalysis.normalized.length > 0 && Array.isArray(toolAnalysis.segments));
assert.deepEqual(scoreTools(sample), toolAnalysis.ranked);
assert.deepEqual(predictTools(sample), selectTop(toolAnalysis.ranked, 'name', { limit: 2, minScore: 5 }));
const boxAnalysis = analyzeToolboxes(sample);
assert.deepEqual(scoreToolboxes(sample), boxAnalysis.ranked);
assert.deepEqual(predictToolboxes(sample), selectTop(boxAnalysis.ranked, 'id', { limit: 2, minScore: 4 }));
assert.equal(facadeAnalyzeTools, analyzeTools);
assert.equal(facadeAnalyzeToolboxes, analyzeToolboxes);
assert.equal(facadeScoreTools, scoreTools);
assert.equal(facadeScoreToolboxes, scoreToolboxes);
assert.equal(facadePredictTools, predictTools);
assert.equal(facadePredictToolboxes, predictToolboxes);
assert.throws(() => scoreTools(null), /text must be a string/);
assert.throws(() => scoreToolboxes(null), /text must be a string/);
assert.deepEqual(predictTools('x', { limit: 0 }), []);
assert.deepEqual(predictTools('   '), []);

// ── semantic layer: clauses, negation, concepts, suppressions ────────────────

const negatedText = normalizeText("Don't align anything; just translate this ORF.");
const negatedClauses = analyzeClauses(negatedText);
const negated = filterNegated(segmentTools(negatedText), negatedClauses);
assert.equal(negated.segments.some((segment) => segment.key === 'molbio_align'), false, 'negated align cue is dropped');
assert.equal(negated.segments.some((segment) => segment.key === 'molbio_translate'), true, 'positive translate cue survives');
assert.equal(negated.negated.some((entry) => entry.term === 'align'), true, 'the dropped align cue is reported');
assert.equal(predictTools("Don't align anything; just translate this ORF.").includes('molbio_align'), false);
assert.equal(predictTools("Don't align anything; just translate this ORF.").includes('molbio_translate'), true);
assert.equal(splitClauses(normalizeText('Open this .dna and draw it')).length, 1, 'a dot inside .dna is not a clause break');
assert.ok(analyzeClauses(normalizeText('别画图，也不要给我推荐引物；我只想知道这条肽的分子量。')).length >= 3, 'Chinese comma/semicolon split clauses');
assert.equal(predictTools('别画图，也不要给我推荐引物；我只想知道这条肽的分子量。').includes('molbio_plot'), false, 'Chinese negation drops plot');
assert.equal(predictTools('别画图，也不要给我推荐引物；我只想知道这条肽的分子量。').includes('molbio_protein_props'), true);
assert.deepEqual(predictTools('这份 DNA 多序列比对里，哪些列是保守的、哪些是可变的？给我一致性序列和各列的保守性得分。'), ['molbio_conservation']);
assert.deepEqual(predictTools('从这段质粒序列里按特征名称把 CDS 提出来，并保存成 FASTA。序列：AAGCTTGCTAGCTAGCTAGCATCGATCGATCGTAGCTAGCTAGCATCGATCGTACGATCGATCG；特征名：lacZ'), ['molbio_extract_region']);
assert.deepEqual(predictTools("Skip the literature search — the paper is already in my library. Just change its tags to 'prime-editing' for the entry with PMID 12345678."), ['molbio_paper_update']);
assert.deepEqual(new Set(predictTools("Add this protocol to my library, then show me every protocol currently saved: name 'Miniprep', category 'cloning', steps ['Pellet cells', 'Lyse', 'Bind', 'Wash', 'Elute'].")), new Set(['molbio_protocol_add', 'molbio_protocol_list']));
assert.deepEqual(new Set(predictTools("Log today's experiment — 'Colony PCR check', protocol 'miniprep', notes 'all colonies positive' — and then list my experiment log.")), new Set(['molbio_experiment_log', 'molbio_experiment_list']));
assert.deepEqual(predictTools("Why can two primers bind to each other and form dimers? I'm asking about the general idea only — I don't have any sequences to analyze."), [], 'explicit concept-only question abstains');
assert.deepEqual(predictTools('Explain in one sentence what PCR is, without running any tool.'), [], 'explicit no-tool explanation abstains');
assert.equal(isNegatedMatch({ indices: [5] }, [{ start: 0, end: 10, negations: [{ start: 0, end: 3 }] }]), true);
assert.equal(isNegatedMatch({ indices: [5, 20] }, [{ start: 0, end: 10, negations: [{ start: 0, end: 3 }] }, { start: 11, end: 30, negations: [] }]), false, 'one positive occurrence wins');
assert.ok(segmentConcepts(normalizeText('What fraction of this amplicon is G or C?')).some((segment) => segment.key === 'molbio_gc_content'));
assert.ok(predictTools('What fraction of this amplicon is G or C?').includes('molbio_gc_content'));
assert.ok(predictTools('I need the opposite strand of this DNA piece so I can paste it into my cloning vector.').includes('molbio_reverse_complement'));
assert.ok(predictTools('Which restriction enzymes chop my vector at a single position but leave my insert untouched?').includes('molbio_unique_cutters'));
assert.ok(predictTools('Compare my capillary trace to the reference plasmid and list any base that disagrees.').includes('molbio_verify_sanger'));
const suppressionInput = [
  { name: 'molbio_parse_snapgene', score: 10, matched: [] },
  { name: 'molbio_verify_sanger', score: 5, matched: [] },
];
assert.deepEqual(applySuppressions(normalizeText('Open this .ab1 and compare it with pUC118.dna.'), suppressionInput).map((entry) => entry.name), ['molbio_verify_sanger'], 'extension-only parser is suppressed for .ab1 verification');
assert.equal(predictTools('From results.csv, draw a volcano plot of log2 fold change against p-value.').includes('molbio_qpcr_analysis'), false, 'volcano chart suppresses incidental qPCR analysis');
assert.equal(predictTools('There are two sequence files: seqs.fa (FASTA) and reads.fq (FASTQ). For the FASTA, give per-entry statistics. Then convert the FASTQ to FASTA.').includes('molbio_fasta_fastq'), true, 'conversion request is not suppressed as QC-only');

// ── behavior lock ───────────────────────────────────────────────────────────

const lock = JSON.parse(await readFile(new URL('./fixtures/prefetch-behavior-lock.json', import.meta.url), 'utf8'));
assert.equal(lock.schema, 1);
assert.equal(typeof lock.source, 'string');
const { tasks } = await loadTasks();
const heldout = JSON.parse(await readFile(new URL('./fixtures/prefetch-heldout.json', import.meta.url), 'utf8'));
assert.equal(lock.tasks.length, tasks.length, 'all benchmark tasks are locked');
assert.equal(lock.heldout.length, heldout.cases.length, 'all held-out cases are locked');
const hash = (scores, predicted) => createHash('sha256').update(JSON.stringify({ scores, predicted })).digest('hex');
const top = (scores) => scores.slice(0, 3).map((entry) => ({ id: entry.id ?? entry.name, score: entry.score }));
function verify(label, text, expected) {
  if (expected === undefined) return [`${label}: missing from behavior-lock fixture`];
  const problems = [];
  const boxScores = scoreToolboxes(text);
  const boxPredicted = predictToolboxes(text);
  const toolScores = scoreTools(text);
  const toolPredicted = predictTools(text);
  if (hash(boxScores, boxPredicted) !== expected.toolboxes.hash) problems.push(`${label}: toolbox scores/predictions changed`);
  if (hash(toolScores, toolPredicted) !== expected.tools.hash) problems.push(`${label}: tool scores/predictions changed`);
  if (JSON.stringify(boxPredicted) !== JSON.stringify(expected.toolboxes.predicted)) problems.push(`${label}: toolbox predictions differ`);
  if (JSON.stringify(toolPredicted) !== JSON.stringify(expected.tools.predicted)) problems.push(`${label}: tool predictions differ`);
  if (JSON.stringify(top(boxScores)) !== JSON.stringify(expected.toolboxes.top)) problems.push(`${label}: toolbox top-3 differs`);
  if (JSON.stringify(top(toolScores)) !== JSON.stringify(expected.tools.top)) problems.push(`${label}: tool top-3 differs`);
  return problems;
}
const problems = [];
for (const expected of lock.tasks) problems.push(...verify(`task:${expected.id}`, expected.text, expected));
for (const expected of lock.heldout) problems.push(...verify(`heldout:${expected.id}`, expected.text, expected));
for (const expected of lock.probes) problems.push(...verify(`probe:${expected.id}`, expected.text, expected));
assert.deepEqual(problems, [], `behavior lock mismatches:\n${problems.join('\n')}`);

console.log('prefetch pipeline checks passed');
console.log(`behavior lock matched: ${lock.tasks.length} tasks, ${lock.heldout.length} held-out cases, ${lock.probes.length} probes`);
