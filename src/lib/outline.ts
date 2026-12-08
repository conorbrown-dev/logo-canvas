// Turns Fabric text into vector outlines for the "master" SVG, so the file
// looks the same anywhere, with no fonts needed. Glyphs are placed exactly
// where Fabric lays them out, using the same font file in WOFF form.
import { FabricObject, FabricText, Group, type StaticCanvas } from "fabric";
import type { Font, PathCommand } from "opentype.js";
import { outlineFont } from "./fonts";

type Pt = { x: number; y: number };
const r = (n: number) => Math.round(n * 100) / 100;

function commandsToD(cmds: PathCommand[], map: (p: Pt) => Pt): string {
  const out: string[] = [];
  for (const c of cmds) {
    switch (c.type) {
      case "M":
      case "L": {
        const p = map({ x: c.x, y: c.y });
        out.push(`${c.type}${r(p.x)} ${r(p.y)}`);
        break;
      }
      case "Q": {
        const a = map({ x: c.x1, y: c.y1 });
        const p = map({ x: c.x, y: c.y });
        out.push(`Q${r(a.x)} ${r(a.y)} ${r(p.x)} ${r(p.y)}`);
        break;
      }
      case "C": {
        const a = map({ x: c.x1, y: c.y1 });
        const b = map({ x: c.x2, y: c.y2 });
        const p = map({ x: c.x, y: c.y });
        out.push(`C${r(a.x)} ${r(a.y)} ${r(b.x)} ${r(b.y)} ${r(p.x)} ${r(p.y)}`);
        break;
      }
      case "Z":
        out.push("Z");
        break;
    }
  }
  return out.join("");
}

/** Path data for a text object, in the object's own centred coordinates. */
export function textToPathData(t: FabricText, font: Font): { d: string; missing: boolean } {
  const anyT = t as any;
  anyT.calcTextWidth(); // fills the per-letter layout even if the text was never drawn
  const lines: string[][] = anyT._textLines;
  const bounds: any[][] = anyT.__charBounds;
  const top0: number = anyT._getTopOffset();
  const left0: number = anyT._getLeftOffset();
  const fraction: number = anyT._fontSizeFraction;
  const onPath = !!t.path;
  const parts: string[] = [];
  let missing = false;
  let lineTop = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineImpl: number = anyT.getHeightOfLineImpl(i);
    const baseline = top0 + lineTop + lineImpl * (1 - fraction);
    let left = left0 + anyT._getLineLeftOffset(i);

    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      const box = bounds[i][j];
      const size: number = anyT.getValueOfPropertyAt(i, j, "fontSize") ?? t.fontSize;
      left += box.kernedWidth - box.width;
      if (ch.trim()) {
        const glyph = font.charToGlyph(ch);
        if (!glyph || glyph.index === 0) missing = true;
        const cmds = font.getPath(ch, 0, 0, size, { kerning: false }).commands;
        let map: (p: Pt) => Pt;
        if (onPath) {
          const cos = Math.cos(box.angle);
          const sin = Math.sin(box.angle);
          const dx = -box.width / 2;
          map = (p) => {
            const x = p.x + dx;
            return { x: box.renderLeft + x * cos - p.y * sin, y: box.renderTop + x * sin + p.y * cos };
          };
        } else {
          const x0 = left;
          map = (p) => ({ x: x0 + p.x, y: baseline + p.y });
        }
        parts.push(commandsToD(cmds, map));
      }
      left += box.width;
    }
    lineTop += anyT.getHeightOfLine(i);
  }
  return { d: parts.join(""), missing };
}

function eachText(objects: FabricObject[], cb: (t: FabricText) => void) {
  for (const o of objects) {
    if (o instanceof Group) eachText(o.getObjects(), cb);
    else if (o instanceof FabricText) cb(o);
  }
}

/**
 * Swap every text object's SVG output for outlines. Works on a throwaway export
 * canvas, never the one being edited. Returns warnings to show the user.
 */
export async function outlineCanvasText(canvas: StaticCanvas): Promise<string[]> {
  const texts: FabricText[] = [];
  eachText(canvas.getObjects(), (t) => texts.push(t));
  const warnings = new Set<string>();
  for (const t of texts) {
    const loader = outlineFont(t.fontFamily, t.fontWeight as any, t.fontStyle);
    if (!loader) {
      warnings.add(`"${t.fontFamily}" isn't a downloadable font, so its text stays as live text.`);
      continue;
    }
    let font: Font;
    try {
      font = await loader;
    } catch {
      warnings.add(`Couldn't download "${t.fontFamily}", so its text stays as live text.`);
      continue;
    }
    const { d, missing } = textToPathData(t, font);
    if (missing) warnings.add(`Some characters aren't in "${t.fontFamily}" and were left out of the shapes.`);
    const anyT = t as any;
    anyT._toSVG = () => [`<path d="${d || "M0 0"}" `, "COMMON_PARTS", " />\n"];
    anyT.toSVG = (reviver?: any) => FabricObject.prototype.toSVG.call(t, reviver);
  }
  return [...warnings];
}
