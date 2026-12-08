import { ActiveSelection, FabricImage, FabricObject, Group, Rect, Shadow } from "fabric";
import { FontPicker } from "./FontPicker";
import { fontByFamily, ensureFont } from "../lib/fonts";
import { isOutlineShape } from "../lib/shapes";
import { isText, linearGradient, readGradient, type EditorController } from "./controller";

function toHex(c: unknown): string {
  if (typeof c !== "string" || !c) return "#000000";
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  if (/^#[0-9a-f]{3}$/i.test(c)) return "#" + [...c.slice(1)].map((x) => x + x).join("");
  const el = document.createElement("canvas").getContext("2d")!;
  el.fillStyle = c;
  const v = el.fillStyle;
  return /^#[0-9a-f]{6}$/i.test(v) ? v : "#000000";
}

export function ColorField({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const hex = toHex(value);
  return (
    <span className="color-field">
      <input type="color" value={hex} onChange={(e) => onChange(e.target.value)} />
      <input
        className="hex"
        defaultValue={hex}
        key={hex}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (/^#?[0-9a-f]{6}$/i.test(v)) onChange(v.startsWith("#") ? v : "#" + v);
        }}
      />
    </span>
  );
}

function Slider(props: { label: string; min: number; max: number; step?: number; value: number; onChange: (v: number) => void; suffix?: string }) {
  const { label, min, max, step = 1, value, onChange, suffix } = props;
  return (
    <label className="slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
      <input type="number" min={min} max={max} step={step} value={Math.round(value * 100) / 100} onChange={(e) => onChange(+e.target.value)} />
      {suffix && <span className="muted small">{suffix}</span>}
    </label>
  );
}

/** The colour to show for an object; icons and groups report their first part's. */
function paintOf(o: FabricObject): unknown {
  if (o instanceof Group && !(o instanceof ActiveSelection)) {
    const first = o.getObjects().find((c) => (c.fill && c.fill !== "none") || c.stroke);
    return first ? (first.fill && first.fill !== "none" ? first.fill : first.stroke) : "#000000";
  }
  return isOutlineShape(o) ? o.stroke : o.fill;
}

/** Colours already in the design, for one-click reuse. */
function designColors(ctl: EditorController): string[] {
  const seen = new Set<string>();
  const visit = (objs: FabricObject[]) =>
    objs.forEach((o) => {
      for (const p of [o.fill, o.stroke]) if (typeof p === "string" && p && p !== "none") seen.add(toHex(p));
      const g = readGradient(o.fill);
      if (g) [g.from, g.to].forEach((c) => seen.add(toHex(c)));
      if (o instanceof Group) visit(o.getObjects());
    });
  visit(ctl.canvas.getObjects());
  return [...seen].slice(0, 16);
}

export function Properties({ ctl }: { ctl: EditorController }) {
  const objs = ctl.selectedObjects();
  const o = ctl.active;
  if (!o) {
    return (
      <div className="props empty">
        <p className="muted">Select something on the canvas to change it.</p>
        <h4>Shortcuts</h4>
        <ul className="muted small keys">
          <li>Ctrl+Z / Ctrl+Shift+Z: undo, redo</li>
          <li>Ctrl+D: duplicate</li>
          <li>Ctrl+G / Ctrl+Shift+G: group, ungroup</li>
          <li>Arrows: nudge (Shift for 10)</li>
          <li>Delete: remove</li>
        </ul>
      </div>
    );
  }

  const multi = objs.length > 1;
  const paint = multi ? objs[0].fill : paintOf(o);
  const grad = readGradient(paint);
  const swatches = designColors(ctl);
  const colorable = !(o instanceof FabricImage);
  const setPaint = (p: string) => ctl.setColor(grad ? linearGradient(p, grad.to, grad.angle) : p);

  return (
    <div className="props">
      {multi && (
        <section>
          <h4>{objs.length} selected</h4>
          <div className="btn-row">
            <button onClick={() => ctl.group()}>Group</button>
            <button onClick={() => ctl.distribute("x")} disabled={objs.length < 3}>
              Space across
            </button>
            <button onClick={() => ctl.distribute("y")} disabled={objs.length < 3}>
              Space down
            </button>
          </div>
        </section>
      )}

      <section>
        <h4>Align {multi ? "together" : "on artboard"}</h4>
        <div className="btn-row icons">
          <button title="Left" onClick={() => ctl.align("left")}>⇤</button>
          <button title="Centre" onClick={() => ctl.align("hcenter")}>↔</button>
          <button title="Right" onClick={() => ctl.align("right")}>⇥</button>
          <button title="Top" onClick={() => ctl.align("top")}>⤒</button>
          <button title="Middle" onClick={() => ctl.align("vcenter")}>↕</button>
          <button title="Bottom" onClick={() => ctl.align("bottom")}>⤓</button>
        </div>
      </section>

      {colorable && (
        <section>
          <h4>Colour</h4>
          <div className="row">
            <button className={!grad ? "seg on" : "seg"} onClick={() => grad && ctl.setColor(grad.from)}>
              Solid
            </button>
            <button className={grad ? "seg on" : "seg"} onClick={() => !grad && ctl.setColor(linearGradient(toHex(paint), "#ffffff", 0))}>
              Gradient
            </button>
          </div>
          {!grad && <ColorField value={paint as string} onChange={setPaint} />}
          {grad && (
            <>
              <div className="row">
                <ColorField value={grad.from} onChange={(c) => ctl.setColor(linearGradient(c, grad.to, grad.angle))} />
                <ColorField value={grad.to} onChange={(c) => ctl.setColor(linearGradient(grad.from, c, grad.angle))} />
              </div>
              <Slider label="Angle" min={-180} max={180} value={grad.angle} onChange={(a) => ctl.setColor(linearGradient(grad.from, grad.to, a))} suffix="°" />
            </>
          )}
          {swatches.length > 0 && (
            <div className="swatches">
              {swatches.map((c) => (
                <button key={c} className="swatch" style={{ background: c }} title={c} onClick={() => setPaint(c)} />
              ))}
            </div>
          )}
        </section>
      )}

      {!multi && isText(o) && <TextProps ctl={ctl} />}

      {!multi && colorable && !(o instanceof Group) && (
        <section>
          <h4>Outline</h4>
          <div className="row">
            <ColorField value={(o.stroke as string) || "#000000"} onChange={(c) => ctl.setProps({ stroke: c, strokeWidth: o.strokeWidth || 4 })} />
          </div>
          <Slider label="Width" min={0} max={60} value={o.stroke ? o.strokeWidth : 0} onChange={(v) => ctl.setProps({ strokeWidth: v, stroke: o.stroke || "#000000", strokeUniform: true, paintFirst: isText(o) ? "stroke" : "fill" })} />
        </section>
      )}

      {!multi && o instanceof Rect && (
        <section>
          <h4>Corners</h4>
          <Slider label="Radius" min={0} max={Math.round(Math.min(o.width, o.height) / 2)} value={o.rx || 0} onChange={(v) => ctl.setProps({ rx: v, ry: v })} />
        </section>
      )}

      <section>
        <h4>Effects</h4>
        <Slider label="Opacity" min={0} max={100} value={Math.round((o.opacity ?? 1) * 100)} onChange={(v) => ctl.setProps({ opacity: v / 100 })} suffix="%" />
        {!multi && <ShadowProps ctl={ctl} o={o} />}
      </section>

      {!multi && (
        <section>
          <h4>Arrange</h4>
          <div className="btn-row">
            <button onClick={() => ctl.arrange("front")}>To front</button>
            <button onClick={() => ctl.arrange("forward")}>Forward</button>
            <button onClick={() => ctl.arrange("backward")}>Back</button>
            <button onClick={() => ctl.arrange("back")}>To back</button>
          </div>
          <div className="btn-row">
            <button onClick={() => ctl.flip("x")}>Flip ↔</button>
            <button onClick={() => ctl.flip("y")}>Flip ↕</button>
            {o instanceof Group && !(o instanceof ActiveSelection) && <button onClick={() => ctl.ungroup()}>Ungroup</button>}
          </div>
          <Slider label="Rotate" min={-180} max={180} value={o.angle > 180 ? o.angle - 360 : o.angle} onChange={(v) => {
            o.rotate(v);
            ctl.setProps({}, o);
          }} suffix="°" />
        </section>
      )}

      <section className="danger-zone">
        <div className="btn-row">
          <button onClick={() => ctl.duplicate()}>Duplicate</button>
          <button className="danger" onClick={() => ctl.deleteSelected()}>
            Delete
          </button>
        </div>
      </section>
    </div>
  );
}

function ShadowProps({ ctl, o }: { ctl: EditorController; o: FabricObject }) {
  const sh = o.shadow instanceof Shadow ? o.shadow : null;
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={!!sh} onChange={(e) => ctl.setShadow(e.target.checked)} /> Shadow
      </label>
      {sh && (
        <>
          <Slider label="Blur" min={0} max={80} value={sh.blur} onChange={(v) => ctl.setShadow(true, sh.color, v, sh.offsetX)} />
          <Slider label="Offset" min={-60} max={60} value={sh.offsetX} onChange={(v) => ctl.setShadow(true, sh.color, sh.blur, v)} />
        </>
      )}
    </>
  );
}

