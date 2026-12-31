/**
 * dsh-molbio-tools/tools/prefetch/ranker.mjs
 *
 * Shared feature extraction and inference for the learned prefetch reranker.
 * Training (build/train-prefetch-ranker.mjs) and runtime both call
 * buildRankerRows(), so the model always sees the same features.
 *
 * Candidate features are relative to the query's evidence:
 *   rule score/rank/top, BM25 score/rank/top, name-token overlap, gaps and
 *   rule-BM25 agreement. The learned weights decide whether a candidate is
 *   worth revealing; a probability threshold also provides abstention.
 */

import { capabilityNameTokens } from './capabilities.mjs';
import { RANKER_MODEL } from './ranker-model.mjs';

export const RANKER_FEATURES = Object.freeze([
  'ruleScore', 'rulePresent', 'ruleTop', 'ruleNorm', 'ruleRankInv',
  'bm25Log', 'bm25Raw', 'bm25Norm', 'bm25Top', 'bm25RankInv',
  'nameMatch', 'bm25Gap', 'ruleGap', 'ruleBm25Agreement',
  'hybridSelected', 'hybridTop', 'hybridRankInv',
  'queryAction', 'queryData', 'queryConcept', 'queryCoord', 'queryLen', 'hybridPickCount',
]);

const RULE_CANDIDATES = 8;
const BM25_CANDIDATES = 15;

const ACTION_PATTERN = /\b(?:design|calculate|compute|find|run|make|create|generate|list|show|save|add|remove|delete|update|change|extract|align|translate|convert|predict|draw|plot|analyze|parse|build|assemble|check|verify|identify|detect|count|report|give|tell|write|export|insert|trim|fit|cluster|simulate|search|look up|log|load|read|open|pick|select|help|need|want)\b|设计|计算|查找|运行|生成|列出|显示|保存|添加|删除|更新|修改|提取|比对|翻译|转换|预测|画|绘制|分析|解析|构建|组装|检查|验证|识别|检测|计数|报告|给出|告诉|写入|导出|插入|修剪|拟合|聚类|模拟|搜索|记录|读取|打开|选择|需要|想要|帮我/;
const DATA_PATTERN = /\b(?:this|these|the|my|following|attached|provided|above|below|given)\s+(?:dna|rna|sequences?|templates?|proteins?|peptides?|plasmids?|files?|data|samples?|reads?|primers?|pairs?|assays?|alignments?|library|protocols?|experiments?|ct values?|oligos?|inserts?|constructs?)\b|\.(?:dna|gbk?|fa|fasta|fq|fastq|ab1|csv|tsv|pdb|cif|sdf)\b|\b\d+\s*(?:bp|nt|kb|mm|µm|um|µl|ul|mg|ng|nm|ct|fold)\b|\b[acgtun]{8,}\b|\b[a-z]{25,}\b|这条|这段|这个|这些|这份|我的|以下|上面|下面/;
const CONCEPT_PATTERN = /\b(?:what is|what are|what does|what makes|why (?:do|does|is|are|can)|how (?:do|does) .{0,25}(?:work|form|affect|happen)|explain|difference between|stand for|meaning of|history of|describe|define)\b|什么是|为什么|区别|原理|概念|含义|历史|解释/;
const COORD_PATTERN = /\b(?:then|also|next|after that|finally|and then|and also|both|as well as)\b|;|；|然后|接着|同时|另外|并且|以及/;

function queryFeatures(normalized, hybridPickCount) {
  const text = normalized ?? '';
  return [
    ACTION_PATTERN.test(text) ? 1 : 0,
    DATA_PATTERN.test(text) ? 1 : 0,
    CONCEPT_PATTERN.test(text) ? 1 : 0,
    COORD_PATTERN.test(text) ? 1 : 0,
    Math.min(1, text.length / 300),
    hybridPickCount / 2,
  ];
}

