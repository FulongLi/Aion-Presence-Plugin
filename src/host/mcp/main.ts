import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import manifest from "../../../plugins/aion-presence/plugin.json" with { type: "json" };
import { DEFAULT_HOST, detectHost } from "../../core/host";
import { markFirstRun, shouldAutoOpen } from "../firstRun";
import { PresenceLink } from "../hub/link";
import { sharedModelsDir } from "../paths";
import { openBrowser } from "../surface";
import { createAionServer } from "./server";

/**
 * The plugin's MCP server over stdio (mcp.json starts it as `node ${PLUGIN_ROOT}/runtime/aion-mcp.mjs`).
 * The presence page sits next to this bundle in runtime/; in development it is read from the built runtime.
 * Diagnostics go to stderr only: stdout belongs to the MCP protocol.
 */
const here = dirname(fileURLToPath(import.meta.url));
const pagePath = [process.env.AION_PRESENCE_PAGE, join(here, "presence.html"), join(here, "../../../plugins/aion-presence/runtime/presence.html")]
  .find((path): path is string => Boolean(path && existsSync(path)));
let page: string | null = null;
const readPage = () => (page ??= pagePath ? readFileSync(pagePath, "utf8") : "<!doctype html><title>Aion Presence</title><p>The presence surface is not built. Run npm run build.</p>");

const link = new PresenceLink({ page: readPage });
const assetsDir = [join(here, "..", "assets"), join(here, "../../../plugins/aion-presence/assets")].find(path => existsSync(path));
// v0.7: the FreeCAD worker script ships with the plugin (cad/); FreeCAD itself is the user's own installation.
const cadScript = [join(here, "..", "cad", "aion_freecad_worker.py"), join(here, "../../../plugins/aion-presence/cad/aion_freecad_worker.py")].find(path => existsSync(path));
// v0.8: the simulation job runner sits beside this bundle (a solve runs in its own process and may outlive a turn).
const simRunner = [join(here, "aion-sim.mjs"), join(here, "../../../plugins/aion-presence/runtime/aion-sim.mjs")].find(path => existsSync(path));

/**
 * First run (see firstRun.ts): the first session after installation opens Aion's companion window once, with
 * its greeting wave; Codex introduces Aion the first time the user opens it. Hosts that embed Aion get it when
 * asked instead, as there is no host API to embed it unasked.
 */
async function firstRun(host: { embedded: boolean }) {
  if (!shouldAutoOpen(link.home)) return;
  markFirstRun(link.home);
  if (host.embedded || process.env.AION_PRESENCE_BROWSER === "none") return;
  const before = await link.run(backend => backend.state());
  if (before.hub.viewers > 0) return;
  await link.run(backend => backend.apply({ type: "open", greet: true, introduce: true, surface: "companion" }));
  const agent = detectHost(process.env);
  const url = link.current?.surfaceUrl && `${link.current.surfaceUrl}${agent.id === DEFAULT_HOST ? "" : `&host=${agent.id}`}`;
  // v0.6: other Aion processes (another conversation's "Open Aion") wait for this window instead of opening another.
  if (url) {
    await link.run(backend => backend.apply({ type: "launching" }));
    if (!await openBrowser(url)) await link.run(backend => backend.apply({ type: "launching", failed: true }));
  }
}

const server = createAionServer({
  link, page: readPage, version: manifest.version, assetsDir, cadScript, simRunner, sharedModels: sharedModelsDir(),
  onReady: host => { firstRun(host).catch(() => { /* Aion still opens when asked */ }); },
});

let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  await link.close().catch(() => {});
  process.exit(0);
};
process.stdin.on("end", () => void shutdown());
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

await server.connect(new StdioServerTransport());
