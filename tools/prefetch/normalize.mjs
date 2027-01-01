/**
 * dsh-molbio-tools/tools/prefetch/normalize.mjs
 *
 * Pass 1 of the prefetch pipeline: turn the direct user message into the
 * canonical text every later pass matches against. Moved verbatim from
 * tools/prefetch.mjs@1.2.0; the behavior-lock fixture pins the result.
 */

/** Upper bound from the original prefetch scorer (characters after NFKC). */
export const MAX_TEXT_CHARS = 32000;

/**
 * Raw input window normalized before the cap is applied. Over Unicode, NFKC
 * expands one code point by at most 18x (U+FDFA) and never erases one, and
 * lowercasing expands by at most 2x (U+0130). After raw whitespace runs are
 * collapsed, composition can shrink at worst 2:1, so a window of
 * MAX_TEXT_CHARS * 3 raw code units always yields at least MAX_TEXT_CHARS
 * normalized characters; if some pathological input disagrees, the window
 * doubles until it does. A huge message therefore costs O(MAX_TEXT_CHARS),
 * not O(message).
 */
const RAW_WINDOW_CHARS = MAX_TEXT_CHARS * 3;

/** Every JS \s code point NFKC-normalizes to whitespace (and nothing else does). */
const RAW_WHITESPACE = /\s/;

/** The legacy single-pass finish: NFKC, collapse whitespace, trim, lowercase. */
function finishText(text) {
  return text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Leading-trimmed, whitespace-collapsed raw prefix of at most `rawLimit` code
 * units. Iteration is by code point (for..of), so a surrogate pair is never
 * split, and the cut lands on a whole code point, so the NFKC pass never sees
 * half a character. Leading whitespace is skipped without charging the budget
 * (5 MB of it costs one linear scan, not an empty window). NFKC maps every
 * whitespace code point to whitespace, so collapsing the raw runs first is
 * equivalent to collapsing after normalization.
 * @param {string} text
 * @param {number} rawLimit
 * @returns {string}
 */
function rawWindow(text, rawLimit) {
  // Skip leading whitespace natively (5 MB of it is one regex scan), then
  // slice a hard-bounded window so the loop below never walks the whole
  // message. +4 code units leave any surrogate pair at the cut complete.
  const first = text.search(/\S/);
  if (first < 0) return '';
  const parts = [];
  let kept = 0;
  let pendingSpace = false;
  for (const ch of text.slice(first, first + rawLimit + 4)) {
    if (kept + ch.length > rawLimit) break;
    kept += ch.length;
    if (RAW_WHITESPACE.test(ch)) {
      pendingSpace = true;
      continue;
    }
    if (pendingSpace) {
      parts.push(' ');
      pendingSpace = false;
    }
    parts.push(ch);
  }
  return parts.join('');
}

/**
 * NFKC, collapse whitespace, trim, lowercase, then cap the length.
 * @param {string} text
 * @returns {string}
 */
export function normalizeText(text) {
  // Small inputs keep the exact legacy single pass; there is nothing to bound.
  if (text.length <= RAW_WINDOW_CHARS) return finishText(text).slice(0, MAX_TEXT_CHARS);
  let rawLimit = RAW_WINDOW_CHARS;
  let normalized = finishText(rawWindow(text, rawLimit));
  while (normalized.length < MAX_TEXT_CHARS && rawLimit < text.length) {
    rawLimit = Math.min(rawLimit * 2, text.length);
    normalized = finishText(rawWindow(text, rawLimit));
  }
  return normalized.slice(0, MAX_TEXT_CHARS);
}
