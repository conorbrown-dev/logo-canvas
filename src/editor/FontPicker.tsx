import { useEffect, useMemo, useRef, useState } from "react";
import { QUICK_FONTS, ensureFont, loadCatalogue, type FontInfo } from "../lib/fonts";

const CATEGORIES = ["all", "sans-serif", "serif", "display", "handwriting", "monospace"];

export function FontPicker({ value, onPick }: { value: string; onPick: (f: FontInfo) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [catalogue, setCatalogue] = useState<FontInfo[] | null>(null);
  const [error, setError] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    QUICK_FONTS.forEach((f) => ensureFont(f.family, 400));
    loadCatalogue()
      .then(setCatalogue)
      .catch(() => setError("The full font list isn't loading, so only the favourites show."));
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const matches = useMemo(() => {
    const qy = query.trim().toLowerCase();
    const ok = (f: FontInfo) => (category === "all" || f.category === category) && (!qy || f.family.toLowerCase().includes(qy));
    const quick = QUICK_FONTS.filter(ok);
    const quickIds = new Set(quick.map((f) => f.id));
    const rest = (catalogue ?? []).filter((f) => !quickIds.has(f.id) && ok(f)).slice(0, 250);
    return { quick, rest };
  }, [query, category, catalogue]);

  const pick = (f: FontInfo) => {
    onPick(f);
    setOpen(false);
  };

  return (
    <div className="font-picker" ref={box}>
      <button className="font-current" style={{ fontFamily: `'${value}'` }} onClick={() => setOpen(!open)}>
        {value}
        <span className="caret">▾</span>
      </button>
      {open && (
        <div className="font-pop">
          <input autoFocus placeholder="Search 1,500+ free fonts" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="chips">
            {CATEGORIES.map((c) => (
              <button key={c} className={c === category ? "chip on" : "chip"} onClick={() => setCategory(c)}>
                {c === "all" ? "All" : c.replace("-", " ")}
              </button>
            ))}
          </div>
          <div className="font-list">
            {matches.quick.length > 0 && <div className="list-head">Favourites for logos</div>}
            {matches.quick.map((f) => (
              <button key={f.id} className={f.family === value ? "font-item on" : "font-item"} style={{ fontFamily: `'${f.family}'` }} onClick={() => pick(f)}>
                {f.family}
              </button>
            ))}
            {matches.rest.length > 0 && <div className="list-head">More fonts</div>}
            {matches.rest.map((f) => (
              <button key={f.id} className={f.family === value ? "font-item on" : "font-item"} onClick={() => pick(f)}>
                {f.family} <span className="muted small">{f.category}</span>
              </button>
            ))}
            {!catalogue && !error && <div className="muted small pad">Loading the full list…</div>}
            {error && <div className="muted small pad">{error}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
