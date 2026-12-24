import { test } from "node:test";
import assert from "node:assert/strict";
import { createExperiment, CLOUD_SCALE, PHENOMENA, SLIT_SCENE } from "../src/physics/experiments";
import { cloud, energy, harmonic, laguerre, meanRadius, meanSquareRadius, ORBITALS, orbitalNamed, psi, radial, radialReach } from "../src/physics/hydrogen";
import { alignment, arrange, fieldAt, filings, FILINGS, MAGNET_LAYOUTS, poles } from "../src/physics/magnets";
import { seeded, tabulated } from "../src/physics/random";
import { detections, electronWavelength, ELECTRON_SLITS, fringeAngle, slitIntensity, slitReach } from "../src/physics/slits";
import { hubCommandSchema } from "../src/host/hub/protocol";
import { codexDescription, CODEX_PLUGIN_BUDGET } from "../src/host/mcp/budget";
import { TOOL_DESCRIPTIONS } from "../src/host/mcp/descriptions";
import { ExperimentPlayback } from "../src/render/experimentPlayback";
import { visualForms } from "../src/visual/forms";
import { createTargetPoints } from "../src/visual/points";
import { isSolidTarget, type MorphTarget, type PhenomenonTarget, type PlateTarget } from "../src/visual/types";
import { connectAion } from "./helpers";

/**
 * v0.31: experiments the particles perform — hydrogen's electron cloud, the double slit electron by electron, iron
 * filings round magnets — shown by name as visual forms. Each is physics that is known in closed form, and is checked
 * here against it.
 */

test("v0.31 the tools: a seeded generator and draws from a tabulated density", () => {
  const a = seeded(7), b = seeded(7), c = seeded(8);
  const first = Array.from({ length: 5 }, () => a());
  assert.deepEqual(first, Array.from({ length: 5 }, () => b()));
  assert.notDeepEqual(first, Array.from({ length: 5 }, () => c()));
  assert.ok(first.every(v => v >= 0 && v < 1));
  // A triangle 2x on [0, 1]: its quantiles are √u.
  const table = tabulated(Float64Array.from({ length: 1001 }, (_, i) => 2 * i / 1000), 0, 1);
  assert.ok(Math.abs(table.total - 1) < 1e-9);
  for (const u of [0.04, 0.25, 0.5, 0.81]) assert.ok(Math.abs(table.draw(u) - Math.sqrt(u)) < 1e-3, `${u}: ${table.draw(u)}`);
});

