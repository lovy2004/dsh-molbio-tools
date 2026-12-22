/**
 * dsh-molbio-tools/tools/prefetch.mjs
 *
 * Pure, offline-first prefetch predictors for direct user messages.
 *
 * This module does not register a hook, touch agent state, read files, or call a
 * model. Two layers share this module:
 *  - `scoreToolboxes` / `predictToolboxes`: group ids; used by the on-demand
 *    runtime's `prefetchMode: 'rule'` experiment.
 *  - `scoreTools` / `predictTools`: concrete molbio_* names; used by the
 *    runtime's `prefetchMode: 'tools'` and the zero-starter configuration.
 *
 * The group cue table targets HIDDEN capabilities, not starter capabilities, so
 * that `prefetchMode: 'rule'` does not pull in a whole group for a query that a
 * starter tool already covers. The tool-level table covers all 73 tools and
 * uses its own TOOL_PREFETCH_MIN_SCORE. Scores are additive in both layers.
 */

import { TOOLBOXES } from './toolboxes.mjs';

export const PREFETCH_MIN_SCORE = 4;
export const PREFETCH_DEFAULT_LIMIT = 2;
const MAX_TEXT_CHARS = 32000;

const TOOLBOX_INDEX = new Map(TOOLBOXES.map((box, index) => [box.id, index]));
const ASCII_ONLY = /^[\x00-\x7F]+$/;
const ASCII_WORD_CHAR = /[A-Za-z0-9_]/;

/**
 * Each tier is [weight, terms]. A term occurs at most once per group. English
 * terms are matched at ASCII word boundaries; CJK terms are substrings. The
 * vocabulary is deliberately bilingual because real prompts are not all English.
 */
