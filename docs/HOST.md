# What the host allows: capabilities and limitations

Aion never pretends a capability exists. This is what the current hosts and browsers actually expose, as checked
for v0.3 (Codex CLI 0.159.2, bundled with the ChatGPT desktop app; Chrome 154; macOS 26), and what Aion does with it.

## Assistant audio (real "speaking")

| Question | Answer |
| --- | --- |
| Does Codex expose the assistant's audio (a MediaStream, amplitude, timing) to plugins? | **No.** Codex's voice (`realtime_conversation`) runs in a native runtime inside the Codex process; the hooks, MCP and Skill interfaces carry no audio, level or voice-lifecycle signal. |
| Is frequency-reactive GPT speech possible today? | **No.** It needs real assistant audio. |
| What does Aion do instead? | `responding` is a semantic animation (the body visibly answers; no amplitude, no spectrum, no lip sync). The Stop hook reports only how long the final answer takes to say (from its length; the text never leaves the hook), and the body keeps answering for that long. |
| Where does real audio plug in? | `HostAudioSource` (src/core/audio.ts). A host that exposes assistant audio needs one adapter; the engine then drives SCF's audio-reactive speech motion and echo guard. |

Aion never starts its own voice or model session to obtain audio.

**v0.4 findings** (Codex CLI 0.162, ChatGPT desktop 26.1007, macOS 26.6; details in [AUDIO-BRIDGE.md](AUDIO-BRIDGE.md)):

- The Codex **app-server** protocol now has `thread/realtime/outputAudio/delta` (EXPERIMENTAL): the assistant's
  output audio as PCM chunks, sent to app-server clients. That is the right source for real speech motion, once it
  is stable and a plugin may observe it. Plugins (MCP, hooks, Skill) still receive no audio.
- **Core Audio process taps** (macOS 14.2+) can capture one app's output in isolation, with about 50 ms latency and
  1–2 % CPU, after the user grants "System Audio Recording Only". A standalone prototype is in
  `experiments/audio-bridge/`. It is not part of the plugin and is not yet verified against Codex Voice itself.
- ScreenCaptureKit can do the same with a broader permission (screen recording). Not used.

**v0.4.2** (codex-cli 0.162.0-alpha.17.2, ChatGPT desktop with Codex 155, macOS 26.6): the app-server's output audio is
delivered only to its own client over a private pipe (and not at all in the WebRTC transport), so plugins still get
no audio from the host. The Core Audio bridge is integrated as the capture adapter (`native/audio-bridge/`,
`set_audio_visualizer` source `codex`): when the user asks for it and macOS allows it, Codex's real voice becomes a
`HostAudioSource` and Aion speaks with it. Not yet verified against a real Codex voice session; until a capture is
streaming, `responding` stays semantic. See [AUDIO-REACTIVE.md](AUDIO-REACTIVE.md).

**v0.4.3** (codex-cli 0.162.0-alpha.17.2): Codex Voice Sync makes the bridge path a remembered choice that reconnects by
itself whenever Aion is open (see [AUDIO-REACTIVE.md](AUDIO-REACTIVE.md)). Still not verified against a real voice session.

## Speech output controls (v0.4.3)

| Question | Answer |
| --- | --- |
| Can a plugin set Codex's speech rate, prosody, pause length or volume? | **No.** The app-server protocol of codex-cli 0.162.0-alpha.17.2 (generated schema, checked for this release) has no rate, speed, prosody, pause or volume parameter for realtime voice. |
| Voice selection? | The protocol lists realtime voices (`RealtimeVoice`, `RealtimeVoicesList`: alloy, ash, ballad, cedar, coral, marin, sage, shimmer, verse …) for **app-server clients** — the desktop app's own UI. MCP servers, hooks and Skills cannot set it. |
| What does Aion do? | Narration guidance in the Skill: calmer, shorter, unhurried replies with natural pauses, per context (conversation, storytelling, music teaching, writing, animations). It changes what is said and its pacing, not the synthesis. The Skill tells Codex never to claim it changed the voice's speed or the voice itself; those are Codex's own voice settings. |
| Slowing the audio down? | Not done: stretching playback would distort the voice, and the audio is not Aion's to alter. |