test("v0.31 hydrogen: the radial functions are normalised and orthogonal, the harmonics too, and the nodes are where they should be", () => {
  // L_2^1(x) = (x² − 6x + 6) / 2.
  assert.ok(Math.abs(laguerre(2, 1, 1.3) - (1.3 * 1.3 - 6 * 1.3 + 6) / 2) < 1e-12);
  // The ground state: R_10 = 2 e^(−r).
  assert.ok(Math.abs(radial(1, 0, 0.7) - 2 * Math.exp(-0.7)) < 1e-12);
  // R_21 = r e^(−r/2) / (2√6).
  assert.ok(Math.abs(radial(2, 1, 1.9) - 1.9 * Math.exp(-0.95) / (2 * Math.sqrt(6))) < 1e-12);
  const integrate = (f: (r: number) => number, reach: number, steps = 20000) => { let sum = 0; for (let i = 1; i < steps; i++) sum += f(reach * i / steps); return sum * reach / steps; };
  for (let n = 1; n <= 4; n++) for (let l = 0; l < n; l++) {
    const reach = radialReach(n);
    assert.ok(Math.abs(integrate(r => (r * radial(n, l, r)) ** 2, reach) - 1) < 1e-6, `R_${n}${l} is normalised`);
    // ⟨r⟩ and ⟨r²⟩ by quadrature are the closed forms.
    assert.ok(Math.abs(integrate(r => r * (r * radial(n, l, r)) ** 2, reach) - meanRadius(n, l)) < 1e-5);
    assert.ok(Math.abs(integrate(r => r * r * (r * radial(n, l, r)) ** 2, reach) / meanSquareRadius(n, l) - 1) < 1e-6);
    // n − l − 1 spherical nodes.
    let crossings = 0;
    for (let i = 1, before = radial(n, l, 1e-3); i < 4000; i++) { const now = radial(n, l, reach * i / 4000 + 1e-3); if (now * before < 0) crossings++; before = now; }
    assert.equal(crossings, n - l - 1, `R_${n}${l} changes sign ${n - l - 1} times`);
    for (let other = l + 1; other <= 4; other++) if (other !== n) assert.ok(Math.abs(integrate(r => r * r * radial(n, l, r) * radial(other, l, r), Math.max(reach, radialReach(other)))) < 1e-6, `R_${n}${l} ⟂ R_${other}${l}`);
  }
  // The real harmonics: orthonormal over the sphere (midpoint rule, 120 × 240).
  const over = (f: (c: number, phi: number) => number) => { let sum = 0; for (let i = 0; i < 120; i++) for (let j = 0; j < 240; j++) sum += f(-1 + (i + 0.5) / 60, (j + 0.5) * Math.PI / 120); return sum * (2 / 120) * (2 * Math.PI / 240); };
  const all = [0, 1, 2, 3].flatMap(l => Array.from({ length: 2 * l + 1 }, (_, k) => [l, k - l] as const));
  for (const [l, m] of all) for (const [l2, m2] of all) {
    const dot = over((c, phi) => harmonic(l, m, c, phi) * harmonic(l2, m2, c, phi));
    assert.ok(Math.abs(dot - (l === l2 && m === m2 ? 1 : 0)) < 2e-3, `⟨Y_${l}${m}|Y_${l2}${m2}⟩ = ${dot.toFixed(4)}`);
  }
  // The usual names: p_z is ∝ z (positive up its axis, zero in the plane across it), d_xy ∝ xy.
  const pz = orbitalNamed("2pz")!, dxy = orbitalNamed("3dxy")!, dz2 = orbitalNamed("3dz2")!;
  assert.ok(psi(pz, 0, 0, 2) > 0 && psi(pz, 0, 0, -2) < 0 && Math.abs(psi(pz, 1.5, -0.7, 0)) < 1e-12);
  assert.ok(psi(dxy, 2, 2, 0.5) > 0 && psi(dxy, 2, -2, 0.5) < 0 && Math.abs(psi(dxy, 3, 0, 1)) < 1e-12 && Math.abs(psi(dxy, 0, 3, 1)) < 1e-12);
  // d_z²: lobes along the axis, a ring of the other sign round its waist, a cone of nodes at cos²θ = 1/3.
  assert.ok(psi(dz2, 0, 0, 5) > 0 && psi(dz2, 5, 0, 0) < 0 && Math.abs(psi(dz2, Math.sqrt(2) * 3, 0, 3)) < 1e-12);
  assert.equal(ORBITALS.length, 30);
  assert.deepEqual(ORBITALS.slice(0, 5).map(orbital => orbital.id), ["1s", "2s", "2pz", "2px", "2py"]);
  assert.ok(new Set(ORBITALS.map(orbital => orbital.id)).size === 30 && ORBITALS.every(orbital => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(orbital.id)));
  assert.ok(Math.abs(energy(1) + 13.6057) < 1e-3 && Math.abs(energy(2) + 3.4014) < 1e-3);
});

test("v0.31 the electron cloud: points drawn from |ψ|² — their mean radius is the closed form, their signs the wave's, the same every time", () => {
  for (const id of ["1s", "2s", "2pz", "3dz2", "3dxy", "4fz3", "4px"]) {
    const orbital = orbitalNamed(id)!, drawn = cloud(orbital, 40_000);
    let r1 = 0, r2 = 0, wrong = 0;
    for (let i = 0; i < drawn.count; i++) {
      const x = drawn.at[i * 3], y = drawn.at[i * 3 + 1], z = drawn.at[i * 3 + 2], r = Math.hypot(x, y, z);
      r1 += r; r2 += r * r;
      if (Math.sign(psi(orbital, x, y, z)) !== drawn.sign[i] && Math.abs(psi(orbital, x, y, z)) > 1e-7) wrong++;
    }
    // The standard error of the mean of 40 000 draws is about σ/200: well within 1.5 %.
    assert.ok(Math.abs(r1 / drawn.count / meanRadius(orbital.n, orbital.l) - 1) < 0.015, `${id}: ⟨r⟩ ${(r1 / drawn.count).toFixed(3)} for ${meanRadius(orbital.n, orbital.l)}`);
    assert.ok(Math.abs(r2 / drawn.count / meanSquareRadius(orbital.n, orbital.l) - 1) < 0.03, `${id}: ⟨r²⟩`);
    assert.equal(wrong, 0, `${id}: every point knows the sign of the wave there`);
  }
  // p_z: half the electron above the nodal plane, half below; none near the plane (|z| small) compared with a sphere.
  const pz = cloud(orbitalNamed("2pz")!, 40_000);
  let above = 0, cos2 = 0;
  for (let i = 0; i < pz.count; i++) { const z = pz.at[i * 3 + 2], r = Math.hypot(pz.at[i * 3], pz.at[i * 3 + 1], z); if (z > 0) above++; cos2 += (z / r) ** 2; }
  assert.ok(Math.abs(above / pz.count - 0.5) < 0.01 && Math.abs(cos2 / pz.count - 0.6) < 0.01, `⟨cos²θ⟩ of p_z is 3/5: ${(cos2 / pz.count).toFixed(3)}`);
  // The 1s cloud: the most likely radius is one Bohr radius; 95 % of the electron lies within 3.15.
  const ground = cloud(orbitalNamed("1s")!, 40_000), shells = new Array(40).fill(0);
  for (let i = 0; i < ground.count; i++) { const r = Math.hypot(ground.at[i * 3], ground.at[i * 3 + 1], ground.at[i * 3 + 2]); if (r < 4) shells[Math.floor(r * 10)]++; }
  const peak = shells.indexOf(Math.max(...shells)) / 10;
  assert.ok(peak >= 0.8 && peak <= 1.2 && Math.abs(ground.extent - 3.148) < 0.01, `most likely at ${peak} a₀; 95 % within ${ground.extent.toFixed(3)}`);
  assert.deepEqual(Array.from(cloud(orbitalNamed("3dz2")!, 500).at), Array.from(cloud(orbitalNamed("3dz2")!, 500).at));
  assert.throws(() => cloud({ n: 2, l: 2, m: 0 }, 10), /orbital-invalid/);
  // Drawn again, a point keeps its sign.
  for (let i = 0; i < 200; i++) { const sign = pz.sign[i]; assert.ok(pz.redraw(i, sign)); assert.equal(pz.sign[i], sign); assert.equal(Math.sign(pz.at[i * 3 + 2]), sign); }
});

