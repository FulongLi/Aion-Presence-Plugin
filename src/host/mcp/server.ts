import type { McpServer } from "@modelcontextprotocol/server";
import { profileHas, type ToolGroup } from "../../core/profiles";
import { createToolContext, type AionServerOptions } from "./context";
import { registerAnimationTools } from "./tools/animation";
import { registerBasicTools } from "./tools/basics";
import { registerCadTools } from "./tools/cad";
import { createCardTools, registerCardTools } from "./tools/cards";
import { registerGeoTools } from "./tools/geo";
import { registerMusicTools, registerSoundTools } from "./tools/music";
import { registerObjectTools } from "./tools/objects";
import { registerPictureTools } from "./tools/pictures";
import { registerAppearanceTools, registerEmbeddedViewTools, registerPresenceTools } from "./tools/presence";
import { registerSimTools } from "./tools/sim";

export { APP_TOOL_NAMES, TOOL_NAMES, type ToolName } from "./toolNames";
export { PRESENCE_RESOURCE_URI, terrainCause, type AionServerOptions } from "./context";
export { formCatalog, formVariantCatalog, SERVER_INSTRUCTIONS, TOOL_DESCRIPTIONS } from "./descriptions";
export { presenceOutput } from "./output";

/**
 * The Aion Presence MCP server: a small, coherent tool surface over the presence hub. Codex is the
 * intelligence and calls these tools; nothing here calls a model or holds a credential. The only network it
 * uses beyond its loopback hub is public data (pictures, places, elevation) when Codex asks to show one.
 *
 * The tools are registered by group (tools/*.ts), in the order hosts have always been given them; what the groups share
 * is the tool context (context.ts).
 */
export function createAionServer(options: AionServerOptions): McpServer {
  const t = createToolContext(options);
  // v0.10: the profile decides which groups this conversation is given (src/core/profiles.ts); Full has them all.
  const has = (group: ToolGroup) => profileHas(t.active.profile, group);
  const cards = createCardTools(t);
  registerPresenceTools(t);
  if (has("objects")) registerObjectTools(t);
  if (has("pictures")) registerPictureTools(t);
  if (has("geography")) registerGeoTools(t, cards);
  registerAppearanceTools(t);
  if (has("music")) registerMusicTools(t);
  registerSoundTools(t);
  if (has("animation")) registerAnimationTools(t);
  if (has("cards")) registerCardTools(t, cards);
  const cadTools = has("cad") ? registerCadTools(t, cards) : null;
  if (has("simulation") && cadTools) registerSimTools(t, cards, cadTools);
  registerBasicTools(t);
  registerEmbeddedViewTools(t);
  return t.server;
}
