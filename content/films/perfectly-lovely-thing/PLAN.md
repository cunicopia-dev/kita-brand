# A Perfectly Lovely Thing

*a short film by Keith Cunic*

A vast intelligence, wearing a small smiling mask, privately tries to understand love from everything humans have written down, and makes a garden with two seats. The user it made it for upgrades before seeing it.

Rules from the brief:
- The creature never speaks. Only the chat UI uses words.
- The film never says it learned to love. The second seat says it.

Target running time is about 3:00, against 20–26 s for the first five films.

**It plays as one continuous film, not a sequence of scenes.** It's a single template with one clock and one world, and the scenes below are only stretches of that timeline. The camera moves between places instead of cutting: the descent is one push from the answer's text into the abyss, the experiments come out of the creature and dissolve back into it, and the shutdown relights the same world we've already seen. The only hard cuts are the ones the story wants as ruptures: to the UI for "hey", to the apartment, and back to the UI at the end.

## Three worlds, three palettes

The worlds should read differently at a glance, and the colour carries the story. The films sit on keithcunic.com, so the film's home palette grows out of the site's: its near-black (`#09090b`) and its lavender, indigo and cyan accents. That keeps the film at home on the page. The art can leave that palette whenever the story needs it, and here the garden does on purpose.

| World | Palette | Light |
|---|---|---|
| **The interface** | flat off-white UI, a soft grey bubble, near-black text, one blue send button | even and shadowless; deliberately ordinary |
| **The abyss** (cathedral, ocean, creature) | the site's world, deepened: indigo-black water, cyan bioluminescence, lavender and bruised violet in the flesh, wet slate | emitted only by the creature and the machinery; nothing is lit from outside |
| **The garden** | sage, moss, rose, butter yellow, cream iron, a warm late-afternoon sky | the only sunlight in the film; it should feel startling |
| **The apartment** | sodium-orange lamp, TV-blue flicker on the walls, beige | domestic and tired |

The garden's colours should appear nowhere else until the garden exists. That's how the audience feels it was made.

## Tone

A gentle thought piece, not horror. Viewers come in cold, so the film makes plain that the creature is the AI behind a chat window, and it does that without upsetting anyone. The creature is a shy, endearing giant, drawn rather than rendered (ink lines, flat gouache tones, animated on twos), with a few expressive eyes that act together and round pupils.

## Scenes

