import type { Node } from "three/webgpu";
import { abs, cos, float, int, max, min, pow, sin, smoothstep, step, vec3 } from "three/tsl";
import { EYE_GEOMETRY, FACE_WAVE, HEAD_RING } from "../../core/eyes/layout";
import type { PhysicsUniforms } from "./uniforms";

/**
 * Aion Eyes' rest position for one grain, from its binding (see core/eyes/layout.ts) and the eyes' live shape the
 * animator uploads each frame (four vec4 per slot in `u.eyes`: frame, lids, shape, light). Compute and material
 * evaluate the identical expression; `eyesPoint()` is its CPU reference. The edge and the fill share one formula and
 * differ only in their radius and light, so there are no divergent branches.
 */
export function eyesRest(bind: Node, local: Node, u: PhysicsUniforms) {
  const packed = bind.x.add(0.5).floor();
  const kind = packed.mod(8);
  // v0.25: six slots — the two eyes, then the mouth and the head once per home eye (core/eyes/layout.ts).
  const slot = packed.div(8).floor().mod(8);
  const base = slot.mul(4).toInt();
  // v0.26: the head's wave (the vec4 after the slots: lobes, amplitude, phase), for the head's grains only.
  const waving = u.eyes.element(int(FACE_WAVE / 4));
  const wave = float(1).add(waving.y.mul(cos(waving.x.mul(bind.y).add(waving.z))).mul(step(3.5, slot)));
  const frame = u.eyes.element(base), lids = u.eyes.element(base.add(1)), shape = u.eyes.element(base.add(2)), light = u.eyes.element(base.add(3));
  const phi = bind.y, radius = bind.z, tone = bind.w;
  const edgeK = float(1).sub(kind.abs().min(1)), fillK = float(1).sub(edgeK);
  const n = max(float(1.6), shape.x);
  // The point in shape space: a direction and a share of the outline's reach in it (a fill grain breathes slightly).
  const cp = cos(phi), sp = sin(phi);
  const reach = pow(pow(max(abs(cp), 1e-6), n).add(pow(max(abs(sp), 1e-6), n)), float(-1).div(n));
  // A large outline (a head) keeps a line as fine as an eye's: edgeNarrowing() in the layout.
  const narrow = min(float(1), float(0.5).div(max(frame.z, 1e-3)));
  // v0.29: a hollow head — its fill grains gathered onto the outline (HEAD_RING in the layout).
  const filled = radius.mul(float(1).add(sin(u.clock.mul(1.1).add(local.y)).mul(0.012).mul(light.z)));
  const ring = float(1).add(radius.div(EYE_GEOMETRY.fillRadius).sub(0.5).mul(HEAD_RING));
  const r = fillK.mul(filled.add(ring.sub(filled).mul(waving.w).mul(step(3.5, slot))))
    .add(edgeK.mul(float(1).add(radius.sub(1).mul(narrow).mul(narrow))));
  const su = cp.mul(reach).mul(r), sv = sp.mul(reach).mul(r);
  // The lids: the visible band at su, and the shape squashed into it.
  const vmax = max(max(float(0.05), abs(sv)), pow(max(float(0), float(1).sub(pow(max(min(float(1), abs(su)), 1e-6), n))), float(1).div(n)));
  const top0 = min(vmax, float(1).sub(lids.x.mul(2)).sub(lids.z.mul(su)));
  const bottom = min(max(vmax.negate(), float(-1).add(lids.y.mul(2)).add(lids.w.mul(float(1).sub(su.mul(su))))), top0.sub(0.05));
  const top = max(top0, vmax.negate().add(0.05));
  const squash = bottom.add(sv.add(vmax).div(vmax.mul(2)).mul(top.sub(bottom)));
  const closed = float(1).sub(smoothstep(0.15, 0.75, top.sub(bottom).div(vmax.mul(2))));
  // Into the world: sized, bent into an arc (the ends stay, the middle lifts), tilted about the eye's centre.
  const lx = su.mul(frame.z).mul(float(1).add(light.w.mul(squash))).mul(wave), ly = squash.mul(frame.w).add(shape.y.mul(float(1).sub(min(float(1), su.mul(su))))).mul(wave);
  const c = cos(shape.z), s = sin(shape.z);
  const depth = max(float(0), float(1).sub(su.mul(su)).sub(squash.mul(squash))).mul(EYE_GEOMETRY.depth).add(local.x);
  const position = vec3(frame.x.add(lx.mul(c)).sub(ly.mul(s)), frame.y.add(lx.mul(s)).add(ly.mul(c)), depth);
  // The fill is lit a little from above (friendly, not glassy); the edge glows a little more as the lids close.
  const fillLight = light.y.mul(float(0.93).add(sv.mul(0.09)));
  const lit = tone.mul(shape.w).mul(edgeK.mul(light.x).mul(float(1).add(closed.mul(0.2))).add(fillK.mul(fillLight)));
  // Fill grains are larger than edge grains: a dense, luminous body inside a crisp line, at every quality tier.
  // Smaller features (an eye inside a face, a mouth) are drawn with finer grains, a head with larger: fineness().
  const fine = frame.z.div(0.26).mul(0.5).add(0.5).clamp(0.62, 1).add(frame.z.sub(0.6).div(0.3).clamp(0, 1).mul(0.3));
  const grain = edgeK.mul(EYE_GEOMETRY.edgeGrain).add(fillK.mul(EYE_GEOMETRY.fillGrain)).mul(fine);
  return { position, tone: lit.clamp(0, 1), grain };
}
