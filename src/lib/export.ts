// Builds export files from a saved canvas JSON on a throwaway canvas, so the
// view's zoom and selection never leak into the files.
import { FabricText, Group, StaticCanvas, type FabricObject } from "fabric";
import { strToU8, zipSync } from "fflate";
import { fontFaceCss } from "./fonts";
import { outlineCanvasText } from "./outline";

export interface ExportOptions {
  outlinedSvg: boolean;
  editableSvg: boolean;
  pngWidths: number[];
  transparent: boolean;
  trim: boolean;
  paddingPct: number;
}

export interface ExportFile {
  name: string;
  data: Uint8Array;
  type: string;
}

function slug(s: string) {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "logo"
  );
}

function walk(objects: FabricObject[], cb: (o: FabricObject) => void) {
  for (const o of objects) {
    cb(o);
    if (o instanceof Group) walk(o.getObjects(), cb);
  }
}

async function makeCanvas(json: object, width: number, height: number, transparent: boolean) {
  const sc = new StaticCanvas(document.createElement("canvas"), {
    width,
    height,
    enableRetinaScaling: false,
    renderOnAddRemove: false,
  });
  await sc.loadFromJSON(json);
  if (transparent) sc.backgroundColor = "";
  sc.renderAll();
  return sc;
}

/** The area to export: the artboard, or the content's bounds plus padding. */
function region(sc: StaticCanvas, width: number, height: number, opts: ExportOptions) {
  if (!opts.trim) return { x: 0, y: 0, w: width, h: height };
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const o of sc.getObjects()) {
    if (!o.visible || (o as any).excludeFromExport) continue;
    const b = o.getBoundingRect();
    // Curved text's box is its guide arc; letters stand outside it.
    const extra = o instanceof FabricText && o.path ? o.fontSize * Math.max(o.scaleX, o.scaleY) : (o.strokeWidth || 0) / 2;
    minX = Math.min(minX, b.left - extra);
    minY = Math.min(minY, b.top - extra);
    maxX = Math.max(maxX, b.left + b.width + extra);
    maxY = Math.max(maxY, b.top + b.height + extra);
  }
  if (!isFinite(minX)) return { x: 0, y: 0, w: width, h: height };
  const pad = (Math.max(maxX - minX, maxY - minY) * opts.paddingPct) / 100;
  return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
}

function svgFor(sc: StaticCanvas, rg: { x: number; y: number; w: number; h: number }) {
  return sc.toSVG({
    viewBox: { x: rg.x, y: rg.y, width: rg.w, height: rg.h },
    width: String(Math.round(rg.w)),
    height: String(Math.round(rg.h)),
  });
}

function dataUrlToBytes(url: string) {
  const bin = atob(url.slice(url.indexOf(",") + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function buildExports(
  name: string,
  json: object,
  width: number,
  height: number,
  opts: ExportOptions,
): Promise<{ files: ExportFile[]; warnings: string[] }> {
  const base = slug(name);
  const files: ExportFile[] = [];
  const warnings: string[] = [];

  const sc = await makeCanvas(json, width, height, opts.transparent);
  const rg = region(sc, width, height, opts);

  const credits = new Set<string>();
  walk(sc.getObjects(), (o) => {
    const c = (o as any).iconCredit;
    if (c) credits.add(c);
  });

  if (opts.editableSvg) {
    const uses: { family: string; weight: number | string; style: string }[] = [];
    walk(sc.getObjects(), (o) => {
      if (o instanceof FabricText) uses.push({ family: o.fontFamily, weight: o.fontWeight, style: o.fontStyle });
    });
    let svg = svgFor(sc, rg);
    const css = fontFaceCss(uses);
    if (css) {
      const at = svg.indexOf(">", svg.indexOf("<svg")) + 1;
      svg = `${svg.slice(0, at)}\n<style>\n${css}\n</style>${svg.slice(at)}`;
    }
    files.push({ name: `${base}-editable-text.svg`, data: strToU8(svg), type: "image/svg+xml" });
  }

  for (const w of opts.pngWidths) {
    const url = sc.toDataURL({
      format: "png",
      multiplier: w / rg.w,
      left: rg.x,
      top: rg.y,
      width: rg.w,
      height: rg.h,
    });
    files.push({ name: `${base}-${w}px.png`, data: dataUrlToBytes(url), type: "image/png" });
  }

  if (opts.outlinedSvg) {
    // Last, because it rewires the text objects on this throwaway canvas.
    warnings.push(...(await outlineCanvasText(sc)));
    files.push({ name: `${base}.svg`, data: strToU8(svgFor(sc, rg)), type: "image/svg+xml" });
  }

  if (credits.size) {
    files.push({
      name: "CREDITS.txt",
      data: strToU8(`${[...credits].join("\n")}\nKeep this credit wherever the logo is published.\n`),
      type: "text/plain",
    });
  }

  sc.dispose();
  return { files, warnings };
}

export function download(files: ExportFile[], zipName: string) {
  let blob: Blob;
  let filename: string;
  if (files.length === 1) {
    blob = new Blob([files[0].data as BlobPart], { type: files[0].type });
    filename = files[0].name;
  } else {
    const zipped = zipSync(Object.fromEntries(files.map((f) => [f.name, f.data])));
    blob = new Blob([zipped as BlobPart], { type: "application/zip" });
    filename = `${slug(zipName)}.zip`;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
