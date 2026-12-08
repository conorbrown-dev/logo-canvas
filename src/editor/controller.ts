// Owns the Fabric canvas: zoom, history, snapping guides, keyboard shortcuts,
// and the object operations the panels call. React re-renders on `subscribe`.
import {
  ActiveSelection,
  Canvas,
  FabricImage,
  FabricObject,
  FabricText,
  Gradient,
  Group,
  IText,
  Shadow,
  loadSVGFromString,
  util,
} from "fabric";
import { applyCurve } from "../lib/curve";
import { ensureFont } from "../lib/fonts";

// Extra fields saved with every object.
FabricObject.customProperties = ["name", "locked", "curve", "iconCredit", "iconName"];

// Calmer selection handles.
FabricObject.ownDefaults.transparentCorners = false;
FabricObject.ownDefaults.cornerColor = "#ffffff";
FabricObject.ownDefaults.cornerStrokeColor = "#ff9138";
FabricObject.ownDefaults.borderColor = "#ff9138";
FabricObject.ownDefaults.cornerStyle = "circle";
FabricObject.ownDefaults.cornerSize = 11;
FabricObject.ownDefaults.padding = 2;

const SNAP_PX = 7;
const HISTORY_MAX = 80;

type Guide = { axis: "x" | "y"; at: number; kind: "canvas" | "object"; label?: string };
type Line = { at: number; kind: "canvas" | "object"; label?: string; centreOnly?: boolean };

const SNAP_KEY = "logo-canvas:snap";

// Rotation clicks to multiples of 15° when it comes within 3° of one.
FabricObject.ownDefaults.snapAngle = 15;
FabricObject.ownDefaults.snapThreshold = 3;

export function isText(o: FabricObject | undefined | null): o is FabricText {
  return o instanceof FabricText;
}

export function objectLabel(o: FabricObject): string {
  const named = (o as any).name;
  if (named) return named;
  if (o instanceof FabricText) return `“${o.text.slice(0, 24)}”`;
  if ((o as any).iconName) return `Icon: ${(o as any).iconName}`;
  if (o instanceof FabricImage) return "Picture";
  if (o instanceof Group) return "Group";
  return o.type.charAt(0).toUpperCase() + o.type.slice(1);
}

function applyLock(o: FabricObject, locked: boolean) {
  o.set({
    locked,
    lockMovementX: locked,
    lockMovementY: locked,
    lockScalingX: locked,
    lockScalingY: locked,
    lockRotation: locked,
    hasControls: !locked,
  } as any);
}

export class EditorController {
  canvas: Canvas;
  width: number;
  height: number;
  zoom = 1;
  private history: string[] = [];
  private historyIndex = -1;
  private quiet = 0;
  private commitTimer = 0;
  private guides: Guide[] = [];
  snapOn = localStorage.getItem(SNAP_KEY) !== "off";
  private listeners = new Set<() => void>();
  private clipboard: FabricObject | null = null;
  onChange: () => void = () => {};

  constructor(el: HTMLCanvasElement, width: number, height: number) {
    this.width = width;
    this.height = height;
    this.canvas = new Canvas(el, {
      width,
      height,
      preserveObjectStacking: true,
      selectionColor: "rgba(255,145,56,0.1)",
      selectionBorderColor: "#ff9138",
      selectionLineWidth: 1,
      stopContextMenu: true,
      fireRightClick: false,
    });
    const c = this.canvas;
    const notify = () => this.emit();
    c.on("selection:created", notify);
    c.on("selection:updated", notify);
    c.on("selection:cleared", notify);
    c.on("object:modified", () => this.commit());
    c.on("object:moving", (e) => this.snapMove(e.target, e.e as MouseEvent));
    c.on("object:scaling", (e) => this.snapScale(e.target, (e as any).transform, e.e as MouseEvent));
    c.on("object:rotating", () => this.clearGuides());
    c.on("mouse:up", () => this.clearGuides());
    c.on("after:render", ({ ctx }) => this.drawGuides(ctx));
    c.on("text:changed", (e: any) => {
      const t = e.target as FabricText;
      if ((t as any).curve) applyCurve(t);
      this.commit(true);
    });
    c.on("text:editing:exited", () => this.emit());
  }

