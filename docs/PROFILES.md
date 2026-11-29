# Profiles

One Aion, set up for where it is used (v0.10). A **profile** decides which groups of tools a conversation is given. A
child learning to write needs no finite-element solver; an engineer needs no music lessons; a developer who only wants
a body that reflects the work needs neither. Fewer tools is less for the host's model to read and choose between — and
it is the room in which tools for one setting can be added without costing every other.

| Profile | For | Tool groups | Tools | Codex's measure |
| --- | --- | --- | --- | --- |
| `full` (default) | Everything Aion can do | all | 32 | 59,080 B |
| `focus` | A quiet body beside the work: it reflects what Codex is doing and shows results, code and changes | none (the core only) | 12 | 20,051 B |
| `learning` | Learners and children: writing, music, maps, pictures, stories, models, scenes | pictures, geography, objects, music, animation, cards | 30 | 56,940 B |
| `engineering` | Design work: CAD, simulation, 3D models, generated scenes, reference pictures | pictures, objects, animation, cards, cad, simulation | 25 | 42,714 B |

Measured by `npm run mcp:budget` at v0.13 (its last lines list every profile).

## The core and the groups

Every profile has the **core** — Aion itself: `open_presence`, `set_presence_state`, `set_body_form`, `express`,
`set_colors`, `set_audio_visualizer`, `show_form`, `show_glyph`, `show_text`, `show_result`, `show_artifact`,
`clear_presentation`.

| Group | Tools | Needs |
| --- | --- | --- |
| `pictures` | `show_image`, `show_portrait` | |
| `geography` | `show_terrain`, `show_map`, `mark_map`, `plan_route` | `cards` (a route is explored in its card) |
| `objects` | `show_scene`, `set_scene_view`, `show_model` | `animation` (a model's clip is paused by `control_animation`) |
| `music` | `show_music`, `play_music`, `music_lesson` | |
| `animation` | `show_stroke_animation`, `play_animation`, `control_animation` | |
| `cards` | `show_interactive_card`, `control_interactive_card`, `inspect_interactive_card` | |
| `cad` | `cad_model` | `cards` (the CAD viewer) |
| `simulation` | `simulate` (FEM on the CAD model; v0.13: circuits in ngspice, which need neither) | `cad`, `cards` |

Every tool is in the core or in exactly one group, and a profile must include what its groups need; the tests hold both
(`tests/v010-profiles.test.ts`). The definitions are data in `src/core/profiles.ts`; the MCP server registers the
profile's groups (`src/host/mcp/server.ts`), in the order hosts have always been given them.

## Choosing a profile

- **By asking**: "Switch to the learning profile", "Use everything again". Codex calls `open_presence` with `profile`;
  the choice is saved in `settings.json` in the plugin data directory (beside `autoOpen`).
- **By the installation**: `AION_PROFILE=focus` in the environment the MCP server starts in (a classroom machine, a
  shared screen). Then it cannot be changed by asking: `open_presence` answers `profile-fixed`.
- A setting that names no profile is never guessed at: Aion runs in Full and `open_presence` says what it found.

**A switch applies from the next conversation.** A host reads a server's tool list when a conversation starts and keeps
it, so the conversation in which the user asks stays as it was; Aion says so and never claims otherwise. Start a new
conversation (or restart Codex).

`open_presence` reports the profile in every result: `profile: { id, label, off, guidance?, fixed?, next?, note? }` —
`off` is what this conversation does not have, in a person's words; `next` the profile the next conversation will run
in, when it differs.

## What the Skill does with it

`SKILL.md` has a short *Profiles* section; each profile other than Full has a reference Codex reads once
(`references/profile-focus.md`, `profile-learning.md`, `profile-engineering.md`): how to speak and what to choose in
that setting, what is off, and how to switch. When the user asks for something a profile leaves out, Codex says in one
sentence that it is off in this profile, and answers in words — it never passes off another visual as the one asked for.

## Limits

- **A profile is not a safety boundary.** It decides what is offered. The Learning profile's guidance shapes how Codex
  speaks and what it chooses to show; Aion has no content filter of its own, and pictures come from public sources as
  they are.
- **The window does not know the profile yet.** The first-run welcome (spoken and on screen) is the same in every
  profile and mentions three-dimensional models, which Focus does not offer. The first run is in Full unless the
  installation fixes another profile.
- **Not verified against a real Codex session**: that Codex reads a profile's guidance, declines what is off in the way
  the Skill asks, and switches when asked. The unit tests cover the tool lists, the setting and the Skill's text.
- There is no profile yet for unattended public use (a counter, a kiosk): it needs tools Aion does not have (a menu, an
  order) and a host that is not a coding agent. The groups are where those would go.

## Adding a profile or a group

A profile: one entry in `PROFILES` (id, label, description, groups, optionally a guidance reference linked from
`SKILL.md`). A group: its tools in `GROUP_TOOLS`, a label, what it needs, and one `if (has("…"))` around its
registration in `server.ts`. `npm run mcp:budget` shows what the profile costs.
