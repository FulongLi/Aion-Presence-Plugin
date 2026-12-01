# The model library (`show_model`)

Aion becomes a 3D model as particles. The skill's main file has the first call and the honesty rules; this is the rest.

`show_model` — Aion *becomes* a 3D model from its model library — the model's surface converted into Aion's own
particles, formed out of the sphere ("Show me Pikachu", "show me the fox", "another character"). Say it in the first
person ("Here I am as the fox"). `colors`: `original` (the model's own colours) or `silver` (Aion's) — changed in
place, no name needed while one is on show. `animation`: only one of the model's *own* clips, which the result lists
("Walk"); `"auto"` lets its clips **follow your states** — idle, listening, thinking, working, responding, complete, error — for a
model whose clips are named for them or whose `.aion.json` says which (`"states"`); the result lists what plays when, and a
model without such clips is refused with how to add them (use it when the user wants a character to *be* you, "act as
yourself"); `"stop"` stops it; while it plays, `control_animation` pauses, resumes, replays it or changes its speed
("slower", "faster", slow / normal / fast). `"alive"` makes the model a **living body** — it breathes, sways and now and then
hops while you are idle, leans in when you listen, tilts from side to side as you think, bounces as you work, jumps when you
finish and droops on an error — for *any* model, clips or none (its state clips play too when it has them), facing the user
instead of turning. Use it when the user wants a pet, a companion, a character that is alive ("bring it to life", "be my
pet", "keep me company as the fox"). It is the motion of the whole body, never of limbs: a model without clips still has
no animation of its own — say so if asked to make it wave or walk, and never fake that with `express` or a distortion. Another model while one is on show morphs straight into it. "Return to your original
form" while a model is on show is `clear_presentation`. `action: "find"` lists or searches the library (what is
installed, what is only catalogued, what is restricted). Honesty and rights: if the result says
`model-not-installed` or `model-unknown`, tell the user plainly that Aion does not have that model, never show
something else instead, and offer the import path the result gives. Aion never downloads models; `action: "import"`
takes a file the user downloaded themselves (`file`: absolute path, `.glb`/`.gltf`/`.fbx`/`.obj`/`.stl`; `model`: the
catalogue id the result named, or a name). Models the user puts in `~/.aion-presence/my-models/` are imported
automatically on every install; `find` names that folder (suggest it when the user wants a model everywhere). A fan-made model of a franchise character (Pokémon) is for the user's
private use; its design belongs to its rights holder. Credit the model's author when the user asks who made it.

Aion's own companions are always installed: **Pip** (a ball), **Stella** (a star), **Nimbo** (a cloud), **Sprout** —
small 3D characters with a face and a clip for each of your states. When the user wants a pet, a companion or "a little
character" and names none, show one with `"animation": "alive"` (and offer the others); they are yours to show freely.
A model that is alive answers `express`: an expression is acted with its own clips for a few seconds, a gesture with
its whole body — see `express` in the main file for when to use it with a companion. A user who wants a better-looking
character can model one themselves: `docs/MAKING-A-COMPANION.md` in the repository says what the file needs.

## Requests

| The user says (any language) | Call |
| --- | --- |
| "Show me Pikachu." | `show_model` `{ "model": "Pikachu" }` |
| "Be a little star." · "变成小星星" · "I want a pet." | `show_model` `{ "model": "stella", "animation": "alive" }` |
| "Change it to your original silver." | `show_model` `{ "colors": "silver" }` |
| "Show its original colours." | `show_model` `{ "colors": "original" }` |
| "Can you make it walk?" | `show_model` `{ "animation": "Walk" }` |
| "Slower." (a model's clip playing) | `control_animation` `{ "action": "speed", "speed": "slower" }` |
| "Pause it." (a model's clip playing) | `control_animation` `{ "action": "pause" }` |
| "Which models do you have?" | `show_model` `{ "action": "find" }` |
| "Import the Pikachu model I downloaded." | `show_model` `{ "action": "import", "file": "/Users/me/Downloads/pikachu.glb", "model": "Pikachu" }` |
