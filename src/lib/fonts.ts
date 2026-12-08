// Free Google fonts served by Fontsource (catalogue at api.fontsource.org,
// files on jsDelivr). Fonts are loaded on demand, per weight and style.
import { cache } from "fabric";
import { parse, type Font } from "opentype.js";

export interface FontInfo {
  id: string;
  family: string;
  category: string;
  weights: number[];
  styles: string[];
  subset: string;
}

const CDN = "https://cdn.jsdelivr.net/fontsource/fonts";
const CATALOGUE_URL = "https://api.fontsource.org/v1/fonts";
const CATALOGUE_KEY = "fontsource-catalogue-v1";
const WEEK = 7 * 24 * 3600 * 1000;

const all = (from: number, to: number) => {
  const w: number[] = [];
  for (let i = from; i <= to; i += 100) w.push(i);
  return w;
};

function q(id: string, family: string, category: string, weights: number[], italic = false): FontInfo {
  return { id, family, category, weights, styles: italic ? ["normal", "italic"] : ["normal"], subset: "latin" };
}

// A short list that works well for logos; shown first in the picker.
export const QUICK_FONTS: FontInfo[] = [
  q("inter", "Inter", "sans-serif", all(100, 900), true),
  q("montserrat", "Montserrat", "sans-serif", all(100, 900), true),
  q("poppins", "Poppins", "sans-serif", all(100, 900), true),
  q("bebas-neue", "Bebas Neue", "display", [400]),
  q("oswald", "Oswald", "sans-serif", all(200, 700)),
  q("anton", "Anton", "sans-serif", [400]),
  q("archivo-black", "Archivo Black", "sans-serif", [400]),
  q("space-grotesk", "Space Grotesk", "sans-serif", all(300, 700)),
  q("raleway", "Raleway", "sans-serif", all(100, 900), true),
  q("exo-2", "Exo 2", "sans-serif", all(100, 900), true),
  q("orbitron", "Orbitron", "sans-serif", all(400, 900)),
  q("rajdhani", "Rajdhani", "sans-serif", all(300, 700)),
  q("teko", "Teko", "sans-serif", all(300, 700)),
  q("russo-one", "Russo One", "sans-serif", [400]),
  q("black-ops-one", "Black Ops One", "display", [400]),
  q("bungee", "Bungee", "display", [400]),
  q("righteous", "Righteous", "display", [400]),
  q("cinzel", "Cinzel", "serif", all(400, 900)),
  q("cinzel-decorative", "Cinzel Decorative", "display", [400, 700, 900]),
  q("playfair-display", "Playfair Display", "serif", all(400, 900), true),
  q("dm-serif-display", "DM Serif Display", "serif", [400], true),
  q("cormorant-garamond", "Cormorant Garamond", "serif", all(300, 700), true),
  q("abril-fatface", "Abril Fatface", "display", [400]),
  q("roboto-slab", "Roboto Slab", "serif", all(100, 900)),
  q("lora", "Lora", "serif", all(400, 700), true),
  q("uncial-antiqua", "Uncial Antiqua", "display", [400]),
  q("pirata-one", "Pirata One", "display", [400]),
  q("im-fell-english-sc", "IM Fell English SC", "serif", [400]),
  q("permanent-marker", "Permanent Marker", "handwriting", [400]),
  q("pacifico", "Pacifico", "handwriting", [400]),
];

export const DEFAULT_FONT = QUICK_FONTS[1]; // Montserrat

const byFamily = new Map<string, FontInfo>(QUICK_FONTS.map((f) => [f.family, f]));
let catalogue: FontInfo[] | null = null;
let cataloguePromise: Promise<FontInfo[]> | null = null;

export function fontByFamily(family: string): FontInfo | undefined {
  return byFamily.get(family);
}

/** Remember fonts a saved design uses, so they load even without the catalogue. */
export function registerFont(f: FontInfo) {
  if (!byFamily.has(f.family)) byFamily.set(f.family, f);
}

