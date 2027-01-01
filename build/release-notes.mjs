/**
 * dsh-molbio-tools/build/release-notes.mjs
 *
 * Turn one CHANGELOG section into the body of a GitHub Release.
 *
 * WHAT A RELEASE SAYS, AND WHAT IT DOES NOT
 * -----------------------------------------
 * A release page answers one question for a user: "what do I get if I upgrade?"
 * That is **new tools** and **fixed behaviour**, nothing else. The CHANGELOG is
 * the opposite kind of document — it records the whole change, including internal
 * work (benchmarks, CI, docs, measurements) that a user does not act on.
 *
 * So the notes are a CONVENTION inside the version section, not a copy of it:
 * `### 新增工具` and `### 修复` are the only headings this script reads, and only
 * their top-level `- ` bullets are published. Everything else in that section
 * stays in the CHANGELOG. No npm install block, no version table, no "full entry"
 * link — the release page already shows the version, and install instructions
 * belong to the README.
 *
 * A version with neither heading is REFUSED rather than published with empty
 * notes: an empty Release is indistinguishable from a mistaken one. The format is
 * enforced by `build/check.mjs` (every run) and driven with mutated sections in
 * `test/release.mjs` (rules.md §9).
 *
 * USAGE
 * -----
 *   node build/release-notes.mjs --tag v0.28.2 --out release-notes.md
 *   node build/release-notes.mjs --tag v0.28.2        # print to stdout
 *
 * Section extraction lives in `build/release-preflight.mjs` (`changelogSection`),
 * so the gate and the notes never disagree about which text belongs to a version.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { changelogSection, tagVersion } from './release-preflight.mjs';

/** The only headings that reach a release, in the order they are emitted. */
const NOTE_SECTIONS = [
  { key: 'new', heading: '新增工具', title: '新增工具' },
  { key: 'fix', heading: '修复', title: '修复' },
];

/**
 * The bullets that belong in a GitHub Release.
 *
 * Top-level `- ` lines only: a continuation line or a nested bullet is detail
 * for the CHANGELOG, not for the release page.
 *
 * @param {string} body - one version's CHANGELOG body.
 * @returns {{new: string[], fix: string[]}}
 */
export function extractReleaseBullets(body) {
  const collected = { new: [], fix: [] };
  const sectionOf = new Map(NOTE_SECTIONS.map((entry) => [entry.heading, entry.key]));
  let current;
  for (const line of String(body).split('\n')) {
    const heading = /^###\s+(.+?)\s*$/.exec(line);
    if (heading !== null) {
      current = sectionOf.get(heading[1].trim());
      continue;
    }
    if (current === undefined || !line.startsWith('- ')) continue;
    const text = line.slice(2).trim();
    if (text !== '') collected[current].push(text);
  }
  return collected;
}

/**
 * Render the release body from bullets.
 * @param {{new?: string[], fix?: string[]}} bullets
 * @returns {string} markdown
 * @throws when there is nothing to announce (a release with no notes is a bug)
 */
export function renderNotes(bullets) {
  const blocks = [];
  for (const entry of NOTE_SECTIONS) {
    const items = bullets[entry.key] ?? [];
    if (items.length === 0) continue;
    blocks.push([`## ${entry.title}`, '', ...items.map((item) => `- ${item}`)].join('\n'));
  }
  if (blocks.length === 0) {
    throw new Error('no release-note bullets: add a "### 新增工具" or "### 修复" heading with "- " bullets to the CHANGELOG entry (docs/change-process.md §5)');
  }
  return blocks.join('\n\n');
}

/**
 * The GitHub Release body for one tag.
 *
 * @param {string} tag - the release tag (`v0.28.2`).
 * @param {{root?: string, changelog?: string}} [options] `changelog` overrides the file (tests).
 * @returns {string} markdown
 */
export function releaseNotes(tag, { root = resolve(fileURLToPath(import.meta.url), '..', '..'), changelog } = {}) {
  const parsed = tagVersion(tag);
  if (parsed.error !== undefined) throw new Error(parsed.error);
  const { version } = parsed;
  const text = changelog ?? readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  const section = changelogSection(text, version);
  if (!section.found) {
    throw new Error(`CHANGELOG.md has no "## ${version}" section, so this release has no notes (write one before tagging)`);
  }
  return renderNotes(extractReleaseBullets(section.body));
}

export const USAGE = 'usage: node build/release-notes.mjs --tag v<version> [--out <file>]';

/**
 * Parse the command line without touching the filesystem.
 *
 * Kept pure and exported so the missing-value cases can be asserted in-process:
 * `--out` with no value used to reach `writeFileSync(undefined)` and die with an
 * unhandled TypeError after all the notes had been produced. A CLI misuse must
 * print the usage and exit non-zero, not throw a stack trace.
 *
 * @param {string[]} argv - arguments after the script name.
 * @param {Record<string, string|undefined>} [env]
 * @returns {{tag: string, out: string|undefined, errors: string[]}}
 */
export function cliOptions(argv, env = process.env) {
  const tagIndex = argv.indexOf('--tag');
  const outIndex = argv.indexOf('--out');
  const tag = tagIndex === -1 ? (env.GITHUB_REF_NAME ?? '') : argv[tagIndex + 1];
  const out = outIndex === -1 ? undefined : argv[outIndex + 1];
  const errors = [];
  if (tag === undefined || tag === '' || (tagIndex !== -1 && tag.startsWith('--'))) {
    errors.push('pass --tag v<version> (or set GITHUB_REF_NAME)');
  }
  if (outIndex !== -1 && (out === undefined || out === '' || out.startsWith('--'))) {
    errors.push('--out needs a file path');
  }
  return { tag: tag ?? '', out, errors };
}

function main() {
  const options = cliOptions(process.argv.slice(2));
  if (options.errors.length > 0) {
    for (const error of options.errors) console.error(`release-notes: ${error}`);
    console.error(USAGE);
    process.exit(1);
  }
  const { tag, out } = options;
  let notes;
  try {
    notes = releaseNotes(tag);
  } catch (error) {
    console.error(`release-notes FAILED: ${error.message}`);
    process.exit(1);
  }
  if (out === undefined) {
    console.log(notes);
    return;
  }
  try {
    writeFileSync(out, `${notes}\n`, 'utf8');
  } catch (error) {
    console.error(`release-notes FAILED: cannot write ${out}: ${error.message}`);
    process.exit(1);
  }
  console.log(`release notes for ${tag} written to ${out}`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main();
}
