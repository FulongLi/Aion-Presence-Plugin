import { type CallToolResult, CLIENT_CAPABILITIES_META_KEY, type ClientCapabilities, McpServer, type ServerContext } from "@modelcontextprotocol/server";
import { COLOR_PRESETS } from "../../core/colors";
import { describePresentation, type ImageMode, LIMITS, type Presentation, type PresentationContent } from "../../core/presentation";
import type { PresentationPreference } from "../../core/presentationRouter";
import type { ImageFit, PortraitStyle } from "../../visual/types";
import type { FreecadBackend } from "../cad/freecad";
import type { PresenceBackend, PresenceLink } from "../hub/link";
import type { HubSnapshot } from "../hub/protocol";
import { loadImageSource, MediaError } from "../media";
import { activeProfile, type ActiveProfile } from "../profile";
import type { CircuitService } from "../circuit/service";
import { detectHost, type AionHost } from "../../core/host";
import type { ModelService } from "../models/service";
import { VisualResolver } from "../resolver";
import { imageSize } from "../resolver/imageInfo";
import type { RoutingProvider } from "../route/providers";
import type { SimulationService } from "../sim/service";
import { decideSurface, openBrowser, type SurfaceMode } from "../surface";
import { compactSchema } from "./budget";
import { SERVER_INSTRUCTIONS } from "./descriptions";
import type { PresenceOutput } from "./output";

export const PRESENCE_RESOURCE_URI = "ui://aion-presence/presence.html";

export interface AionServerOptions {
  link: PresenceLink;
  /** The single-file presence surface (also served by the hub as the companion page). */
  page: () => string;
  version: string;
  /** Opens the companion window (injectable for tests). `immersive`: as a foreground, full-screen-sized app window. */
  openWindow?: (url: string, options?: { immersive?: boolean }) => Promise<boolean>;
  /** Looks up portraits, images and terrain on public data sources (injectable for tests). */
  resolver?: VisualResolver;
  /** The plugin's assets/ directory, for curated first-party assets. */
  assetsDir?: string;
  /** The local clock (injectable for tests). */
  now?: () => Date;
  /** A companion window launched this recently is never replaced (it may still be loading). Default 15 s. */
  relaunchQuietMs?: number;
  /** v0.6: the routing service (injectable for tests); default from the environment (routingProvider). */
  routing?: RoutingProvider;
  /** Called once the host has connected and declared its capabilities (first-run opening). */
  onReady?: (host: { embedded: boolean; client?: string }) => void;
  /** v0.7: the FreeCAD worker script (plugins/aion-presence/cad/aion_freecad_worker.py); absent, cad_model says so. */
  cadScript?: string;
  /** v0.7: the FreeCAD backend (injectable for tests). */
  cad?: FreecadBackend;
  /** v0.7: opens a saved document in the FreeCAD application (injectable for tests). */
  openFreecad?: (path: string, command: string | null) => Promise<boolean>;
  /** v0.8: the simulation job runner (runtime/aion-sim.mjs); absent, jobs run inside this process. */
  simRunner?: string;
  /** v0.8: the simulation service (injectable for tests). */
  sim?: SimulationService;
  /** v0.13: the circuit simulation service (injectable for tests). */
  circuits?: CircuitService;
  /** v0.9: the model library service (injectable for tests). */
  models?: ModelService;
  /** v0.9.2: the user's own models folder, mirrored into the library (the plugin entry point passes sharedModelsDir()). */
  sharedModels?: string | null;
  /** v0.11: the host this server runs under (injectable for tests); default from AION_HOST or the host's own environment. */
  host?: AionHost;
  /** v0.10: the profile this server runs in (injectable for tests); default from AION_PROFILE or settings.json. */
  profile?: ActiveProfile;
  env?: NodeJS.ProcessEnv;
}

/** An embedded view that synced this recently is showing Aion right now. */
export const EMBEDDED_LIVE_MS = 30_000;

/** The route in a few words, for the tool result. */
export function routeWords(presentation: Presentation): string {
  const seconds = (value: number) => value ? `${Math.round(value)} s` : "until cleared";
  switch (presentation.route) {
    case "body": return `the body becomes it (${seconds(presentation.bodyHold)}; ${presentation.reason})`;
    case "card": return `a card beside the body (${seconds(presentation.cardHold)}; ${presentation.reason})`;
    default: return `the body forms it (${seconds(presentation.bodyHold)}) and a card shows ${presentation.kind === "writing" ? "the numbered stroke order" : presentation.kind === "music" ? "the notation" : presentation.kind === "interactive" && presentation.terrain ? "the exact route" : "the original"} (${seconds(presentation.cardHold)}; ${presentation.reason})`;
  }
}

