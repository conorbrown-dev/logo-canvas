import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { FabricObject, FabricText, Group } from "fabric";
import { ApiError, api, errorMessage, type Design, type FontRef } from "../api";
import { navigate } from "../App";
import { fontByFamily, registerFont } from "../lib/fonts";
import { EditorController } from "./controller";
import { LeftPanel } from "./LeftPanel";
import { Properties } from "./Properties";
import { Layers } from "./Layers";
import { ExportDialog } from "./ExportDialog";

type SaveState = "saved" | "unsaved" | "saving" | "error" | "conflict";
const ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3];

function usedFonts(ctl: EditorController): FontRef[] {
  const out = new Map<string, FontRef>();
  const visit = (objs: FabricObject[]) =>
    objs.forEach((o) => {
      if (o instanceof FabricText) {
        const f = fontByFamily(o.fontFamily);
        if (f) out.set(f.family, { ...f });
      }
      if (o instanceof Group) visit(o.getObjects());
    });
  visit(ctl.canvas.getObjects());
  return [...out.values()];
}

export function Editor({ id }: { id: string }) {
  const [design, setDesign] = useState<Design | null>(null);
  const [loadError, setLoadError] = useState("");
  const [ctl, setCtl] = useState<EditorController | null>(null);
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const [name, setName] = useState("");
  const [state, setState] = useState<SaveState>("saved");
  const [notice, setNotice] = useState("");
  const [rightTab, setRightTab] = useState<"edit" | "layers">("edit");
  const [exporting, setExporting] = useState(false);
  const [fitMode, setFitMode] = useState(true);

  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const version = useRef(0);
  const dirty = useRef(false);
  const nameDirty = useRef(false);
  const saving = useRef(false);
  const timer = useRef(0);
  const ctlRef = useRef<EditorController | null>(null);
  const nameRef = useRef("");
  nameRef.current = name;

  // Load the design.
  useEffect(() => {
    api
      .get(id)
      .then((d) => {
        d.fonts.forEach((f) =>
          registerFont({ category: "", weights: [400], styles: ["normal"], subset: "latin", ...f } as any),
        );
        version.current = d.version;
        setName(d.name);
        setDesign(d);
      })
      .catch((e) => setLoadError(errorMessage(e)));
  }, [id]);

  const save = useCallback(async (force = false) => {
    const c = ctlRef.current;
    if (!c) return;
    if (saving.current) {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => save(), 800);
      return;
    }
    if (!dirty.current && !nameDirty.current && !force) return;
    saving.current = true;
    setState("saving");
    const body: Parameters<typeof api.update>[1] = {
      canvas: c.toJSON(),
      fonts: usedFonts(c),
      width: c.width,
      height: c.height,
      thumbnail: c.thumbnail(),
      baseVersion: version.current,
      force,
    };
    if (nameDirty.current) body.name = nameRef.current;
    dirty.current = false;
    nameDirty.current = false;
    try {
      const r = await api.update(id, body);
      version.current = r.version;
      setState(dirty.current ? "unsaved" : "saved");
    } catch (e) {
      dirty.current = true;
      if (e instanceof ApiError && e.status === 409) setState("conflict");
      else {
        setState("error");
        setNotice(errorMessage(e));
      }
    } finally {
      saving.current = false;
    }
  }, [id]);

  const scheduleSave = useCallback(() => {
    dirty.current = true;
    setState((s) => (s === "conflict" ? s : "unsaved"));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => save(), 1500);
  }, [save]);

  // Build the canvas once the design is here.
  useEffect(() => {
    if (!design || !host.current) return;
    const el = document.createElement("canvas");
    host.current.appendChild(el);
    const c = new EditorController(el, design.width, design.height);
    let alive = true;
    c.load(design.canvas || {}).then(() => {
      if (!alive) return;
      c.resetHistory();
      const s = stage.current;
      if (s) c.fit(s.clientWidth, s.clientHeight);
      c.onChange = scheduleSave;
      ctlRef.current = c;
      setCtl(c);
    });
    const unsub = c.subscribe(rerender);
    return () => {
      alive = false;
      unsub();
      ctlRef.current = null;
      c.dispose();
      if (host.current) host.current.innerHTML = "";
    };
  }, [design, scheduleSave]);

  // Keep "fit" when the window changes size.
  useEffect(() => {
    if (!ctl || !fitMode) return;
    const on = () => stage.current && ctl.fit(stage.current.clientWidth, stage.current.clientHeight);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, [ctl, fitMode]);

  // Keyboard shortcuts, unless typing in a field.
  useEffect(() => {
    if (!ctl) return;
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]") && !t.closest(".canvas-host")) return;
      if (exporting) return;
      if (ctl.handleKey(e)) e.preventDefault();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [ctl, exporting]);

  // Warn before leaving with unsaved work.
  useEffect(() => {
    const on = (e: BeforeUnloadEvent) => {
      if (dirty.current || nameDirty.current || saving.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", on);
    return () => window.removeEventListener("beforeunload", on);
  }, []);

  async function goHome() {
    window.clearTimeout(timer.current);
    if (dirty.current || nameDirty.current) await save();
    navigate("#/");
  }

  function showError(m: string) {
    setNotice(m);
    window.setTimeout(() => setNotice((cur) => (cur === m ? "" : cur)), 6000);
  }

  if (loadError)
    return (
      <div className="home">
        <div className="banner error">{loadError}</div>
        <a href="#/">Back to designs</a>
      </div>
    );

  const zoomPct = ctl ? Math.round(ctl.zoom * 100) : 100;

  return (
    <div className="editor">
      <header className="topbar">
        <button className="ghost" onClick={goHome}>
          ← Designs
        </button>
        <input
          className="name-input"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            nameDirty.current = true;
            scheduleSave();
          }}
        />
        <span className={`save-state ${state}`}>
          {state === "saved" && "Saved"}
          {state === "unsaved" && "Unsaved changes"}
          {state === "saving" && "Saving…"}
          {state === "error" && (
            <button className="link" onClick={() => save()}>
              Not saved. Retry
            </button>
          )}
          {state === "conflict" && "Changed elsewhere"}
        </span>
        <div className="spacer" />
        <button className="ghost" disabled={!ctl?.canUndo} onClick={() => ctl?.undo()} title="Undo (Ctrl+Z)">
          ↶ Undo
        </button>
        <button className="ghost" disabled={!ctl?.canRedo} onClick={() => ctl?.redo()} title="Redo (Ctrl+Shift+Z)">
          ↷ Redo
        </button>
        <select
          value={fitMode ? "fit" : String(ctl?.zoom ?? 1)}
          onChange={(e) => {
            if (!ctl) return;
            if (e.target.value === "fit") {
              setFitMode(true);
              if (stage.current) ctl.fit(stage.current.clientWidth, stage.current.clientHeight);
            } else {
              setFitMode(false);
              ctl.setZoom(+e.target.value);
            }
          }}
        >
          <option value="fit">Fit ({zoomPct}%)</option>
          {ZOOMS.map((z) => (
            <option key={z} value={z}>
              {z * 100}%
            </option>
          ))}
          {!fitMode && ctl && !ZOOMS.includes(ctl.zoom) && <option value={ctl.zoom}>{zoomPct}%</option>}
        </select>
        <button className="primary" disabled={!ctl} onClick={() => setExporting(true)}>
          Export
        </button>
      </header>

      {state === "conflict" && (
        <div className="banner warn flat">
          Someone else saved this design while you had it open.
          <button onClick={() => location.reload()}>Load their version</button>
          <button onClick={() => save(true)}>Keep mine</button>
        </div>
      )}
      {notice && <div className="banner error flat" onClick={() => setNotice("")}>{notice}</div>}

      <div className="workspace">
        {ctl ? <LeftPanel ctl={ctl} onError={showError} /> : <aside className="left" />}
        <main className="stage" ref={stage} onMouseDown={(e) => {
          if (e.target === e.currentTarget && ctl) {
            ctl.canvas.discardActiveObject();
            ctl.canvas.requestRenderAll();
            ctl.emit();
          }
        }}>
          {!ctl && <p className="muted loading">Opening…</p>}
          <div
            className="artboard checker"
            style={ctl ? { width: Math.round(ctl.width * ctl.zoom), height: Math.round(ctl.height * ctl.zoom) } : { visibility: "hidden" }}
          >
            <div className="canvas-host" ref={host} />
          </div>
          {ctl && (
            <div className="artboard-size muted small">
              {ctl.width} × {ctl.height}
            </div>
          )}
        </main>
        <aside className="right">
          <nav className="tabs">
            <button className={rightTab === "edit" ? "tab on" : "tab"} onClick={() => setRightTab("edit")}>
              Edit
            </button>
            <button className={rightTab === "layers" ? "tab on" : "tab"} onClick={() => setRightTab("layers")}>
              Layers
            </button>
          </nav>
          <div className="panel-body">{ctl && (rightTab === "edit" ? <Properties ctl={ctl} /> : <Layers ctl={ctl} />)}</div>
        </aside>
      </div>

      {exporting && ctl && <ExportDialog ctl={ctl} name={name} onClose={() => setExporting(false)} />}
    </div>
  );
}
