/**
 * dsh-molbio-tools/view.mjs
 *
 * Zero-dependency "auto-view" opener: hands a generated image file (SVG) to
 * the operating system's default application so the user sees it immediately,
 * mirroring the DSH gateway's host.openPath semantics — Invoke-Item on
 * Windows, `open` on macOS, xdg-open (or $BROWSER for browser-renderable
 * documents) on desktop Linux, and WSL path translation to the Windows
 * desktop. Best-effort by design: failures are swallowed and the caller
 * reports whether the hand-off succeeded. `MOLBIO_AUTO_VIEW=0` disables
 * auto-view entirely (tests and batch runs use it).
 */

import { spawn } from 'node:child_process';
import { release as osRelease } from 'node:os';
import { extname } from 'node:path';

/**
 * The ONLY extensions this opener will hand to the operating system.
 *
 * Auto-view writes a caller-named file and then asks the desktop to OPEN it, so
 * the extension decides what the OS runs. Without this whitelist, a call with
 * `output_path: "x.cmd"` wrote SVG text into a .cmd and `Invoke-Item` executed
 * it — the one path out of the tool sandbox. Everything this package generates
 * is SVG (the document set below), so a narrower whitelist costs nothing.
 */
const VIEWABLE_EXTENSIONS = new Set(['.html', '.htm', '.xhtml', '.svg']);

/** Documents a browser renders, opened with the default browser when one can be named. */
const BROWSER_DOCUMENTS = VIEWABLE_EXTENSIONS;

function present(value) {
  return value !== undefined && value !== '';
}

/** Distinguish WSL from desktop Linux using its process and kernel markers. */
function isWsl(internals) {
  const env = internals.env ?? process.env;
  if (present(env.WSL_DISTRO_NAME) || present(env.WSL_INTEROP)) return true;
  return (internals.osRelease ?? osRelease()).toLowerCase().includes('microsoft');
}

/**
 * Whether handing a path to the native opener can plausibly reach a visible
 * desktop on this host (mirrors the gateway's canOpenNativePath: macOS and
 * Windows always carry a desktop opener; Linux needs WSL or a display
 * server). Headless/container Linux answers false so nothing spawns into
 * the void.
 */
export function canAutoView(internals = {}) {
  const env = internals.env ?? process.env;
  if (env.MOLBIO_AUTO_VIEW === '0') return false;
  const platform = internals.platform ?? process.platform;
  if (platform === 'darwin' || platform === 'win32') return true;
  if (platform !== 'linux') return false;
  return isWsl(internals) || present(env.DISPLAY) || present(env.WAYLAND_DISPLAY);
}

/**
 * The PowerShell script used to open a path on Windows. The path is never
 * interpolated into this script: PowerShell 5.1 and 7 both treat the Unicode
 * curly quotes as quote delimiters too, so doubling ASCII single quotes is not
 * a safe literal. The path travels in MOLBIO_VIEW_PATH instead.
 */
const WINDOWS_OPEN_SCRIPT = 'Invoke-Item -LiteralPath $env:MOLBIO_VIEW_PATH';

/**
 * Run one shell-free native command, fire-and-forget unless `capture` is set
 * (the wslpath translation round trip needs stdout). Resolves `{ ok, stdout }`:
 * `ok` is false when the process could not be spawned or, in capture mode,
 * exited non-zero. The caller reports `ok`, so a missing opener (ENOENT, a
 * policy block, a broken $BROWSER) is no longer mistaken for a successful
 * hand-off. Two injectable seams keep this unit-testable without starting a
 * real program: `internals.run` (returns undefined/`{stdout}` for success,
 * `false`/a throw for failure) and `internals.spawn` (a child-process factory).
 */