test("v0.31 the double slit: the electron's wavelength, the fringes' spacing, the missing cross term — and as many electrons either way", () => {
  // λ = h / √(2 m eV (1 + eV / 2mc²)): 12.20 pm at 10 kV, 5.355 pm at 50 kV, 3.701 pm at 100 kV, 2.508 pm at 200 kV (the values tabulated for electron microscopes).
  for (const [volts, pm] of [[10_000, 12.2047], [50_000, 5.3553], [100_000, 3.7014], [200_000, 2.5079]] as const) assert.ok(Math.abs(electronWavelength(volts) * 1e12 - pm) < 2e-3, `${volts} V: ${(electronWavelength(volts) * 1e12).toFixed(4)} pm`);
  // Slow electrons: λ ≈ 1.2264 nm / √V.
  assert.ok(Math.abs(electronWavelength(1) * 1e9 - 1.22643) < 1e-4);
  const setup = ELECTRON_SLITS, fringe = fringeAngle(setup);
  assert.ok(Math.abs(fringe * 1e6 - 5.3553) < 1e-3, "fringes λ/d = 5.36 µrad apart");
  // Bright at 0, ±λ/d, ±2λ/d; dark halfway; the envelope's zero at λ/a; the order at d/a would be missing (here 3⅓: none exactly).
  assert.equal(slitIntensity(setup, 0), 1);
  for (const order of [1, 2, 3]) assert.ok(slitIntensity(setup, (order - 0.5) * fringe) < 1e-20 && slitIntensity(setup, order * fringe) > slitIntensity(setup, (order + 0.02) * fringe));
  assert.ok(slitIntensity(setup, setup.wavelength / setup.width) < 1e-20 && slitIntensity(setup, setup.wavelength / setup.width, "one") < 1e-20);
  assert.ok(Math.abs(slitIntensity(setup, 0, "one") - 0.25) < 1e-12 && Math.abs(slitIntensity(setup, 0, "watched") - 0.5) < 1e-12);
  // Watching changes where the electrons land, not how many arrive: ∫ two = ∫ watched = 2 ∫ one (exactly, since the slits do not overlap).
  const total = (mode: "two" | "one" | "watched") => { let sum = 0; const reach = 400 * fringe, steps = 400_000; for (let i = 0; i < steps; i++) sum += slitIntensity(setup, -reach + (i + 0.5) * 2 * reach / steps, mode); return sum * 2 * reach / steps; };
  assert.ok(Math.abs(total("two") / total("watched") - 1) < 1e-3 && Math.abs(total("watched") / total("one") - 2) < 1e-9, `${total("two") / total("watched")}`);
  // Where 60 000 electrons land: fringes at the right spacing when unwatched, none when watched.
  const reach = slitReach(setup), visibility = (landed: Float32Array) => { let sum = 0; for (const s of landed) sum += Math.cos(2 * Math.PI * setup.separation * s / setup.wavelength); return 2 * sum / landed.length; };
  const two = detections(setup, "two", 60_000), watched = detections(setup, "watched", 60_000), one = detections(setup, "one", 60_000);
  assert.ok(Math.abs(visibility(two) - 1) < 0.03 && Math.abs(visibility(watched)) < 0.03 && Math.abs(visibility(one)) < 0.03, `visibility ${visibility(two).toFixed(3)} / ${visibility(watched).toFixed(3)}`);
  assert.ok(two.every(s => Math.abs(s) <= reach));
  // A histogram of the landings against the intensity: χ² per bin near 1.
  const bins = 60, seen = new Array(bins).fill(0), expected = new Array(bins).fill(0);
  for (const s of two) seen[Math.min(bins - 1, Math.floor((s + reach) / (2 * reach) * bins))]++;
  for (let i = 0; i < bins * 200; i++) expected[Math.floor(i / 200)] += slitIntensity(setup, -reach + (i + 0.5) * 2 * reach / (bins * 200));
  const scale = two.length / expected.reduce((p, q) => p + q, 0);
  let chi = 0, used = 0;
  for (let i = 0; i < bins; i++) { const want = expected[i] * scale; if (want > 20) { chi += (seen[i] - want) ** 2 / want; used++; } }
  assert.ok(chi / used < 1.8, `χ² per bin ${(chi / used).toFixed(2)} over ${used} bins`);
  // Five bright fringes (orders −2 … 2); the third order, next to the envelope's zero at 3⅓, is faint: 1.2 % of the central one.
  let peaks = 0;
  for (let i = 1; i < bins - 1; i++) if (seen[i] > seen[i - 1] && seen[i] >= seen[i + 1] && seen[i] > two.length / bins * 0.25) peaks++;
  assert.equal(peaks, 5);
  assert.ok(Math.abs(slitIntensity(setup, 3 * fringe) - 0.0119) < 5e-4 && slitIntensity(setup, 2 * fringe) > 0.25);
});

