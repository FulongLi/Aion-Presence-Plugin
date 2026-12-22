import type { ServerContext } from "@modelcontextprotocol/server";
import { packSymbol } from "../../../animation/stroke/registry";
import { plateOf } from "../../../audio/chladni/plate";
import { PLATE_FREQUENCY, type AudioSettings } from "../../../audio/settings";
import { describePresentation, type MusicLessonRef, type PresentationContent } from "../../../core/presentation";
import type { PresentationPreference } from "../../../core/presentationRouter";
import { lookupConcept, MUSIC_CONCEPTS } from "../../../music/glossary";
import { type Language, lessonById } from "../../../music/lessons/lessons";
import { type CheckedScore, checkScore, type MusicHighlight } from "../../../music/notation/score";
import { MUSIC_FORM_IDS } from "../../../music/visual/glyphForms";
import type { HubSnapshot } from "../../hub/protocol";
import { answerStep, buildScore, defaultTempo, events, highlights, type LessonPosition, moveLesson, noteFacts } from "../../music";
import { musicLessonInput, playMusicInput, setAudioVisualizerInput, showMusicInput } from "../../schemas";
import type { SurfaceMode } from "../../surface";
import { routeWords, type ToolContext } from "../context";
import { TOOL_DESCRIPTIONS } from "../descriptions";
import type { PresenceOutput } from "../output";

