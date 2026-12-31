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
 * NFKC, collapse whitespace, trim, lowercase, then cap the length.
 * @param {string} text
 * @returns {string}
 */
export function normalizeText(text) {
  return text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, MAX_TEXT_CHARS);
}
