import { useEffect, useState } from "react";
import { SHAPES } from "../lib/shapes";
import { ICON_SETS, fetchIconSvg, iconSet, iconUrl, searchIcons } from "../lib/icons";
import { DEFAULT_FONT } from "../lib/fonts";
import type { EditorController } from "./controller";

type Tab = "text" | "shapes" | "icons" | "upload" | "canvas";
const TABS: { key: Tab; label: string }[] = [
  { key: "text", label: "Text" },
  { key: "shapes", label: "Shapes" },
  { key: "icons", label: "Icons" },
  { key: "upload", label: "Upload" },
  { key: "canvas", label: "Canvas" },
];

const SUGGESTED = ["shield", "sword", "crown", "castle", "flag", "star", "mountain", "flame", "rocket", "gamepad"];
const MAX_IMAGE_SIDE = 1600;

async function downscale(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const s = Math.min(1, MAX_IMAGE_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    // JPEG for photos keeps saved designs small; PNG and WebP keep transparency.
    return file.type === "image/jpeg" ? c.toDataURL("image/jpeg", 0.88) : c.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function LeftPanel({ ctl, onError }: { ctl: EditorController; onError: (m: string) => void }) {
  const [tab, setTab] = useState<Tab>("text");
  return (
    <aside className="left">
      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.key} className={tab === t.key ? "tab on" : "tab"} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </nav>
      <div className="panel-body">
        {tab === "text" && <TextTab ctl={ctl} />}
        {tab === "shapes" && <ShapesTab ctl={ctl} />}
        {tab === "icons" && <IconsTab ctl={ctl} onError={onError} />}
        {tab === "upload" && <UploadTab ctl={ctl} onError={onError} />}
        {tab === "canvas" && <CanvasTab ctl={ctl} />}
      </div>
    </aside>
  );
}

function TextTab({ ctl }: { ctl: EditorController }) {
  return (
    <div className="stack">
      <button className="add-text heading" onClick={() => ctl.addText("heading", DEFAULT_FONT.family)}>
        Add a heading
      </button>
      <button className="add-text subheading" onClick={() => ctl.addText("subheading", DEFAULT_FONT.family)}>
        Add a subheading
      </button>
      <button className="add-text body" onClick={() => ctl.addText("body", DEFAULT_FONT.family)}>
        Add a little text
      </button>
      <p className="muted small">Double-click text on the canvas to type. Pick fonts, spacing and curve on the right.</p>
    </div>
  );
}

function ShapesTab({ ctl }: { ctl: EditorController }) {
  return (
    <div className="shape-grid">
      {SHAPES.map((s) => (
        <button key={s.key} className="shape-btn" title={s.label} onClick={() => ctl.add(s.make("#ff9138"))}>
          <ShapeIcon k={s.key} />
          <span className="small">{s.label}</span>
        </button>
      ))}
    </div>
  );
}

function ShapeIcon({ k }: { k: string }) {
  const p = { fill: "currentColor" };
  const icons: Record<string, React.ReactNode> = {
    square: <rect x="4" y="4" width="24" height="24" {...p} />,
    rounded: <rect x="4" y="4" width="24" height="24" rx="6" {...p} />,
    circle: <circle cx="16" cy="16" r="12" {...p} />,
    ellipse: <ellipse cx="16" cy="16" rx="14" ry="9" {...p} />,
    triangle: <path d="M16 4 29 28H3Z" {...p} />,
    diamond: <path d="M16 3 29 16 16 29 3 16Z" {...p} />,
    pentagon: <path d="M16 3 29 13 24 28H8L3 13Z" {...p} />,
    hexagon: <path d="M9 4h14l7 12-7 12H9L2 16Z" {...p} />,
    octagon: <path d="M11 3h10l8 8v10l-8 8H11l-8-8V11Z" {...p} />,
    star: <path d="m16 3 4 9 9 1-7 6 2 10-8-5-8 5 2-10-7-6 9-1Z" {...p} />,
    burst: <path d="m16 2 3 6 6-2-1 7 6 3-6 3 1 7-6-2-3 6-3-6-6 2 1-7-6-3 6-3-1-7 6 2Z" {...p} />,
    shield: <path d="M16 3 28 7v8c0 7-5 12-12 15C9 27 4 22 4 15V7Z" {...p} />,
    ring: <circle cx="16" cy="16" r="10" fill="none" stroke="currentColor" strokeWidth="4" />,
    frame: <rect x="5" y="5" width="22" height="22" rx="3" fill="none" stroke="currentColor" strokeWidth="3.5" />,
    line: <path d="M4 16h24" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />,
    banner: <path d="M2 10h28l-3 6 3 6H2l3-6Z" {...p} />,
  };
  return (
    <svg viewBox="0 0 32 32" width="34" height="34">
      {icons[k]}
    </svg>
  );
}

function IconsTab({ ctl, onError }: { ctl: EditorController; onError: (m: string) => void }) {
  const [query, setQuery] = useState("shield");
  const [sets, setSets] = useState(ICON_SETS.map((s) => s.prefix));
  const [results, setResults] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [color, setColor] = useState("#1f2937");

  async function run(qy = query) {
    if (!qy.trim() || !sets.length) return;
    setLoading(true);
    try {
      setResults(await searchIcons(qy.trim(), sets));
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sets.join()]);

  async function insert(icon: string) {
    try {
      const svg = await fetchIconSvg(icon, color);
      const set = iconSet(icon);
      await ctl.addSvg(svg, { iconName: icon.split(":")[1], iconCredit: set?.credit ?? "" });
    } catch (e) {
      onError((e as Error).message);
    }
  }

  return (
    <div className="stack">
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search icons" />
        <button type="submit">Search</button>
      </form>
      <div className="chips">
        {SUGGESTED.map((s) => (
          <button
            key={s}
            className="chip"
            onClick={() => {
              setQuery(s);
              run(s);
            }}
          >
            {s}
          </button>
        ))}
      </div>
      <div className="row wrap small">
        {ICON_SETS.map((s) => (
          <label key={s.prefix} className="check">
            <input
              type="checkbox"
              checked={sets.includes(s.prefix)}
              onChange={(e) => setSets(e.target.checked ? [...sets, s.prefix] : sets.filter((p) => p !== s.prefix))}
            />
            {s.name}
          </label>
        ))}
        <label className="check">
          Colour <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </label>
      </div>
      {loading && <p className="muted small">Searching…</p>}
      {!loading && results.length === 0 && <p className="muted small">No icons found. Try another word.</p>}
      <div className="icon-grid">
        {results.map((icon) => (
          <button key={icon} className="icon-btn" title={icon} onClick={() => insert(icon)}>
            <img src={iconUrl(icon, "#e3e3e3")} alt={icon} loading="lazy" />
          </button>
        ))}
      </div>
      <p className="muted small">Game Icons need a credit when published; exports add a CREDITS.txt for them.</p>
    </div>
  );
}

function UploadTab({ ctl, onError }: { ctl: EditorController; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function onFiles(files: FileList | null) {
    if (!files) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) {
        if (f.type === "image/svg+xml" || f.name.toLowerCase().endsWith(".svg")) {
          await ctl.addSvg(await f.text(), { name: f.name.replace(/\.svg$/i, "") }, Math.min(ctl.width, ctl.height) * 0.6);
        } else if (f.type.startsWith("image/")) {
          await ctl.addImage(await downscale(f));
        } else onError(`${f.name} isn't a picture this can use.`);
      }
    } catch (e) {
      onError((e as Error).message || "Couldn't add that file.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      <label className="drop">
        <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg" multiple hidden onChange={(e) => onFiles(e.target.files)} />
        <strong>{busy ? "Adding…" : "Choose pictures"}</strong>
        <span className="muted small">SVG stays sharp at any size. PNG, JPG and WebP are shrunk to 1600 px so designs save quickly.</span>
      </label>
    </div>
  );
}

function CanvasTab({ ctl }: { ctl: EditorController }) {
  const bg = (ctl.canvas.backgroundColor as string) || "";
  const [w, setW] = useState(ctl.width);
  const [h, setH] = useState(ctl.height);
  return (
    <div className="stack">
      <h4>Background</h4>
      <label className="check">
        <input type="checkbox" checked={!bg} onChange={(e) => ctl.setBackground(e.target.checked ? "" : "#ffffff")} />
        Transparent
      </label>
      {bg && <input type="color" value={bg} onChange={(e) => ctl.setBackground(e.target.value)} />}
      <h4>Size</h4>
      <div className="row">
        <input type="number" min={16} max={8000} value={w} onChange={(e) => setW(+e.target.value)} />×
        <input type="number" min={16} max={8000} value={h} onChange={(e) => setH(+e.target.value)} />
      </div>
      <button disabled={w === ctl.width && h === ctl.height} onClick={() => ctl.resizeArtboard(Math.max(16, Math.min(8000, w)), Math.max(16, Math.min(8000, h)))}>
        Resize artboard
      </button>
      <p className="muted small">Everything stays centred when the artboard changes size.</p>
      <h4>Snapping</h4>
      <label className="check">
        <input type="checkbox" checked={ctl.snapOn} onChange={(e) => ctl.setSnap(e.target.checked)} />
        Snap to guides
      </label>
      <p className="muted small">Elements snap to the centre, edges and thirds of the artboard and line up with each other. Hold Alt while dragging to place freely.</p>
    </div>
  );
}
