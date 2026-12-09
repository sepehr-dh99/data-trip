// ERD diagram (v0.24, board Z): the auto layout. A small Sugiyama-style layered layout, no dependencies:
// referenced (parent) tables to the left of the tables that reference them —
//   1. connected components are laid out separately and packed into rows (isolated tables last, in a grid);
//   2. cycles are broken by reversing DFS back edges (self-references are ignored);
//   3. layers: longest path from the parents, sources pulled right next to their first child;
//   4. long edges get dummy nodes, then barycenter sweeps order every layer (fewer crossings);
//   5. layers taller than the target height wrap into several columns;
//   6. vertical positions: each column is aligned to its neighbours (isotonic regression keeps the order and
//      the gaps), left → right and back, a few rounds.
// With `group`, every group (schema) is laid out on its own and the blocks are placed side by side.
// Deterministic: the same input gives the same positions. No DOM; node tests: node scripts/test-erd.mjs.

export interface LNode {
  id: string;
  w: number;
  h: number;
  /** Schema (group mode). */
  group?: string;
}

/** `from` references `to` (child → parent). */
export interface LEdge {
  from: string;
  to: string;
}

export interface LayoutOpts {
  /** Horizontal gap between columns (room for the crow's feet). */
  gapX?: number;
  gapY?: number;
  /** Lay out every group separately and place the blocks side by side (frames are drawn around them). */
  group?: boolean;
}

export type Pos = { x: number; y: number };

interface Box {
  pos: Map<string, Pos>;
  w: number;
  h: number;
}

const GAP_X = 96;
const GAP_Y = 36;
/** Space between components / groups. */
const GAP_BLOCK = 80;

/** Total width / height ratio aimed at (landscape screens). */
const ASPECT = 1.7;

function targetHeight(nodes: LNode[], gapX: number, gapY: number): number {
  const area = nodes.reduce((a, n) => a + (n.w + gapX) * (n.h + gapY), 0);
  return Math.max(640, Math.sqrt(area / ASPECT) * 1.15);
}

/** Isotonic regression (pool adjacent violators): non-decreasing z closest to `d` in least squares. */
function isotonic(d: number[]): number[] {
  const blocks: { sum: number; n: number }[] = [];
  for (const v of d) {
    blocks.push({ sum: v, n: 1 });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1];
      const a = blocks[blocks.length - 2];
      if (a.sum / a.n <= b.sum / b.n) break;
      a.sum += b.sum;
      a.n += b.n;
      blocks.pop();
    }
  }
  const out: number[] = [];
  for (const b of blocks) for (let i = 0; i < b.n; i++) out.push(b.sum / b.n);
  return out;
}

/** Tops for nodes kept in order with heights `h`: as close as possible to `want`, never overlapping. */
export function placeInOrder(want: number[], h: number[], gap: number): number[] {
  const off: number[] = [];
  let acc = 0;
  for (let i = 0; i < h.length; i++) {
    off.push(acc);
    acc += h[i] + gap;
  }
  const z = isotonic(want.map((w, i) => w - off[i]));
  return z.map((v, i) => v + off[i]);
}

/** A grid of `nodes` (no relations): rows of `perRow`, each row as tall as its tallest card. */
export function gridLayout(nodes: LNode[], perRow = 0, gapX = GAP_X / 2, gapY = GAP_Y): Box {
  const pos = new Map<string, Pos>();
  if (!nodes.length) return { pos, w: 0, h: 0 };
  const n = perRow > 0 ? perRow : Math.max(1, Math.ceil(Math.sqrt(nodes.length * 1.4)));
  const colW = Math.max(...nodes.map((x) => x.w));
  let y = 0;
  let w = 0;
  for (let i = 0; i < nodes.length; i += n) {
    const row = nodes.slice(i, i + n);
    row.forEach((node, j) => pos.set(node.id, { x: j * (colW + gapX), y }));
    w = Math.max(w, row.length * (colW + gapX) - gapX);
    y += Math.max(...row.map((x) => x.h)) + gapY;
  }
  return { pos, w, h: y - gapY };
}

