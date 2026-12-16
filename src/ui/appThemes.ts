// App appearance themes (Settings › Appearance › Theme). A theme recolors the app's chrome — canvas, glass tints,
// text levels and the ambient glow — by overriding the CSS tokens of glass.css §1. Every theme is dark: the styles
// still assume a dark canvas (white overlays for hover, hairlines and rims).
//
// "datatrip" is the stylesheet itself: it sets no token, so the default look is exactly glass.css.
// Picking a theme also sets its paired accent and editor text colors (both can be changed afterwards).
// Pure module (no DOM): the derivation is tested by scripts/test-app-themes.mjs.

type RGB = [number, number, number];

export interface AppTheme {
  id: string;
  name: string;
  /** Opaque window canvas behind the glass. */
  bg: string;
  /** Tint of the glass surfaces (cards, dialogs, menus, floating pills). */
  surface: string;
  /** Primary text; the dimmer levels are mixed from it toward the canvas. */
  text: string;
  /** Ambient glow blobs (the first blob always follows the accent). */
  glow: [string, string, string];
  /** Accent set when the theme is picked. */
  accent: string;
  /** Editor text-color preset set when the theme is picked (an id from themes.ts). */
  editor: string;
}

export const APP_THEMES: AppTheme[] = [
  { id: "datatrip", name: "DataTrip", bg: "#111114", surface: "#28282e", text: "#f2f2f5", glow: ["#5e48ff", "#00aabe", "#ff8c46"], accent: "#FF1A3C", editor: "datatrip" },
  { id: "graphite", name: "Graphite", bg: "#121212", surface: "#2c2c2e", text: "#f2f2f2", glow: ["#5a5a66", "#3c4650", "#64646e"], accent: "#0A84FF", editor: "xcode" },
  { id: "abyss", name: "Abyss", bg: "#070b16", surface: "#1a2236", text: "#e4ebf7", glow: ["#2f5bff", "#00c2ff", "#7c4dff"], accent: "#3D8BFF", editor: "nightowl" },
  { id: "nord", name: "Nord", bg: "#1b1f27", surface: "#343b4a", text: "#eceff4", glow: ["#5e81ac", "#88c0d0", "#b48ead"], accent: "#88C0D0", editor: "nord" },
  { id: "dracula", name: "Dracula", bg: "#16171d", surface: "#323443", text: "#f8f8f2", glow: ["#bd93f9", "#8be9fd", "#ff79c6"], accent: "#BD93F9", editor: "dracula" },
  { id: "tokyo", name: "Tokyo Night", bg: "#101119", surface: "#272b3f", text: "#c8d0f5", glow: ["#7aa2f7", "#7dcfff", "#bb9af7"], accent: "#7AA2F7", editor: "tokyo" },
  { id: "catppuccin", name: "Catppuccin", bg: "#11111b", surface: "#2e2e40", text: "#cdd6f4", glow: ["#cba6f7", "#89dceb", "#f5c2e7"], accent: "#CBA6F7", editor: "catppuccin" },
  { id: "rosepine", name: "Rosé Pine", bg: "#151320", surface: "#2a2640", text: "#e0def4", glow: ["#c4a7e7", "#31748f", "#ebbcba"], accent: "#EBBCBA", editor: "rosepine" },
  { id: "gruvbox", name: "Gruvbox", bg: "#1a1c1d", surface: "#3a3533", text: "#ebdbb2", glow: ["#d79921", "#689d6a", "#cc241d"], accent: "#FE8019", editor: "gruvbox" },
  { id: "evergreen", name: "Evergreen", bg: "#0b1411", surface: "#1d2d27", text: "#e2efe8", glow: ["#1fae6e", "#0fa3b1", "#b5d334"], accent: "#30D158", editor: "github" },
  { id: "ember", name: "Ember", bg: "#150e0d", surface: "#33231f", text: "#f6e9e2", glow: ["#ff3d2e", "#ffb340", "#c2185b"], accent: "#FF6A3D", editor: "ayu" },
  { id: "synthwave", name: "Synthwave", bg: "#120a22", surface: "#2a1d46", text: "#f3eefa", glow: ["#b026ff", "#36f9f6", "#ff7edb"], accent: "#FF4FD8", editor: "synthwave" },
];

