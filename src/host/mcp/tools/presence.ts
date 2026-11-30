import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { bodyLabel } from "../../../core/body";
import { DEFAULT_HOST } from "../../../core/host";
import { contrastOnBlack, hexToRgb, type NamedColor, parseColor } from "../../../core/colors";
import { greetingLine, greetingLineChinese } from "../../../core/guidance";
import { AION_IDENTITY } from "../../../core/identity";
import { PROFILE_IDS, profileOff, PROFILES } from "../../../core/profiles";
import { ACTIVITY_STATES } from "../../../core/state";
import type { DisplayPreference } from "../../hub/protocol";
import { saveProfile, savedProfile } from "../../profile";
import { cardReportInput, expressInput, mediaInput, openPresenceInput, setBodyFormInput, setColorsInput, setPresenceStateInput, syncInput } from "../../schemas";
import { decideSurface, hostSupportsMcpApps } from "../../surface";
import { EMBEDDED_LIVE_MS, PRESENCE_RESOURCE_URI, type ToolContext } from "../context";
import { TOOL_DESCRIPTIONS } from "../descriptions";
import type { PresenceOutput } from "../output";

/** Aion itself: its surface (open_presence), the state it reflects, its persistent body and its expressions. */
export function registerPresenceTools(t: ToolContext) {
  const { options, link, env, openWindow, server, host, active, session, capabilities, modeFor, summarize, result, failure, run } = t;
  const RELAUNCH_QUIET_MS = options.relaunchQuietMs ?? 15_000;
  /** v0.10: the profile this conversation runs in, and the one the next will, for open_presence's result. */
  const profileOutput = (): NonNullable<PresenceOutput["profile"]> => {
    const { profile, source, unknown } = active, next = source === "environment" ? null : savedProfile(link.home);
    return {
      id: profile.id, label: profile.label, off: profileOff(profile),
      ...(profile.guidance ? { guidance: profile.guidance } : {}),
      ...(source === "environment" ? { fixed: true } : {}),
      ...(next && next !== profile.id ? { next } : {}),
      ...(unknown ? { note: `The profile setting "${unknown}" is not a profile (${PROFILE_IDS.join(", ")}): Aion runs in ${profile.label}.` } : {}),
    };
  };
  registerAppResource(server, "Aion Presence", PRESENCE_RESOURCE_URI, {
    description: "The Aion Presence surface: Aion's particle body and the presentations it carries.",
    _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] }, permissions: { microphone: {} }, prefersBorder: false } },
  }, async () => ({
    contents: [{
      uri: PRESENCE_RESOURCE_URI, mimeType: RESOURCE_MIME_TYPE, text: options.page(),
      // The microphone is only analysed locally for body language (never recorded or sent); hosts may decline it.
      _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] }, permissions: { microphone: {} }, prefersBorder: false } },
    }],
  }));

  registerAppTool(server, "open_presence", {
    title: "Open Aion",
    description: [
      `Open ${AION_IDENTITY.name}, your embodied interface: while it is open the user sees and hears you through Aion. Use when the user asks to open,`,
      "show or wake Aion (\"Open Aion\", \"打开 Aion\") — then pass display \"immersive\" — or once before presenting something visually when Aion is",
      "not open. Aion is not another AI model: you keep doing all reasoning and work. Aion opens in its own window (embedded in the host only when",
      "asked). Calling it again is harmless (no second window); do not call it every turn.",
    ].join(" "),
    inputSchema: openPresenceInput,
    annotations: { title: "Open Aion", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: PRESENCE_RESOURCE_URI } },
  }, async (args, ctx) => {
    // v0.10: a profile switch is its own request: it changes what the next conversation is given, and opens nothing.
    if (args.profile) {
      const wanted = PROFILES[args.profile];
      const snapshot = await link.run(backend => backend.state());
      if (active.source === "environment" && wanted.id !== active.profile.id) {
        return result({ ...summarize(snapshot, modeFor(ctx), `profile-fixed: this installation sets the ${active.profile.label} profile (AION_PROFILE); it cannot be changed by asking. `
          + "Tell the user plainly; nothing changed.", false), profile: profileOutput() });
      }
      saveProfile(link.home, wanted.id);
      const now = wanted.id === active.profile.id;
      return result({ ...summarize(snapshot, modeFor(ctx), now
        ? `Profile: ${wanted.label} — this conversation already runs in it. Say so in a few words.`
        : `Profile set to ${wanted.label} (${wanted.description}) It applies from the next conversation: a conversation keeps the tools it started with, so this one stays `
          + `in ${active.profile.label}. Tell the user to start a new conversation (or restart ${host.name}) to use it; do not claim it has changed here.`), profile: profileOutput() });
    }
    const decision = decideSurface(capabilities(ctx), args.surface ?? "auto", env);
    session.chosenSurface = decision.mode;
    const display: DisplayPreference = args.display ?? "auto";
    const immersive = display === "immersive" || display === "fullscreen";
    // A newly opened Presence (nothing is showing Aion yet) greets once: a small wave, and Codex's introduction.
    const before = await link.run(backend => backend.state());
    const fresh = decision.mode === "embedded" ? Date.now() - session.embeddedSyncAt > EMBEDDED_LIVE_MS : before.hub.viewers === 0 && !before.hub.launching;
    let snapshot = await link.run(backend => backend.apply({ type: "open", display, greet: fresh, surface: decision.mode }));
    // Aion may already be showing because it opened by itself on the first run: Codex still introduces it, once.
    const introduce = fresh || before.hub.introduction;
    if (before.hub.introduction) snapshot = await link.run(backend => backend.apply({ type: "introduced" }));
    if (args.body) snapshot = await link.run(backend => backend.apply({ type: "body", body: args.body! }));
    // v0.6: "Show me the introduction again": the getting-started welcome returns (in the window).
    if (args.welcome) snapshot = await link.run(backend => backend.apply({ type: "welcome", show: true }));
    // AION_PRESENCE_DEBUG=1 opens the companion with its diagnostics (for `npm run diagnose`; development only).
    // v0.11: the window names the host it was opened by (its welcome says "powered by …"); Codex is its default.
    const url = link.current?.surfaceUrl && `${link.current.surfaceUrl}${host.id === DEFAULT_HOST ? "" : `&host=${host.id}`}${env.AION_PRESENCE_DEBUG === "1" ? "&debug=1" : ""}`;
    let opened = false, waiting = false;
    const launch = async () => {
      // Every Aion process sees that a window is on its way (several conversations asking at once open one window).
      await link.run(backend => backend.apply({ type: "launching" }));
      const launched = await openWindow(url!, { immersive });
      if (!launched) await link.run(backend => backend.apply({ type: "launching", failed: true }));
      return launched;
    };
    if (decision.mode === "embedded") session.embeddedSeen = true;
    else if (snapshot.hub.viewers === 0 && snapshot.hub.launching && before.hub.launching) waiting = true;
    else if (snapshot.hub.viewers === 0 && url) opened = await launch();
    else if (immersive && url && !snapshot.hub.surface.visible && !snapshot.hub.surface.fullscreen && Date.now() - session.launchedAt > RELAUNCH_QUIET_MS) {
      // Open but hidden behind other windows (or minimized): a page cannot raise itself, but a newly launched app
      // window comes to the front. It replaces the open one, which retires as soon as the new one connects. (Focus
      // alone is not used: a pending permission prompt takes it from a window that is in front.)
      snapshot = await link.run(backend => backend.apply({ type: "supersede" }));
      opened = await launch();
    }
    if (opened) session.launchedAt = Date.now();
    const unsupported = decision.reason === "embedded-unsupported" ? " This host does not render MCP Apps, so Aion opened in its own window instead of the conversation." : "";
    const output = summarize(snapshot, decision.mode, decision.mode === "embedded"
      ? `Aion is open ${immersive ? "and asked the host for fullscreen (the host decides; its own composer may stay visible)" : "in this conversation"}, as the ${bodyLabel(snapshot.body)}.`
      : waiting ? `Aion's window is already opening (another request launched it moments ago), as the ${bodyLabel(snapshot.body)}.`
        : opened ? `Aion opened in its own ${immersive ? "foreground window; one click on Enter Presence makes it fullscreen" : "window"}, as the ${bodyLabel(snapshot.body)}.`
          : snapshot.hub.viewers > 0 ? `Aion is already open${snapshot.hub.surface.fullscreen ? " in fullscreen (its own space)" : snapshot.hub.surface.visible ? " on screen" : ""}, as the ${bodyLabel(snapshot.body)}.`
            : `Aion is ready as the ${bodyLabel(snapshot.body)}; open ${url ?? "the companion window"} to see it.`);
    output.message += unsupported;
    if (decision.mode === "companion") output.surface.open = snapshot.hub.viewers > 0 || opened || waiting;
    const greeting = introduce ? { due: true, line: greetingLine(), line_zh: greetingLineChinese() } : { due: false };
    // v0.6: the window shows the getting-started welcome (the first launch, or asked again); v0.7: the window speaks it
    // itself, so Codex does not introduce Aion a second time (and its own voice does not overlap Aion's).
    const welcome = decision.mode === "companion" && snapshot.hub.welcome;
    if (introduce) output.message += welcome ? " A greeting is due, but Aion's window speaks its own short welcome once you have answered: do not introduce Aion or list examples; reply in a few words at most." : " A greeting is due: introduce Aion once, briefly (see greeting.line).";
    else if (args.welcome) output.message += welcome ? " Aion's window speaks its welcome again: say so in a few words." : "";
    const path = !immersive ? "none" : decision.mode === "embedded" ? "host-fullscreen" : "companion-fullscreen";
    const profile = profileOutput();
    if (profile.off.length) output.message += ` Profile: ${profile.label} — not in this conversation: ${profile.off.join("; ")}. If the user asks for one of these, say it is off in this profile.`;
    if (profile.note) output.message += ` ${profile.note}`;
    return result({
      ...output, profile, greeting, url, window_opened: opened, fullscreen: immersive ? "requested" : "not-requested",
      immersive: { requested: immersive, path, needs_gesture: path === "companion-fullscreen" },
      ...(decision.mode === "companion" ? { welcome: welcome ? "shown" as const : "done" as const } : {}),
    });
  });

  server.registerTool("set_presence_state", {
    title: "Set Aion's state",
    description: [
      `Reflect what you are doing in Aion's body language: ${ACTIVITY_STATES.join(", ")}.`,
      "When open_presence reports hooks: active, reading, editing, testing, building and completion already follow your work automatically; then use this only",
      "for phases hooks cannot see (thinking through a design, an error you diagnosed). When hooks are not detected, set the state at the start of each",
      "meaningful phase. Never call it for every small step or claim a state that is not true.",
    ].join(" "),
    inputSchema: setPresenceStateInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (args, ctx) => run(ctx, backend => backend.apply({ type: "activity", state: args.state, label: args.label }), () => `State: ${args.state}. Nothing to tell the user about it.`));

  server.registerTool("set_body_form", {
    title: "Set Aion's body",
    description: TOOL_DESCRIPTIONS.set_body_form,
    inputSchema: setBodyFormInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (args, ctx) => {
    // v0.25: a face belongs to the eyes (it is kept, unseen, while another body is worn).
    if (args.face && args.face !== "none" && args.body !== "eyes") return failure("invalid-arguments: a face is drawn around the eyes — use body: \"eyes\" with it.");
    return run(ctx, backend => backend.apply({ type: "body", body: args.body, ...(args.face ? { face: args.face } : {}) }),
      snapshot => `Body: ${bodyLabel(snapshot.body)}${snapshot.body === "eyes" && snapshot.face ? ` with a ${snapshot.face} face (it wears your expressions and its mouth moves as you answer; face: "none" leaves only the eyes)` : ""}. Say it in the first person if at all (e.g. "Here I am in human form").`,
      { shown: bodyLabel(args.body) });
  });

  server.registerTool("express", {
    title: "Express",
    description: TOOL_DESCRIPTIONS.express,
    inputSchema: expressInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (args, ctx) => {
    if (!args.expression && !args.gesture) return failure("invalid-arguments: give an expression (e.g. \"happy\") or a gesture (e.g. \"wave\").");
    return run(ctx, backend => backend.apply({ type: "express", ...args }),
      snapshot => `Expressed ${[args.expression, args.gesture].filter(Boolean).join(" and ")} as the ${bodyLabel(snapshot.body)}. Do not narrate it.`);
  });
}

/** Aion's colours. */
export function registerAppearanceTools(t: ToolContext) {
  const { link, server, modeFor, summarize, result, failure, colorFailure } = t;
  server.registerTool("set_colors", {
    title: "Set Aion's colours",
    description: TOOL_DESCRIPTIONS.set_colors,
    inputSchema: setColorsInput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async (args, ctx) => {
    if (!args.base && !args.accent && !args.reset) return failure("invalid-arguments: give base, accent or reset.");
    let base: NamedColor | undefined, accent: NamedColor | undefined;
    if (args.base) { base = parseColor(args.base) ?? undefined; if (!base) return colorFailure(args.base); }
    if (args.accent) { accent = parseColor(args.accent) ?? undefined; if (!accent) return colorFailure(args.accent); }
    const lifted = [base, accent].filter((c): c is NamedColor => !!c && contrastOnBlack(hexToRgb(c.hex)) < 4.5).map(c => c.name);
    const snapshot = await link.run(backend => backend.apply({ type: "appearance", ...(base ? { base } : {}), ...(accent ? { accent } : {}), ...(args.reset ? { reset: args.reset } : {}) }));
    const message = `Colours: particles ${snapshot.appearance.base.name}, accent ${snapshot.appearance.accent.name} (remembered).`
      + `${lifted.length ? ` ${lifted.join(" and ")} is brightened a little so it stays visible on black.` : ""} Say it in the first person if at all.`;
    return result({ ...summarize(snapshot, modeFor(ctx), message), colors: { base: snapshot.appearance.base, accent: snapshot.appearance.accent } });
  });
}

/**
 * The tools only the embedded view calls — registered only for hosts that render MCP Apps (elsewhere they would be noise
 * in the agent's tool list) — and what happens once the host has declared itself.
 */
export function registerEmbeddedViewTools(t: ToolContext) {
  const { options, link, env, server, session, failure } = t;
  let appToolsRegistered = false;
  const registerAppOnlyTools = () => {
    if (appToolsRegistered) return;
    appToolsRegistered = true;
    registerAppTool(server, "presence_sync", {
      title: "Aion Presence sync",
      description: "For the Aion Presence view only: waits for the next presence state.",
      inputSchema: syncInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: PRESENCE_RESOURCE_URI, visibility: ["app"] } },
    }, async args => {
      session.embeddedSeen = true;
      session.embeddedSyncAt = Date.now();
      const snapshot = await link.run(backend => backend.state(args.after_revision ?? -1, args.hub, args.wait_ms ?? 0));
      return { content: [{ type: "text", text: `revision ${snapshot.revision}` }], structuredContent: snapshot as unknown as Record<string, unknown> };
    });
    registerAppTool(server, "presence_media", {
      title: "Aion Presence media",
      description: "For the Aion Presence view only: the bytes of an image or terrain being presented.",
      inputSchema: mediaInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: PRESENCE_RESOURCE_URI, visibility: ["app"] } },
    }, async args => {
      const item = await link.run(backend => backend.media(args.id));
      if (!item) return failure("media-not-found");
      return { content: [{ type: "text", text: item.mime }], structuredContent: { mime: item.mime, data: item.data.toString("base64") } };
    });
    // v0.4.5: the embedded view reports its interactive card (the card itself never reaches any tool).
    registerAppTool(server, "presence_card", {
      title: "Aion Presence card report",
      description: "For the Aion Presence view only: the state of its interactive card.",
      inputSchema: cardReportInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: PRESENCE_RESOURCE_URI, visibility: ["app"] } },
    }, async args => {
      session.embeddedSyncAt = Date.now();
      const outcome = await link.run(backend => backend.cardReport(args.report));
      return outcome.ok ? { content: [{ type: "text", text: "ok" }] } : failure(`card-report-refused: ${outcome.problem}`);
    });
  };
  if (env.AION_PRESENCE_APP_TOOLS === "always") registerAppOnlyTools();
  server.server.oninitialized = () => {
    const embedded = hostSupportsMcpApps(server.server.getClientCapabilities());
    if (embedded) registerAppOnlyTools();
    options.onReady?.({ embedded, client: server.server.getClientVersion()?.name });
  };
}
