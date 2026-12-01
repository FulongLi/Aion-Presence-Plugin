# Aion Eyes

The third persistent body, for daily conversation, attention and expression. It is the same Aion and the same
particles as the sphere and the figure: switching bodies is one particle transition, and every temporary visual
still forms out of the eyes and returns to them.

```text
set_body_form { "body": "eyes" }        "Show your eyes."
express { "expression": "happy" }        "Look happy."
```

![The nine expressions, real renderer](media/v0.4.1/eyes-expressions.png)

## Design (v0.4.1: the cartoon redesign)

Minimal, friendly, expressive: the visual language of simple animated robot eyes, in Aion's silver-white particles on
black. v0.4's eyes had an iris ring, a dark pupil, glints and brows; users found them too realistic. They are gone.
Each eye is now **one luminous shape** — a solid body of particles inside a crisp, finer edge — and it says everything
with its outline:

| Means | What changes |
| --- | --- |
| size, squash and stretch | width, height and overall scale (a blink squashes to a line and springs back a touch taller) |
| roundness | the superellipse exponent: 2 is round (surprise), about 3 the friendly rounded rectangle at rest |
| lids | a flat or slanted cut from above (thinking, worry, drowsiness), a rise from below |
| arc | the whole eye bends: the middle lifts into a "^" (happy) or sags into a "‿" (asleep) |
| tilt | each eye turns about its own centre (confusion, worry), and the pair rolls (curiosity) |

| Component | Share | What it is |
| --- | --- | --- |
| edge | 30 % | A fine bright line around the shape (finer grains). It glows a little more where the lids close. |
| fill | 70 % | The eye's solid body, in larger grains so it reads as one luminous form at every quality tier, lit slightly from above. |

There are no background particles: every grain belongs to an eye.

Geometry: `src/core/eyes/layout.ts` (binding and the CPU reference `eyesPoint`), evaluated identically on the GPU by
`src/render/physics/eyes.ts`. Each grain is bound to a direction and a share of the outline's reach in that direction,
so the fill stays inside the outline whatever the roundness and every particle keeps its place as the shape deforms.
Per eye, 16 live parameters: centre and size; upper and lower lid, lid slope, lower-lid rise; roundness, arc, tilt,
brightness; edge light, fill light, shimmer. The buffer layout (four vec4 per eye) is the same as v0.4's.

## Expressions

`src/core/eyes/expression.ts`. Each is a shape for each eye plus the pair's roll, lift and gaze, and an **entry**:
the small action that makes the change read as a gesture rather than a cross-fade. Slopes and tilts are
"inner-positive", so each eye mirrors the other.

| Expression | Shape | Entry |
| --- | --- | --- |
| neutral | Calm rounded rectangles looking at the user. | — |
| attentive | A little larger and taller, brighter, very still. | perks up |
| thinking | One eye narrows under a flat lid; then the pair glances up and aside. | the glance waits 0.38 s |
| curious | One eye opened wider, the other smaller, the pair tilted. | a tilt |
| happy | Two smiling arcs, "^ ^". | a hop |
| surprised | Popped open: big, round, bright-edged. | a squash, then the pop |
| confused | Lopsided: one eye squashed under a slanted lid, the other tall, each tilted its own way. | a wobble |
| sleepy | Heavy lids sinking at the outer corners, closing over about two seconds into soft curves, "‿ ‿". | slow tempo |
| concerned | The inner corners up, a little smaller, the gaze lowered (errors). | sinks |
| sad (v0.26) | Small, low and dim; the lids hang far down at the outer corners; the gaze down. | sinks, slow tempo |
| angry (v0.26) | The lids slammed down at the inner corners; narrow, bright-edged. | a squash |
| wink (v0.26) | One eye open and bright, the other closed into a smiling arc. | a tilt |
| focused (v0.26) | Both eyes narrowed to a band from above and below, level and steady. | narrows |
| laughing (v0.26) | Squeezed shut into slanted arcs; the pair shakes for as long as it laughs. | a hop, then shaking |

## Motion

- **Springs, not eases.** Every number is a damped spring (shapes elastic, about 15 % overshoot on a pop; lids firmer;
  light smooth; the gaze quick), stepped at 240 Hz so it stays stable at any frame rate. Transitions are continuous.
- **Tempo** per expression: sleepy moves at a third of the speed, surprise faster.
- **Asymmetry**: the right eye trails the left by a hair, so changes never land in perfect lockstep.
- **Blinks** every 2.5–6 s (18 % of them double, slower when sleepy): a squash to a line, slightly wider, then a
  rebound a touch taller than rest before settling.
- **Gaze**: saccades every 2–4.5 s, most of them back to the user, now and then a brief glance further. Looking aside
  the pair shifts that way and the nearer eye grows a little (as if the head turned).