  // ---- change notification ----------------------------------------------
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit() {
    this.listeners.forEach((f) => f());
  }

  // ---- serialisation and history ----------------------------------------
  toJSON(): Record<string, any> {
    return this.canvas.toObject();
  }

  async load(json: Record<string, any>) {
    this.quiet++;
    try {
      await this.preloadFonts(json);
      await this.canvas.loadFromJSON(json);
      this.canvas.getObjects().forEach((o) => this.afterLoadObject(o));
      this.canvas.requestRenderAll();
    } finally {
      this.quiet--;
    }
  }

  private afterLoadObject(o: FabricObject) {
    if ((o as any).locked) applyLock(o, true);
    if (o instanceof Group) o.getObjects().forEach((c) => this.afterLoadObject(c));
  }

  async preloadFonts(json: any) {
    const jobs: Promise<void>[] = [];
    const visit = (objs: any[] | undefined) =>
      objs?.forEach((o) => {
        if (o.fontFamily) jobs.push(ensureFont(o.fontFamily, o.fontWeight, o.fontStyle));
        if (o.objects) visit(o.objects);
      });
    visit(json?.objects);
    await Promise.all(jobs);
  }

  /** Record a history step (debounced for sliders and typing) and tell the app. */
  commit(debounce = false) {
    if (this.quiet) return;
    window.clearTimeout(this.commitTimer);
    const run = () => {
      const snap = JSON.stringify(this.toJSON());
      if (snap === this.history[this.historyIndex]) return;
      this.history = this.history.slice(0, this.historyIndex + 1);
      this.history.push(snap);
      if (this.history.length > HISTORY_MAX) this.history.shift();
      this.historyIndex = this.history.length - 1;
      this.onChange();
      this.emit();
    };
    if (debounce) this.commitTimer = window.setTimeout(run, 350);
    else run();
  }

  resetHistory() {
    this.history = [JSON.stringify(this.toJSON())];
    this.historyIndex = 0;
  }

  get canUndo() {
    return this.historyIndex > 0;
  }
  get canRedo() {
    return this.historyIndex < this.history.length - 1;
  }

  private async restore(i: number) {
    this.historyIndex = i;
    this.canvas.discardActiveObject();
    await this.load(JSON.parse(this.history[i]));
    this.onChange();
    this.emit();
  }
  undo() {
    if (this.canUndo) return this.restore(this.historyIndex - 1);
  }
  redo() {
    if (this.canRedo) return this.restore(this.historyIndex + 1);
  }

  // ---- view -------------------------------------------------------------
  setZoom(z: number) {
    this.zoom = Math.max(0.05, Math.min(8, z));
    this.canvas.setDimensions({ width: Math.round(this.width * this.zoom), height: Math.round(this.height * this.zoom) });
    this.canvas.setZoom(this.zoom);
    this.emit();
  }

  fit(containerW: number, containerH: number) {
    const z = Math.min((containerW - 64) / this.width, (containerH - 64) / this.height);
    this.setZoom(Math.min(z, 2));
  }

  setBackground(color: string) {
    this.canvas.backgroundColor = color;
    this.canvas.requestRenderAll();
    this.commit(true);
  }

  resizeArtboard(w: number, h: number) {
    const dx = (w - this.width) / 2;
    const dy = (h - this.height) / 2;
    this.width = w;
    this.height = h;
    this.canvas.getObjects().forEach((o) => {
      o.set({ left: o.left + dx, top: o.top + dy });
      o.setCoords();
    });
    this.setZoom(this.zoom);
    this.commit();
  }

  // ---- selection helpers --------------------------------------------------
  get active(): FabricObject | undefined {
    return this.canvas.getActiveObject();
  }

  selectedObjects(): FabricObject[] {
    return this.canvas.getActiveObjects();
  }

  select(o: FabricObject | FabricObject[]) {
    const c = this.canvas;
    c.discardActiveObject();
    if (Array.isArray(o)) {
      if (o.length === 1) c.setActiveObject(o[0]);
      else if (o.length > 1) c.setActiveObject(new ActiveSelection(o, { canvas: c }));
    } else c.setActiveObject(o);
    c.requestRenderAll();
    this.emit();
  }

