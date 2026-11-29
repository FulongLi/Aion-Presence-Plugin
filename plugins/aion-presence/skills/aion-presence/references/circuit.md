# Circuit simulation (`simulate` `action: "circuit"`)

`simulate { action: "circuit", args: { circuit } }` runs a circuit in **ngspice** on the user's machine and shows what
it computed: waveforms over time, a gain and phase response, a sweep, or an operating point — with the readings an
engineer wants (mean, RMS, ripple, frequency, the −3 dB corner, a phase margin). You write the circuit as data; Aion
checks it, writes the netlist itself and never passes text of yours to the solver. There is no raw SPICE, no `.include`,
no vendor model files.

```json
{ "action": "circuit", "args": { "circuit": {
  "name": "RC low-pass",
  "components": [
    { "id": "V1", "type": "vsource", "nodes": ["in", "0"], "dc": 0, "ac": 1 },
    { "id": "R1", "type": "resistor", "nodes": ["in", "out"], "value": "1k" },
    { "id": "C1", "type": "capacitor", "nodes": ["out", "0"], "value": "1 uF" }
  ],
  "analysis": { "type": "ac", "from": 1, "to": "100k" },
  "probes": ["v(out)"]
} } }
```

## Values

Write them as an engineer does: `"10k"`, `"4.7 uF"`, `"100n"`, `"2.2 kΩ"`, `"50 kHz"`, `"5 ms"`; a bare number is the SI
unit. Prefixes: f p n u/µ m k meg M G T — **`m` is milli and `M` is mega** (`"1M"` is one megohm). The result says every
value back as Aion read it ("R1 resistor in–out: 1 kΩ"): check them, and tell the user if one was not what they meant.

## Nodes and ids

A node is a short name (`in`, `out`, `sw`, `n1`); **`"0"` or `"gnd"` is ground**, and there must be one. An id is a
letter then letters or digits (`R1`, `Vin`, `Q2`), unique whatever its case. A node that only one terminal touches is
refused as a probable misspelling.

## Components

| `type` | `nodes` in order | Fields |
| --- | --- | --- |
| `resistor` | a, b | `value` |
| `capacitor` | +, − | `value`; `ic` (initial voltage) |
| `inductor` | a, b | `value`; `ic` (initial current) |
| `coupling` | — | `inductors`: two inductor ids; `k` (0–1) — a transformer is two inductors and a coupling |
| `vsource` | +, − | `dc`; `ac` (small-signal amplitude, for an ac analysis); `ac_phase`; `wave` |
| `isource` | from, to (current flows from the first to the second, through the source) | `dc`; `ac`; `wave` |
| `diode` | anode, cathode | `model`: `silicon` (default), `schottky`, `ideal`; or `is`, `n`, `rs`, `cjo`, `bv` |
| `switch` | a, b | `control`: [+, −] — closed while their voltage is above `threshold` (0.5 V); `on_resistance` (10 mΩ), `off_resistance` (1 MΩ), `hysteresis` |
| `mosfet` | drain, gate, source | `channel`: `n` (default) or `p`; `vto`; **`rds_on` with `vgs_on`** (Aion derives the transconductance) or `kp`; `lambda`. Its body diode is included |
| `bjt` | collector, base, emitter | `polarity`: `npn` (default) or `pnp`; `bf` (100), `is`, `vaf` |
| `opamp` | in+, in−, out | `gain` (100 000); `rail_high` and `rail_low` together (or neither: unlimited); `output_resistance` |
| `vcvs` | +, − | `control`: [+, −]; `gain` |
| `vccs` | from, to | `control`: [+, −]; `gain` (siemens) |

`wave` (on a source): `{ "kind": "sine", "amplitude", "frequency", "offset", "delay", "phase" }` ·
`{ "kind": "pulse", "low", "high", "period", "duty" (0–1) or "width", "rise", "fall", "delay" }` ·
`{ "kind": "pwl", "points": [[time, value], …] }`. A gate drive is a pulse `vsource`; a PWM switch is a `switch` whose
`control` is that source's nodes.

