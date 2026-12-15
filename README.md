# kita-brand

Headless-browser brand asset and document pipeline: **HTML templates → Playwright → PNG/MP4/PDF**. No design tool needed — the browser *is* the renderer. Part of the [kita fleet](https://github.com/cunicopia-dev) (Keith's Information Technology Architecture), the reusable micro-SaaS framework.

Two systems, one repo, plus a direct PDF call:

| System | Entry point | For |
|---|---|---|
| One-shot asset generator | `./generate.sh` / `node generate.js` | Banners, thumbnails, social images, icons, deck slides, one-page PDFs — fixed templates rendered on demand |
| Data-driven content engine | `node content-engine.js` | Repeatable content: drop a JSON row in a queue, get a rendered PNG/MP4/PDF out |
| PDF documents | `renderPdf()` / `node render-pdf.js` | Reports, rosters, invoices: one template + one data file → one paginated PDF, from code or a batch job |

## Spin-up

```bash
npm install
npm run setup        # installs Playwright's Chromium
```

You also need `ffmpeg` + `ffprobe` on PATH for video rendering and audio muxing:

```bash
# macOS
brew install ffmpeg
# Debian/Ubuntu
sudo apt install ffmpeg
```

No environment variables. No secrets. No API keys. Nothing to configure to render.

The tests (`npm test`) also need poppler's `pdftotext`/`pdfinfo`/`pdffonts` (`sudo apt install poppler-utils` / `brew install poppler`). The MP4 test falls back to the `ffmpeg-static` devDependency when `ffmpeg` is not on PATH.

## One-shot assets (`generate.sh` / `generate.js`)

1. Write an HTML template at `brand/templates/<category>/<name>.html`, sized to the exact pixel dimensions in the registry.
2. Register it in the `TEMPLATES=( "category|name|width|height" )` block at the top of `generate.sh` — this block is the **single source of truth**; `generate.js` parses it so the two entry points can't drift.
3. Render:

```bash
./generate.sh twitter-banner   # raw HTML, 2x retina scale
node generate.js twitter-banner  # same, plus {{copy}} injection (below)
./generate.sh                  # render everything in the registry
```

Output lands in `brand/output/<category>/<name>.png`.

**One-shot PDFs:** add a fifth field, `pdf`, to a registry row: `"documents|one-pager|816|1056|pdf"`. Width and height become the page size in CSS px (Letter = 816×1056, A4 = 794×1123), the page margin is 0 so the template owns the layout, and the output is `brand/output/<category>/<name>.pdf`. Both entry points inject `{{copy}}` from `shared/copy/default.json` into PDF rows.

**Copy injection:** `node generate.js` substitutes `{{dot.path}}` placeholders from `shared/copy/*.json` before screenshotting (nested objects flatten to dot paths; arrays get indexed keys plus a ` • `-joined value). Keep versioned copy variants side by side — `default.json` shows the shape (`id`, `created`, `basedOn`, `taglines`, `features`, `ctas`).

## Content engine (`node content-engine.js`)

For repeatable, data-driven renders — one output per data row:

```
content/<type>/
  template.html   HTML with {{placeholder}} tokens
  queue/          drop JSON data files here; each becomes one render
  rendered/       output lands here; the queue file is consumed (deleted)
```

```bash
node content-engine.js                  # process every queued item
node content-engine.js cards/quote-card  # process one content type
node content-engine.js --headed         # visible browser (debug)
node content-engine.js --fps=60         # custom framerate (default 30)
```

**Adding a content type:** register it in the `CONTENT_TYPES` table at the top of `content-engine.js` — `{ width, height, duration, format }`. `duration: 0` renders a static PNG; `duration > 0` renders MP4 via frame-by-frame Playwright screenshots piped to ffmpeg (`libx264`, CRF 18, `+faststart`); `format: 'pdf'` renders a paginated PDF (see [PDF output](#pdf-output)). Create the `content/<type>/` directory trio and you're live.

`KITA_BRAND_CONTENT_DIR=/path/to/content` points the engine at a different content tree (a product repo's queues, or a test copy).

**Included examples:** `cards/quote-card` (static, ships with `queue/example.json` — run `node content-engine.js cards/quote-card` for an instant demo; restore the demo input with `git checkout -- content/`), `shorts/announcement` (10s vertical video skeleton) and `documents/report` (PDF, ships a 60-row license roster as `queue/example.json`).

### Proof renders

`node content-engine.js <type> --proof` renders a working cut at 720p and 24 fps to `rendered/<name>-proof.mp4`, for watching while iterating. Final renders omit the flag and come out at full size and 30 fps. Proof mode also sets `window.KITA_PROOF` (2/3), so a heavy WebGL template can size its canvas backing store to match (CSS keeps the canvas at full layout size). `--workers=N` renders a stepped-clock video in N parallel slices (one browser each) and joins them without re-encoding; on an M4 Pro, `--workers=10` rendered a 149 s proof in about a minute. `--keep` leaves the queue item in place, so you can re-render without recreating the JSON.

### Stepped clock (heavy video templates)

By default a video template plays in real time while the engine screenshots it, so a frame that takes longer than `1/fps` to draw makes the video stutter. A template that defines `window.kitaFrame(t)` is instead stepped: before each capture the engine calls it with exactly `t = frame / fps` (it may return a promise) and does not wait. Shaders, particle systems and simulations then render identically every time, however slow each frame is. A queue file's `duration` key overrides the type's default length.

`KITA_BRAND_GPU=1` launches Chromium with the hardware GPU (ANGLE/Metal on macOS) instead of software GL, for WebGL-heavy templates.

**Example: `content/films/`.** Five 1920×1080 short films built this way. They share `_shared/film.js` (seeded PRNG, grain, title-card envelopes, `FILM.run`), `_shared/score.py` (numpy-only procedural scores: polyBLEP strings, brass, timpani, bells, Shepard tone, FFT reverb), `_shared/stills.mjs` (render chosen frames to PNG for a contact sheet) and `_shared/export-web.sh` (web encodes and posters). Open a template with `#play` to preview it in real time, or `#t=12.5` to freeze on one moment.

```bash
python3 content/films/_shared/score.py attractor content/audio/attractor.wav
KITA_BRAND_GPU=1 node content-engine.js films/attractor
```

### Audio (optional)

- **Music bed:** add an `"audio": "bed.mp3"` key to the queue JSON; the file must live in `content/audio/`. It's trimmed to the video length with a 1.5s fade-out; the video stream is copied, not re-encoded.
- **Voiceover:** add `vo1`, `vo2`, … keys with narration lines. The engine synthesizes every line *before* rendering, measures each clip, and computes an audio-driven scene schedule so scenes hold exactly as long as their narration needs — it injects `t_total`, `t_starts`, and `voN_start` into the template data. Backends via `vo_engine`:
  - `"say"` (default) — macOS `say` CLI; set `vo_voice` (default `Samantha`)
  - `"kokoro"` — runs `content/scripts/tts-kokoro.sh <text> <out.wav> <voice>` (bring your own script; falls back to `say` with a warning if missing)
- With voiceover present, a music bed automatically ducks to 0.35.

## PDF output

The same templates-in-a-browser pipeline, printed with Playwright's `page.pdf()` instead of screenshotted. PDF is a first-class output of all three entry points:

| Entry point | Call | Output |
|---|---|---|
| Library | `renderPdf(template, data, out, options)` from `lib/pdf.js` (the package `main`) | `out`, plus `{ path, pages, bytes, sha256, buffer }` |
| CLI | `node render-pdf.js <template.html> <data.json \| - \| '{...}'> <out.pdf> [flags]` | `out`, plus one JSON line on stdout |
| Content engine | `format: 'pdf'` type, e.g. `node content-engine.js documents/report` | `content/<type>/rendered/<name>.pdf` |
| One-shot | registry row with a `pdf` fifth field, e.g. `./generate.sh one-pager` | `brand/output/<category>/<name>.pdf` |

### The roster example

`content/documents/report/` is a generic print report: a title block, summary tiles, one long table that paginates, and notes. Its `queue/example.json` is a 60-row license roster for a fictional barbershop. It renders to 4 Letter pages.

```bash
node render-pdf.js content/documents/report/template.html \
  content/documents/report/queue/example.json out/roster.pdf
# {"path":"/…/out/roster.pdf","pages":4,"bytes":173638,"sha256":"…"}

node render-pdf.js content/documents/report/template.html \
  content/documents/report/queue/example.json out/roster-a4.pdf --format=A4
```

```js
import { renderPdf } from './lib/pdf.js';   // or 'kita-brand' when installed as a dependency

const r = await renderPdf('content/documents/report/template.html', roster, 'out/roster.pdf', {
  format: 'Letter',
  date: '2026-10-01',          // metadata date; omit for 1970-01-01
});
console.log(r.pages, r.sha256);
```

The data shape of the report template:

```jsonc
{
  "pdf": { "format": "Letter", "date": "2026-09-01T00:00:00Z" },   // optional render options
  "title": "License Roster", "org": "Harbor Street Barbers",
  "subtitle": "…", "as_of": "Sep 1, 2026", "footer_note": "…", "notes": "…",
  "table_caption": "All license holders, by last name",
  "summary": [{ "label": "Expired", "value": "14", "status": "expired" }],
  "columns": [{ "label": "License holder" }, { "label": "Expires", "align": "right" }],
  "rows": [{ "cells": [
    { "value": "Ana Ruiz", "detail": "12 days left" },
    { "value": "Sep 13, 2026", "align": "right" },
    { "value": "Expiring", "status": "expiring" }
  ]}]
}
```

`status` is `active`, `expiring` or `expired`. The template prints it as symbol plus word plus bold (`✓ Active`, `▲ Expiring`, `✕ Expired`), so it survives a grayscale printer and a screen reader. Color is the third cue, never the only one. Format dates and numbers in the data: the template does no locale work.

### Options

Defaults, then the data's `pdf` key, then explicit options (CLI flags or the `options` argument). The content engine puts its `CONTENT_TYPES[type].pdf` under the data's `pdf` key.

| Option | CLI flag | Default |
|---|---|---|
| `format` | `--format=A4` | `Letter` (any Playwright paper name: `Letter`, `Legal`, `A4`, `A3`, `Tabloid`) |
| `width`, `height` | `--width=816px --height=1056px` | unset; when set, they override `format` |
| `landscape` | `--landscape` | `false` |
| `margin` | `--margin=0.5in` (or `v,h`, or `top,right,bottom,left`) | `0.85in 0.6in 0.8in 0.6in` |
| `date` | `--date=2026-09-01` | `1970-01-01T00:00:00Z` |
| `preferCSSPageSize` | `--css-page-size` | `false` (the template's `@page { size }` is ignored) |
| `outline` | `--outline` | `false` |
| `tagged` | | `true` (tagged, accessible PDF) |

### Templates: data, header and footer

PDF templates use the same `{{placeholder}}` tokens, with the few extra forms a document needs (`lib/template.js`):

- `{{key}}`, `{{a.b}}`, `{{list.0}}`, `{{list.length}}` substitute a value, HTML-escaped, so `O'Neil & Co` is safe. `{{{key}}}` is raw (trusted HTML only).
- `{{#rows}}…{{/rows}}` repeats for each item of an array. Inside it, keys resolve on the item first, then on the outer data. On a truthy value that is not an array, it renders once. On a falsy value or `[]`, it skips.
- `{{^rows}}…{{/rows}}` renders only when `rows` is falsy or empty.
- An unknown key stays on the page as `{{key}}` and logs a warning, so a missing field is visible, not silently blank.

Running header and footer: put `<template id="pdf-header">` and `<template id="pdf-footer">` in the document body. They go through the same data pass. Chromium draws them in the page margins, and `<span class="pageNumber">` and `<span class="totalPages">` fill in on each page. They do not see the page CSS: use inline styles with explicit `pt` sizes. The renderer inlines the document's `@font-face` fonts into them, so they print in the same embedded font. Keep the top and bottom margins large enough for them (the defaults are).

### Print-CSS tips

- **Repeat table headers:** put the header row in `<thead>`. Chromium repeats `thead { display: table-header-group }` on every page. `tfoot` repeats the same way.
- **No split rows:** `tr { break-inside: avoid; }`. The same on any block that must stay whole (`.summary`, `.notes`, a signature box).
- **No stranded headings:** `h2 { break-after: avoid; }`. To force a new page, use `break-before: page`.
- **Page size and margins are options, not CSS**, so one template prints Letter and A4. To let a template fix its own size, set `@page { size: … }` and pass `--css-page-size`.
- **Backgrounds print:** the renderer sets `printBackground`. Also put `print-color-adjust: exact` on `html` for zebra stripes and tiles.
- **Units:** use `pt` for type and `in`/`mm` for page geometry. `px` is 1/96 in.
- **Status and meaning:** never color alone. Use a symbol and a word, and check the PDF in grayscale.
- **Fonts:** self-host them next to the template and reference them with a relative `url()`. `shared/fonts/` ships a DejaVu Sans subset (Latin-1, punctuation, arrows, `✓ ✕ ▲ ● ■ ⚠`). Chromium embeds only the glyphs used. If a declared font fails to load, the render fails; it does not fall back to a system font. To add glyphs, rebuild the subset:

  ```bash
  pyftsubset /usr/share/fonts/truetype/dejavu/DejaVuSans.ttf --flavor=woff2 \
    --layout-features='kern,liga' --output-file=shared/fonts/DejaVuSans.woff2 \
    --unicodes="U+0020-007E,U+00A0-00FF,U+2010-2027,U+2030,U+2032-2033,U+2039-203A,U+20AC,U+2122,U+2190-2193,U+2212,U+25A0-25A1,U+25B2-25B3,U+25CF,U+25CB,U+26A0,U+2713-2717"
  ```

### Deterministic output

The same template, data, options, fonts and Chromium build give the same PDF bytes. Chromium's only variable output is the wall clock in `/CreationDate` and `/ModDate`. The renderer rewrites both in place to `date`, with the same length, so the xref offsets stay valid. Without a `date` it writes 1970-01-01, never the current time. Put a timestamp on the page only by passing it in the data. A Playwright or Chromium upgrade can change the bytes; the tests pin page count and stability, not a hash.

### From a kita-batch job

A kita-batch job is Python, so it calls the CLI. The output is a pure function of the data, so a re-run rewrites identical bytes. That satisfies the job contract (process must tolerate re-delivery). Writes are write-then-rename, so a reader never sees a half-written file.

```python
import json, subprocess
from worker.job import Job

KITA_BRAND = "/opt/kita-brand"

class RosterPdfJob(Job):
    name = "roster-pdf"

    def fetch(self):
        return load_shops_due_this_month()   # your query: [{shop_id, month, roster}, ...]

    def process(self, items):
        rendered = []
        for shop in items:
            out = f"/var/lib/roster/{shop['shop_id']}/{shop['month']}.pdf"   # natural key
            res = subprocess.run(
                ["node", f"{KITA_BRAND}/render-pdf.js",
                 f"{KITA_BRAND}/content/documents/report/template.html", "-", out],
                input=json.dumps(shop["roster"]), capture_output=True, text=True, check=True)
            rendered.append(json.loads(res.stdout))   # {"path","pages","bytes","sha256"}
        return {"rendered": len(rendered)}
```

To send the PDF, attach `path` with kita-email. The attachment step is not built yet.

### Tests

`npm test` runs `test/*.test.js` with `node --test`:

- `pdf.test.js`: the roster renders to a Letter PDF with 4 pages. The column headers, running header and `Page N of 4` footer are on every page. Each row is on exactly one page and never split. The text extracts with `pdftotext`, including the status symbols. Only the bundled font is embedded. Two renders, in separate browser launches a second apart, are byte-identical. The metadata date comes from the data or is 1970. A4 and landscape work. The CLI matches the library. A missing font fails the render.
- `engine.test.js`: the existing PNG (`cards/quote-card`) and MP4 (`shorts/announcement`) paths still render, the engine renders the roster PDF from a queue, and both one-shot entry points print the one-pager. The engine runs against a temp copy of `content/`, so the shipped examples are never consumed.
- `template.test.js`: escaping, dot paths, sections, inverted sections, missing keys, unbalanced tags.

## Customization checklist for a new project

1. Replace `brand/templates/` with your templates; update the `TEMPLATES` registry.
2. Write your copy variants in `shared/copy/`.
3. Register your content types in `CONTENT_TYPES`; add their `template.html` + `queue/` dirs. For documents, copy `content/documents/report/` and change the columns in the data, not the template.
4. Drop brand tokens (CSS variables, fonts) alongside templates — templates are plain HTML/CSS, so any designer or LLM can author them.

## Notes

- `generate.sh` renders at 2x `deviceScaleFactor` — retina-ready assets.
- Frame-by-frame video capture is slow for long videos; it's tuned for 8–20s shorts.
- Webfonts: the PNG/MP4 renderers wait 500ms after load so fonts settle before capture. The PDF renderer waits on `document.fonts.ready` and fails on a font that does not load. Self-host fonts next to templates for hermetic renders.
- Everything renders from `file://` — no server, no network, fully offline-capable.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
If you build on kita-brand, keep the NOTICE with your copy.

kita-brand is part of [kita](https://github.com/cunicopia-dev/kita), a kit of small parts for building micro-SaaS.