/** Music (v0.4.2): notation, playback and lessons. */
export function registerMusicTools(t: ToolContext) {
  const { link, server, modeFor, summarize, result, failure, run } = t;
  /** The lesson this server last showed: "next", "in Chinese" and answers continue it. */
  let lessonAt: LessonPosition | null = null;
  const musicFailure = (problem: string) => failure(`music-invalid: ${problem}. Fix it and try again, or explain in words.`);
  const musicOutput = (title: string, built: CheckedScore, language: Language = "en", extra: Partial<NonNullable<PresenceOutput["music"]>> = {}): NonNullable<PresenceOutput["music"]> => ({
    title, clef: built.clef, ...(built.score.time ? { time: built.score.time } : {}), notes: noteFacts(built, language), ...extra,
  });
  /** Waits (briefly) for Aion's window to say whether playback `id` is sounding. */
  const playbackState = async (id: number, mode: SurfaceMode): Promise<NonNullable<PresenceOutput["music"]>["playback"]> => {
    if (mode === "embedded") return "requested";
    let snapshot = await link.run(backend => backend.state());
    if (!snapshot.hub.viewers) return "no-window";
    const deadline = Date.now() + 2_000;
    while (Date.now() < deadline) {
      const report = snapshot.hub.surface.audio?.playback;
      if (report && report.id >= id) return report.state === "blocked" ? "blocked" : report.state === "playing" || report.state === "finished" ? "playing" : "stopped";
      snapshot = await link.run(backend => backend.state(snapshot.revision, snapshot.hub.id, Math.max(50, deadline - Date.now())));
    }
    return "requested";
  };
  const playbackWords = (state: NonNullable<PresenceOutput["music"]>["playback"]) => state === "blocked"
    ? " The browser is holding the sound until the user clicks once in Aion's window: ask them to."
    : state === "no-window" ? " Aion is not open, so nothing sounds: call open_presence first." : "";
  /** Shows a score as a music card (routed: card, or hybrid with a symbol) and, if asked, plays it. */
  const showScore = async (ctx: ServerContext, built: CheckedScore, title: string, options: {
    highlight?: MusicHighlight[]; caption?: string; symbol?: string; lesson?: MusicLessonRef; hold?: number; preference?: PresentationPreference;
    play?: boolean | readonly number[]; tempo?: number; volume?: number; language?: Language; lessonText?: string; answer?: NonNullable<PresenceOutput["music"]>["answer"];
  }) => {
    const content: PresentationContent = {
      kind: "music", title, score: built.score, ...(options.highlight?.length ? { highlight: options.highlight } : {}),
      ...(options.caption ? { caption: options.caption } : {}), ...(options.symbol ? { symbol: options.symbol } : {}), ...(options.lesson ? { lesson: options.lesson } : {}),
      ...(options.tempo ? { tempo: options.tempo } : {}),
    };
    let snapshot = await link.run(backend => backend.apply({ type: "present", content, hold: options.hold ?? 0, presentation: options.preference }));
    const mode = modeFor(ctx);
    let playback: NonNullable<PresenceOutput["music"]>["playback"];
    if (options.play) {
      const chosen = events(built, Array.isArray(options.play) ? options.play : undefined);
      if (chosen.ok) {
        snapshot = await link.run(backend => backend.apply({ type: "play", events: chosen.value, tempo: defaultTempo(options.tempo), volume: options.volume ?? 0.8, presentation: snapshot.presentation?.id }));
        playback = await playbackState(snapshot.playback!.id, mode);
      }
    }
    const lesson = options.lesson ? { id: options.lesson.id, title: options.lesson.title, step: options.lesson.step, steps: options.lesson.steps, language: options.lesson.language, text: options.lessonText ?? "", ...(options.lesson.question ? { question: true } : {}) } : undefined;
    const message = `Shown: ${describePresentation(content)}${snapshot.presentation ? ` — ${routeWords(snapshot.presentation)}` : ""}.${playback ? ` Playback: ${playback}.` : ""}${playbackWords(playback)} `
      + (lesson ? "Teach this step in your own words, in the user's language (music.lesson.text); then wait for them." : "Explain it in your own voice; music.notes has every note's name and place.");
    return result({
      ...summarize(snapshot, mode, message),
      music: musicOutput(title, built, options.language, { ...(playback ? { playback } : {}), ...(lesson ? { lesson } : {}), ...(options.answer ? { answer: options.answer } : {}) }),
    });
  };

  server.registerTool("show_music", {
    title: "Show music notation",
    description: TOOL_DESCRIPTIONS.show_music,
    inputSchema: showMusicInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args, ctx) => {
    if (args.symbol !== undefined && !MUSIC_FORM_IDS.includes(args.symbol)) return musicFailure(`symbol must be one of ${MUSIC_FORM_IDS.join(", ")}`);
    if (args.concept) {
      // A concept of the glossary: its curated, validated example, engraved exactly (v0.4.4).
      const concept = lookupConcept(args.concept);
      if (!concept) return musicFailure(`"${args.concept}" is not in the notation glossary (${MUSIC_CONCEPTS.map(c => c.title.en).join(", ")}); write it with notes instead`);
      const checked = checkScore(concept.score);
      if (!checked.ok) return musicFailure(checked.problem);
      const language = args.language ?? "en";
      const writing = concept.writing ? packSymbol(concept.writing)?.spec : undefined;
      const shown = await showScore(ctx, checked.value, concept.title[language], {
        highlight: concept.highlight, caption: args.caption ?? concept.caption[language], symbol: args.symbol ?? concept.form, hold: args.hold_seconds,
        preference: args.presentation, play: args.play, tempo: args.tempo ?? concept.tempo, language,
      });
      const structured = shown.structuredContent as PresenceOutput | undefined;
      if (structured?.music) structured.music.concept = {
        id: concept.id, title: concept.title.en, title_zh: concept.title.zh, point: concept.caption.en, point_zh: concept.caption.zh,
        ...(writing ? { handwriting: writing.symbol } : {}),
      };
      if (writing && structured) structured.message += ` A validated handwriting demonstration exists: show_stroke_animation {text: "${writing.symbol}"}.`;
      return shown;
    }
    const built = buildScore(args, args.title);
    if (!built.ok) return musicFailure(built.problem);
    const lit = highlights(args.highlight, built.score);
    if (!lit.ok) return musicFailure(lit.problem);
    return showScore(ctx, built.score, built.title, {
      highlight: lit.value, caption: args.caption, symbol: args.symbol, hold: args.hold_seconds, preference: args.presentation, play: args.play, tempo: args.tempo,
    });
  });

  server.registerTool("play_music", {
    title: "Play music",
    description: TOOL_DESCRIPTIONS.play_music,
    inputSchema: playMusicInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args, ctx) => {
    if (args.stop) return run(ctx, backend => backend.apply({ type: "stop-music" }), () => "Music stopped.");
    if (args.notes?.length || args.scale) {
      const built = buildScore(args);
      if (!built.ok) return musicFailure(built.problem);
      return showScore(ctx, built.score, built.title, { play: args.only?.length ? args.only : true, tempo: args.tempo, volume: args.volume });
    }
    // The music on show.
    const snapshot = await link.run(backend => backend.state());
    const shown = snapshot.presentation?.kind === "music" ? snapshot.presentation : null;
    if (!shown) return failure("no-music: no music is on show. Give notes or a scale (they are shown as they play), or use show_music first.");
    const check = checkScore(shown.score);
    if (!check.ok) return failure("no-music: the music on show cannot be played.");
    const chosen = events(check.value, args.only);
    if (!chosen.ok) return musicFailure(chosen.problem);
    const played = await link.run(backend => backend.apply({ type: "play", events: chosen.value, tempo: defaultTempo(args.tempo), volume: args.volume ?? 0.8, presentation: shown.id }));
    const mode = modeFor(ctx);
    const playback = await playbackState(played.playback!.id, mode);
    return result({
      ...summarize(played, mode, `Playing ${args.only?.length ? `note${args.only.length > 1 ? "s" : ""} ${args.only.join(", ")} of ` : ""}${shown.title} (${playback}).${playbackWords(playback)} Do not narrate this tool call.`),
      music: musicOutput(shown.title, check.value, shown.lesson?.language, { playback }),
    });
  });

  server.registerTool("music_lesson", {
    title: "Music lesson",
    description: TOOL_DESCRIPTIONS.music_lesson,
    inputSchema: musicLessonInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args, ctx) => {
    // The lesson on show (any Aion process may have shown it), else the one this server remembers.
    const shown = (await link.run(backend => backend.state())).presentation;
    const current = shown?.kind === "music" && shown.lesson ? { id: shown.lesson.id, step: shown.lesson.step, language: shown.lesson.language } : lessonAt;
    if (args.answer !== undefined) {
      if (!current) return failure("no-question: no practice question is on show. Start one with lesson 8.");
      const step = lessonById(current.id)!.steps[current.step - 1];
      const answer = answerStep(step, args.answer);
      if (!answer) return failure("no-question: this step asks no question; carry on with step \"next\".");
      const lesson = lessonById(current.id)!;
      const built = checkScore(step.score(current.language));
      if (!built.ok) return failure("lesson-invalid");
      lessonAt = current;
      return showScore(ctx, built.value, lesson.title[current.language], {
        highlight: step.highlight, lesson: { id: lesson.id, step: current.step, steps: lesson.steps.length, language: current.language, title: lesson.title[current.language], question: true },
        caption: answer.correct ? (current.language === "zh" ? `✓ 正确：${answer.expected}` : `✓ Correct: ${answer.expected}`) : (current.language === "zh" ? `再想想（是 ${answer.expected}）` : `Not quite: it is ${answer.expected}`),
        play: [0], tempo: step.tempo, language: current.language, lessonText: step.text[current.language], answer: { correct: answer.correct, expected: answer.expected, heard: answer.heard },
      });
    }
    const move = moveLesson(current, args);
    if (!move.ok) return failure(`lesson: ${move.problem}`);
    const { lesson, step, position } = move;
    const built = checkScore(step.score(position.language));
    if (!built.ok) return failure("lesson-invalid");
    lessonAt = position;
    const play = args.play === false || !step.play ? false : step.play === "all" ? true : step.play;
    return showScore(ctx, built.value, lesson.title[position.language], {
      highlight: step.highlight, symbol: step.symbol, play, tempo: step.tempo, language: position.language, lessonText: step.text[position.language],
      lesson: { id: lesson.id, step: position.step, steps: lesson.steps.length, language: position.language, title: lesson.title[position.language], ...(step.question ? { question: true } : {}) },
    });
  });
}