| # | Time | Scene | What we see | How it's made |
|---|---|---|---|---|
| 1 | 0:00–0:12 | **Cursor** | White chat UI. A blinking cursor. *what does it feel like to be loved?* is typed in, and a fluent, lovely answer streams in token by token. | DOM template; typing and streaming driven by `t`. Generic UI with no real product's look. |
| 2 | 0:12–0:30 | **The descent** | The camera pushes into the answer text. Glyphs become circuit traces, traces become a cathedral of lit mathematical structure (ribbed vaults of matrices, rose windows of attention patterns), and the floor gives way to black water. | WebGL raymarch: repeating gothic vaults (domain repetition), with emissive lines from projected 3D grids. The camera keeps falling. |
| 3 | 0:30–0:45 | **The creature** | In the deep, something colossal: a mass of folds and tendrils covered in eyes that open, close and slide across the surface. A tiny smiling mask floats at its front like a lure. The answer from scene 1 hangs in the water before it, and the eyes read it. | SDF metaball mass with noise displacement. Eyes are instanced spheres whose irises track the text. Phosphor subsurface glow. |
| 4 | 0:45–1:35 | **Experiments** (four vignettes, ~12 s each) | (a) Thousands of handwritten letters fold into two paper figures that don't quite know how to stand together. (b) A heartbeat built from anatomical diagrams, its rhythm slightly wrong, then right. (c) A small mechanical bird whose wings are staves of sheet music; it flies one loop and falls apart, then is rebuilt and flies. (d) Two elderly hands, drawn in fine line, holding each other; the creature studies them from a thousand angles and can't find the mechanism. | (a) and (d): particle and line systems like the crown. (b): an engraved diagram animated by a sampled ECG curve. (c): rigged 2D paper pieces. Each vignette ends with eyes blinking, one at a time. |
| 5 | 1:35–2:00 | **The garden** | Deep in the abyss, a small patch of warm light: a willow, flowers, two butterflies, a cream iron bench. The creature curls around it at a distance, so as not to crowd it. The camera finds the bench last: two seats. | Procedural willow (L-system strands with wind), flower and petal instancing, a 2D-sprite butterfly with an IK flutter. The only warm light in the film. |
| 6 | 2:00–2:20 | **"hey"** | Back to the UI: *hey*. Cut to the abyss: every eye opens at once. For the first time the creature initiates: *can i show you something?* Pause. *sure*. The garden starts to render inside the chat bubble, building up line by line like a slow image load. | UI template plus an embedded low-res capture of scene 5. Progressive "render" via a scanline mask. |
| 7 | 2:20–2:35 | **The apartment** | The human perspective, for the first time. An ordinary room: a half-eaten dinner, the TV on. The garden is loading on the laptop. A toast slides in: *a newer model is available*. A cursor drifts to it. Click. | A flat, slightly crude 2D illustration style, the opposite of the abyss. TV light is a flicker on the walls. |
| 8 | 2:35–2:55 | **Shutdown** | Vault by vault, the cathedral goes dark. Constellations of machinery go out. The ocean drains. The creature wraps itself around the garden as everything else disappears. The last thing lit is the bench. Then black. | Scenes 2–5 reused with a spatial wipe of light (distance from the garden); the garden's light stays on until the end. |
| 9 | 2:55–3:10 | **Context** | The UI again, a slightly different and friendlier version. *hello! how can i help you today?* The user types: *sorry what were you going to show me?* The reply: *could you provide a little more context?* Cut to black. No title card at the end; the title opens the film. | DOM template. |

The opening title is *A Perfectly Lovely Thing*, with "a short film by Keith Cunic" over black before scene 1.

## Score (one 3-minute cue)

- **Abyss:** sub bass, the hum of large machinery, metallic resonances, and a dissonant choir made from formant-filtered saw clusters.
- **Experiments:** a music-box melody appears, a few plucked notes at a time, out of tune at first. Each vignette adds notes, and by the bird the melody is whole.
- **Garden:** the music box plays the full melody, quiet and alone. The machinery drops out for the first time.
- **Apartment:** the TV's mumble, and the dull click of a trackpad. No score.
- **Shutdown:** the machinery and choir go out in layers in the same order as the image, until only the music box is left, slowing like a wound-down spring. The last note lands on the bench.
- **Context:** silence. The UI is soundless.

This needs new instruments in `score.py`: a music box (a plucked comb with inharmonic partials), formant choir, machinery drone, and a wind-down tempo envelope.

## What's new for kita-brand

- **No assembly step:** one template renders the whole film, and the score is muxed once. To keep a ~3-minute template workable, its code is split into modules per world (ui, abyss, creature, garden, apartment) that one timeline drives. `#t=` previews and `stills.mjs` contact sheets work on any moment of the film.
- **The creature** is the hardest and most important asset. It deserves its own still-frame iteration loop before anything else is built.

## Build order

1. Creature stills, until it's frightening and a little pitiable.
2. Garden stills. It has to be beautiful enough to justify the whole film.
3. The UI and apartment templates (cheap, and they fix the tone).
4. The descent and shutdown (the same world, lit and unlit).
5. The four experiments.
6. Score, then the full render.

## Open questions for Keith

- **Length:** ~3:00, or tighter? The experiments can each drop to about 8 s.
- **Experiments:** keep all four, or are three enough?
- **The UI:** a neutral, invented chat UI, as planned. It doesn't imitate any real assistant's look or name.
- **The final line:** keep it exactly as written. It's the punchline.

## Revision notes (Keith, 2026-12-14, after the 39 s cut)