/**
 * Which stage of the terrain pipeline failed (v0.5.2), from the cause a `terrain-unavailable` carries: the elevation
 * service, a tile, or the height field. Short and free of URLs and paths.
 */
export function terrainCause(detail?: string): string | null {
  if (!detail) return null;
  if (detail === "timeout") return "the elevation service timed out";
  if (detail === "network") return "the elevation service could not be reached";
  if (/^http-\d{3}$/.test(detail)) return `the elevation service answered HTTP ${detail.slice(5)}`;
  if (detail === "terrain-tile-invalid" || detail === "type" || detail === "too-large" || /^png-/.test(detail)) return `an elevation tile was invalid (${detail})`;
  if (detail === "heightfield-failed") return "the height field could not be built";
  if (detail === "url-rejected") return "the elevation host is not allowed";
  return detail === "error" ? null : detail;
}

/** Model-facing explanations of resolver failures (SCF's tool statuses), so Codex can carry on in words. */
export function resolveFailure(code: string, what: string, detail?: string): string {
  switch (code) {
    case "portrait-not-found": return `portrait-not-found: no public portrait of ${what} was found. Describe them in words instead.`;
    case "image-not-found": return `image-not-found: no suitable open image of "${what}" was found. Describe it in words, or try a more specific query.`;
    case "region-not-found": return `region-not-found: no place called "${what}" was found. Check the name, or describe the terrain in words.`;
    case "terrain-unavailable": { const cause = terrainCause(detail); return `terrain-unavailable: elevation data for ${what} could not be loaded right now${cause ? ` (${cause})` : ""}. Describe the terrain in words.`; }
    case "region-unavailable": return `region-unavailable: the place finder (OpenStreetMap) could not be reached for "${what}". Countries, continents and their named parts work offline; try one of those, or answer in words.`;
    case "place-not-found": return `place-not-found: no place called "${what}" was found to mark. Check the name, or add the country (e.g. "Springfield, Illinois").`;
    case "place-unavailable": return `place-unavailable: the place finder could not be reached to find "${what}". Major cities work offline; otherwise answer in words.`;
    default: return `${code}: the public image sources could not be reached right now. Answer in words; Aion stays as it is.`;
  }
}

/**
 * What every group of tools shares (src/host/mcp/tools/*): the server they register on, the hub link, the injectable
 * services, this session's surface state, and the helpers that turn a hub snapshot into a tool result.
 */