## Echo without host audio

Without the host's audio, Aion cannot tell Codex's voice from the user's when both come from the room. It is
conservative: while Codex is `responding` (and while that sound continues without a pause afterwards, at most 20 s),
the microphone is not taken as the user. A `responding` state that never ended stops counting after 45 s, so it can
never block listening indefinitely. With headphones there is no echo at all. Real barge-in detection needs real host
audio; Codex's own interrupt (the Interrupt hook) still ends an answer at once.

## Embedded (MCP Apps) mode

| Question | Answer |
| --- | --- |
| Does Codex render MCP Apps? | Not by default: `enable_mcp_apps` is "under development" and off in Codex 0.159.2. With a default Codex, Aion uses the companion window. Aion decides from what the host declares, never from a guess. |
| Fullscreen when embedded? | Aion asks the host for its `fullscreen` display mode (MCP Apps `ui/request-display-mode`). The host decides and may refuse; Aion then carries on inline. |
| Does embedded fullscreen hide the host's composer, voice controls or overlays? | **Not necessarily, and Aion does not try.** The MCP Apps specification does not define it; a host may keep its own UI above the view. That is the host's UI and is respected. |

## Companion (browser) mode

| Question | Answer |
| --- | --- |
| Foreground? | A newly launched app window comes to the front and fills the screen. A page cannot raise its own window later (`window.focus()` from the background is ignored, and Aion never loops on it). When Chrome reports the open window hidden (minimized, or occluded as Chrome judges it), "Open Aion" launches a new window in front and the old one closes itself. Chrome does not always report a covered window as hidden (in testing, a window covered by another Chrome window stayed "visible"), and focus is no substitute (a pending permission prompt takes it from a window that is in front), so in that case Aion stays where it is rather than churning windows; `open_presence` says it is already open on screen. |
| Always on top? | **Not available** in a normal browser. Aion does not simulate it. |
| Window size? | When Chrome is already running it ignores size flags for the new window, so the page sizes its own app window to the available screen (allowed for app windows; menu bar and dock stay). |
| True fullscreen? | **Needs one user gesture.** Browsers only enter fullscreen from a click or key press. Aion shows one quiet "Enter Presence"; that click requests fullscreen synchronously (and starts audio). No flag or trick bypasses this. |
| Does fullscreen survive visuals? | Yes. Visual transformations never leave it. |
| Can the user leave? | Always: Esc (or the browser's own control). Aion respects it and never re-enters by itself; F or the corner control returns to fullscreen. |
| Default browser not Chromium? | The page opens in the default browser; fullscreen still works from the click, without app-window sizing. |

## Microphone

Requested once, when Presence opens; one browser permission. Refused: Aion keeps working, says so once, and never
asks again by itself. The AnalyserNode fallback (browsers without MediaStreamTrackProcessor) may wait for a first
click (autoplay policy); Enter Presence provides it. See [MICROPHONE.md](MICROPHONE.md) for the real-device check.

## What needs the user

- Trusting the Codex hooks once (`/hooks`), for real work states and the answer tail. Without them the Skill sets the
  main states and `responding` settles after 30 s.
- Allowing the microphone once.
- One click on Enter Presence for true fullscreen in the companion.

## Lifecycle hooks

| Codex event | Aion |
| --- | --- |
| `UserPromptSubmit` | thinking (with a small acknowledging nod) |
| `PreToolUse` | editing · reading · testing · building · working, by tool and command |
| `PostToolUse` | back to thinking after a short settle |
| `Stop` | complete, then rest — after `responding`, Aion keeps answering for as long as the answer takes to say |
| `Interrupt`, `SessionEnd` | idle |

The hook prints nothing, always exits 0 and never blocks a tool. It forwards only the event name, the tool name,
for shell tools the start of the command line, and at the end of a turn one number: how many seconds the final
answer takes to say (computed from its length inside the hook; the text itself is never forwarded). v0.28: for the
user's message (`UserPromptSubmit`) and the final answer (`Stop`) it also forwards the **tone** as one expression and
at most one gesture, chosen inside the hook by fixed rules (`src/host/hooks/mood.ts`) — again never the text — which
Aion's face and its companions show ([EYES.md](EYES.md#it-answers-the-conversation-v028)). Without trusted hooks Aion
still works; the Skill then sets the main states itself.

## Surfaces and immersive mode

- **Companion** (the default on every host since v0.6): a chrome-less Chromium app window (else the default browser)
  that opens in the foreground and sizes itself to the screen. Browsers allow true fullscreen only from a user gesture, so it offers
  one quiet **Enter Presence**; after that click Aion stays fullscreen for the whole session (visuals never leave
  it). Esc always exits and is respected; **F** returns.
- **Embedded** only when the user asks for it (`surface: "embedded"`) and the host declares MCP Apps support
  (`io.modelcontextprotocol/ui` with `text/html;profile=mcp-app`). Immersive asks the host for its fullscreen display
  mode; the host decides, and its own composer or voice controls may stay visible — that is the host's UI, not
  something Aion fights.

Codex currently runs plugin skills, MCP servers and hooks, but its MCP Apps rendering (`enable_mcp_apps`) is under
development and off by default, so with a default Codex Aion uses the companion window. Aion never pretends a
capability exists; `open_presence` reports the mode and the immersive path it used. What every host and browser
actually allows — assistant audio, fullscreen, foreground, always-on-top — is in this page.

## v0.6: Aion's own window and the first-run welcome

**Own window by default.** "Open Aion" opens (or reuses) Aion's companion window on every host. Embedding is a request
(`surface: "embedded"`, or `AION_PRESENCE_SURFACE=embedded` for the v0.5 behaviour); a host without MCP Apps gets the
window instead, and the result says so. A host that renders MCP Apps still shows the `open_presence` view in the
conversation (the tool declares it); that view shows "Aion is open in its own window." rather than a second Aion.

**One window.** Before launching a window, the Aion process tells the shared hub (`launching`, for 20 s, until a
window connects); another conversation's "Open Aion" meanwhile waits for that window instead of opening another
(`open_presence` says "already opening"). An open window is reused; one hidden behind others or minimized is replaced
by a new foreground window and closes itself (as since v0.4).

**Lifecycle**, as tested (`tests/v06.test.ts`, `tests/immersive.test.ts`, `npm run smoke`):

| Situation | Behaviour |
| --- | --- |
| First installation, first session | the window opens by itself once (first run, since v0.3) with the welcome |
| "Open Aion" after that | the window opens without the welcome; Codex greets once |
| Repeated "Open Aion" | no second window; "already open" (or brought forward if hidden) |
| Window closed, then "Open Aion" | a new window |
| Codex restarted while Aion is closed | the hub starts again; the token is kept, so an old window reconnects |
| Hub briefly unreachable | the window rests ("Resting · I'll be back…") and reconnects by itself every 2 s |
| Microphone permission denied | Aion keeps working without listening, says so once |
| Several conversations at once | one hub, one window (the launch guard) |
| No browser can be launched | `window_opened: false` and the address to open |
| Embedded asked for on an MCP Apps host | embedded, as before |

Fullscreen still needs the user's click (Enter Presence); closing the window and Esc are always the user's.

**The welcome** (v0.6) was a short panel below the body with a paragraph, three examples, Get started and Skip. Since
v0.7 it is spoken — see below. It is still shown once per installation (`welcome-complete` in the plugin data
directory), again on request ("Show me the introduction again" → `open_presence` with `welcome: true`), in English or
Chinese by the window's language, and the window still cannot send a request to Codex (examples are copied).

## v0.7: the spoken welcome

The first time Aion's window opens, Aion **speaks** a short introduction instead of showing a paragraph:

> Hello, I'm Aion. I'm your visual companion, powered by Codex. I can help you explore the world, visualize ideas,
> create three-dimensional models, and bring your projects to life. Just tell me what you'd like to create or explore.

(In Chinese: 你好，我是 Aion。我是你的视觉伙伴，由 Codex 驱动。…) About 15–17 s with the macOS voices measured.

| Speaking (the caption follows the voice) | The browser wants a click first | No on-device voice: a few lines instead |
| --- | --- | --- |
| ![Speaking](media/v0.7.0/welcome-speaking.jpg) | ![Listen to the welcome](media/v0.7.0/codex-welcome.jpg) | ![Text](media/v0.7.0/welcome-text.jpg) |

**What is on screen.** The living body (it barely moves aside), a small "Welcome to Aion", the sentence being spoken as
a caption, a speaking indicator, **Skip** (Close once finished), **Replay**, and **?**, which opens the three example
requests (copied, as before). No panel covers the stage.

**Which voice.** There is no speech-output API for a plugin in any host Aion supports: Codex's voice is not exposed as a
controllable stream to MCP servers, and the audio bridge only *captures* audio. So the window speaks with the browser's
Speech Synthesis API, which on macOS uses the system's own voices. Aion chooses an **on-device** voice in the user's
language and region (enhanced or premium first; never a network voice such as Chrome's "Google …" voices, which would
send the text to a service; never a novelty voice). No model, no key, no download. If no on-device voice speaks the
language, the script stands in as a few lines of small text.

**The body while speaking.** The synthesizer gives no amplitude, so Aion does not pretend to lip-sync: while it speaks
its body takes the engine's semantic *answering* field (warm, a gentle swell — the same field as Codex responding), and
each sentence's real onset (reported by the synthesizer) gathers it slightly. It returns to its normal sphere when the
welcome ends.

**When it speaks.** After the body has appeared and waved, and only when nothing else is happening: while Codex is
working or answering (hook activity), the user is talking (the microphone) or Codex's real voice is audible (the
bridge), it waits; after 12 s of waiting it offers "Listen to the welcome" instead. A new turn while it speaks stops it.
A visual request stops it and puts it away (the user has started). Closing the window stops it at once.

