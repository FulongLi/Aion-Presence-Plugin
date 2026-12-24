# Sand on a vibrating plate: Chladni figures (v0.30)

Strew sand on a plate, make the plate sound, and the sand leaves the places that move and gathers where the plate
stands still — its nodal lines. Each frequency a plate answers has its own figure. Ernst Chladni showed this with a
violin bow in 1787; today it is done with a loudspeaker or a shaker under the plate. Aion does it with its own body:
the **particles are the sand**, and where they lie is computed from the physics of the plate.

```text
set_audio_visualizer { "mode": "plate" }                     "Show the sand on the plate for this music."
set_audio_visualizer { "mode": "plate", "frequency": 523 }   "What does the plate look like at 523 Hz?"
set_audio_visualizer { "plate": "drum" }                     "On a drum instead."
set_audio_visualizer { "mode": "auto" }                      "Back to normal."
```

![Six figures of the square plate and four of the drum head, real renderer](media/v0.30/figures.png)

![The sand strewn, a tone at 523 Hz, then 880 Hz](media/v0.30/plate.gif)

> v0.31: a figure can also be asked for by name — `show_form { "form": "chladni", "variant": "716-hz" }` — as one
> of the experiments of [PHENOMENA.md](PHENOMENA.md): the plate is then driven silently at that resonance, and how
> Aion listens is left as it was.

## What is computed

There is no table of pictures. For the frequency that sounds, Aion solves how the plate moves, and lets the sand go
where that motion leaves it.

**The plate** (`src/audio/chladni/plate.ts`), two of them:

| | Square plate (default) | Drum head |
| --- | --- | --- |
| What it is | aluminium, 240 mm square, 1 mm thick; edges free; driven at its centre — Chladni's own arrangement | Mylar, 305 mm across, 0.35 kg/m², at 2 kN/m; held at its rim; driven 40 % of the way out from its centre |
| Theory | Kirchhoff thin-plate theory | the wave equation on a membrane |
| Its modes | Rayleigh–Ritz (Ritz invented the method for this plate, 1909) in a basis of Legendre polynomials, 10 a direction; only modes symmetric about both axes and the diagonals can be moved from the centre | exact: J_m(α_mn r/a) cos mθ, with α_mn the zeros of the Bessel functions |
| Its figures are near | 104, 268, 523, 716, 1192, 1281, 1469, 1987, 2373, 2555, 2794, 3085 … Hz | 190 (no line: the fundamental), 302 (one diameter), 405 (two), 436 (a circle), 504, 554, 599, 664 … Hz — not a harmonic series |

**The motion at a frequency** is the plate's *forced response*: every mode answers the driver, the more the nearer
its own frequency is, limited by a little damping (0.8 % of critical). At a resonance the figure is that mode's;
between two it is the blend a real plate shows. How *hard* the plate moves is kept too: away from a resonance a plate
hardly moves at all.

**The sand** (`sand.ts`): each grain, each frame, hops a random way, as far as the plate's motion under it is large —
and not at all where that motion is below what lifts a grain. Nothing pulls the grains to the lines; they end there
because that is where hopping stops. A figure takes one to three seconds to form, as on a real plate.

**What drives it**: a frequency that is asked for (silently — no tone is played; the plate is driven as hard as it
takes, as one turns an amplifier up until the sand moves), or **sound**: the strongest partial of what is heard (the
analyser's FFT peak, refined between bins — a pure tone is found to within a hertz), followed in pitch, as loud as
the sound is. Driven by sound the plate moves only as much as it answers that frequency, so the sand jumps into a new
figure when the music comes near a resonance and lies still between — as it does on a real plate. Aion's own notes
work as the source: `play_music` a C5 (523.25 Hz) and the square plate draws its 523 Hz figure. In silence the sand
lies as it was left.

## How true it is

Computed, not measured. What is checked, and against what:

| Claim | Evidence |
| --- | --- |
| The square plate's frequencies | `tests/v030-chladni.test.ts`: the frequency parameters λ = ωa²√(ρh/D) for ν = 0.3 are 13.468, 19.596, 24.270, 34.801, 61.093 — the values of Leissa's *Vibration of Plates* for the completely free square plate — to 3 parts in 10 000, and the first dozen change by less than 1 in 10 000 with two more basis functions a direction |
| The drum's frequencies | the Bessel zeros 2.404826, 3.831706, 5.135622, 5.520078 … to 10⁻⁶; the overtone ratios 1 : 1.5933 : 2.1355 : 2.2954 : 2.6531 : 2.9173 |
| The figures have the plate's symmetry | every figure of the square plate is unchanged by its mirrors and its diagonal, to 10⁻⁵; the drum's (1,1) figure is still along the diameter across the driving axis |
| The sand ends on the lines | after four seconds of a tone, more than 95 % of the grains lie where the plate's motion is under 7 % of its largest, a region that is 5–30 % of the plate; another frequency, and four seconds later they have left it for the new figure |
| The sound is heard right | sine tones from 104 Hz to 5 kHz are found to within a hertz (or 0.2 %); of two partials the stronger is taken; noise has none |
| In the renderer | `npm run smoke -- --only=plate` (canvas renderer — no GPU where it ran): a figure at 523 Hz (100 % settled), then at 1987 Hz; a C5 that Aion plays is heard as 523.6 Hz and moves the plate; a drum; back to the sphere |

What it is not:

- **An ideal plate.** Thin, flat, uniform, perfectly free (or a membrane perfectly held), small motions, no air. A
  real plate's frequencies differ by a few percent with its alloy, its thickness and how it is held, and a real drum
  head by much more (the air loads it; timpani are far from this). The figures are the right family; the exact hertz
  are this ideal plate's.
- **The shaker** is a point force at the centre and nothing else; a real one adds its own mass and stiffness.
- **One partial.** A real plate answers every partial of a sound at once; Aion takes the strongest. With dense music
  the figure follows that partial; a clear figure needs a tone that stands out.
- **The sand** is a model of grains hopping, not a simulation of each bounce; its lines are as wide as the motion
  that no longer lifts a grain. A drum's grains are kept off its hoop (the outer 4.5 %), which an ideal held rim would
  otherwise cover with all the sand.
- **Not verified**: the WebGPU renderer on a real GPU; real Codex or Claude Code sessions; against a physical plate.

## Files

`src/audio/chladni/` — `linalg.ts` (quadrature, Legendre polynomials, a symmetric eigen-solver, Bessel functions),
`plate.ts` (the two plates), `sand.ts` (the grains). `src/render/sandPlayback.ts` moves the renderer's particles;
`src/audio/analyzer.ts` finds the strongest partial (`pitch`, `tonal`). The plate is the audio mode `plate`
(`src/audio/settings.ts`): the surface forms it while no other visual is on show, and a visual that is shown takes
its place until it ends.