## Behaviour

| Aion's state | Eyes |
| --- | --- |
| idle | Neutral, blinking and glancing; after two quiet minutes they grow sleepy; anything wakes them. |
| listening | Attentive, holding the user's gaze. The user's loudness makes them a little larger and brighter. |
| thinking, working… | Thinking: one eye narrows, the gaze drifts up and aside. |
| reading | The gaze scans along a line in small steps, then returns to the start of the next. |
| responding | A light, irregular bounce with the answer, each eye a little out of step: never a loop. |
| complete | A brief happy moment, then neutral. |
| error | Concerned. |
| greeting | Happy. |
| a card appears | A glance toward it; with an emphasised term, a curious look. |

A state change is met with a blink, as people blink when their attention shifts. An acknowledgement dips both eyes
like a nod. **Manual expressions**: `express` with an expression, or a gesture mapped to its nearest expression
(wave → happy, jump → happy, shrug → confused…), held for about four seconds (`seconds`, 1–30).

## A face (v0.25)

> **v0.28–v0.29**: the face is now an **outline and two eyes** — no mouth (the eyes say it; the body does the rest)
> and **nothing inside the head**: the grains that were its faint body are gathered onto the outline (v0.29, a hollow
> head), so every grain of a face is on its outline or in an eye. What is written about the mouth below describes
> v0.25–v0.27 and is still in the code (`FaceAnimator.hasMouth`); the pictures of those versions show it and the
> faint body. See [It answers the conversation](#it-answers-the-conversation-v028).

```text
set_body_form { "body": "eyes", "face": "round" }     "Give yourself a face." · "A round face." · "Be a little character."
set_body_form { "body": "eyes", "face": "none" }      "Just your eyes again."
```

![Five head shapes and some expressions, real renderer](media/v0.25/faces.png)

The eyes can wear a **face**: a head outline around them and a mouth beneath them — a small round character rather
than two eyes in the dark. It is not another body: the head and the mouth are drawn by the eyes' own grains with the
eyes' own formula (a superellipse with lids, an arc, a tilt, and now a taper), so everything the eyes do — blinks, the
gaze, every expression, the entry actions, the tempo — is still there, inside a face.

![The face growing out of the eyes, a happy hop, speaking, and two changes of shape](media/v0.25/face-motion.gif)

| Head | Shape |
| --- | --- |
| `round` | a circle |
| `square` | a rounded square (a soft screen) |
| `egg` | taller, narrower above |
| `pill` | wide and low |
| `diamond` | a rounded diamond |
| `blob` (v0.26) | three soft bumps that slowly turn: never quite the same outline twice |
| `flower` (v0.26) | six petals |
| `star` (v0.26) | five soft points, one straight up |

- **The mouth wears the eyes' expression**: a gentle closed smile at rest, a wide open smile with a flat top (happy),
  an "O" (surprised), a small "o" (curious; asleep), pursed to one side (thinking), a slanted line (confused), a frown
  (concerned), lips a little parted (attentive). `express` reaches it with the eyes.
- **It speaks**: while Aion answers, the mouth opens and closes — with the host's real speech loudness when there is
  one, otherwise in irregular syllables of its own (never a loop) — and is quiet when the answer ends.
- **It moves as one head**: the head rides most of the pair's lift (a hop of joy lifts the whole face) and leans with
  half of its roll; looking aside, the eyes and the mouth shift inside the head, which barely moves.
- **Growing and returning**: with no face, the grains that would draw the head and the mouth draw their home eye, so
  the eyes alone are exactly the eyes of v0.4.1. Asked for a face, those grains travel out of the eyes (1.1 s) while
  the eyes shrink into their place; `face: "none"` brings them back. A change of head shape is a morph, through
  springs. The face is remembered while another body is worn and returns with the eyes.

How it is drawn (`src/core/eyes/face.ts`, `layout.ts`): each grain has a role — eye, mouth or head — and the live
parameters come in six slots (two eyes; the mouth and the head once per home eye). Roles are dealt so that the eyes
keep an even edge and a round head gets an even outline (an eye's edge grains would crowd a circle's sides, so the
head takes fewer there and the mouth takes the rest). A large outline keeps a line as fine as an eye's, smaller
features get finer grains, and the head's body is a faint fill.

### More of a face (v0.26)

![Sad, angry, a wink, focused, laughing; a blob, a flower, a star; looking at the pointer; touched](media/v0.26/faces.png)

Chat-bot avatars that are a family of simple face shapes with small motions of their own (xAI's Grok bots are the ones
the owner pointed to) are lively because they are never quite still and answer what happens to them. That idea is what
this version takes; the shapes, the eyes and the mouth stay Aion's own.

- **Five more expressions** (`express`): sad, angry, wink, focused, laughing — eyes above, and a mouth for each (a deep
  frown, a line pressed thin, a smile pulled to the winking side, a short straight line, wide open).
- **Three more heads**: the outline can carry a wave — `lobes` bumps of a given depth around the head — which makes a
  flower, a star and a blob whose bumps drift round. Between two waves the outline goes flat, changes its number of
  bumps, and grows again, so nothing pops.
- **Small things it does by itself.** An idle face, every 7–14 s: a curious tilt, a happy hop, a look to one side and
  the other, a wink, a squint, a perk — or, one time in ten, a **spin** (the whole face once round in 0.85 s). It stays
  itself more than four fifths of the time. Never while Aion thinks, works or answers, never with reduced motion, never
  over an expression that was asked for, and never the eyes alone (they are as they were).
- **It looks where the pointer is**, and wherever it looks the eyes and the mouth slide that way inside the head, as
  if it turned. **A touch on its face** (a click, a tap) is answered at once, whatever Aion is doing: it is pleased — a
  hop; touched three times within two seconds, it laughs.

![A spin, and three touches](media/v0.26/face-life.gif)

Not done: ears, cheeks, hair or any third-party character's face (these are Aion's own eight shapes); a face on the
sphere or the figure; lip-sync to words (the mouth follows loudness, or its own rhythm); a memory of being touched, or
moods that last (each moment is its own).