Semiconductors and the op-amp are **generic models** with the parameters shown — a level-1 MOSFET, a junction diode, a
Gummel–Poon BJT, a behavioural amplifier with gain and rails but no bandwidth or slew limit — not a manufacturer's part.
Say so when the answer depends on it (switching losses, a datasheet curve, stability near the amplifier's own bandwidth).

## Analyses

| `type` | Fields | What comes back |
| --- | --- | --- |
| `op` | — | each probe's DC value |
| `dc` | `source`, `from`, `to`, `step` | each probe against the swept source; its values at both ends, minimum, maximum |
| `ac` | `from`, `to`, `points_per_decade` (20) | gain in dB and phase over frequency; the level at the lowest frequency, a peak, the −3 dB corner, and — if the gain crosses 0 dB — that frequency, its phase and the margin |
| `tran` | `stop`; `step` (stop/1000); `start` (keep only from here); `max_step`; `uic` | waveforms over time; per probe mean, RMS, minimum, maximum, peak-to-peak ripple, the repetition frequency when there is one, the final value |

- An `ac` analysis needs one source with `ac` (usually 1): the gain is relative to it.
- A switching converter: simulate long enough to settle and **keep only the end** — `stop: "10 ms"`, `step: "100 ns"`,
  `start: "9 ms"`, `uic: true` with `ic: 0` on the inductor and capacitor. Use a step of about a hundredth of the
  switching period. At most 200,000 points kept and 2,000,000 steps; a run is stopped after 60 s.
- `measure: { "from": "9.5 ms", "to": "10 ms" }` (beside `circuit`) measures a transient over part of what was kept.
- The phase margin is meaningful only when the probed quantity is a **loop gain** (the loop broken and the source injected
  there). For a closed-loop response, report the bandwidth and any peaking instead.

## Probes

Up to 8: `v(node)`, `v(a,b)` (a difference), `i(ID)` (the current through a component), `p(ID)` (its instantaneous
power, v·i — absorbed is positive, so a source delivering power is negative). An op-amp and a coupling have no single
current. Without probes Aion shows a few node voltages. Efficiency is the mean of `p(load)` over minus the mean of
`p(source)`: compute it from the two readings and say that you did.

## Changing the circuit on the bench

The last circuit stays on the bench. To change it, **do not send it again**:

```json
{ "action": "circuit", "args": { "set": { "L1": "47 uH", "Vg.wave.duty": 0.4, "M1.rds_on": "30m" } } }
```

An id alone is the value of a resistor, capacitor or inductor; otherwise `"ID.field"` (`"V1.dc"`, `"Vg.wave.duty"`).
`analysis` or `probes` beside or instead of `set` replace those. The result's `before` holds the same readings from the
previous run: say what changed ("the ripple went from 600 mA to 1.28 A").

```json
{ "action": "circuit", "args": { "analysis": { "type": "tran", "stop": "5 ms" }, "probes": ["v(out)", "i(R1)"] } }
```

## Into a field study

A circuit's losses heat real parts. After a run that probed `p(Q1)` or `i(L1)`, a thermal study takes them by name:
`simulate set_source {bodies: "Transistor", circuit: "Q1"}` (the mean dissipated power) or `set_boundary {faces: "left",
type: "current", circuit: "i(L1)"}` (the RMS current through a conductor). Probe what you will hand over; a value the
run did not measure is refused, not estimated.

## What you say

- **Only the solver's numbers**, with units, as computed by ngspice (the result names its version). Compare with a hand
  formula if it helps the user trust or question the result — and say which is which.
- A refusal (`circuit-invalid`) lists every problem with what to fix; nothing was simulated and the bench is unchanged.
  Fix exactly those and send it again.
- `backend-unavailable`: ngspice is not installed — give the install line from the result. **Never estimate the result
  yourself** and never describe a waveform that was not computed.
- `no-dc-path` / a `WARNING` about a node with no DC path: two capacitors in series, a floating winding, a gate with
  nothing to hold it. That node's DC level is not set by the circuit: say so; suggest a large resistor to ground or an
  initial condition.
- `source-loop`: ideal voltage sources or inductors in a loop — put a resistance in it.
- `no-convergence`: suggest slower source edges (`rise`, `fall`), a little series resistance, a smaller `step`, or `uic`.
- `timeout` / too many points: fewer periods, a larger step, a later `start`.
- The card shows the plot, the readings and (under "Show the circuit") every component as understood. Do not read the
  whole table aloud: say the two or three numbers that answer the question.

## A converter, worked

"Simulate a 24 V to 12 V buck at 100 kHz with 100 µH and 100 µF into 5 Ω."

```json
{ "action": "circuit", "args": { "circuit": {
  "name": "Buck converter, 24 V to 12 V",
  "components": [
    { "id": "Vin", "type": "vsource", "nodes": ["in", "0"], "dc": 24 },
    { "id": "Vg", "type": "vsource", "nodes": ["g", "0"], "wave": { "kind": "pulse", "low": 0, "high": 1, "period": "10 us", "duty": 0.5, "rise": "20 ns", "fall": "20 ns" } },
    { "id": "S1", "type": "switch", "nodes": ["in", "sw"], "control": ["g", "0"], "on_resistance": "10m" },
    { "id": "D1", "type": "diode", "nodes": ["0", "sw"], "model": "ideal" },
    { "id": "L1", "type": "inductor", "nodes": ["sw", "out"], "value": "100 uH", "ic": 0 },
    { "id": "C1", "type": "capacitor", "nodes": ["out", "0"], "value": "100 uF", "ic": 0 },
    { "id": "RL", "type": "resistor", "nodes": ["out", "0"], "value": 5 }
  ],
  "analysis": { "type": "tran", "stop": "10 ms", "step": "100 ns", "start": "9.95 ms", "uic": true },
  "probes": ["v(sw)", "v(out)", "i(L1)"]
} } }
```

The result: v(out) mean 11.97 V, i(L1) ripple 600 mA peak-to-peak at 100 kHz — say those, note that the switch and diode
are ideal, and offer the next step ("a real MOSFET's on-resistance?", "a smaller inductor?" → `set`).
