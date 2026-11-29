# Circuit simulation: ngspice (v0.13)

The host describes a circuit as data; **ngspice** — installed on the user's machine, never bundled — solves it; Aion shows
what was computed: waveforms over time, a gain and phase response, a sweep or an operating point, with the readings an
engineer looks for. One action of the existing tool: `simulate { action: "circuit" }`. No new tool.

![A buck converter's switching node, output and inductor current, and a Sallen–Key filter's gain and phase, as ngspice computed them and Aion's real renderer drew them](media/v0.13/circuit-plots.png)

```
User ── "What is this buck converter's ripple?" ──► the host (writes the circuit: components, nodes, values)
                                                      │  simulate { action: "circuit", args: { circuit } }
                                                      ▼
Aion ─ src/circuit: the document checked whole (every problem at once), every value read into SI and said back
   │   the netlist written by Aion from the checked numbers — no text of the host's is in it
   │   src/host/circuit: ngspice -n -b, in a directory of its own, no shell, stopped after 60 s
   │   the raw output read exactly; each probe measured (mean, RMS, ripple, frequency, corner, margin)
   ▼
A plot card ─ panels by unit over one axis, a legend, a read-out that follows the pointer, the readings, the circuit
The host answers from the numbers the result carries — and says the models are generic unless parameters were given.
```

## What can be simulated

| | |
| --- | --- |
| **Components** | resistor, capacitor, inductor, coupling (a transformer is two inductors and a coupling), voltage and current sources (DC, AC, sine, pulse, piecewise-linear), diode (silicon, Schottky, ideal, or its parameters), voltage-controlled switch, MOSFET (n or p; from `rds_on` at a `vgs_on`, or `kp`), BJT, op-amp (gain, optional rails), voltage-controlled voltage and current sources |
| **Analyses** | `op` (the DC operating point), `dc` (a sweep of one source), `ac` (frequency response by decades), `tran` (over time, optionally keeping only the end) |
| **Probes** | `v(node)`, `v(a,b)`, `i(ID)`, `p(ID)` — up to 8 |
| **Readings** | transient: time-weighted mean and RMS, minimum, maximum, peak-to-peak ripple, the repetition frequency when there is one, the final value · AC: the level at the lowest frequency, a peak, the −3 dB corner, the 0 dB crossing with its phase and margin · sweep: the ends, minimum, maximum |
| **Limits** | 200 components, 120 nodes, 200,000 points kept, 2,000,000 steps, 60 s, 12 decades |

The skill's [circuit reference](../plugins/aion-presence/skills/aion-presence/references/circuit.md) lists every field
and has a worked converter.

**Not supported** — refused or said plainly, never approximated: raw SPICE text, `.include` and vendor model files,
subcircuits, noise, distortion, Monte-Carlo and temperature sweeps, digital and mixed-signal parts, transmission lines,
magnetic core saturation. Semiconductors and the op-amp are **generic models** (a level-1 MOSFET, a junction diode, a
Gummel–Poon BJT, a behavioural amplifier without bandwidth or slew limit): good for how a converter or a filter behaves,
not for a part's switching loss or a datasheet curve — every result with one says so.

## Data, never netlist text

SPICE is a language with directives that run commands and read files. Aion never passes any of the host's text to it:

- The document is checked field by field (`checkCircuit`): an unknown field, component type or analysis is refused. Ids
  and nodes are short names of letters and digits; every value is parsed into a number.
- The netlist (`writeNetlist`) is assembled from those ids and numbers alone — numbers in plain exponent notation, so
  no suffix can be read differently — with no `.control`, `.include` or `.lib`. The circuit's name becomes one comment
  line, its line breaks removed. A test writes a name full of directives and finds none in the netlist.
- ngspice is started without a shell, with `-n` (neither the system's nor the user's start-up script), in a temporary
  directory that is removed afterwards, with a minimal environment, and is killed at the time limit.
- The plot reaches the card by reference and is checked twice more: the hub accepts the bytes as a plot only if
  `checkPlot` passes them (it never trusts a claimed type), and the card checks again before drawing.

## Values and what Aion says back

`"10k"`, `"4.7 uF"`, `"100n"`, `"2.2 kΩ"`, `"50 kHz"`, `"5 ms"`; a bare number is the SI unit. **`m` is milli and `M` is
mega** — ngspice itself would read both as milli, which is a classic way to simulate the wrong circuit; Aion converts
before the netlist and lists every component as understood ("R1 resistor in–out: 1 MΩ") in the result and under *Show the
circuit* on the card.

## The bench

The last circuit is kept (`bench.json` in the plugin data directory's `sim/circuit/`). `set: { "L1": "47 uH",
"Vg.wave.duty": 0.4 }` changes it in place — checked like any document — and runs it again; the result's `before` carries
the previous run's readings, so the host can say what changed. A refused change leaves the bench as it was.

## Into a field study (v0.17)

What a component dissipates and the RMS of a current can be handed to a thermal or electro-thermal study by name
(`simulate set_source { circuit: "Q1" }`, `set_boundary { type: "current", circuit: "i(L1)" }`): see
[SIMULATION.md](SIMULATION.md#from-a-circuit-v017). Only measured values are handed over, as a copy.

## When the solver cannot solve it

| Result | Meaning | What Aion says |
| --- | --- | --- |
| `circuit-invalid` | the document's own problems, all of them | each with what to fix; nothing was simulated |
| a `WARNING` on a result | ngspice found no DC path to ground at a node and went on with its own leakage | that node's level is not set by the circuit: do not trust it; add a resistor or an initial condition |
| `source-loop` | ideal voltage sources or inductors in a loop | put a resistance in the loop |
| `no-convergence` | the operating point or a transient step did not converge | slower edges, a little series resistance, a smaller step, initial conditions |
| `timeout`, `too-large` | more work than the limits allow | fewer periods, a larger step, a later start |
| `backend-unavailable` | ngspice is not installed | the install line; the circuit was checked but **not** simulated, and the host must not estimate |

## Installation

macOS: `brew install ngspice` · Debian/Ubuntu: `sudo apt install ngspice` · Windows: the package from
<https://ngspice.sourceforge.io> (`ngspice_con.exe`) · or set `AION_NGSPICE` to the program. `simulate status` reports
whether it was found, and its version. Tested with ngspice 42.

## Verification

`tests/v013-circuit.test.ts` (9, with a stand-in solver): quantities, the checker, device parameters, the netlist, the
raw reader and the measurements against signals with known answers, the plot and its checks, the bench, the tool.

`tests/v013-circuit-real.test.ts` (6) runs the **real ngspice** wherever it is installed (CI installs it) and compares
its numbers, through Aion's netlist and measurements, with closed forms:

| | Checked against | Result (ngspice 42) |
| --- | --- | --- |
| A | a divider: V·R2/(R1+R2), I, P | within 10⁻⁵ |
| B | an RC low-pass: the step V(1 − e^(−t/RC)), the corner 1/(2πRC), −20 dB a decade | step within 0.1 %, corner within 0.2 % |
| C | a series RLC: resonance 1/(2π√(LC)), a peak of Q | peak within 0.5 % |
| D | a buck converter with an ideal switch: Vout = D·Vin, ripple (Vin − Vout)·D/(L·f), power in = power out; then D changed on the bench | Vout 11.97 V of 12, ripple 601 mA of 600, efficiency > 99 % |
| E | a rectifier's drop, a MOSFET's on-resistance from `rds_on`, an amplifier's gain of 10 and its rail | on-resistance within 2 %, gain within 0.2 % |
| F | a node with no DC path (warned), two ideal sources in parallel (refused, nothing shown) | as described |

`npm run smoke -- --only=circuit` solves a buck converter and a Sallen–Key filter with the real ngspice and checks the
plot card in the real renderer: the panels and their aligned axes, the legend, the readings, the read-out across panels,
the circuit list, and "make L1 47 µH" (ripple 601 mA → 1278 mA; theory 1277). The image above is from that run.

**Not verified**: a real Codex or Claude Code session writing circuits from natural language; ngspice on macOS and
Windows (the search paths are written from each platform's conventions); ngspice versions other than 42.

## Licences

ngspice is BSD-licensed software the user installs; Aion runs it as a separate program with a netlist it generates and
reads its output file. Aion does not distribute, bundle or link it.
