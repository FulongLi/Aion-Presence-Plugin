# Changelog

All notable changes to Aion Presence. Dates are when the change reached the repository's default line of development
(the merge date of its pull request, with its number). Only **v0.4.5** is a tagged GitHub release; the other versions were
merged as development versions without a release tag. Details live in [docs/](docs/); this file stays brief.

## [0.31.0] — Unreleased

Experiments the particles perform. Docs: [PHENOMENA.md](docs/PHENOMENA.md).

### Added
- **A physics pack in the form library**, asked for by name with `show_form` (English or Chinese), a `variant`
  choosing the state or arrangement:
  - `physics.orbital` — the hydrogen atom's electron cloud: every particle a place the electron might be found, drawn
    from |ψ|² of the exact state (all 30 up to n = 4: "1s", "2p", "3dxy", "4fz3" …); bright and dim are the wave's two
    signs; points are drawn afresh as measurements would find them; it turns and can be dragged like a 3D object.
  - `physics.double-slit` — single electrons at 50 kV landing one at a time and building interference fringes;
    `watched` (a detector at each slit: paths appear, the fringes vanish) and `one-slit`.
  - `physics.iron-filings` — filings sprinkled round a magnet and tapped into its field: `bar`, `attract`, `repel`,
    `horseshoe`.
  - `physics.chladni` — a Chladni figure by name (ten figures of v0.30's plates), driven silently.
- Forms can be experiments stepped in time by both renderers, carry their own default duration (60–90 s here) and a
  **note** returned with the tool's result: what is shown, its numbers, its variants, and that it is computed from an
  ideal case — so the host explains from facts.

### Changed
- `show_form`'s description names the experiments, shortened elsewhere to stay whole in Codex (948 B). Tool metadata
  +14 B (Full 59,803 B). The skill's main file names them too (43,994 B of its 44,000 B bound).

### Verified
- `tests/v031-phenomena.test.ts` (8 tests): hydrogen's radial functions and harmonics (normalised, orthogonal, the
  right nodes), ⟨r⟩ and ⟨r²⟩ of the drawn clouds against the closed forms; electron wavelengths against tabulated
  values (5.355 pm at 50 kV); the fringes' spacing, χ² of 60 000 landings, visibility 1 unwatched and 0 watched, as many
  electrons either way; a bar magnet's far field against a dipole's, div B = curl B = 0, no field midway between like
  poles; filings from alignment 2/π to over 0.99; the forms by name and the tool.
- `npm run smoke -- --only=physics` (canvas renderer — no GPU where it ran): each experiment asked for through the
  real tool and read back from the renderer (fringe visibility 1.02, watched 0.01; filings aligned to 0.998).
- **Not verified**: the WebGPU renderer on a real GPU; real Codex or Claude Code sessions; any physical apparatus —
  these are ideal cases, and each says so.

## [0.30.0] — Unreleased

Sand on a vibrating plate: Chladni figures. Docs: [CHLADNI.md](docs/CHLADNI.md).