  /** Take objects out of a multi-selection so their coordinates are on the artboard. */
  private releaseSelection(): FabricObject[] {
    const objs = this.canvas.getActiveObjects();
    this.canvas.discardActiveObject();
    return objs;
  }

  // ---- adding things ------------------------------------------------------
  add(o: FabricObject, opts: { center?: boolean; fitTo?: number } = {}) {
    if (opts.fitTo) {
      const s = Math.min(opts.fitTo / o.width, opts.fitTo / o.height);
      if (s < 1 || opts.fitTo > Math.max(o.width, o.height)) o.scale(s);
    }
    // Fabric 7 positions objects by their centre; keep it that way everywhere.
    if (opts.center !== false) o.set({ originX: "center", originY: "center", left: this.width / 2, top: this.height / 2 });
    o.setCoords();
    this.canvas.add(o);
    this.select(o);
    this.commit();
  }

  async addText(kind: "heading" | "subheading" | "body", fontFamily: string) {
    const presets = {
      heading: { text: "Your Brand", fontSize: 140, fontWeight: 800 },
      subheading: { text: "Tagline goes here", fontSize: 64, fontWeight: 500 },
      body: { text: "A little bit of text", fontSize: 40, fontWeight: 400 },
    } as const;
    const p = presets[kind];
    await ensureFont(fontFamily, p.fontWeight, "normal");
    const t = new IText(p.text, {
      fontFamily,
      fontSize: p.fontSize,
      fontWeight: p.fontWeight,
      fill: "#1f2937",
      textAlign: "center",
    });
    (t as any).curve = 0;
    this.add(t);
  }

  async addSvg(svg: string, extra: Record<string, unknown> = {}, fitTo = 360) {
    const { objects, options } = await loadSVGFromString(svg);
    const parts = objects.filter((o): o is FabricObject => !!o);
    if (!parts.length) throw new Error("That SVG has nothing drawable in it.");
    const obj = parts.length === 1 ? parts[0] : util.groupSVGElements(parts, options);
    obj.set(extra as any);
    this.add(obj, { fitTo });
  }

  async addImage(dataUrl: string) {
    const img = await FabricImage.fromURL(dataUrl);
    this.add(img, { fitTo: Math.min(this.width, this.height) * 0.6 });
  }

  // ---- edits -------------------------------------------------------------
  /** Set props on every selected object (or a given one) and record history. */
  setProps(props: Record<string, any>, target?: FabricObject, debounce = true) {
    const objs = target ? [target] : this.selectedObjects();
    for (const o of objs) {
      o.set(props);
      if (isText(o)) {
        if ((o as any).curve || o.path) applyCurve(o);
        else o.initDimensions();
      }
      o.setCoords();
    }
    this.canvas.requestRenderAll();
    this.commit(debounce);
    this.emit();
  }

  /** Colour, applied to an icon's parts too; outline shapes get the stroke. */
  setColor(paint: string | Gradient<"linear">, which: "fill" | "stroke" = "fill") {
    const paintOne = (o: FabricObject) => {
      if (o instanceof Group && !(o instanceof ActiveSelection)) {
        o.getObjects().forEach((child) => {
          const hasFill = child.fill && child.fill !== "none" && child.fill !== "";
          const hasStroke = !!child.stroke && child.stroke !== "none";
          if (which === "fill" && (hasFill || !hasStroke)) child.set("fill", paint instanceof Gradient ? paint : paint);
          if (which === "fill" && hasStroke && !hasFill) child.set("stroke", paint);
          if (which === "stroke") child.set("stroke", paint);
        });
        o.set("dirty", true);
      } else o.set(which, paint);
    };
    this.selectedObjects().forEach(paintOne);
    this.canvas.requestRenderAll();
    this.commit(true);
    this.emit();
  }

  async setFont(t: FabricText, family: string, weight?: number, style?: string) {
    const w = weight ?? Number(t.fontWeight) ?? 400;
    const s = style ?? t.fontStyle ?? "normal";
    await ensureFont(family, w, s);
    this.setProps({ fontFamily: family, fontWeight: w, fontStyle: s }, t, false);
  }

  setShadow(on: boolean, color = "rgba(0,0,0,0.35)", blur = 20, offset = 8) {
    this.setProps({ shadow: on ? new Shadow({ color, blur, offsetX: offset, offsetY: offset }) : null });
  }

