# Making your own companion

Aion's bundled companions (Pip, Stella, Nimbo, Sprout) are built from code and are deliberately simple. A character
you model yourself — in Blender or any tool that exports glTF — will look better, and Aion treats it exactly like its
own: it forms it in particles, moves it as a living body, plays its clips for Aion's states, and makes it answer the
conversation. This page is what such a model needs. Nothing here is required: a still mesh without a rig already
comes alive ([Alive](MODEL-LIBRARY.md#alive-v024)); each step below adds something.

## The file

- **Format**: glTF binary (`.glb`) is the one to use (Blender: File → Export → glTF 2.0, format *glTF Binary*). FBX
  works too ([FBX](MODEL-LIBRARY.md#fbx-v014)), but only `.glb` carries the material property described below.
- **Standing up, facing forward**: feet on the ground, looking along −Y in Blender (the front view, numpad 1) — that
  is +Z in glTF, toward the viewer in Aion. Any size; Aion scales it to its stage.
- **Simple and closed**: a few thousand to a few tens of thousands of triangles. Particles are placed on the surface
  by area, and surfaces hidden inside others are left out, so parts may overlap freely — no need to merge them.
- **Colours** come from materials (base colour), vertex colours or a base-colour texture. Aion is drawn in light on a
  dark stage: mid-bright, saturated colours read well; black reads as nothing.

## A face that reads

On a body made of dust, a face reads by light and by density.

- Make the **eyes separate meshes** with their own material, **white or very light**, slightly in front of the body's
  surface. Aion's own characters have no mouth: the eyes carry the expression and the body does the rest.
- Give that material more grains than its area would get: in Blender, select the material, *Custom Properties* → add
  `aionDensity` with a value of about **9** (0.25–12), and export with **Include → Custom Properties** ticked. Aion then
  gives those surfaces nine times the grains of their area. (Checked with Blender 4.0: the property arrives as the
  glTF material's `extras.aionDensity`.)

## Clips for Aion's states

Rig the character as you like (an armature; shape keys work too) and make short **looping** actions. Aion plays the
one whose **name** matches the state it is in — the whole name, or its last word:

| Aion is | Name the action | What Aion's own companions do |
| --- | --- | --- |
| idle | `Idle` | breathe, blink |
| listening | `Listen` (or none: Idle plays) | — |
| thinking | `Think` | tilt, narrow one eye, look up |
| working | `Work` (or none: Think plays) | — |
| answering | `Talk` | rise and settle in beats, lean toward the listener |
| done | `Happy` | a jump with squash and stretch, eyes squeezed |
| an error | `Sad` | lower, bowed, eyes half shut |

At most **five different clips** are used, each up to about three seconds (48 frames are kept; a longer clip is
sampled more coarsely). Make the first and last frame the same pose. In Blender's exporter keep *Animation* on and
export every action (*Animation → Mode: Actions*). An action you cannot rename can be mapped in the sidecar (below).
With these clips the character also **acts expressions**: when Aion is pleased it plays `Happy` for a few seconds,
when troubled `Sad`, when puzzled `Think` — whatever it is otherwise doing — and gestures (a nod, a shake of the
head, a jump, a turn) are added to the whole body by Aion, so they need no clip.

## Giving it to Aion

Put the `.glb` in `~/.aion-presence/my-models/` (create the folder). Next to it, optionally, `<file>.aion.json`:

```json
{ "name": "Mochi", "author": "you", "underlyingIp": "original", "states": { "idle": "Breathe", "complete": "Cheer" } }
```

Then, in Codex or Claude Code: "become Mochi, alive" — `show_model {model: "Mochi", animation: "alive"}`. Files in that
folder are picked up on every Aion install on the machine; changing the file re-imports it. To look at a model in
Aion's renderer without a host: `npx tsx scripts/models/playback.ts --out <dir> --model <file.glb>=<Name>`.

## Putting it in the plugin

A model becomes one of Aion's **bundled** companions only if it may be redistributed: your own original design (or
one whose licence allows it), not a likeness of someone else's character. Send the `.glb` (and the `.blend` if the
repository should be able to rebuild it); it goes into `plugins/aion-presence/assets/models/` with a manifest entry
in `library.json` that records its author, licence and rights ([Rights](MODEL-LIBRARY.md#rights-and-the-three-states)).