test("v0.31 magnets: far away a bar is a dipole, its field has no sources outside it, like poles leave a point with no field — and filings turn into it", () => {
  const bar = arrange("bar"), all = poles(bar.faces), moment = 0.2 * 0.2 * 0.8;
  // On the equator at ten lengths: −m/r³; on the axis: 2m/r³ (the pole strength is the face's area, in these units).
  const equator = fieldAt(all, 0, 8, 0), axis = fieldAt(all, 8, 0, 0);
  assert.ok(Math.abs(equator[0] / (-moment / 512) - 1) < 0.005 && Math.abs(equator[1]) < 1e-12, `${equator[0] / (-moment / 512)}`);
  assert.ok(Math.abs(axis[0] / (2 * moment / 512) - 1) < 0.01 && Math.abs(axis[1]) < 1e-12);
  // Outside the magnet: div B = 0 and curl B = 0 (finite differences), and the field leaves the north pole.
  const h = 1e-4, at = (x: number, y: number, z: number) => fieldAt(all, x, y, z);
  for (const [x, y, z] of [[0.7, 0.3, 0.12], [-0.2, 0.5, 0.12], [0.1, -0.9, 0.3]]) {
    const dx = at(x + h, y, z).map((v, i) => (v - at(x - h, y, z)[i]) / (2 * h)), dy = at(x, y + h, z).map((v, i) => (v - at(x, y - h, z)[i]) / (2 * h)), dz = at(x, y, z + h).map((v, i) => (v - at(x, y, z - h)[i]) / (2 * h));
    const size = Math.hypot(...dx, ...dy, ...dz);
    assert.ok(Math.abs(dx[0] + dy[1] + dz[2]) < 1e-5 * size && Math.abs(dy[0] - dx[1]) < 1e-5 * size && Math.abs(dz[1] - dy[2]) < 1e-5 * size);
  }
  assert.ok(at(0.6, 0, 0)[0] > 0 && at(-0.6, 0, 0)[0] > 0 && at(0, 0.4, 0)[0] < 0, "out of the north pole, round, and into the south");
  // Sixteen point poles a face are enough: 256 change the field on the paper by a few parts in a thousand.
  for (const layout of MAGNET_LAYOUTS) {
    const arrangement = arrange(layout), coarse = poles(arrangement.faces), fine = poles(arrangement.faces, 16);
    assert.equal(coarse.length, arrangement.faces.length * 16);
    assert.ok(Math.abs(coarse.reduce((sum, pole) => sum + pole[3], 0)) < 1e-12, "as much north as south");
    for (const [x, y] of [[0.3, 0.7], [-0.8, -0.2], [0.05, 0.3]]) {
      const a = fieldAt(coarse, x, y, arrangement.height), b = fieldAt(fine, x, y, arrangement.height);
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / Math.hypot(...b) < 0.01, `${layout} at ${x}, ${y}`);
    }
  }
  // Like poles facing: midway between them the field in the paper's plane vanishes; unlike poles: it is strong and straight across.
  const repel = arrange("repel"), attract = arrange("attract");
  const middle = fieldAt(poles(repel.faces), 0, 0, repel.height), across = fieldAt(poles(attract.faces), 0, 0, attract.height);
  assert.ok(Math.hypot(middle[0], middle[1]) < 1e-12 && across[0] > 0.5 && Math.abs(across[1]) < 1e-12, `${middle} / ${across}`);
  // A horseshoe has two poles, side by side: between them the field runs from north (left) to south.
  const shoe = arrange("horseshoe");
  assert.equal(shoe.faces.length, 2);
  assert.ok(fieldAt(poles(shoe.faces), 0, 0.3, shoe.height)[0] > 0.3);
  // Filings: sprinkled any way (mean |cos| 2/π), then tapped into the field; they crowd towards the poles; a part of them is still the whole paper.
  const filed = filings(bar, 3000);
  assert.ok(Math.abs(alignment(filed) - 2 / Math.PI) < 0.03, `sprinkled: ${alignment(filed).toFixed(3)}`);
  const near = () => { let count = 0; for (let i = 0; i < filed.count; i++) if (Math.hypot(Math.abs(filed.x[i]) - 0.4, filed.y[i]) < 0.12) count++; return count; };
  const before = near();
  const crept: number[] = [];
  for (let k = 0; k < FILINGS.taps; k++) crept.push(filed.tap());
  assert.ok(alignment(filed) > 0.99 && filed.taps === FILINGS.taps, `tapped: ${alignment(filed).toFixed(4)}`);
  assert.ok(near() > before * 1.3 && crept[0] > 0.05 && crept[0] < 0.5, `${before} → ${near()} filings by the poles; ${(crept[0] * 100).toFixed(0)} % creep, the rest are held by friction`);
  let most = 0, inner = 0;
  for (let i = 0; i < filed.count; i++) { most = Math.max(most, Math.hypot(filed.x[i], filed.y[i])); if (i < 600 && Math.hypot(filed.x[i], filed.y[i]) < 0.56) inner++; }
  assert.ok(most <= 1.1201 && Math.abs(inner / 600 - 0.25) < 0.08, `the first fifth of the filings is spread over the whole paper (${inner} of 600 within half its radius)`);
  // Over a pole a filing stands on end; far to the side it lies flat.
  const pole = filings(bar, 1), flat = filings(bar, 1);
  pole.x[0] = 0.4; pole.y[0] = 0; flat.x[0] = 0; flat.y[0] = 0.8;
  // (measure() runs inside tap(): where friction holds a filing it is measured where it lies at the start.)
  const stand = fieldAt(all, 0.4, 0, bar.height), lie = fieldAt(all, 0, 0.8, bar.height);
  assert.ok(Math.abs(stand[2]) > 3 * Math.hypot(stand[0], stand[1]) && Math.abs(lie[2]) < 0.2 * Math.hypot(lie[0], lie[1]));
});

