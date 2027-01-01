/**
 * dsh-molbio-tools/benchmark/harness.mjs
 *
 * Locate an installed DSH harness and read compositions with ITS YAML dialect.
 *
 * The benchmark has to agree with `test/preset-health.mjs` on two facts that
 * are easy to get subtly wrong, so this module is the single source they share:
 *
 *  - **which harness** is installed (`DSH_HARNESS_ROOT`, the global npm prefix,
 *    then the known system locations), and
 *  - **how a patch file is parsed**: not with stock YAML, but with the Loader's
 *    own `entryListSchema`, whose `!!js` scalar tag round-trips as an
 *    `{ __jsExpr }` node. Stock `yaml.load` turns `disabled: !!js ...` into a
 *    *string*, which compares unequal to the node the Loader produces — a
 *    comparison done with the wrong dialect reports drift that is not there.
 */

import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

/**
 * Where a global npm prefix keeps the harness package.
 *
 * The two layouts are not platform-specific in practice: npm_config_prefix can
 * point at either, so both are always tried rather than guessing from
 * process.platform.
 */
export function packageDirsUnderPrefix(prefix) {
  return [
    join(prefix, 'node_modules', '@deepseek-ai', 'dsh'),
    join(prefix, 'lib', 'node_modules', '@deepseek-ai', 'dsh'),
  ];
}

/**
 * The command that answers `npm prefix -g`.
 *
 * On Windows, spawning `npm.cmd` without a shell throws EINVAL (Node refuses to
 * execute a .cmd directly). Running npm's own JS entry with this Node avoids a
 * shell entirely; when that entry is not beside node, fall back to shell:true.
 * That fallback is safe because every argument here is a literal — no task text
 * or user value is ever concatenated into the command.
 */
export function npmPrefixInvocation() {
  const args = ['prefix', '-g'];
  const npmCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (existsSync(npmCli)) return { command: process.execPath, args: [npmCli, ...args], shell: false };
  if (process.platform === 'win32') return { command: 'npm.cmd', args, shell: true };
  return { command: 'npm', args, shell: false };
}

/** The global npm prefix, or undefined when npm is absent or cannot be queried. */
export function npmGlobalPrefix() {
  try {
    const invocation = npmPrefixInvocation();
    const prefix = execFileSync(invocation.command, invocation.args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      shell: invocation.shell,
      windowsHide: true,
    }).trim();
    return prefix === '' ? undefined : prefix;
  } catch {
    return undefined;
  }
}

/** Strip the `@deepseek-ai/` scope for the npm/global-prefix probe. */
function harnessCandidates() {
  const candidates = [];
  if (process.env.DSH_HARNESS_ROOT) candidates.push(process.env.DSH_HARNESS_ROOT);
  // The global npm prefix is asked FIRST because it is the only portable
  // answer: a literal `C:\Users\<name>\AppData\...` probe (which this list used
  // to start with) is wrong on every machine but one, and there is no way to
  // tell from the code that it is wrong — the resolver just falls through and
  // reports "no harness installed".
  const prefix = npmGlobalPrefix();
  if (prefix) candidates.push(...packageDirsUnderPrefix(prefix));
  // The npm_config_prefix fallback supports BOTH layouts: Windows installs put
  // packages under <prefix>/node_modules, Unix under <prefix>/lib/node_modules.
  if (process.env.npm_config_prefix) candidates.push(...packageDirsUnderPrefix(process.env.npm_config_prefix));
  if (process.env.APPDATA !== undefined) candidates.push(...packageDirsUnderPrefix(join(process.env.APPDATA, 'npm')));
  for (const probe of ['/usr/local/lib/node_modules/@deepseek-ai/dsh', '/usr/lib/node_modules/@deepseek-ai/dsh']) {
    candidates.push(probe);
  }
  return candidates;
}