const CUE_WEIGHTS = Object.freeze({
  sequence: [
    [5, ["restriction map", "restriction-site map", "dotplot", "dot plot", "self dotplot", "self dot plot", "contaminat", "vector backbone", "adapter signature", "nextera", "gff3", "feature export", "sequence edit", "sequence editing", "rotate the sequence", "rotate sequence", "限制酶图谱", "限制性酶切图谱", "酶切图谱", "点阵图", "对角点图", "载体污染", "载体骨架", "接头污染", "污染筛查", "特征导出", "注释导出", "序列编辑", "旋转序列", "序列旋转"]],
    [4, ["restriction sites", "inverted repeats", "adapter signatures", "gff", "contamination screen", "限制性酶切位点", "限制酶位点", "反向重复", "接头序列", "污染检测"]],
    [3, ["restriction site", "酶切位点"]],
  ],
  primers: [
    [5, ["taqman", "hydrolysis probe", "mgb probe", "multiplex pcr", "multiplex", "primer dimer", "primer dimers", "unintended annealing", "duplex thermodynamics", "duplex thermo", "primer check", "structurally worrying", "水解探针", "引物二聚体", "引物检查", "跨内含子", "双链热力学", "外显子连接", "已订购的引物", "已经订购的引物"]],
    [4, ["mgb", "exon-exon", "exon junction", "splice junction", "intron", "hairpin", "entropy", "enthalpy", "good together", "already ordered", "探针", "多重pcr", "多重扩增", "误退火", "发夹", "热力学", "引物质量", "这两条引物", "内含子", "剪接"]],
    [3, ["annealing temperature", "delta g", "probe", "these two primers", "二聚体", "焓", "熵", "退火温度"]],
  ],
  plasmids: [
    [5, ["plasmid map", "circular map", "snapgene", "genbank", ".dna", ".gb", ".gbk", "质粒图谱", "质粒图", "环状图谱", "环状质粒", "质粒图谱文件"]],
    [4, ["annotated features", "parse both", "plasmid name", "genbank file", "snapgene file", "注释特征", "解析两个文件", "质粒名称", "环状质粒图"]],
    [3, ["accession", "登录号"]],
  ],
  cloning: [
    [5, ["mutagenesis", "quikchange", "site-directed", "cloning primers", "cloning primer", "cloning reaction", "restriction cloning", "ligate", "ligated", "ligation", "golden gate", "golden-gate", "silent mutation", "silent site", "silent-site", "without changing the protein", "extract region", "pull the region", "region extraction", "定点突变", "突变引物", "克隆引物", "克隆反应", "酶切连接", "金门克隆", "同义突变", "沉默突变", "静默突变", "不改变蛋白", "提取区域", "片段提取", "截取序列", "截取片段", "取出片段", "连接反应", "克隆构建", "连接酶"]],
    [4, ["silent", "silently", "silent-site mutagenesis", "gibson", "提取片段", "吉布森"]],
    [3, ["subsequence", "同义", "定点"]],
    [2, ["cloning", "克隆"]],
  ],
  sequencing: [
    [5, ["expected band pattern", "band pattern", "virtual gel", "ladder gel", "expected gel", "gel image", "amplification efficiency", "amplification curve", "melt curve", "melting curve", "bar chart", "scatter chart", "box plot", "boxplot", "line chart", "histogram", "violin plot", "volcano plot", "heatmap", "contig", "allele frequency", "editing outcome", "预期条带", "条带分布", "条带图", "虚拟凝胶", "凝胶图", "凝胶电泳图", "扩增效率", "扩增曲线", "熔解曲线", "溶解曲线", "柱状图", "条形图", "散点图", "箱线图", "折线图", "直方图", "小提琴图", "火山图", "热图", "热力图", "重叠群", "等位基因频率", "编辑结果", "编辑结局", "编辑产物"]],
    [4, ["standard curve", "threshold cq", "4-parameter logistic", "four-parameter logistic", "melt peak", "alleles", "allele", "sanger reads", "overlap-layout", "标准曲线", "阈值cq", "四参数logistic", "4参数logistic", "熔解峰", "等位基因", "序列拼接"]],
    [3, ["expected band", "protein effect", "sanger read", "重叠群拼接"]],
  ],
  protein: [
    [5, ["peptide", "isoelectric point", "extinction coefficient", "trypsin", "monoisotopic", "helical wheel", "amphipathic", "hydropathy", "kyte-doolittle", "codon optimi", "optimize this coding sequence", "post-translational", "instability index", "low-complexity", "signal peptide", "antigenic", "kolaskar", "多肽", "等电点", "消光系数", "胰蛋白酶", "单同位素", "螺旋轮", "两亲性", "疏水性", "跨膜片段", "密码子优化", "翻译后修饰", "不稳定指数", "低复杂度", "信号肽", "抗原性", "抗原表位"]],
    [4, ["molecular weight", "hydrophobic moment", "gravy", "transmembrane", "net charge", "ptm", "glycosylation", "cleavable", "epitope", "a280", "charge changes with ph", "分子量", "疏水矩", "跨膜", "净电荷", "糖基化", "可裂解", "表位"]],
    [3, ["protein", "amino acid", "pka", "蛋白质", "蛋白", "氨基酸", "肽"]],
  ],
  alignment: [
    [5, ["multiple sequence alignment", "multiple alignment", "align these", "sequence logo", "gap-heavy", "column trimming", "fastq to fasta", "per-entry statistics", "fasta statistics", "batch summary", "batch report", "batch-report", "batch analysis", "多序列比对", "多序列对齐", "序列标识", "序列logo", "缺口修剪", "空位修剪", "列修剪", "逐条统计", "fasta统计", "批量汇总", "批量分析", "批量统计", "批量处理"]],
    [4, ["msa", "alignment", "conserved", "conservation", "conserved columns", "consensus sequence", "consensus", "information content", "gap columns", "pairwise matrix", "保守性", "保守列", "一致序列", "共识序列", "信息含量", "信息量", "缺口列", "空位列", "两两一致性", "一致性矩阵", "逐列覆盖度"]],
    [3, ["pairwise identity", "batch", "conserved column", "覆盖度归一化", "fasta"]],
  ],
  crispr: [
    [5, ["crispr", "spcas9", "sacas9", "cas9", "cas12a", "cas12", "cas13a", "cas13", "grna", "guide rna", "guide rnas", "protospacer", "crrna", "脱靶", "向导rna", "导向rna", "原间隔序列", "原间隔"]],
    [4, ["off-target", "off target"]],
    [3, ["pam", "pfs", "基因编辑", "crispr-cas"]],
  ],
  records: [
    [5, ["literature", "search the literature", "literature search", "pubmed", "bibtex", "reading library", "lab notebook", "experiment log", "文献", "检索文献", "查文献", "阅读库", "文献库", "实验方案", "实验记录", "实验日志", "实验本", "论文", "参考文献"]],
    [4, ["abstracts", "pmid", "bibliography", "protocol", "paper", "papers", "摘要", "协议", "笔记本", "文献检索"]],
    [3, ["abstract", "paper library", "bib", "笔记本记录"]],
  ],
  bench: [
    [5, ["amplifies the template", "amplify the template", "amplifies this template", "in-silico pcr", "in silico pcr", "pcr simulation", "simulate pcr", "codon adaptation index", "effective number of codons", "rare codons", "codon usage", "phylogenetic", "phylogeny", "neighbour joining", "neighbor joining", "newick", "low-quality tail", "poly-g", "trimmed.fq", "trim reads", "电子pcr", "模拟pcr", "密码子适应指数", "有效密码子数", "稀有密码子", "密码子使用", "密码子偏好", "系统发育", "系统发生", "邻接法", "进化树", "聚类树", "低质量尾", "引物切除", "去接头", "测序接头"]],
    [4, ["gc3", "product size", "trim", "质量修剪", "接头切除", "修剪", "产物大小"]],
    [3, ["illumina"]],
  ],
});