test("v0.31 the experiments as Aion's body: one place and one tone a grain, the same every time, moved as the experiment's time passes", () => {
  assert.deepEqual([...PHENOMENA], ["orbital", "slits", "filings"]);
  const count = 6000;
  for (const [name, setting] of [["orbital", "2pz"], ["slits", "two"], ["slits", "watched"], ["filings", "attract"]] as const) {
    const a = createExperiment(name, setting, count), b = createExperiment(name, setting, count);
    assert.ok(a.positions.length === count * 3 && a.tones.length === count && a.tones.every(tone => tone >= 0.4 && tone <= 1));
    assert.deepEqual(Array.from(a.positions), Array.from(b.positions), `${name}: the same experiment`);
    assert.ok(a.positions.every(v => Number.isFinite(v) && Math.abs(v) < 4));
    const target: PhenomenonTarget = { kind: "phenomenon", name, setting };
    assert.deepEqual(Array.from(createTargetPoints(target, count).positions), Array.from(a.positions), "the body forms it as it begins");
  }
  assert.throws(() => createExperiment("orbital", "1s", 0), /invalid-target/);
  assert.throws(() => createExperiment("nothing" as never, "", 10), /invalid-target/);

  // The cloud: 95 % of it within CLOUD_SCALE; its axis upright; bright where the wave is positive; points drawn afresh keep their tone's lobe.
  const atom = createExperiment("orbital", "2pz", count);
  let within = 0, agree = 0;
  for (let i = 0; i < count; i++) { if (Math.hypot(atom.positions[i * 3], atom.positions[i * 3 + 1], atom.positions[i * 3 + 2]) <= CLOUD_SCALE) within++; if ((atom.tones[i] > 0.8) === (atom.positions[i * 3 + 1] > 0)) agree++; }
  assert.ok(Math.abs(within / count - 0.95) < 0.012 && agree === count, `${(within / count * 100).toFixed(1)} % within; p_z's bright lobe is the upper one`);
  const start = atom.positions.slice();
  for (let k = 0; k < 120; k++) atom.step(1 / 60);
  let moved = 0, stillAgree = 0;
  for (let i = 0; i < count; i++) { if (atom.positions[i * 3] !== start[i * 3]) moved++; if ((atom.tones[i] > 0.8) === (atom.positions[i * 3 + 1] > 0)) stillAgree++; }
  assert.ok(Math.abs(moved / count - 0.44) < 0.02 && stillAgree === count && atom.report().redrawn === moved, `${(moved / count * 100).toFixed(0)} % of the points were drawn afresh in two seconds`);

  // The slits: every electron waits in the gun; then one by one they are found on the screen, slowly at first; the fringes show.
  const slits = createExperiment("slits", "two", count), scene = SLIT_SCENE, electrons = slits.report().electrons;
  assert.equal(electrons, count - Math.ceil(count / 12));
  const inGun = () => { let n = 0; for (let i = 0; i < count; i++) if (Math.hypot(slits.positions[i * 3], slits.positions[i * 3 + 1] - scene.gun.y) < scene.gun.radius + 0.02) n++; return n; };
  const onScreen = () => { let n = 0; for (let i = 0; i < count; i++) if (slits.tones[i] > 0.8 && slits.positions[i * 3 + 1] > scene.screen.bottom + 0.02 && slits.positions[i * 3 + 1] < scene.screen.top - 0.02 && Math.abs(slits.positions[i * 3]) < scene.screen.half) n++; return n; };
  assert.ok(inGun() === electrons && onScreen() === 0);
  const run = (seconds: number) => { for (let k = 0; k < seconds * 60; k++) slits.step(1 / 60); };
  run(scene.wait + scene.duration * 0.2);
  const early = slits.report().landed;
  assert.ok(Math.abs(early / electrons - 0.008) < 0.002 && onScreen() === early && inGun() === electrons - early, `after a fifth of the time ${early} electrons have landed (the cube: 0.8 %)`);
  // Unwatched, an electron is in the gun or on the screen: never between.
  run(scene.duration * 0.5);
  assert.equal(inGun() + onScreen(), electrons);
  run(scene.duration * 0.35);
  const done = slits.report();
  assert.ok(done.landed === electrons && onScreen() === electrons && Math.abs(done.visibility - 1) < 0.08, `all landed; visibility ${done.visibility.toFixed(3)}`);
  assert.equal(slits.step(1 / 60), false, "then it rests");
  // Watched: each electron flies through one slit — some are between the gun and the screen — and there are no fringes.
  const watched = createExperiment("slits", "watched", count);
  for (let k = 0; k < (scene.wait + scene.duration * 0.7) * 60; k++) watched.step(1 / 60);
  let between = 0, throughSlit = 0;
  for (let i = 0; i < count; i++) {
    const x = watched.positions[i * 3], y = watched.positions[i * 3 + 1];
    if (watched.tones[i] > 0.8 && y > scene.gun.y + scene.gun.radius + 0.03 && y < scene.screen.bottom - 0.02) { between++; if (Math.abs(x) < scene.screen.half) throughSlit++; }
    // At the barrier's height nothing is anywhere but in a slit or the barrier's own line.
    if (Math.abs(y - scene.barrier.y) < 0.004 && watched.tones[i] > 0.8) assert.ok(Math.abs(Math.abs(x) - scene.barrier.slit) < scene.barrier.gap, `an electron crosses the barrier at ${x.toFixed(3)}`);
  }
  assert.ok(between > 5 && throughSlit === between, `${between} electrons in flight`);
  for (let k = 0; k < scene.duration * 0.35 * 60; k++) watched.step(1 / 60);
  assert.ok(Math.abs(watched.report().visibility) < 0.08 && watched.report().landed === electrons);

  // The filings: sprinkled, then tapped into the field; a magnet's outline and its letters stay where they are.
  const paper = createExperiment("filings", "bar", count), outline = Array.from({ length: count }, (_, i) => i).filter(i => i % 12 === 0);
  const sprinkled = paper.positions.slice();
  assert.equal(paper.report().filings, Math.floor((count - Math.ceil(count / 12)) / 4));
  for (let k = 0; k < 6 * 60; k++) paper.step(1 / 60);
  assert.ok(paper.report().taps === FILINGS.taps && paper.report().aligned > 0.99);
  for (const i of outline) assert.ok(paper.positions[i * 3] === sprinkled[i * 3] && paper.positions[i * 3 + 1] === sprinkled[i * 3 + 1]);
  assert.ok(outline.every(i => paper.tones[i] === 1 && Math.abs(paper.positions[i * 3]) < 0.45 && Math.abs(paper.positions[i * 3 + 1]) < 0.12), "the bar's outline and its N and S");
  assert.equal(paper.step(1 / 60), false);

  // The playback: nothing but a phenomenon; its clock starts when the body has formed it.
  const playback = new ExperimentPlayback(), target = { visual: { kind: "phenomenon", name: "slits", setting: "two" }, hold: 60, label: "slits" } as MorphTarget;
  assert.equal(playback.sample({ visual: { kind: "plate" } } as never, 1 / 60, count, true), null);
  assert.equal(playback.report(), null);
  for (let k = 0; k < 300; k++) playback.sample(target, 1 / 60, count, false);
  assert.equal(playback.report()?.time, 0, "not before it is formed");
  for (let k = 0; k < 600; k++) playback.sample(target, 1 / 60, count, true);
  assert.ok(playback.report()?.name === "slits" && Number(playback.report()?.landed) > 0);
  assert.equal(playback.rest(), null); assert.equal(playback.report(), null);
  assert.ok(isSolidTarget({ kind: "phenomenon", name: "orbital", setting: "1s", solid: true }) && !isSolidTarget(target.visual));
});

