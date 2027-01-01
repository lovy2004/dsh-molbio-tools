/**
 * Stability regressions for sequence formats and input resolution.
 *
 * Audit entries covered:
 *   H17  PubMed XML inline tags (parseXml + molbio_pubmed_abstract)
 *   M21  FASTQ leading / inter-record / trailing blank lines
 *   M22  FASTA detection with leading ';' comments and extension priority
 *   M23  numeric record ids vs 1-based indexes; duplicate ids
 *   Low  GenBank ORIGIN without FEATURES; empty FASTA records keep numbering;
 *        a dotted directory name is not an extension; output_path:'' uses the default.
 *
 * Run with: node test/stability-formats.mjs
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { entryStats, parseFasta, parseFastq } from '../seqio.mjs';
import { parseGenBank } from '../genbank.mjs';
import { parseXml, textContent } from '../snapgene.mjs';
import { MolbioInputError } from '../lib.mjs';
import { loadSequenceFromPath, withSequenceFileInput } from '../tools/sequence-input.mjs';
import { gcTool } from '../tools/sequence.mjs';
import { pubmedAbstractTool } from '../tools/records.mjs';
import { writeSvgFile } from '../tools/picture.mjs';

const PUBMED_XML = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<PubmedArticleSet>',
  '  <PubmedArticle>',
  '    <MedlineCitation>',
  '      <PMID>12345678</PMID>',
  '      <Article>',
  '        <ArticleTitle>A <i>KRAS</i> study of <sup>2</sup> cases</ArticleTitle>',
  '        <Abstract>',
  '          <AbstractText Label="BACKGROUND">We <b>tested</b> <i>KRAS</i><sup>G12D</sup> in <i>vitro</i>.</AbstractText>',
  '          <AbstractText Label="RESULTS">Mutations <sub>2</sub> and <i>more</i>.</AbstractText>',
  '        </Abstract>',
  '      </Article>',
  '    </MedlineCitation>',
  '  </PubmedArticle>',
  '</PubmedArticleSet>',
].join('\n');

// ── workspace stubs ─────────────────────────────────────────────────────────

const files = new Map();
const put = (path, value) => files.set(path, typeof value === 'string' ? new TextEncoder().encode(value) : value);
const writes = [];

const fsStub = {
  async resolve(path) { return path; },
  async readBytes(target) {
    const bytes = files.get(target);
    if (bytes === undefined) throw new Error(`missing fixture ${target}`);
    return bytes;
  },
  async writeText(target, content, options) {
    writes.push({ kind: 'text', target, options });
    files.set(target, content);
    return { version: 1 };
  },
  async writeBytes(target, data, options) {
    writes.push({ kind: 'bytes', target, options });
    files.set(target, data);
    return { version: 1 };
  },
};

const web = {
  calls: [],
  async fetch({ url }) {
    this.calls.push(String(url));
    return { url: String(url), statusCode: 200, body: { kind: 'text', content: PUBMED_XML }, truncated: false };
  },
};

const ctx = {
  systemPrompt: { section() {} },
  tools: { register() {} },
  get(name) {
    if (name === 'fs') return fsStub;
    if (name === 'web') return web;
    if (name === 'sandboxPolicy') return { resolve: () => ({ workspaceRoot: '/work' }) };
    return undefined;
  },
};
const exec = { agent: { session: { header: { cwd: '/work' } } } };

async function rejectsInput(run, pattern, message) {
  await assert.rejects(run, (error) => {
    assert.ok(error instanceof MolbioInputError, `${message}: expected MolbioInputError, got ${error?.name ?? typeof error}: ${error?.message}`);
    assert.match(error.message, pattern, message);
    return true;
  }, message);
}

// ── H17: PubMed XML inline tags keep their text in document order ───────────
{
  const doc = parseXml('<?xml version="1.0"?><ArticleTitle>A <i>KRAS</i> study of <sup>2</sup> cases</ArticleTitle>');
  const title = doc.children[0];
  assert.equal(title.text, 'A  study of  cases', 'node.text stays the direct-text view for existing callers');
  assert.equal(textContent(title), 'A KRAS study of 2 cases', 'textContent keeps the inline tag text in place');

  const nested = parseXml('<AbstractText>Start <b>bold <i>inner</i> tail</b> end.</AbstractText>').children[0];
  assert.equal(textContent(nested), 'Start bold inner tail end.', 'textContent recurses and preserves the order of trailing text');
  const cdata = parseXml('<r>a<![CDATA[<b>x</b>]]>b</r>').children[0];
  assert.equal(textContent(cdata), 'a<b>x</b>b', 'CDATA contributes its literal text');
  const selfClosed = parseXml('<r>a<br/>b</r>').children[0];
  assert.equal(textContent(selfClosed), 'ab', 'a self-closing child adds no text');
  assert.equal(textContent(undefined), '', 'a missing node has empty text');

  // Tool-level check through the same mocked web.fetch style as smoke.mjs.
  web.calls.length = 0;
  const tool = pubmedAbstractTool(ctx);
  const out = await tool.execute({ pmids: ['12345678'] }, exec);
  assert.equal(web.calls.length, 1, 'the abstract tool fetched once through ctx.web.fetch');
  assert.equal(out.abstracts.length, 1);
  assert.equal(out.abstracts[0].pmid, '12345678');
  assert.equal(out.abstracts[0].title, 'A KRAS study of 2 cases', 'ArticleTitle keeps italic and superscript words');
  assert.equal(out.abstracts[0].abstract, 'We tested KRASG12D in vitro. Mutations 2 and more.', 'AbstractText chunks keep bold/italic/sub/sup words in order');
  assert.equal(out.abstracts[0].error, '');
}

// ── M21: FASTQ blank lines are separators, not end-of-file ──────────────────
{
  const normal = parseFastq('@r1 first\nACGT\n+\nIIII\n@r2\nGGGG\n+\nHHHH\n');
  assert.deepEqual(normal.map((entry) => entry.id), ['r1', 'r2'], 'normal FASTQ still parses every record');
  assert.equal(normal[0].description, 'first');
  assert.deepEqual(normal.map((entry) => entry.sequence), ['ACGT', 'GGGG']);
  assert.deepEqual(normal.map((entry) => entry.quality), ['IIII', 'HHHH']);

  const separated = parseFastq('@r1\nACGT\n+\nIIII\n\n@r2\nGGGG\n+\nHHHH\n');
  assert.deepEqual(separated.map((entry) => entry.id), ['r1', 'r2'], 'a blank line between records no longer drops the rest of the file');
  assert.deepEqual(separated.map((entry) => entry.sequence), ['ACGT', 'GGGG']);
  assert.deepEqual(separated.map((entry) => entry.quality), ['IIII', 'HHHH']);
  const stats = entryStats(separated, true);
  assert.equal(stats.entries, 2, 'record count includes reads after the separator');
  assert.equal(stats.total_bases, 8);
  assert.equal(stats.min_length, 4);
  assert.equal(stats.max_length, 4);
  assert.equal(stats.quality_mean, 39.5, 'quality mean is computed over both reads');
  assert.equal(stats.quality_min, 39);
  assert.equal(stats.quality_max, 40);
  assert.equal(stats.low_quality_fraction, 0);

  const leading = parseFastq('\n\n@r1\nACGT\n+\nIIII\n@r2\nGGGG\n+\nHHHH\n');
  assert.deepEqual(leading.map((entry) => entry.id), ['r1', 'r2'], 'leading blank lines are skipped');
  const trailing = parseFastq('@r1\nACGT\n+\nIIII\n@r2\nGGGG\n+\nHHHH\n\n\n');
  assert.deepEqual(trailing.map((entry) => entry.id), ['r1', 'r2'], 'trailing blank lines are skipped');
  const whitespace = parseFastq('@r1\nACGT\n+\nIIII\n   \n@r2\nGGGG\n+\nHHHH\n');
  assert.deepEqual(whitespace.map((entry) => entry.id), ['r1', 'r2'], 'whitespace-only separator lines are skipped too');
  assert.throws(() => parseFastq('@r1\nACGT\n+\nIIII\nnot-a-header\n@r2\nGGGG\n+\nHHHH\n'), /expected a header starting with "@"/, 'non-blank garbage between records is still rejected');
  assert.throws(() => parseFastq('\n\n'), /no FASTQ entries found/, 'an empty file still fails loudly');

  put('/work/blank-lines.fastq', '\n@r1\nACGT\n+\nIIII\n\n@r2\nGGGG\n+\nHHHH\n\n');
  const first = await loadSequenceFromPath(ctx, exec, '/work/blank-lines.fastq', { record: '1' });
  const second = await loadSequenceFromPath(ctx, exec, '/work/blank-lines.fastq', { record: '2' });
  assert.equal(first.sequence, 'ACGT', 'the file loader sees the first read');
  assert.equal(second.sequence, 'GGGG', 'the file loader sees the read after the blank separator');
}

// ── M22: FASTA detection skips comments and prefers extensions ──────────────
{
  put('/work/comment.fa', '; leading comment\n>seq1\nACGTACGTAC\n');
  put('/work/comment.txt', '; leading comment\n; another\n>seq1\nACGTACGTAC\n');
  put('/work/blank-comment.fa', '\n\n; leading comment\n>seq1\nACGT\n');
  put('/work/plain.txt', '; comment\nacgt 12 acgt\n');

  const byExtension = await loadSequenceFromPath(ctx, exec, '/work/comment.fa');
  assert.equal(byExtension.format, 'fasta', 'a .fa file with a leading comment is still FASTA');
  assert.equal(byExtension.name, 'seq1');
  assert.equal(byExtension.sequence, 'ACGTACGTAC');

  const byContent = await loadSequenceFromPath(ctx, exec, '/work/comment.txt');
  assert.equal(byContent.format, 'fasta', 'a .txt file whose first meaningful line is a FASTA header is FASTA');
  assert.equal(byContent.sequence, 'ACGTACGTAC');

  const afterBlanks = await loadSequenceFromPath(ctx, exec, '/work/blank-comment.fa');
  assert.equal(afterBlanks.format, 'fasta');
  assert.equal(afterBlanks.sequence, 'ACGT');

  const plain = await loadSequenceFromPath(ctx, exec, '/work/plain.txt');
  assert.equal(plain.format, 'text', 'a plain-text sequence file is still text');
  assert.equal(plain.sequence, 'ACGTACGT', 'plain text still strips comments, whitespace and digits');
}

// ── M23: record ids beat numeric indexes; ambiguity is an error ──────────────
{
  put('/work/multi.fa', '>a\nACGT\n>b\nTTTT\n>c\nGGGG\n');
  put('/work/numeric-out-of-order.fa', '>2\nCCCC\n>1\nGGGG\n');
  put('/work/numeric-unambiguous.fa', '>10\nAAAA\n>2\nCCCC\n>1\nGGGG\n');
  put('/work/dup.fa', '>a\nACGT\n>a\nTTTT\n');

  assert.equal((await loadSequenceFromPath(ctx, exec, '/work/multi.fa', { record: '1' })).sequence, 'ACGT', 'index 1 still selects the first record');
  assert.equal((await loadSequenceFromPath(ctx, exec, '/work/multi.fa', { record: '2' })).sequence, 'TTTT', 'index 2 still selects the second record');
  assert.equal((await loadSequenceFromPath(ctx, exec, '/work/multi.fa', { record: '3' })).sequence, 'GGGG', 'index 3 still selects the third record');
  assert.equal((await loadSequenceFromPath(ctx, exec, '/work/multi.fa', { record: 'b' })).sequence, 'TTTT', 'an alphanumeric id still selects by id');
  await rejectsInput(() => loadSequenceFromPath(ctx, exec, '/work/multi.fa', { record: '9' }), /has no record 9/, 'an out-of-range index is still reported');
  await rejectsInput(() => loadSequenceFromPath(ctx, exec, '/work/multi.fa', { record: 'zz' }), /no record id "zz"/, 'an unknown id is still reported');
  await rejectsInput(() => loadSequenceFromPath(ctx, exec, '/work/multi.fa'), /holds 3 records/, 'omitting record on a multi-record file is still rejected');

  await rejectsInput(() => loadSequenceFromPath(ctx, exec, '/work/numeric-out-of-order.fa', { record: '2' }), /ambiguous/, 'a numeric id that is also a different record index is ambiguous');
  await rejectsInput(() => loadSequenceFromPath(ctx, exec, '/work/numeric-out-of-order.fa', { record: '1' }), /ambiguous/, 'the other colliding numeric id is ambiguous too');
  assert.equal((await loadSequenceFromPath(ctx, exec, '/work/numeric-unambiguous.fa', { record: '2' })).sequence, 'CCCC', 'a numeric id whose index points at the same record resolves to that record');
  assert.equal((await loadSequenceFromPath(ctx, exec, '/work/numeric-unambiguous.fa', { record: '10' })).sequence, 'AAAA', 'a numeric id beyond the record count still resolves by id');

  await rejectsInput(() => loadSequenceFromPath(ctx, exec, '/work/dup.fa', { record: 'a' }), /duplicate record id/, 'duplicate ids are rejected instead of silently picking the first');
  await rejectsInput(() => loadSequenceFromPath(ctx, exec, '/work/dup.fa', { record: '2' }), /duplicate record id/, 'a file with duplicate ids is rejected even for an index selection');
}

// ── Low: GenBank ORIGIN with no / empty FEATURES; no ORIGIN ─────────────────
{
  const noFeatures = [
    'LOCUS       NOFEAT            10 bp    DNA     linear  01-JAN-2024',
    'ACCESSION   ABC123',
    'ORIGIN',
    '        1 acgtacgtac',
    '//',
  ].join('\n');
  const parsedNoFeatures = parseGenBank(noFeatures);
  assert.equal(parsedNoFeatures.sequence, 'ACGTACGTAC', 'ORIGIN is read even when the record has no FEATURES section');
  assert.equal(parsedNoFeatures.length, 10);
  assert.deepEqual(parsedNoFeatures.features, []);
  assert.equal(parsedNoFeatures.accession, 'ABC123');

  const emptyFeatures = [
    'LOCUS       EMPTYFEAT         10 bp    DNA     linear  01-JAN-2024',
    'FEATURES             Location/Qualifiers',
    'ORIGIN',
    '        1 acgtacgtac',
    '//',
  ].join('\n');
  const parsedEmptyFeatures = parseGenBank(emptyFeatures);
  assert.equal(parsedEmptyFeatures.sequence, 'ACGTACGTAC', 'ORIGIN after an empty FEATURES section is still read');
  assert.deepEqual(parsedEmptyFeatures.features, []);

  const noOrigin = [
    'LOCUS       NOORIGIN          10 bp    DNA     linear  01-JAN-2024',
    'FEATURES             Location/Qualifiers',
    '     gene            1..10',
    '                     /gene="abc"',
    '//',
  ].join('\n');
  const parsedNoOrigin = parseGenBank(noOrigin);
  assert.equal(parsedNoOrigin.sequence, '', 'a record without ORIGIN yields no sequence');
  assert.equal(parsedNoOrigin.length, 10, 'the declared LOCUS length is used when ORIGIN is absent');
  assert.equal(parsedNoOrigin.features.length, 1, 'features still parse without an ORIGIN section');
  assert.equal(parsedNoOrigin.features[0].start, 1);
  assert.equal(parsedNoOrigin.features[0].end, 10);
  assert.equal(parsedNoOrigin.features[0].gene, 'abc');

  const featuresAndOrigin = [
    'LOCUS       BOTH              12 bp    DNA     linear  01-JAN-2024',
    'FEATURES             Location/Qualifiers',
    '     gene            1..6',
    '                     /gene="xyz"',
    'ORIGIN',
    '        1 acgtac gtacgt',
    '//',
  ].join('\n');
  const parsedBoth = parseGenBank(featuresAndOrigin);
  assert.equal(parsedBoth.sequence, 'ACGTACGTACGT', 'FEATURES followed by ORIGIN still parses both parts');
  assert.equal(parsedBoth.features.length, 1);
  assert.equal(parsedBoth.features[0].gene, 'xyz');
}

// ── Low: empty FASTA records are kept so record indexes stay aligned ────────
{
  const parsed = parseFasta('>a\n>b\nACGT\n>c\n\n>d\nTTTT\n');
  assert.deepEqual(parsed.map((entry) => entry.id), ['a', 'b', 'c', 'd'], 'every header keeps its own record');
  assert.deepEqual(parsed.map((entry) => entry.sequence), ['', 'ACGT', '', 'TTTT'], 'empty sequences are preserved rather than dropped');
  assert.equal(parseFasta('>only\n').length, 1, 'a header-only file yields one empty record');
  assert.equal(parseFasta('>only\n')[0].sequence, '');
  assert.throws(() => parseFasta('; only a comment\n'), /no FASTA entries found/, 'a file with no header still fails');
  assert.throws(() => parseFasta('ACGT\n'), /sequence data before the first header/, 'sequence before the first header is still invalid');

  put('/work/empty-first.fa', '>empty\n>keep\nACGT\n');
  const kept = await loadSequenceFromPath(ctx, exec, '/work/empty-first.fa', { record: '2' });
  assert.equal(kept.name, 'keep', 'record 2 is still the second header when the first record is empty');
  assert.equal(kept.sequence, 'ACGT', 'the empty first record no longer shifts later record indexes');
  const empty = await loadSequenceFromPath(ctx, exec, '/work/empty-first.fa', { record: '1' });
  assert.equal(empty.name, 'empty');
  assert.equal(empty.sequence, '', 'an empty record is returned as empty for the calling tool to validate');

  // The file-input wrapper hands the empty record to the tool's normalizer,
  // which rejects it with a MolbioInputError; it is never used silently.
  const gcFromFile = withSequenceFileInput(ctx, gcTool, { inlineKey: 'sequence' });
  await rejectsInput(() => gcFromFile.execute({ sequence_path: '/work/empty-first.fa', record: '1' }, exec), /contains no bases/, 'a selected empty record is rejected by the consuming tool');
  assert.equal((await gcFromFile.execute({ sequence_path: '/work/empty-first.fa', record: '2' }, exec)).length, 4, 'the following non-empty record still resolves through a real tool');
}

// ── Low: extension is taken from the basename, not a dotted directory ───────
{
  put('/work/dir.with.dot/plainseq', 'ACGTACGT');
  put('/work/dir.with.dot/seq.fa', '>s\nACGTACGT\n');
  put('/work/file.xyz', 'ACGT');

  const noExtension = await loadSequenceFromPath(ctx, exec, '/work/dir.with.dot/plainseq');
  assert.equal(noExtension.format, 'text', 'a no-extension file under a dotted directory is accepted as plain text');
  assert.equal(noExtension.sequence, 'ACGTACGT');
  const withExtension = await loadSequenceFromPath(ctx, exec, '/work/dir.with.dot/seq.fa');
  assert.equal(withExtension.format, 'fasta', 'the basename extension is still honored under a dotted directory');
  assert.equal(withExtension.sequence, 'ACGTACGT');
  await rejectsInput(() => loadSequenceFromPath(ctx, exec, '/work/file.xyz'), /unsupported extension/, 'an unknown real extension is still rejected');
}

// ── Low: output_path:'' means the default SVG name, not the workspace root ──
{
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>';
  const blank = await writeSvgFile(ctx, exec, { output_path: '', auto_view: false }, svg, 'my-map');
  assert.equal(blank.file, join('/work', 'my-map.svg'), 'an empty output_path falls back to the default file name');
  assert.equal(blank.viewed, false);
  assert.ok(files.has(join('/work', 'my-map.svg')), 'the SVG was written at the default path');

  const omitted = await writeSvgFile(ctx, exec, { auto_view: false }, svg, 'omitted name');
  assert.equal(omitted.file, join('/work', 'omitted_name.svg'), 'an omitted output_path still uses the sanitized default name');

  const explicit = await writeSvgFile(ctx, exec, { output_path: '/work/custom.svg', auto_view: false }, svg, 'ignored');
  assert.equal(explicit.file, '/work/custom.svg', 'a non-empty output_path is still honored');
  assert.ok(files.has('/work/custom.svg'));
}

console.log('formats stability checks passed: PubMed inline XML, FASTQ blank lines, FASTA detection/records, GenBank ORIGIN, dotted paths, empty output_path');
