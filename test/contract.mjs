/**
 * dsh-molbio-tools/test/contract.mjs
 *
 * The panel's contract with the HOST framework and its client packages.
 *
 * The other client tests cover what this repository controls: the artifact
 * format (`client.mjs`), the data path, the components (`panel-render.mjs`),
 * and the boot-graph mount (`client-mount.mjs`). None of them notices when DSH
 * changes something the panel RELIES on — and that is exactly how the preset
 * broke on 0.1.5-alpha.2 (a plugin's Config contract moved and the composition
 * stopped loading, with every test still green).
 *
 * This file pins the runtime contract by reading the INSTALLED harness:
 *
 *   1. the hook-prop naming rule (`standardHookPropName`) in the shell bundle,
 *      which is what turns the root hook `sessions` into the `useSessions` prop
 *      the panel body destructures;
 *   2. the tab-body props and services the shipped packages already use for the
 *      same seats — `sessionId`, `useProjection`, `useSession`, and the
 *      `remote:workspaceFiles` namespace;
 *   3. the `workspaceFiles` methods the panel calls, in BOTH the host Remote and
 *      the client-side call sites;
 *   4. this package's own bundle: the exact registrations and calls it makes;
 *   5. the image hand-off (v18): `ImageBlock`/`ImageAttachmentRef`, the store's
 *      `saveImage`, the route rule `read_image` gates on — plus the harness's own
 *      image admission decoding the PNG our rasterizer writes, and refusing a
 *      corrupt one. The companion check pinned the REASON for that design: the
 *      fs seam was text-only, so a `png_path` file could not exist. 0.3.0-rc.1
 *      grew that write, so the same check now pins the new capability and the
 *      base provider's default refusal — the design decision stays explicit.
 *
 * A failure here means "DSH moved something the panel depends on", and the fix
 * is a panel change — not a test change. Assertions therefore look for the
 * CONTRACT (a rule, a call, a service name), never for incidental formatting.
 *
 * Usage: node test/contract.mjs [--dsh <harness root>]
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { findHarnessRoot } from '../benchmark/harness.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = resolve(here, '..');

/** The aggregate plugin source: the thin entry plus every tools/*.mjs definition file. */
function pluginSourceText() {
  return ['index.mjs', ...readdirSync(join(packageRoot, 'tools')).filter((file) => file.endsWith('.mjs')).sort().map((file) => 'tools/' + file)]
    .map((file) => readFileSync(join(packageRoot, file), 'utf8')).join('\n');
}
const argv = process.argv.slice(2);
const dshFlag = argv.indexOf('--dsh');
const explicitHarness = dshFlag === -1 ? undefined : argv[dshFlag + 1];
// `--dsh` still wins, but the fallback is the shared resolver (`DSH_HARNESS_ROOT`,
// the global npm prefix, then the known system locations) rather than one
// hardcoded `%APPDATA%` layout, which only exists on Windows.
const harnessRoot = explicitHarness ?? findHarnessRoot(undefined);
assert.ok(harnessRoot !== undefined, 'could not locate an installed DSH harness (pass --dsh <root> or set DSH_HARNESS_ROOT)');
const packagesDir = join(harnessRoot, 'node_modules', '@deepseek-ai');

assert.ok(existsSync(packagesDir), `the harness packages must be installed at ${packagesDir}`);
console.log(`harness : ${harnessRoot}`);

/**
 * Locate an installed @deepseek-ai package. The harness keeps some packages in
 * its own nested `node_modules` and others one level up, so ask both.
 */
function packageDir(pkg) {
  for (const base of [join(harnessRoot, 'node_modules'), dirname(harnessRoot)]) {
    const candidate = join(base, ...pkg.split('/'));
    if (existsSync(join(candidate, 'package.json'))) return candidate;
  }
  return join(harnessRoot, 'node_modules', ...pkg.split('/'));
}

/**
 * Resolve a package's client entry the way the boot scan does: read its OWN
 * `exports["./client"]` and take the `browser` condition (the shell is the
 * browser), then `default`.
 *
 * The path is NOT assumed to be `lib/client.js`. 0.2.1-rc.2 moved
 * `@deepseek-ai/dsh-client-connection` to `lib/client.browser.js`; a hardcoded
 * filename reported a package the scanner loads fine, which is a test defect
 * wearing a contract failure's clothes.
 *
 * @param {string} dir the installed package directory.
 * @returns {string|undefined} an absolute entry path, or undefined when the
 *   package declares no `./client` export (it is not a client package).
 */
function clientEntryPath(dir) {
  const manifestPath = join(dir, 'package.json');
  if (!existsSync(manifestPath)) return undefined;
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const entry = manifest.exports?.['./client'];
  const rel = typeof entry === 'string' ? entry : entry?.browser ?? entry?.default;
  return typeof rel === 'string' ? join(dir, rel) : undefined;
}

/** Read one installed client bundle, or undefined when the package is absent. */
function clientBundle(pkg) {
  const path = join(packageDir(pkg), 'lib', 'client.js');
  return existsSync(path) ? { path, text: readFileSync(path, 'utf8') } : undefined;
}

/** Read one installed host half, or undefined. */
function hostHalf(pkg) {
  const path = join(packageDir(pkg), 'lib', 'index.js');
  return existsSync(path) ? { path, text: readFileSync(path, 'utf8') } : undefined;
}

/**
 * The declaration evidence for a contract check, from whichever copy this
 * installation carries.
 *
 * The npm packages ship `lib/types/*.d.ts`; the DESKTOP build (app.asar)
 * strips them to save space (`dsh-fs` ships no `lib/types` at all and
 * `dsh-llm` keeps only the declarations `lib/typert.host.js` embeds for its
 * type registry). The contract is the same in both builds, so a desktop
 * verification must not report the packaging difference as a contract change.
 * The fallbacks therefore read the same declarations where the build kept them;
 * `\n`/`\"` escapes in the embedded copy are unescaped so one regex serves
 * both.
 *
 * This is still a guard: when NO candidate exists the check fails loudly
 * instead of skipping, and `the declaration guard still fails when a
 * declaration moves` below drives the same assertions with mutated text.
 *
 * @param pkg the `@deepseek-ai/*` package name.
 * @param candidates package-relative paths, in preference order.
 * @returns the first existing file's text and path.
 */
function declarationEvidence(pkg, candidates) {
  const dir = packageDir(pkg);
  for (const relative of candidates) {
    const path = join(dir, relative);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, 'utf8').replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\'/g, "'");
    return { text, path };
  }
  assert.fail(`${pkg} ships none of ${candidates.join(', ')} — the declaration guard cannot read its evidence`);
}

/** The ImageBlock half of the picture contract, over a declaration text. */
function assertImageBlockDeclared(types) {
  const imageBlock = /interface ImageBlock \{[\s\S]*?\n\}/.exec(types)?.[0] ?? '';
  assert.match(imageBlock, /type: 'image'/, 'ImageBlock still declares type "image"');
  assert.match(imageBlock, /attachment: ImageAttachmentRef/, 'and still carries a durable attachment reference');
}

/** The ImageAttachmentRef fields our output value mirrors. */
function assertImageRefDeclared(types) {
  const ref = /interface ImageAttachmentRef \{[\s\S]*?\n\}/.exec(types)?.[0] ?? '';
  for (const field of ['attachmentId', 'mediaType', 'bytes', 'width', 'height']) {
    assert.ok(ref.includes(`${field}:`), `ImageAttachmentRef still carries ${field}`);
  }
}

