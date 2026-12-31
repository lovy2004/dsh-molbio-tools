/**
 * dsh-molbio-tools/tools/prefetch/capabilities.mjs
 *
 * Capability catalog + BM25 retrieval built directly from the registered tool
 * definitions (single source of truth): tool name, toolbox, description, and
 * every parameter/output-schema name and description. No hand-written cue
 * phrases and no model/network access; the index is built lazily and is
 * deterministic for a given registry.
 *
 * Retrieval is a recall layer, not the final decision: a tool that shares
 * words with the request ("enthalpy", "consensus contig", "BED file", ...)
 * gets candidate evidence even when no curated cue or concept matches. The
 * pipeline's confidence-gated fusion decides whether that evidence is strong
 * enough to add a tool or override weak rule evidence.
 */

import { createToolEntries } from '../registry.mjs';

/** Confidence-gated fusion thresholds (calibrated on the offline fixtures). */
export const CAPABILITY_RETRIEVAL = Object.freeze({
  maxCandidates: 15,
  fallbackScore: 12,
  supportScore: 10,
  strongScore: 15,
  overrideRatio: 2,
});

const STOPWORDS = new Set(('a an and are as at be been being by can could did do does doing for from had has have having ' +
  'he her his how i if in into is it its just me may might more most my no not of on once only or our out over should ' +
  'so some such than that the their them then there these they this those through to too under up us very was we were ' +
  'what when where which while who whom why will with within would you your').split(' '));

/** Light, deterministic English stemmer (enough for description vocabulary). */
export function stemCapabilityWord(word) {
  let value = word;
  if (value.length <= 3) return value;
  if (/ies$/.test(value)) return value.slice(0, -3) + 'y';
  if (/sses$/.test(value)) return value.slice(0, -2);
  if (/s$/.test(value) && !/ss$/.test(value)) value = value.slice(0, -1);
  if (value.length > 4 && /ing$/.test(value)) value = value.slice(0, -3);
  else if (value.length > 4 && /ed$/.test(value)) value = value.slice(0, -2);
  if (value.length > 3 && /(?:iz|at|bl)$/.test(value)) value += 'e';
  return value;
}

/**
 * Tokenize description/query text into lowercase stemmed terms. Long
 * nucleotide/protein runs (pasted sequences) and stopwords are dropped so the
 * query reflects the task language, not the payload sequence.
 */
export function tokenizeCapabilities(text) {
  const raw = String(text).toLowerCase().match(/[a-z][a-z0-9]*/g) ?? [];
  const out = [];
  for (const token of raw) {
    if (token.length < 2 || token.length > 30) continue;
    if (/^[acgtun]{8,}$/.test(token)) continue;
    if (STOPWORDS.has(token)) continue;
    out.push(stemCapabilityWord(token));
  }
  return out;
}

function collectSchemaWords(schema, out) {
  if (schema === null || typeof schema !== 'object') return;
  if (typeof schema.description === 'string') out.push(schema.description);
  if (schema.properties !== undefined) {
    for (const [key, value] of Object.entries(schema.properties)) {
      out.push(key.replace(/_/g, ' '));
      collectSchemaWords(value, out);
    }
  }
  if (schema.items !== undefined) collectSchemaWords(schema.items, out);
  if (Array.isArray(schema.enum)) for (const value of schema.enum) if (typeof value === 'string') out.push(value);
}

function buildCapabilityIndex() {
  const entries = createToolEntries({});
  const docs = new Map();
  const order = new Map();
  const nameTokens = new Map();
  entries.forEach(({ toolbox, definition }, index) => {
    order.set(definition.name, index);
    const parts = [definition.name.replace(/_/g, ' '), toolbox, definition.description];
    collectSchemaWords(definition.parameters, parts);
    collectSchemaWords(definition.output?.schema, parts);
    const name = tokenizeCapabilities(definition.name.replace(/_/g, ' '));
    nameTokens.set(definition.name, new Set(name));
    const tf = new Map();
    let length = 0;
    // The tool name is repeated: matching the action word in the name is
    // stronger evidence than matching the same word in a prose example.
    for (const token of [...name, ...name, ...name, ...name, ...tokenizeCapabilities(parts.join(' '))]) {
      tf.set(token, (tf.get(token) ?? 0) + 1);
      length += 1;
    }
    docs.set(definition.name, { tf, length });
  });
  const N = docs.size;
  const avgdl = [...docs.values()].reduce((sum, doc) => sum + doc.length, 0) / N;
  const df = new Map();
  for (const doc of docs.values()) for (const term of doc.tf.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  return { docs, order, nameTokens, N, avgdl, df };
}

let cachedIndex;

function getIndex() {
  if (cachedIndex === undefined) cachedIndex = buildCapabilityIndex();
  return cachedIndex;
}

/** Diagnostics for tests: size and vocabulary of the derived catalog. */
export function capabilityIndexStats() {
  const index = getIndex();
  return { tools: index.docs.size, averageDocLength: Math.round(index.avgdl * 100) / 100, vocabulary: index.df.size };
}

/** BM25 score for every registered tool (a full Map, including zero scores). */
export function scoreCapabilities(normalizedText) {
  const index = getIndex();
  const query = [...new Set(tokenizeCapabilities(normalizedText))];
  const scores = new Map();
  for (const name of index.docs.keys()) scores.set(name, 0);
  if (query.length === 0) return scores;
  const k1 = 1.5;
  const b = 0.75;
  for (const [name, doc] of index.docs) {
    let score = 0;
    for (const term of query) {
      const freq = doc.tf.get(term) ?? 0;
      if (freq === 0) continue;
      const n = index.df.get(term) ?? 0;
      const idf = Math.log((index.N - n + 0.5) / (n + 0.5) + 1);
      score += idf * (freq * (k1 + 1)) / (freq + k1 * (1 - b + b * doc.length / index.avgdl));
    }
    scores.set(name, score);
  }
  return scores;
}

/**
 * Rank tools for a message. Returns both the full score map and the bounded
 * top list used by the fusion policy. Ties keep registry order.
 */
export function retrieveTools(normalizedText, limit = CAPABILITY_RETRIEVAL.maxCandidates) {
  const index = getIndex();
  const query = [...new Set(tokenizeCapabilities(normalizedText))];
  const scores = scoreCapabilities(normalizedText);
  const ranked = [...scores.entries()]
    .filter(([, score]) => score > 0)
    .map(([name, score]) => ({ name, score, order: index.order.get(name) ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map(({ name, score }) => ({ name, score }));
  return { ranked, scores, query };
}

/** Exported for tests/diagnostics: the derived per-tool name token sets. */
export function capabilityNameTokens(name) {
  return getIndex().nameTokens.get(name);
}