for (const id of Object.keys(CUE_WEIGHTS)) {
  if (!TOOLBOX_INDEX.has(id)) throw new TypeError(`prefetch cues: unknown toolbox id "${id}"`);
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compileCues(tiers) {
  return Object.freeze(tiers.flatMap(([weight, terms]) => terms.map((term) => {
    const needle = term.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
    // `\b` is only true next to a word character. Punctuation-leading or
    // punctuation-trailing cues such as `.dna` and `gc%` therefore missed the
    // common `Open this .dna file` / `What is the GC%?` spellings. Anchor only
    // the word-character ends and leave a literal punctuation end unanchored.
    const left = ASCII_WORD_CHAR.test(needle[0] ?? '') ? '(?<![A-Za-z0-9_])' : '';
    const right = ASCII_WORD_CHAR.test(needle.at(-1) ?? '') ? '(?![A-Za-z0-9_])' : '';
    return Object.freeze({
      term,
      weight,
      needle,
      regex: ASCII_ONLY.test(needle) ? new RegExp(left + escapeRegex(needle) + right) : undefined,
    });
  })));
}

const CUE_RULES = Object.freeze(Object.entries(CUE_WEIGHTS).map(([id, tiers]) => ({
  id,
  cues: compileCues(tiers),
})));

function normalizeText(text) {
  return text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, MAX_TEXT_CHARS);
}

/**
 * Score every toolbox for a message. Returned groups are ordered by score, then
 * by TOOLBOXES declaration order. `matched` is diagnostic output for replay and
 * tests; only `id` and `score` are part of the predictor contract.
 *
 * @param {string} text
 * @returns {{ id: string, score: number, matched: string[] }[]}
 */
export function scoreToolboxes(text) {
  if (typeof text !== 'string') throw new TypeError('prefetch: text must be a string');
  const normalized = normalizeText(text);
  if (normalized === '') return [];
  const scored = [];
  for (const group of CUE_RULES) {
    let score = 0;
    const matched = [];
    for (const cue of group.cues) {
      const hit = cue.regex === undefined ? normalized.includes(cue.needle) : cue.regex.test(normalized);
      if (hit) {
        score += cue.weight;
        matched.push(cue.term);
      }
    }
    if (score > 0) scored.push({ id: group.id, score, matched });
  }
  scored.sort((a, b) => b.score - a.score || TOOLBOX_INDEX.get(a.id) - TOOLBOX_INDEX.get(b.id));
  return scored;
}

