// Fits the console capsule on one line (board AG). capsuleFit.ts decides (pure); this file measures the real parts
// once per content change (everything natural → widths), runs the plan, and applies it: classes on the capsule,
// folded controls, shortened names, the tab strip's budget. A window resize only re-runs the plan on the cached
// widths (a ResizeObserver, one frame at a time); a MutationObserver notices content changes (a tab renamed, the
// transaction label, Run ↔ Cancel). Nothing here runs per keystroke.
import type { CapsuleModel, CapsulePlan, CapsuleState, CrumbId, CrumbSpec, CtlSpec, FoldId } from "./capsuleFit";
import { ICON_W, LABEL_CAP, middleEllipsis, planCapsule, splitMiddle } from "./capsuleFit";
import { forgetMeasures, measurerFor } from "./textMeasure";
import { h } from "./dom";

export interface TopMeasure {
  active: number;
  title: number;
  badge: number;
  others: number;
  more: number;
  place: number;
}

/** What the capsule needs from the tab strip. */
export interface TabStripFit {
  /** Widths of the strip's parts with every tab shown (zeros when the tabs are on the side). */
  measureTop(): TopMeasure;
  /** Shows the tabs that fit `budget` px (the active one, `activeW` wide, always); `fold`: only the active one, no "+N more". */
  fitTop(budget: number, activeW: number, fold: boolean): void;
}

export interface CapsuleParts {
  capsule: HTMLElement;
  /** The element whose width is the room for the capsule (.cap-wrap). */
  wrap: HTMLElement;
  crumbs: () => HTMLElement;
  strip: TabStripFit;
  overflow: HTMLElement;
  /** The capsule's tooltip card must close when content is replaced. */
  contentChanged?: () => void;
}

const GAP_CAP = 6;
const GAP_CRUMB = 1;
const SLACK = 2;
const STATE_CLASSES = ["c-place", "c-nores", "c-resshort", "c-nokbd", "c-file", "c-goto", "c-expl", "c-ai", "c-noschema", "c-single", "c-nobadge", "c-badge", "c-tight"];
const FOLD_IDS: FoldId[] = ["res", "fed", "tx", "expl", "all"];
const CTL_IDS = ["file", "ai", "expl", "all", "fed", "tx", "res"] as const;

interface CrumbDom {
  spec: CrumbSpec;
  el: HTMLElement;
  label: HTMLElement | null;
  full: string;
  middle: boolean;
  measure: (t: string) => number;
}

export class CapsuleLayout {
  private model: CapsuleModel | null = null;
  private crumbs: CrumbDom[] = [];
  private dirty = true;
  private queued = false;
  private lastW = -1;
  private slack = SLACK;
  private last: CapsulePlan | null = null;
  private mo: MutationObserver;
  private ro: ResizeObserver;

