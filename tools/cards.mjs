// dsh-molbio-tools/tools/cards.mjs — tool card metadata cache.



/**
 * Structured card data for a written plasmid map.
 *
 * `output.presentationMeta` is the documented path for a tool to hand the Web
 * Client structured data: the tool layer calls it for a ROOT call and records
 * the value, which reaches the browser as the tool-result block's `meta` — what
 * `tool.call.toolview` cards read (the shipped read card in `dsh-tool-fs` does
 * the same with `path`/`offset`/`lines`). It is a presentation projection, so it
 * must stay cheap and total: it never throws for a value the tool just produced.
 *
 * The SVG travels in the meta only when it fits `CARD_SVG_MAX_BYTES`; a plasmid
 * map of a real vector is 20-60 KB, but a huge construct could be megabytes and
 * that would land in the session log. When it does not fit, the card falls back
 * to reporting the written file path (one click away through `openFile`).
 */
const CARD_SVG_MAX_BYTES = 256 * 1024;

/**
 * Build the meta a figure card reads (sequence logo, gRNA map). Shared by both
 * tools so the browser half has one shape to validate: `summary` is the header
 * line, `extra` carries bounded presentation rows, and the markup travels only
 * when it fits `CARD_SVG_MAX_BYTES`.
 */
function figureCardMeta({ figure, summary, svgPath, extra = {} }, svg) {
  return {
    kind: 'molbio-figure',
    figure,
    summary,
    svg_path: svgPath,
    svg_bytes: svg.length,
    ...extra,
    ...svg.length === 0 ? { svg_missing: true } : svg.length <= CARD_SVG_MAX_BYTES ? { svg } : { svg_omitted: true },
  };
}

/**
 * Markup of the most recent written figures, keyed by path, so a card's
 * projection never has to read a file back. Bounded on both axes — a handful of
 * figures, each at most `CARD_SVG_MAX_BYTES` — because this is a module-level
 * cache in a long-lived host process, not a store.
 */
const recentCardSvg = new Map();

function rememberCardSvg(svgPath, svg) {
  if (recentCardSvg.has(svgPath)) recentCardSvg.delete(svgPath);
  recentCardSvg.set(svgPath, svg.length <= CARD_SVG_MAX_BYTES ? svg : '');
  while (recentCardSvg.size > 8) recentCardSvg.delete(recentCardSvg.keys().next().value);
}

/** The markup remembered for one written map ('' when it was too large or is gone). */
function cardSvgFor(svgPath) {
  return recentCardSvg.get(svgPath) ?? '';
}

export { CARD_SVG_MAX_BYTES, figureCardMeta, recentCardSvg, rememberCardSvg, cardSvgFor };
