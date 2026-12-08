// Icon search through the free Iconify API, limited to three open-licence sets.
export interface IconSet {
  prefix: string;
  name: string;
  licence: string;
  credit?: string; // needed in exports when the licence asks for attribution
}

export const ICON_SETS: IconSet[] = [
  { prefix: "lucide", name: "Lucide", licence: "ISC" },
  { prefix: "tabler", name: "Tabler", licence: "MIT" },
  {
    prefix: "game-icons",
    name: "Game Icons",
    licence: "CC BY 3.0",
    credit: "Icons by the Game-icons.net artists (https://game-icons.net), licensed CC BY 3.0.",
  },
];

const API = "https://api.iconify.design";

export async function searchIcons(query: string, prefixes: string[], limit = 96): Promise<string[]> {
  const url = `${API}/search?query=${encodeURIComponent(query)}&prefixes=${prefixes.join(",")}&limit=${limit}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("Icon search isn't responding right now.");
  const body = (await res.json()) as { icons?: string[] };
  return body.icons ?? [];
}

export function iconUrl(icon: string, color = "#111111"): string {
  const [prefix, name] = icon.split(":");
  return `${API}/${prefix}/${name}.svg?color=${encodeURIComponent(color)}`;
}

export async function fetchIconSvg(icon: string, color: string): Promise<string> {
  const res = await fetch(iconUrl(icon, color));
  if (!res.ok) throw new Error("Couldn't download that icon.");
  return res.text();
}

export function iconSet(icon: string): IconSet | undefined {
  return ICON_SETS.find((s) => icon.startsWith(s.prefix + ":"));
}
