import { useState } from "react";
import { buildExports, download, type ExportOptions } from "../lib/export";
import type { EditorController } from "./controller";

const SIZES = [256, 512, 1024, 2048];
const PREFS_KEY = "export-prefs-v1";

function loadPrefs(): ExportOptions & { custom: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
    if (saved) return saved;
  } catch {
    /* ignore */
  }
  return { outlinedSvg: true, editableSvg: false, pngWidths: [1024], transparent: true, trim: true, paddingPct: 4, custom: "" };
}

export function ExportDialog({ ctl, name, onClose }: { ctl: EditorController; name: string; onClose: () => void }) {
  const [o, setO] = useState(loadPrefs);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState("");

  const custom = parseInt(o.custom, 10);
  const widths = [...o.pngWidths, ...(custom >= 16 && custom <= 8192 && !o.pngWidths.includes(custom) ? [custom] : [])];
  const count = Number(o.outlinedSvg) + Number(o.editableSvg) + widths.length;
  const hasBg = !!ctl.canvas.backgroundColor;

  async function go() {
    setBusy(true);
    setError("");
    setNotes([]);
    localStorage.setItem(PREFS_KEY, JSON.stringify(o));
    try {
      ctl.canvas.discardActiveObject();
      ctl.canvas.requestRenderAll();
      const { files, warnings } = await buildExports(name, ctl.toJSON(), ctl.width, ctl.height, { ...o, pngWidths: widths });
      download(files, name);
      setNotes(warnings);
      if (!warnings.length) onClose();
    } catch (e) {
      setError((e as Error).message || "Export failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <h3>Export</h3>
        <section>
          <h4>Vector</h4>
          <label className="check">
            <input type="checkbox" checked={o.outlinedSvg} onChange={(e) => setO({ ...o, outlinedSvg: e.target.checked })} />
            <span>
              <strong>SVG, text as shapes</strong>
              <span className="muted small block">The master file. Looks right everywhere and scales to any size.</span>
            </span>
          </label>
          <label className="check">
            <input type="checkbox" checked={o.editableSvg} onChange={(e) => setO({ ...o, editableSvg: e.target.checked })} />
            <span>
              <strong>SVG, editable text</strong>
              <span className="muted small block">Keeps live text for other editors; fonts load from the web.</span>
            </span>
          </label>
        </section>
        <section>
          <h4>PNG width</h4>
          <div className="row wrap">
            {SIZES.map((s) => (
              <label key={s} className="check">
                <input
                  type="checkbox"
                  checked={o.pngWidths.includes(s)}
                  onChange={(e) => setO({ ...o, pngWidths: e.target.checked ? [...o.pngWidths, s].sort((a, b) => a - b) : o.pngWidths.filter((x) => x !== s) })}
                />
                {s}px
              </label>
            ))}
            <input className="narrow" placeholder="Other" value={o.custom} onChange={(e) => setO({ ...o, custom: e.target.value.replace(/\D/g, "") })} />
          </div>
        </section>
        <section>
          <h4>Options</h4>
          <label className="check">
            <input type="checkbox" checked={o.transparent} disabled={!hasBg} onChange={(e) => setO({ ...o, transparent: e.target.checked })} />
            Transparent background {!hasBg && <span className="muted small">(the artboard has none)</span>}
          </label>
          <label className="check">
            <input type="checkbox" checked={o.trim} onChange={(e) => setO({ ...o, trim: e.target.checked })} />
            Trim empty space around the logo
          </label>
          {o.trim && (
            <label className="slider">
              <span>Padding</span>
              <input type="range" min={0} max={30} value={o.paddingPct} onChange={(e) => setO({ ...o, paddingPct: +e.target.value })} />
              <span className="muted small">{o.paddingPct}%</span>
            </label>
          )}
        </section>
        {error && <div className="banner error">{error}</div>}
        {notes.length > 0 && (
          <div className="banner warn">
            Downloaded, with a note:
            <ul>
              {notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        )}
        <footer className="row end">
          <span className="muted small">{count > 1 ? `${count} files, downloaded as one zip` : count === 1 ? "1 file" : "Pick at least one format"}</span>
          <button onClick={onClose}>Close</button>
          <button className="primary" disabled={!count || busy} onClick={go}>
            {busy ? "Exporting…" : "Download"}
          </button>
        </footer>
      </div>
    </div>
  );
}