function TextProps({ ctl }: { ctl: EditorController }) {
  const t = ctl.active;
  if (!isText(t)) return null;
  const info = fontByFamily(t.fontFamily);
  const weights = info?.weights ?? [400, 700];
  const canItalic = info ? info.styles.includes("italic") : true;
  const curve = Number((t as any).curve) || 0;
  return (
    <section>
      <h4>Text</h4>
      <FontPicker value={t.fontFamily} onPick={(f) => ctl.setFont(t, f.family, weights.includes(Number(t.fontWeight)) ? Number(t.fontWeight) : f.weights.includes(400) ? 400 : f.weights[0], "normal")} />
      <div className="row">
        <select value={String(t.fontWeight)} onChange={(e) => ctl.setFont(t, t.fontFamily, +e.target.value)}>
          {weights.map((w) => (
            <option key={w} value={w}>
              {WEIGHT_NAMES[w] ?? w}
            </option>
          ))}
        </select>
        <button className={t.fontStyle === "italic" ? "seg on" : "seg"} disabled={!canItalic} onClick={() => ctl.setFont(t, t.fontFamily, undefined, t.fontStyle === "italic" ? "normal" : "italic")}>
          <em>I</em>
        </button>
        <button
          className="seg"
          title="Upper case"
          onClick={() => {
            ctl.setProps({ text: t.text === t.text.toUpperCase() ? t.text.toLowerCase() : t.text.toUpperCase() }, t, false);
          }}
        >
          Aa
        </button>
      </div>
      <Slider label="Size" min={8} max={600} value={t.fontSize} onChange={(v) => ctl.setProps({ fontSize: v }, t)} />
      <Slider label="Spacing" min={-200} max={1500} step={10} value={t.charSpacing} onChange={(v) => ctl.setProps({ charSpacing: v }, t)} />
      <Slider label="Line height" min={0.6} max={3} step={0.05} value={t.lineHeight} onChange={(v) => ctl.setProps({ lineHeight: v }, t)} />
      <div className="row">
        {(["left", "center", "right"] as const).map((a) => (
          <button key={a} className={t.textAlign === a ? "seg on" : "seg"} disabled={!!curve} onClick={() => ctl.setProps({ textAlign: a }, t, false)}>
            {a === "left" ? "Left" : a === "center" ? "Centre" : "Right"}
          </button>
        ))}
      </div>
      <Slider label="Curve" min={-100} max={100} value={curve} onChange={(v) => ctl.setProps({ curve: v }, t)} />
      {curve !== 0 && <p className="muted small">Curved text works best on one line.</p>}
      <button className="link" onClick={() => ensureFont(t.fontFamily, t.fontWeight as any, t.fontStyle).then(() => ctl.setProps({}, t, false))}>
        Font looks wrong? Reload it
      </button>
    </section>
  );
}

const WEIGHT_NAMES: Record<number, string> = {
  100: "Thin",
  200: "Extra light",
  300: "Light",
  400: "Regular",
  500: "Medium",
  600: "Semi bold",
  700: "Bold",
  800: "Extra bold",
  900: "Black",
};
