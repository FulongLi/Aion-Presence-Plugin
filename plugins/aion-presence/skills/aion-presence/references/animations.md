# Short animations (`play_animation`)

Short scenes of Aion's flexible figure: the demos, and composing a sequence.

`play_animation` plays a short scene with Aion's own figure, rendered locally from Aion's particles (not a video):
its limbs are continuous, flexible curves that bend, follow through and settle. Curated demos: `walk-and-stop`
(natural walking), `thinking` (notices a question, pauses, hand to chin, gets it), `exploring` (notices a box,
approaches, examines, touches it, watches it react), `jump-over-obstacle`, `explain-diagram` (points at a diagram),
`pick-up-object`, `surprised-reaction`. Or a `sequence` you compose from approved actions — walk (to an x or an
object), jump (over a box or ball, or on the spot), pick-up and put-down, point (at a panel or a stage point), face,
gesture (wave, nod, shrug, surprise, think, look-around), react, crouch, wait, think (about a `question` object),
notice, examine and touch (a box or ball) — with at most three simple objects (box, ball, panel, question). Stage
positions run from −1.25 (left) to 1.25 (right). Turning toward a destination is automatic. Keep it to a few actions;
never supply joint values or code. "Animate the figure thinking" → `thinking`; "Make the figure explore this object"
→ `exploring` (or examine/touch on your own object). Say one sentence before or after it; `control_animation` pauses,
resumes, replays or slows it.

## Requests

| The user says (any language) | Call |
| --- | --- |
| "Animate a figure picking up a ball." | `play_animation` `{ "demo": "pick-up-object" }` |
| "Make the figure walk toward the box." | `play_animation` `{ "sequence": { "title": "Walk to the box", "start": { "x": -1 }, "objects": [{ "id": "box", "type": "box", "x": 0.6 }], "actions": [{ "do": "walk", "to": "box" }, { "do": "face", "toward": "viewer" }] } }` |
| "Replay the animation." | `control_animation` `{ "action": "replay" }` |
| "Pause." | `control_animation` `{ "action": "pause" }` |
