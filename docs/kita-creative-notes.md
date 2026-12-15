# kita-creative: toolkit notes

Running notes taken while making the films (the Jude shorts, then *A Perfectly Lovely Thing*). The idea: kita-brand grows into kita-creative, a creative kit where films like these cost fewer tokens, less waiting and fewer one-off hacks. These are observations, not a design yet. Each note says what hurt and what tool would fix it.

## Where the time and tokens go today

- **Whole-file rewrites and string-patch scripts.** Every change to a film is a Python `str.replace` patch against one large template.html. A patch fails when its anchor text has drifted, and a 700-line file gets re-read to find anchors. *Fix:* split a film into modules (one file per scene, plus shared shaders and helpers), and give each scene a stable, named set of parameters, so a change edits one small file or one value.
- **Magic numbers for timing.** Scene times are hand-added constants (`TITLE 4.6`, `DESC 10.2`, `ABYSS 18.2`, `EXP0 11.5`, `VIG 9.5`). The still times I check are computed by hand from those (e.g. 4.6 + 18.2 + 11.5 + 9.5k + 3.5), which is slow and error-prone. *Fix:* a timeline file (scenes, beats and cues with names) that both the template and the tools read. Then "render a still at `study-ii.beat`" works, and "make the stare 2 s shorter" moves everything after it.
- **Full renders to check one moment.** The engine renders the whole film from frame 0, and at 74 s that is about 8 minutes, mostly GPU raymarch frames. I've stopped and restarted renders after small edits. *Fix:* render ranges (`--from study-ii --to study-iii`), cached segments by scene hash so unchanged scenes aren't re-rendered, and a final concat.
- **Contact sheets by shell one-liners.** Every check is `stills.mjs` + an ffmpeg `xstack`/`hstack` filter written by hand. zsh word-splitting broke it twice. *Fix:* a `sheet` command: `kita sheet <film> --at study-i,study-ii.mid,... --cols 3` that writes one PNG.
- **Me reading big contact sheets.** Each image read costs a lot of context. *Fix:* a smaller default sheet scale, labels burned into each cell (time and beat name), and a diff mode that shows only what changed since the last sheet.

## Reusable pieces already proven

These came up more than once and should become library code instead of being copied between films:

- **Stepped clock** (`window.kitaFrame(t)`), `#t=` freeze and `#play`: already shared in `_shared/film.js`. Keep it.
- **Raymarch boilerplate:** fullscreen-triangle WebGL2 setup, camera uniforms (pos, forward, right, up, focal), noise/fbm/smin/capsule SDF helpers. Copied into every GL film. *Fix:* `_shared/gl.js` plus a GLSL include.
- **The drawn look:** cel tone bands, ink outline from facing ratio, animating on twos (`floor(t*12)/12`), grain. This is a style, and it should be a switch: `style: 'drawn'`.
- **Line-art canvas helpers:** `partial()` (draw a polyline up to a fraction, for line-drawing reveals), glow stroke (wide faint plus thin bright), capsule and gear paths, the perspective `P(x,y,z)` projector, and `line3()` with distance fade. Used by the descent and the studies. *Fix:* `_shared/line.js`.
- **Text beats:** typing with a caret, streaming word by word, subtitle thoughts with per-word fade, a persistent status line. *Fix:* `_shared/text.js`, driven from the timeline file.
- **Chat UI:** a generic assistant chat (avatar, bubbles, input, send) is a reusable prop. Scenes 6 and 9 of this film need it again.
- **Character controls:** the creature exposes acting uniforms (`wake`, `blinkT` ripple, `tilt`, `squint`, `lookAt`). That's a rig. *Fix:* treat characters as rigs with named controls and animate them from the timeline, not with code in `draw()`.

## Tools that would change the workflow most

1. **A scrubber page** (dev server): the film in a 1920×1080 frame with a timeline bar, beat markers from the timeline file, and frame-step keys. Keith could scrub it himself, and I'd use it for checks instead of batch stills.
2. **A kita CLI:** `kita still`, `kita sheet`, `kita render --range`, `kita export-web`, and `kita score`, one tool instead of five scripts and ad hoc ffmpeg.
3. **A timeline/cue file** per film (YAML or JSON): beats, subtitles/thoughts, camera keys and character acting cues. Editing words or timing becomes a data change, with no code edit and no re-read of the template.
4. **Segment cache and parallel renders:** render scenes in parallel browser pages and concat. The GPU frames dominate, so scenes that aren't GPU-bound could run alongside.
5. **An audio track built from the same timeline.** `score.py` hard-codes cue times. It should read the timeline so the music box and the industrial sounds land on the beats automatically.

## Learned the hard way (2026-12-14)

- **Two renders at once.** Stopping a backgrounded render killed the shell wrapper but left its node process alive, so two renders wrote the same MP4 and split the GPU, which made a 74 s render feel endless. *Fix:* the engine takes a lock per output file (pid file in `rendered/`), refuses a second writer, and `kita render --stop` kills the right process tree.
- **The hang was a full stderr pipe.** The engine spawned ffmpeg with stderr piped and never read it; on a long film ffmpeg's progress log filled the ~64 KB pipe, ffmpeg blocked, and the frame writes blocked behind it. Fixed: encoder stdout/stderr are ignored.
- **Parallel render: 149 s of film in 61 s.** `--workers=N` cuts the film into N slices rendered at once (stepped-clock templates only; frames are pure functions of t), then joins the segments with ffmpeg's concat (no re-encode). The first try used N pages in one browser and barely helped: that browser's main process sat at 93% of one core encoding every PNG screenshot. One browser per worker, plus JPEG frames in proof mode, is what freed it; the GPU is now the limit.
- **The render ignores SIGTERM.** `pkill` (SIGTERM) left `node content-engine.js` running a second time; only `kill -9` stopped it. The engine should trap SIGTERM/SIGINT, close Chromium and ffmpeg, and exit, so a stop is a stop.
- **Proof mode was the biggest single win.** `--proof` (720p, 24 fps, GPU canvases shrunk through `window.KITA_PROOF`) cut a 74 s render to about 4.3 min. A template has to opt in by sizing its WebGL canvas from `KITA_PROOF`; the shared GL helper should do that automatically.
- **Stills compete with renders for the GPU.** Check stills before starting a render, or while none is running.
- **Composition across layers.** The 2D garden is drawn on top of the raymarched creature, so placing them needs both cameras in mind (the GL camera moves the creature, a 2D transform moves the garden). *Fix:* one scene-space description of where things sit, which both the GL and 2D layers read.

## Process notes

- Keith reviews by watching renders on his phone, so short low-res proof renders (720p, a single scene) are worth more than a full 1080p pass mid-iteration.
- Decisions about a film (tone, structure, revision notes) live in that film's PLAN.md, not in my memory.