/** The full Google catalogue from Fontsource, cached for a week. */
export function loadCatalogue(): Promise<FontInfo[]> {
  if (catalogue) return Promise.resolve(catalogue);
  if (cataloguePromise) return cataloguePromise;
  cataloguePromise = (async () => {
    try {
      const cached = JSON.parse(localStorage.getItem(CATALOGUE_KEY) || "null");
      if (cached && Date.now() - cached.at < WEEK) return (catalogue = cached.fonts as FontInfo[]);
    } catch {
      /* ignore a bad cache */
    }
    const res = await fetch(CATALOGUE_URL);
    if (!res.ok) throw new Error("Couldn't load the font list.");
    const raw = (await res.json()) as any[];
    const fonts: FontInfo[] = raw
      .filter((f) => f.type === "google" && Array.isArray(f.weights) && f.weights.length)
      .map((f) => ({
        id: f.id,
        family: f.family,
        category: f.category,
        weights: f.weights,
        styles: f.styles?.length ? f.styles : ["normal"],
        subset: f.defSubset || "latin",
      }))
      .sort((a, b) => a.family.localeCompare(b.family));
    try {
      localStorage.setItem(CATALOGUE_KEY, JSON.stringify({ at: Date.now(), fonts }));
    } catch {
      /* storage full: fine, just fetch again next time */
    }
    return (catalogue = fonts);
  })();
  cataloguePromise.then((list) => list.forEach(registerFont)).catch(() => (cataloguePromise = null));
  return cataloguePromise;
}

export function nearestWeight(f: FontInfo, weight: number): number {
  return f.weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best), f.weights[0]);
}

function fileUrl(f: FontInfo, weight: number, style: string, ext: "woff2" | "woff" | "ttf") {
  const st = f.styles.includes(style) ? style : "normal";
  return `${CDN}/${f.id}@latest/${f.subset}-${nearestWeight(f, weight)}-${st}.${ext}`;
}

const loaded = new Map<string, Promise<void>>();

/** Make sure the browser has this family/weight/style before Fabric measures text. */
export function ensureFont(family: string, weight: number | string = 400, style = "normal"): Promise<void> {
  const f = byFamily.get(family);
  if (!f) return Promise.resolve(); // a system font, or one we can't find: the browser falls back
  const w = nearestWeight(f, Number(weight) || 400);
  const key = `${family}|${w}|${style}`;
  let p = loaded.get(key);
  if (!p) {
    const face = new FontFace(family, `url(${fileUrl(f, w, style, "woff2")}) format("woff2")`, {
      weight: String(w),
      style: f.styles.includes(style) ? style : "normal",
    });
    p = face.load().then(
      (ff) => {
        document.fonts.add(ff);
        cache.clearFontCache(family);
      },
      () => {
        loaded.delete(key);
      },
    );
    loaded.set(key, p);
  }
  return p;
}

const parsed = new Map<string, Promise<Font>>();

/** Font outlines for turning text into shapes on export (opentype.js reads WOFF, not WOFF2). */
export function outlineFont(family: string, weight: number | string = 400, style = "normal"): Promise<Font> | null {
  const f = byFamily.get(family);
  if (!f) return null;
  const w = nearestWeight(f, Number(weight) || 400);
  const key = `${family}|${w}|${style}`;
  let p = parsed.get(key);
  if (!p) {
    p = fetch(fileUrl(f, w, style, "woff"))
      .then((r) => {
        if (!r.ok) throw new Error(`Couldn't download ${family} for export.`);
        return r.arrayBuffer();
      })
      .then((buf) => parse(buf));
    p.catch(() => parsed.delete(key));
    parsed.set(key, p);
  }
  return p;
}

/** @font-face rules so an "editable text" SVG shows the right fonts when opened elsewhere. */
export function fontFaceCss(uses: { family: string; weight: number | string; style: string }[]): string {
  const seen = new Set<string>();
  const rules: string[] = [];
  for (const u of uses) {
    const f = byFamily.get(u.family);
    if (!f) continue;
    const w = nearestWeight(f, Number(u.weight) || 400);
    const key = `${u.family}|${w}|${u.style}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rules.push(
      `@font-face{font-family:'${f.family}';font-weight:${w};font-style:${u.style};src:url(${fileUrl(f, w, u.style, "woff2")}) format('woff2');}`,
    );
  }
  return rules.join("\n");
}
