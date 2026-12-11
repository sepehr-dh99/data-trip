// Quick charts (v0.25, board AE): Copy chart as PNG / SVG and Save image… (desktop and web). The image is the chart's
// SVG (chartSvg.ts) drawn onto a canvas at 2× — no dependencies. Desktop saves through the save dialog and the
// `write_binary_file` command; the browser downloads the file itself.
import { api } from "../api";
import { isDesktop, save } from "../platform";
import { displayPath } from "../webClient";
import { chartDocument, pngScale } from "./chartSvg";
import type { ChartBg } from "./chartSvg";
import type { ChartLayout } from "./chartModel";
import { copyText, errMsg, h } from "./dom";
import { toast } from "./toast";

export interface ChartImageSource {
  layout: ChartLayout;
  title: string;
  subtitle: string;
  bg: ChartBg;
  /** File name without extension. */
  base: string;
}

function toHex(bytes: Uint8Array): string {
  const out: string[] = new Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = bytes[i].toString(16).padStart(2, "0");
  return out.join("");
}

/** The SVG document (title, subtitle and legend included). */
export function svgDocument(s: ChartImageSource): { svg: string; width: number; height: number } {
  return chartDocument(s.layout, { title: s.title, subtitle: s.subtitle, bg: s.bg, header: true });
}

/** The PNG at 2× (less for very large charts) and its size in pixels. */
export async function pngBlob(s: ChartImageSource): Promise<{ blob: Blob; width: number; height: number }> {
  const { svg, width, height } = svgDocument(s);
  const scale = pngScale({ w: width, h: height }, 2);
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This system can't draw images");
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, width, height);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The image is too large to draw"))), "image/png"));
  return { blob, width: canvas.width, height: canvas.height };
}

/** "2× · 1440×660" for the menu hint. */
export function pngHint(s: ChartImageSource): string {
  const { width, height } = svgDocument(s);
  const k = pngScale({ w: width, h: height }, 2);
  return `${k >= 2 ? "2×" : Math.round(k * 100) / 100 + "×"} · ${Math.round(width * k)}×${Math.round(height * k)}`;
}

export async function copyPng(s: ChartImageSource): Promise<void> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob(s).then((r) => r.blob) })]);
  } catch (e) {
    throw new Error(`Copy failed: ${errMsg(e)}`);
  }
}

export async function copySvg(s: ChartImageSource): Promise<void> {
  await copyText(svgDocument(s).svg);
}

function download(blob: Blob, file: string): void {
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: file });
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Save image…: PNG or SVG; resolves with a message for the toast (null when the user cancelled). */
export async function saveImage(s: ChartImageSource, fmt: "png" | "svg"): Promise<string | null> {
  const file = `${s.base}.${fmt}`;
  if (!isDesktop()) {
    // the browser saves it itself
    if (fmt === "png") download((await pngBlob(s)).blob, file);
    else download(new Blob([svgDocument(s).svg], { type: "image/svg+xml" }), file);
    return `Downloaded ${file}`;
  }
  const path = await save({ title: "Save chart image", defaultPath: file, filters: [{ name: fmt === "png" ? "PNG image" : "SVG image", extensions: [fmt] }], purpose: "output" });
  if (!path) return null;
  if (fmt === "png") {
    const { blob, width, height } = await pngBlob(s);
    await api.writeBinaryFile(path, toHex(new Uint8Array(await blob.arrayBuffer())));
    return `Saved ${displayPath(path)} · ${width.toLocaleString("en-US")} × ${height.toLocaleString("en-US")} px`;
  }
  await api.writeTextFile(path, svgDocument(s).svg);
  return `Saved ${displayPath(path)}`;
}

/** Runs an image action and reports the outcome as a toast. */
export async function withToast(work: Promise<string | null | void>, ok: string): Promise<void> {
  try {
    const msg = await work;
    if (msg !== null) toast(typeof msg === "string" ? msg : ok, "ok");
  } catch (e) {
    toast(errMsg(e), "error");
  }
}