**Autoplay.** Chrome refuses speech before the user has interacted with the page. Measured on this Mac (Chrome, Aion's
own app window, a fresh installation, nobody touching it): the welcome reached "offered" after 3.2 s — one button,
"Listen to the welcome" — and nothing was recorded as heard. Aion does not work around the policy (no
`--autoplay-policy` switch on its window). A Chrome started by automation (Playwright) allowed it without a click.

**What is remembered** (`welcome-complete`, now with how it ended): `spoken` (heard to the end), `skipped`, `started`
(a visual request came first), `interrupted` (a turn or closing the window *after* it began), `read` (the text
alternative was on screen 9 s). A welcome that never began — refused, no voice, the window closed first — is not
remembered, so the next first launch tries again.

**Codex does not repeat it.** When the window speaks the welcome, `open_presence` tells Codex not to introduce Aion and
to answer in a few words, so Codex's own voice does not talk over Aion's (the Skill says the same).

**Verification** (`docs/SCENE-GENERATION-TESTS.md` keeps the categories apart): the lifecycle as a pure state machine
(`tests/v07-welcome.test.ts`); every path in the real renderer with a stand-in synthesizer (`npm run smoke -- --only=welcome`:
waits for Codex, four sentences, English and Chinese, an on-device voice chosen over a network one, captions, Replay, ?,
Skip, autoplay refused → Listen → spoken, no voice → text, a visual and closing the window); the real system voices
(`npm run welcome:speech`: Samantha 15.6 s, Tingting 16.8 s, Chrome 155); Aion's real app window (`-- --app-window`:
the autoplay result above); and **heard** — the owner confirmed both languages were audible and natural (2026-10-22).

