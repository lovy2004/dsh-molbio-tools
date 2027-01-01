/**
 * dsh-molbio-tools/tools/prefetch/semantics.mjs
 *
 * Semantic layer for the prefetch predictor (step 3). Three independent pieces:
 *
 *   1. Clause splitter + negation scope. A cue/concept match is discarded when
 *      every occurrence of it sits after a negation marker in the same clause
 *      (e.g. "Don't align anything; just translate").
 *   2. Concept evidence. Regex rules keyed by concrete tool encode paraphrases
 *      and light word-form variants that the literal cue table misses ("G or C
 *      fraction", "opposite strand", "same protein", "capillary trace", ...).
 *      Evidence remains additive; nothing here calls a model or reads files.
 *   3. Conflict suppressions. When the request clearly names an action that a
 *      more specific tool owns (file -> picture, .ab1 verification, FASTQ QC,
 *      chart from CSV, region extraction), the lower-level parser tool that
 *      only matched the file extension is suppressed for this message.
 *
 * All patterns run on the normalized lowercase text from normalize.mjs.
 */

import { TOOL_CUE_RULES } from './vocab.mjs';
import { ENZYME_NAMES } from '../../lib.mjs';

const TOOL_ORDER = new Map(TOOL_CUE_RULES.map((rule) => [rule.name, rule.order]));
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ENZYME_ALT = ENZYME_NAMES.slice().sort((a, b) => b.length - a.length)
  .map((name) => escapeRegex(name.toLowerCase())).join('|');
const TWO_ENZYME_DIGEST_PATTERNS = [
  new RegExp('\\b(?:' + ENZYME_ALT + ')\\b[^.;]{0,40}\\band\\b[^.;]{0,40}\\b(?:' + ENZYME_ALT + ')\\b[^.;]{0,60}\\b(?:digest(?:ion)?|cut|together|double|both)\\b', 'i'),
  new RegExp('\\b(?:digest(?:ion)?|cut|double)\\b[^.;]{0,80}\\b(?:' + ENZYME_ALT + ')\\b[^.;]{0,40}\\band\\b[^.;]{0,40}\\b(?:' + ENZYME_ALT + ')\\b', 'i'),
];

/** Return every match offset for a pattern without mutating the caller's RegExp. */
function matchIndices(normalized, pattern) {
  // Lookahead wrapping finds overlapping occurrences too: a broad pattern can
  // start in a negated clause and consume a later positive occurrence, which
  // would otherwise hide the positive reading from negation scope.
  const flags = pattern.flags.replace(/g/g, '') + 'g';
  const regex = new RegExp('(?=' + pattern.source + ')', flags);
  const indices = [];
  let match;
  while ((match = regex.exec(normalized)) !== null) {
    indices.push(match.index);
    regex.lastIndex = match.index + 1;
  }
  return indices;
}

// ── 1. clauses + negation ────────────────────────────────────────────────────

const CLAUSE_BREAK_SOURCE = '[;；。,!?！？，—–]+|\\.(?=\\s|$)|\\b(?:but|however|instead)\\b|但是|但|而是|不过';

/**
 * Split normalized text into clauses. A full stop inside a file extension
 * (".dna") is not a break because it is only a break before whitespace or at
 * the end; a comma or a contrast word is a break because negation scope and
 * "X, but Y" requests routinely change polarity there.
 *
 * @param {string} normalized
 * @returns {{ start: number, end: number, text: string }[]}
 */
export function splitClauses(normalized) {
  const regex = new RegExp(CLAUSE_BREAK_SOURCE, 'gi');
  const clauses = [];
  let start = 0;
  let match;
  const push = (end) => {
    if (end > start) clauses.push({ start, end, text: normalized.slice(start, end) });
  };
  while ((match = regex.exec(normalized)) !== null) {
    push(match.index);
    start = match.index + match[0].length;
    if (match[0].length === 0) regex.lastIndex += 1;
  }
  push(normalized.length);
  return clauses;
}

const NEGATION_SOURCE = '\\b(?:don[\\x27’]?t|do\\s+not|doesn[\\x27’]?t|does\\s+not|didn[\\x27’]?t|did\\s+not|won[\\x27’]?t|can[\\x27’]?t|cannot|shouldn[\\x27’]?t|should\\s+not|mustn[\\x27’]?t|never|skip(?:ping)?|avoid(?:ing)?|without|instead\\s+of|rather\\s+than|no\\s+need(?:\\s+for|\\s+to)?)\\b|不用|不要|不需要|无需|不必|别(?=画|给|做|再|忘|想|进行|担心)|不做|不进行|跳过|避免|而非|而不是';

/**
 * Clauses plus absolute negation-marker spans.
 * @param {string} normalized
 */
export function analyzeClauses(normalized) {
  return splitClauses(normalized).map((clause) => {
    const regex = new RegExp(NEGATION_SOURCE, 'gi');
    const negations = [];
    let match;
    while ((match = regex.exec(clause.text)) !== null) {
      negations.push({
        start: clause.start + match.index,
        end: clause.start + match.index + match[0].length,
      });
      if (match[0].length === 0) regex.lastIndex += 1;
    }
    return { ...clause, negations };
  });
}

/**
 * Positive part of each clause for bag-of-words retrieval: text before the
 * first negation marker. This keeps retrieval from re-introducing a tool the
 * rule layer just negated, while leaving positive clauses untouched.
 */
