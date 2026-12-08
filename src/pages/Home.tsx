import { useEffect, useState } from "react";
import { api, errorMessage, type DesignSummary } from "../api";
import { navigate } from "../App";

const PRESETS = [
  { label: "Square", w: 1024, h: 1024 },
  { label: "Wide", w: 1600, h: 800 },
  { label: "Tall", w: 800, h: 1200 },
  { label: "Banner", w: 1500, h: 500 },
  { label: "Social post", w: 1080, h: 1080 },
];

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

export function Home() {
  const [designs, setDesigns] = useState<DesignSummary[] | null>(null);
  const [error, setError] = useState("");
  const [me, setMe] = useState("");
  const [custom, setCustom] = useState({ w: 1024, h: 1024 });
  const [busy, setBusy] = useState(false);

  const load = () =>
    api
      .list()
      .then(setDesigns)
      .catch((e) => setError(errorMessage(e)));

  useEffect(() => {
    load();
    api.me().then((r) => setMe(r.email)).catch(() => {});
  }, []);

  async function create(w: number, h: number, label: string) {
    setBusy(true);
    try {
      const id = await api.create({ name: `Untitled ${label.toLowerCase()} logo`, width: w, height: h });
      navigate(`#/d/${id}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  async function rename(d: DesignSummary) {
    const name = prompt("Rename design", d.name);
    if (!name || name === d.name) return;
    try {
      await api.update(d.id, { name });
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function duplicate(d: DesignSummary) {
    try {
      await api.duplicate(d.id);
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function remove(d: DesignSummary) {
    if (!confirm(`Delete "${d.name}"? This can't be undone.`)) return;
    try {
      await api.remove(d.id);
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="home">
      <header className="home-head">
        <h1>Logo Canvas</h1>
        {me && <span className="muted">Signed in as {me}</span>}
      </header>

      <section>
        <h2>New design</h2>
        <div className="preset-row">
          {PRESETS.map((p) => (
            <button key={p.label} className="preset" disabled={busy} onClick={() => create(p.w, p.h, p.label)}>
              <span className="preset-shape" style={{ aspectRatio: `${p.w} / ${p.h}` }} />
              <strong>{p.label}</strong>
              <span className="muted">
                {p.w} × {p.h}
              </span>
            </button>
          ))}
          <div className="preset custom">
            <strong>Custom</strong>
            <div className="row">
              <input type="number" min={16} max={8000} value={custom.w} onChange={(e) => setCustom({ ...custom, w: +e.target.value })} />
              ×
              <input type="number" min={16} max={8000} value={custom.h} onChange={(e) => setCustom({ ...custom, h: +e.target.value })} />
            </div>
            <button disabled={busy} onClick={() => create(custom.w, custom.h, "Custom")}>
              Create
            </button>
          </div>
        </div>
      </section>

      {error && <div className="banner error">{error}</div>}

      <section>
        <h2>Designs</h2>
        {designs === null && !error && <p className="muted">Loading…</p>}
        {designs?.length === 0 && <p className="muted">No designs yet. Pick a size above to start one.</p>}
        <div className="grid">
          {designs?.map((d) => (
            <div key={d.id} className="card">
              <a href={`#/d/${d.id}`} className="thumb checker">
                {d.thumbnail ? <img src={d.thumbnail} alt="" /> : <span className="muted">Empty</span>}
              </a>
              <div className="card-body">
                <a href={`#/d/${d.id}`} className="card-title">
                  {d.name}
                </a>
                <span className="muted small">
                  {d.width} × {d.height} · {ago(d.updated_at)} · {d.updated_by.split("@")[0]}
                </span>
                <div className="card-actions">
                  <button onClick={() => rename(d)}>Rename</button>
                  <button onClick={() => duplicate(d)}>Duplicate</button>
                  <button className="danger" onClick={() => remove(d)}>
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