/**
 * Return the toolbox ids whose score reaches minScore, highest first.
 *
 * @param {string} text
 * @param {{ limit?: number, minScore?: number }} [options]
 * @returns {string[]}
 */
export function predictToolboxes(text, options = {}) {
  const limit = options.limit ?? PREFETCH_DEFAULT_LIMIT;
  const minScore = options.minScore ?? PREFETCH_MIN_SCORE;
  if (!Number.isInteger(limit) || limit < 0) throw new TypeError('prefetch: limit must be a non-negative integer');
  if (!Number.isFinite(minScore)) throw new TypeError('prefetch: minScore must be a finite number');
  return scoreToolboxes(text).filter(({ score }) => score >= minScore).slice(0, limit).map(({ id }) => id);
}

/**
 * Tool-level cues. Same tier format as CUE_WEIGHTS; terms are matched against
 * normalized user text. These rank concrete molbio_* tools for the prefetch
 * experiment; the group-level score above is intentionally left unchanged.
 * The table is curated from tool descriptions and common phrasings, not learned.
 */
const TOOL_CUE_WEIGHTS = Object.freeze({
  reverse_complement: [[5,["reverse complement","reverse-complement","revcomp","互补链","反向互补"]],[3,["complement"]]],
  gc_content: [[5,["gc content","gc percent","gc percentage","gc%","gc含量","gc比例","gc百分比"]]],
  translate: [[5,["translate","translation","open reading frame","open reading frames","orf","reading frames","reading frame","翻译","开放阅读框"]]],
  enzyme_lookup: [[5,["recognition sites","recognition site","cut geometry","overhang","enzyme lookup","酶目录","识别位点","识别序列","黏性末端","突出端"]],[3,["recognition sequence","how many bases away"]]],
  methylation_check: [[5,["methylation","dam or dcm","dam/dcm","dam","dcm","甲基化"]],[3,["blocks a restriction digest"]]],
  double_digest: [[10,["buffer compatibility"]],[5,["double digest","double-digest","same buffer","share a buffer","shared buffer","compatible buffer","双酶切","缓冲液兼容","share a reaction buffer","reaction buffer"]],[3,["two enzymes","both enzymes"]],[5,["缓冲液通用","共用一个缓冲液"]]],
  design_primers: [[5,["design one qpcr primer pair","design pcr primer pairs","design primer pairs","design primer pair","qpcr primer pair","design primers","引物设计","设计引物"]],[4,["primer pair on this template"]],[3,["primer pair"]],[5,["设计qpcr引物"]],[5,["qpcr引物","qpcr 引物","pcr引物","pcr 引物","引物对","一对引物","设计一对引物","设计一对 qpcr 引物"]]],
  fastq_qc: [[5,["fastq qc","read-level qc","per-base quality","q30","read quality","fastq质量","测序质量"]],[4,["quality of the last one","quality report","mean quality","质量报告"]],[5,["fastq质控","测序质控","碱基质量"]]],
  gc_composition: [[5,["gc composition","cpg island","gc skew","gc content by window","gc profile","组成分析","cpg岛","gc偏斜"]],[4,["composition analysis"]],[3,["composition"]],[5,["gc组成","gc组成分析"]]],
  lab_math: [[5,["dilution","dilute","molarity","copy number","stock solution","working solution","10x stock","计算稀释","摩尔浓度","拷贝数","稀释"]],[3,["microlitres","microliters"]],[5,["稀释计算"]]],
  qpcr_analysis: [[5,["ct values","ct value","delta-delta ct","delta delta ct","△△ct","ΔΔCt","delta-ct","fold change","fold-change","qpcr analysis","定量pcr"]],[4,["reference gene","housekeeping"]],[5,["ct值","δδct","定量pcr分析"]]],
  align: [[5,["align the read","align read","align against reference","pairwise alignment","smith-waterman","needleman-wunsch","identity percentage","比对"]],[4,["align","mismatch","read against the reference"]],[5,["序列比对","比对到参考"]]],
  unique_cutters: [[5,["unique cutters","unique cutter","single cutter","single restriction digest","linearise","linearize","one cut","only cuts once","only one site","单切酶","单一切点","线性化","单一酶切"]],[3,["cuts once"]]],
  verify_sanger: [[5,["verify sanger","sanger read against","sanger result","sanger verify",".ab1","ab1","chromatogram","测序验证","测序结果","sanger验证","sanger read"]],[4,["测序峰图","测序"]],[5,["测序结果验证"]]],
  restriction_sites: [[5,["restriction map","restriction-site map","restriction sites","restriction site","find restriction","restriction digest","restriction enzyme sites","限制酶图谱","酶切图谱","限制性位点"]],[3,["where each enzyme cuts","cut positions"]],[5,["限制性酶切图谱","限制酶位点","限制性酶切位点","限制酶切位点","酶切位点","限制酶切图谱"]]],
  contamination_screen: [[5,["contamination","contaminated","vector backbone","adapter signature","nextera","illumina adapter","污染","载体污染"]],[3,["adapter","illumina"]],[5,["载体骨架","接头污染","接头序列","污染筛查"]]],
  dotplot: [[5,["dotplot","dot plot","self dotplot","inverted repeats","direct repeats","点阵图"]],[5,["对角点图","反向重复","重复结构"]]],
  feature_export: [[5,["gff3","gff","feature export","export this toy annotation","annotation as","bed format","导出注释","特征导出"]],[4,["export"]],[5,["注释导出","gff3文件"]]],
  sequence_edit: [[5,["rotate the sequence","rotate sequence","sequence edit","sequence editing","旋转序列","序列编辑","split or join"]],[3,["rotate","sequence surgery"]],[5,["序列旋转","序列操作"]]],
  primer_tm: [[5,["primer melting","melting temperature of","primer tm","引物tm","引物熔解温度"]],[3,["tm of"]],[5,["引物温度"]]],
  primer_check: [[5,["primer check","already ordered","structurally worrying","any good together","primer pair quality","引物检查","引物质量"]],[4,["flag anything structurally","good together"]],[3,["these two primers"]],[5,["引物评估","引物配对检查"]]],
  duplex_thermo: [[5,["duplex thermo","duplex thermodynamics","enthalpy and entropy","δg at 37","dg at 37","hairpin or dimeris","双链热力学","焓和熵"]],[3,["hairpin","dimerises","delta g"]],[5,["双链热力学分析","二聚体热力学"]]],
  design_intron_primers: [[5,["exon-exon junction","exon-exon","exon junction","intron","splice junction","spliced amplicon","跨内含子","外显子连接"]],[4,["genomic dna","spliced","exon"]],[3,["junction"]],[5,["跨内含子引物","外显子-外显子","剪接位点"]]],
  design_taqman: [[5,["taqman","hydrolysis probe","mgb probe","mgb assay","mgb","水解探针","taqman探针"]],[4,["probe"]],[5,["荧光探针","taqman测定","mgb探针"]]],
  multiplex_check: [[5,["multiplex","primer dimer","unintended annealing","annealing temperature for the panel","多重pcr","引物二聚体","多重扩增"]],[4,["primer dimers","interfere","引物互扰"]],[5,["多重引物","误退火","非特异退火"]]],
  qpcr_curve: [[5,["amplification curve","melt curve","melting curve","melt peak","4-parameter logistic","four-parameter logistic","threshold cq","second-derivative cq","扩增曲线","熔解曲线","熔解峰","溶解曲线","四参数逻辑"]],[3,["fluorescence","cq","96-well","plate setup"]],[5,["荧光曲线","4参数逻辑","cq值"]]],
  qpcr_efficiency: [[5,["standard curve","amplification efficiency","efficiency of the assay","qpcr efficiency","扩增效率","标准曲线"]],[3,["efficiency"]],[5,["qpcr效率","qpcr扩增效率"]]],
  plot: [[5,["bar chart","scatter chart","box plot","boxplot","line chart","histogram","violin plot","volcano plot","heatmap","heat map","折线图","柱状图","散点图","箱线图","直方图","小提琴图","火山图","热图"]],[3,["plot"]],[5,["条形图","热力图","画图"]]],
  virtual_gel: [[5,["virtual gel","ladder gel","expected band pattern","band pattern","gel image","gel electrophoresis","1 kb ladder","虚拟凝胶","预期条带","凝胶图"]],[4,["gel"]],[3,["bands"]],[5,["条带图","条带分布","凝胶电泳图","凝胶条带"]]],
  sanger_assemble: [[5,["sanger assemble","overlap-layout","sanger组装","序列拼接","重叠群"]],[4,["contig","minimum overlap","assemble three"]],[3,["assemble"]],[5,["拼接序列","组装测序读段","测序拼接"]]],
  editing_outcome: [[5,["editing outcome","editing_outcome","alleles","allele frequency","cluster all reads","protein effect","编辑结果","等位基因"]],[4,["allele","cluster"]],[5,["编辑结局","编辑产物","等位基因频率","突变等位基因"]]],
  parse_genbank: [[5,["genbank","puc118.gb","genbank flatfile",".gb",".gbk","解析genbank"]],[4,["accession"]],[5,["genbank文件","genbank格式","登录号"]]],
  parse_snapgene: [[5,["snapgene",".dna","puc118.dna","snapgene文件"]],[3,["dna file"]],[5,["dna文件"]]],
  plasmid_map: [[5,["plasmid map","circular plasmid map","circular map","plasmid map draw","质粒图谱","环状图谱"]],[4,["render a circular","circular plasmid"]],[5,["质粒图","质粒图谱绘制","环状质粒图"]]],
  plasmid_map_file: [[8,["plasmid map file"]],[5,["circular map of puc118.dna","draw me a circular map of puc118.dna","map from puc118.dna"]],[5,["质粒图谱文件","从质粒文件画图","读取质粒文件画图"]]],
  clone_simulate: [[5,["simulate a restriction cloning","clone simulate","final plasmid","克隆模拟","模拟克隆"]],[4,["insert into","restriction cloning reaction"]],[3,["simulate"]],[5,["模拟克隆反应","重组克隆模拟"]]],
  golden_gate: [[5,["golden gate","golden-gate","bsai","金门克隆"]],[5,["金门组装","bsai组装"]]],
  clone_primers: [[5,["cloning primers","cloning primer","add the sites","protection bases","克隆引物"]],[4,["cloning primers to amplify","add restriction sites"]],[5,["克隆引物设计","克隆用引物"]]],
  mutagenesis_primers: [[5,["quikchange","site-directed mutagenesis","change the a at position","突变引物","定点突变"]],[4,["mutagenesis primers","mutagenesis primer"]],[3,["mutagenesis"]],[5,["诱变引物","定点突变引物"]]],
  silent_site_mutagenesis: [[5,["silent mutation","silent site","silent-site","without changing the protein","synonymous mutation","同义突变","沉默突变","静默突变"]],[4,["silent","synonymous"]],[3,["remove the site"]],[5,["不改变蛋白"]]],
  extract_region: [[5,["extract region","pull the region","region from position","提取区域","截取序列","子序列"]],[4,["subsequence","region extract"]],[5,["区域提取","截取片段","取出片段"]]],
  protein_props: [[5,["molecular weight","isoelectric point","extinction coefficient","a280","protein props","蛋白性质","分子量","等电点","消光系数"]],[4,["physico-chemical"]],[5,["蛋白质性质"]]],
  protein_charge: [[5,["charge changes with ph","charge curve","net charge","pka set","电荷曲线","净电荷","电荷随ph"]],[4,["isoelectric point"]],[3,["pka"]]],
  peptide_digest: [[5,["trypsin","monoisotopic","mass spectrometry","peptide digest","胰蛋白酶","肽段消化","单同位素"]],[4,["digest"]],[5,["肽段酶切","单同位素质量","质谱分析"]]],
  codon_optimize: [[5,["codon optimi","optimize this coding sequence","优化密码子","密码子优化"]],[4,["e. coli expression","ecoli expression"]]],
  helical_wheel: [[5,["helical wheel","amphipathic","hydrophobic moment","螺旋轮","两亲性","疏水矩"]],[3,["wheel"]],[5,["螺旋轮图"]]],
  hydropathy_plot: [[5,["hydropathy","kyte-doolittle","gravy","疏水性","跨膜"]],[4,["transmembrane"]],[5,["疏水图","疏水曲线","跨膜片段","跨膜区"]]],
  protein_features: [[5,["ptm","post-translational","low-complexity","instability index","翻译后修饰","不稳定指数","低复杂度"]],[3,["protein features"]],[5,["蛋白特征","蛋白质特征"]]],
  signal_peptide: [[5,["signal peptide","cleavable signal","信号肽"]],[4,["cleavable"]],[3,["cleavage position"]],[5,["信号肽序列","裂解位点"]]],
  antigenicity: [[5,["antigenicity","kolaskar","抗原性","抗原表位"]],[4,["surface-exposed","antigenic"]],[5,["表面暴露"]]],
  msa_align: [[5,["align these three","multiple sequence alignment","multiple alignment","msa","多序列比对"]],[4,["align these","pairwise identity"]],[3,["align"]],[5,["多序列对齐","多序列匹配","多重序列比对"]]],
  conservation: [[5,["fraction of conserved","which positions vary","conservation","conserved columns","保守性","保守列"]],[4,["conserved"]],[5,["保守位点","保守分析"]]],
  alignment_postprocess: [[5,["alignment postprocess","gap-heavy","column trimming","trim columns","mean coverage","consensus sequence","比对后处理"]],[4,["alignment","consensus"]],[3,["gap"]],[5,["缺口修剪","空位修剪","列修剪","一致序列","共识序列","逐列覆盖度"]]],
  sequence_logo: [[5,["sequence logo","information content","序列标识","序列logo"]],[3,["logo"]],[5,["序列标志","信息量","信息含量"]]],
  fasta_fastq: [[5,["fasta","fastq","per-entry statistics","convert the fastq","fastq to fasta"]],[4,["sequence files","entry statistics"]],[5,["序列文件转换","fastq转fasta","逐条统计","fasta统计"]]],
  batch_analyze: [[5,["batch summary","batch analysis","batch-report","批量汇总","批量分析"]],[4,["batch report"]],[3,["batch"]],[5,["批量统计","批量处理","批量报告"]]],
  grna_design: [[5,["crispr","spcas9","sacas9","cas9","cas12a","cas12","cas13a","cas13","grna","guide rna","guide rnas","protospacer","crrna","脱靶","向导rna","导向rna"]],[4,["pam","pfs","off-target"]],[3,["guide"]],[5,["原间隔序列","脱靶分析","基因编辑"]]],
  pubmed_search: [[5,["search the literature","search pubmed","pubmed search","literature search","检索文献"]],[4,["literature","pubmed"]],[3,["abstracts"]],[5,["文献检索","搜索文献","pubmed检索"]]],
  pubmed_abstract: [[5,["pull the abstracts","pubmed abstract","abstracts for the papers","摘要","文献摘要"]],[4,["abstracts"]],[3,["pmid"]]],
  paper_export_bibtex: [[5,["bibtex","export the library","literature library export","导出bibtex"]],[5,["导出文献库","参考文献导出"]]],
  paper_add: [[5,["add this paper","build me a small reading library","添加文献"]],[5,["加入文献","加入这篇论文"]]],
  paper_list: [[5,["list the library","list papers","paper list","列出文献"]],[5,["文献列表","列出论文"]]],
  paper_update: [[5,["attach a note","update the paper","paper update","更新文献"]],[4,["note saying"]],[5,["添加笔记","文献备注","给文献加笔记"]]],
  paper_remove: [[5,["remove the paper","paper remove","删除文献"]],[5,["移除文献","删除论文"]]],
  protocol_add: [[10,["save a protocol","add a protocol","协议添加","保存实验方案"]],[5,["保存方案","新增方案","添加实验方案","保存协议"]]],
  protocol_list: [[5,["list protocols","protocol list","protocol library","列出实验方案"]],[4,["read both libraries"]],[3,["protocol"]],[5,["列出方案","实验方案列表","方案列表"]]],
  protocol_update: [[5,["relabel its category","update the protocol","protocol update","更新实验方案"]],[4,["relabel"]],[5,["更新方案","修改方案","更改分类"]]],
  experiment_log: [[10,["log today's experiment"]],[5,["experiment log","log an experiment","记录实验","实验记录"]],[4,["today's experiment"]],[5,["实验日志","记下实验"]]],
  experiment_list: [[5,["list experiments","experiment list","experiment library","列出实验记录"]],[4,["read both libraries"]],[5,["列出实验","实验列表","实验记录列表"]]],
  fastq_trim: [[5,["trim","trimmed.fq","low-quality tail","poly-g","adapter","质量修剪","去接头","低质量尾"]],[5,["修剪","测序接头","接头切除"]]],
  codon_usage: [[5,["codon adaptation index","effective number of codons","gc3","rare codons","codon usage","密码子适应指数","有效密码子数","稀有密码子"]],[5,["密码子使用","密码子偏好"]]],
  phylogenetic_tree: [[5,["phylogenetic tree","neighbour joining","neighbor joining","newick","系统发育","系统发生","邻接法","进化树"]],[4,["phylogeny","topology","p-distances"]],[5,["聚类树","系统发育树","系统发生树"]]],
  pcr_simulate: [[5,["amplifies the template","primer pair amplifies","in-silico pcr","in silico pcr","pcr simulation","product size","模拟pcr"]],[4,["simulate pcr"]],[3,["pcr"]],[5,["电子pcr","pcr模拟","产物大小","引物扩增"]]],
});