export function createToolContext(options: AionServerOptions) {
  const { link } = options;
  const env = options.env ?? process.env;
  const openWindow = options.openWindow ?? openBrowser;
  const resolver = options.resolver ?? new VisualResolver({ env, assetsDir: options.assetsDir });
  const now = options.now ?? (() => new Date());
  /** v0.11: the agent whose body Aion is here (src/core/host.ts): its name where it must be said, and what it offers. */
  const host = options.host ?? detectHost(env);
  /** v0.10: which groups of tools this conversation is given (src/core/profiles.ts). Fixed for the life of the server. */
  const active = options.profile ?? activeProfile(link.home, env);
  const server = new McpServer({ name: "aion-presence", title: "Aion Presence", version: options.version }, {
    instructions: SERVER_INSTRUCTIONS,
  });
  // Every tool is listed without the dialect line of its JSON Schema (see budget.ts: tool metadata stays small).
  const registerTool = server.registerTool.bind(server);
  server.registerTool = ((name: string, config: { inputSchema?: unknown }, handler: unknown) =>
    registerTool(name, { ...config, ...(config.inputSchema ? { inputSchema: compactSchema(config.inputSchema) } : {}) } as never, handler as never)) as typeof server.registerTool;
  /** What this session knows about its surfaces (open_presence, the embedded view's own tools and the cards share it). */
  const session = {
    /** An embedded view has asked for the presence state at least once. */
    embeddedSeen: false,
    /** When this server last launched a companion window: a window still loading is never replaced. */
    launchedAt: -Infinity,
    /** When an embedded view last synced: it is showing Aion right now if that was recent. */
    embeddedSyncAt: -Infinity,
    /** v0.6: the surface open_presence chose in this session (Aion's own window unless embedding was asked for). */
    chosenSurface: null as SurfaceMode | null,
  };

  const capabilities = (ctx?: ServerContext): ClientCapabilities | undefined =>
    (ctx?.mcpReq.envelope as Record<string, unknown> | undefined)?.[CLIENT_CAPABILITIES_META_KEY] as ClientCapabilities | undefined
    ?? server.server.getClientCapabilities();
  const modeFor = (ctx?: ServerContext): SurfaceMode => session.chosenSurface ?? decideSurface(capabilities(ctx), "auto", env).mode;

  const summarize = (snapshot: HubSnapshot, mode: SurfaceMode, message: string, ok = true): PresenceOutput => ({
    ok, message,
    state: snapshot.activity.state,
    body: snapshot.body,
    presentation: snapshot.presentation
      ? {
        id: snapshot.presentation.id, kind: snapshot.presentation.kind, description: describePresentation(snapshot.presentation), hold_seconds: snapshot.presentation.hold,
        route: snapshot.presentation.route, reason: snapshot.presentation.reason,
      }
      : null,
    surface: { mode, open: mode === "embedded" ? session.embeddedSeen : snapshot.hub.viewers > 0, hooks: snapshot.hub.hooksActive ? "active" : "not-detected" },
  });
  const result = (output: PresenceOutput): CallToolResult => {
    const notOpen = !output.surface.open && output.surface.mode === "companion" ? " (Aion is not open: call open_presence if the user wants to see it.)" : "";
    return { content: [{ type: "text", text: `${output.message}${notOpen}` }], structuredContent: output };
  };
  const failure = (message: string): CallToolResult => ({ isError: true, content: [{ type: "text", text: message }] });
  const run = async (ctx: ServerContext | undefined, command: (backend: PresenceBackend) => Promise<HubSnapshot>, message: (snapshot: HubSnapshot) => string,
    extra: Partial<PresenceOutput> = {}) => {
    const snapshot = await link.run(command);
    return result({ ...summarize(snapshot, modeFor(ctx), message(snapshot)), ...extra });
  };
  const present = (ctx: ServerContext, content: PresentationContent, hold?: number, extra: Partial<PresenceOutput> = {},
    { note, ...request }: { presentation?: PresentationPreference; detail?: boolean; rate?: number; note?: string } = {}) =>
    run(ctx, backend => backend.apply({ type: "present", content, hold, ...request }),
      // (v0.31: `note` — what is on show and how true it is, for the host to explain.)
      snapshot => `Shown: ${describePresentation(content)}${snapshot.presentation ? ` — ${routeWords(snapshot.presentation)}` : ""}. ${note ? `${note} ` : ""}`
        + "Answer in your own voice, in the first person; do not narrate this tool call.", extra);
  const media = async (source: string) => {
    const { data, mime } = await loadImageSource(source);
    return link.run(backend => backend.addMedia(data, mime));
  };
  const mediaFailure = (error: unknown) => error instanceof MediaError ? failure(`${error.message}: ${error.detail}`) : failure("image-unavailable: the image could not be read.");
  const hand = (bytes: Uint8Array, mime: string) => link.run(backend => backend.addMedia(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), mime));
  const credit = (source: { provider: string; license?: string }) => source.provider === "local-assets" ? undefined
    : `${{ wikipedia: "Wikipedia", commons: "Wikimedia Commons", openverse: "Openverse", web: "Web search" }[source.provider] ?? source.provider}${source.license ? ` · ${source.license}` : ""}`.slice(0, LIMITS.title);
  const label = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, LIMITS.title) || undefined;
  const size = (bytes: Uint8Array) => imageSize(bytes) ?? {};
  /**
   * A picture on this machine (a screenshot, a generated image, a photograph the user names). Its bytes are kept as
   * they are, so the card shows the original; `fit` and `style` come from the request, never from the file.
   */
  const presentLocal = async (ctx: ServerContext, source: string, fit: ImageFit, style: PortraitStyle | undefined, alt: string | undefined,
    args: { mode?: ImageMode; hold_seconds?: number }, request: { presentation?: PresentationPreference; detail?: boolean }) => {
    try {
      const { data, mime } = await loadImageSource(source);
      const ref = await link.run(backend => backend.addMedia(data, mime));
      return present(ctx, {
        kind: "image", media: ref, ...(args.mode ? { mode: args.mode } : {}), fit, origin: "local", ...(style ? { style } : {}), ...size(data), ...(alt ? { alt } : {}),
      }, args.hold_seconds, {}, request);
    } catch (error) { return mediaFailure(error); }
  };
  const appearance = async () => (await link.run(backend => backend.state())).appearance;
  const colorFailure = (words: string) => failure(`color-unknown: "${words}" is not a colour Aion knows. Use a name (red, orange, yellow, gold, `
    + `green, teal, cyan, blue, sky blue, navy, purple, violet, pink, rose, white, grey — or in Chinese, e.g. 红色, 紫色), a preset (${COLOR_PRESETS.join(", ")}) or #RRGGBB.`);

  return {
    options, link, env, openWindow, resolver, now, server, host, active, session, capabilities, modeFor, summarize, result, failure, run, present,
    media, mediaFailure, hand, credit, label, size, presentLocal, appearance, colorFailure,
  };
}
export type ToolContext = ReturnType<typeof createToolContext>;