export function positiveClauseText(clauses) {
  return clauses
    .map((clause) => clause.negations.length > 0
      ? clause.text.slice(0, clause.negations[0].start - clause.start)
      : clause.text)
    .join(' ');
}

/** Requests that explicitly ask for a concept/explanation and supply no task data. */
const ABSTAIN_PATTERNS = [
  /\b(?:general idea only|general idea|general principle|conceptually|in theory|for a class|without (?:running )?any tool|nothing to calculate|only want the (?:general )?(?:principle|concept))\b/,
  /\b(?:i'?m|i am) asking\b.{0,40}\b(?:general idea|concept|explanation)\b/,
  /\b(?:i )?(?:don'?t|do not) have any (?:sequences?|data|templates?|samples?|files?) to (?:analy[sz]e|work with)\b/,
  /\b(?:no|without) (?:any )?(?:sequences?|data|templates?|files?) to (?:analy[sz]e|work with)\b/,
  /(?:概念上|理论上|只是问.{0,6}(?:原理|概念)|没有.{0,6}(?:序列|数据).{0,6}分析|不需要.{0,6}(?:运行|调用).{0,6}工具)/,
];

const CONCEPT_QUESTION_PATTERN = /\b(?:what is|what are|what does|what makes|why (?:do|does|is|are|can)|how (?:do|does) .{0,25}(?:work|form|affect|happen)|explain|difference between|stand for|meaning of|history of|describe|define|tell me about|overview of|what should i know about)\b|什么是|为什么|区别|原理|概念|含义|历史|解释|给我讲讲|介绍一下/;
const DATA_REFERENCE_PATTERN = /\b(?:this|these|the|my|following|attached|provided|above|below|given)\s+(?:dna|rna|sequences?|templates?|proteins?|peptides?|plasmids?|files?|data|samples?|reads?|primers?|pairs?|assays?|alignments?|library|protocols?|experiments?|ct values?|oligos?|inserts?|constructs?)\b|\.(?:dna|gbk?|fa|fasta|fq|fastq|ab1|csv|tsv|pdb|cif|sdf)\b|\b\d+\s*(?:bp|nt|kb|mm|µm|um|µl|ul|mg|ng|nm|ct|fold)\b|\b[acgtun]{8,}\b|\b[a-z]{25,}\b|这条|这段|这个|这些|这份|我的|以下|上面|下面/;
const ENZYME_REFERENCE_PATTERN = new RegExp('\\b(?:' + ENZYME_NAMES.slice().sort((a, b) => b.length - a.length).map((name) => name.toLowerCase()).join('|') + ')\\b', 'i');
const TASK_ACTION_PATTERN = /\b(?:design|calculate|compute|find|run|make|create|generate|list|show|save|add|remove|delete|update|change|extract|align|translate|convert|predict|draw|plot|analyze|parse|build|assemble|check|verify|identify|detect|count|report|give|tell|write|export|insert|trim|fit|cluster|simulate|search|look up|log|load|read|open|pick|select|help|need|want)\b|设计|计算|查找|运行|生成|列出|显示|保存|添加|删除|更新|修改|提取|比对|翻译|转换|预测|画|绘制|分析|解析|构建|组装|检查|验证|识别|检测|计数|报告|给出|告诉|写入|导出|插入|修剪|拟合|聚类|模拟|搜索|记录|读取|打开|选择|需要|想要|帮我/;

/** True for an explicitly conceptual/no-data request: prefetch abstains. */
export function isAbstentionRequest(normalized) {
  if (ABSTAIN_PATTERNS.some((pattern) => pattern.test(normalized))) return true;
  if (ENZYME_REFERENCE_PATTERN.test(normalized)) return false;
  return CONCEPT_QUESTION_PATTERN.test(normalized)
    && !DATA_REFERENCE_PATTERN.test(normalized)
    && !TASK_ACTION_PATTERN.test(normalized);
}

/**
 * A match is negated only when EVERY recorded occurrence is preceded by a
 * negation marker in its own clause. If any occurrence is positive, the
 * positive reading wins ("don't plot; just translate" keeps translate, while a
 * cue mentioned first positively and later negatively is not suppressed).
 *
 * @param {{ index?: number, indices?: number[] }} match
 * @param {{ start: number, end: number, negations: { start: number, end: number }[] }[]} clauses
 */
export function isNegatedMatch(match, clauses) {
  const indices = match.indices ?? (match.index === undefined ? [] : [match.index]);
  if (indices.length === 0) return false;
  return indices.every((index) => clauses.some((clause) => {
    if (index < clause.start || index >= clause.end) return false;
    return clause.negations.some((negation) => negation.start < index && negation.end <= index);
  }));
}

/** Remove negated matches from segments, returning both kept and dropped views. */
export function filterNegated(segments, clauses) {
  const kept = [];
  const negated = [];
  for (const segment of segments) {
    const positive = [];
    for (const match of segment.matches) {
      if (isNegatedMatch(match, clauses)) negated.push({ key: segment.key, term: match.term, weight: match.weight });
      else positive.push(match);
    }
    if (positive.length > 0) kept.push({ key: segment.key, order: segment.order, matches: positive });
  }
  return { segments: kept, negated };
}

/** Merge legacy cue segments with concept segments for the same targets. */
export function mergeSegments(...groups) {
  const merged = new Map();
  for (const group of groups) {
    for (const segment of group) {
      const existing = merged.get(segment.key);
      if (existing === undefined) merged.set(segment.key, { key: segment.key, order: segment.order, matches: [...segment.matches] });
      else existing.matches.push(...segment.matches);
    }
  }
  return [...merged.values()].sort((a, b) => a.order - b.order);
}

// ── 2. concept evidence ──────────────────────────────────────────────────────

/**
 * Concept rules keyed by full molbio_* tool name. A concept contributes once
 * per message when any of its patterns matches anywhere (subject to negation
 * filtering); multiple concepts for the same tool add up, exactly like cues.
 */
const CONCEPT_DEFS = [
  { tool: 'molbio_reverse_complement', id: 'opposite-strand', weight: 5, patterns: [
    /\b(?:opposite|other|reverse)[\s-]+strand\b/,
    /\bflip(?:ping)?\s+(?:the\s+)?(?:dna|sequence|strand|insert|orientation)\b/,
    /(?:翻成|换成|转成|变成).{0,8}(?:另一条|反向|互补)链/,
    /方向.{0,4}反过来/,
  ] },
  { tool: 'molbio_gc_content', id: 'gc-fraction', weight: 5, patterns: [
    /\bg\s*(?:\+|&|and|or|与|和|加)\s*c\b/,
    /(?:g|c)\s*(?:\+|&|和|与|加)\s*(?:g|c).{0,12}(?:比例|占比|百分|fraction|percent|ratio|proportion)/,
  ] },
  { tool: 'molbio_unique_cutters', id: 'single-cutter', weight: 5, patterns: [
    /\b(?:chop|cut|cleave|digest)\b.{0,60}\b(?:single|one)\s+(?:position|site|cut|time)\b/,
    /\b(?:single|one)\s+(?:cut|position|site)\b.{0,40}\b(?:vector|plasmid|insert)\b/,
    /\b(?:vector|plasmid|insert)\b.{0,40}\b(?:cut|chop|cleave)\b.{0,20}\b(?:once|only once|single)\b/,
    /\b(?:cut|chop|cleave)\b.{0,60}\b(?:vector|plasmid)\b.{0,40}\b(?:exactly once|only once|once)\b/,
    /(?:只|仅)(?:切|酶切).{0,12}(?:一次|一处|一个位置)/,
    /(?:只|仅)切.{0,8}(?:载体|质粒).{0,8}(?:一次|一处)/,
  ] },
  { tool: 'molbio_double_digest', id: 'digest-buffer', weight: 5, patterns: [
    /\b(?:digestion|digest)\b.{0,60}\b(?:buffers?|reaction\s+buffer)\b/,
    /\b(?:buffers?|buffer)\b.{0,40}\b(?:digestion|digest|enzymes?)\b/,
    ...TWO_ENZYME_DIGEST_PATTERNS,
    /(?:两种|两个|双).{0,20}(?:限制酶|酶).{0,40}(?:同一管|同管|一起|共用|共用一管|同一体系)/,
    /(?:限制酶|酶).{0,40}(?:同一管|同管|一起|共存).{0,30}(?:反应|缓冲|体系)/,
    /缓冲(?:液|体系)?.{0,12}(?:兼容|共用|同一)/,
  ] },
  { tool: 'molbio_design_taqman', id: 'five-prime-nuclease', weight: 5, patterns: [
    /\b5['’]?\s*(?:-|\s)?nuclease\b/,
    /\bhydrolysis[- ]probe\b/,
    /5['’]?\s*(?:-|\s)?(?:核酸外切酶|外切酶)/,
  ] },
  { tool: 'molbio_design_taqman', id: 'fluorescent-probe', weight: 4, patterns: [
    /\b(?:fluorescent|fluorogenic)\s+(?:oligo(?:nucleotide)?|probe|hydrolysis probe)\b/,
    /荧光.{0,8}(?:寡核苷酸|探针)/,
  ] },
  { tool: 'molbio_peptide_digest', id: 'kr-cleavage', weight: 5, patterns: [
    /\b(?:lysine|arginine|lys|arg)\b.{0,60}\b(?:cut|cleave|digest|peptide|mass)\b/,
    /\b(?:cut|cleave|digest)\b.{0,50}\b(?:lysine|arginine)\b/,
    /\b(?:lysine|arginine)\b.{0,60}\b(?:mass|peptide)\b/,
    /(?:赖氨酸|精氨酸).{0,20}(?:切|酶切|肽|质荷比|质量)/,
    /(?:切|酶切|肽|质荷比).{0,20}(?:赖氨酸|精氨酸)/,
  ] },
  { tool: 'molbio_qpcr_curve', id: 'melt-peaks', weight: 4, patterns: [
    /\b(?:melt|melting)\b.{0,30}\b(?:peak|curve)\b/,
    /(?:解链|熔解|溶解).{0,20}(?:峰|曲线)/,
  ] },
  { tool: 'molbio_qpcr_curve', id: 'temperature-ramp', weight: 3, patterns: [
    /\b(?:temperature|thermal)\s+(?:ramp|gradient)\b/,
    /温度.{0,10}(?:变化|梯度|ramp)/,
  ] },
  { tool: 'molbio_qpcr_curve', id: 'derivative-plot', weight: 3, patterns: [
    /\b(?:second[- ])?derivative\b.{0,20}\b(?:curve|plot|peak)\b/,
    /导数.{0,10}(?:曲线|峰)/,
  ] },
  { tool: 'molbio_gc_composition', id: 'cpg-density', weight: 5, patterns: [
    /\bcpg\b.{0,30}\b(?:density|dense|rich|high|island|region)\b/,
    /\bcpg\b.{0,30}(?:密集|丰富|岛|区段)/,
    /(?:高|密集).{0,8}cpg/,
  ] },
  { tool: 'molbio_phylogenetic_tree', id: 'evolutionary-tree', weight: 5, patterns: [
    /\b(?:evolution(?:ary)?|phylogenetic|phylogeny)\b.{0,50}\b(?:relationships?|trees?|relatedness|lineage)\b/,
    /\b(?:relationships?|trees?)\b.{0,30}\b(?:evolution(?:ary)?|phylogenetic)\b/,
    /(?:亲缘|进化|系统发育|系统发生).{0,40}(?:关系|树|进化树)/,
    /亲缘关系.{0,40}树/,
    /(?:邻接树|邻接法|系统树|进化树)/,
  ] },
  { tool: 'molbio_silent_site_mutagenesis', id: 'protein-unchanged', weight: 4, patterns: [
    /\b(?:protein|amino[- ]acid(?: chain)?|translated)\b.{0,60}\b(?:same|unchanged|identical|preserve[sd]?|conserved)\b/,
    /\b(?:same|unchanged|identical|preserve|keep(?:ing)?)\b.{0,30}\b(?:protein|amino[- ]acid|peptide)\b/,
    /(?:不改变|保持|不影响).{0,12}(?:蛋白质?|氨基酸|蛋白序列)/,
  ] },
  { tool: 'molbio_silent_site_mutagenesis', id: 'site-removal', weight: 4, patterns: [
    /\b(?:restriction|enzyme|recognition)\s+sites?\b.{0,30}\b(?:vanish(?:es)?|disappear(?:s)?|remove[ds]?|eliminat(?:e|ed)|abolish(?:ed)?|get rid of)\b/,
    /\b(?:remove|removing|eliminate|abolish|get rid of|destroy)\b.{0,30}\b(?:restriction|enzyme|recognition)\s+sites?\b/,
    /(?:酶切位点|限制性位点|限制酶位点).{0,15}(?:去掉|去除|删除|消失|移除)/,
    /(?:去掉|去除|删除|消除|移除).{0,15}(?:酶切位点|限制性位点|限制酶位点)/,
  ] },
  { tool: 'molbio_align', id: 'line-up-two', weight: 5, patterns: [
    /\b(?:two|these|both)\b.{0,30}\b(?:dna|sequences?|strings?|reads?)\b.{0,30}\b(?:line up|lineup|compare|match|differ)\b/,
    /\b(?:line up|lineup)\b.{0,30}\b(?:two|these|sequences?|dna)\b/,
    /\bwhere\b.{0,40}\b(?:differ|mismatch)\b/,
  ] },
  { tool: 'molbio_verify_sanger', id: 'capillary-trace', weight: 5, patterns: [
    /\b(?:capillary|sequencing|sanger)\s+trace\b/,
    /\btrace\s+(?:file|data)\b/,
    /\b(?:compare|check|verify)\b.{0,30}\b(?:trace|chromatogram|\.ab1)\b/,
  ] },
  { tool: 'molbio_signal_peptide', id: 'secretion-signal', weight: 5, patterns: [
    /\b(?:secretion|secretory)\s+signal\b/,
    /\bsignal\s+(?:for|of)\s+secretion\b/,
    /分泌信号/,
  ] },
  { tool: 'molbio_primer_check', id: 'primer-dimer-intent', weight: 5, patterns: [
    /\b(?:two|these|both|the)\s+(?:primers?|oligos?)\b.{0,40}\b(?:dimers?|hairpins?|complementar(?:y|ity)|interact)\b/,
    /\bprimers?\b.{0,120}\b(?:dimers?|hairpins?)\b/,
    /\b(?:dimers?|hairpins?)\b.{0,30}\b(?:primers?|oligos?)\b/,
    /\b(?:pair|primers?|oligos?)\b.{0,60}\b(?:prone to|form|forming|make|create|check)\b.{0,40}\b(?:hairpins?|dimers?|complementar(?:y|ity))\b/,
    /(?:两条|这两条|一对|这对)引物.{0,30}(?:二聚体|发夹|互补|互作)/,
  ] },
  { tool: 'molbio_lab_math', id: 'template-copy-number', weight: 5, patterns: [
    /\b(?:how many|number of)\b.{0,50}\b(?:templates?|copies|molecules)\b.{0,50}\b(?:mass|dna|ng|amount)\b/,
    /\b(?:mass|ng|amount)\b.{0,40}\b(?:templates?|copies|molecules)\b/,
    /(?:多少|几).{0,10}(?:拷贝|模板|分子).{0,20}(?:质量|ng|纳克)/,
  ] },
  { tool: 'molbio_design_primers', id: 'design-primers', weight: 5, patterns: [
    /\bdesign\b.{0,40}\b(?:pcr\s+|qpcr\s+)?primers?\b/,
    /\b(?:pcr|qpcr)\s+primers?\b/,
    /(?:设计|挑选|选择).{0,10}(?:pcr|qpcr)?.{0,6}引物/,
  ] },
  { tool: 'molbio_plasmid_map_file', id: 'file-to-map', weight: 5, patterns: [
    /(?:\.dna|\.gbk?|snapgene|genbank)\b.{0,80}\b(?:picture|image|figure|draw|render|plot|map)\b/,
    /\b(?:draw|render|turn|convert|make|create|plot|show)\b.{0,80}(?:\.dna|\.gbk?|snapgene|genbank)\b/,
    /(?:\.dna|\.gbk?|\.gb|snapgene|genbank).{0,40}(?:图谱|画|成图|绘制|图片)/,
    /(?:画|绘制|生成|打开).{0,40}(?:\.dna|\.gbk?|\.gb|snapgene|genbank|质粒).{0,20}(?:图谱|图|地图)/,
  ] },
  { tool: 'molbio_extract_region', id: 'extract-coordinates', weight: 5, patterns: [
    /\b(?:pull(?:ing)? out|extract(?:ing)?|take|cut out)\b.{0,40}\b(?:positions?|bases?|nt|coordinates?|region|subsequence)\b/,
    /\b(?:save|write|output|return)\b.{0,30}\bfasta\b.{0,40}\b(?:positions?|region|extract)/,
    /(?:提取|截取|取出|切出).{0,20}(?:位置|片段|区域|序列)/,
  ] },
  { tool: 'molbio_extract_region', id: 'feature-extraction', weight: 6, patterns: [
    /按.{0,6}(?:特征|注释|基因).{0,8}(?:名称|名)?.{0,10}(?:提取|提出来|取出|抽取|抽出)/,
    /(?:提取|提出来|取出|抽取|抽出).{0,20}(?:特征|注释|基因|cds|启动子|片段|区域)/,
    /\b(?:extract|pull out|take out|fetch|get)\b.{0,40}\b(?:cds|gene|feature|promoter|region|domain|amplicon)\b.{0,40}\b(?:name|annotation|feature)\b/,
    /\b(?:by|using|from)\b.{0,20}\b(?:feature|annotation|gene)\s+name\b/,
  ] },
  { tool: 'molbio_fastq_qc', id: 'fastq-quality', weight: 5, patterns: [
    /\b(?:quality\s+(?:report|statistics?|metrics?|scores?|profile|control)|qc|q30|per-read|per-base)\b.{0,40}\b(?:fastq|reads?)\b/,
    /\b(?:fastq|reads?)\b.{0,40}\b(?:quality\s+(?:report|statistics?|metrics?|scores?|profile|control)|qc|q30|per-read|per-base)\b/,
  ] },
  { tool: 'molbio_restriction_sites', id: 'digest-fragments', weight: 5, patterns: [
    /\b(?:digest|cut)\b.{0,80}\b(?:cut positions?|fragment sizes?|fragments?|bands?)\b/,
    /\b(?:cut positions?|fragment sizes?)\b.{0,60}\b(?:digest|plasmid|sequence)\b/,
    /(?:酶切|消化).{0,30}(?:片段|大小|切点)/,
  ] },
  { tool: 'molbio_pcr_simulate', id: 'primer-binding-sites', weight: 5, patterns: [
    /\bwhere else\b.{0,50}\b(?:primers?|pair)\b.{0,40}\b(?:bind|binds|binding|amplif)/,
    /\b(?:primer pair|primers?)\b.{0,60}\b(?:bind|binds|binding)\b.{0,40}\b(?:template|genome|elsewhere|where)\b/,
    /\b(?:product sizes?|amplicon sizes?)\b.{0,40}\b(?:primers?|pair|pcr)\b/,
    /(?:引物|引物对).{0,30}(?:结合位点|结合到|其他位置|别的位置)/,
    /(?:产物大小|扩增产物).{0,20}(?:引物|pcr)/,
  ] },
  { tool: 'molbio_mutagenesis_primers', id: 'site-directed-change', weight: 5, patterns: [
    /\bsite-directed\b/,
    /\b(?:change|mutate|substitut(?:e|ion)|replace|edit)\b.{0,50}\b(?:position|residue|base|nucleotide|nt|codon|amino[- ]acid)\b/,
    /\bfrom\s+[acgt]\s+to\s+[acgt]\b/,
    /\b[a-z]\d{1,5}[a-z]\b/,
    /(?:定点突变|点突变|突变引物)/,
  ] },
  { tool: 'molbio_codon_usage', id: 'codon-usage-rare', weight: 5, patterns: [
    /\b(?:rare|preferred|biased)\s+codons?\b/,
    /\bcodons?\b.{0,40}\b(?:rare|preferred|biased)\b/,
    /\b(?:cai|codon adaptation index)\b/,
    /(?:稀有密码子|密码子偏好|密码子使用|密码子适应指数)/,
  ] },
  { tool: 'molbio_alignment_postprocess', id: 'alignment-cleanup', weight: 5, patterns: [
    /\b(?:trim|remove|drop|delete|filter)\b.{0,30}\b(?:gaps?|columns?|positions?)\b/,
    /\b(?:gaps?)\b.{0,20}\b(?:too many|excess|columns?|heavy)\b/,
    /\b(?:consensus|identical)\b.{0,20}\bsequence\b/,
    /(?:gap|空位|缺口).{0,10}(?:太多|过多).{0,10}(?:列|位点).{0,10}(?:去掉|去除|修剪|删除)/,
    /(?:去掉|去除|修剪|删除).{0,12}(?:gap|空位|缺口).{0,8}(?:列|位点)/,
    /一致性序列|一致序列|共识序列/,
  ] },
  { tool: 'molbio_conservation', id: 'conservation-columns', weight: 8, patterns: [
    /\b(?:which|what)\b.{0,30}\bcolumns\b.{0,30}\b(?:conserved?|variable|identical)\b/,
    /\b(?:conserved|variable)\s+columns?\b/,
    /\bconservation\b.{0,30}\b(?:scores?|columns?|profile|analysis)\b/,
    /(?:哪些|哪几).{0,6}列.{0,12}(?:保守|可变|一致)/,
    /(?:保守的列|可变列|保守列|保守性得分|保守性评分|各列.{0,10}保守)/,
  ] },
  { tool: 'molbio_pubmed_abstract', id: 'abstract-by-id', weight: 5, patterns: [
    /\b(?:pull|fetch|get|retrieve|show|give|return)\b.{0,30}\babstracts?\b/,
    /\babstracts?\b.{0,30}\b(?:for|of)\b.{0,20}\b(?:pmid|paper|record)\b/,
    /\bpmid\b.{0,40}\babstracts?\b/,
  ] },
  { tool: 'molbio_enzyme_lookup', id: 'recognition-cut-lookup', weight: 5, patterns: [
    /\brecogni[sz]e(?:s|d)?\b.{0,60}\b(?:cuts?|site|overhang|where)\b/,
    /\bwhere\b.{0,30}\bcuts?\b/,
    /\b(?:cut geometry|recognition sequence|recognition site)\b/,
  ] },
  { tool: 'molbio_paper_update', id: 'paper-tag-update', weight: 10, patterns: [
    /\b(?:change|update|edit|set|modify)\b.{0,30}\b(?:tags?|notes?|title|authors?|journal|year)\b.{0,80}\b(?:paper|library|pmid|entry|record)\b/,
    /\b(?:paper|library|pmid|entry|record)\b.{0,80}\b(?:tags?|notes?)\b.{0,30}\b(?:change|update|edit|set|modify)\b/,
    /(?:修改|更新|更改|改|设置|添加).{0,10}(?:标签|备注|笔记|标题|作者).{0,40}(?:文献|论文|条目|记录)/,
    /(?:文献|论文|条目|记录).{0,40}(?:标签|备注|笔记).{0,20}(?:修改|更新|更改|改成|改为)/,
  ] },
  { tool: 'molbio_paper_add', id: 'save-to-library', weight: 8, patterns: [
    /\b(?:save|add|append|store|import|keep)\b.{0,60}\b(?:papers?|matches|articles?|references?|results?)\b.{0,60}\b(?:library|collection|reading list)\b/,
    /\b(?:save|add|append|store|import|keep)\b.{0,40}\b(?:to|into|in)\b.{0,20}\b(?:my\s+)?(?:literature|paper|reading)\s+library\b/,
    /(?:保存|加入|添加|收录).{0,30}(?:文献库|阅读库|论文库)/,
  ] },
  { tool: 'molbio_protocol_add', id: 'add-protocol', weight: 8, patterns: [
    /\b(?:add|save|append|store|create|import)\b.{0,30}\b(?:this\s+|a\s+|the\s+)?protocols?\b/,
    /(?:添加|保存|新增|记录).{0,12}(?:实验)?方案/,
  ] },
  { tool: 'molbio_protocol_list', id: 'list-protocols', weight: 8, patterns: [
    /\b(?:show|list|display|read|print|give)\b.{0,30}\b(?:me\s+)?(?:every|all|the|my)?\s*protocols?\b/,
    /\b(?:every|all)\b.{0,20}\bprotocols?\b.{0,30}\b(?:saved|stored|available)\b/,
    /(?:列出|显示|展示|看看|查看).{0,12}(?:所有|全部|当前)?(?:的)?(?:实验)?方案/,
    /(?:所有|全部).{0,20}(?:实验)?方案.{0,10}(?:保存|已保存|列表)/,
  ] },
  { tool: 'molbio_experiment_list', id: 'list-experiments', weight: 8, patterns: [
    /\b(?:show|list|display|read|print|give)\b.{0,30}\b(?:me\s+)?(?:every|all|the|my)?\s*experiments?(?:\s+log)?\b/,
    /\b(?:every|all)\b.{0,20}\bexperiment(?:s|\s+log)?\b.{0,30}\b(?:saved|stored|logged|available)\b/,
    /(?:列出|显示|展示|看看|查看).{0,12}(?:所有|全部|当前)?(?:的)?实验记录/,
  ] },
];

const CONCEPTS_BY_TOOL = new Map();
for (const def of CONCEPT_DEFS) {
  if (!TOOL_ORDER.has(def.tool)) throw new TypeError('prefetch concept: unknown tool "' + def.tool + '"');
  const list = CONCEPTS_BY_TOOL.get(def.tool) ?? [];
  list.push(def);
  CONCEPTS_BY_TOOL.set(def.tool, list);
}

/**
 * Segment concept evidence per tool. Output shape matches the legacy segment
 * shape so the pipeline can merge both evidence sources before scoring.
 */
export function segmentConcepts(normalized) {
  const segments = [];
  for (const [tool, defs] of CONCEPTS_BY_TOOL) {
    const matches = [];
    for (const def of defs) {
      const found = new Set();
      for (const pattern of def.patterns) {
        for (const index of matchIndices(normalized, pattern)) found.add(index);
      }
      const indices = [...found].sort((a, b) => a - b);
      if (indices.length > 0) matches.push({ term: 'concept:' + def.id, weight: def.weight, index: indices[0], indices });
    }
    if (matches.length > 0) {
      segments.push({ key: tool, order: TOOL_ORDER.get(tool), matches });
    }
  }
  segments.sort((a, b) => a.order - b.order);
  return segments;
}

// ── 3. conflict suppressions ────────────────────────────────────────────────

const MAP_INTENT_PATTERNS = [
  /(?:\.dna|\.gbk?|snapgene|genbank)\b.{0,80}\b(?:picture|image|figure|draw|render|plot|map)\b/,
  /\b(?:draw|render|turn|convert|make|create|plot|show)\b.{0,60}(?:\.dna|\.gbk?|snapgene|genbank)\b/,
  /(?:\.dna|\.gbk?|\.gb|snapgene|genbank).{0,40}(?:图谱|画|成图|绘制|图片)/,
  /(?:画|绘制|生成|打开).{0,40}(?:\.dna|\.gbk?|\.gb|snapgene|genbank|质粒).{0,20}(?:图谱|图|地图)/,
];
const AB1_VERIFY_PATTERNS = [
  /\.ab1\b.{0,80}\b(?:compare|reference|verify|align|mismatch|disagree|check)\b/,
  /\b(?:compare|verify|check|align)\b.{0,80}\.ab1\b/,
  /\b(?:chromatogram|capillary trace|sanger trace)\b/,
];
const FASTQ_QC_PATTERNS = [
  /\b(?:quality\s+(?:report|statistics?|metrics?|scores?|profile|control)|qc|q30|per-read|per-base)\b.{0,40}\b(?:fastq|reads?)\b/,
  /\b(?:fastq|reads?)\b.{0,40}\b(?:quality\s+(?:report|statistics?|metrics?|scores?|profile|control)|qc|q30|per-read|per-base)\b/,
];
const EXTRACT_PATTERNS = [
  /\b(?:pull(?:ing)? out|extract(?:ing)?|take|cut out)\b.{0,40}\b(?:positions?|coordinates?|region|subsequence|bases?|nt)\b/,
  /(?:提取|截取|取出|切出).{0,20}(?:位置|坐标|片段|区域)/,
  /按.{0,6}(?:特征|注释|基因).{0,8}(?:名称|名)?.{0,10}(?:提取|提出来|取出|抽取|抽出)/,
  /(?:特征|注释|基因|cds).{0,15}(?:提取|提出来|取出|抽取|抽出)/,
  /\b(?:extract|pull out|take out|fetch|get)\b.{0,40}\b(?:cds|gene|feature|promoter|region|domain)\b.{0,40}\b(?:name|annotation|feature)\b/,
];
const CHART_PATTERNS = [
  /\b(?:volcano|heat ?map|box ?plot|boxplot|violin|histogram|bar chart|scatter|line chart)\b/,
  /(?:火山图|热图|热力图|箱线图|小提琴图|直方图|柱状图|条形图|散点图|折线图)/,
];
const TABLE_PATTERNS = [
  /\.(?:csv|tsv)\b/,
  /\b(?:table|data file)\b/,
];
const SITE_EDIT_PATTERNS = [
  // `保持...蛋白` is bounded on purpose: the old `.*` ran from every 保持 to the
  // end of the message, which was quadratic on a long CJK message (e.g. a
  // 32 KB run of 保持 took ~0.7 s). A protein-preserving request names the two
  // words close together, and CONCEPT_DEFS' protein-unchanged rule already
  // matches 保持.{0,12}蛋白质? for evidence; this suppression only needs the
  // local span. Keep the two bounds in sync if the wording widens.
  /(?:同义|沉默|静默|不改变蛋白|不改变蛋白质|保持.{0,20}蛋白|without changing the protein|same protein)/,
  /\b(?:protein|amino[- ]acid).{0,60}\b(?:same|unchanged)\b/,
];
const MUTAGENESIS_PATTERNS = [
  /\bsite-directed\b/,
  /\b(?:change|mutate|substitut(?:e|ion)|replace|edit)\b.{0,50}\b(?:position|residue|base|nucleotide|nt|codon|amino[- ]acid)\b/,
  /\b[a-z]\d{1,5}[a-z]\b/,
  /(?:定点突变|点突变|突变引物)/,
];
const ALIGNED_CONTEXT_PATTERNS = [
  /already aligned.{0,80}\b(?:trim|remove|gap|consensus)/,
  /已经对齐.{0,80}(?:gap|去掉|修剪|一致)/,
  /(?:不用重新做多序列比对|不用重新比对|无需重新比对)/,
  /(?:这份|这个|该).{0,12}(?:多序列)?比对.{0,160}(?:保守|可变|一致|consensus)/,
  /\b(?:this|the|provided|given)\s+(?:multiple\s+)?alignment\b.{0,160}\b(?:conserved|variable|consensus)\b/,
];
const DOUBLE_DIGEST_PATTERNS = [
  ...TWO_ENZYME_DIGEST_PATTERNS,
  /\bdouble[- ]digest\b/,
  /双酶切/,
];
const STANDARD_CURVE_PATTERNS = [
  /\b(?:standard curve|amplification efficiency|qpcr efficiency)\b.{0,160}\b(?:ct|cq|slope|dilution|efficiency)\b/,
];
const PROTEIN_CHARGE_PATTERNS = [
  /\b(?:net charge|charge)\b.{0,40}\b(?:ph|pka)\b.{0,60}\b(?:curve|plot|changes?|var(?:y|ies)|draw)\b/,
  /(?:净电荷|电荷).{0,20}(?:ph|pka).{0,40}(?:变化|曲线|画|随)/,
  /(?:净电荷|电荷).{0,15}随.{0,10}ph/,
];
const EXPLICIT_FRAGMENTS_GEL_PATTERNS = [
  /\d+\s*(?:bp)?\s*[、,，]\s*\d+\s*(?:bp)?[\s\S]{0,120}(?:虚拟.{0,6}凝胶|凝胶图|virtual.{0,10}gel)/,
  /(?:virtual.{0,10}gel|虚拟.{0,6}凝胶|凝胶图)[\s\S]{0,120}\d+\s*(?:bp)?\s*[、,，]\s*\d+/,
];
const FASTQ_TRIM_PATTERNS = [
  /\b(?:remove|trim|cut|strip)\b.{0,60}\b(?:adapters?|low[- ]quality|tails?|primers?)\b.{0,80}\b(?:fastq|reads?)\b/,
  /\b(?:fastq|reads?)\b.{0,80}\b(?:trim|remove|adapter)\b/,
  /(?:去掉|切除|修剪|去除).{0,30}(?:接头|低质量).{0,40}(?:fastq|读段)/,
];
const CONSERVATION_PATTERNS = [
  /\bconserved\s+columns?\b/,
  /\b(?:which|what)\b.{0,30}\bcolumns\b.{0,30}\b(?:conserved?|variable)\b/,
  /\bconservation\s+(?:scores?|profile|analysis)\b/,
  /保守性得分|保守的列|可变列|哪些列.{0,6}保守/,
];

const SUPPRESSIONS = [
  {
    id: 'map-from-file',
    tools: ['molbio_parse_snapgene', 'molbio_parse_genbank', 'molbio_plasmid_map'],
    when: [MAP_INTENT_PATTERNS],
  },
  {
    id: 'ab1-verify',
    tools: ['molbio_parse_snapgene', 'molbio_parse_genbank', 'molbio_plasmid_map_file'],
    when: [AB1_VERIFY_PATTERNS],
  },
  {
    id: 'fastq-qc',
    tools: ['molbio_fasta_fastq'],
    when: [FASTQ_QC_PATTERNS],
    unless: [/\b(?:convert|conversion|per-entry|to fasta)\b/, /\bfasta\b/],
  },
  {
    id: 'extract-region',
    tools: ['molbio_fasta_fastq'],
    when: [EXTRACT_PATTERNS],
    unless: [/\b(?:entries|records|ids?|headers?|convert)\b/],
  },
  {
    id: 'chart-from-table',
    tools: ['molbio_qpcr_analysis'],
    when: [[...CHART_PATTERNS, ...TABLE_PATTERNS]],
    unless: [/\b(?:ct|cq|delta[- ]?delta?)\b/],
  },
  {
    id: 'site-edit',
    tools: ['molbio_restriction_sites'],
    when: [SITE_EDIT_PATTERNS],
  },
  {
    id: 'mutagenesis-primers',
    tools: ['molbio_design_primers'],
    when: [MUTAGENESIS_PATTERNS],
  },
  {
    id: 'alignment-cleanup',
    tools: ['molbio_align', 'molbio_msa_align'],
    when: [ALIGNED_CONTEXT_PATTERNS],
  },
  {
    id: 'double-digest-specific',
    tools: ['molbio_restriction_sites'],
    when: [DOUBLE_DIGEST_PATTERNS],
  },
  {
    id: 'standard-curve',
    tools: ['molbio_lab_math', 'molbio_qpcr_analysis'],
    when: [STANDARD_CURVE_PATTERNS],
    unless: [/\b(?:delta[- ]?delta?|ddct|fold change|reference gene|housekeeping)\b/],
  },
  {
    id: 'protein-charge-curve',
    tools: ['molbio_protein_props'],
    when: [PROTEIN_CHARGE_PATTERNS],
  },
  {
    id: 'explicit-fragments-gel',
    tools: ['molbio_restriction_sites', 'molbio_double_digest'],
    when: [EXPLICIT_FRAGMENTS_GEL_PATTERNS],
  },
  {
    id: 'fastq-trim',
    tools: ['molbio_fasta_fastq', 'molbio_fastq_qc'],
    when: [FASTQ_TRIM_PATTERNS],
  },
  {
    id: 'conservation-specific',
    tools: ['molbio_alignment_postprocess'],
    when: [CONSERVATION_PATTERNS],
  },
];

function anyMatch(normalized, patterns) {
  return patterns.some((pattern) => pattern.test(normalized));
}

/**
 * Suppress targets that are only an incidental lower-level step for the
 * request's action. Input/output are resolved score entries (with .name).
 */
export function applySuppressions(normalized, scored) {
  const blocked = new Set();
  for (const rule of SUPPRESSIONS) {
    const triggers = rule.when.some((group) => Array.isArray(group) ? anyMatch(normalized, group) : group.test(normalized));
    if (!triggers) continue;
    if (rule.unless !== undefined && anyMatch(normalized, rule.unless)) continue;
    for (const tool of rule.tools) blocked.add(tool);
  }
  if (blocked.size === 0) return scored;
  return scored.filter((entry) => !blocked.has(entry.name));
}
