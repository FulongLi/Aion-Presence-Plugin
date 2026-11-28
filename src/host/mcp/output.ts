import { PROFILE_IDS } from "../../core/profiles";
import { z } from "zod";
import { AION_BODIES } from "../../core/body";
import { PRESENTATION_ROUTES } from "../../core/presentationRouter";
import { ACTIVITY_STATES } from "../../core/state";

const PRESENTATION_KINDS = ["form", "text", "result", "image", "terrain", "map", "clock", "number", "symbol", "emoji", "scene", "model", "music", "artifact", "writing", "animation", "interactive"] as const;

/** The structured result every Aion tool returns. */
export const presenceOutput = z.object({
  ok: z.boolean(),
  message: z.string(),
  state: z.enum(ACTIVITY_STATES),
  body: z.enum(AION_BODIES),
  presentation: z.object({
    id: z.string(), kind: z.enum(PRESENTATION_KINDS), description: z.string(), hold_seconds: z.number(),
    route: z.enum(PRESENTATION_ROUTES).describe("body: Aion's particle body became it. card: a high-fidelity card beside the body. hybrid: both."),
    reason: z.string().describe("Why this route (e.g. portrait-hybrid, fidelity, body-native, too-detailed-for-body)."),
  }).nullable(),
  surface: z.object({
    mode: z.enum(["embedded", "companion"]),
    open: z.boolean().describe("A companion window is connected, or the host is embedding Aion."),
    hooks: z.enum(["active", "not-detected"]).describe("active: the host's lifecycle hooks already reflect reading, editing, testing, building and completion."),
  }),
  shown: z.string().optional().describe("What the body shows, when you may want to say it: the local time, the form a name found, the person or place found."),
  source: z.object({ provider: z.string(), page: z.string().optional(), license: z.string().optional() }).optional()
    .describe("Where a looked-up picture or terrain came from (a public source), for attribution if asked."),
  greeting: z.object({
    due: z.boolean().describe("true once per newly opened Presence: introduce Aion in one short reply (see line); false: it is already open, do not greet again."),
    line: z.string().optional().describe("The canonical introduction in English. Word it naturally; keep the names and facts."),
    line_zh: z.string().optional().describe("The same introduction in Chinese, for a user writing in Chinese."),
  }).optional(),
  profile: z.object({
    id: z.enum(PROFILE_IDS), label: z.string(),
    off: z.array(z.string()).describe("What this profile leaves out: these tools are not in this conversation. Say so if asked for one."),
    guidance: z.string().optional().describe("The skill reference to read once for this profile."),
    fixed: z.boolean().optional().describe("true: set by the installation (AION_PROFILE); it cannot be changed by asking."),
    next: z.enum(PROFILE_IDS).optional().describe("The profile the next conversation will run in, when it differs (a switch applies there)."),
    note: z.string().optional(),
  }).optional().describe("v0.10: the profile Aion runs in (open_presence reports it)."),
  markers: z.array(z.object({ label: z.string(), lat: z.number(), lon: z.number(), color: z.string() })).optional()
    .describe("The places marked on the map or terrain on show, with their real coordinates (say them if useful)."),
  colors: z.object({ base: z.object({ hex: z.string(), name: z.string() }), accent: z.object({ hex: z.string(), name: z.string() }) }).optional()
    .describe("Aion's colours now: the particles' base colour and the accent of markers and highlights. Remembered across sessions."),
  music: z.object({
    title: z.string(), clef: z.string(), time: z.string().optional(),
    notes: z.array(z.record(z.string(), z.unknown())).describe("Each note: its pitch and name, solfège, frequency (Hz), duration, and where it sits on the staff."),
    playback: z.enum(["playing", "blocked", "requested", "no-window", "stopped"]).optional()
      .describe("playing: sounding in Aion's window now. blocked: the browser needs one click in Aion's window first (say so). requested: sent (the embedded view does not report). no-window: Aion is not open."),
    lesson: z.object({ id: z.number(), title: z.string(), step: z.number(), steps: z.number(), language: z.string(), text: z.string(), question: z.boolean().optional() }).optional()
      .describe("The lesson step on show. text is the teaching point: say it in your own words, in the user's language."),
    answer: z.object({ correct: z.boolean(), expected: z.string(), heard: z.string().nullable() }).optional(),
    concept: z.object({ id: z.string(), title: z.string(), title_zh: z.string(), point: z.string(), point_zh: z.string(), handwriting: z.string().optional() }).optional(),
  }).optional(),
  audio: z.object({
    enabled: z.boolean(), source: z.string(), mode: z.string(), intensity: z.string(), sensitivity: z.number(),
    codex: z.string().describe("Codex voice capture: streaming (real audio drives the body), starting, waiting (for Codex's audio), off, unavailable (why) or failed (why)."),
    voice_sync: z.string().optional().describe("Codex Voice Sync (remembered): off, or on with where it stands (following Codex's voice, waiting, why not)."),
    system: z.string().describe("Other apps' sound: as codex."),
    microphone: z.string().optional(), tab: z.string().optional(),
  }).optional().describe("How Aion responds to sound, and which sources are really connected. Never claim a source is connected unless it says so."),
  writing: z.object({
    text: z.string(), title: z.string(), system: z.string(), convention: z.string(), note: z.string().optional(), notes: z.array(z.string()).optional(),
    symbols: z.array(z.object({
      symbol: z.string(), strokes: z.array(z.string()).describe("Where the pen goes in each stroke, in order (stroke 1 first)."),
      names: z.array(z.string()).optional(), form: z.string().optional(), pinyin: z.array(z.string()).optional(), definition: z.string().optional(),
      radical: z.string().optional(), radical_strokes: z.array(z.number()).optional(), decomposition: z.string().optional(),
      etymology: z.record(z.string(), z.unknown()).optional(), traditional: z.array(z.string()).optional(), simplified: z.array(z.string()).optional(),
      converted_from: z.string().optional(),
    })),
    stroke: z.object({ symbol: z.number(), n: z.number(), direction: z.string() }).optional().describe("The stroke being written now (or repeated): which symbol (from 1) and which of its strokes."),
    playback: z.enum(["playing", "paused", "finished"]), speed: z.number(),
  }).optional().describe("What is being written: its convention, each symbol's strokes in order, and (Chinese) its dictionary facts, for your explanation."),
  animation: z.object({
    title: z.string(), seconds: z.number(), actions: z.array(z.string()), playback: z.enum(["playing", "paused", "finished"]), speed: z.number(),
  }).optional().describe("The action sequence on show: what it does and its length. Do not narrate every movement."),
  card: z.record(z.string(), z.unknown()).optional().describe("The interactive card: application, lifecycle, layout, state, selection, model, commands."),
  route: z.record(z.string(), z.unknown()).optional().describe("v0.5: how a generated scene is shown (body, card or hybrid), why, what it needs and what is approximated."),
  journey: z.record(z.string(), z.unknown()).optional().describe("v0.6 plan_route: the route on show — places, mode, distance, time, climbing, highest point, source, warnings."),
  url: z.string().optional().describe("The local companion window address (open_presence only)."),
  welcome: z.enum(["shown", "done"]).optional().describe("v0.6 open_presence: the getting-started welcome is on show in Aion's window, or was already seen."),
  window_opened: z.boolean().optional(),
  fullscreen: z.enum(["requested", "not-requested"]).optional(),
  immersive: z.object({
    requested: z.boolean(),
    path: z.enum(["host-fullscreen", "companion-fullscreen", "companion-window", "none"])
      .describe("host-fullscreen: asked the host for its fullscreen display mode (the host's own composer or voice controls may stay). "
        + "companion-fullscreen: a foreground window that enters true fullscreen at the user's first click on Enter Presence. "
        + "companion-window: a foreground window only. none: not requested."),
    needs_gesture: z.boolean().describe("The browser requires one click (Enter Presence) before true fullscreen."),
  }).optional(),
});
export type PresenceOutput = z.infer<typeof presenceOutput>;