/**
 * The installed harness root that actually contains the DSH packages.
 *
 * @param {string} [explicit] a `--dsh <root>` value, tried first.
 * @returns {string|undefined} the resolved root, or undefined when none is installed.
 */
export function findHarnessRoot(explicit) {
  const candidates = explicit ? [explicit, ...harnessCandidates()] : harnessCandidates();
  for (const candidate of candidates) {
    if (candidate && existsSync(join(candidate, 'node_modules', '@deepseek-ai', 'dsh-persona', 'package.json'))) {
      return resolve(candidate);
    }
  }
  return undefined;
}

/** Where the harness keeps its own dependencies. */
export function packagesDir(harnessRoot) {
  return join(harnessRoot, 'node_modules', '@deepseek-ai');
}

/** Node's upward `node_modules` walk, the same rule the preset roster uses. */
export function packageInstalled(name, from) {
  const pkg = name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/');
  let dir = from;
  for (;;) {
    if (existsSync(join(dir, 'node_modules', pkg, 'package.json'))) return join(dir, 'node_modules', pkg);
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/** The ESM entry a package exposes as its default export. */
export function entryOf(pkgDir, exportsField) {
  const pick = (value) => {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object') return pick(value.default ?? value.import ?? value.require);
    return undefined;
  };
  const relative = pick(exportsField) ?? 'index.js';
  return join(pkgDir, relative.replace(/^\.\//, ''));
}

/** Import an installed package by its own manifest, scope-independent. */
export async function importPackage(name, harnessRoot) {
  const pkgDir = packageInstalled(name, harnessRoot);
  if (pkgDir === undefined) throw new Error(`benchmark: ${name} is not installed beside the harness`);
  const manifest = JSON.parse(await readFile(join(pkgDir, 'package.json'), 'utf8'));
  return await import(pathToFileURL(entryOf(pkgDir, manifest.exports?.['.'] ?? manifest.exports ?? manifest.main)).href);
}

/**
 * The Loader's YAML dialect, loaded once per process.
 *
 * DSH 0.2.3-alpha.1 moved Include from `js-yaml` + an exported
 * `entryListSchema` to the `yaml` package + `parseEntryYaml` (YAML 1.2 core
 * schema plus the `!!js` tag). The exported parser is the only correct entry
 * point: `js-yaml` is no longer installed beside the harness, and a stock
 * `yaml.load` rejects the bundle patches with
 * `unknown tag !<tag:yaml.org,2002:js>`.
 *
 * Both shapes are supported so this suite can still validate an OLDER installed
 * harness — the same reason the composition reader stays harness-driven instead
 * of hard-coding one parser version. `parse` is synchronous in both branches.
 *
 * @param {string} harnessRoot the installed harness.
 * @returns {Promise<{parse: (text: string) => unknown, describe: string}>} the
 *   dialect's parser, plus a label for report headers.
 */
export async function loaderYaml(harnessRoot) {
  const include = await importPackage('@deepseek-ai/cordis-plugin-include', harnessRoot);
  const { entryListSchema } = include;
  const hasParse = typeof include.parseEntryYaml === 'function';
  const hasStringify = typeof include.stringifyEntryYaml === 'function';
  // The dialect is js-yaml's JSON schema plus one tag: `!!js <expr>`, which
  // round-trips as `{ __jsExpr }`. Reading without the tag turns an expression
  // into a plain string; writing without it cannot put the tag back — and the
  // profile patch carries `disabled: !!js ...` rows, so BOTH halves are needed.
  //
  // js-yaml is ONLY needed by the legacy shape. Current harnesses export
  // parseEntryYaml/stringifyEntryYaml and no longer install js-yaml beside
  // themselves; importing it unconditionally made parseEntryYaml unusable on
  // exactly those harnesses. Load it only when a legacy half needs it.
  let yaml;
  const importJsYaml = async () => {
    if (yaml === undefined) yaml = (await importPackage('js-yaml', harnessRoot)).default;
    return yaml;
  };
  const dump = hasStringify
    ? (document) => include.stringifyEntryYaml(document, { lineWidth: -1 })
    : entryListSchema === undefined
      ? () => { throw new Error('benchmark: this harness exposes neither stringifyEntryYaml nor entryListSchema to serialize a profile patch with'); }
      : (document) => {
          if (yaml === undefined) {
            throw new Error('benchmark: js-yaml is required to serialize a profile patch on this harness, but it is not installed beside the harness');
          }
          return yaml.dump(document, { schema: entryListSchema, noRefs: true, lineWidth: -1 });
        };
  if (hasParse) {
    // A harness with the modern parser must keep working even when js-yaml is
    // absent. If only the dump fallback needs js-yaml, a missing package is
    // reported when dump() is actually called rather than breaking parsing.
    if (!hasStringify && entryListSchema !== undefined) {
      try { await importJsYaml(); } catch { /* dump() explains what is missing */ }
    }
    return { parse: (text) => include.parseEntryYaml(text), dump, describe: 'yaml@2 (Include.parseEntryYaml)' };
  }
  await importJsYaml();
  return {
    parse: (text) => yaml.load(text, { schema: entryListSchema }),
    dump,
    describe: 'js-yaml (Include.entryListSchema)',
  };
}

/**
 * Parse a composition (or any patch layer) with the Loader's own dialect.
 *
 * @param {string} path the YAML file.
 * @param {string} harnessRoot the installed harness.
 * @returns {Promise<unknown>} the parsed document.
 */
export async function readComposition(path, harnessRoot) {
  const { parse } = await loaderYaml(harnessRoot);
  return parse(await readFile(path, 'utf8'));
}

/** The harness version, for report headers. */
export async function harnessVersion(harnessRoot) {
  return JSON.parse(await readFile(join(harnessRoot, 'package.json'), 'utf8')).version;
}

/**
 * The JavaScript entry point of the `dsh` launcher, from its own manifest.
 *
 * The benchmark spawns this with `process.execPath` instead of calling the
 * `dsh` shim, because the shim is a `.cmd`/`.ps1`/shell script and Node refuses
 * to spawn a `.cmd` without `shell: true` — and `shell: true` CONCATENATES
 * argv rather than escaping it, so on Windows a task instruction arrived as its
 * first word only (`"Save this text exactly:\n\n…"` reached the model as
 * `Save`). Running the real JS entry with an argv array and no shell is the
 * only form that carries a multi-line instruction intact on every platform.
 *
 * @param {string} harnessRoot the installed harness.
 * @returns {Promise<{entry: string, node: string}>}
 */
export async function launcherCommand(harnessRoot) {
  // Installed npm layouts expose the CLI manifest at the harness root. The
  // packaged Desktop runtime root is `@deepseek-ai/dsh-desktop-runtime` and
  // carries the CLI one level down under node_modules/@deepseek-ai/dsh, so
  // resolve that package when the root has no bin.dsh of its own.
  let cliRoot = harnessRoot;
  let manifest = JSON.parse(await readFile(join(cliRoot, 'package.json'), 'utf8'));
  let relative = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.dsh;
  if (typeof relative !== 'string') {
    const nested = join(harnessRoot, 'node_modules', '@deepseek-ai', 'dsh');
    if (existsSync(join(nested, 'package.json'))) {
      cliRoot = nested;
      manifest = JSON.parse(await readFile(join(nested, 'package.json'), 'utf8'));
      relative = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.dsh;
    }
  }
  if (typeof relative !== 'string') {
    throw new Error(`benchmark: neither ${harnessRoot} nor its nested @deepseek-ai/dsh package declares a \`bin.dsh\` entry`);
  }
  const entry = join(cliRoot, relative);
  if (!existsSync(entry)) throw new Error(`benchmark: the dsh launcher entry is missing: ${entry}`);
  return { entry, node: process.execPath };
}