test("v0.31 the physics pack: experiments by name, in English and Chinese, with their variants — and each says what it shows", () => {
  const found = (name: string) => { const match = visualForms.lookup(name); return match ? `${match.entry.id}${match.variant ? `#${match.variant}` : ""}` : null; };
  assert.deepEqual(visualForms.ids().filter(id => id.startsWith("physics.")), ["physics.orbital", "physics.double-slit", "physics.iron-filings", "physics.chladni"]);
  for (const [name, id] of [
    ["hydrogen atom", "physics.orbital"], ["electron cloud", "physics.orbital"], ["氢原子电子云", "physics.orbital"], ["原子轨道", "physics.orbital"],
    ["2p orbital", "physics.orbital#2pz"], ["hydrogen 3dxy", "physics.orbital#3dxy"], ["氢原子基态", "physics.orbital#1s"], ["4fz3 轨道", "physics.orbital#4fz3"],
    ["double slit experiment", "physics.double-slit"], ["双缝干涉", "physics.double-slit"], ["Young's double slit", "physics.double-slit"], ["single slit diffraction", "physics.double-slit#one-slit"],
    ["which path experiment", "physics.double-slit#watched"], ["iron filings", "physics.iron-filings"], ["magnetic field lines", "physics.iron-filings"], ["磁力线", "physics.iron-filings"],
    ["horseshoe magnet", "physics.iron-filings#horseshoe"], ["马蹄形磁铁", "physics.iron-filings#horseshoe"], ["repelling magnets", "physics.iron-filings#repel"],
    ["Chladni figures", "physics.chladni"], ["克拉尼图形", "physics.chladni"], ["the double slit experiment", "physics.double-slit"], ["physics.orbital", "physics.orbital"],
  ] as const) assert.equal(found(name), id, name);
  // Nothing the other packs own was taken, and plain words do not become experiments.
  for (const name of ["Orion", "yin yang", "Leo zodiac sign", "treble clef"]) assert.ok(found(name) && !found(name)!.startsWith("physics."), name);
  for (const name of ["2p", "3d", "one", "watched", "drum", "u"]) assert.equal(found(name), null, `"${name}" alone is not a form`);
  // Variants by their own names, as the variant of their form.
  const variant = (form: string, value: string) => visualForms.variant(visualForms.get(form)!, value);
  assert.deepEqual(["2p", "3d", "4f", "ground state", "3d x2-y2", "dz2", "1s", "3DXY", "nothing"].map(value => variant("physics.orbital", value)), ["2pz", "3dz2", "4fz3", "1s", "3dx2-y2", "3dz2", "1s", "3dxy", undefined]);
  assert.deepEqual(["one", "watched", "which path", "观测", "single slit"].map(value => variant("physics.double-slit", value)), ["one-slit", "watched", "watched", "watched", "one-slit"]);
  assert.deepEqual(["attract", "同极相斥", "u magnet", "horseshoe"].map(value => variant("physics.iron-filings", value)), ["attract", "repel", "horseshoe", "horseshoe"]);
  assert.deepEqual(["268", "drum", "drum 405", "523 hz"].map(value => variant("physics.chladni", value)), ["268-hz", "drum-302-hz", "drum-405-hz", "523-hz"]);
  assert.equal(visualForms.get("physics.orbital")!.variants!.length, 30);
  // What they render: an experiment (the cloud with depth, turning), or a plate driven at its own resonance.
  const cloudForm = visualForms.render("physics.orbital");
  assert.deepEqual(cloudForm.visual, { kind: "phenomenon", name: "orbital", setting: "3dz2", solid: true });
  assert.ok(cloudForm.orbit! > 0 && cloudForm.tilt! > 0 && cloudForm.transition?.form === 2.2);
  assert.deepEqual(visualForms.render("physics.double-slit", "watched").visual, { kind: "phenomenon", name: "slits", setting: "watched" });
  assert.deepEqual(visualForms.render("physics.iron-filings", "horseshoe").visual, { kind: "phenomenon", name: "filings", setting: "horseshoe" });
  const figure = visualForms.render("physics.chladni", "drum-405-hz").visual as PlateTarget;
  assert.ok(figure.kind === "plate" && figure.shape === "drum" && figure.own === true && figure.forced === true && Math.abs(figure.frequency - 405.5) < 1);
  assert.ok(Math.abs((visualForms.render("physics.chladni").visual as PlateTarget).frequency - 523) < 2);
  // Their notes: the facts, and that it is computed.
  for (const id of ["physics.orbital", "physics.double-slit", "physics.iron-filings", "physics.chladni"]) {
    const entry = visualForms.get(id)!;
    assert.ok(entry.hold! >= 60 && /not measured or filmed\.$/.test(entry.note!(undefined)), id);
    for (const item of entry.variants!) assert.ok(entry.note!(item.id).length < 1200);
  }
  assert.match(visualForms.get("physics.orbital")!.note!("2pz"), /2p z state \(n 2, l 1\).*Mean distance from the nucleus 5 Bohr radii \(265 pm\), energy -3\.40 eV, 0 spherical and 1 angular node /);
  assert.match(visualForms.get("physics.orbital")!.note!("3s"), /13\.5 Bohr radii \(714 pm\), energy -1\.51 eV, 2 spherical and 0 angular nodes/);
  assert.match(visualForms.get("physics.double-slit")!.note!("watched"), /a detector at each records which one.*the fringes are gone.*50 kV have a wavelength of 5\.36 pm; slits 0\.3 µm wide and 1 µm apart give fringes 5\.36 µrad apart/);
  assert.match(visualForms.get("physics.iron-filings")!.note!("repel"), /like poles facing \(they repel\).*midway between them there is no field at all/);
  // The tool says so, within what Codex keeps of a description.
  const description = TOOL_DESCRIPTIONS.show_form();
  assert.match(description, /physics experiment.*experiments: hydrogen's electron cloud \(variant "2pz"…\), double slit, iron filings, Chladni figures.*physics\.\{orbital,double-slit,iron-filings,chladni\}\.$/);
  assert.ok(Buffer.byteLength(codexDescription(description)) <= CODEX_PLUGIN_BUDGET.description);
  assert.ok(hubCommandSchema.safeParse({ type: "present", content: { kind: "form", form: "physics.orbital", variant: "4f3x2y-y3", label: "x" } }).success);
});

test("v0.31 show_form: an experiment by name is shown, held as long as it takes, and explained", async () => {
  const aion = await connectAion();
  try {
    const show = async (args: Record<string, unknown>) => {
      const r = await aion.call("show_form", args) as { isError?: boolean; content: { text: string }[]; structuredContent?: { shown?: string } };
      const presentation = (await aion.link.run(backend => backend.state())).presentation;
      return { error: Boolean(r.isError), text: r.content[0].text, shown: r.structuredContent?.shown, presentation };
    };
    type Shown = Awaited<ReturnType<typeof show>>;
    const form = (shown: Shown) => (shown.presentation as { form?: string } | null)?.form, chosen = (shown: Shown) => (shown.presentation as { variant?: string } | null)?.variant;
    const cloudShown = await show({ form: "hydrogen atom", variant: "2p" });
    assert.ok(!cloudShown.error, cloudShown.text);
    assert.equal(cloudShown.shown, "Hydrogen atom · electron cloud (氢原子电子云) · 2p z orbital");
    assert.match(cloudShown.text, /^Shown: form: Hydrogen atom · electron cloud .* 2p z orbital — .*The hydrogen atom's electron in the 2p z state.*not measured or filmed\. Answer in your own voice/s);
    assert.deepEqual([cloudShown.presentation?.kind, form(cloudShown), chosen(cloudShown), cloudShown.presentation?.hold], ["form", "physics.orbital", "2pz", 90]);
    const slits = await show({ form: "双缝干涉", variant: "观测", hold_seconds: 40 });
    assert.deepEqual([form(slits), chosen(slits), slits.presentation?.hold], ["physics.double-slit", "watched", 40]);
    assert.match(slits.text, /the fringes are gone/);
    const magnets = await show({ form: "horseshoe magnet" });
    assert.deepEqual([chosen(magnets), magnets.presentation?.hold], ["horseshoe", 75]);
    const plate = await show({ form: "chladni", variant: "drum" });
    assert.match(plate.text, /Sand on a Mylar drum head.*driven silently at its resonance near 302 Hz.*set_audio_visualizer \(mode plate\)/);
    // An ordinary form is as it was: its own hold, no note.
    const orion = await show({ form: "Orion" });
    assert.ok(orion.presentation?.hold === 10 && /^Shown: form: Orion[^.]*\. Answer in your own voice/.test(orion.text), orion.text);
  } finally { await aion.close(); }
});
