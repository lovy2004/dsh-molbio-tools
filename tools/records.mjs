// dsh-molbio-tools/tools/records.mjs — literature and records.

import { resolve as resolvePath } from 'node:path';
import { MolbioInputError } from '../lib.mjs';
import { pubmedApiKey, pubmedFetchUrl, loadLibrary, toBibtex, workspaceFilePath, writeWorkspaceFile, libraryPath, pubmedSearchUrl, parseEsearch, pubmedSummaryUrl, parseEsummaryRecords, esummarySource, pmidFromUrl, addPapers, saveLibrary, updatePaper, removePaper } from '../papers.mjs';
import { loadRecords, addProtocol, saveRecords, updateProtocol, addExperiment, recordPath } from '../records.mjs';
import { parseXml, textContent } from '../snapgene.mjs';
import { define, requiredString } from './toolkit.mjs';
import { fsService, resolveSandboxPolicy } from './workspace.mjs';

/** Fetch one E-utilities URL through the harness web service and parse JSON. */
async function eutilsRequest(web, url, signal, label) {
  let result;
  try {
    result = await web.fetch({ url }, signal);
  } catch (error) {
    throw new MolbioInputError(`${label} could not be reached (a network/service failure, not an argument problem): ${error instanceof Error ? error.message : String(error)}`);
  }
  const body = result?.body?.content;
  if (typeof body !== 'string' || body === '') {
    throw new MolbioInputError(`${label} returned no content (status ${result?.statusCode ?? 'unknown'})`);
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new MolbioInputError(`${label} returned a non-JSON response (status ${result?.statusCode ?? 'unknown'})`);
  }
}

/** Credential-store references tried, in order, before the process environment. */
const PUBMED_KEY_REFS = ['NCBI_API_KEY', 'MOLBIO_NCBI_API_KEY'];

/**
 * Resolve the NCBI API key from (1) the call argument, (2) the harness
 * credential store, (3) the process environment.
 *
 * The store is the recommended channel: a stored value is not injected into the
 * environment, so the agent's own shell children cannot read it by accident, and
 * `ctx.credentials.resolve` itself falls back through the launch environment and
 * the .env files. A provider that refuses this ref (a composition without a
 * credential store, a name outside its grammar) must degrade to the environment
 * rather than break the tool, hence the per-ref catch.
 */
async function pubmedKey(args, ctx) {
  const explicit = typeof args.api_key === 'string' ? args.api_key.trim() : '';
  if (explicit !== '') return explicit;
  const credentials = ctx.get('credentials');
  if (credentials !== undefined && typeof credentials.resolve === 'function') {
    for (const ref of PUBMED_KEY_REFS) {
      try {
        const hit = await credentials.resolve(ref);
        if (typeof hit?.value === 'string' && hit.value.trim() !== '') return hit.value.trim();
      } catch {
        /* fall through to the environment */
      }
    }
  }
  return pubmedApiKey(args);
}