/**
 * The store method the picture hand-off calls: the TypeScript declaration on a
 * build that ships types, or the runtime method that implements it on the
 * desktop build, which strips `lib/types`.
 */
function assertSaveImageDeclared(indexTypes) {
  const declared = /saveImage\(input: SaveImageAttachment\): Promise<ImageAttachmentRef>/.test(indexTypes);
  const implemented = /async saveImage\(input\)/.test(indexTypes);
  assert.ok(declared || implemented, 'the store still exposes saveImage');
}

/**
 * The binary write the filesystem seam carries (0.3.0-rc.1; 0.4.1-alpha.1
 * replaced the optional `expected` guard with a required FsWriteOptions object).
 *
 * v18 shipped every picture as an attachment because the seam could not store
 * bytes. That reason is gone: `FileSystem.writeBytes` is declared on the seam,
 * the base provider still refuses it by default, and `dsh-fs-local` implements
 * it under the same lock as the text writes. The guard pins the CURRENT contract
 * (including the options object 0.4.1-alpha.1 requires) so the design decision
 * (attachment hand-off as the only route) has to be revisited deliberately —
 * see docs/rules.md §5 and the CHANGELOG note — instead of quietly staying stale.
 */
function assertFsBinaryWrite(fsIndexText, localIndexText) {
  assert.match(
    fsIndexText,
    /writeBytes\(target, data, options, signal, sandboxPolicy\)\s*\{/,
    'the filesystem seam still declares writeBytes(target, data, options, …)',
  );
  assert.ok(fsIndexText.includes('cannot write bytes'), 'and the base provider still refuses bytes by default');
  assert.match(localIndexText, /writeBytes\(/, 'the local backend implements the binary write');
  assert.match(
    localIndexText,
    /this\.files\.writeBytes\(/,
    'and routes it through the backend under its write lock',
  );
}

/** Every file under a directory, bounded (the shell bundle ships under dist/). */
function filesUnder(dir, limit = 400) {
  const out = [];
  const walk = (current) => {
    if (out.length >= limit) return;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      if (out.length >= limit) return;
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else out.push(path);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out;
}

const checks = [];
const check = (name, run) => checks.push({ name, run });

/**
 * The root-hook contribution `@deepseek-ai/dsh-client-ui-session` makes, as
 * two whitespace-tolerant shapes: the CALL (provideRoot with a `hooks` object)
 * and the SOURCE NAME (`sessions`, which becomes the `useSessions` prop).
 * Kept as named regexes so the check below can prove they are neither
 * format-bound nor vacuous.
 */
const PROVIDE_ROOT_HOOKS = /ctx\.slots\.provideRoot\(\s*\{\s*hooks\s*:\s*\{/;
const PROVIDE_ROOT_SESSIONS = /provideRoot\(\s*\{\s*hooks\s*:\s*\{\s*sessions\s*:/;

// ── 1. the hook-prop naming rule ────────────────────────────────────────────

/**
 * Every file that can carry the slot service's evidence, in preference order.
 *
 * 0.2.3-alpha.3 turned `dsh-client-ui-slots` (and `-ui-renderer`,
 * `-ui-session`) into dynamic client packages: the SlotCore guard, the
 * `standardHookPropName` rule, and the `inject()` wait all moved from the Web
 * shell bundle (`dsh-web-frontend/dist`) into those packages' `lib/client.js`.
 * The shell bundle is kept first so an OLDER installed harness still verifies,
 * and the contract is read from whichever copy this installation ships — the
 * same widening 0.2.2-rc.1 forced on the toolview check.
 *
 * @returns {{path: string, text: string}[]} candidate sources.
 */
function slotServiceSources() {
  const sources = [];
  const shellDir = join(packagesDir, 'dsh-web-frontend', 'dist');
  if (existsSync(shellDir)) {
    for (const path of filesUnder(shellDir)) {
      if (path.endsWith('.js')) sources.push({ path, text: readFileSync(path, 'utf8') });
    }
  }
  for (const pkg of [
    '@deepseek-ai/dsh-client-ui-slots',
    '@deepseek-ai/dsh-client-ui-renderer',
    '@deepseek-ai/dsh-client-ui-session',
  ]) {
    const bundle = clientBundle(pkg);
    if (bundle !== undefined) sources.push({ path: bundle.path, text: bundle.text });
  }
  return sources;
}

/**
 * The `use<Capitalised(Source)>` rule, over any source text that carries it.
 *
 * Extracted so `test/release.mjs`-style mutation experiments can drive it
 * (rules.md rule 9): every failure mode below has a demonstration in the
 * self-check at the end of this file.
 *
 * @param {string} text the bundle text that declares `standardHookPropName`.
 * @param {string} path where it came from, for the failure messages.
 */
function assertHookPropRule(text, path) {
  // The rule is still exported under its stable name from the slots module.
  // 0.1.6-alpha.1 minified it into a CLASS METHOD (`$c(t){return ...}`)
  // instead of the 0.1.5-alpha.2 `function $c(t){...}`, and 0.3.0-rc.1 moved
  // it into the client packages and changed the empty-name fallback from
  // `?? ""` to `?? `` `; assert the RULE, not one minifier spelling of it, so a
  // future bundler change reports the contract (does the shell still capitalise
  // the hook source?) rather than its formatting.
  assert.ok(
    /exports\.standardHookPropName\s*=|standardHookPropName\s*:\s*[A-Za-z_$]/.test(text),
    `the rule is still exported under its stable name in ${path}`,
  );
  const at = text.indexOf('standardHookPropName');
  assert.ok(at !== -1, `the rule's stable name is present in ${path}`);
  // A window around the declaration, bounded so it cannot reach into another
  // function: the rule is one short body.
  const window = text.slice(Math.max(0, at - 120), at + 320);
  assert.match(window, /use\$\{/, `the rule still builds the prop name from "use" plus an interpolation in ${path}`);
  assert.match(window, /\[0\]\?\.toUpperCase\(\)/, `and capitalises the source's first character in ${path}`);
  assert.match(window, /\.slice\(1\)|\.substring\(1\)/, `and takes the rest of the source in ${path}`);
}

check('the shell derives hook props as use<Capitalised(Source)>', () => {
  const sources = slotServiceSources();
  assert.ok(sources.length > 0, 'the web shell or a client package that owns the slot service is installed');
  const source = sources.find((candidate) => candidate.text.includes('standardHookPropName'));
  assert.ok(source !== undefined, 'the use<Name> rule is implemented where the slot service lives');
  assertHookPropRule(source.text, source.path);
});

// ── 2. the props and services the shipped packages use for these seats ──────

check('a session-scope tab body receives sessionId + workspace projections (official precedent)', () => {
  const files = clientBundle('@deepseek-ai/dsh-client-ui-sidebar-files');
  assert.ok(files !== undefined, 'ui-sidebar-files is installed');
  // DSH 0.4.0's tab bodies read useTabInfo, sessionId, useSession and
  // useProjection. The CONTRACT is the props, not the function's name, so
  // match the destructuring rather than one identifier.
  assert.match(
    files.text,
    /function [A-Za-z_$][\w$]*\(\{(?=[^}]*\buseTabInfo\b)(?=[^}]*\bsessionId\b)(?=[^}]*\buseProjection\b)(?=[^}]*\buseSession\b)/,
    'the official tab body receives useTabInfo + sessionId + useProjection + useSession from its props',
  );
  // 0.4.0 exposes the Session's absolute workspace as two projections plus the
  // Session summary fallback. The official bundle is MINIFIED, so pin the
  // calls, not one spelling of their surrounding function.
  assert.match(files.text, /useProjection\(\s*[`"']workingDirectoryHost[`"']\s*\)/, 'the official body reads the workingDirectoryHost projection');
  assert.match(files.text, /useProjection\(\s*[`"']workingDirectory[`"']\s*\)/, 'and the workingDirectory projection');
  assert.match(files.text, /useSession\(\s*[A-Za-z_$][\w$]*\s*=>\s*[A-Za-z_$][\w$]*\.cwd\s*\)/, 'and the Session summary cwd as its final fallback');
  assert.ok(files.text.includes('remote:workspaceFiles'), 'and injects the colon-associated workspaceFiles namespace');
  assert.match(files.text, /["'\x60]slots["'\x60]/, 'and injects the slot registry');
  assert.match(files.text, /["'\x60]sidebarRightTabs["'\x60]/, 'and the right-sidebar tab registry');
});

check('the sessions root hook is provided by the session client package', () => {
  const session = clientBundle('@deepseek-ai/dsh-client-ui-session');
  assert.ok(session !== undefined, 'ui-session is installed');
  // Whitespace-tolerant on purpose (0.1.6-alpha.2 writes the same call across
  // four indented lines instead of one; the CONTRACT is "provideRoot with a
  // hooks object", never one minifier's spacing). Same posture as the line
  // below, and the reason this file's header says assertions pin rules.
  assert.ok(PROVIDE_ROOT_HOOKS.test(session.text), 'it contributes root hooks');
  assert.ok(PROVIDE_ROOT_SESSIONS.test(session.text), 'the root hook source is named `sessions`');
  // `sessions` -> `useSessions` under the rule asserted above.
  assert.match(session.text, /installScope\(\s*["'\x60]session["'\x60]/, 'and installs the session scope those props belong to');
});

// The two assertions above read a MINIFIED bundle, so they must survive the
// minifier's choice of line breaks. Prove that on the one hand (four spellings
// of the same call all pass) and prove they are not vacuous on the other (a
// renamed hook source still fails) — otherwise "make it whitespace-tolerant"
// quietly becomes "stop checking anything".
check('the root-hook assertions accept any spelling but still check the contract', () => {
  const spellings = [
    'ctx.slots.provideRoot({ hooks: { sessions: ctx.sessions.list }, keyedHooks: {} });',
    'ctx.slots.provideRoot({\n\t\t\thooks: {\n\t\t\t\tsessions: ctx.sessions.list\n\t\t\t}\n\t\t});',
    'ctx.slots.provideRoot({hooks:{sessions:ctx.sessions.list}});',
    'ctx.slots.provideRoot( {  hooks : {  sessions : x } } );',
  ];
  for (const spelling of spellings) {
    assert.ok(PROVIDE_ROOT_HOOKS.test(spelling), `accepts: ${spelling.split('\n')[0].slice(0, 40)}`);
    assert.ok(PROVIDE_ROOT_SESSIONS.test(spelling), `and finds the sessions source in: ${spelling.split('\n')[0].slice(0, 40)}`);
  }
  const renamed = 'ctx.slots.provideRoot({\n\t\t\thooks: {\n\t\t\t\thookz: ctx.sessions.list\n\t\t\t}\n\t\t});';
  assert.ok(PROVIDE_ROOT_HOOKS.test(renamed), 'the call is still a root-hook contribution');
  assert.ok(!PROVIDE_ROOT_SESSIONS.test(renamed), 'but a renamed hook source is NOT accepted');
});

// ── 3. the workspaceFiles methods the panel calls ───────────────────────────

check('workspaceFiles exposes list / read / readBytes on the host Remote', () => {
  const host = hostHalf('@deepseek-ai/dsh-api-workspace-files');
  assert.ok(host !== undefined, 'api-workspace-files is installed');
  // 0.1.7-alpha.1 REMOVED `readAll` and replaced it with `readBytes`, whose
  // `data` is a Uint8Array the gateway lifts into a base64 ATTACHMENT (see
  // `encodeRpcResult`/`writeBytes` in dsh-api-gateway) rather than inlining it
  // as base64 text. Every supported release therefore has `readBytes` and no
  // `readAll`; the panel calls `readBytes` directly.
  for (const method of ['async list(', 'async read(', 'async readBytes(']) {
    assert.ok(host.text.includes(method), `the host Remote implements ${method.trim()}`);
  }
  assert.ok(host.text.includes('workspace-file/not-found'), 'the wire still carries the not-found code the empty-library state keys on');
  // The panel now asks for the complete file by omitting `options.range`; the
  // host applies its configured maxFileBytes cap (32 MiB by default) and
  // returns an explicit too-large failure above it. Pin that the cap exists on
  // the installed host so the complete-read contract has a real limit behind it.
  assert.ok(host.text.includes('maxFileBytes'), 'readBytes exposes the complete-file cap used when options.range is omitted');
  const gateway = hostHalf('@deepseek-ai/dsh-api-gateway');
  assert.ok(gateway !== undefined, 'api-gateway is installed (it owns the byte attachment encoding)');
  assert.ok(
    /writeBytes\s*=\s*\(bytes,\s*path\)/.test(gateway.text) && gateway.text.includes('Uint8Array'),
    'the gateway still lifts Uint8Array results into attachments (the shape the panel decodes)',
  );
});

check('official client packages call the same workspaceFiles methods', () => {
  const files = clientBundle('@deepseek-ai/dsh-client-ui-sidebar-files');
  assert.match(files.text, /workspaceFiles\.list\(\s*sessionId\s*,\s*location\s*,\s*signal\s*\)/, 'ui-sidebar-files calls list(sessionId, location, signal)');
  const docPreview = clientBundle('@deepseek-ai/dsh-client-ui-sidebar-documentpreview');
  if (docPreview !== undefined) {
    const usesRead = /workspaceFiles\.read(All|Bytes)?\(/.exec(docPreview.text);
    assert.ok(usesRead !== null, 'ui-sidebar-documentpreview reads through the same namespace');
    assert.match(docPreview.text, /workspaceFiles\.read\(\s*sessionId\s*,\s*location\s*,\s*\{\s*offset\s*\}\s*,\s*signal\s*\)/, 'and passes the WorkspaceLocation + range object the 0.4 Remote declares');
  }
});

// ── 4. this package's own side of the contract ──────────────────────────────

check('the built bundle registers the seats and services the framework expects', () => {
  const bundlePath = join(packageRoot, 'lib', 'client.js');
  assert.ok(existsSync(bundlePath), 'the client artifact exists (run npm run build:client)');
  const bundle = readFileSync(bundlePath, 'utf8');

  // Registries: the same three the official tab packages inject. The bundle
  // exports the list as identifiers (`exports.inject = inject`), so match the
  // declaration itself rather than quoted JSON.
  const declaration = /const inject = \[([^\]]*)\]/.exec(bundle);
  assert.ok(declaration !== null, 'the bundle declares its inject list');
  const declared = declaration[1].split(',').map((entry) => entry.trim().replace(/^['"]|['"]$/g, ''));
  // DSH 0.4 names associated Cordis services with a colon: every shipped
  // consumer injects `remote:workspaceFiles` beside `remote`, and the panel
  // reads the namespace on first render. Property access stays dotted.
  assert.deepEqual(
    declared,
    ['slots', 'sidebarRightTabs', 'remote', 'remote:workspaceFiles'],
    'and injects the registries plus the Remote and its workspaceFiles namespace',
  );

  // Seats: both page types register a body and a title in the keyed seats.
  // The bundle is generated from sources that spell seats with single quotes.
  for (const seat of ['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title']) {
    assert.ok(bundle.includes(seat), `the bundle registers into ${seat}`);
  }
  assert.ok(bundle.includes('sidebarRightTabs.register'), 'the bundle registers its tab types');

  // DSH 0.4: the first argument is the SessionId lookup (a string) and the
  // second is a WorkspaceLocation with an absolute path and optional hostId.
  // readBytes now omits options.range to request the complete file under the
  // host maxFileBytes cap; read's third argument is still the required range
  // object. Pin all three calls so a relative-path or old-window shape cannot
  // silently make every listing empty again.
  assert.ok(/workspaceFiles\.readBytes\(sessionId, location, \{\}, signal\)/.test(bundle), 'the panel calls readBytes(sessionId, location, {}, signal)');
  assert.ok(!/workspaceFiles\.readBytes\(sessionId, location, \{ range:/.test(bundle), 'the panel no longer requests a fixed byte window');
  assert.ok(/workspaceFiles\.read\(sessionId, location, \{\}, signal\)/.test(bundle), 'the panel calls read(sessionId, location, {}, signal)');
  assert.ok(!/workspaceFiles\.read\(sessionId, location, undefined, signal\)/.test(bundle), 'and never passes undefined for the range object');
  assert.ok(/workspaceFiles\.list\(sessionId, location, signal\)/.test(bundle), 'the panel calls list(sessionId, location, signal)');
  for (const method of ['list', 'read', 'readBytes']) {
    assert.ok(!bundle.includes(`workspaceFiles.${method}(sessionId, path`), `${method} no longer takes a bare relative path`);
  }
  assert.ok(!/workspaceFiles\.(list|read|readBytes|readAll)\(\{ sessionId \}/.test(bundle), 'no workspaceFiles call passes a scope object as its first argument');

  // The props the bodies read must be the ones DSH 0.4's slot runtime provides.
  assert.ok(/function MolbioPanel\(\{ sessionId, remote, useProjection, useSession \}\)/.test(bundle), 'the body destructures sessionId / remote / useProjection / useSession');
  assert.ok(/function PapersPanel\(\{ sessionId, remote, useProjection, useSession \}\)/.test(bundle), 'the papers body does too');
  assert.ok(bundle.includes("useProjection('workingDirectoryHost')"), 'and reads the workingDirectoryHost projection');
  assert.ok(bundle.includes("useProjection('workingDirectory')"), 'plus the workingDirectory projection');
  assert.ok(bundle.includes('useSession((state) => state.cwd)'), 'and falls back to the Session summary cwd');
  assert.ok(bundle.includes('function resolveSessionWorkspace('), 'the workspace-location resolver ships in the bundle');
  // The inject factory must hand over exactly the services the framework does
  // NOT provide, so it can never shadow sessionId or a synthesised hook.
  assert.ok(/inject: \(\) => \(\{ remote \}\)/.test(bundle), 'the body injects only the Remote face');

  // The plugin-detail key section depends on TWO upstream facts: the plugin
  // manager still declares the seat, and the settings controller still exposes
  // the credentials Remote namespace with the argument order we call. Both are
  // silent if they move (the section simply never renders), so pin them here.
  assert.ok(bundle.includes('plugins.detail.section'), 'the bundle waits for the plugin-manager detail seat');
  for (const call of ['credentials.describe(', 'credentials.set(', 'credentials.unset(']) {
    assert.ok(bundle.includes(call), `the key section calls ${call}…)`);
  }
  assert.ok(bundle.includes("ctx.inject(['remote:credentials']"), 'the key section declares the credentials FIBER INJECTION (a plain property is undefined)');
  const manager = clientBundle('@deepseek-ai/dsh-client-ui-plugin-manager');
  assert.ok(manager !== undefined && manager.text.includes('plugins.detail.section'), 'the plugin manager still declares plugins.detail.section');
  const settings = hostHalf('@deepseek-ai/dsh-api-settings-controller');
  assert.ok(settings !== undefined, 'the settings controller is installed');
  assert.ok(settings.text.includes('namespace: "credentials"'), 'the credentials Remote namespace still exists');
  assert.match(settings.text, /async describe\(refs\)/, 'describe takes the reference list first');
  assert.match(settings.text, /async set\(ref, value\)/, 'set takes (ref, value)');
  assert.match(settings.text, /async unset\(ref\)/, 'unset takes the reference');
});

check('the package manifest keeps the client declaration the scan keys on', () => {
  const manifest = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  assert.equal(manifest.dsh.client.platform, 'web', 'dsh.client.platform is web');
  const clientRel = typeof manifest.exports['./client'] === 'string' ? manifest.exports['./client'] : manifest.exports['./client'].default;
  assert.equal(clientRel, './lib/client.js', 'exports["./client"] points at the artifact');
  assert.ok(existsSync(join(packageRoot, clientRel)), 'the artifact exists');

  // An injected client package must be a boot-graph row. Ask the package where
  // its client entry is (exports["./client"], browser condition) instead of
  // assuming `lib/client.js`: the scan resolves the manifest, and 0.2.1-rc.2
  // moved `dsh-client-connection` to `lib/client.browser.js`.
  const shellDir = join(packagesDir, 'dsh-web-frontend', 'dist');
  const shellText = existsSync(shellDir)
    ? filesUnder(shellDir).filter((path) => path.endsWith('.js')).map((path) => readFileSync(path, 'utf8')).join('\n')
    : '';
  for (const dependency of manifest.dsh.client.inject) {
    const entry = clientEntryPath(packageDir(dependency));
    const mounted = entry !== undefined && existsSync(entry);
    // A package genuinely seeded into the shell has no file of its own. That
    // fallback is kept, but it is only evidence when the shell actually names
    // the package — the current shell is a minified bundle that names none.
    const seeded = shellText.includes(`require("${dependency}")`) || shellText.includes(`require('${dependency}')`);
    assert.ok(mounted || seeded, `${dependency} resolves a ./client entry (declared: ${entry ?? 'none'})`);
  }

  // The resolver must be able to say NO, and must find the entry of the package
  // that moved — otherwise the loop above could pass on a directory that merely
  // exists.
  assert.equal(
    clientEntryPath(packageDir('@deepseek-ai/dsh-tools')),
    undefined,
    'a package with no exports["./client"] resolves to no client entry',
  );
  const movedEntry = clientEntryPath(packageDir('@deepseek-ai/dsh-client-connection'));
  assert.ok(movedEntry !== undefined && existsSync(movedEntry), 'the conditional client entry resolves to a file on disk');

  // The panel-only package must carry the same declaration: it is the channel a
  // shared profile installs.
  const panelManifestPath = join(packageRoot, 'packages', 'molbio-panel', 'package.json');
  if (existsSync(panelManifestPath)) {
    const panel = JSON.parse(readFileSync(panelManifestPath, 'utf8'));
    assert.equal(panel.dsh.client.platform, 'web', 'the panel-only package declares the same platform');
    assert.deepEqual(panel.dsh.client.inject, manifest.dsh.client.inject, 'and injects the same client packages');
    const panelClient = join(packageRoot, 'packages', 'molbio-panel', typeof panel.exports['./client'] === 'string' ? panel.exports['./client'] : panel.exports['./client'].default);
    assert.ok(existsSync(panelClient), 'its artifact exists');
    assert.ok(statSync(panelClient).size > 1000, 'and is a real bundle, not a stub');
  }
});

check('the published tarball carries the client half and exactly one plugin manifest', () => {
  const manifest = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  const files = manifest.files ?? [];
  assert.ok(Array.isArray(files) && files.length > 0, 'the manifest declares a files allowlist (npm would otherwise ship everything)');

  // npm ships exactly the allowlist, so a missing entry is a package that
  // installs WITHOUT the thing it declares. `dsh plugin add` resolves the client
  // bundle from the installed package, so a missing lib/, preset/ or
  // cordis.patch.yml makes the panel silently absent for every npm user — and no
  // other test would notice.
  for (const entry of ['index.mjs', 'prompt.mjs', 'tools', 'lib', 'build', 'preset', 'cordis.patch.yml']) {
    assert.ok(files.includes(entry), `the files allowlist carries ${entry}`);
    assert.ok(existsSync(join(packageRoot, entry)), `and ${entry} exists on disk`);
  }

  // ONE PLUGIN MANIFEST PER TARBALL. `packages/molbio-panel` is a SECOND DSH
  // plugin — its own `dsh` block, its own bundle patch, its own client artifact —
  // and it is published as its own npm package. Shipping it inside the root
  // tarball made one published package declare two plugins: DSH STORE's
  // SUBMISSION_PACKAGE_AMBIGUOUS, plus a duplicate 427 KB client bundle in every
  // download. The panel does not disappear for npm users: the root package's own
  // `lib/client.js` already carries it (the panel-only package exists for people
  // who want the tab without the 73 tools).
  assert.ok(
    !files.includes('packages'),
    'the root tarball must not embed packages/molbio-panel: a second `dsh` manifest inside one package is an ambiguous submission, and the panel is published separately',
  );

  // ...but "carries build/" is not the same rule as "carries benchmark/". A
  // directory entry ships whatever is on the PUBLISHER'S DISK, and this
  // repository deliberately keeps generated measurements out of git: the
  // .gitignore excludes benchmark/reports/ because "a report measures one model
  // on one day; it is not a source artifact". `files: ["benchmark"]` shipped
  // them anyway — ~1.4 MB of one machine's runs in a 4.4 MB tarball — and no
  // earlier check could see it, because every file on disk was legitimate and
  // only the allowlist was too broad. Name subpaths here, never the directory.
  assert.ok(
    !files.includes('benchmark'),
    'the files allowlist must name benchmark subpaths ("benchmark/*.mjs", "benchmark/tasks"), never "benchmark" itself: that ships gitignored local reports',
  );
  assert.ok(files.includes('benchmark/tasks'), 'the task definitions still ship (the suite runs from an unpacked tarball)');
  assert.ok(existsSync(join(packageRoot, 'lib', 'client.js')), 'the client artifact is inside an allowlisted directory');
  const panelRoot = join(packageRoot, 'packages', 'molbio-panel');
  if (existsSync(panelRoot)) {
    for (const entry of ['package.json', 'index.mjs', 'cordis.patch.yml', 'lib/client.js']) {
      assert.ok(existsSync(join(panelRoot, entry)), `packages/molbio-panel/${entry} exists`);
    }
  }
});

check('the toolview card contract still holds (meta path + keyed seat)', () => {
  // The card reads the tool-result block's `meta`, filled from a tool's
  // `output.presentationMeta`. 0.2.1-rc.2 removed the `exec.parent === void 0`
  // gate this check used to pin: the projection now runs for every successful
  // execution, and the root call the card reads is a subset of that. So pin the
  // path that still carries the value — consulted, snapshotted, attached as
  // `meta` — rather than a literal upstream is free to drop (the panel does not
  // depend on nested calls being excluded, only on the root call carrying it).
  // The projection lives in the assembly pipeline. 0.2.2-rc.1 moved that code
  // out of `lib/index.js` into `lib/pipeline.js` (same call, same snapshot, same
  // attachment) and 0.3.0-rc.1 moved it again into a content-hashed shared chunk
  // (`lib/shared-<hash>.js`), so read EVERY module the installed package ships
  // instead of pinning the filenames upstream happened to use before.
  const toolsDir = join(packageDir('@deepseek-ai/dsh-tools'), 'lib');
  const toolsFiles = filesUnder(toolsDir).filter((path) => path.endsWith('.js'));
  assert.ok(toolsFiles.length > 0, 'dsh-tools is installed');
  const tools = { text: toolsFiles.map((path) => readFileSync(path, 'utf8')).join('\n') };
  assert.ok(/output\.presentationMeta\s*!==\s*void 0/.test(tools.text), 'the tool layer still consults output.presentationMeta');
  assert.ok(tools.text.includes('snapshotProjection(tool.name, "presentationMeta"'), 'and records the projection on the result');
  assert.ok(
    /meta !== void 0 \? \{ meta \} : \{\}/.test(tools.text),
    'and attaches the snapshot to the success result as `meta`, which is what the card reads',
  );
  assert.ok(/output \{ schema, render, presentationMeta\? \}/.test(tools.text), 'register() accepts presentationMeta on a raw output');

  // The browser side: the seat exists and is keyed by tool name.
  const toolUi = clientBundle('@deepseek-ai/dsh-client-ui-tool');
  assert.ok(toolUi !== undefined, 'ui-tool is installed');
  assert.ok(toolUi.text.includes('tool.call.toolview'), 'the toolview seat is still declared');
  const card = clientBundle('@deepseek-ai/dsh-client-ui-deliverables');
  assert.ok(card !== undefined && card.text.includes('tool.call.toolview'), 'a shipped package still registers a toolview');
  assert.match(card.text, /key:\s*["'\x60]present["'\x60]/, 'keyed by the tool name');

  // This package's own side: the projection exists on exactly the tools the
  // bundle claims cards for (through the loop over MAP_TOOL_KEYS, so assert the
  // key list and the seat, not a literal registration). Both counts are DERIVED
  // from the bundle's own key list — a literal 2 would not notice a third card
  // key whose tool forgot `presentationMeta`.
  const source = pluginSourceText();
  const bundle = readFileSync(join(packageRoot, 'lib', 'client.js'), 'utf8');
  const keyList = (name) => {
    const match = new RegExp('const ' + name + ' = \\[([^\\]]*)\\]').exec(bundle);
    assert.ok(match !== null, 'the bundle declares ' + name + ', the tool keys whose cards it draws');
    return match[1].split(',').map((entry) => entry.trim().replace(/^['"]|['"]$/g, '')).filter((entry) => entry !== '');
  };
  // Two card shapes share the seat: the plasmid-map card (MAP_TOOL_KEYS) and the
  // figure card (FIGURE_TOOL_KEYS). Both lists are read from the bundle, so a
  // third key whose tool forgets its projection fails here either way.
  const claimed = [...keyList('MAP_TOOL_KEYS'), ...keyList('FIGURE_TOOL_KEYS')];
  assert.ok(claimed.length > 0, 'the bundle claims at least one card key');
  assert.equal(
    // Anchored: the file-header comment also mentions the signature, and a
    // substring count would treat that prose as a fourth implementation.
    (source.match(/^  presentationMeta\((?:args|_args), value\)/gm) ?? []).length,
    claimed.length,
    'every claimed card key belongs to a tool that declares the projection',
  );
  assert.ok(source.includes('mapCardMeta'), 'and build it through the shared map projection');
  assert.ok(source.includes('figureCardMeta'), 'and the shared figure projection');
  for (const key of claimed) {
    // The host half registers a tool under that exact name.
    assert.ok(source.includes(`name: '${key}'`), `the host registers the tool ${key} whose card the bundle claims`);
  }
  for (const key of ['molbio_plasmid_map', 'molbio_plasmid_map_file']) {
    assert.ok(claimed.includes(key), `${key} is among the claimed card keys`);
  }
  assert.ok(bundle.includes('tool.call.toolview'), 'through the toolview seat');
});

check('every seat claim waits for the declaration (slots.inject, not a bare register)', () => {
  // The shell's SlotCore refuses `register()` for a seat no entry has DECLARED
  // yet — "a parent entry's children table must declare it" — and that refusal
  // thrown inside apply() fails the plugin's LOADER entry. v0.7.1 shipped a
  // bare register for `tool.call.toolview`, whose seat is a CHILD of ui-tool's
  // `conversation.chat.node` entry, so the Web GUI refused to boot.
  // 0.3.0-rc.1 moved SlotCore (and this refusal) out of the shell bundle into
  // the `dsh-client-ui-slots` client package; ask every source that can own it.
  const guard = slotServiceSources().some((source) =>
    source.text.includes("is not declared (a parent entry's children table must declare it)"));
  assert.ok(guard, 'the shell still refuses a registration for an undeclared seat');

  const renderer = clientBundle('@deepseek-ai/dsh-client-ui-renderer');
  assert.ok(renderer !== undefined, 'ui-renderer is installed (it owns the client slots service)');
  assert.match(renderer.text, /inject\(\s*key\s*,\s*callback\s*\)/, 'the slots service still exposes inject(key, callback)');
  assert.match(renderer.text, /this\._core\.specDynamic\(\s*key\s*\)/, 'and runs the callback only once the seat is declared');

  // The shipped packages claim our very seats this way.
  const toolUi = clientBundle('@deepseek-ai/dsh-client-ui-tool');
  assert.match(toolUi.text, /slots\.inject\(\s*["'\x60]tool\.call\.toolview["'\x60]/, 'ui-tool waits for tool.call.toolview');
  const preview = clientBundle('@deepseek-ai/dsh-client-ui-sidebar-documentpreview');
  if (preview !== undefined) {
    assert.match(preview.text, /slots\.inject\(\s*["'\x60]sidebar\.right\.pane\.tab["'\x60]/, 'the document preview waits for the tab seat');
  }

  // Our artifact: every `register` must sit inside a wait for that same seat.
  const bundle = readFileSync(join(packageRoot, 'lib', 'client.js'), 'utf8');
  // The receiver may be a fiber context (`keyCtx.slots`), not only `ctx.slots`:
  // the key section registers inside a ctx.inject gate.
  const waited = [...bundle.matchAll(/slots\.inject\('([^']+)', \(\) => (?:[A-Za-z_$][\w$]*\.)?slots\.register\(\{\s*name: '([^']+)'/g)];
  assert.ok(waited.length > 0, 'the bundle claims its seats through slots.inject');
  for (const [, seat, name] of waited) assert.equal(seat, name, `the claim of ${name} waits for the seat it registers into`);
  const registers = (bundle.match(/(?:[A-Za-z_$][\w$]*\.)?slots\.register\(/g) ?? []).length;
  assert.equal(registers, waited.length, 'and no registration exists outside such a wait');
});

check('the committed client artifact is what the current sources build (no stale bundle)', async () => {
  // The trap this closes: edit build/*.mjs or a shipped .mjs, forget
  // `npm run build:client`, and every test that runs against the artifact
  // passes while users keep loading the OLD behaviour — or, worse, a source fix
  // that never reached the bundle.
  //
  // This used to run the bundler as a child process and compare hashes. A
  // confined sandbox refuses piped stdio with EPERM, so the check could only
  // report that it was unable to verify — a release gate that disappears
  // exactly where releases are automated. The generator is importable now
  // (`build/client-bundle-core.mjs`), so the expected artifact is recomputed IN
  // PROCESS: same code path the bundler writes, no child process, and no write
  // to the committed file.
  const { createGenerator } = await import(pathToFileURL(join(packageRoot, 'build', 'client-bundle-core.mjs')).href);
  const generator = await createGenerator({
    entry: join(packageRoot, 'build', 'client-entry.mjs'),
    baseDir: packageRoot,
  });

  const artifacts = ['lib/client.js', join('packages', 'molbio-panel', 'lib', 'client.js')]
    .filter((rel) => existsSync(join(packageRoot, rel)));
  assert.ok(artifacts.length > 0, 'at least one client artifact exists');

  // Compare CONTENT, not bytes. The generator emits LF, while a checkout with
  // `core.autocrlf=true` materializes the artifact with CRLF — so a raw
  // comparison reports "stale" for a file whose content is identical, which is
  // how a real staleness signal gets ignored. `build/client-bundle.mjs --check`
  // normalizes for exactly this reason; line endings are not what this guards.
  const lf = (value) => value.replace(/\r\n/g, '\n');

  for (const rel of artifacts) {
    const committed = lf(readFileSync(join(packageRoot, rel), 'utf8'));
    const owner = JSON.parse(readFileSync(join(packageRoot, dirname(rel), '..', 'package.json'), 'utf8'));
    const expected = lf(generator.renderBundle(owner.name).text);
    assert.equal(
      committed,
      expected,
      `${rel} is stale: the sources build a different artifact than the committed one — run \`npm run build:client\` and commit the result`,
    );
  }

  // The check is only meaningful if the generator actually ran: a graph of zero
  // modules would compare two identical empty strings.
  assert.ok(generator.order.length > 0, 'the generator walked a non-empty module graph');
});

/**
 * The longest top-level declaration in a module, with the `export` keyword
 * removed — the form the bundler leaves in the artifact, because it lowers
 * `export function f` to `function f` and records `f` in the exports object.
 *
 * Used by the content guard below, which is the check the equality guard above
 * cannot be: that one compares the committed artifact against what the sources
 * build NOW, so it is blind to an artifact that was built from an older graph
 * and left stale. A module that never made it into an old build is simply absent
 * from both sides of that comparison once the older generator also skipped it.
 */
function declarationExemplar(source) {
  const matches = [...source.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+[A-Za-z_$][\w$]*/gm)];
  if (matches.length === 0) return undefined;
  const longest = matches.reduce((best, match) => (match[0].length > best.length ? match[0] : best), '');
  return longest.replace(/^export\s+/, '');
}

check('the committed client artifact really contains every module the bundler declares', async () => {
  // WHY THIS EXISTS. `lib/client.js` and `packages/molbio-panel/lib/client.js`
  // shipped for several versions WITHOUT `svgio.mjs` and `font-metrics.mjs` in
  // them, even though the panel imports both (it draws plasmid maps and sequence
  // logos with them) and the generator had always listed them. Nothing caught it:
  // the equality guard above asks "is the committed artifact what the current
  // sources build", and that question is answered the same way whether or not an
  // older build dropped a module. Only checking the artifact's CONTENT closes it.
  const { createGenerator } = await import(pathToFileURL(join(packageRoot, 'build', 'client-bundle-core.mjs')).href);
  const generator = await createGenerator({
    entry: join(packageRoot, 'build', 'client-entry.mjs'),
    baseDir: packageRoot,
  });

  const artifacts = ['lib/client.js', join('packages', 'molbio-panel', 'lib', 'client.js')]
    .filter((rel) => existsSync(join(packageRoot, rel)));
  assert.ok(artifacts.length > 0, 'at least one client artifact exists');

  // Modules whose only exports are re-exports carry no declaration of their own;
  // their content is checked through the module they re-export from.
  const declarationless = [];
  let checked = 0;
  for (const rel of artifacts) {
    const artifact = readFileSync(join(packageRoot, rel), 'utf8');
    for (const path of generator.order) {
      const probe = declarationExemplar(readFileSync(path, 'utf8'));
      if (probe === undefined) {
        if (rel === artifacts[0]) declarationless.push(path.replace(packageRoot, '.'));
        continue;
      }
      assert.ok(
        artifact.includes(probe),
        `${rel} does not contain ${path.replace(packageRoot, '.')}'s declaration \`${probe}\` — the artifact was built from an incomplete module graph. Run \`npm run build:client\` and commit the result.`,
      );
      if (rel === artifacts[0]) checked += 1;
    }
  }

  // Guards that can silently stop checking anything are worse than no guard: the
  // count and the content assertion on the probe itself are what hold the search
  // honest.
  assert.ok(checked >= 15, `the content guard actually checked a meaningful number of modules (checked ${checked})`);
  assert.ok(
    checked + declarationless.length === generator.order.length,
    `${generator.order.length} module(s) in the graph, ${checked} checked by declaration + ${declarationless.length} with no declaration to check`,
  );
  for (const rel of ['lib.mjs', 'svgio.mjs', 'logo.mjs', 'font-metrics.mjs']) {
    assert.ok(
      generator.order.some((path) => path.endsWith(rel)),
      `${rel} is in the module graph (the modules this guard exists for)`,
    );
  }
  // Negative control with a declaration that really EXISTS: the rasterizer is
  // deliberately not part of the browser graph, so its longest declaration must
  // be absent from every artifact. The previous version asserted the absence of
  // a literal string that could not appear anywhere, which made it unfalsifiable.
  assert.ok(
    !generator.order.some((path) => path.endsWith('svgpng.mjs')),
    'the rasterizer is outside the module graph (the premise of the control)',
  );
  const absent = declarationExemplar(readFileSync(join(packageRoot, 'svgpng.mjs'), 'utf8'));
  assert.ok(absent !== undefined && absent !== '', 'the negative control has a real declaration to look for');
  for (const rel of artifacts) {
    assert.ok(
      !readFileSync(join(packageRoot, rel), 'utf8').includes(absent),
      `the content search reports absence for \`${absent}\` (svgpng.mjs, which the bundle must not carry)`,
    );
  }
});

// ── 11. the image hand-off contract (v18) ───────────────────────────────────

check('a tool may show the model a picture the way read_image does', () => {
  // Our output.render builds `{ type: 'image', attachment: {...} }`; that shape
  // must stay the harness's own ImageBlock, and the reference fields must stay
  // the ones our output value mirrors.
  assertImageBlockDeclared(declarationEvidence('@deepseek-ai/dsh-llm', ['lib/types/types.d.ts', 'lib/typert.host.js']).text);
  // The desktop build strips dsh-attachment's own `lib/types`, so the durable
  // reference is read from the copy `dsh-llm/lib/typert.host.js` embeds.
  assertImageRefDeclared(declarationEvidence('@deepseek-ai/dsh-attachment', ['lib/types/types.d.ts', 'lib/types/index.d.ts', '../dsh-llm/lib/typert.host.js']).text);

  // The commit call, and that this deployment accepts what we encode.
  assertSaveImageDeclared(declarationEvidence('@deepseek-ai/dsh-attachment', ['lib/types/index.d.ts', '../dsh-attachment-local/lib/index.js']).text);
  const attachmentLocal = readFileSync(join(packageDir('@deepseek-ai/dsh-attachment-local'), 'lib', 'index.js'), 'utf8');
  assert.ok(attachmentLocal.includes('"image/png"'), 'this deployment still accepts image/png');

  // The route rule we mirror, quoted from the tool that owns it.
  const toolFs = readFileSync(join(packageDir('@deepseek-ai/dsh-tool-fs'), 'lib', 'index.js'), 'utf8');
  assert.ok(/inputModalities[^\n]*includes\("image"\)/.test(toolFs), 'read_image still gates on the route declaring image input');
  assert.ok(toolFs.includes('no attachment service is mounted'), 'and still needs the attachment service');

  // Our own side: every picture tool carries the opt-in parameter and the field.
  // The count is deliberate: it is what catches a NEW picture tool that forgets
  // the hand-off (or a report tool that quietly grows it).
  const index = pluginSourceText();
  assert.equal((index.match(/image: ATTACHED_IMAGE_SCHEMA/g) ?? []).length, 18, 'all 18 picture tools declare the image output field');
  assert.equal((index.match(/png_path: \{ type: 'string' \}/g) ?? []).length, 18, 'and the PNG output field');
  assert.equal((index.match(/\.\.\.PICTURE_OUTPUT_PARAMS/g) ?? []).length, 18, 'and offer the shared attach_image + png_path parameters');
  assert.match(index, /const PICTURE_OUTPUT_PARAMS = \{[\s\S]*?attach_image:[\s\S]*?png_path:/, 'the shared parameter block carries both picture outputs');
  assert.match(index, /fs\.writeBytes\(target, data, \{ createMode: 0o644 \}, undefined, policy\)/, 'png_path writes bytes through ctx.fs with FsWriteOptions and the session sandboxPolicy');
  assert.ok(/output\.render/.test(index) || index.includes('imageBlockFor(value)'), 'the block builder is wired into define()');
});

check('the filesystem seam gained a binary write (so the picture no longer must ride an attachment)', () => {
  // v18 shipped every picture as an attachment INSTEAD of a `png_path` file
  // because the filesystem seam was text-only, and this check pinned that
  // reason: "if DSH grows a binary write, this check fails on purpose".
  // 0.3.0-rc.1 is that release: `FileSystem.writeBytes` is declared on the seam
  // and `dsh-fs-local` implements it. The guard therefore pins the NEW contract
  // (the capability exists, the base provider still refuses by default, the
  // text-edit vocabulary is unchanged) so the design decision is revisited
  // deliberately. 0.29.0 implements `png_path` on top of this seam; the
  // plugin-side write is asserted in the image hand-off check above.
  const fsDir = packageDir('@deepseek-ai/dsh-fs');
  const fsIndex = readFileSync(join(fsDir, 'lib', 'index.js'), 'utf8');
  const fsReadme = readFileSync(join(fsDir, 'README.md'), 'utf8');
  const fsLocal = readFileSync(join(packageDir('@deepseek-ai/dsh-fs-local'), 'lib', 'index.js'), 'utf8');
  // The text-edit vocabulary is unchanged: 0.2.2-rc.1 reworded the README note
  // ("binary-safe mutations remain deferred" became the precise "Literal edits,
  // patches, and moves require UTF-8 text"); accept either spelling of the SAME
  // policy — the seam assertions below are the real gate.
  assert.match(fsIndex, /"FS_NOT_TEXT"/, 'the seam still carries the FS_NOT_TEXT refusal for text edits');
  assert.match(
    fsReadme,
    /binary-safe mutations remain deferred|Literal edits, patches, and moves require UTF-8 text/i,
    'and still documents the text-only mutation rule edits keep',
  );
  assertFsBinaryWrite(fsIndex, fsLocal);
});

check('the declaration guard still fails when a declaration moves (the build fallback is not vacuous)', () => {
  // 0.22.2 taught the two checks above to read the declarations a DESKTOP build
  // embeds instead of the `lib/types` it strips. A fallback that cannot fail
  // would turn those checks into decoration, so drive every predicate with a
  // mutated copy of the SAME evidence the installation supplied: each one must
  // reject the mutation. (rules.md rule 9.)
  const llm = declarationEvidence('@deepseek-ai/dsh-llm', ['lib/types/types.d.ts', 'lib/typert.host.js']).text;
  const attachment = declarationEvidence('@deepseek-ai/dsh-attachment', ['lib/types/types.d.ts', 'lib/types/index.d.ts', '../dsh-llm/lib/typert.host.js']).text;
  const attachmentIndex = declarationEvidence('@deepseek-ai/dsh-attachment', ['lib/types/index.d.ts', '../dsh-attachment-local/lib/index.js']).text;
  // The binary-write contract lives in CODE (not `lib/types`, which the desktop
  // build strips), so read the two modules both builds ship.
  const fsIndex = readFileSync(join(packageDir('@deepseek-ai/dsh-fs'), 'lib', 'index.js'), 'utf8');
  const fsLocal = readFileSync(join(packageDir('@deepseek-ai/dsh-fs-local'), 'lib', 'index.js'), 'utf8');

  const imageBlock = /interface ImageBlock \{[\s\S]*?\n\}/.exec(llm)?.[0] ?? '';
  assert.notEqual(imageBlock, '', 'the mutation experiment found a real ImageBlock declaration to mutate');
  assert.throws(
    () => assertImageBlockDeclared(llm.replace(imageBlock, imageBlock.replace("type: 'image'", "type: 'picture'"))),
    'a moved ImageBlock type is caught',
  );
  assert.throws(
    () => assertImageBlockDeclared(llm.replace(imageBlock, imageBlock.replace('ImageAttachmentRef', 'SomeOtherRef'))),
    'a moved attachment reference is caught',
  );

  const refBlock = /interface ImageAttachmentRef \{[\s\S]*?\n\}/.exec(attachment)?.[0] ?? '';
  assert.notEqual(refBlock, '', 'the mutation experiment found a real ImageAttachmentRef declaration to mutate');
  assert.throws(
    () => assertImageRefDeclared(attachment.replace(refBlock, refBlock.replace('attachmentId:', 'id:'))),
    'a renamed attachment field is caught',
  );

  assert.throws(
    () => assertSaveImageDeclared(attachmentIndex.split('saveImage(').join('putImage(')),
    'a renamed saveImage is caught',
  );

  assert.throws(
    () => assertFsBinaryWrite(fsIndex.replace(/writeBytes\(target, data, options, signal, sandboxPolicy\)/, 'writeText(target, data, options, signal, sandboxPolicy)'), fsLocal),
    'a moved writeBytes declaration is caught',
  );
  assert.throws(
    () => assertFsBinaryWrite(fsIndex, fsLocal.split('writeBytes(').join('storeBytes(')),
    'a local backend that stops implementing the write is caught',
  );

  // The hook-prop rule 0.3.0-rc.1 moved into the client packages: the same
  // predicate must accept the installation's copy and reject two mutations of
  // it, so a rule that quietly stopped capitalising cannot pass.
  const hookSource = slotServiceSources().find((source) => source.text.includes('standardHookPropName'));
  assert.ok(hookSource !== undefined, 'the mutation experiment found a copy of the hook-prop rule');
  assert.doesNotThrow(() => assertHookPropRule(hookSource.text, hookSource.path));
  assert.throws(
    () => assertHookPropRule(hookSource.text.replace('toUpperCase()', 'toLowerCase()'), hookSource.path),
    'a rule that stops capitalising the source is caught',
  );
  assert.throws(
    () => assertHookPropRule(hookSource.text.replace('exports.standardHookPropName', 'exports.otherPropName'), hookSource.path),
    'a rule that loses its stable export is caught',
  );
});

check('the harness decodes the PNG our rasterizer produces (and refuses a corrupt one)', async () => {
  // The strongest end-to-end check available without a model route: the pure
  // admission functions `LocalAttachmentStore.saveImage` calls in production
  // (`validateImageFile` / `prepareImageFile`) run against OUR encoder's bytes.
  // A malformed PNG (bit depth, colour type, CRC, broken deflate stream) is
  // refused here instead of in a user's session, and the second half proves
  // this check has teeth rather than trusting a file signature.
  const attachmentLocal = await import(pathToFileURL(join(packageDir('@deepseek-ai/dsh-attachment-local'), 'lib', 'index.js')).href);
  const { renderSvgToPng } = await import(pathToFileURL(join(packageRoot, 'svgpng.mjs')).href);
  const { renderPlasmidMap } = await import(pathToFileURL(join(packageRoot, 'plasmid.mjs')).href);

  const svg = renderPlasmidMap({
    name: 'contract check',
    length: 1200,
    circular: true,
    features: [{ label: 'AmpR', type: 'CDS', start: 10, end: 400, strand: -1 }],
    enzymes: [],
  });
  const raster = renderSvgToPng(svg);
  assert.ok(raster.data.length > 0 && raster.width === 840, 'the rasterizer produced an 840 px map');

  // Deployment defaults, transcribed from LocalAttachmentStore's constructor.
  const limits = {
    maxImageBytes: 20_971_520,
    maxImagesPerMessage: 20,
    maxMessageImageBytes: 209_715_200,
    maxImagePixels: 64_000_000,
    maxImageDimension: 8192,
    mediaTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
  };
  const policy = { maxPixels: 4_194_304, maxDimension: 8192, maxBytes: 4_194_304 };
  const input = { data: raster.data, mediaType: 'image/png', name: 'contract.png' };

  await attachmentLocal.validateImageFile(input, limits, policy);
  const prepared = await attachmentLocal.prepareImageFile(input, limits, policy);
  assert.equal(prepared.ref.mediaType, 'image/png', 'the harness reports the media type it decoded');
  assert.equal(prepared.ref.width, raster.width, 'and the width our rasterizer drew');
  assert.equal(prepared.ref.height, raster.height, 'and the height');
  assert.ok(typeof prepared.ref.attachmentId === 'string' && prepared.ref.attachmentId.length > 0, 'with a content-addressed id');
  assert.ok(prepared.data.length > 0, 'and normalized bytes ready to publish');

  const corrupt = Uint8Array.from(raster.data);
  corrupt[corrupt.length - 20] ^= 0xff;
  await assert.rejects(
    () => attachmentLocal.validateImageFile({ ...input, data: corrupt }, limits, policy),
    'a corrupted PNG must be refused (otherwise this check proves nothing)',
  );
});

// ── run ─────────────────────────────────────────────────────────────────────

let failed = 0;
for (const { name, run } of checks) {
  try {
    await run();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failed++;
    console.error(`  FAIL ${name}`);
    console.error(`       ${String(error?.message ?? error).split('\n')[0]}`);
  }
}
console.log('');
if (failed > 0) {
  console.error(`contract checks FAILED: ${failed}/${checks.length} — DSH moved something the panel depends on`);
  process.exit(1);
}
console.log(`contract checks passed: ${checks.length} — the panel's host contract is intact`);
