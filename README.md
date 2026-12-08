# Logo Canvas

A small, family-only design tool for making product logos, hosted free on
Cloudflare at **logos.orangecastle.net**.

- **Editor:** text with 1,500+ free Google fonts, curved text, shapes, icon
  search (Lucide, Tabler, Game Icons), picture upload, gradients, outlines,
  shadows, layers, grouping, alignment with snapping guides, undo and redo.
- **Exports:** SVG with text turned into shapes (the master file), SVG with
  editable text, and PNG at any width, with transparent background and
  trimmed edges. Several files download as one zip. Game Icons add a
  `CREDITS.txt`, because their licence asks for a credit.
- **Saving:** designs save automatically and are shared by everyone in the
  family. If two people edit the same design at once, the second save asks
  which version to keep rather than overwriting.

## How it fits together

| Piece | What it is |
| --- | --- |
| `src/` | React + TypeScript app using [Fabric.js](https://fabricjs.com) for the canvas |
| `worker/` | Cloudflare Worker: serves the app and the `/api/designs` routes |
| D1 database `logos` | Saved designs (see `schema.sql`) |
| Cloudflare Access app "Logo canvas" | Sign-in; only listed family emails get in |

Fonts come from [Fontsource](https://fontsource.org) and icons from the
[Iconify API](https://iconify.design), both free and loaded in the browser.

## Who can sign in

Two lists must agree, as a double check:

1. The **Family** policy on the Access app in the Cloudflare dashboard
   (Zero Trust → Access → Applications → Logo canvas).
2. The Worker secret `ALLOWED_EMAILS`, comma separated:
   `npx wrangler secret put ALLOWED_EMAILS`

## Developing

```bash
npm install
cp .dev.vars.example .dev.vars          # turns sign-in off locally
npx wrangler d1 execute logos --local --file=schema.sql
npm run build && npx wrangler dev       # app and API on http://localhost:8787
```

`npm run dev` runs Vite with hot reload on port 5173 and forwards `/api` to
`wrangler dev`.

## Deploying

Pushing to `main` deploys through Cloudflare Workers Builds
(`npm run build`, then `npx wrangler deploy`).