  deleteSelected() {
    const objs = this.releaseSelection();
    if (!objs.length) return;
    this.canvas.remove(...objs);
    this.commit();
    this.emit();
  }

  async duplicate() {
    const objs = this.releaseSelection();
    if (!objs.length) return;
    const clones = await Promise.all(objs.map((o) => o.clone()));
    clones.forEach((cl) => {
      cl.set({ left: cl.left + 24, top: cl.top + 24 });
      this.afterLoadObject(cl);
      this.canvas.add(cl);
    });
    this.select(clones);
    this.commit();
  }

  async copy() {
    const a = this.active;
    if (a) this.clipboard = await a.clone();
  }

  async paste() {
    if (!this.clipboard) return;
    const cl = await this.clipboard.clone();
    this.canvas.discardActiveObject();
    cl.set({ left: cl.left + 24, top: cl.top + 24 });
    this.clipboard.set({ left: cl.left, top: cl.top });
    if (cl instanceof ActiveSelection) {
      const objs = cl.removeAll();
      objs.forEach((o) => this.canvas.add(o));
      this.select(objs);
    } else {
      this.canvas.add(cl);
      this.select(cl);
    }
    this.commit();
  }

  group() {
    const objs = this.releaseSelection();
    if (objs.length < 2) {
      if (objs.length) this.select(objs);
      return;
    }
    const ordered = this.canvas.getObjects().filter((o) => objs.includes(o));
    const index = this.canvas.getObjects().indexOf(ordered[ordered.length - 1]);
    this.canvas.remove(...ordered);
    const g = new Group(ordered);
    this.canvas.insertAt(Math.max(0, index - ordered.length + 1), g);
    this.select(g);
    this.commit();
  }

  ungroup() {
    const g = this.active;
    if (!(g instanceof Group) || g instanceof ActiveSelection) return;
    const index = this.canvas.getObjects().indexOf(g);
    this.canvas.discardActiveObject();
    const items = g.removeAll();
    this.canvas.remove(g);
    this.canvas.insertAt(index, ...items);
    this.select(items);
    this.commit();
  }

  arrange(dir: "front" | "forward" | "backward" | "back", target?: FabricObject) {
    const objs = target ? [target] : this.selectedObjects();
    const c = this.canvas;
    for (const o of objs) {
      if (dir === "front") c.bringObjectToFront(o);
      if (dir === "forward") c.bringObjectForward(o);
      if (dir === "backward") c.sendObjectBackwards(o);
      if (dir === "back") c.sendObjectToBack(o);
    }
    c.requestRenderAll();
    this.commit();
    this.emit();
  }

  toggleVisible(o: FabricObject) {
    o.set("visible", !o.visible);
    if (!o.visible && this.selectedObjects().includes(o)) this.canvas.discardActiveObject();
    this.canvas.requestRenderAll();
    this.commit();
    this.emit();
  }

  toggleLock(o: FabricObject) {
    applyLock(o, !(o as any).locked);
    this.canvas.requestRenderAll();
    this.commit();
    this.emit();
  }

  rename(o: FabricObject, name: string) {
    o.set({ name } as any);
    this.commit();
    this.emit();
  }

  nudge(dx: number, dy: number) {
    const a = this.active;
    if (!a || (a as any).locked) return;
    a.set({ left: a.left + dx, top: a.top + dy });
    a.setCoords();
    this.canvas.requestRenderAll();
    this.commit(true);
  }

  /** Align to the artboard (one object) or to the selection's bounds (several). */
  align(how: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom") {
    const objs = this.releaseSelection();
    if (!objs.length) return;
    let box = { left: 0, top: 0, right: this.width, bottom: this.height };
    if (objs.length > 1) {
      const rects = objs.map((o) => o.getBoundingRect());
      box = {
        left: Math.min(...rects.map((r) => r.left)),
        top: Math.min(...rects.map((r) => r.top)),
        right: Math.max(...rects.map((r) => r.left + r.width)),
        bottom: Math.max(...rects.map((r) => r.top + r.height)),
      };
    }
    for (const o of objs) {
      if ((o as any).locked) continue;
      const r = o.getBoundingRect();
      let dx = 0,
        dy = 0;
      if (how === "left") dx = box.left - r.left;
      if (how === "right") dx = box.right - (r.left + r.width);
      if (how === "hcenter") dx = (box.left + box.right) / 2 - (r.left + r.width / 2);
      if (how === "top") dy = box.top - r.top;
      if (how === "bottom") dy = box.bottom - (r.top + r.height);
      if (how === "vcenter") dy = (box.top + box.bottom) / 2 - (r.top + r.height / 2);
      o.set({ left: o.left + dx, top: o.top + dy });
      o.setCoords();
    }
    this.select(objs);
    this.commit();
  }

