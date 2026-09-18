# kita-brand

Headless-browser brand asset pipeline: **HTML templates → Playwright screenshots → PNG/MP4**. No design tool needed — the browser *is* the renderer. Part of the [kita fleet](https://github.com/cunicopia-dev) (Keith's Information Technology Architecture), the reusable micro-SaaS framework.

Two systems, one repo:

| System | Entry point | For |
|---|---|---|
| One-shot asset generator | `./generate.sh` / `node generate.js` | Banners, thumbnails, social images, icons, deck slides — fixed templates rendered on demand |
| Data-driven content engine | `node content-engine.js` | Repeatable content: drop a JSON row in a queue, get a rendered PNG/MP4 out |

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

**Adding a content type:** register it in the `CONTENT_TYPES` table at the top of `content-engine.js` — `{ width, height, duration, format }`. `duration: 0` renders a static PNG; `duration > 0` renders MP4 via frame-by-frame Playwright screenshots piped to ffmpeg (`libx264`, CRF 18, `+faststart`). Create the `content/<type>/` directory trio and you're live.

**Included examples:** `cards/quote-card` (static, ships with `queue/example.json` — run `node content-engine.js cards/quote-card` for an instant demo; restore the demo input with `git checkout -- content/`) and `shorts/announcement` (10s vertical video skeleton).

### Audio (optional)

- **Music bed:** add an `"audio": "bed.mp3"` key to the queue JSON; the file must live in `content/audio/`. It's trimmed to the video length with a 1.5s fade-out; the video stream is copied, not re-encoded.
- **Voiceover:** add `vo1`, `vo2`, … keys with narration lines. The engine synthesizes every line *before* rendering, measures each clip, and computes an audio-driven scene schedule so scenes hold exactly as long as their narration needs — it injects `t_total`, `t_starts`, and `voN_start` into the template data. Backends via `vo_engine`:
  - `"say"` (default) — macOS `say` CLI; set `vo_voice` (default `Samantha`)
  - `"kokoro"` — runs `content/scripts/tts-kokoro.sh <text> <out.wav> <voice>` (bring your own script; falls back to `say` with a warning if missing)
- With voiceover present, a music bed automatically ducks to 0.35.

## Customization checklist for a new project

1. Replace `brand/templates/` with your templates; update the `TEMPLATES` registry.
2. Write your copy variants in `shared/copy/`.
3. Register your content types in `CONTENT_TYPES`; add their `template.html` + `queue/` dirs.
4. Drop brand tokens (CSS variables, fonts) alongside templates — templates are plain HTML/CSS, so any designer or LLM can author them.

## Notes

- `generate.sh` renders at 2x `deviceScaleFactor` — retina-ready assets.
- Frame-by-frame video capture is slow for long videos; it's tuned for 8–20s shorts.
- Webfonts: both renderers wait 500ms after load so fonts settle before capture. Self-host fonts next to templates for hermetic renders.
- Everything renders from `file://` — no server, no network, fully offline-capable.