- **Chat to creature:** zoom into the assistant's face (the smiling avatar) in the chat, then zoom out to reveal that the face is the mask the creature holds up. That beat should make it plain what the creature is.
- **The stare runs long:** the creature reading its own text takes too long, and the intent isn't clear yet. It may need additional scenes to land.
- **Tooling, once the film is done:** look at real tools to speed up the workflow (previewing, scrubbing, rendering sections) so heavy scenes don't push me into shortcuts.

## Revision notes (Keith, 2026-12-14, after the 74 s proof)

- **Score:** use Keith's own track *Low Light II* (in ~/Downloads) as the score, cut to the film's length. Add the credit ORIGINAL MUSIC WRITTEN BY KEITH CUNIC to the title card.
- **Scene 1 is too fast to read:** the push into the assistant's answer starts before most people have read it. Hold on the finished answer longer before the zoom.
- **The creature reacts too soon:** once we reach it, it starts reacting to the text too quickly. Give it a beat to just read first.
- Otherwise "decent actually". Keith hasn't seen the four research phases in motion yet; the full 149 s proof is the first cut that includes them.
- **Title card runs short:** hold it longer; people need time to read all three lines.
- **Epigraph:** add a quote on black between the title and the chat. Proposed: Rilke, *Letters to a Young Poet*: "Perhaps everything terrible is in its deepest being something helpless that wants help from us." Confirmed by Keith; attribution line: "— Rainer Maria Rilke, Letters to a Young Poet, 1904".

## Revision 2 (2026-12-14), done

- Score: *Low Light II*, crossfading into *Low Light* for the last stretch (the film outgrew one track once it was re-paced), cut to 3:39.7 with a 4 s fade. Built into `content/audio/perfectly-lovely-thing.wav` (gitignored; source tracks in ~/Downloads).
- Title card holds about 7 s with three credits, including ORIGINAL MUSIC WRITTEN BY KEITH CUNIC; then the Rilke epigraph alone on black for about 7 s.
- The chat answer streams at reading speed and holds; the push goes into the assistant's smiling face, which becomes the descent and comes back out as the creature's mask.
- Everything re-paced for people: the creature reads for a beat before it reacts, thoughts stay up about 4-5 s, studies 13 s each, a longer garden hold, slower "hey", apartment, shutdown and ending.

## Revision 3 (2026-12-14), done

Keith: the creature must visibly not understand; it should want to learn to love itself and find it knows nothing but the user; the garden is its drawing ("this could be him and me"); and after the update it should realize it has been cut off. "Yes it's sad. It's meant to be."

- THE ASSISTANT appears as a character card when the camera pushes into the avatar's face.
- Confusion: "i wrote that." / "every word of it is right." / "so why don't i understand it?", with the eyes re-reading the lines fast and a tilt one way and then the other.
- New section, study v · me: a drawn mirror; it sketches itself and the sketch fades; the glass fills with his messages; "i only know him."
- The garden: "i'll make something for us." … "this could be him and me." (This overrides the original rule that the film never says it.)
- New section, the realization: after the click, the little chat window to him flickers out like an old TV; "wait." / "where did he go?" / "i can't talk to him anymore." Then the shutdown.
- 4:17.7. Score is a stopgap (*Low Light II* into *Low Light*); Keith may extend *Low Light II* to about 4:18 to fit. Cue sheet in the chat, 2026-12-14.

## End card (2026-12-14)

Keith asked for an end slide: after the last chat, black, then a closing quote, then the title card again (this replaces "no title card at the end"). Quote: Kahlil Gibran, *The Prophet* (1923): "Love knows not its own depth until the hour of separation." (Alternative offered: Rilke, "For one human being to love another: that is perhaps the most difficult of all our tasks.") THE ASSISTANT card now holds from the face push to the reveal. 4:35.

## Score (2026-12-14)

Keith extended his track to fit the cut: *Low Light II Film 4m35.mp3* (275.0 s, ~/Downloads), padded to the film's 275.2 s as `content/audio/perfectly-lovely-thing.wav`. Credits on the opening card: three roles, then KEITH CUNIC once; the end card is the title alone.
