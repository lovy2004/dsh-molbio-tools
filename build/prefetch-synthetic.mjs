/**
 * dsh-molbio-tools/build/prefetch-synthetic.mjs
 *
 * Deterministic offline synthetic corpus for training the prefetch reranker.
 * Nothing here calls a model: prompts are generated from the registered tool
 * names/descriptions/schemas, the curated bilingual cue terms (for Chinese
 * paraphrases), and small hand-written template/synonym tables.
 *
 * Kinds:
 *   en / zh      single-tool paraphrases
 *   file         file/format-context prompts
 *   multi        two-tool combinations (labels both tools)
 *   negative     small talk / out-of-domain / concept questions (label none)
 */

import { TOOL_CUE_RULES } from '../tools/prefetch/vocab.mjs';

const STOP = new Set(('a an and are as at be by can could did do does for from had has have how i if in into is it its ' +
  'may might more most my no not of on once only or our out over should so some such than that the their them then ' +
  'there these they this those through to too under up us very was we were what when where which while who why will ' +
  'with within would you your tool tools return returns returned input inputs output outputs optional default using use ' +
  'used given provide provides report reports reported accepts required requires value values string number integer ' +
  'boolean array object result results one two also from with into that this these those which when where what will ' +
  'have has been being were they their them then than more most some any each every all not can may should could ' +
  'would file files mode action method steps step true false null name description label list read write run set get ' +
  'make create design calculate compute find show tell help please need want like based per via after before between ' +
  'within through across about around over under same other another such etc').split(' '));

const OBJECTS = {
  sequence: ['DNA sequence', 'sequence', 'insert'],
  primers: ['primer pair', 'template', 'qPCR assay'],
  plasmids: ['plasmid', 'plasmid file', 'GenBank file'],
  cloning: ['construct', 'vector and insert', 'assembly'],
  sequencing: ['qPCR data', 'Ct values', 'sequencing reads'],
  protein: ['protein sequence', 'peptide', 'protein'],
  alignment: ['sequences', 'alignment', 'FASTA file'],
  crispr: ['target locus', 'gene sequence', 'target region'],
  records: ['literature library', 'lab notebook', 'protocol library', 'experiment log'],
  bench: ['sequence files', 'FASTQ file', 'reads'],
};

const ZH_OBJECTS = {
  sequence: ['DNA 序列', '这段序列', '插入片段'],
  primers: ['引物', '这对引物', '模板'],
  plasmids: ['质粒', '质粒文件', 'GenBank 文件'],
  cloning: ['构建体', '载体和插入片段', '组装产物'],
  sequencing: ['qPCR 数据', 'Ct 值', '测序读段'],
  protein: ['蛋白', '肽段', '蛋白质序列'],
  alignment: ['序列', '比对结果', 'FASTA 文件'],
  crispr: ['靶位点', '基因序列', '目标区域'],
  records: ['文献库', '实验记录', '实验方案库', '阅读库'],
  bench: ['序列文件', 'FASTQ 文件', '读段'],
};

const SYNONYMS = [
  [/\bcalculate\b/gi, 'compute'],
  [/\bcompute\b/gi, 'calculate'],
  [/\bdesign\b/gi, 'create'],
  [/\bcreate\b/gi, 'build'],
  [/\bremove\b/gi, 'delete'],
  [/\bdelete\b/gi, 'drop'],
  [/\bcheck\b/gi, 'verify'],
  [/\bverify\b/gi, 'validate'],
  [/\bdraw\b/gi, 'plot'],
  [/\bplot\b/gi, 'draw'],
  [/\bextract\b/gi, 'pull out'],
  [/\balign\b/gi, 'line up'],
  [/\bsimulate\b/gi, 'model'],
  [/\banalyze\b/gi, 'inspect'],
  [/\bsearch\b/gi, 'look up'],
  [/\bsave\b/gi, 'store'],
  [/\bupdate\b/gi, 'change'],
  [/\bparse\b/gi, 'read'],
  [/\bdetect\b/gi, 'identify'],
  [/\bpredict\b/gi, 'estimate'],
  [/\breport\b/gi, 'tell me'],
  [/\bprotein\b/gi, 'polypeptide'],
  [/\bpaper\b/gi, 'article'],
  [/\bprotocol\b/gi, 'procedure'],
];

function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(random, list) {
  return list[Math.floor(random() * list.length)];
}

