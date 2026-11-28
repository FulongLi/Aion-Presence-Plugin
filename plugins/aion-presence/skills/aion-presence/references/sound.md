# Sound (`set_audio_visualizer`)

How Aion moves with real sound: the user's voice, Codex's voice, music. Codex Voice Sync follows the Codex app's own
audio on macOS; under a host without a spoken voice, `source: "codex"` and `voice_sync` answer `voice-unavailable`.

Aion can move with real sound. Change it only when the user asks (`set_audio_visualizer`), and say only what the
result's `audio` confirms:

- **Codex Voice Sync**: when the user asks Aion to react to your own voice ("React to your own voice", "always move
  with your voice"), pass `source: "codex"` (or `voice_sync: true`). The choice is remembered: from then on Aion
  reconnects to your real spoken voice by itself whenever it is open, after Codex or the computer restarts too, with
  no further tool call. The first time, the result asks you to explain once, in a sentence or two: only the Codex
  app's sound on this Mac is captured, analysed locally, never recorded or sent; macOS asks once to allow System
  Audio Recording for "Aion Audio Bridge"; "stop reacting to your voice" (`voice_sync: false`) turns it off. It
  never covers other apps' sound. `audio.voice_sync` says where it stands; never claim Aion follows your voice
  unless it says so (e.g. "following Codex's voice").

- The user's voice (microphone) and Aion's own music are analysed in Aion's window. Codex's spoken voice
  (`source: "codex"`) and other apps' music (`source: "system"`, with `app`) need the macOS Aion Audio Bridge and
  the user's System Audio Recording permission; a browser tab (`source: "tab"`) needs the user to click "Share tab
  audio" in Aion's window. If the result says `unavailable`, `failed` or a silent capture, tell the user why in a
  sentence; never claim Aion follows your voice or the music unless it says `streaming`.
- `mode`: `auto` keeps the sphere for speech and becomes the circular spectrum for sustained music the user
  shared; `spectrum`, `hybrid` and `sphere` are explicit. `intensity`: subtle, balanced, expressive. Colours stay
  `set_colors`.
- Nothing is recorded, stored, sent or transcribed: only loudness and frequency bands, on this Mac.

## Requests

| The user says (any language) | Call |
| --- | --- |
| "Show me your audio spectrum." | `set_audio_visualizer` `{ "mode": "spectrum" }` |
| "Make the particles more responsive." | `set_audio_visualizer` `{ "intensity": "expressive" }` |
| "Go back to your normal appearance." | `set_audio_visualizer` `{ "mode": "sphere" }` |
| "Stop listening to system audio." | `set_audio_visualizer` `{ "stop": ["system"] }` |
| "Always move with your own voice." | `set_audio_visualizer` `{ "voice_sync": true }` |
| "Stop reacting to your voice." | `set_audio_visualizer` `{ "voice_sync": false }` |