const TOOL_CUE_RULES = Object.freeze(Object.entries(TOOL_CUE_WEIGHTS).map(([suffix, tiers], order) => ({
  name: suffix.startsWith('molbio_') ? suffix : 'molbio_' + suffix,
  order,
  cues: compileCues(tiers),
})));

export const TOOL_PREFETCH_MIN_SCORE = 5;
export const TOOL_PREFETCH_DEFAULT_LIMIT = 2;

/**
 * Score every concrete tool for a message. `matched` is diagnostic output;
 * `name` is the full molbio_* name. Ties keep the cue-table declaration order.
 *
 * @param {string} text
 * @returns {{ name: string, score: number, matched: string[] }[]}
 */
export function scoreTools(text) {
  if (typeof text !== 'string') throw new TypeError('prefetch: text must be a string');
  const normalized = normalizeText(text);
  if (normalized === '') return [];
  const scored = [];
  for (const tool of TOOL_CUE_RULES) {
    let score = 0;
    const matched = [];
    for (const cue of tool.cues) {
      const hit = cue.regex === undefined ? normalized.includes(cue.needle) : cue.regex.test(normalized);
      if (hit) {
        score += cue.weight;
        matched.push(cue.term);
      }
    }
    if (score > 0) scored.push({ name: tool.name, score, matched, order: tool.order });
  }
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.map(({ name, score, matched }) => ({ name, score, matched }));
}

/**
 * Return concrete molbio_* tool names whose score reaches minScore, highest first.
 * This is the raw 73-tool scorer: callers that keep starter tools can filter the
 * returned names first. Group-level `predictToolboxes()` remains unchanged.
 *
 * @param {string} text
 * @param {{ limit?: number, minScore?: number }} [options]
 * @returns {string[]}
 */
export function predictTools(text, options = {}) {
  const limit = options.limit ?? TOOL_PREFETCH_DEFAULT_LIMIT;
  const minScore = options.minScore ?? TOOL_PREFETCH_MIN_SCORE;
  if (!Number.isInteger(limit) || limit < 0) throw new TypeError('prefetch: limit must be a non-negative integer');
  if (!Number.isFinite(minScore)) throw new TypeError('prefetch: minScore must be a finite number');
  return scoreTools(text).filter(({ score }) => score >= minScore).slice(0, limit).map(({ name }) => name);
}
