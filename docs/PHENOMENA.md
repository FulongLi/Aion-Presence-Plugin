# Experiments the particles perform (v0.31)

Aion's body is some thousands of particles. Some physics *is* some thousands of particles: the places an electron
might be found, electrons landing one at a time on a screen, iron filings on a sheet of paper, sand on a plate. For
these Aion does not draw a picture of the experiment — its particles **are** the things in it, and where they go is
computed from the physics.

```text
show_form { "form": "hydrogen atom" }                         "Show me hydrogen's electron cloud."
show_form { "form": "hydrogen atom", "variant": "2p" }        "What does a 2p orbital look like?"
show_form { "form": "double slit" }                           "Show me the double-slit experiment."
show_form { "form": "double slit", "variant": "watched" }     "And if you watch which slit it goes through?"
show_form { "form": "iron filings", "variant": "repel" }      "The field between two magnets that repel."
show_form { "form": "chladni", "variant": "716-hz" }          "A Chladni figure."
```

![Electron clouds 1s, 2p, 3d z², 3d xy, 4f z³; the double slit after 5 s, 12 s and at the end, then watched, then one slit; iron filings sprinkled, and tapped round a bar, unlike poles, like poles and a horseshoe — real renderer](media/v0.31/experiments.png)

![The 3d z² cloud turning; electrons building the fringes; filings tapped into a bar magnet's field](media/v0.31/experiments.gif)

## A library, not new tools

These are **forms** — the physics pack of the form library (`src/visual/forms/physics`), beside the Taoist symbols,
the constellations and the music signs. They are asked for by name through the tool that was already there,
`show_form`, in English or Chinese ("氢原子电子云", "双缝干涉", "磁力线", "克拉尼图形"); a `variant` chooses the state,
the arrangement or the figure. The tool's metadata grew by 14 B for all four (Aion's tools are within 200 B of the
budget Codex gives a plugin: see [MCP-TOOLS.md](MCP-TOOLS.md)). A further experiment is a module in `src/physics` and
an entry in the pack: no tool, no schema, no protocol change.

Three things the form library gained for this, usable by any form:

- **A form can be an experiment** — a target the renderers step in time (`PhenomenonTarget`,
  `src/physics/experiments.ts`, `src/render/experimentPlayback.ts`): one place and one tone a particle, moved as the
  experiment's clock runs. The clock starts when the body has formed the experiment, so nothing is missed.
- **A form says what it shows.** Its `note` is added to the tool's result: what the user is looking at, the numbers
  that belong to it, its other variants, and that it is computed from an ideal case. The host explains from that note
  rather than from memory.
- **A form has its own time.** An experiment stays 60–90 s (an ordinary form: 10 s) unless `hold_seconds` says
  otherwise; `clear_presentation` ends it.

| Form | Variants (the first is the default) | Stays |
| --- | --- | --- |
| `physics.orbital` | `3dz2`, `1s`, `2s`, `2pz`, `2px`, `2py`, `3s`, `3pz` … `4f3x2y-y3` — all 30 states up to n = 4. Also by shell: "2p", "3d", "4f", "ground state" | 90 s |
| `physics.double-slit` | `two-slits`, `one-slit`, `watched` | 75 s |
| `physics.iron-filings` | `bar`, `attract`, `repel`, `horseshoe` | 75 s |
| `physics.chladni` | `523-hz`, `104-hz`, `268-hz`, `716-hz`, `1192-hz`, `1987-hz`, `drum-302-hz`, `drum-405-hz`, `drum-554-hz`, `drum-664-hz` | 60 s |

## The electron cloud of hydrogen

**What is shown.** Every particle is one place the electron might be found: a point drawn from |ψ|² of the hydrogen
atom's exact stationary state. The cloud is dense where the electron is likely and empty on the nodes — the surfaces
where it is never found. Bright and dim particles are the two signs of the wave (the two lobes of a p orbital, the
lobes and the ring of d z²). About a fifth of the points are drawn afresh each second, as a new measurement would
find the electron somewhere else: the cloud shimmers, its shape stays. It turns slowly, and the user can drag it and
zoom, like any 3D object Aion shows.

**What is computed** (`src/physics/hydrogen.ts`). ψ = R(r)·Y(θ, φ): the radial function from the associated Laguerre
polynomials, the angular one a real spherical harmonic — the chemist's orbitals p_x, d_xy, f_xyz. A point's radius is
drawn by inverting the tabulated radial distribution r²R², its direction by rejection from Y², both from a seeded
generator (the same cloud every time). The cloud is scaled so that 95 % of it fits the body; the note gives the real
size (mean distance from the nucleus in Bohr radii and picometres) and the energy (−13.606 eV / n²).

**Idealisations.** A single electron in a Coulomb field with a fixed nucleus: no spin, no fine structure, no
relativity. Other atoms' orbitals have the same angular shapes but different radial ones; this is hydrogen only.

## The double slit, one electron at a time

**What is shown**, from above: an electron gun (the ring at the bottom, which empties), a barrier with two slits,
and the screen, face-on at the top. Electrons arrive singly — a few in the first seconds, then faster (the count
rises as the cube of the time, over 26 s) — and each is found at **one** point of the screen. At first the points
look scattered at random; as hundreds arrive they gather into bright and dark fringes. That is the experiment of
Tonomura and others (1989), and the heart of quantum mechanics: each electron lands as a particle, and where the
electrons land is the interference of a wave.

- `two-slits`: nothing records the path, and **no path is drawn** — a particle is in the gun, then on the screen.
  Unwatched, the electron has no path to draw.
- `watched`: a detector (a small ring) at each slit records which one every electron takes. Now each has a path,
  drawn through its slit — and the fringes are gone: one broad band, the two slits' own patterns added. As many
  electrons arrive as before; only where they land has changed.