/** One connected component (≥ 2 nodes). */
function layoutComponent(nodes: LNode[], edges: LEdge[], gapX: number, gapY: number, maxH: number): Box {
  const ids = nodes.map((n) => n.id);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  // parent → children (direction of the layers), no self loops, no duplicates
  const out = new Map<string, string[]>(ids.map((i) => [i, []]));
  const pairs = new Set<string>();
  for (const e of edges) {
    if (e.from === e.to || !byId.has(e.from) || !byId.has(e.to)) continue;
    const k = e.to + "\u0000" + e.from;
    if (pairs.has(k)) continue;
    pairs.add(k);
    out.get(e.to)!.push(e.from);
  }
  // 2. break cycles: DFS in a stable order (most connected first), reverse edges to nodes on the stack
  const deg = new Map(ids.map((i) => [i, 0]));
  for (const [p, cs] of out) {
    deg.set(p, deg.get(p)! + cs.length);
    for (const c of cs) deg.set(c, deg.get(c)! + 1);
  }
  const roots = [...ids].sort((a, b) => deg.get(b)! - deg.get(a)! || (a < b ? -1 : 1));
  const state = new Map<string, number>();
  const dag = new Map<string, string[]>(ids.map((i) => [i, []]));
  const visit = (v: string): void => {
    state.set(v, 1);
    for (const c of out.get(v)!) {
      const s = state.get(c);
      if (s === 1) dag.get(c)!.push(v);
      else {
        dag.get(v)!.push(c);
        if (s === undefined) visit(c);
      }
    }
    state.set(v, 2);
  };
  const inDeg0 = (i: string): boolean => ![...out.values()].some((cs) => cs.includes(i));
  for (const r of roots.filter(inDeg0)) if (!state.has(r)) visit(r);
  for (const r of roots) if (!state.has(r)) visit(r);
  // 3. layers: longest path (Kahn), then sources next to their nearest child
  const preds = new Map<string, string[]>(ids.map((i) => [i, []]));
  for (const [p, cs] of dag) for (const c of cs) if (!preds.get(c)!.includes(p)) preds.get(c)!.push(p);
  for (const [p, cs] of dag) dag.set(p, [...new Set(cs)]);
  const layer = new Map<string, number>();
  const indeg = new Map(ids.map((i) => [i, preds.get(i)!.length]));
  const queue = roots.filter((i) => indeg.get(i) === 0);
  for (const q of queue) layer.set(q, 0);
  for (let i = 0; i < queue.length; i++) {
    const v = queue[i];
    for (const c of dag.get(v)!) {
      layer.set(c, Math.max(layer.get(c) ?? 0, layer.get(v)! + 1));
      indeg.set(c, indeg.get(c)! - 1);
      if (indeg.get(c) === 0) queue.push(c);
    }
  }
  for (const v of ids) {
    if (preds.get(v)!.length === 0 && dag.get(v)!.length) layer.set(v, Math.min(...dag.get(v)!.map((c) => layer.get(c)!)) - 1);
  }
  const minL = Math.min(...ids.map((i) => layer.get(i)!));
  for (const v of ids) layer.set(v, layer.get(v)! - minL);
  const nLayers = Math.max(...ids.map((i) => layer.get(i)!)) + 1;
  // 4. dummies for long edges, then barycenter ordering
  const up = new Map<string, string[]>(); // node → neighbours one layer to the left
  const down = new Map<string, string[]>(); // node → neighbours one layer to the right
  const layers: string[][] = Array.from({ length: nLayers }, () => []);
  const add = (v: string, l: number): void => {
    layers[l].push(v);
    up.set(v, up.get(v) ?? []);
    down.set(v, down.get(v) ?? []);
  };
  // initial order: DFS discovery order from the roots (keeps related tables together)
  const seen = new Set<string>();
  const dfsOrder: string[] = [];
  const walk = (v: string): void => {
    if (seen.has(v)) return;
    seen.add(v);
    dfsOrder.push(v);
    for (const c of dag.get(v)!) walk(c);
  };
  for (const r of roots) if (preds.get(r)!.length === 0) walk(r);
  for (const r of roots) walk(r);
  for (const v of dfsOrder) add(v, layer.get(v)!);
  let dn = 0;
  for (const [p, cs] of dag) {
    for (const c of cs) {
      let prev = p;
      for (let l = layer.get(p)! + 1; l < layer.get(c)!; l++) {
        const d = `\u0001d${dn++}`;
        add(d, l);
        down.get(prev)!.push(d);
        up.get(d)!.push(prev);
        prev = d;
      }
      down.get(prev)!.push(c);
      up.get(c)!.push(prev);
    }
  }
  const idx = new Map<string, number>();
  const reindex = (l: number): void => layers[l].forEach((v, i) => idx.set(v, i));
  layers.forEach((_, l) => reindex(l));
  const bary = (v: string, nb: string[]): number => (nb.length ? nb.reduce((a, x) => a + idx.get(x)!, 0) / nb.length : idx.get(v)!);
  for (let it = 0; it < 6; it++) {
    for (let l = 1; l < nLayers; l++) {
      const b = new Map(layers[l].map((v) => [v, bary(v, up.get(v)!)]));
      layers[l] = layers[l].map((v, i) => ({ v, i })).sort((a, c) => b.get(a.v)! - b.get(c.v)! || a.i - c.i).map((x) => x.v);
      reindex(l);
    }
    for (let l = nLayers - 2; l >= 0; l--) {
      const b = new Map(layers[l].map((v) => [v, bary(v, down.get(v)!)]));
      layers[l] = layers[l].map((v, i) => ({ v, i })).sort((a, c) => b.get(a.v)! - b.get(c.v)! || a.i - c.i).map((x) => x.v);
      reindex(l);
    }
  }
  // 5. columns: real nodes of each layer, wrapped when taller than maxH
  const columns: string[][] = [];
  for (const l of layers) {
    const real = l.filter((v) => byId.has(v));
    let col: string[] = [];
    let hgt = 0;
    for (const v of real) {
      const h = byId.get(v)!.h + gapY;
      if (col.length && hgt + h > maxH) {
        columns.push(col);
        col = [];
        hgt = 0;
      }
      col.push(v);
      hgt += h;
    }
    if (col.length) columns.push(col);
  }
  // related real nodes (through dummies) for vertical alignment
  const realNb = (v: string, dir: Map<string, string[]>): string[] => {
    const res: string[] = [];
    const stack = [...dir.get(v)!];
    while (stack.length) {
      const x = stack.pop()!;
      if (byId.has(x)) res.push(x);
      else stack.push(...dir.get(x)!);
    }
    return res;
  };
  const left = new Map(ids.map((v) => [v, realNb(v, up)]));
  const right = new Map(ids.map((v) => [v, realNb(v, down)]));
  // x per column
  const pos = new Map<string, Pos>();
  let x = 0;
  const colX: number[] = [];
  for (const c of columns) {
    colX.push(x);
    x += Math.max(...c.map((v) => byId.get(v)!.w)) + gapX;
  }
  // 6. y: stack, then align columns to their neighbours
  const center = (v: string): number => pos.get(v)!.y + byId.get(v)!.h / 2;
  columns.forEach((c, i) => {
    let y = 0;
    for (const v of c) {
      pos.set(v, { x: colX[i], y });
      y += byId.get(v)!.h + gapY;
    }
  });
  const align = (c: string[], nbOf: Map<string, string[]>, ci: number): void => {
    const want = c.map((v) => {
      const nb = nbOf.get(v)!.filter((u) => pos.get(u)!.x !== colX[ci]);
      return nb.length ? nb.reduce((a, u) => a + center(u), 0) / nb.length - byId.get(v)!.h / 2 : pos.get(v)!.y;
    });
    const tops = placeInOrder(want, c.map((v) => byId.get(v)!.h), gapY);
    c.forEach((v, i) => (pos.get(v)!.y = tops[i]));
  };
  for (let round = 0; round < 3; round++) {
    for (let i = 1; i < columns.length; i++) align(columns[i], left, i);
    for (let i = columns.length - 2; i >= 0; i--) align(columns[i], right, i);
  }
  return normalize(pos, byId);
}