  distribute(axis: "x" | "y") {
    const objs = this.releaseSelection();
    if (objs.length < 3) {
      this.select(objs);
      return;
    }
    const items = objs.map((o) => ({ o, r: o.getBoundingRect() }));
    const pos = (r: { left: number; top: number }) => (axis === "x" ? r.left : r.top);
    const size = (r: { width: number; height: number }) => (axis === "x" ? r.width : r.height);
    items.sort((a, b) => pos(a.r) - pos(b.r));
    const first = items[0].r;
    const last = items[items.length - 1].r;
    const total = items.reduce((s, it) => s + size(it.r), 0);
    const gap = (pos(last) + size(last) - pos(first) - total) / (items.length - 1);
    let cursor = pos(first);
    for (const { o, r } of items) {
      const d = cursor - pos(r);
      if (axis === "x") o.set({ left: o.left + d });
      else o.set({ top: o.top + d });
      o.setCoords();
      cursor += size(r) + gap;
    }
    this.select(objs);
    this.commit();
  }

  flip(axis: "x" | "y") {
    const a = this.active;
    if (!a) return;
    if (axis === "x") a.set("flipX", !a.flipX);
    else a.set("flipY", !a.flipY);
    this.canvas.requestRenderAll();
    this.commit();
  }

  // ---- snapping -----------------------------------------------------------
  // While an element is dragged or resized, its edges and centre snap to the
  // artboard's edges, centre lines and thirds, and to the edges and centres of
  // the other elements. Every line it lines up with is drawn as a guide.
  // Hold Alt to move freely; the Canvas tab turns snapping off for good.
  setSnap(on: boolean) {
    this.snapOn = on;
    localStorage.setItem(SNAP_KEY, on ? "on" : "off");
    this.emit();
  }

  private clearGuides() {
    if (!this.guides.length) return;
    this.guides = [];
    this.canvas.requestRenderAll();
  }

  private snapLines(target: FabricObject): { xs: Line[]; ys: Line[] } {
    const { width: w, height: h } = this;
    const xs: Line[] = [
      { at: 0, kind: "canvas" },
      { at: w / 2, kind: "canvas", label: "Centre" },
      { at: w, kind: "canvas" },
      { at: w / 3, kind: "canvas", centreOnly: true },
      { at: (2 * w) / 3, kind: "canvas", centreOnly: true },
    ];
    const ys: Line[] = [
      { at: 0, kind: "canvas" },
      { at: h / 2, kind: "canvas", label: "Middle" },
      { at: h, kind: "canvas" },
      { at: h / 3, kind: "canvas", centreOnly: true },
      { at: (2 * h) / 3, kind: "canvas", centreOnly: true },
    ];
    const moving = new Set<FabricObject>([target, ...this.canvas.getActiveObjects()]);
    for (const o of this.canvas.getObjects()) {
      if (moving.has(o) || !o.visible) continue;
      const b = o.getBoundingRect();
      xs.push({ at: b.left, kind: "object" }, { at: b.left + b.width / 2, kind: "object" }, { at: b.left + b.width, kind: "object" });
      ys.push({ at: b.top, kind: "object" }, { at: b.top + b.height / 2, kind: "object" }, { at: b.top + b.height, kind: "object" });
    }
    return { xs, ys };
  }

  // Nearest line to any of the given edges; edges[centreIdx] is the centre.
  private nearest(edges: number[], lines: Line[], centreIdx: number) {
    const tol = SNAP_PX / this.zoom;
    let hit: { d: number; edge: number } | null = null;
    edges.forEach((e, i) => {
      for (const l of lines) {
        if (l.centreOnly && i !== centreIdx) continue;
        const d = l.at - e;
        if (Math.abs(d) <= tol && (!hit || Math.abs(d) < Math.abs(hit.d) - 0.01 || (Math.abs(d - hit.d) < 0.01 && l.kind === "canvas"))) hit = { d, edge: i };
      }
    });
    return hit as { d: number; edge: number } | null;
  }

