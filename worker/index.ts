import { verifyAccess, type AuthEnv } from "./auth";

interface Env extends AuthEnv {
  DB: D1Database;
  ASSETS: Fetcher;
}

// D1 refuses rows over 2 MB, so a design (with any pictures inside it) must stay under this.
const MAX_DESIGN_BYTES = 1_900_000;
const MAX_THUMB_BYTES = 200_000;
// Leave headroom under D1's 500 MB free limit.
const DB_SOFT_LIMIT_BYTES = 450 * 1024 * 1024;

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function readJson(request: Request, limit: number): Promise<any> {
  const raw = await request.text();
  if (raw.length > limit) throw new HttpError(413, "too_large");
  try {
    return JSON.parse(raw || "{}");
  } catch {
    throw new HttpError(400, "bad_json");
  }
}

function cleanName(name: unknown): string {
  const s = String(name ?? "").trim().slice(0, 120);
  return s || "Untitled logo";
}

function cleanSize(n: unknown, fallback: number): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return fallback;
  return Math.min(8000, Math.max(16, v));
}

function nowIso(): string {
  return new Date().toISOString();
}

async function dbTooBig(env: Env): Promise<boolean> {
  // D1 reports the database size with every result.
  const res = await env.DB.prepare("SELECT 1").run();
  const size = (res.meta as { size_after?: number }).size_after ?? 0;
  return size > DB_SOFT_LIMIT_BYTES;
}

const LIST_COLUMNS = "id, name, width, height, thumbnail, version, created_by, updated_by, created_at, updated_at";

async function handleApi(request: Request, env: Env, url: URL, me: string): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, "");
  const method = request.method;

  if (path === "/api/me" && method === "GET") return json({ email: me });

  if (path === "/api/designs" && method === "GET") {
    const rows = await env.DB.prepare(`SELECT ${LIST_COLUMNS} FROM designs ORDER BY updated_at DESC LIMIT 500`).all();
    return json({ designs: rows.results });
  }

  if (path === "/api/designs" && method === "POST") {
    if (await dbTooBig(env)) throw new HttpError(507, "storage_full");
    const body = await readJson(request, MAX_DESIGN_BYTES + MAX_THUMB_BYTES);
    const id = crypto.randomUUID();
    const t = nowIso();
    const canvas = body.canvas ? JSON.stringify(body.canvas) : "{}";
    const fonts = JSON.stringify(Array.isArray(body.fonts) ? body.fonts : []);
    if (canvas.length > MAX_DESIGN_BYTES) throw new HttpError(413, "too_large");
    const thumb = typeof body.thumbnail === "string" && body.thumbnail.length < MAX_THUMB_BYTES ? body.thumbnail : null;
    await env.DB.prepare(
      "INSERT INTO designs (id, name, width, height, canvas, fonts, thumbnail, version, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)",
    )
      .bind(id, cleanName(body.name), cleanSize(body.width, 1024), cleanSize(body.height, 1024), canvas, fonts, thumb, me, me, t, t)
      .run();
    return json({ id }, 201);
  }

  const m = path.match(/^\/api\/designs\/([0-9a-f-]{36})(\/duplicate)?$/);
  if (m) {
    const id = m[1];
    if (m[2] && method === "POST") {
      if (await dbTooBig(env)) throw new HttpError(507, "storage_full");
      const src = await env.DB.prepare("SELECT * FROM designs WHERE id = ?").bind(id).first<any>();
      if (!src) throw new HttpError(404, "not_found");
      const newId = crypto.randomUUID();
      const t = nowIso();
      await env.DB.prepare(
        "INSERT INTO designs (id, name, width, height, canvas, fonts, thumbnail, version, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)",
      )
        .bind(newId, cleanName(src.name + " copy"), src.width, src.height, src.canvas, src.fonts, src.thumbnail, me, me, t, t)
        .run();
      return json({ id: newId }, 201);
    }
    if (m[2]) throw new HttpError(405, "method_not_allowed");

    if (method === "GET") {
      const row = await env.DB.prepare("SELECT * FROM designs WHERE id = ?").bind(id).first<any>();
      if (!row) throw new HttpError(404, "not_found");
      return json({
        design: { ...row, canvas: JSON.parse(row.canvas || "{}"), fonts: JSON.parse(row.fonts || "[]") },
      });
    }

    if (method === "PATCH") {
      const body = await readJson(request, MAX_DESIGN_BYTES + MAX_THUMB_BYTES + 10_000);
      const row = await env.DB.prepare("SELECT version FROM designs WHERE id = ?").bind(id).first<{ version: number }>();
      if (!row) throw new HttpError(404, "not_found");
      // Someone else saved since this copy was opened: tell the app rather than overwrite.
      if (typeof body.baseVersion === "number" && body.baseVersion !== row.version && !body.force) {
        return json({ error: "conflict", version: row.version }, 409);
      }
      const sets: string[] = [];
      const args: unknown[] = [];
      if ("name" in body) {
        sets.push("name = ?");
        args.push(cleanName(body.name));
      }
      if ("width" in body) {
        sets.push("width = ?");
        args.push(cleanSize(body.width, 1024));
      }
      if ("height" in body) {
        sets.push("height = ?");
        args.push(cleanSize(body.height, 1024));
      }
      if ("canvas" in body) {
        const canvas = JSON.stringify(body.canvas ?? {});
        if (canvas.length > MAX_DESIGN_BYTES) throw new HttpError(413, "too_large");
        if (await dbTooBig(env)) throw new HttpError(507, "storage_full");
        sets.push("canvas = ?");
        args.push(canvas);
      }
      if ("fonts" in body) {
        sets.push("fonts = ?");
        args.push(JSON.stringify(Array.isArray(body.fonts) ? body.fonts : []));
      }
      if ("thumbnail" in body) {
        const thumb = typeof body.thumbnail === "string" && body.thumbnail.length < MAX_THUMB_BYTES ? body.thumbnail : null;
        sets.push("thumbnail = ?");
        args.push(thumb);
      }
      if (!sets.length) return json({ version: row.version });
      sets.push("version = version + 1", "updated_by = ?", "updated_at = ?");
      args.push(me, nowIso());
      const updated = await env.DB.prepare(`UPDATE designs SET ${sets.join(", ")} WHERE id = ? RETURNING version, updated_at`)
        .bind(...args, id)
        .first<{ version: number; updated_at: string }>();
      return json(updated);
    }

    if (method === "DELETE") {
      await env.DB.prepare("DELETE FROM designs WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }
  }

  throw new HttpError(404, "not_found");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      const me = await verifyAccess(request, env);
      if (!me) return json({ error: "unauthorized" }, 401);
      return await handleApi(request, env, url, me);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "server_error" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
