// Text width through a canvas (no layout): one measuring function per font, with the widths remembered
// (capsuleFit.cachedMeasure). The capsule uses it to cut data source / database names in the middle.
import type { Measure } from "./capsuleFit";
import { cachedMeasure } from "./capsuleFit";

let ctx: CanvasRenderingContext2D | null | undefined;
const byFont = new Map<string, Measure>();

function context(): CanvasRenderingContext2D | null {
  if (ctx === undefined) {
    try {
      ctx = document.createElement("canvas").getContext("2d");
    } catch {
      ctx = null;
    }
  }
  return ctx;
}

/** CSS `font` shorthand of an element as it is drawn now. */
export function fontOf(el: Element): { font: string; size: number } {
  const cs = getComputedStyle(el);
  return { font: `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, size: parseFloat(cs.fontSize) || 13 };
}

/** The (cached) width function of the element's font. Without a canvas, a rough estimate (0.58 em per character). */
export function measurerFor(el: Element): Measure {
  const { font, size } = fontOf(el);
  let m = byFont.get(font);
  if (!m) {
    const c = context();
    m = cachedMeasure(
      c
        ? (text) => {
            c.font = font;
            return c.measureText(text).width;
          }
        : (text) => text.length * size * 0.58,
    );
    byFont.set(font, m);
  }
  return m;
}

/** A font finished loading: the remembered widths are stale. */
export function forgetMeasures(): void {
  byFont.clear();
}