  constructor(private p: CapsuleParts) {
    this.ro = new ResizeObserver(() => {
      const w = p.wrap.clientWidth;
      if (w !== this.lastW) this.schedule();
    });
    this.ro.observe(p.wrap);
    this.mo = new MutationObserver(() => this.invalidate());
    this.mo.observe(p.capsule, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "hidden", "data-full"] });
    // A font that arrives late changes every width.
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    void fonts?.ready.then(() => {
      forgetMeasures();
      this.invalidate();
    });
  }

  /** Something in the capsule changed: measure again before the next fit. */
  invalidate(): void {
    this.dirty = true;
    this.schedule();
  }

  /** Fits at the next frame (coalesced). */
  schedule(): void {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.run();
    });
  }

  /** Ids of the controls that are folded into ⋯ right now, and whether "+N more" went into ⋯ as well. */
  get folded(): { ids: FoldId[]; tabs: boolean } {
    const s = this.last?.state;
    return { ids: this.last?.folded ?? [], tabs: !!s?.tabsFold && (this.model?.tab.others ?? 0) > 0 };
  }

  get plan(): CapsulePlan | null {
    return this.last;
  }

  // ------------------------------------------------------------------ run

  private run(): void {
    const { capsule, wrap } = this.p;
    const avail = wrap.clientWidth;
    if (avail <= 0 || !capsule.isConnected) return;
    this.p.contentChanged?.();
    if (this.dirty || !this.model) {
      this.model = this.measure();
      this.slack = SLACK;
      this.dirty = false;
    }
    this.lastW = avail;
    let plan = this.fit(this.model, avail - this.slack);
    // The estimate can be a little off (fractional widths, a font that differs): measure what really happened and,
    // when the line is wider than the room, plan again with that much less room (a layout read, once per fit).
    for (let i = 0; i < 3; i++) {
      const over = this.overflowPx(avail);
      if (over <= 0) break;
      this.slack += over + 1;
      plan = this.fit(this.model, avail - this.slack);
    }
    this.last = plan;
    this.mo.takeRecords();
  }

  private fit(m: CapsuleModel, avail: number): CapsulePlan {
    const plan = planCapsule({ ...m, avail });
    this.apply(plan);
    return plan;
  }

  /** px the content is wider than the room (0 = fits): the capsule overflows, or a middle-cut name was squeezed. */
  private overflowPx(avail: number): number {
    const { capsule } = this.p;
    let over = capsule.scrollWidth - capsule.clientWidth;
    const w = capsule.getBoundingClientRect().width;
    if (w > avail + 1) over = Math.max(over, Math.ceil(w - avail));
    for (const c of this.crumbs) if (c.label && c.middle && c.label.scrollWidth > c.label.clientWidth + 1) over = Math.max(over, c.label.scrollWidth - c.label.clientWidth);
    return over > 1 ? over : 0;
  }

  // ------------------------------------------------------------------ measure (everything natural)

  private reset(): void {
    const { capsule } = this.p;
    capsule.classList.remove(...STATE_CLASSES);
    capsule.style.removeProperty("--cap-tab-title");
    capsule.style.removeProperty("--cap-tab-badge");
    for (const el of capsule.querySelectorAll(".cap-folded")) el.classList.remove("cap-folded");
    this.p.overflow.hidden = true;
  }

  private measure(): CapsuleModel {
    const { capsule } = this.p;
    this.reset();
    capsule.classList.add("cap-measure");
    this.crumbs = [];
    // names at their natural (capped) width
    const nav = this.p.crumbs();
    for (const el of Array.from(nav.querySelectorAll<HTMLElement>(".crumb-label[data-full]"))) {
      const full = el.dataset.full ?? "";
      this.setLabel(el, full, LABEL_CAP, el.dataset.ell === "middle");
    }
    const top = this.p.strip.measureTop();
    const natural = capsule.getBoundingClientRect().width;

    const crumbs: CrumbSpec[] = [];
    let lead = 0;
    for (const el of Array.from(nav.children) as HTMLElement[]) {
      if (el.classList.contains("crumb-sep")) {
        lead = el.offsetWidth + GAP_CRUMB;
        continue;
      }
      const id = el.dataset.k as CrumbId | undefined;
      if (!id || el.classList.contains("goto") || el.offsetWidth === 0) continue;
      const label = el.querySelector<HTMLElement>(".crumb-label");
      const full = label?.dataset.full ?? label?.textContent ?? "";
      const measure = label ? measurerFor(label) : () => 0;
      const lw = label?.offsetWidth ?? 0;
      const badge = el.querySelector<HTMLElement>(".crumb-badge");
      const cs = getComputedStyle(el);
      const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const spec: CrumbSpec = {
        id,
        lead: crumbs.length === 0 ? 0 : lead,
        chrome: el.offsetWidth + GAP_CRUMB - lw,
        text: label ? measure(full) : 0,
        badgeOnly: badge ? badge.offsetWidth + pad + GAP_CRUMB : undefined,
      };
      crumbs.push(spec);
      this.crumbs.push({ spec, el, label, full, middle: label?.dataset.ell === "middle", measure });
      lead = 0;
    }

    const ctl: CapsuleModel["ctl"] = {};
    const width = (el: HTMLElement | null, gap: number): CtlSpec | undefined => {
      const w = el?.offsetWidth ?? 0;
      return w > 0 ? { w: w + gap, icon: ICON_W + gap } : undefined;
    };
    for (const id of CTL_IDS) {
      const spec = width(capsule.querySelector<HTMLElement>(`[data-cap="${id}"]`), GAP_CAP);
      if (spec) ctl[id] = spec;
    }
    const goto = width(nav.querySelector<HTMLElement>(".crumb.goto"), GAP_CRUMB);
    if (goto) ctl.goto = goto;
    const kbd = capsule.querySelector<HTMLElement>(".ai-kbd");
    const rl = capsule.querySelector<HTMLElement>(".cap-results-label");
    const long = capsule.querySelector<HTMLElement>(".seg-btn .l-long");
    const short = capsule.querySelector<HTMLElement>(".seg-btn .l-short");
    let resShort = 0;
    if (long && short) {
      const mm = measurerFor(long);
      resShort = Math.max(0, mm(long.textContent ?? "") - mm(short.textContent ?? ""));
    }
    const ovf = this.p.overflow;
    const model: CapsuleModel = {
      avail: 0,
      natural,
      tab: { active: top.active, title: top.title, badge: top.badge, others: top.others, more: top.more },
      place: top.place,
      crumbs,
      ctl,
      aiKbd: kbd && kbd.offsetWidth > 0 ? kbd.offsetWidth + GAP_CAP : 0,
      resLabel: rl && rl.offsetWidth > 0 ? rl.offsetWidth + GAP_CAP : 0,
      resShort,
      ovf: (ovf.hidden ? ICON_W : ovf.offsetWidth) + GAP_CAP,
      seps: Array.from(capsule.querySelectorAll<HTMLElement>(":scope > .cap-sep")).reduce((n, el) => n + (el.offsetWidth > 0 ? el.offsetWidth + GAP_CAP : 0), 0),
    };
    capsule.classList.remove("cap-measure");
    return model;
  }

  // ------------------------------------------------------------------ apply

  private setLabel(el: HTMLElement, full: string, maxPx: number, middle: boolean): void {
    if (!middle) {
      // End ellipsis is the CSS one: the label may be this wide, longer text is cut.
      el.style.maxWidth = Math.max(0, Math.floor(maxPx)) + "px";
      if (el.dataset.shown !== full) {
        el.textContent = full;
        el.dataset.shown = full;
      }
      return;
    }
    const shown = middleEllipsis(full, Math.max(0, maxPx - 1), measurerFor(el));
    el.style.maxWidth = "none";
    if (el.dataset.shown === shown && el.childNodes.length > 0) return;
    el.dataset.shown = shown;
    const parts = splitMiddle(shown, full);
    if (!parts) el.textContent = shown;
    else el.replaceChildren(parts[0], h("span", { class: "crumb-ell", "aria-hidden": "true" }, "…"), parts[1]);
  }

  private apply(plan: CapsulePlan): void {
    const { capsule } = this.p;
    const s: CapsuleState = plan.state;
    const t = (cls: string, on: boolean): void => void capsule.classList.toggle(cls, on);
    t("c-place", s.noPlace);
    t("c-nores", s.noResLabel);
    t("c-resshort", s.shortRes);
    t("c-nokbd", s.noKbd);
    t("c-file", s.icon.file);
    t("c-goto", s.icon.goto);
    t("c-expl", s.icon.expl);
    t("c-ai", s.icon.ai);
    t("c-noschema", s.crumb === "noschema");
    t("c-single", s.crumb === "single");
    t("c-tight", s.tight);
    const m = this.model;
    const tabTitle = m && Number.isFinite(s.tabTitle) && s.tabTitle < m.tab.title;
    if (tabTitle) capsule.style.setProperty("--cap-tab-title", Math.floor(s.tabTitle) + "px");
    else capsule.style.removeProperty("--cap-tab-title");
    const badgeOff = !!m && m.tab.badge > 0 && Number.isFinite(s.tabBadge) && s.tabBadge <= 0;
    t("c-nobadge", badgeOff);
    const badgeCut = !!m && Number.isFinite(s.tabBadge) && s.tabBadge < m.tab.badge && !badgeOff;
    if (badgeCut) capsule.style.setProperty("--cap-tab-badge", Math.floor(s.tabBadge) + "px");
    else capsule.style.removeProperty("--cap-tab-badge");
    t("c-badge", badgeCut);
    for (const id of FOLD_IDS) for (const el of capsule.querySelectorAll<HTMLElement>(`[data-cap="${id}"]`)) el.classList.toggle("cap-folded", s.fold[id]);
    this.p.overflow.hidden = !plan.overflow;
    for (const c of this.crumbs) {
      if (!c.label) continue;
      const px = Math.min(s.label[c.spec.id], LABEL_CAP);
      this.setLabel(c.label, c.full, px, c.middle);
    }
    if (m) {
      const activeW = m.tab.active - (m.tab.title - Math.min(m.tab.title, s.tabTitle)) - (m.tab.badge - Math.min(m.tab.badge, s.tabBadge));
      this.p.strip.fitTop(plan.tabBudget, activeW, s.tabsFold);
    }
  }
}
