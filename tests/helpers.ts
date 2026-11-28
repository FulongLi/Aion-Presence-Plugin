import type { CircuitService } from "../src/host/circuit/service";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { PresenceLink } from "../src/host/hub/link";
import { createAionServer } from "../src/host/mcp/server";
import { VisualResolver } from "../src/host/resolver";
import type { RoutingProvider } from "../src/host/route/providers";
import type { FreecadBackend } from "../src/host/cad/freecad";
import type { SimulationService } from "../src/host/sim/service";

export const PAGE = "<!doctype html><title>Aion Presence</title><main id=presence></main>";
/** The plugin's bundled assets (the CAD viewer's demonstration model). */
export const ASSETS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "plugins", "aion-presence", "assets");
export const tempHome = () => mkdtempSync(join(tmpdir(), "aion-test-"));

/** A 1×1 PNG. */
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

export const MCP_APPS_CAPABILITIES = { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: [RESOURCE_MIME_TYPE] } } };

/** The Aion MCP server and a client over an in-memory transport, with its own runtime directory. */
/** A resolver that never reaches the network: unit tests pass their own providers, or get "nothing found". */
export const offlineResolver = () => new VisualResolver({ env: {}, imageProviders: [], terrainProviders: [] });

export async function connectAion(options: {
  home?: string; capabilities?: Record<string, unknown>; env?: NodeJS.ProcessEnv; resolver?: VisualResolver; now?: () => Date; relaunchQuietMs?: number; assetsDir?: string;
  /** v0.6: the routing service (a stand-in; tests never reach a real one). */
  routing?: RoutingProvider;
  /** v0.7: the FreeCAD backend (a stand-in, or the real one for the integration test) and the desktop opener. */
  cad?: FreecadBackend; openFreecad?: (path: string, command: string | null) => Promise<boolean>;
  /** v0.8: the simulation service (one with a stand-in CAD bridge, or the real one). */
  sim?: SimulationService;
  /** v0.13: the circuit service (one with a stand-in solver, or the real one). */
  circuits?: CircuitService;
} = {}) {
  const home = options.home ?? tempHome();
  // Never the machine's real audio bridge in a test: capture is always "not installed" here.
  const link = new PresenceLink({ home, port: 0, page: () => PAGE, bridge: { locate: () => null } });
  const opened: string[] = [];
  const server = createAionServer({
    link, page: () => PAGE, version: "0.0.0-test", env: { ...options.env }, resolver: options.resolver ?? offlineResolver(), now: options.now, relaunchQuietMs: options.relaunchQuietMs,
    assetsDir: options.assetsDir ?? ASSETS_DIR, ...(options.routing ? { routing: options.routing } : {}),
    ...(options.cad ? { cad: options.cad } : {}), ...(options.openFreecad ? { openFreecad: options.openFreecad } : {}), ...(options.sim ? { sim: options.sim } : {}), ...(options.circuits ? { circuits: options.circuits } : {}),
    openWindow: async url => { opened.push(url); return true; },
  });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test-host", version: "1.0.0" }, { capabilities: (options.capabilities ?? {}) as never });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
  const close = async () => { await client.close(); await link.close(); };
  return { client, server, link, home, opened, call, close };
}