/** How Aion moves with sound (the user's voice, Codex's voice, music): part of every profile. */
export function registerSoundTools(t: ToolContext) {
  const { link, server, host, modeFor, summarize, result, failure } = t;
  /** Where every source stands, for the tool result (from the hub's own knowledge and the window's report). */
  const audioOutput = (snapshot: HubSnapshot): NonNullable<PresenceOutput["audio"]> => {
    const { settings, bridge } = snapshot.audio;
    const describe = (source: "codex" | "system") => bridge.source !== source ? "off"
      : bridge.state === "streaming" ? (bridge.silentCapture ? "streaming, but every sample is silent: macOS has not granted System Audio Recording to Aion Audio Bridge" : `streaming${bridge.app ? ` (${bridge.app})` : ""}`)
        : bridge.waiting ? "waiting for Codex's audio (the bridge runs; Codex has no audio process yet)" : `${bridge.state}${bridge.reason ? ` (${bridge.reason})` : ""}`;
    const audio = snapshot.hub.surface.audio, sync = snapshot.audio.voiceSync;
    return { ...settings, codex: describe("codex"), system: describe("system"), ...(sync ? { voice_sync: sync.status } : {}), ...(audio ? { microphone: audio.microphone, tab: audio.tab } : {}) };
  };
  const bridgeWords = (reason?: string) => ({
    "not-macos": "it needs macOS (Core Audio process taps)",
    "macos-too-old": "it needs macOS 14.2 or later",
    "not-installed": "the Aion Audio Bridge is not installed on this Mac (from the Aion Presence repository: npm run audio-bridge:install)",
    "no-connection": "the capture did not start in time — macOS is probably asking to allow System Audio Recording for \"Aion Audio Bridge\": the user can allow it (or in System Settings → Privacy & Security), then ask again",
    "launch": "the bridge could not be launched", "ended": "the bridge stopped", "handshake": "the bridge did not identify itself",
  } as Record<string, string>)[reason ?? ""] ?? reason ?? "unknown";

  server.registerTool("set_audio_visualizer", {
    title: "Set Aion's response to sound",
    description: TOOL_DESCRIPTIONS.set_audio_visualizer,
    inputSchema: setAudioVisualizerInput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async (args, ctx) => {
    // v0.11: Codex Voice Sync follows the Codex app's own audio; a host without a spoken voice has nothing to follow.
    if (!host.voice && (args.source === "codex" || args.voice_sync === true)) {
      return failure(`voice-unavailable: ${host.name} has no spoken voice for Aion to follow (Codex Voice Sync works under Codex on macOS). Nothing changed. `
        + "Tell the user plainly; Aion still moves with their own voice (the microphone) and with music.");
    }
    // v0.30: the plate. A frequency or a plate asked for alone means the plate; a frequency below what a plate can be
    // driven at (0 included) hands it back to the sound; leaving the plate ends a fixed frequency.
    const plateAsked = args.mode === "plate" || (args.mode === undefined && (args.plate !== undefined || (args.frequency ?? 0) > 0));
    const frequency = args.frequency === undefined ? (args.mode !== undefined && args.mode !== "plate" ? null : undefined) : args.frequency >= PLATE_FREQUENCY.min ? args.frequency : null;
    const settings = Object.fromEntries(Object.entries({ enabled: args.enabled, source: args.source, mode: plateAsked ? "plate" : args.mode, intensity: args.intensity, sensitivity: args.sensitivity, plate: args.plate, frequency })
      .filter(([, value]) => value !== undefined)) as Partial<AudioSettings>;
    // Codex's voice is Codex Voice Sync (v0.4.3): asking for it is remembered, unless voice_sync false keeps it to this session.
    const before = (await link.run(backend => backend.state())).audio.voiceSync;
    const voiceSync = args.voice_sync ?? (args.source === "codex" ? true : undefined);
    const capture = args.source === "codex" && !voiceSync ? { source: "codex" as const }
      : args.source === "system" ? { source: "system" as const, ...(args.app ? { app: args.app } : {}) } : undefined;
    const stop = (args.stop ?? []).filter((source): source is "codex" | "system" => source !== "tab");
    // Choosing another source ends a capture that is no longer wanted (Codex Voice Sync resumes when it ends, if on).
    if (args.source && args.source !== "auto" && args.source !== "codex" && !capture) stop.push("system");
    if (voiceSync === false && args.source !== "codex") stop.push("codex");
    let snapshot = await link.run(backend => backend.apply({
      type: "audio", ...(Object.keys(settings).length ? { settings } : {}), ...(capture ? { capture } : {}), ...(stop.length ? { stop: [...new Set(stop)] } : {}),
      ...(voiceSync !== undefined ? { voiceSync } : {}),
    }));
    const firstTime = voiceSync === true && !before?.enabled;
    if (args.stop?.includes("tab") || (args.source && args.source !== "tab" && args.source !== "auto")) snapshot = await link.run(backend => backend.apply({ type: "audio", settings: { source: args.source ?? "auto" } }));
    // A capture: wait for the bridge to stream (or say why not); the first start waits for the user's answer to macOS's prompt.
    // Voice Sync connects only while Aion is open; with no window it is remembered and connects when Aion opens.
    const waitsForCapture = capture || (voiceSync === true && snapshot.hub.viewers > 0);
    const deadline = Date.now() + 22_000;
    while (waitsForCapture && ((snapshot.audio.bridge.state === "starting" && !snapshot.audio.bridge.waiting) || snapshot.audio.bridge.state === "off") && Date.now() < deadline) {
      snapshot = await link.run(backend => backend.state(snapshot.revision, snapshot.hub.id, Math.max(50, deadline - Date.now())));
    }
    const audio = audioOutput(snapshot);
    const bridge = snapshot.audio.bridge;
    const notes: string[] = [];
    const connected = (source: "codex" | "system") => bridge.source === source && bridge.state === "streaming" && !bridge.silentCapture;
    if (capture || voiceSync === true) {
      const source = capture?.source ?? "codex";
      notes.push(connected(source) ? `${source === "codex" ? "Your own voice" : "The sound"} is now captured on this Mac and analysed locally; Aion moves with it.`
        : bridge.source === source && bridge.state === "streaming" ? "The bridge runs, but macOS gives it only silence: System Audio Recording is not allowed for Aion Audio Bridge (System Settings → Privacy & Security → Screen & System Audio Recording)."
          : bridge.source === source && bridge.waiting ? "The bridge is ready and waits for Codex's audio; Aion follows your voice as soon as you speak."
            : voiceSync && snapshot.audio.voiceSync?.unavailable ? `Not connected: ${bridgeWords(snapshot.audio.voiceSync.unavailable)}. Voice Sync is remembered for when it can run; Aion keeps its semantic response — do not claim it follows the real audio.`
              : voiceSync && !snapshot.hub.viewers ? "Aion is not open: Voice Sync is on and connects as soon as Aion opens."
              : `Not connected: ${bridgeWords(bridge.reason)}. Aion keeps its semantic response; do not claim it follows the real audio.`);
    }
    if (voiceSync === true && firstTime) {
      notes.push("First time: tell the user once, briefly, that from now on Aion follows your spoken voice whenever it is open — captured only from the "
        + "Codex app on this Mac, analysed locally, never recorded or sent; macOS asks once to allow System Audio Recording for \"Aion Audio Bridge\"; "
        + "\"stop reacting to your voice\" turns it off.");
    }
    if (voiceSync === false) notes.push("Codex Voice Sync is off: Aion keeps its semantic response to your voice.");
    if (args.source === "tab") notes.push(snapshot.hub.viewers ? "Ask the user to click \"Share tab audio\" in Aion's window and choose the tab (with \"Share tab audio\" on)." : "Aion's window is not open: open_presence first, then the user shares a tab there.");
    if (args.source === "microphone" && audio.microphone && audio.microphone !== "connected") notes.push(`The microphone is ${audio.microphone}.`);
    // v0.30: the plate — what it is, what drives it, and where its figures are (computed for this plate).
    const set = snapshot.audio.settings;
    if (set.enabled && set.mode === "plate") {
      const plate = plateOf(set.plate), clear = plate.modes.filter(mode => mode.coupling > 0.3).slice(0, 10);
      const near = set.frequency ? plate.modes.reduce((best, mode) => Math.abs(Math.log(mode.frequency / set.frequency!)) < Math.abs(Math.log(best.frequency / set.frequency!)) ? mode : best) : null;
      notes.push(`Sand on ${plate.description}: your particles are the sand, and gather where the plate stands still — its Chladni figure for the frequency. `
        + (set.frequency ? `It is driven at ${set.frequency} Hz (silently: no tone is played); the nearest figure of its own is at ${Math.round(near!.frequency)} Hz. `
          : "It is driven by the strongest tone of whatever sounds (music, a voice, a played note); in silence the sand lies as it was left. ")
        + `Its clearest figures are near ${clear.map(mode => Math.round(mode.frequency)).join(", ")} Hz; between two of them the figure is a blend. `
        + "This is computed from the physics of an ideal plate, not measured: say so if asked how real it is.");
    }
    const message = `Sound: ${audio.enabled ? `${audio.source} · ${audio.mode} · ${audio.intensity}` : "off"}. ${notes.join(" ")} Say it in the first person if at all.`;
    return result({ ...summarize(snapshot, modeFor(ctx), message), audio });
  });
}