/** Safe sigmoid for inference. */
export function rankerProbability(features, model = RANKER_MODEL) {
  let z = model.bias;
  for (let i = 0; i < features.length; i++) z += model.weights[i] * features[i];
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

/**
 * Candidate rows for the reranker from rule evidence + capability retrieval.
 * Candidates are the union of the top rule entries and top BM25 entries; tools
 * with no evidence at all are intentionally not scored.
 */
export function buildRankerRows(ruleRanked, retrieval, hybridPicks = [], normalized = '') {
  const ranked = retrieval.ranked ?? [];
  const scores = retrieval.scores ?? new Map();
  const query = retrieval.query ?? [];
  const ruleMap = new Map(ruleRanked.map((entry, index) => [entry.name, { score: entry.score, rank: index }]));
  const bmMap = new Map(ranked.map((entry, index) => [entry.name, index]));
  const names = [];
  const seen = new Set();
  for (const entry of ruleRanked.slice(0, RULE_CANDIDATES)) {
    if (!seen.has(entry.name)) { seen.add(entry.name); names.push(entry.name); }
  }
  for (const entry of ranked.slice(0, BM25_CANDIDATES)) {
    if (!seen.has(entry.name)) { seen.add(entry.name); names.push(entry.name); }
  }
  const maxRule = ruleRanked[0]?.score ?? 0;
  const maxBm = ranked[0]?.score ?? 0;
  const hybridRank = new Map(hybridPicks.map((name, index) => [name, index]));
  const extraQueryFeatures = queryFeatures(normalized, hybridPicks.length);
  return names.map((name) => {
    const rule = ruleMap.get(name);
    const ruleScore = rule?.score ?? 0;
    const raw = scores.get(name) ?? 0;
    const bmRank = bmMap.has(name) ? bmMap.get(name) : null;
    const nameTokens = capabilityNameTokens(name);
    const nameMatches = nameTokens === undefined ? 0 : query.filter((term) => nameTokens.has(term)).length;
    const ruleNorm = maxRule > 0 ? ruleScore / maxRule : 0;
    const bmNorm = maxBm > 0 ? raw / maxBm : 0;
    const features = [
      Math.min(ruleScore, 20) / 10,
      ruleScore > 0 ? 1 : 0,
      ruleScore > 0 && ruleScore === maxRule ? 1 : 0,
      ruleNorm,
      rule === undefined ? 0 : 1 / (rule.rank + 1),
      Math.log1p(raw) / Math.log1p(60),
      Math.min(raw, 80) / 80,
      bmNorm,
      bmRank === 0 && raw > 0 ? 1 : 0,
      bmRank === null ? 0 : 1 / (bmRank + 1),
      Math.min(1, nameMatches / 3),
      maxBm > 0 ? (maxBm - raw) / maxBm : 0,
      maxRule > 0 ? (maxRule - ruleScore) / maxRule : 0,
      ruleNorm * bmNorm,
      hybridRank.has(name) ? 1 : 0,
      hybridRank.get(name) === 0 ? 1 : 0,
      hybridRank.has(name) ? 1 / (hybridRank.get(name) + 1) : 0,
      ...extraQueryFeatures,
    ];
    return { name, order: rule !== undefined ? rule.rank : 1000 + (bmRank ?? 999), features };
  });
}

/**
 * Select up to budget.limit tools with probability >= model.threshold.
 * Ties keep rule/BM25 candidate order (deterministic).
 */
export function selectLearnedTools(ruleRanked, retrieval, budget, model = RANKER_MODEL, hybridPicks = [], normalized = '') {
  if (budget.limit === 0) return [];
  const rows = buildRankerRows(ruleRanked, retrieval, hybridPicks, normalized);
  return rows
    .map((row) => ({ name: row.name, order: row.order, p: rankerProbability(row.features, model) }))
    .filter((row) => row.p >= model.threshold)
    .sort((a, b) => b.p - a.p || a.order - b.order)
    .slice(0, budget.limit)
    .map((row) => row.name);
}