  // After snapping, every line an edge now sits on becomes a guide.
  private collectGuides(axis: "x" | "y", edges: number[], lines: Line[], centreIdx: number) {
    const seen = new Set<number>();
    edges.forEach((e, i) => {
      for (const l of lines) {
        if (l.centreOnly && i !== centreIdx) continue;
        if (Math.abs(l.at - e) > 0.5) continue;
        const key = Math.round(l.at * 2);
        if (seen.has(key)) continue;
        seen.add(key);
        this.guides.push({ axis, at: l.at, kind: l.kind, label: l.label });
      }
    });
  }

  private snapMove(target: FabricObject | undefined, ev?: MouseEvent) {
    this.guides = [];
    if (!target || !this.snapOn || ev?.altKey) return;
    const { xs, ys } = this.snapLines(target);
    let r = target.getBoundingRect();
    const hx = this.nearest([r.left, r.left + r.width / 2, r.left + r.width], xs, 1);
    const hy = this.nearest([r.top, r.top + r.height / 2, r.top + r.height], ys, 1);
    if (hx) target.set({ left: target.left + hx.d });
    if (hy) target.set({ top: target.top + hy.d });
    target.setCoords();
    r = target.getBoundingRect();
    this.collectGuides("x", [r.left, r.left + r.width / 2, r.left + r.width], xs, 1);
    this.collectGuides("y", [r.top, r.top + r.height / 2, r.top + r.height], ys, 1);
  }

  // Resizing: the edges being dragged snap to the same lines, keeping the
  // opposite corner or side where it is. Skipped for rotated elements.
  private snapScale(target: FabricObject | undefined, transform: any, ev?: MouseEvent) {
    this.guides = [];
    if (!target || !transform || !this.snapOn || ev?.altKey) return;
    if (Math.round(target.angle) % 360 !== 0) return;
    const corner: string = transform.corner || "";
    const movesX = corner.includes("l") ? "left" : corner.includes("r") ? "right" : null;
    const movesY = corner.includes("t") ? "top" : corner.includes("b") ? "bottom" : null;
    if (!movesX && !movesY) return;
    const { xs, ys } = this.snapLines(target);
    const r = target.getBoundingRect();
    const edgeX = movesX === "left" ? r.left : r.left + r.width;
    const edgeY = movesY === "top" ? r.top : r.top + r.height;
    const hx = movesX ? this.nearest([edgeX], xs, -1) : null;
    const hy = movesY ? this.nearest([edgeY], ys, -1) : null;
    if (!hx && !hy) return;
    // Factor that moves each dragged edge onto its line.
    const fx = hx ? (r.width + (movesX === "left" ? -hx.d : hx.d)) / r.width : null;
    const fy = hy ? (r.height + (movesY === "top" ? -hy.d : hy.d)) / r.height : null;
    const anchor = target.translateToOriginPoint(target.getCenterPoint(), transform.originX, transform.originY);
    const uniform = movesX && movesY && !target.lockScalingFlip && corner.length === 2;
    if (uniform && !(ev?.shiftKey)) {
      // Corner drag keeps the proportions: use whichever edge is closest.
      const f = fx !== null && (fy === null || Math.abs(hx!.d) <= Math.abs(hy!.d)) ? fx : fy!;
      if (!(f > 0)) return;
      target.set({ scaleX: target.scaleX * f, scaleY: target.scaleY * f });
    } else {
      if (fx !== null && fx > 0) target.set({ scaleX: target.scaleX * fx });
      if (fy !== null && fy > 0) target.set({ scaleY: target.scaleY * fy });
    }
    target.setPositionByOrigin(anchor, transform.originX, transform.originY);
    target.setCoords();
    const b = target.getBoundingRect();
    if (movesX) this.collectGuides("x", [movesX === "left" ? b.left : b.left + b.width], xs, -1);
    if (movesY) this.collectGuides("y", [movesY === "top" ? b.top : b.top + b.height], ys, -1);
  }

