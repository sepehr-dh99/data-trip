// What a capsule tooltip card shows (board AG). Kept apart from the card itself (capTip.ts, loaded on first use) so
// the elements can register their content at startup for a few bytes.

export interface TipRow {
  k: string;
  v: string;
  tone?: "ok" | "warn";
}

export interface TipContent {
  /** "Data source", "Database", "Schema", "Console tab" … */
  kind: string;
  /** The full name. */
  name: string;
  rows?: TipRow[];
  hint?: string;
}

const contents = new WeakMap<HTMLElement, () => TipContent | null>();

export function getTip(el: HTMLElement): TipContent | null {
  return contents.get(el)?.() ?? null;
}

/** Makes `el` show a card (the content is read when the card opens, so it is always current). */
export function setTip(el: HTMLElement, content: () => TipContent | null): void {
  contents.set(el, content);
  el.setAttribute("data-tip", "");
}

