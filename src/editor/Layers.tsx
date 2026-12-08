import { useState } from "react";
import type { FabricObject } from "fabric";
import { objectLabel, type EditorController } from "./controller";

export function Layers({ ctl }: { ctl: EditorController }) {
  const objs = [...ctl.canvas.getObjects()].reverse(); // top of the stack first
  const selected = new Set(ctl.selectedObjects());
  const [renaming, setRenaming] = useState<FabricObject | null>(null);

  if (!objs.length) return <p className="muted small pad">Nothing on the canvas yet.</p>;

  return (
    <ul className="layers">
      {objs.map((o, i) => (
        <li key={i} className={selected.has(o) ? "layer on" : "layer"} onClick={(e) => {
          if (!o.visible) return;
          if (e.shiftKey) ctl.select([...ctl.selectedObjects().filter((x) => x !== o), ...(selected.has(o) ? [] : [o])]);
          else ctl.select(o);
        }}>
          <button className="mini" title={o.visible ? "Hide" : "Show"} onClick={(e) => {
            e.stopPropagation();
            ctl.toggleVisible(o);
          }}>
            {o.visible ? "👁" : "◌"}
          </button>
          {renaming === o ? (
            <input
              autoFocus
              className="layer-name-input"
              defaultValue={(o as any).name || ""}
              placeholder={objectLabel(o)}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              onBlur={(e) => {
                ctl.rename(o, e.target.value.trim());
                setRenaming(null);
              }}
            />
          ) : (
            <span className={o.visible ? "layer-name" : "layer-name muted"} onDoubleClick={() => setRenaming(o)} title="Double-click to rename">
              {objectLabel(o)}
            </span>
          )}
          <button className="mini" title={(o as any).locked ? "Unlock" : "Lock"} onClick={(e) => {
            e.stopPropagation();
            ctl.toggleLock(o);
          }}>
            {(o as any).locked ? "🔒" : "🔓"}
          </button>
          <button className="mini" title="Move up" disabled={i === 0} onClick={(e) => {
            e.stopPropagation();
            ctl.arrange("forward", o);
          }}>
            ↑
          </button>
          <button className="mini" title="Move down" disabled={i === objs.length - 1} onClick={(e) => {
            e.stopPropagation();
            ctl.arrange("backward", o);
          }}>
            ↓
          </button>
        </li>
      ))}
    </ul>
  );
}