  private drawGuides(ctx: CanvasRenderingContext2D) {
    if (!this.guides.length) return;
    const z = this.zoom;
    const retina = (this.canvas as any).getRetinaScaling?.() ?? 1;
    ctx.save();
    ctx.setTransform(retina, 0, 0, retina, 0, 0);
    ctx.lineWidth = 1;
    ctx.font = "600 11px Inter, system-ui, sans-serif";
    for (const g of this.guides) {
      const canvasLine = g.kind === "canvas";
      ctx.strokeStyle = canvasLine ? "#ff9138" : "#ff3d9a";
      ctx.setLineDash(canvasLine ? [] : [5, 4]);
      const p = Math.round(g.at * z) + 0.5;
      ctx.beginPath();
      if (g.axis === "x") {
        ctx.moveTo(p, 0);
        ctx.lineTo(p, this.height * z);
      } else {
        ctx.moveTo(0, p);
        ctx.lineTo(this.width * z, p);
      }
      ctx.stroke();
      if (g.label) {
        const tw = ctx.measureText(g.label).width + 10;
        const [x, y] = g.axis === "x" ? [p - tw / 2, 6] : [6, p - 9];
        ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath();
        ctx.roundRect?.(x, y, tw, 18, 4);
        ctx.fill();
        ctx.fillStyle = "#121212";
        ctx.fillText(g.label, x + 5, y + 13);
      }
    }
    ctx.restore();
  }

  // ---- keyboard -----------------------------------------------------------
  handleKey(e: KeyboardEvent): boolean {
    const a = this.active as any;
    if (a?.isEditing) return false; // typing into a text box
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    const step = e.shiftKey ? 10 : 1;
    if (mod && k === "z" && !e.shiftKey) return this.undo(), true;
    if (mod && (k === "y" || (k === "z" && e.shiftKey))) return this.redo(), true;
    if (mod && k === "d") return this.duplicate(), true;
    if (mod && k === "c") return this.copy(), true;
    if (mod && k === "v") return this.paste(), true;
    if (mod && k === "g" && !e.shiftKey) return this.group(), true;
    if (mod && k === "g" && e.shiftKey) return this.ungroup(), true;
    if (mod && k === "a") {
      this.select(this.canvas.getObjects().filter((o) => o.visible && !(o as any).locked));
      return true;
    }
    if (k === "delete" || k === "backspace") return this.deleteSelected(), true;
    if (k === "escape") {
      this.canvas.discardActiveObject();
      this.canvas.requestRenderAll();
      this.emit();
      return true;
    }
    if (k === "arrowleft") return this.nudge(-step, 0), true;
    if (k === "arrowright") return this.nudge(step, 0), true;
    if (k === "arrowup") return this.nudge(0, -step), true;
    if (k === "arrowdown") return this.nudge(0, step), true;
    return false;
  }

  /** A small preview for the designs list. */
  thumbnail(maxSide = 240): string {
    const s = maxSide / Math.max(this.width, this.height);
    const active = this.canvas.getActiveObject();
    const url = this.canvas.toDataURL({ format: "png", multiplier: s / this.zoom, enableRetinaScaling: false });
    if (active) this.canvas.requestRenderAll();
    return url;
  }

  dispose() {
    window.clearTimeout(this.commitTimer);
    this.canvas.dispose();
  }
}

export function linearGradient(from: string, to: string, angleDeg: number) {
  const a = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(a) / 2;
  const dy = Math.sin(a) / 2;
  return new Gradient<"linear">({
    type: "linear",
    gradientUnits: "percentage",
    coords: { x1: 0.5 - dx, y1: 0.5 - dy, x2: 0.5 + dx, y2: 0.5 + dy },
    colorStops: [
      { offset: 0, color: from },
      { offset: 1, color: to },
    ],
  });
}

/** Read a gradient back into the two colours and angle the panel edits. */
export function readGradient(g: unknown): { from: string; to: string; angle: number } | null {
  if (!(g instanceof Gradient) || g.type !== "linear") return null;
  const stops = g.colorStops;
  const c = g.coords as any;
  const angle = Math.round((Math.atan2(c.y2 - c.y1, c.x2 - c.x1) * 180) / Math.PI);
  return { from: stops[0]?.color ?? "#000000", to: stops[stops.length - 1]?.color ?? "#ffffff", angle };
}