const pubmedAbstractTool = (ctx) => define({
  name: 'molbio_pubmed_abstract',
  description: 'Fetch PubMed abstracts for PMIDs via NCBI E-utilities (efetch). Requires the deployment to provide the web fetch capability; otherwise it reports that clearly. Provide an NCBI API key through the harness credential store (NCBI_API_KEY), the api_key argument, or the environment to attribute the request to your NCBI key and raise the rate limit. Use it to pull abstracts for papers found by molbio_pubmed_search before adding them to the library.',
  parameters: {
    type: 'object',
    required: ['pmids'],
    properties: {
      pmids: { type: 'array', items: { type: 'string' }, description: 'PubMed IDs, e.g. ["37607951"].' },
      api_key: { type: 'string', description: 'Optional NCBI API key for E-utilities. Resolution order: this argument, the harness credential store (NCBI_API_KEY / MOLBIO_NCBI_API_KEY), then the environment. Prefer the credential store: an inline key appears in the conversation transcript.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['pmids', 'abstracts'],
    properties: {
      pmids: { type: 'array', items: { type: 'string' } },
      abstracts: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['pmid', 'title', 'abstract', 'error'],
          properties: {
            pmid: { type: 'string' },
            title: { type: 'string' },
            abstract: { type: 'string' },
            error: { type: 'string' },
          },
        },
      },
    },
  },
  render(value) {
    const lines = [];
    for (const entry of value.abstracts) {
      if (entry.error !== '') {
        lines.push(`PMID ${entry.pmid}: ${entry.error}`);
        continue;
      }
      lines.push(`PMID ${entry.pmid}: ${entry.title}`);
      lines.push(entry.abstract.length > 1200 ? entry.abstract.slice(0, 1200) + ' …' : entry.abstract);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const pmids = args.pmids.filter((pmid) => /^\d+$/.test(String(pmid).trim()));
    if (pmids.length === 0) throw new MolbioInputError('pmids must contain numeric PubMed IDs');
    const web = ctx.get('web');
    if (web === undefined || typeof web.fetch !== 'function') {
      throw new MolbioInputError('this deployment provides no web fetch capability (a composition limit, not an argument problem), so PubMed abstracts cannot be retrieved; molbio_pubmed_search still works for titles and snippets');
    }
    const apiKey = await pubmedKey(args, ctx);
    const url = pubmedFetchUrl(pmids, apiKey);
    let result;
    try {
      result = await web.fetch({ url }, exec?.signal);
    } catch (error) {
      // Same contract as eutilsRequest: a transport failure is a tool-input
      // error the caller can report, not a raw exception escaping the tool.
      throw new MolbioInputError(`PubMed efetch could not be reached (a network failure, not an argument problem): ${error instanceof Error ? error.message : String(error)}`);
    }
    const body = result?.body?.content;
    if (typeof body !== 'string' || body === '') {
      throw new MolbioInputError(`efetch returned no content (status ${result?.statusCode ?? 'unknown'})`);
    }
    const doc = parseXml(body);
    const set = doc.children.find((node) => node.tag === 'PubmedArticleSet');
    const records = set === undefined ? [] : set.children.filter((node) => node.tag === 'PubmedArticle');
    const byPmid = new Map();
    for (const article of records) {
      const citation = article.children.find((node) => node.tag === 'MedlineCitation');
      const pmidNode = citation === undefined ? undefined : citation.children.find((node) => node.tag === 'PMID');
      const pmid = pmidNode === undefined ? '' : pmidNode.text.trim();
      const articleInfo = citation === undefined ? undefined : citation.children.find((node) => node.tag === 'Article');
      const titleNode = articleInfo === undefined ? undefined : articleInfo.children.find((node) => node.tag === 'ArticleTitle');
      // PubMed marks gene names, superscripts, italics and bold with inline
      // tags inside ArticleTitle/AbstractText. `node.text` holds only the
      // directly enclosed runs, so reading it dropped those words (e.g.
      // "A <i>KRAS</i> study" became "A  study"); textContent walks the
      // element tree in document order and keeps them.
      const title = titleNode === undefined ? '' : textContent(titleNode).trim();
      const abstractNode = articleInfo === undefined ? undefined : articleInfo.children.find((node) => node.tag === 'Abstract');
      let abstractText = '';
      if (abstractNode !== undefined) {
        abstractText = abstractNode.children.filter((node) => node.tag === 'AbstractText').map((node) => textContent(node).trim()).filter((t) => t !== '').join(' ');
      }
      if (pmid !== '') byPmid.set(pmid, { title, abstract: abstractText });
    }
    const abstracts = pmids.map((pmid) => {
      const found = byPmid.get(pmid);
      if (found === undefined) return { pmid, title: '', abstract: '', error: 'no record returned by efetch' };
      return { pmid, title: found.title, abstract: found.abstract, error: '' };
    });
    return { pmids, abstracts };
  },
});

const bibtexTool = (ctx) => define({
  safe: false,
  name: 'molbio_paper_export_bibtex',
  description: 'Export the literature library (papers.json) to a BibTeX .bib file in the workspace. Optional tag_filter exports only papers carrying one of the given tags.',
  parameters: {
    type: 'object',
    properties: {
      file: { type: 'string', description: 'Library file path; default papers.json in the workspace.' },
      output_path: { type: 'string', description: 'Output .bib path; default: the library path with a .bib extension.' },
      tag_filter: { type: 'array', items: { type: 'string' }, description: 'Only export papers with at least one of these tags.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['output_path', 'count'],
    properties: {
      output_path: { type: 'string' },
      count: { type: 'integer' },
    },
  },
  render(value) {
    return `exported ${value.count} reference(s) to ${value.output_path}`;
  },
  async execute(args, exec) {
    const { fs, path, policy } = paperServiceDeps(ctx, exec, args);
    const library = await loadLibrary(fs, path, exec?.signal);
    const bibtex = toBibtex(library.papers, args.tag_filter);
    // Never fall back to the LIBRARY path itself: a custom `file` without a
    // .json suffix used to make this replace a no-op, so the export overwrote
    // the library with BibTeX. Always derive a distinct .bib name.
    const defaultOutput = /\.json$/i.test(path) ? path.replace(/\.json$/i, '.bib') : `${path}.bib`;
    const output = args.output_path !== undefined && args.output_path !== ''
      ? workspaceFilePath(args.output_path, exec, policy?.workspaceRoot)
      : defaultOutput;
    const samePath = (a, b) => {
      const left = resolvePath(a);
      const right = resolvePath(b);
      return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
    };
    if (samePath(output, path)) {
      throw new MolbioInputError('output_path must not be the paper library file itself; write the BibTeX export to a different path (the default is a .bib next to the library)');
    }
    await writeWorkspaceFile(fs, output, bibtex, policy);
    return { output_path: output, count: bibtex.trim() === '' ? 0 : library.papers.filter((paper) => args.tag_filter === undefined || args.tag_filter.length === 0 || (paper.tags !== undefined && args.tag_filter.some((tag) => paper.tags.includes(tag)))).length };
  },
});

const PROTOCOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'name', 'created_at'],
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    created_at: { type: 'string' },
    category: { type: 'string' },
    steps: { type: 'array', items: { type: 'string' } },
    parameters: { type: 'object', additionalProperties: true },
    source_paper_id: { type: 'string' },
  },
};

const EXPERIMENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'title', 'date', 'logged_at'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    date: { type: 'string' },
    logged_at: { type: 'string' },
    protocol_id: { type: 'string' },
    paper_ids: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
    results: { type: 'string' },
  },
};

const protocolAddTool = (ctx) => define({
  safe: false,
  name: 'molbio_protocol_add',
  description: 'Save a protocol to the protocol library (protocols.json in the workspace): name, optional category, ordered steps, a free-form parameters object, and an optional source paper id from the literature library.',
  parameters: {
    type: 'object',
    required: ['name'],
    properties: {
      name: requiredString('Protocol name (unique in the library).'),
      category: { type: 'string' },
      steps: { type: 'array', items: { type: 'string' }, description: 'Ordered protocol steps.' },
      parameters: { type: 'object', additionalProperties: true, description: 'Free-form parameters (reagent volumes, temperatures, timings).' },
      source_paper_id: { type: 'string', description: 'Paper id from molbio_paper_list, when the protocol comes from a paper.' },
      file: { type: 'string', description: 'Protocols file; default protocols.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'protocol', 'total'],
    properties: {
      file: { type: 'string' },
      protocol: PROTOCOL_SCHEMA,
      total: { type: 'integer' },
    },
  },
  render(value) {
    const lines = [`saved protocol ${value.protocol.id} "${value.protocol.name}" to ${value.file} (${value.total} total)`];
    if (value.protocol.steps !== undefined) {
      lines.push('steps:');
      value.protocol.steps.forEach((step, i) => lines.push(`  ${i + 1}. ${step}`));
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { fs, path, policy } = recordDeps(ctx, exec, args, 'protocols.json');
    const data = await loadRecords(fs, path, 'protocols', exec?.signal);
    const protocol = addProtocol(data.protocols, args);
    await saveRecords(fs, path, data, policy, exec?.signal);
    return { file: path, protocol, total: data.protocols.length };
  },
});

const protocolListTool = (ctx) => define({
  name: 'molbio_protocol_list',
  description: 'List the protocol library (protocols.json in the workspace).',
  parameters: {
    type: 'object',
    properties: {
      file: { type: 'string', description: 'Protocols file; default protocols.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'protocols'],
    properties: {
      file: { type: 'string' },
      protocols: { type: 'array', items: PROTOCOL_SCHEMA },
    },
  },
  render(value) {
    if (value.protocols.length === 0) return `no protocols in ${value.file}`;
    const lines = [`${value.protocols.length} protocol(s) in ${value.file}:`];
    for (const protocol of value.protocols) {
      lines.push(`- ${protocol.id}: ${protocol.name}${protocol.category !== undefined ? ` [${protocol.category}]` : ''}${protocol.steps !== undefined ? ` (${protocol.steps.length} steps)` : ''}`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { fs, path } = recordDeps(ctx, exec, args, 'protocols.json');
    const data = await loadRecords(fs, path, 'protocols', exec?.signal);
    return { file: path, protocols: data.protocols };
  },
});

const protocolUpdateTool = (ctx) => define({
  safe: false,
  name: 'molbio_protocol_update',
  description: 'Update a protocol by id (from molbio_protocol_list). Only supplied fields change; steps replace the whole step list.',
  parameters: {
    type: 'object',
    required: ['id'],
    properties: {
      id: requiredString('Protocol id to update.'),
      name: { type: 'string' },
      category: { type: 'string' },
      steps: { type: 'array', items: { type: 'string' } },
      parameters: { type: 'object', additionalProperties: true },
      source_paper_id: { type: 'string' },
      file: { type: 'string', description: 'Protocols file; default protocols.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'found', 'total'],
    properties: {
      file: { type: 'string' },
      found: { type: 'boolean' },
      protocol: PROTOCOL_SCHEMA,
      total: { type: 'integer' },
    },
  },
  render(value) {
    return value.found
      ? `updated protocol "${value.protocol.name}" in ${value.file} (${value.total} total)`
      : `no protocol with that id in ${value.file} — list ids with molbio_protocol_list`;
  },
  async execute(args, exec) {
    const { fs, path, policy } = recordDeps(ctx, exec, args, 'protocols.json');
    const data = await loadRecords(fs, path, 'protocols', exec?.signal);
    const protocol = updateProtocol(data.protocols, args.id, args);
    if (protocol === undefined) return { file: path, found: false, total: data.protocols.length };
    await saveRecords(fs, path, data, policy, exec?.signal);
    return { file: path, found: true, protocol, total: data.protocols.length };
  },
});

const experimentLogTool = (ctx) => define({
  safe: false,
  name: 'molbio_experiment_log',
  description: 'Append an entry to the experiment log (experiments.json in the workspace): title, date (default today), optional protocol id, related paper ids, free-text notes and results.',
  parameters: {
    type: 'object',
    required: ['title'],
    properties: {
      title: requiredString('Experiment title.'),
      date: { type: 'string', description: 'Experiment date (YYYY-MM-DD); default today.' },
      protocol_id: { type: 'string', description: 'Protocol id from molbio_protocol_list.' },
      paper_ids: { type: 'array', items: { type: 'string' }, description: 'Related paper ids from the literature library.' },
      notes: { type: 'string' },
      results: { type: 'string' },
      file: { type: 'string', description: 'Experiments file; default experiments.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'experiment', 'total'],
    properties: {
      file: { type: 'string' },
      experiment: EXPERIMENT_SCHEMA,
      total: { type: 'integer' },
    },
  },
  render(value) {
    const e = value.experiment;
    const lines = [`logged experiment ${e.id} "${e.title}" (${e.date}) to ${value.file} (${value.total} total)`];
    if (e.protocol_id !== undefined) lines.push(`protocol: ${e.protocol_id}`);
    if (e.paper_ids !== undefined && e.paper_ids.length > 0) lines.push(`papers: ${e.paper_ids.join(', ')}`);
    if (e.results !== undefined) lines.push(`results: ${e.results}`);
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { fs, path, policy } = recordDeps(ctx, exec, args, 'experiments.json');
    const data = await loadRecords(fs, path, 'experiments', exec?.signal);
    const experiment = addExperiment(data.experiments, args);
    await saveRecords(fs, path, data, policy, exec?.signal);
    return { file: path, experiment, total: data.experiments.length };
  },
});

const experimentListTool = (ctx) => define({
  name: 'molbio_experiment_list',
  description: 'List the experiment log (experiments.json in the workspace).',
  parameters: {
    type: 'object',
    properties: {
      file: { type: 'string', description: 'Experiments file; default experiments.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'experiments'],
    properties: {
      file: { type: 'string' },
      experiments: { type: 'array', items: EXPERIMENT_SCHEMA },
    },
  },
  render(value) {
    if (value.experiments.length === 0) return `no experiments logged in ${value.file}`;
    const lines = [`${value.experiments.length} experiment(s) in ${value.file}:`];
    for (const experiment of value.experiments) {
      lines.push(`- ${experiment.id}: ${experiment.date} ${experiment.title}${experiment.protocol_id !== undefined ? ` [protocol ${experiment.protocol_id}]` : ''}`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { fs, path } = recordDeps(ctx, exec, args, 'experiments.json');
    const data = await loadRecords(fs, path, 'experiments', exec?.signal);
    return { file: path, experiments: data.experiments };
  },
});

function recordDeps(ctx, exec, args, defaultFile) {
  const fs = fsService(ctx);
  const policy = resolveSandboxPolicy(ctx, exec);
  const path = recordPath(args, exec, policy?.workspaceRoot, defaultFile);
  return { fs, path, policy };
}

// ── literature assistant ────────────────────────────────────────────────────

const PAPER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'title', 'added_at'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    added_at: { type: 'string' },
    pmid: { type: 'string' },
    url: { type: 'string' },
    authors: { type: 'string' },
    year: { type: 'string' },
    journal: { type: 'string' },
    note: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
  },
};

const PAPER_IN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title'],
  properties: {
    title: { type: 'string' },
    pmid: { type: 'string' },
    url: { type: 'string' },
    authors: { type: 'string' },
    year: { type: 'string' },
    journal: { type: 'string' },
    note: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
  },
};

function paperServiceDeps(ctx, exec, args) {
  const fs = ctx.get('fs');
  if (fs === undefined) throw new MolbioInputError('the filesystem service is not available in this composition; the paper library needs ctx.fs');
  const policy = resolveSandboxPolicy(ctx, exec);
  const path = libraryPath(args, exec, policy?.workspaceRoot);
  return { fs, path, policy };
}

const pubmedSearchTool = (ctx) => define({
  name: 'molbio_pubmed_search',
  description: 'Search PubMed for literature. With an NCBI API key (the api_key argument, the harness credential store under NCBI_API_KEY / MOLBIO_NCBI_API_KEY, or the environment) it queries the official E-utilities API and returns PubMed records with PMIDs, titles, journal/year, authors and DOI; without a key it falls back to the harness web-search service. Add the papers you keep to the reading library with molbio_paper_add. One query returns the PMIDs: search once with the combined terms, then fetch abstracts only for the PMIDs you will cite.',
  parameters: {
    type: 'object',
    required: ['query'],
    properties: {
      query: requiredString('Search query, e.g. "CRISPR base editing review 2024" or "site:pubmed.ncbi.nlm.nih.gov KRAS G12D".'),
      max_results: { type: 'integer', description: 'Maximum results (1-20, default 8).' },
      api_key: { type: 'string', description: 'Optional NCBI API key for the official PubMed E-utilities API. Resolution order: this argument, the harness credential store (NCBI_API_KEY / MOLBIO_NCBI_API_KEY), then the environment. Prefer the credential store: an inline key appears in the conversation transcript.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['query', 'backend', 'sources'],
    properties: {
      query: { type: 'string' },
      backend: { type: 'string', enum: ['pubmed-eutils', 'web-search'] },
      total_matches: { type: 'integer' },
      answer: { type: 'string' },
      sources: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['title', 'url'],
          properties: {
            title: { type: 'string' },
            url: { type: 'string' },
            snippet: { type: 'string' },
            pmid: { type: 'string' },
            doi: { type: 'string' },
            authors: { type: 'string' },
            journal: { type: 'string' },
            year: { type: 'string' },
          },
        },
      },
    },
  },
  render(value) {
    // State the credential channel in the transcript: a user who just stored a
    // key has to be able to tell that this call actually used it, and a caller
    // without one has to see why the fallback ran. Only the CHANNEL is named —
    // never a key, which never appears in a result.
    const via = value.backend === 'pubmed-eutils'
      ? ' via PubMed E-utilities (NCBI API key)'
      : ' via web search (no NCBI API key)';
    if (value.sources.length === 0) return `no results for "${value.query}"${via}`;
    const matches = value.total_matches === undefined
      ? ''
      : ` — ${value.total_matches} matching record${value.total_matches === 1 ? '' : 's'}`;
    const lines = [`results for "${value.query}"${via}${matches}:`];
    if (value.answer !== undefined) lines.push(value.answer);
    for (const source of value.sources) {
      const pmid = source.pmid !== undefined ? ` [PMID ${source.pmid}]` : '';
      lines.push(`- ${source.title}${pmid} — ${source.url}`);
      if (source.snippet !== undefined) lines.push(`  ${source.snippet}`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const maxResults = args.max_results ?? 8;
    if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > 20) {
      throw new MolbioInputError('max_results must be an integer between 1 and 20');
    }
    const web = ctx.get('web');
    const apiKey = await pubmedKey(args, ctx);
    if (apiKey !== undefined) {
      if (web === undefined || typeof web.fetch !== 'function') {
        throw new MolbioInputError('an NCBI API key was provided, but this deployment provides no web fetch capability (a composition limit, not an argument problem); the official PubMed API needs ctx.web.fetch');
      }
      const search = await eutilsRequest(web, pubmedSearchUrl(args.query, maxResults, apiKey), exec?.signal, 'PubMed esearch');
      const { ids, count } = parseEsearch(search);
      if (ids.length === 0) {
        return { query: args.query, backend: 'pubmed-eutils', total_matches: count, sources: [] };
      }
      const summary = await eutilsRequest(web, pubmedSummaryUrl(ids, apiKey), exec?.signal, 'PubMed esummary');
      const sources = parseEsummaryRecords(summary).map(esummarySource);
      return { query: args.query, backend: 'pubmed-eutils', total_matches: count, sources };
    }
    if (web === undefined) throw new MolbioInputError('the web search service is not available in this composition; molbio_pubmed_search needs ctx.web (or an NCBI API key plus ctx.web.fetch)');
    const result = await web.search({ query: args.query, maxResults }, exec?.signal);
    const sources = result.sources.map((source) => {
      const pmid = pmidFromUrl(source.url ?? '');
      return {
        title: source.title ?? '',
        url: source.url ?? '',
        ...source.snippet !== undefined && source.snippet !== '' ? { snippet: source.snippet } : {},
        ...pmid !== undefined ? { pmid } : {},
      };
    });
    return {
      query: args.query,
      backend: 'web-search',
      ...result.content !== undefined ? { answer: result.content } : {},
      sources,
    };
  },
});

const paperAddTool = (ctx) => define({
  safe: false,
  name: 'molbio_paper_add',
  description: 'Append papers to the literature library (a JSON file, default papers.json in the session workspace). Entries are deduplicated by PMID, then URL, then title+year. Takes an array of papers with at least a title; pmid/url/authors/year/journal/note/tags are optional.',
  parameters: {
    type: 'object',
    required: ['papers'],
    properties: {
      papers: { type: 'array', items: PAPER_IN_SCHEMA, description: 'Papers to add.' },
      file: { type: 'string', description: 'Library file path; default papers.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'added', 'total'],
    properties: {
      file: { type: 'string' },
      added: { type: 'array', items: PAPER_SCHEMA },
      total: { type: 'integer' },
    },
  },
  render(value) {
    return `added ${value.added.length} paper(s); library now holds ${value.total} paper(s) in ${value.file}`;
  },
  async execute(args, exec) {
    const { fs, path, policy } = paperServiceDeps(ctx, exec, args);
    const library = await loadLibrary(fs, path, exec?.signal);
    const added = addPapers(library, args.papers);
    await saveLibrary(fs, path, library, policy, exec?.signal);
    return { file: path, added, total: library.papers.length };
  },
});

const paperListTool = (ctx) => define({
  name: 'molbio_paper_list',
  description: 'List the literature library (default papers.json in the session workspace).',
  parameters: {
    type: 'object',
    properties: {
      file: { type: 'string', description: 'Library file path; default papers.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'papers'],
    properties: {
      file: { type: 'string' },
      papers: { type: 'array', items: PAPER_SCHEMA },
    },
  },
  render(value) {
    if (value.papers.length === 0) return `the library at ${value.file} is empty`;
    const lines = [`${value.papers.length} paper(s) in ${value.file}:`];
    for (const paper of value.papers) {
      lines.push(`- ${paper.id}: ${paper.title}${paper.year !== undefined ? ' (' + paper.year + ')' : ''}${paper.tags !== undefined && paper.tags.length > 0 ? ' [tags: ' + paper.tags.join(', ') + ']' : ''}`);
    }
    return lines.join('\n');
  },
  async execute(args, exec) {
    const { fs, path } = paperServiceDeps(ctx, exec, args);
    const library = await loadLibrary(fs, path, exec?.signal);
    return { file: path, papers: library.papers };
  },
});

const paperUpdateTool = (ctx) => define({
  safe: false,
  name: 'molbio_paper_update',
  description: 'Update one paper in the literature library by id (the id is the PMID, URL, or title:year key shown by molbio_paper_list). Only the supplied fields change; tags replace the whole tag list.',
  parameters: {
    type: 'object',
    required: ['id'],
    properties: {
      id: requiredString('The paper id to update.'),
      title: { type: 'string' },
      note: { type: 'string' },
      authors: { type: 'string' },
      year: { type: 'string' },
      journal: { type: 'string' },
      url: { type: 'string' },
      tags: { type: 'array', items: { type: 'string' } },
      file: { type: 'string', description: 'Library file path; default papers.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'found', 'total'],
    properties: {
      file: { type: 'string' },
      found: { type: 'boolean' },
      paper: PAPER_SCHEMA,
      total: { type: 'integer' },
    },
  },
  render(value) {
    if (!value.found) return `no paper with id in ${value.file} — list ids with molbio_paper_list`;
    return `updated "${value.paper.title}" in ${value.file} (${value.total} paper(s) total)`;
  },
  async execute(args, exec) {
    const { fs, path, policy } = paperServiceDeps(ctx, exec, args);
    const library = await loadLibrary(fs, path, exec?.signal);
    const paper = updatePaper(library, args.id, args);
    if (paper === undefined) return { file: path, found: false, total: library.papers.length };
    await saveLibrary(fs, path, library, policy, exec?.signal);
    return { file: path, found: true, paper, total: library.papers.length };
  },
});

const paperRemoveTool = (ctx) => define({
  safe: false,
  name: 'molbio_paper_remove',
  description: 'Remove one paper from the literature library by id (use molbio_paper_list to see ids).',
  parameters: {
    type: 'object',
    required: ['id'],
    properties: {
      id: requiredString('The paper id to remove.'),
      file: { type: 'string', description: 'Library file path; default papers.json in the workspace.' },
    },
  },
  outputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['file', 'removed', 'total'],
    properties: {
      file: { type: 'string' },
      removed: { type: 'boolean' },
      total: { type: 'integer' },
    },
  },
  render(value) {
    return value.removed
      ? `removed the paper; ${value.total} paper(s) remain in ${value.file}`
      : `no paper with that id in ${value.file} — list ids with molbio_paper_list`;
  },
  async execute(args, exec) {
    const { fs, path, policy } = paperServiceDeps(ctx, exec, args);
    const library = await loadLibrary(fs, path, exec?.signal);
    const removed = removePaper(library, args.id);
    if (removed) await saveLibrary(fs, path, library, policy, exec?.signal);
    return { file: path, removed, total: library.papers.length };
  },
});

export { pubmedAbstractTool, bibtexTool, protocolAddTool, protocolListTool, protocolUpdateTool, experimentLogTool, experimentListTool, pubmedSearchTool, paperAddTool, paperListTool, paperUpdateTool, paperRemoveTool };