### It answers the conversation (v0.28)

![A face: pleased with the user, sorry about an answer, hearing a request; a star, laughing](media/v0.28/reacts.png)

The face is the user's companion in the conversation, not a display beside it: it reacts to what the user says and
to what the host answers.

![The user is pleased; a sorry answer; a request heard; a yes; a star laughing](media/v0.28/reacts.gif)

- **From the conversation itself** — the host's lifecycle hooks read the **tone** of the user's message and of the
  final answer and reduce it, on the spot, to one expression and at most one gesture (`src/host/hooks/mood.ts`): fixed
  rules over words, emoji and punctuation in English and Chinese; no model is asked; the text never leaves the hook
  (only the two words do). The user is pleased → the face is, with a hop. An ordinary request → attentive, a nod. A
  question → curious. Something is still broken → concerned. "哈哈" → it laughs. The answer says it is done → happy; it
  begins with a yes → a nod; it is a sorry → concerned, with a shake of the head; it ends by asking → curious, waiting.
  A message the rules do not recognise has no tone, and nothing is shown for it.
- **From the host**, which knows what it means: in this mode the skill asks Codex or Claude to begin a reply that has
  a feeling with one `express` (an expression, and a gesture if one fits). What the host expresses during a turn is
  shown instead of the hook's reading of that answer.
- **Body language.** A round face has no limbs, so it speaks with itself: a **nod** (two dips, looking down), a
  **shake of the head** (the eyes sliding from side to side inside it), a **hop** and a smaller **skip**, a **wiggle**
  (rocking from side to side), a **pop** (up and taller), a **tilt** and a **lean**, and the spin. `express`'s gestures
  map onto them: nod, shrug → shake, jump → hop, step → skip, wave → wiggle, surprise → pop, think → tilt, point →
  lean, turn → spin, look-around → a look to each side. Without a face the eyes answer a gesture with its nearest
  expression, as before.