## v0.11: hosts other than Codex — Claude Code (preview)

Aion's core never depended on which agent drives it; v0.11 makes that explicit. The host is data (`src/core/host.ts`):
its name, where Aion must say it, and what it offers. What the model reads (tool descriptions, the server's
instructions, the Skill) addresses it as "you" and names no host; what the *user* reads (the window's welcome, "restart
…") names the host that is really there.

| | Codex | Claude Code |
| --- | --- | --- |
| Package | `plugins/aion-presence/plugin.json`, marketplace `.agents/plugins/marketplace.json` | `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json` at the repository root |
| How the server knows | the default | `AION_HOST=claude-code` (set by the package), or `CLAUDE_PLUGIN_ROOT` in its environment |
| Plugin data directory | `PLUGIN_DATA` | `CLAUDE_PLUGIN_DATA` |
| Skill | `skills/aion-presence` | the same files (`aion-presence:aion-presence`) |
| Lifecycle hooks | `hooks/hooks.json` (7 events, with `Interrupt`) | `hooks/claude-code.json` (SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, Stop, SessionEnd — the same payload fields) |
| An interrupted answer | the `Interrupt` hook rests the body at once | **no such event**: a work state left behind expires by itself (Aion's existing expiry) |
| The host's spoken voice | Codex Voice Sync (macOS) | **none**: `set_audio_visualizer` `source: "codex"` answers `voice-unavailable`; the user's voice and music still work |
| Aion's tool names | `aion_presence` namespace | `mcp__plugin_aion-presence_aion-presence__<tool>`; Claude Code may load them on demand (tool search) — the Skill says to search by name |
| Tool-metadata budget | 64,000 B, tools silently hidden beyond it ([MCP-TOOLS.md](MCP-TOOLS.md)) | none of that kind documented; descriptions are cut at 4,096 characters (Aion's longest is under 1,000) |
| Embedded view (MCP Apps) | off by default | not documented as rendered: Aion uses its own window |

**Why the repository root is the plugin under Claude Code.** Claude Code always loads `hooks/hooks.json` from a plugin's
root, in addition to any hooks the manifest names. `plugins/aion-presence/hooks/hooks.json` is Codex's (its `${PLUGIN_ROOT}`
variable and `Interrupt` event mean nothing to Claude Code), so that directory cannot be Claude Code's plugin root without
changing a file Codex relies on. The root manifest instead points at `plugins/aion-presence/skills`, its own hooks file and
the runtime. Cost: Claude Code copies the whole repository into its plugin cache — about 89 MB, of which 67 MB is
`docs/media` — where Codex copies 17 MB. Moving the media out of the repository tree would remove most of it for both.

**Checked with the real CLI** (Claude Code 2.1.332, Linux, an isolated `CLAUDE_CONFIG_DIR`):

- `claude plugin validate .` passes, with two notes: `CLAUDE.md` at the plugin root is not loaded as project context
  (intended: it is for contributors), and there is no PNG icon (only needed for the public directory). It lists the
  skill, the six hooks, the MCP server and the declared network hosts.
- `claude plugin marketplace add ./` and `claude plugin install aion-presence@spirit-connect` succeed; `claude mcp list`
  reports `plugin:aion-presence:aion-presence … ✓ Connected`.
- The installed server, started with the environment Claude Code gives it, serves 32 tools, opens Aion's window with
  `&host=claude-code`, and keeps its files in `CLAUDE_PLUGIN_DATA`. In the real renderer the welcome then reads
  "powered by Claude Code" (`npm run smoke -- --only=welcome`).

**Not verified** — it needs a real Claude Code session, on the owner's account:

- that Claude loads the Skill and chooses Aion's tools from natural language as Codex does;
- that the hooks fire with the documented payloads and the body follows the work (the payloads in the tests are built
  from Claude Code's documentation, not captured from a session), and whether the user is asked to approve them;
- installing from GitHub rather than from a local path, and behaviour on macOS and Windows;
- everything that needs a model: scene generation, FreeCAD and simulation workflows, profiles.

The network hosts in `.claude-plugin/plugin.json` (`network.hosts`) are exactly the server's allowlist
(`src/host/resolver/net.ts`); a test holds them equal.

**Another MCP host** (no plugin system needed): start `runtime/aion-mcp.mjs` as a stdio MCP server with
`AION_HOST=generic` and give the agent `skills/aion-presence/SKILL.md` as instructions. Without hooks, the Skill's
`surface.hooks: "not-detected"` path applies: the agent sets Aion's state itself. Not verified with any such host.