function runCommand(cmd, args, internals, capture = false, env = undefined) {
  const run = internals.run;
  if (run !== undefined) {
    // The historical seam returned undefined (non-capture) or { stdout }
    // (capture) on success, and tests still do. Accept those as success; an
    // explicit false, null, a throw or { ok: false } means failure.
    try {
      return Promise.resolve(run(cmd, args, env)).then(
        (value) => {
          if (value === false || value === null) return { ok: false, stdout: '' };
          if (capture) {
            if (typeof value !== 'object' || value === undefined || value.ok === false) return { ok: false, stdout: '' };
            return { ok: true, stdout: typeof value.stdout === 'string' ? value.stdout : '' };
          }
          if (typeof value === 'object' && value.ok === false) return { ok: false, stdout: '' };
          return { ok: true, stdout: '' };
        },
        () => ({ ok: false, stdout: '' }),
      );
    } catch {
      return Promise.resolve({ ok: false, stdout: '' });
    }
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    let child;
    try {
      child = (internals.spawn ?? spawn)(cmd, args, {
        detached: true,
        stdio: capture ? ['ignore', 'pipe', 'ignore'] : 'ignore',
        windowsHide: true,
        ...env === undefined ? {} : { env },
      });
    } catch {
      // spawn can throw synchronously for an unusable command/options.
      finish({ ok: false, stdout: '' });
      return;
    }
    // ENOENT and similar failures arrive as an `error` event BEFORE `spawn`
    // (which never fires). The old code resolved both cases to `undefined`
    // and the opener returned true anyway.
    child.on('error', () => finish({ ok: false, stdout: '' }));
    if (capture) {
      let stdout = '';
      child.stdout?.on('data', (chunk) => {
        stdout += chunk;
      });
      child.on('close', (code) => finish({ ok: code === 0, stdout }));
    } else {
      child.on('spawn', () => finish({ ok: true, stdout: '' }));
    }
    child.unref();
  });
}

/** Open one Windows-resolvable path through its registered desktop application. */
async function openWindowsPath(path, internals) {
  const env = { ...(internals.env ?? process.env), MOLBIO_VIEW_PATH: path };
  const { ok } = await runCommand('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_OPEN_SCRIPT], internals, false, env);
  return ok;
}

/** Translate a WSL path before handing it to the Windows desktop. */
async function openWslPath(path, internals) {
  const { ok, stdout } = await runCommand('wslpath', ['-w', path], internals, true);
  if (!ok) throw new Error('wslpath could not be run');
  const windowsPath = stdout.replace(/[\r\n]+$/, '');
  if (windowsPath === '') throw new Error('wslpath returned no Windows path');
  return openWindowsPath(windowsPath, internals);
}

/**
 * Split $BROWSER into argv without a shell. The variable is conventionally a
 * command line (for example `firefox --new-window`), not a bare executable
 * name, so whitespace separates arguments and single/double quotes group
 * values. Backslash escapes the next character outside single quotes.
 * Returns undefined for an unterminated quote.
 */
function parseBrowserCommand(value) {
  const tokens = [];
  let token = '';
  let quote = null;
  let escaped = false;
  for (let index = 0; index < value.length; index++) {
    const ch = value[index];
    if (escaped) {
      token += ch;
      escaped = false;
    } else if (quote !== null) {
      if (ch === '\\' && quote === '"') escaped = true;
      else if (ch === quote) quote = null;
      else token += ch;
    } else if (ch === '\\') {
      escaped = true;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (token !== '') {
        tokens.push(token);
        token = '';
      }
    } else {
      token += ch;
    }
  }
  if (quote !== null) return undefined;
  if (escaped) token += '\\';
  if (token !== '') tokens.push(token);
  return tokens;
}

/**
 * Open a browser-renderable document with the default browser when this
 * platform can name one: desktop Linux honors $BROWSER. Windows names no
 * browser without registry digging (its .svg association is the browser in
 * the ordinary case) and macOS `open` already routes .svg sensibly, so both
 * return false and let the default-application hand-off take over.
 */
async function openInBrowser(path, internals) {
  const env = internals.env ?? process.env;
  if ((internals.platform ?? process.platform) !== 'linux') return false;
  const browser = env.BROWSER;
  if (!present(browser)) return false;
  const argv = parseBrowserCommand(browser);
  if (argv === undefined || argv.length === 0) return false;
  const [command, ...args] = argv;
  // The path stays a separate argv item; BROWSER never goes through a shell.
  const { ok } = await runCommand(command, [...args, path], internals);
  return ok;
}

/**
 * Open a generated file with the operating system's default application —
 * the default browser for documents it renders, when one can be named.
 * Returns true when the hand-off succeeded; never throws.
 */
export async function openDefaultViewer(path, internals = {}) {
  try {
    if (!canAutoView(internals)) return false;
    const platform = internals.platform ?? process.platform;
    const env = internals.env ?? process.env;
    const wsl = platform === 'linux' && isWsl(internals);
    const ext = extname(path).toLowerCase();
    if (!VIEWABLE_EXTENSIONS.has(ext)) return false;
    if (!wsl && BROWSER_DOCUMENTS.has(ext) && await openInBrowser(path, internals)) return true;
    if (platform === 'darwin') return (await runCommand('open', [path], internals)).ok;
    if (platform === 'win32') return openWindowsPath(path, internals);
    if (platform === 'linux') {
      if (wsl) return openWslPath(path, internals);
      return (await runCommand('xdg-open', [path], internals)).ok;
    }
    return false;
  } catch {
    return false;
  }
}