- **Where**: on the eyes (with or without a face) while nothing else is on show, and on a living model
  ([MODEL-LIBRARY.md](MODEL-LIBRARY.md#aions-companions-v027)). The sphere and the figure keep to their states.
- **Hosts**: the hooks are those of Codex and Claude Code. Any other MCP host (Gemini CLI among them) can drive the
  same face with `express` — the hook part needs that host's own hook wiring, which does not exist yet.

Limits: the rules are a few dozen patterns, not understanding — sarcasm, a quoted error message outside a code block
or a language other than English and Chinese will be misread or not read; the host's own `express` is the accurate
path. One tone a message; no memory of earlier turns.

## Proof

- **v0.29, a hollow head** — v0.28 had only *unlit* the head's fill. On a real GPU the owner saw why that is not
  removing it: the WebGPU renderer draws a grain as a disc with its own opacity, so an unlit grain is a **dark disc**,
  and thousands of them lay over the eyes (the canvas renderer, the only one that could be looked at where this is
  developed, draws nothing for an unlit grain). Now the head's fill grains are placed on the outline itself, in a band
  2.2 % of the head's radius wide (`HEAD_RING`), lit as a soft glow along the line; the head's shape parameter block
  carries how hollow it is (0 with no face, 1 with one). `tests/v029-hollow.test.ts` (2 tests): for all eight heads,
  every grain is within that band of the outline or inside an eye, none is unlit, and the head's grains are flat (no
  bulge toward the viewer); the head hollows as the face forms and the eyes alone are untouched. `npm run gpu:parity`:
  51 cases, the same formula on the GPU. **Not verified**: the WebGPU renderer's picture on a real GPU — the owner's
  to confirm, including whether the outline is now too heavy (its width and light are two constants).
- **v0.28** — `tests/v028-reacts.test.ts` (6 tests): the rules on forty-odd English and Chinese messages (and that code
  blocks are not read); the hook forwarding two words and never the text; the hub showing a tone only on a body with
  a face, briefly for the user's message and for the length of the answer, and not over what the host expressed that
  turn; the face as an outline and two eyes (every other grain in an eye; the head's body dark); every move bounded,
  at rest at both ends, without a jolt, and doing what its name says; a formed model's gestures. `npm run gpu:parity`:
  51 cases (a hop, a shake and a wiggle part-way; the mouth of v0.25, speaking). `npm run smoke -- --only=v4,models`
  (canvas renderer — no GPU where it ran): a pleased user met with a hop, then thinking; a sorry answer with a shake of
  the head; a nod by name; on Stella, `express happy + jump` acted with its Happy clip and a jump, then back to
  listening. **Not verified**: a real Codex or Claude Code session (whether their hooks carry `prompt` and
  `last_assistant_message` as the code expects was not observed here — the speaking time has relied on the latter
  since v0.7); how often the rules misread real conversations; the WebGPU renderer on a real GPU.

- **v0.26** — `tests/v026-face-life.test.ts` (5 tests): the five expressions' shapes and mouths, by name through the
  tool and the hub; a star with five points (one up), a flower with six, a blob that drifts, star → flower without a
  pop; a spin that turns everything once round and ends exactly upright; what an idle face does by itself over four
  minutes (several different things, a spin now and then, neutral more than 80 % of the time), and that nothing happens
  while Aion works, with reduced motion, or to the eyes alone; a touch answered while thinking, three touches a laugh;
  the features sliding with the gaze, inside the head. `npm run gpu:parity`: 48 cases (the new expressions and heads,
  a star mid-spin), at most 2.1 × 10⁻⁴ world units (the software adapter's sin and cos). `npm run smoke -- --only=v4`
  (canvas renderer, as below): a star, a laugh by name, the eyes following the real pointer, a click on the face
  (pleased), three clicks (laughing). Not verified: the WebGPU renderer on a real GPU; touch on a touch screen; real
  Codex or Claude Code sessions.
- **v0.25** — `tests/v025-face.test.ts` (6 tests): the eyes alone are placed identically with and without the face's
  slots; a round head is a circle with an even, fine outline around smaller eyes and a mouth; the five shapes differ as
  described and morph into one another; a mouth for every expression, and speech in syllables of different sizes; the
  face grows and returns without a jump and leaves the eyes' own animation untouched; `set_body_form` through MCP.
  `npm run gpu:parity`: the GPU's formula against the CPU reference as a real WebGPU compute shader — 34 cases (every
  expression, every head shape, speaking, a face growing), 6,000 grains each, at most 1.2 × 10⁻⁴ world units apart
  (Chrome's software adapter). `npm run smoke -- --only=v4`: the face grows around the eyes, its mouth opens and
  closes while Aion answers, a pill morphs in, the face returns into the eyes. `npm run showcase -- face face-motion`
  made the pictures above. **Where this was run** (a Linux container without a GPU) the WebGPU renderer starts and
  then falls back, so the smoke run and the pictures are the **canvas renderer**; the WebGPU renderer itself drawing
  the face has not been seen yet (its formula has, by `gpu:parity`). Not verified either: real Codex or Claude Code
  sessions.

- Real renderer: `npm run showcase -- eyes eyes-motion transitions` — the nine expressions, filmed motion clips
  (`.e2e/showcase/frames/`, turned into [eyes-motion.gif](media/v0.4.1/eyes-motion.gif) by `scripts/media/gif.py`),
  and sphere → eyes → figure → sphere. `-- --canvas` for the Canvas 2D fallback
  ([eyes-expressions-canvas.png](media/v0.4.1/eyes-expressions-canvas.png)).
- Tests: `tests/v41.test.ts` — no anatomy (only edge and fill), every expression a distinct silhouette, the shapes
  (arched happy, sagging asleep, round surprise, lopsided confusion, worried inner corners, a narrowed thinking eye),
  blink squash and rebound, elastic overshoot and continuity, entries and tempo, the trailing eye.
- Smoke: the eyes body forms and `express` reaches it, in WebGPU and in the canvas fallback.