- `one-slit`: one slit is closed. Every electron passes the other; a broad band, with a quarter of the two-slit
  pattern's peak.

**What is computed** (`src/physics/slits.ts`). Electrons accelerated through 50 kV have the relativistic de Broglie
wavelength h / √(2m·eV·(1 + eV / 2mc²)) = 5.355 pm. Slits 0.3 µm wide and 1 µm apart give, far away, the intensity
cos²(πd·sinθ/λ)·sinc²(πa·sinθ/λ): fringes 5.36 µrad apart (5.4 µm on a screen a metre away) under the single slit's
envelope, whose first zero is at 17.9 µrad. Where each electron lands is drawn from that distribution — or, watched,
from the envelope alone. The screen shows the central band (to 1.1 × the envelope's zero): five bright fringes and
two faint ones.

**Idealisations.** The far field (Fraunhofer) of ideal slits, a perfectly coherent beam, a detector that records the
path completely. The picture is not to scale: on a real bench the slits are a micrometre apart and the screen a metre
away. The flight of a watched electron is drawn as a straight line through its slit for the eye; only where it lands
is physics.

## Iron filings round magnets

**What is shown.** A magnet (its outline and its N and S, drawn by particles) under a sheet of paper, and iron filings
sprinkled over it — four to six particles a filing. At first they lie any way. Then the paper is tapped, 24 times:
at each tap a filing turns towards the field's direction and, where the pull is strong enough to overcome friction,
creeps towards where the field is stronger. They end tracing the field's lines and crowding at the poles, where the
field leaves the paper and the filings stand on end.

- `bar`: one bar magnet — the classic picture.
- `attract`: two in line, unlike poles facing: the field runs straight across the gap.
- `repel`: like poles facing: the fields turn aside, and midway between them there is **no field** — the filings there
  stay as they fell.
- `horseshoe`: two poles side by side, the field arching from one to the other.

**What is computed** (`src/physics/magnets.ts`). A uniformly magnetised bar has the field of two sheets of magnetic
"charge" on its end faces (the pole model); each face is 4 × 4 point poles, and the field on the paper — a little
above the magnets — is their sum by Coulomb's law. A filing is a needle: it aligns with the field's direction in the
paper's plane (it has no head or tail), and the force on it is along the gradient of B².

**Idealisations.** Ideal uniform magnets; the horseshoe is a bent bar, so only its two end faces are poles. Filings
do not attract one another here (on real paper they link into chains, which makes the lines more distinct), and they
do not pile up.

## Chladni figures by name

`physics.chladni` shows a figure of the plate of [CHLADNI.md](CHLADNI.md) — the square plate or the drum head, driven
silently at its own resonance nearest to the frequency named — so "show me a Chladni figure" works without choosing a
frequency or changing how Aion listens. For any other frequency, or to let music or a voice drive the plate, the tool
is still `set_audio_visualizer { "mode": "plate" }`; the note says so.

## Verification

`tests/v031-phenomena.test.ts` (8 tests) checks the physics against what is known in closed form:

| | Checked | Result |
| --- | --- | --- |
| Hydrogen | normalisation and orthogonality of all radial functions to n = 4 and of the 16 real harmonics to l = 3; ⟨r⟩ = (3n² − l(l+1))/2 and ⟨r²⟩ by quadrature; n − l − 1 radial nodes; the nodal planes and cones of p_z, d_xy, d_z² | to 10⁻⁵–10⁻⁶ (harmonics on a 120 × 240 grid: 2·10⁻³) |
| The cloud | ⟨r⟩ and ⟨r²⟩ of 40 000 drawn points against the closed forms; every point's sign against ψ; ⟨cos²θ⟩ = 3/5 for p_z; the 1s cloud's most likely radius (1 a₀) and its 95 % radius (3.148 a₀) | within 1.5 % and 3 % (sampling error) |
| Electron wavelength | 12.20, 5.355, 3.701, 2.508 pm at 10, 50, 100, 200 kV (the values tabulated for electron microscopes) | to 0.002 pm |
| Two slits | zeros and maxima of the intensity; ∫ two-slit = ∫ watched = 2 ∫ one-slit (watching moves electrons, it does not lose them); 60 000 landings against the intensity (χ² per bin < 1.8); fringe visibility 2⟨cos(2πd·s/λ)⟩ | 1.00 unwatched, 0.00 watched and one slit (± 0.03) |
| Magnets | a bar's far field against the dipole formulas (−m/r³ on the equator, 2m/r³ on the axis); div B = 0 and curl B = 0 outside the magnets; 16 point poles a face against 256; zero field midway between like poles | 0.5–1 %; 10⁻⁵; under 1 % on the paper; exactly 0 |
| Filings | alignment with the field: 2/π sprinkled, over 0.99 after 24 taps; more filings by the poles afterwards | as stated |

`npm run smoke -- --only=physics` asks for each by name through the real tool, in the real page, and reads what the
renderer reports: the 2p cloud on show, its points redrawn, depth and turning; the first electrons landing one by one
(36 of 3666 after 6.8 s), all landed with visibility 1.02, and — watched — 0.01; filings from alignment 0.64 to 0.998
after 24 taps; a horseshoe; the plate's 268 Hz figure with all its sand settled; back to the sphere.

**Not verified**: the WebGPU renderer on a real GPU (the machine that ran the smoke test has none: every picture and
number here is the canvas renderer, 4000 particles; a GPU shows 6000–50 000); a real Codex or Claude Code session
choosing these forms from a spoken request; any comparison with a physical apparatus — these are ideal cases,
computed, and each form's note says so.