export const DEFAULT_APP_THEME = "datatrip";

export function getAppTheme(id: string): AppTheme {
  return APP_THEMES.find((t) => t.id === id) ?? APP_THEMES[0];
}

/** Every CSS token a theme may set — cleared before a theme is applied, so switching back leaves glass.css in charge. */
export const APP_THEME_TOKENS = [
  "--bg",
  "--surface-rgb",
  "--text",
  "--text-body",
  "--text-code",
  "--text-2",
  "--text-3",
  "--text-dim",
  "--text-4",
  "--text-5",
  "--text-gutter",
  "--fill",
  "--fill-hover",
  "--fill-press",
  "--row-sel",
  "--cell-range",
  "--card-bg",
  "--sheet-bg",
  "--float-bg",
  "--pop-bg",
  "--menu-bg",
  "--solid-sheet",
  "--solid-pop",
  "--glow-b",
  "--glow-c",
  "--glow-d",
] as const;

function rgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function hex(c: RGB): string {
  return "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
}
function rgba(c: RGB, a: number): string {
  return `rgba(${c.map((v) => Math.round(v)).join(", ")}, ${a})`;
}

/**
 * The token values of a theme; {} for the default theme. With reduceTransparency the glass backgrounds are opaque
 * (the blur tokens stay "none" from html.reduce-transparency in settings.css).
 */
export function appThemeVars(id: string, reduceTransparency: boolean): Record<string, string> {
  const t = getAppTheme(id);
  if (t.id === DEFAULT_APP_THEME) return {};
  const bg = rgb(t.bg);
  const surf = rgb(t.surface);
  const text = rgb(t.text);
  // ratios measured on the default palette (#f2f2f5 text over #111114)
  const level = (r: number): string => hex(mix(text, bg, r));
  const fill = mix(surf, text, 0.39);
  const float = mix(surf, text, 0.04);
  const sel = mix(rgb(t.glow[0]), text, 0.25);
  const solidSheet = mix(bg, surf, 0.42);
  const solidPop = mix(surf, text, 0.01);
  const vars: Record<string, string> = {
    "--bg": t.bg,
    "--surface-rgb": surf.join(", "),
    "--text": t.text,
    "--text-body": level(0.044),
    "--text-code": level(0.027),
    "--text-2": level(0.39),
    "--text-3": level(0.444),
    "--text-dim": level(0.338),
    "--text-4": level(0.58),
    "--text-5": level(0.68),
    "--text-gutter": level(0.72),
    "--fill": rgba(fill, 0.24),
    "--fill-hover": rgba(fill, 0.34),
    "--fill-press": rgba(fill, 0.18),
    "--row-sel": rgba(sel, 0.16),
    "--cell-range": rgba(sel, 0.14),
    "--solid-sheet": hex(solidSheet),
    "--solid-pop": hex(solidPop),
    "--glow-b": rgba(rgb(t.glow[0]), 0.5),
    "--glow-c": rgba(rgb(t.glow[1]), 0.32),
    "--glow-d": rgba(rgb(t.glow[2]), 0.28),
  };
  if (reduceTransparency) {
    vars["--card-bg"] = hex(mix(bg, surf, 0.75));
    vars["--sheet-bg"] = hex(mix(bg, surf, 0.5));
    vars["--float-bg"] = hex(mix(float, bg, 0.12));
    vars["--pop-bg"] = hex(solidPop);
    vars["--menu-bg"] = hex(mix(float, bg, 0.12));
  } else {
    vars["--card-bg"] = rgba(surf, 0.48);
    vars["--sheet-bg"] = `linear-gradient(160deg, ${rgba(mix(bg, surf, 0.5), 0.58)}, ${rgba(mix(bg, surf, 0.15), 0.66)})`;
    vars["--float-bg"] = rgba(float, 0.7);
    vars["--pop-bg"] = rgba(surf, 0.78);
    vars["--menu-bg"] = rgba(float, 0.82);
  }
  return vars;
}