### Added
- **`set_audio_visualizer { mode: "plate" }`**: Aion's particles are sand on a vibrating plate and gather on the lines
  where the plate stands still — the figure of the frequency that drives it. Two plates: a square aluminium plate with
  free edges driven at its centre (Kirchhoff plate theory, its modes by Rayleigh–Ritz) and a drum head (`plate:
  "drum"`: a membrane's exact Bessel modes). Driven at a `frequency` that is asked for, or by sound — the strongest
  partial of what is heard, which moves the plate only near its own resonances, as on a real one.
- The audio analyser reports the strongest partial (`pitch`, `tonal`): a pure tone to within a hertz.

### Fixed
- The first music Aion was asked to play after it started was not played when its window was already open (the page
  took it for an old request). Found by the new smoke check that plays a note to the plate.

### Changed
- Tool metadata: +452 B (Full 59,789 B — 211 B below the 60,000 B target).

### Verified
- `tests/v030-chladni.test.ts` (8 tests): the free square plate's frequency parameters against Leissa's (13.468,
  19.596, 24.270, 34.801, 61.093, to 3 parts in 10 000) and their convergence; the Bessel zeros and the drum's overtone
  ratios; the figures' symmetries; the sand ending on the lines (over 95 % within four seconds) and leaving them for a
  new frequency; tones from 104 Hz to 5 kHz heard to within a hertz; the tool.
- `npm run smoke -- --only=plate` (canvas renderer — no GPU where it ran): figures at 523 and 1987 Hz, a C5 played by
  Aion heard as 523.6 Hz and moving the plate, a drum, back to the sphere.
- **Not verified**: the WebGPU renderer on a real GPU; real Codex or Claude Code sessions; against a physical plate
  (the frequencies are an ideal plate's; a real one differs by a few percent, a real drum head by much more).

## [0.29.0] — Unreleased

A hollow head. Docs: [EYES.md](docs/EYES.md#proof).

### Fixed
- **Nothing lies over the eyes of a face any more.** v0.28 said the faint grains inside the head were gone; they were
  only unlit. The owner saw on a real GPU that the WebGPU renderer draws an unlit grain as a dark disc — a black layer
  in front of the eyes (the canvas renderer, which is all that can be looked at where this is developed, draws nothing
  for one). The head's fill grains are now gathered onto the outline, so every grain of a face is on its outline or in
  an eye.

### Verified
- `tests/v029-hollow.test.ts` (2 tests): all eight heads — every grain within 2.2 % of the outline or inside an eye,
  none unlit; `npm run gpu:parity` (51 cases); the whole suite.
- **Not verified**: the picture on a real GPU (the owner's to confirm; the outline's width and light are two
  constants if it is now too heavy).

## [0.28.0] — Unreleased

Aion's face and its companions answer the conversation. Docs: [EYES.md](docs/EYES.md#it-answers-the-conversation-v028),
[MAKING-A-COMPANION.md](docs/MAKING-A-COMPANION.md).

### Added
- **The tone of the conversation reaches the face.** The lifecycle hooks reduce the user's message and the final
  answer to one expression and at most one gesture (fixed rules in English and Chinese, `src/host/hooks/mood.ts`; no
  model; the text never leaves the hook), and the hub shows it on the eyes (with or without a face) and on a living
  model: pleased with the user, a nod for a request, concerned when something is still broken, a nod with a yes, a
  shake of the head with a sorry. What the host itself expresses in a turn is shown instead.
- **Body language**: a face nods, shakes its head, hops, skips, wiggles, pops, tilts and leans — `express`'s gestures
  map onto these; a formed model does the same with its whole body (a turn about its own axis included).
- **`express` reaches a living model**: an expression is acted for a few seconds with the model's own clip for the
  nearest state (Happy, Sad, Think…), then it returns to what Aion is doing.
- **[Making your own companion](docs/MAKING-A-COMPANION.md)**: what a character modelled in Blender needs.

### Changed
- **The face is an outline and two eyes**: no mouth by default (its grains draw the eyes; `FaceAnimator.hasMouth`
  brings it back) and no faint grains inside the head — both at the owner's request after trying v0.26.
- **The companions have no mouth**; their `Talk` clip is the whole body rising and settling in beats. 270–480 KB each.
- The skill asks the host to begin a reply that has a feeling with one `express` while a face or a companion is on
  show (it still must not for the sphere or the figure). Tool metadata is unchanged (59,337 B).

### Verified
- `tests/v028-reacts.test.ts` (6 tests) and the whole suite; `npm run gpu:parity` (51 cases); `npm run smoke --
  --only=v4,models` (canvas renderer — no GPU where it ran): a pleased user met with a hop, a sorry answer with a shake
  of the head, a nod by name, Stella acting `express happy + jump` and returning.
- A Blender 4.0 material's custom property `aionDensity`, exported with custom properties, arrives as the density.
- **Not verified**: a real Codex or Claude Code session (that their hooks carry `prompt` and `last_assistant_message`
  as the code expects was not observed here); how often the tone rules misread real conversations; other MCP hosts
  such as Gemini CLI (no hook wiring exists for them; `express` works with any); the WebGPU renderer on a real GPU.

## [0.27.0] — Unreleased

Aion's own 3D companions, bundled. Docs: [MODEL-LIBRARY.md](docs/MODEL-LIBRARY.md#aions-companions-v027).

### Added
- **Four bundled 3D characters** of Aion's own: **Pip** (a hovering ball), **Stella** (a star), **Nimbo** (a cloud)
  and **Sprout** — each rigged, with a face, and with five looping clips named for Aion's states (Idle, Think, Talk,
  Happy, Sad), so `show_model {model: "stella", animation: "alive"}` makes it act as Aion: it idles and blinks,
  thinks with a tilt, talks, jumps when work is done and droops on an error. Names in English and Chinese (小球, 小星星,
  云朵, 小芽). 1.5 MB in all.
- **A material's grain density**: a glTF material with `extras.aionDensity` receives that many times the grains of
  its area — the companions' eyes and mouths are solid light on a body of dust. Other models are sampled as before.

### Not done, on purpose
- **No Pikachu, Koromon or other franchise character is bundled**, though the owner asked for demonstration models of
  them: no model of those characters is licensed for redistribution (a fan model's licence does not cover the
  character). They remain catalogued references; a file the user downloads goes into `~/.aion-presence/my-models/`
  and is then shown, alive, like any other model.

### Verified
- `tests/v027-pets.test.ts` (4 tests) and the whole suite; `npm run smoke -- --only=models` (canvas renderer — no GPU
  where it ran): 小星星 alive, its Happy jump and its Sad droop.
- **Not verified**: the WebGPU renderer on a real GPU; real Codex or Claude Code sessions.

## [0.26.0] — Unreleased

More of a face: livelier, and it answers. Docs: [EYES.md](docs/EYES.md#more-of-a-face-v026).

### Added
- **Five expressions** for the eyes and their mouth: `sad`, `angry`, `wink`, `focused`, `laughing` (`express`).
- **Three head shapes** with a wave around the outline: `blob` (its bumps drift), `flower`, `star`.
- **An idle face does small things by itself** every 7–14 s — a tilt, a hop, a look around, a wink, a squint, a perk,
  now and then a spin of the whole face — and only an idle face: not while Aion works or answers, not with reduced
  motion, not over an expression that was asked for, and never the eyes alone.
- **It looks at the pointer** (the eyes and the mouth slide inside the head toward what it looks at), and **a touch on
  its face** pleases it; three touches in a row make it laugh.

### Changed
- `express`'s `expression` hint no longer repeats the list its enum gives (tool metadata +7 B net: Full 59,337 B).
- `gpu:parity`'s position tolerance is 5 × 10⁻⁴ (the software adapter's sin and cos are good to about 10⁻⁴).

### Verified
- `tests/v026-face-life.test.ts` (5 tests) and the whole suite; `npm run gpu:parity`: 48 cases, at most 2.1 × 10⁻⁴;
  `npm run smoke -- --only=v4` (canvas renderer — no GPU where it ran): a star, a laugh, the eyes following the real
  pointer, a click on the face, three clicks.
- **Not verified**: the WebGPU renderer on a real GPU; touch screens; real Codex or Claude Code sessions; whether the
  pace of the small things feels right — the owner's to judge.

## [0.25.0] — Unreleased

A face for Aion's eyes — the round-faced little character of the companion direction. Docs:
[EYES.md](docs/EYES.md#a-face-v025).

### Added
- **`set_body_form { body: "eyes", face }`**: a head outline around the eyes and a mouth beneath them, in five shapes
  (`round`, `square`, `egg`, `pill`, `diamond`; `none` removes it). The mouth wears the eyes' expression (a smile, an
  open smile, an "O", a frown, pursed, slanted…) and opens and closes while Aion answers — with the host's speech
  loudness when there is one, otherwise in syllables of its own. The face grows out of the eyes and returns into them;
  a change of shape is a morph. It is drawn by the eyes' own grains with the eyes' own formula; with no face the eyes
  are exactly what they were.
- **`npm run gpu:parity`**: the eyes' GPU formula run as a real WebGPU compute shader and compared with its CPU
  reference, grain by grain. `npm run showcase -- --console` prints the page's console and why a WebGPU device was lost.

### Changed
- `scripts/smoke.ts` and `scripts/showcase.ts` ask for Chrome's software WebGPU adapter off macOS (the Metal flag
  meant nothing there). Tool metadata: +143 B (Full 59,330 B of the 60,000 B target).

### Corrected
- **Earlier verification claims.** Versions 0.20.0 and 0.24.0 said their smoke runs covered "the WebGPU and canvas
  renderers". They were run in a Linux container without a GPU, where the WebGPU renderer starts, loses its device as
  soon as it draws, and falls back — so both passes were the **canvas renderer**. The same holds for every smoke run
  of 0.14.0–0.23.0 made there. Those entries now say so. What the WebGPU renderer shares with the canvas one (the
  hub, the surface, playback and life, which place particles on the CPU) was exercised; its shaders were not.

### Verified
- `tests/v025-face.test.ts` (6 tests) and the whole suite; `npm run gpu:parity` (34 cases, at most 1.2 × 10⁻⁴ world
  units between GPU and CPU, Chrome's software adapter); `npm run smoke -- --only=v4` (canvas renderer): the face
  grows, speaks, changes shape and returns.
- **Not verified**: the WebGPU renderer drawing the face on a real GPU (only its formula, by `gpu:parity`); real
  Codex or Claude Code sessions; whether the faces *feel* right — the owner's to judge.

## [0.24.0] — Unreleased

Aion's model body comes alive — the first step of the companion ("electronic pet") direction. Docs:
[MODEL-LIBRARY.md](docs/MODEL-LIBRARY.md#alive-v024).

### Added
- **`show_model {animation: "alive"}`**: any model — a still mesh too — becomes a living body for Aion's state. It
  breathes, sways and now and then hops while idle, leans in when listening, tilts from side to side while thinking,
  bounces while working, rises and falls in phrases while responding, jumps twice on completion, and shivers and droops
  on an error. It is the motion of the whole body (a volume-keeping stretch, a tilt and a lean about its base, a lift,
  with the top trailing), never of limbs, and never passed off as the model's own animation. A model with clips for
  Aion's states plays them as well.
- A living body **faces the user** instead of turning slowly (it can still be dragged and turned); coming from a
  turning model the view eases round the short way.

### Changed
- `show_model`'s `animation` hint names `alive` (+39 B of tool metadata: Full 59,187 B of the 60,000 B target).
- The model reference in the skill: a model without clips still has no animation of its own, and can be offered life.

### Verified
- `tests/v024-life.test.ts` (5 tests): bounded poses, volume and base kept, a state change handed over without a jump,
  `show_model alive` for Lumen and the Fox through MCP, the facing.
- Real renderer (`npm run smoke -- --only=models`; the canvas renderer — see the correction in 0.25.0): Lumen alive follows idle, thinking
  (its middle moves 5–6 % of the view), complete (its top rises 12–13 %) and error (droops), never formed again.
- **Not verified**: real Codex or Claude Code sessions; the user's own models (franchise characters stay local and
  were not used); whether the timing feels right — the owner's to judge.

## [0.23.0] — Unreleased

Real-host verification made ready. Docs: [SCENE-GENERATION-TESTS.md](docs/SCENE-GENERATION-TESTS.md).

### Added
- **Three real-Codex scenarios for v0.14–v0.22** in `npm run scene:eval`: `workflow` (a patterned heat sink, solved,
  swept, run in time, exported and imported again), `coupling` (a circuit's power into a plate; a busbar solved two-way)
  and `animation` (an FBX's clip; the Fox following Aion's states). Each step is judged from the tool calls, what is on
  show and what is on disk — never from Codex's words.

### Changed
- Scenario L no longer expects a transient analysis to be refused (it is solved since v0.18); it asks for the magnetic
  field instead, which is.
- `cad_model export` makes the folder it is asked to write into, as `save` does (FreeCAD's own "Writing of STEP failed"
  for a missing folder said nothing useful).

### Verified
- The judging of the new steps, on made-up failures and on the real results of the tool calls for all three scenarios
  with FreeCAD 1.0.0, Gmsh 4.12.1, Elmer 26.2.1 and ngspice 42 (`tests/v023-eval.test.ts`).
- **Not run**: the scenarios themselves with Codex — that needs the owner's Codex account
  (`npm run scene:eval -- --only workflow,coupling,animation`).

## [0.22.0] — Unreleased

Engineering: sweeps of operating conditions. Docs: [SIMULATION.md](docs/SIMULATION.md#sweeps-v016).

### Added
- **`simulate sweep` over the study's own values**: a boundary's current, voltage, temperature, heat flux or flow, a
  convection boundary's coefficient or ambient temperature, or a heat source's power — by the boundary's id or name
  (`boundary`, `quantity`) or the source's id (`source`), in a `unit` of choice ("°C"). Solved on the same mesh at every
  value, plotted like a dimension sweep, and the study is set back afterwards.
- A sweep's plot leaves out the swept value itself (a current sweep has no "current" panel).

### Verified
- With FreeCAD 1.0.0, Gmsh 4.12.1 and Elmer 26.2.1 (`tests/v022-operating-sweep.test.ts`): rise ∝ I² over 100–300 A at
  constant resistance; a 20 K shift with the air's temperature; a heat source's 1/3/5 W against P/(hA) (within 0.05 K);
  a value a condition cannot take reported at that value; the study's value restored.
- Not verified: real Codex or Claude Code sessions.

## [0.21.0] — Unreleased

Engineering: two-way electro-thermal coupling. Docs: [SIMULATION.md](docs/SIMULATION.md#two-way-coupling-v021).

### Added
- **`simulate set_physics { coupling: "two-way" }`**: in an electro-thermal study every conductor's resistivity follows
  its temperature (ρ = ρ₂₀·(1 + α·ΔT)) and Elmer iterates the electrical and the thermal solution to agreement, in
  steady and in transient runs. The resistance, losses and temperatures reported are those at the temperatures found.
- Temperature coefficients of resistance in the material library where a standard fixes them (copper, the aluminiums,
  silver, gold) and `temperature_coefficient` on `set_material`; a conductor without one is refused for a two-way study
  rather than given a guessed value.

### Changed
- "Two-way coupling" leaves the list of what Aion refuses; temperature-dependent *thermal* properties are still refused.

### Verified
- With FreeCAD 1.0.0, Gmsh 4.12.1 and Elmer 26.2.1 (`tests/v021-two-way.test.ts`): R(100 °C)/R₂₀ = 1.3144 as the
  closed form; a self-heating bar's rise 50.05 K one-way and 62.30 K two-way (62.31 K in closed form); its rise after
  one time constant 39.37 K (39.39 K).
- Not verified: real Codex or Claude Code sessions.

## [0.20.0] — Unreleased

Animation logic: a model's clips follow Aion's states. Docs: [MODEL-LIBRARY.md](docs/MODEL-LIBRARY.md#animation-logic-v020).

### Added
- **`show_model { animation: "auto" }`**: a model's own clips play by Aion's state — idle, listening, thinking,
  working, responding, complete, error — found by their names ("Idle", "Thinking_01", "Armature|Talk") or named in the
  model's sidecar (`"states"`). The bundled Fox surveys when idle, walks when thinking and runs when working.
  Deploying an animation is exporting a clip with the right name.
- A change of state swaps the clip in place on the same particles (the model is not formed again), with a 0.45 s
  hand-over; a state without a clip plays the idle clip; a model with no state clip is refused with what to do.

### Verified
- `tests/v020-states.test.ts` (8): naming, manifest choices, fall-backs, the bundles being the same particles, an FBX
  with a sidecar, hub validation, the hand-over. `npm run smoke -- --only=models`: Survey → Run → Walk with Aion's
  state in the canvas renderer (see the correction in 0.25.0).
- Not verified: a character animated for this; real Codex or Claude Code sessions.

## [0.19.0] — Unreleased

Engineering: patterns and mirrors in CAD. Docs: [FREECAD.md](docs/FREECAD.md#what-can-be-modelled).

### Added
- **Hole patterns**: `add_holes` takes `bolt_circle` (diameter, count, centre, start angle) or `grid` (rows, columns,
  spacing) besides corners and positions. Each hole stays an ordinary hole.
- **`cad_model { action: "pattern" }`**: a body repeated in a row or around an axis, as FreeCAD's own array object —
  the copies follow the body, and the pattern has `Count`, `Spacing` / `Step` or `Angle` as parameters.
- **`cad_model { action: "mirror" }`**: the image of a body in a principal plane, joined with it into one symmetric
  part or alone; the image follows the body.
- Deleting a pattern or a symmetric part gives its body back.

### Verified
- With FreeCAD 1.0.0 (`tests/v019-patterns.test.ts`): volumes and positions of bolt-circle and grid holes; a row and a
  ring following their source; parameters, undo, delete; the file reopened by another FreeCAD process. With Gmsh and
  Elmer: a finned heat sink solved as one conformal model (83.9 °C against 252.6 °C for the bare base). In the real
  renderer: `npm run smoke -- --only=cad`.
- Not verified: real Codex or Claude Code sessions.

## [0.18.0] — Unreleased

Engineering: heat over time. Docs: [SIMULATION.md](docs/SIMULATION.md#over-time-v018).

### Added
- **Transient thermal and electro-thermal runs**: `simulate set_physics { duration, steps?, initial_temperature? }`
  solves the heat equation over time from a uniform start (implicit BDF2 in Elmer; `steady: true` goes back). `run`
  shows the hottest and coldest temperature over time as a curve, says whether the part has settled or is still
  heating (with the rate and the heat still being stored), and never presents an unsettled end as the steady state.
- Specific heats in the material library (typical handbook values) and `heat_capacity` on `set_material`; a material
  that cannot store heat is refused for a transient run with what is missing. Time and specific-heat units.
- A plot card can name its detail lines (`about`), so a field study's plot says "Show how it was solved".

### Changed
- "Transient analysis" leaves the list of what Aion refuses; time-varying loads and transient electrical effects are
  still refused.

### Verified
- With FreeCAD 1.0.0, Gmsh 4.12.1 and Elmer 26.2.1 (`tests/v018-transient.test.ts`): a copper cube cooling in air
  follows the lumped-capacitance law (τ = 229.5 s) within 0.07 K over 600 s, settles at the air's temperature, and the
  steady solve returns. `npm run smoke -- --only=sim`: an electro-thermal busbar from 25 °C, the curve in the real renderer.
- Not verified: real Codex or Claude Code sessions.

## [0.17.0] — Unreleased

Engineering: a circuit's losses heat the part. Docs: [SIMULATION.md](docs/SIMULATION.md#from-a-circuit-v017).

### Added
- **`circuit` on `simulate set_source` and `set_boundary`**: a heat source (or a `heat_flow` face) takes what a
  component of the simulated circuit dissipates — the mean of `p(X)` over the transient, or its operating-point value —
  and a `current` terminal the RMS of `i(X)`. Only values the last circuit run measured; a component that delivers
  power, an unmeasured probe or an AC run is refused with what to do. The study stores a plain number and says where
  it came from.

### Fixed
- The closed forms in the v0.15 and v0.16 thermal tests used pure aluminium's conductivity (237 W/(m·K)) where the
  material library's aluminium is 6061-T6 (167): they passed only inside their tolerance. They now use 167, and the
  sweep's tolerance is 0.01 K instead of 0.05 K.

### Verified
- With ngspice 42, FreeCAD 1.0.0, Gmsh 4.12.1 and Elmer 26.2.1 (`tests/v017-coupling.test.ts`): a PWM heater's
  11.99 W and 1.414 A RMS; a plate heated by that power to the closed-form temperature; a copper bar carrying that
  current losing I²R (within 0.1 %); the refusals.
- Not verified: real Codex or Claude Code sessions.

## [0.16.0] — Unreleased

Engineering: parameter sweeps. Docs: [SIMULATION.md](docs/SIMULATION.md#sweeps-v016).

### Added
- **`simulate { action: "sweep" }`**: one dimension of the CAD model through 2–12 values, the study solved at each
  (FreeCAD recompute → Gmsh → Elmer), and what the solver found plotted against the dimension on a real axis — a panel
  per quantity that changes, a row per value. Resumable across tool calls and MCP servers (`sweep {}` continues); the
  model is set back to its value afterwards; a value the model or the solver refuses is reported at that value.

### Verified
- With FreeCAD 1.0.0, Gmsh 4.12.1 and Elmer 26.2.1 (`tests/v016-sweep.test.ts`): a busbar's length sweep gives L/(σA)
  at every value (within 0.1 %), a plate's thickness sweep the closed form (within 0.01 K); interruption and
  continuation, a refused value, cancellation. `npm run smoke -- --only=sim`: the sweep's plot card in the real renderer.
- Not verified: real Codex or Claude Code sessions (whether the host continues a sweep on its own).

## [0.15.0] — Unreleased

Engineering: work starts from the parts you already have. Docs: [FREECAD.md](docs/FREECAD.md#existing-parts-v015).

### Added
- **`cad_model { action: "import_part" }`**: a STEP, IGES or BREP file joins the document as solid bodies — a STEP
  assembly as one body per part, in place, with the file's own names. Imported bodies are moved, drilled, pocketed,
  combined, filleted, exported and simulated like bodies made in Aion; with no document open the import starts one.
  Files without solids, unreadable files and oversized assemblies are refused with the reason.

### Verified
- With FreeCAD 1.0.0, Gmsh 4.12.1 and Elmer 26.2.1 (`tests/v015-import.test.ts`): names and volumes of a two-body
  STEP, holes and a union on imported bodies, undo, a STEP round trip, refusals, and a thermal simulation of the
  imported assembly (5 W in, 5 W out through the base; balance 5 × 10⁻⁷).
- Not verified: STEP files written by commercial CAD systems; nested sub-assemblies; real Codex or Claude Code sessions.

## [0.14.0] — Unreleased

FBX models: the animation pipeline. Docs: [MODEL-LIBRARY.md](docs/MODEL-LIBRARY.md#fbx-v014).

### Added
- **`.fbx` import** (`show_model { action: "import" }`, and the `my-models` folder): a character exported from Maya,
  3ds Max, Blender or Mixamo is converted once to a self-contained GLB — meshes (welded), skeleton and skin, shape
  keys and their animation, colours, embedded or neighbouring PNG/JPEG textures, and every take as a clip that
  `show_model {animation}` plays by name. Z-up files stand up. Deploying an animation is exporting an FBX.
- The FBX reader is its own runtime file (`runtime/aion-fbx.mjs`), loaded on the first `.fbx`; the MCP server is 271
  bytes larger.
- `scripts/models/fbx-fixture.py`: Aion's own FBX fixtures, written by Blender's exporter, with Blender's own vertex
  positions as the reference (`tests/fixtures/fbx/`).

### Fixed
- **Bent limbs from FBX rotation curves.** three.js's FBXLoader (0.182, still so in 0.187) reads the Y and Z rotation
  curves by the X curve's key index; exporters reduce keys per curve, so they came from the wrong keys (the Fox's legs
  and tail 6–15 % of its length off). Aion uses a copy (`src/vendor/three/FBXLoader.js`, MIT) with that routine
  rewritten; converted clips now match the original to 0.005–1 %.
- **FreeCAD not found by the verification scripts and real-toolchain tests** when it is not in a standard location:
  a backend given only extra variables ignored `AION_FREECAD` and `PATH`. (The MCP server was not affected.)
- `npm run runtime:check` now also compares `aion-sim.mjs` byte for byte (it only checked that the file existed).

### Verified
- 7 FBX tests against Blender's reference positions (a 200° turn between two keys, a Z-up file, an animated shape
  key, a missing texture); the built server importing and playing an FBX over stdio; the Fox from FBX in the real
  renderer (canvas renderer, headless Chrome).
- With FreeCAD 1.0.0, Gmsh 4.12.1 and Elmer 26.2.1 installed in the development container, the 8 real-toolchain tests
  that were skipped there now run and pass (`cad:verify`; resistance, heat conduction and electro-thermal cases
  against closed forms).
- Not verified: FBX files from Maya, 3ds Max, Mixamo or motion capture; ASCII FBX; real Codex or Claude Code sessions.

## [0.13.0] — Unreleased

Circuit simulation with ngspice. Docs: [CIRCUIT.md](docs/CIRCUIT.md).

### Added
- **`simulate { action: "circuit" }`**: the host writes a circuit as data — resistors, capacitors, inductors and couplings,
  sources (DC, AC, sine, pulse, piecewise), diodes, switches, MOSFETs, BJTs, op-amps, controlled sources — and one
  analysis (`op`, `dc`, `ac`, `tran`); **ngspice** on the user's machine solves it. No new tool (+113 B of metadata).
- **Readings**: time-weighted mean and RMS, extremes, peak-to-peak ripple and the repetition frequency of a transient;
  the low-frequency level, a peak, the −3 dB corner and the 0 dB crossing with its phase margin of a response.
- **A plot card**: panels by unit over one axis (gain and phase over a logarithmic axis), a legend, a read-out that
  follows the pointer or the arrow keys across every panel, the readings in words, and the circuit as Aion understood it.
- **The bench**: the last circuit is kept; `set: { "L1": "47 uH" }` changes it in place and the result carries the
  readings before.
- **Data, never netlist text**: Aion writes the netlist from checked ids and numbers only (no `.control`, `.include` or
  `.lib`; values in plain exponent notation, with `M` read as mega before ngspice could read it as milli), starts ngspice
  without a shell or start-up scripts in a directory of its own, and stops it at 60 s.
- What cannot be solved is said: a node with no DC path (a warning on the result), a loop of ideal sources, no
  convergence, no solver installed — never an estimate.
- `tests/v013-circuit.test.ts` (9), `tests/v013-circuit-real.test.ts` (6, the real ngspice against closed forms; CI now
  installs ngspice), `npm run smoke -- --only=circuit` (a buck converter and a Sallen–Key filter in the real renderer).

### Changed
- The Skill no longer says a circuit cannot be computed: circuits go to `simulate`; what no solver here covers
  (magnetic and electric fields, flow, stress, transient heat) is still said plainly. A generated scene that asks for a
  circuit simulation is pointed to `simulate`.
- Tool metadata, Full: 58,953 B → 59,066 B.

### Notes
- Semiconductors and the op-amp are generic models; no vendor model files, raw SPICE or subcircuits. Not verified: a
  real host session writing circuits from natural language; ngspice on macOS and Windows; versions other than 42.

## [0.12.0] — 2026-11-28 (merged, #22)

Views of work: a plan, a chart, a test tally. Docs: [WORK-VIEWS.md](docs/WORK-VIEWS.md).

### Added
- **A plan** (`show_artifact` `type: "plan"`, `steps`): where a longer task stands, each step with a mark and its word;
  shown again with the same title it updates in place — the card stays, the body does not turn to it again.
- **Charts** (`show_artifact` `type: "chart"`, `chart`): `bar`, `line` or `share` (one whole in up to six parts), drawn by
  Aion from numbers and labels — never markup. Scales in clean steps, thin marks, a legend for several series, a hover
  and keyboard read-out, and a table of every value. A chart is checked in the tool and again in the hub; a refusal
  says what to fix. No pie, no second axis.
- **A test tally** (`show_result` with `tally`): passed, failed and skipped as a thin bar and in words.
- Colours checked as a set on the card's own surface (colour-vision deficiency, contrast); states never by colour alone.
- Skill: three rows under *Presenting work* and `references/work.md` — a chart is only of numbers the host really has.
- `tests/v012-work.test.ts` (9) and `npm run smoke -- --only=work` (the five cards in the real renderer).

### Changed
- Tool metadata, Full: 57,561 B → **58,953 B** (`show_artifact` +1,166 B, `show_result` +226 B); no new tool. The work
  views are core tools: Focus is 20,051 B.
- The changelog's headings say where each version stands (merged, and by which pull request).

### Notes
- Not verified in a real Codex or Claude Code session: when the host reaches for a plan or a chart.
- Cards only (the particle body does not form a chart); no stacked bars, logarithmic scales or true time axes.

## [0.11.0] — 2026-11-28 (merged, #21)

Aion no longer assumes its host is Codex; a Claude Code package (preview). Docs:
[HOST.md](docs/HOST.md#v011-hosts-other-than-codex--claude-code-preview).

### Added
- **The host is data** (`src/core/host.ts`): Codex, Claude Code, or an MCP client Aion does not know — its name where
  the user must be told it, and what it offers. The server takes it from `AION_HOST`, then from the host's own
  environment (`CLAUDE_PLUGIN_ROOT`), otherwise Codex, as before.
- **Claude Code package** (preview): `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` at the repository
  root, a hooks file for Claude Code's events (`plugins/aion-presence/hooks/claude-code.json`), the plugin data directory
  from `CLAUDE_PLUGIN_DATA`, and the public hosts Aion may contact declared as `network.hosts` (a test holds them equal
  to the server's allowlist). `/plugin marketplace add FulongLi/Aion-Presence-Plugin`, `/plugin install
  aion-presence@spirit-connect`. Codex's own files are untouched.
- The hook interpreter recognises Aion's own tools under Claude Code's naming
  (`mcp__plugin_aion-presence_aion-presence__…`), so presenting is not shown as work.
- `tests/v011-host.test.ts` (8); `npm run smoke -- --only=welcome` checks the host-named welcome in the real renderer.

### Changed
- **What the model reads names no host**: the server's instructions ("Aion is your visual presence…", 80 B, were 83),
  `set_presence_state`, `show_result` and the Skill address the agent as "you". The Skill tells it to name what it really
  is when asked ("Codex [or: Claude, in Claude Code — whichever you are]") and how to find Aion's tools under either host.
- **What the user reads names the real host**: Aion's window is opened with `&host=<id>` when the host is not Codex (only
  a host Aion knows is accepted), so the welcome says "powered by Claude Code"; "restart Codex" becomes the host's name.
- Codex Voice Sync is refused plainly where the host has no spoken voice (`voice-unavailable`).
- The User-Agent Aion sends to public data sources says "agent plugin" instead of "Codex plugin".

### Notes
- Checked with the real Claude Code CLI (2.1.332): validation, installation from a local marketplace, and that the MCP
  server connects. **Not** verified in a real Claude Code session: skill loading, tool choice, the hooks firing, GitHub
  installation, macOS and Windows.
- Under Claude Code the plugin is the whole repository (about 89 MB installed, 67 MB of it `docs/media`); why, and the
  remedy, are in HOST.md. There is no interrupt signal and no host voice there.
- Under Codex, the tool list is unchanged apart from two descriptions' wording; the budget is 57,561 B (Full; 89 B less).

## [0.10.0] — 2026-11-28 (merged, #21)

Profiles: one Aion, set up for where it is used. Docs: [PROFILES.md](docs/PROFILES.md).

### Added
- **Profiles.** A conversation is given only the groups of tools its setting needs: **full** (everything, the default,
  32 tools, 57,650 B by Codex's measure), **focus** (a quiet body beside the work: 12 tools, 18,688 B), **learning** (for
  learners and children: no CAD or simulation, 30 tools) and **engineering** (CAD, simulation, models, scenes, pictures:
  25 tools, 41,263 B). Every tool is in the core or in exactly one of eight groups (`src/core/profiles.ts`).
- **Switching**: "Switch to the learning profile" → `open_presence` with `profile`, saved in `settings.json`; it applies
  from the next conversation and Aion says so. `AION_PROFILE` fixes the profile for an installation (`profile-fixed` when
  asked to change it). `open_presence` reports the profile, what it leaves out, and the next conversation's profile.
- **Skill**: a *Profiles* section and one reference per profile (how to speak and what to choose there, what is off, how
  to switch). The Learning guidance covers speaking to a child, suitability and not asking for personal details — and
  says plainly that Aion has no content filter of its own.
- `npm run mcp:budget` lists every profile's size. `tests/v010-profiles.test.ts` (6).

### Changed
- `set_audio_visualizer` is registered on its own (sound is part of every profile); Full's tool list and order are
  unchanged apart from `open_presence`'s new `profile` parameter (+212 B).

### Notes
- A profile is not a safety boundary, and the window's first-run welcome is not yet profile-aware (see the limits in
  PROFILES.md). Not verified against a real Codex session.

## [0.9.3] — 2026-11-28 (merged, #20)

Room in the tool budget, and housekeeping. Docs: [MCP-TOOLS.md](docs/MCP-TOOLS.md#v093-room-in-the-budget).

### Changed
- **`show_glyph`** is one tool for the clock, a number, a symbol and an emoji (`kind` and `value`), replacing `show_clock`,
  `show_number`, `show_symbol` and `show_emoji`: the same validation and the same visuals. With the retired alias below,
  Aion has **32 tools** (were 36) and uses **57,438 B** of Codex's 64,000 B (was 59,986 B, 14 B under the target).

- **The MCP server is split by tool group** (no behaviour change): `src/host/mcp/server.ts` was one 1,984-line file whose
  single function registered every tool; it now assembles `mcp/tools/` (`presence`, `objects`, `pictures`, `geo`, `music`,
  `animation`, `cards`, `cad`, `sim`, `basics` — the largest 341 lines) over a shared tool context (`mcp/context.ts`). What a
  host receives (tools/list with its order, the resource, the instructions) is byte-identical before and after.

- **The Skill is smaller: 59,042 B → 42,054 B.** `SKILL.md` keeps who Aion is, each domain's trigger, one first request
  and every honesty rule; the detail of routes, music, sound, writing, animations, storytelling, interactive cards and
  the model library moved, word for word, into `references/` (eight new files), and the how-to-work rules of FreeCAD,
  simulation and generated scenes into their existing references. Nothing was dropped: every line of the old file is
  in the main file or a reference. Tests bound the main file (44,000 B) and check the split; `plugin:validate` refuses
  an unlinked or missing reference. [DEVELOPMENT.md](docs/DEVELOPMENT.md#the-skill-and-its-references)

### Removed
- `show_visual_form`, the v0.1 name of `show_form` (identical behaviour; nothing has taught it since v0.2).

### Fixed
- The route tests reached the real place finder for two towns the offline gazetteer lacks and failed without a network;
  they now answer those lookups themselves.
- README named v0.8.0 as the current version and did not mention the model library.

### Notes
- Not verified against a real Codex session: that Codex chooses `show_glyph` from natural language as it chose the four
  tools, and that it reads a domain's reference when the domain first comes up (as it has for FreeCAD, simulation and
  scenes since v0.5.1). The Skill and the unit tests cover the mapping; a real-Codex run needs the owner's account.

## [0.9.2] — 2026-11-12 (merged, #19)

The user's own models folder. Docs: [MODEL-LIBRARY.md](docs/MODEL-LIBRARY.md#the-users-own-models-folder-v092).

### Added
- **`~/.aion-presence/my-models/`**: model files dropped there (`.glb`, `.gltf`, `.obj`, `.stl`, top level or one folder
  down, each with an optional `<file>.aion.json` for name, category, author, licence and rights) are imported into the
  library automatically, re-imported when they change and removed when deleted. The folder is outside every plugin host's
  data directory, so each Aion install on the machine sees the same models and plugin updates never touch them. Imports
  stay `local` (never bundled, never uploaded); a file that cannot be imported is named by `show_model action find`.
  `AION_MODELS_DIR` moves it. No new tool and no tool-metadata change.
- `tests/v092-shared-models.test.ts` (4): location, import with sidecar rights, two installs sharing one folder, change,
  replacement, deletion, bad files and sidecars, an absent folder, adoption of a hand-imported copy, concurrent requests.

### Notes
- v0.9.1 had not reached `main` (PR #18 was merged before its v0.9.1 commits were pushed); this version carries it.
- Koromon and Agumon (third-party designs) stay out of the repository; on the owner's machine they now live in the
  models folder, so every install finds them.

## [0.9.1] — 2026-11-12 (merged, #19)

Full particle bounds and non-humanoid animation. Report: [docs/v0.9.1/REPORT.md](docs/v0.9.1/REPORT.md).

### Fixed
- **Animated models clipped** (the running Fox's nose and tail tip cut flat): particle bundles quantized every animation
  frame over the rest pose's range and clamped what lay beyond it (up to 0.165 units on the Fox's Run). Bundles are now
  quantized over the extent of every frame; converter version 2 rebuilds cached bundles. Root-cause analysis, before/after
  captures and a regression test.

### Added
- glTF **morph targets** (POSITION deltas with node, mesh or animated weights), evaluated before skinning; joint and morph
  counts in model info.
- **Clip control**: `control_animation` pauses, resumes, replays and changes the speed (0.25–2.5×) of a model's own clip,
  in place. No new tool (59,986 B by Codex's measure).
- **Rig builder** (`scripts/lib/rig.ts`): skinned parts, soft joints, morph targets, looping clips, leg IK, a soft-body
  bounce. **Lumen** is now rigged with squash/stretch and a "Bounce" clip (the bundled soft-body fixture).
- `scripts/models/playback.ts`: models through the real renderer — frames, GIFs, frame-time percentiles per detail level
  and tier, load times, viewport checks (views, zoom, window sizes, fullscreen transitions); the Fox before/after.
- Koromon and Agumon evaluated **locally only** (git-ignored `local-models/`, third-party designs): a bounce with landing
  compression, a bipedal walk with arm swing and tail follow-through, both through Aion's renderer.
- `tests/v091-animation.test.ts` (8): the bundle regression, morph targets, attachment without tearing and seamless loops
  for a soft body and a tailed biped, leg IK, Lumen's clip, clip control.

## [0.9.0] — 2026-11-08 (merged, #18)

The 3D Particle Model Library: Aion converts external 3D models into its own particles and becomes them — formed out of
the sphere, in the model's colours or Aion's silver, morphing from one model straight into the next, with the model's own
animation. Branch `feat/v0.9-particle-model-library`. Details: [docs/MODEL-LIBRARY.md](docs/MODEL-LIBRARY.md),
[docs/MODEL-CATALOGUE.md](docs/MODEL-CATALOGUE.md).

### Added
- **`show_model`** (one action-based tool for every model, 36th): show a model by name or id ("another one": the next
  character), `colors` original/silver (in place), `animation` (one of the model's own clips, or stop), `action` find,
  import (a file the user downloaded: .glb, .gltf, .obj + .mtl, .stl) and remove. A model that is only catalogued or
  unknown is refused with its references and the import path; nothing else is shown instead. `set_scene_view` turns
  models too.
- **Model core** (`src/visual/models/`, pure): a glTF 2.0 reader (accessors with strides, normalization and sparse
  values, strips and fans, node TRS, skins evaluated in any pose, animation channels with step/linear/slerp/cubic spline,
  materials incl. spec-gloss and texture transforms), OBJ/MTL and STL readers, a GLB writer, a strict JPEG decoder
  (baseline and progressive, restart intervals, scaled decoding), normalization, a triangle BVH, the area-weighted sampler
  (seeded, colour-detail share, hidden-surface removal by ray escape, alpha cut-outs, baked light), point correspondence
  with the sphere, animation baking, the particle bundle (`application/vnd.aion.particles`), the versioned manifest
  (`aion.model/1`) with its rights rules, and the registry (names, aliases in other languages, Pokédex numbers, typos).
- **Model library** (`src/host/models/`): bundled models from the plugin, the user's imports in the plugin data
  directory (validated and converted once at import; duplicates detected), a particle cache keyed by file hash, detail,
  clip and converter version; removal of imports.
- **Bundled models**: Lumen, an original test character (`scripts/models/make-originals.ts`), and the Khronos Fox
  (CC0 model, CC BY 4.0 rigging and animation; Survey, Walk, Run), credited while formed and in THIRD-PARTY-NOTICES.
- **Pokémon catalogue** (`assets/models/catalogue/pokemon.json`): fan-made models found through Sketchfab's public search
  API — references only (author, URL, licence and what it permits, the design's owner, size, date), never bundled or
  downloaded; suspected game rips marked restricted. `npm run models:discover`, `models:catalogue`.
- Scripts: `models:originals`, `models:import`, `models:measure`, `models:demo`; smoke section `models` (both renderers);
  `tests/v09-models.test.ts` (24 tests).

### Changed
- **Renderer**: each grain's target is one vec4 (place + writing key) and a look vec4 (own colour + tone); a third buffer
  holds the previous target for model → model morphs (`crossWeight`/`crossTarget`), mirrored in the canvas fallback, which
  also draws a model's colours. Compute stays at 7 of WebGPU's 8 storage buffers.
- **Visual Action controller**: a formed model is replaced by the next model while formed (`crossing`, 2.2 s); anything
  else still returns through the sphere.
- `src/host/resolver/png.ts` takes its limits as a parameter (textures may be larger than map tiles).
- Tool metadata: the legacy alias `show_visual_form` no longer repeats `show_form`'s parameter descriptions, and the
  shared `hold_seconds` hint no longer repeats the range its schema states — 36 tools, **59,992 B** by Codex's measure,
  inside the 60,000 B target.

## [0.8.0] — 2026-10-23

Engineering Simulation Foundation: real finite-element analysis of the FreeCAD model, operated by Codex, shown in an
interactive Simulation Card. Branch `feat/v0.8-engineering-simulation`. Details: [docs/SIMULATION.md](docs/SIMULATION.md),
[docs/SIMULATION-CARD.md](docs/SIMULATION-CARD.md).

### Added
- **`simulate`** (one compact, action-based tool, 35th): studies on the FreeCAD geometry — create, inspect, physics,
  materials, boundary conditions, sources, mesh, validate, run, results (with probes), show, sync, compare. Analyses:
  stationary current conduction (DC), steady-state heat conduction, and sequential electro-thermal coupling (Joule heat
  from the electrical solution as the thermal source). Unsupported analyses (transient, AC, temperature-dependent
  properties, radiation, flow, stress…) are refused, never estimated.
- **Simulation Core** (`src/sim/`, no Aion dependency): the versioned study schema (`aion.sim.study/1`), explicit SI unit
  conversion, a nominal material library with its basis, face selectors (sides, features, picks, points, "remaining"),
  binding with stale-reference detection after CAD changes, pre-solve validation (errors, warnings, defaults; floating
  conductors and thermally isolated bodies caught), Gmsh and Elmer input generation, VTU reading, results (terminal
  currents, resistance, losses, extrema, heat balance, probes), the field bundle for the card, sections.
- **Adapters** (`src/host/sim/`): Gmsh and Elmer discovery and version checks (FreeCAD's bundled gmsh; `~/.aion-sim/elmer`;
  Homebrew; PATH; `AION_GMSH`, `AION_ELMER`), a detached job runner (`runtime/aion-sim.mjs`: mesh → ElmerGrid →
  ElmerSolver → results, stages in `status.json`; long runs outlive a tool call), persistent studies in the plugin data
  directory, the service behind the tool. A zero exit code is never trusted: logs, face numbering and result files are
  checked.
- **FreeCAD worker** `sim_geometry`: the visible solids made conformal (touching bodies share faces; overlaps refused), a
  BREP and a face table (solids, body, feature, surface, area, centroid, outward normal) written inside the simulation
  workspace only. The preview's face → feature attribution is shared (unchanged behaviour).
- **Simulation Card** (`simulation` 1.0.0, Card 2.0): the setup (faces coloured by their conditions, a face picked for
  `"$selected"`) and results — colour-mapped fields with a legend (units, range, source), six colour maps, bands, mesh and
  edges, vectors, sections through the tetrahedra, probes that state their method; a new asset kind `field`
  (`application/vnd.aion.field`), validated by the hub and the card.
- `scripts/sim/build-elmer.sh`: builds Elmer 26.2.1 from its official source into `~/.aion-sim/elmer` without sudo (macOS;
  micromamba + conda-forge toolchain). `npm run sim:verify`: the analytic benchmarks with timings.
- Tests: `tests/v08-sim.test.ts` (22 unit), `tests/v08-sim-real.test.ts` (7, real FreeCAD + Gmsh + Elmer against
  analytic references), `npm run smoke -- --only=sim` (real renderer), scenario L in `npm run scene:eval` (real Codex).

### Changed
- The hub accepts an interactive card's asset only of a kind its manifest lists (`model` for GLB, `field` for field
  results), by the asset's validated type.
- Tool-metadata target raised from 59,000 B to **60,000 B** (Codex's measure with `simulate`: 59,555 B of 64,000 B; all
  35 tools exposed) — for the owner's review ([MCP-TOOLS.md](docs/MCP-TOOLS.md#v08-one-compact-tool-for-simulation)).
- Skill: an "Engineering simulation (FEM)" section and `references/simulation.md`; the skill's description mentions FEM.
- README: the simulation line, optional tools, the documentation row; the stale version line corrected.

## [0.7.0] — 2026-10-22

A spoken first-run welcome, and FreeCAD as a real parametric CAD backend. Branch `feat/v0.7-spoken-welcome-freecad`.
Details: [docs/FREECAD.md](docs/FREECAD.md), [docs/HOST.md](docs/HOST.md#v07-the-spoken-welcome).

### Added
- **FreeCAD backend** (`cad_model`, one tool): Codex creates, opens and changes native `.FCStd` documents in the user's
  own FreeCAD (1.0+, found automatically or via `AION_FREECAD`), through a fixed worker script run by FreeCAD's
  `freecadcmd` over pipes (no port, no code from Codex or cards). Primitives, holes (parametric: they follow a box's
  size), constrained sketches, pads, pockets, booleans, fillets and chamfers (edge rules that survive changes),
  parameters, moves, visibility, appearance, delete, undo/redo, save (never over another file), STEP/STL export, a
  single-writer hand-off to the FreeCAD application and reload. Every change is a FreeCAD transaction, recomputed and
  checked; a failure is aborted and the previous valid model stays. Documents persist: each revision is saved in Aion's
  workspace, so a new MCP server (Codex may start one per turn) or a restart carries on, and undo/redo restore saved
  FreeCAD states. Without FreeCAD, `cad_model` says how to install it and nothing else changes.
- **FreeCAD → Aion**: each confirmed revision is tessellated per face, each face assigned (by geometry) to the feature
  that made it, and shown as a validated GLB in the CAD viewer — the selected hole is `Hole2`, FreeCAD's own id; "this
  part" is `"$selected"`.
- **Spoken welcome**: the first time Aion's window opens, Aion speaks four short sentences (English or Chinese) with an
  on-device system voice while its body takes the answering field (semantic, with each sentence's real onset — not lip
  sync). Skip, Replay, captions, "?" for the three examples; "Listen to the welcome" when the browser needs a click; a
  few lines of text when no on-device voice exists. It waits for Codex to finish answering, stops for a new turn or a
  visual, and is remembered only with a real outcome (`welcome-complete` records it).
- `tests/v07-welcome.test.ts`, `tests/v07-cad.test.ts` (unit, mocked backend, and real FreeCAD scenarios A–G);
  `npm run cad:verify`; `npm run welcome:speech`; smoke sections `welcome` (spoken) and `cad`; `scene:eval` scenario K
  (FreeCAD through the real Codex — its first run found that a new MCP server per turn lost the documents).

### Changed
- The welcome panel is gone: a title, a caption and small controls beneath the body. Codex no longer introduces Aion
  when the window speaks the welcome (Skill, `open_presence` result).
- CAD viewer 1.1.0: revisions of a document replace each other in place (camera, selection, hidden parts kept; a lost
  selection is reported), the card reports `document`/`revision`, and a `status` command shows FreeCAD's progress.
- The "Aion never speaks" rule has one documented exception: the fixed welcome, with an on-device voice
  (`tests/apiIndependence.test.ts`).
- Tool metadata: 34 tools, 58,636 B by Codex's measure; the internal target moves from 57,600 B (10 % inside Codex's
  64,000 B) to 59,000 B (≈ 8 %) for the one compact `cad_model` tool. All tools stay exposed.

## [0.6.0] — 2026-10-22

Route Explorer, Aion's own window and a first-run welcome. Branch `feat/v0.6-route-explorer-onboarding`. Details:
[docs/ROUTE-EXPLORER.md](docs/ROUTE-EXPLORER.md), [docs/HOST.md](docs/HOST.md#v06-aions-own-window-and-the-first-run-welcome).

### Added
- **Routes** (`plan_route`): real walking, cycling and hiking routes between places and waypoints, planned by a routing
  service over OpenStreetMap — by default FOSSGIS e.V.'s public Valhalla (one request a second, identified, coordinates
  only), or the user's own Valhalla, or OpenRouteService with the user's key. Follow-ups change the route on show
  (reverse, mode, waypoints, clear); failures say why and nothing is drawn. Codex never supplies route coordinates.
- **One geographic state**: a validated `GeoRoute` (`src/visual/geo/route.ts`) kept on the card with revisions, drawn by
  both views; elevation sampled along the real path from the AWS Terrain Tiles (smoothed, with hysteresis; rounded).
- **The route on the particle terrain**: a luminous line resting on the relief, A and B, the card's highlight, section
  and pointer at the same places. The terrain on show is reused when the route fits it; otherwise the route's own
  surroundings form. Changing or removing a route never re-forms the terrain.
- **Route Explorer card** (Card 2.0, `route-explorer` 1.0.0): OpenStreetMap map (tiles fetched by the hub only as viewed,
  cached by OSM's policy, never by the card), the route, an elevation profile linked to the map and the body, the
  figures; commands `show`, `section`, `point-at`, `clear-highlight`. Bridge: `LOAD_ROUTE`, `CURSOR`, `TILE_REQUEST`,
  `LOAD_TILE` under two new capabilities.
- **First-run welcome**: a short introduction with three example requests (copy to use), Get started / Skip, shown once
  per installation (`welcome-complete` in the plugin data) and again on request (`open_presence` `welcome`).
- `npm run route:verify` (the acceptance scenarios against the real service); smoke sections `welcome` and `v06`;
  `scene:eval` scenarios `journey` and `routes`; `tests/v06.test.ts`.

### Changed
- **Aion opens in its own window by default**, also in hosts that render MCP Apps; embedded only with `surface:
  "embedded"` (or `AION_PRESENCE_SURFACE=embedded`). An embedded view says so while Aion is in its own window.
- Several conversations asking to open Aion at once open one window (a hub-wide launch guard).
- Closing a route's card keeps its terrain; `mark_map` works on a route's terrain.
- Tool metadata: 33 tools, 57,536 B by Codex's measure (target 57,600 B): shared marker, hold and portrait parameter
  descriptions were shortened to make room for `plan_route`, with no change of meaning.

## [0.5.2] — 2026-10-19

Regression fix: terrain (and eight other tools) missing from Codex conversations. Branch `fix/v0.5.1-terrain-regression`.
Details: [docs/MCP-TOOLS.md](docs/MCP-TOOLS.md#v052-the-terrain-regression).

### Fixed
- **`show_terrain` is available again in Codex.** Codex 0.163 charges each tool of a plugin's MCP server its model
  spec *plus the server's instructions* (cut at 1,000 B, repeated on every tool) against a 64,000-byte budget shared by
  plugin servers, and silently hides the tools that do not fit. Aion's 1.27 KB of instructions made its 32 tools cost
  86.8 KB, so a new conversation got only the first 23 (`clear_presentation` … `show_music`): `show_number`,
  `show_portrait`, `show_result`, `show_scene`, `show_stroke_animation`, `show_symbol`, `show_terrain`, `show_text` and
  `show_visual_form` were hidden, although `codex app-server` listed all 32. The instructions are now one line (83 B;
  the guidance they carried is in the skill): Codex's measure is 57.2 KB, every tool exposed. Present since v0.4.5.
- `show_form`'s description fits Codex's 1,000-byte cut (its form-id catalogue is written compactly), so Codex sees it whole.

### Added
- Codex's own measure in `npm run mcp:budget` and the tests (`codexExposureReport`, held 10 % inside the budget);
  `npm run codex:tools` reports the Aion version Codex runs and how many Aion tools a new conversation gets;
  `npm run codex:verify` checks Codex's measure, and with `--live` reads `ALL_TOOLS` in a real Codex conversation.
- `terrain-unavailable` says which stage failed: the elevation service (timeout, unreachable, HTTP status), an invalid
  tile, or the height field.

### Changed
- The skill: a real place's terrain or map is never a generated scene; if a tool is missing from `ALL_TOOLS`, say so
  rather than substitute another visual.

## [0.5.1] — 2026-10-18

Generative experience refinement and project governance. Branch `feat/v0.5.1-generative-refinement` (PR #13).

### Added
- **Bounded scene repair**: a refused scene or patch lists every independent problem (up to 8) with a fix hint, and
  counts the attempt; the third refusal tells Codex to stop and say so, further invalid attempts are refused without
  details. `version` and `sceneId`, when missing, are filled in and said. Probable mistakes on a valid scene (radians,
  a near-zero spin, an unreadable scale) come back as `Check:` notes.
- **Visual styles** (`environment.style`: scientific, engineering, minimal, presentation, cinematic) — studio
  reflections, three-point lighting, soft shadows and a ground, chosen from the scene's intent when not named.
- **Material presets** (metal, steel, aluminium, copper, gold, brass, plastic, rubber, glass, matte, ceramic,
  emissive, pcb, ferrite).
- **Direct manipulation**: Move, Rotate and Scale tools (W/E/R) and Undo/Redo in the generated-scene card. A finished
  drag is proposed to the hub (Card Bridge `EDIT`) and becomes a validated, revisioned patch labelled "(by hand)"; the
  card shows it only once confirmed.
- **Hybrid body sync**: when a change alters a hybrid scene's shape, the particle body re-forms the new arrangement
  for a moment beside the card.
- Codex guidance: planning steps, common mistakes and worked examples (`references/scene-examples.md`, all validated by
  tests); an explicit rule for requests to *calculate* or *simulate*.
- `npm run scene:eval` — natural-language generation with the real Codex CLI, measured from request to confirmed render;
  `npm run scene` — drive a running Aion's scene by hand. Results: [docs/SCENE-GENERATION-TESTS.md](docs/SCENE-GENERATION-TESTS.md).
- Governance: this changelog, [CLAUDE.md](CLAUDE.md), a draft personal-use [LICENSE](LICENSE) (not yet legally
  reviewed; see [docs/LICENSING.md](docs/LICENSING.md)), and an optional GitHub star invitation in the README.

### Improved
- Camera framing fits the drawn shapes (sampled vertices), keeps grown or moved scenes in view without turning the
  user's own view, and sets clipping planes from the scene's size.
- Labels avoid each other (below, above, right or left of their object; hidden rather than stacked) and adapt to light
  backdrops; the selected object is tinted and outlined; the inspector is sectioned (transform, material, motion, facts).
- `oscillate` on `scale` with an `axis` swings that direction only (a surface's amplitude).
- Capability reports: shadows and studio lighting are supported; bloom and refraction are reported as approximated.
- README rewritten to be short; detail moved to docs ([FEATURES](docs/FEATURES.md), [DEVELOPMENT](docs/DEVELOPMENT.md),
  [PRIVACY](docs/PRIVACY.md), [MCP-TOOLS](docs/MCP-TOOLS.md), [HOST](docs/HOST.md)).

### Fixed
- three.js warnings for materials created with an undefined `side` or `blending`.

## [0.5.0] — 2026-10-16

### Added
- **Generative Visual Engine**: Scene IR (20 geometries, 8 declarative animations), strict validation, transactional
  patches with revisions, undo/redo/revert, Presentation Router 2.0 (body, card or hybrid with reasons), a particle
  adapter, and the `generative-scene` Card 2.0 application — through the existing card tools, no new MCP tool.
- Capability detection that refuses computed results Aion cannot produce and labels illustrations.
- A defined boundary for future CAD/solver backends.

## [0.4.5] — 2026-10-15 (tag `v0.4.5`)

### Added
- **Interactive Cards (Card 2.0)**: isolated, sandboxed applications beside the body with a validated bridge.
- The Earth–Moon system and a glTF/GLB CAD viewer.

### Changed
- Repository consolidated onto `main`.

## [0.4.4] — 2026-10-15

### Added
- The Chinese Writing Pack (9,574 characters, offline), a shared writing core for Chinese, English and music handwriting,
  the music education pack, and Figure 3.0.

### Fixed
- Tool discovery: tool metadata reduced from 302 KB to within Codex's budget, so every tool is listed.

## [0.4.3] — 2026-10-14

### Added
- Stroke-by-stroke writing, short figure animations on one Animation Core, Storyteller Mode, local photographs as
  portraits, and Codex Voice Sync.

## [0.4.2] — 2026-10-13

### Added
- The Music Library (engraved notation, playback with lit notes, lessons) and the audio-reactive presence, including the
  macOS audio bridge for Codex's voice.

## [0.4.1] — 2026-10-11

### Added
- Heritage portraits by default, redesigned Aion Eyes, maps with markers for any region, global terrain, and remembered
  colours.

## [0.4.0] — 2026-10-10

### Added
- Visual identity and expressive embodiment: Aion Eyes, Figure 2.0 gestures and explanation, heritage portraits and
  genuine 3D objects.

## [0.3.0] — 2026-10-02

### Added
- Embodiment as Codex's presence, the Presentation Router (body, card, hybrid), live listening and responding states,
  and immersive mode.

## [0.2.0] — 2026-10-01

### Added
- Parity with SCF Presence Realtime's presence, conversational embodiment, and a one-step install.

## [0.1.0] — 2026-10-01

### Added
- The first plugin: Aion Core, the particle renderer, the MCP state bridge and presence hub, lifecycle hooks, and the
  presence surface in embedded and companion modes.
