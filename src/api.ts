// Thin client for the Worker's /api routes. Cloudflare Access sits in front of
// everything, so a lapsed sign-in shows up as a redirect or an HTML page.

export interface DesignSummary {
  id: string;
  name: string;
  width: number;
  height: number;
  thumbnail: string | null;
  version: number;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

/** A font a design uses, saved with it so it loads even if the catalogue is down. */
export interface FontRef {
  id: string;
  family: string;
  category?: string;
  weights?: number[];
  styles?: string[];
  subset?: string;
}

export interface Design extends DesignSummary {
  canvas: Record<string, unknown>;
  fonts: FontRef[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public body: any = null,
  ) {
    super(code);
  }
}

const MESSAGES: Record<string, string> = {
  too_large: "This design is too big to save (over about 1.9 MB). Try smaller uploaded pictures.",
  storage_full: "The design library is nearly full. Delete some old designs and try again.",
  signed_out: "Your sign-in has expired. Reload the page to sign in again.",
  not_found: "That design no longer exists.",
};

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return MESSAGES[e.code] ?? `Something went wrong (${e.code}).`;
  return e instanceof Error ? e.message : String(e);
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: init.body ? { "content-type": "application/json" } : undefined,
    });
  } catch {
    // A cross-origin redirect to the sign-in page fails as a network error.
    throw new ApiError(0, "signed_out");
  }
  const type = res.headers.get("content-type") || "";
  if (res.redirected || !type.includes("application/json")) throw new ApiError(res.status, "signed_out");
  const body = await res.json();
  if (!res.ok) throw new ApiError(res.status, body?.error || "error", body);
  return body as T;
}

export const api = {
  me: () => call<{ email: string }>("/api/me"),
  list: () => call<{ designs: DesignSummary[] }>("/api/designs").then((r) => r.designs),
  get: (id: string) => call<{ design: Design }>(`/api/designs/${id}`).then((r) => r.design),
  create: (d: { name: string; width: number; height: number; canvas?: unknown; fonts?: FontRef[]; thumbnail?: string | null }) =>
    call<{ id: string }>("/api/designs", { method: "POST", body: JSON.stringify(d) }).then((r) => r.id),
  update: (
    id: string,
    d: Partial<{ name: string; width: number; height: number; canvas: unknown; fonts: FontRef[]; thumbnail: string | null }> & {
      baseVersion?: number;
      force?: boolean;
    },
  ) => call<{ version: number; updated_at: string }>(`/api/designs/${id}`, { method: "PATCH", body: JSON.stringify(d) }),
  remove: (id: string) => call<{ ok: true }>(`/api/designs/${id}`, { method: "DELETE" }),
  duplicate: (id: string) => call<{ id: string }>(`/api/designs/${id}/duplicate`, { method: "POST" }).then((r) => r.id),
};