function firstSentence(description) {
  const trimmed = description.replace(/\s+/g, ' ').trim();
  const match = trimmed.match(/^(.{20,240}?[.!?])(?:\s|$)/);
  return (match ? match[1] : trimmed.slice(0, 200)).replace(/\s+/g, ' ').trim();
}

function humanize(name) {
  return name.replace(/^molbio_/, '').replace(/_/g, ' ');
}

export function generateSyntheticExamples(entries, options = {}) {
  const random = mulberry32(options.seed ?? 0x5EED1234);
  const examples = [];
  const seen = new Set();
  const add = (id, text, expected, kind, tool) => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (clean === '' || seen.has(clean)) return;
    seen.add(clean);
    examples.push({ id, text: clean, expected, kind, tool });
  };

  const zhCuesByTool = new Map();
  const enCuesByTool = new Map();
  for (const rule of TOOL_CUE_RULES) {
    zhCuesByTool.set(rule.name, rule.cues.map((cue) => cue.term).filter((term) => /[\u4e00-\u9fff]/.test(term)));
    enCuesByTool.set(rule.name, rule.cues.map((cue) => cue.term).filter((term) => !/[\u4e00-\u9fff]/.test(term) && term.length >= 3));
  }

  const enSingleByTool = new Map();
  const zhSingleByTool = new Map();

  for (const { toolbox, definition } of entries) {
    const tool = definition.name;
    const human = humanize(tool);
    const sentence = firstSentence(definition.description);
    const objects = OBJECTS[toolbox] ?? ['data', 'input'];
    const zhObjects = ZH_OBJECTS[toolbox] ?? ['数据', '输入'];
    const en = [];
    const zh = [];
    const pushEn = (text) => { en.push(text); add(tool + '-en-' + en.length, text, [tool], 'en', tool); };
    const pushZh = (text) => { zh.push(text); add(tool + '-zh-' + zh.length, text, [tool], 'zh', tool); };

    // Wrappers around the description's first sentence (natural capability text).
    const wrappers = [
      (s) => 'Can you help me with this? ' + s,
      (s) => 'I need help with the following task: ' + s,
      (s) => 'Please do this for me: ' + s,
      (s) => 'Could you handle this: ' + s,
      (s) => s + ' Can you do that for me?',
    ];
    for (const wrap of wrappers) pushEn(wrap(sentence));

    // Humanized tool-name templates.
    const object = pick(random, objects);
    pushEn('Please run ' + human + ' on this ' + object + '.');
    pushEn('I want a ' + human + ' result for this ' + object + '.');
    pushEn('Can you do a ' + human + ' analysis for my ' + object + '?');
    pushEn('Help me with ' + human + ' for this ' + object + '.');
    pushEn('Could you handle the ' + human + ' step for this ' + object + '?');
    pushEn('I need ' + human + ' for the ' + object + ' below.');


    // Synonym-mutated capability sentence.
    let modified = sentence;
    for (const [pattern, replacement] of SYNONYMS) {
      if (random() < 0.35) modified = modified.replace(pattern, replacement);
    }
    if (modified !== sentence) {
      pushEn('I need help with this: ' + modified);
      pushEn(modified + ' Can you take care of it?');
    }

    // Chinese paraphrases from curated bilingual cue terms (rule-friendly side).
    const zhCues = zhCuesByTool.get(tool) ?? [];
    const zhObject = pick(random, zhObjects);
    if (zhCues.length > 0) {
      const termA = pick(random, zhCues);
      const termB = pick(random, zhCues);
      pushZh('请帮我' + termA + '，输入数据在下面。');
      pushZh('我想做' + termA + '，能帮我处理一下吗？');
      pushZh('这个' + zhObject + '需要' + termA + '，给我结果。');
      pushZh('怎么给这个' + zhObject + '做' + termB + '？');
    }
    pushZh('请帮我跑一下 ' + human + '，输入是' + zhObject + '。');
    pushZh('我想看一下 ' + human + ' 的结果。');

    // Short English requests from curated cue terms: teaches the model to
    // trust strong rule evidence, mirroring the concise prompt style.
    const enCues = enCuesByTool.get(tool) ?? [];
    if (enCues.length > 0) {
      const cueA = pick(random, enCues);
      const cueB = pick(random, enCues);
      pushEn('I need help with ' + cueA + '.');
      pushEn('Can you help with ' + cueA + ' for this ' + object + '?');
      pushEn('I want ' + cueB + ' for this ' + object + '.');
      pushEn(cueB + ' — can you handle that?');
    }
    pushEn(human + '?');
    pushEn('Can you run ' + human + '?');
    pushEn('I need ' + human + '.');

    // File/format-context prompts derived from the tool's own capability text.
    const desc = definition.description.toLowerCase();
    if (/snapgene|\.dna/.test(desc)) add(tool + '-file-dna', 'My SnapGene file is at plasmids/sample.dna; please ' + human + '.', [tool], 'file', tool);
    else if (/\.ab1|sanger|chromatogram/.test(desc)) add(tool + '-file-ab1', 'The Sanger trace is in read.ab1; please ' + human + '.', [tool], 'file', tool);
    else if (/fastq/.test(desc)) add(tool + '-file-fastq', 'The reads are in sample.fastq; please ' + human + '.', [tool], 'file', tool);
    else if (/genbank|\.gbk?/.test(desc)) add(tool + '-file-gb', 'The GenBank file is at plasmids/sample.gb; please ' + human + '.', [tool], 'file', tool);
    else if (/\.csv|table|tsv/.test(desc)) add(tool + '-file-csv', 'The table is in results.csv; please ' + human + '.', [tool], 'file', tool);
    else if (/\.fa|fasta/.test(desc)) add(tool + '-file-fa', 'The sequences are in seqs.fa; please ' + human + '.', [tool], 'file', tool);

    enSingleByTool.set(tool, en);
    zhSingleByTool.set(tool, zh);
  }

  // Multi-intent combinations: two independent requests, both tools expected.
  const tools = entries.map(({ definition }) => definition.name);
  const connectors = ['Then ', 'Also, ', 'After that, ', 'Next, ', 'And also '];
  let multiCount = 0;
  for (const toolA of tools) {
    for (let k = 0; k < 3; k++) {
      const toolB = pick(random, tools.filter((name) => name !== toolA));
      const a = pick(random, enSingleByTool.get(toolA));
      const b = pick(random, enSingleByTool.get(toolB));
      multiCount += 1;
      add('multi-' + multiCount, a + ' ' + pick(random, connectors) + b, [toolA, toolB], 'multi', toolA + '+' + toolB);
    }
  }
  // A smaller set of Chinese multi-intent combinations.
  let zhMultiCount = 0;
  for (let i = 0; i < 60; i++) {
    const toolA = pick(random, tools);
    const toolB = pick(random, tools.filter((name) => name !== toolA));
    const a = pick(random, zhSingleByTool.get(toolA));
    const b = pick(random, zhSingleByTool.get(toolB));
    zhMultiCount += 1;
    add('multi-zh-' + zhMultiCount, a + ' 然后' + b, [toolA, toolB], 'multi', toolA + '+' + toolB);
  }

  // Negative examples: small talk, out-of-domain, and conceptual questions.
  const negativeEn = [
    'Hello, how are you today?',
    'Good morning! How is it going?',
    'Thanks, that was helpful.',
    'Thanks — no further questions for now.',
    'See you later!',
    "I'm just checking in, nothing to do right now.",
    'What is the capital of France?',
    'Explain the plot of Hamlet in two sentences.',
    'Write a short poem about autumn.',
    "What's the weather like today?",
    'Tell me a fun fact about space.',
    'Who won the World Cup in 2018?',
    'How do I bake sourdough bread?',
    'What does HTTP stand for?',
    'Summarize the history of molecular biology in two sentences.',
    'What does PCR stand for?',
    'What does SNP stand for?',
    'Why is DNA called the blueprint of life?',
    'Describe the structure of a nucleotide in one sentence.',
    'What is the difference between a missense and a nonsense mutation?',
    'Conceptually, why do two primers form dimers? I am asking about the general idea only.',
    'Explain in one sentence what CRISPR is, without running any tool.',
    'What is the history of genetics?',
    'Translate this sentence into French: the weather is nice today.',
    'Give me a recipe for pancakes.',
    'How tall is Mount Everest?',
    'What is the speed of light?',
    'Recommend a good movie for tonight.',
    'Tell me about the history of the Roman Empire.',
    'What is the derivative of x squared?',
    'Can you suggest a name for my cat?',
    'What is the meaning of life?',
  ];
  const negativeZh = [
    '你好，今天过得怎么样？',
    '谢谢你，暂时没有其他问题了。',
    '今天天气不错，随便聊两句。',
    '帮我写一句关于科学的名言。',
    '法国的首都是哪里？',
    '请用两句话介绍一下莎士比亚的哈姆雷特。',
    '什么是 PCR？',
    '请解释一下什么是分子生物学。',
    'PCR 的全称是什么？',
    'SNP 是什么意思？',
    '为什么说 DNA 是生命的蓝图？',
    '概念上，为什么两条引物会形成二聚体？我只是问原理，没有具体序列。',
    '请用一句话解释什么是 CRISPR，不要调用任何工具。',
    '给我讲一个关于太空的趣闻。',
    '我应该怎么烤面包？',
  ];
  const negativeTermsEn = ['primer dimers', 'melting curves', 'GC content', 'restriction enzymes', 'CRISPR guide RNAs',
    'qPCR', 'Sanger sequencing', 'plasmids', 'codons', 'protein structures', 'phylogenetic trees',
    'multiple sequence alignments', 'TaqMan probes', 'lab protocols'];
  const negativeTemplatesEn = [
    (term) => 'What factors affect ' + term + '?',
    (term) => 'Why do ' + term + ' behave that way?',
    (term) => 'How does ' + term + ' work in general?',
    (term) => 'What is the general principle behind ' + term + '?',
    (term) => 'Tell me about ' + term + ' in one sentence.',
    (term) => 'What should I know about ' + term + '?',
    (term) => 'Give me a brief overview of ' + term + '.',
  ];
  let negativeCounter = 0;
  for (const term of negativeTermsEn) {
    for (const template of negativeTemplatesEn) {
      negativeCounter += 1;
      add('negative-domain-en-' + negativeCounter, template(term), [], 'negative', '');
    }
  }
  const negativeTermsZh = ['引物二聚体', '熔解曲线', 'GC 含量', '限制性内切酶', 'CRISPR 向导 RNA', 'qPCR',
    'Sanger 测序', '质粒', '密码子', '蛋白质结构', '系统发育树', '多序列比对', 'TaqMan 探针'];
  const negativeTemplatesZh = [
    (term) => '什么是' + term + '？',
    (term) => term + '的原理是什么？',
    (term) => '为什么' + term + '会出现？',
    (term) => '请用一句话解释' + term + '。',
    (term) => term + '有哪些常见误区？',
  ];
  let negativeZhCounter = 0;
  for (const term of negativeTermsZh) {
    for (const template of negativeTemplatesZh) {
      negativeZhCounter += 1;
      add('negative-domain-zh-' + negativeZhCounter, template(term), [], 'negative', '');
    }
  }
  const extraNegativeEn = [
    'Write a poem about the ocean.',
    'Recommend a recipe for dinner tonight.',
    'Translate this sentence into French: the weather is lovely today.',
    'Summarize the plot of Romeo and Juliet.',
    'Calculate 17 times 23.',
    'Who wrote the novel Pride and Prejudice?',
    'What is the boiling point of water?',
    'How far is the Moon from Earth?',
    'Give me a short workout plan.',
    'What is the best way to learn a new language?',
    'Explain how a car engine works.',
    'Tell me a bedtime story.',
  ];
  for (let i = 0; i < extraNegativeEn.length; i++) add('negative-extra-en-' + (i + 1), extraNegativeEn[i], [], 'negative', '');
  for (let i = 0; i < negativeEn.length; i++) add('negative-en-' + (i + 1), negativeEn[i], [], 'negative', '');
  for (let i = 0; i < negativeZh.length; i++) add('negative-zh-' + (i + 1), negativeZh[i], [], 'negative', '');

  return examples;
}

/** Stable split into train/validation with all kinds represented. */
export function splitSynthetic(examples, validationRatio = 0.15, seed = 0x5EED9999) {
  const random = mulberry32(seed);
  const copy = [...examples];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  const validation = [];
  const train = [];
  const buckets = new Map();
  // Stratify by kind by marking every nth per kind.
  const byKind = new Map();
  for (const example of copy) {
    const list = byKind.get(example.kind) ?? [];
    list.push(example);
    byKind.set(example.kind, list);
  }
  for (const [kind, list] of byKind) {
    const take = Math.max(1, Math.round(list.length * validationRatio));
    validation.push(...list.slice(0, take));
    train.push(...list.slice(take));
    buckets.set(kind, { train: list.length - take, validation: take });
  }
  return { train, validation, buckets: Object.fromEntries(buckets) };
}