function normalize(pos: Map<string, Pos>, byId: Map<string, LNode>): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [id, p] of pos) {
    const n = byId.get(id)!;
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x + n.w);
    y1 = Math.max(y1, p.y + n.h);
  }
  const out = new Map<string, Pos>();
  for (const [id, p] of pos) out.set(id, { x: Math.round(p.x - x0), y: Math.round(p.y - y0) });
  return { pos: out, w: Math.round(x1 - x0), h: Math.round(y1 - y0) };
}

/** Packs boxes into rows (largest first) about `width` wide. */
function pack(boxes: Box[], width: number, gap: number): Box {
  const pos = new Map<string, Pos>();
  let x = 0;
  let y = 0;
  let rowH = 0;
  let w = 0;
  for (const b of boxes) {
    if (x > 0 && x + b.w > width) {
      y += rowH + gap;
      x = 0;
      rowH = 0;
    }
    for (const [id, p] of b.pos) pos.set(id, { x: p.x + x, y: p.y + y });
    x += b.w + gap;
    rowH = Math.max(rowH, b.h);
    w = Math.max(w, x - gap);
  }
  return { pos, w, h: y + rowH };
}

function layoutSet(nodes: LNode[], edges: LEdge[], gapX: number, gapY: number): Box {
  const ids = new Set(nodes.map((n) => n.id));
  const es = edges.filter((e) => e.from !== e.to && ids.has(e.from) && ids.has(e.to));
  // components (union-find)
  const parent = new Map<string, string>();
  const find = (a: string): string => {
    let r = a;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(a, r);
    return r;
  };
  for (const n of nodes) parent.set(n.id, n.id);
  for (const e of es) parent.set(find(e.from), find(e.to));
  const comps = new Map<string, LNode[]>();
  for (const n of nodes) {
    const r = find(n.id);
    const list = comps.get(r);
    if (list) list.push(n);
    else comps.set(r, [n]);
  }
  const maxH = targetHeight(nodes, gapX, gapY);
  const boxes: Box[] = [];
  const singles: LNode[] = [];
  for (const c of comps.values()) {
    if (c.length === 1) singles.push(c[0]);
    else {
      const cid = new Set(c.map((n) => n.id));
      boxes.push(layoutComponent(c, es.filter((e) => cid.has(e.from)), gapX, gapY, maxH));
    }
  }
  boxes.sort((a, b) => b.w * b.h - a.w * a.h);
  if (singles.length) boxes.push(gridLayout(singles, 0, gapX / 2, gapY));
  const area = boxes.reduce((a, b) => a + (b.w + GAP_BLOCK) * (b.h + GAP_BLOCK), 0);
  const width = Math.max(Math.sqrt(area * ASPECT), ...boxes.map((b) => b.w));
  return pack(boxes, width, GAP_BLOCK);
}

/**
 * Positions (top-left corners) for every node. Edges between unknown nodes are ignored. Groups (when
 * `opts.group`) are placed in the order of their first node.
 */
export function layeredLayout(nodes: LNode[], edges: LEdge[], opts: LayoutOpts = {}): Map<string, Pos> {
  const gapX = opts.gapX ?? GAP_X;
  const gapY = opts.gapY ?? GAP_Y;
  if (!nodes.length) return new Map();
  if (!opts.group) return layoutSet(nodes, edges, gapX, gapY).pos;
  const groups = new Map<string, LNode[]>();
  for (const n of nodes) {
    const list = groups.get(n.group ?? "");
    if (list) list.push(n);
    else groups.set(n.group ?? "", [n]);
  }
  const blocks = [...groups.values()].map((g) => layoutSet(g, edges, gapX, gapY));
  const area = blocks.reduce((a, b) => a + (b.w + GAP_BLOCK) * (b.h + GAP_BLOCK), 0);
  const width = Math.max(Math.sqrt(area * ASPECT), ...blocks.map((b) => b.w));
  // frames take ~40 px around a block: keep blocks further apart than components
  return pack(blocks, width, GAP_BLOCK + 40).pos;
}
