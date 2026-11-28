/**
 * The host (v0.11): the agent that is the intelligence and whose body Aion is. Aion began as Codex's; nothing in its
 * core depends on which agent drives it, so the host is data — its name wherever Aion must say it, and what it offers
 * that Aion can use. A host that speaks MCP and can load a skill can drive Aion; lifecycle hooks and a spoken voice are
 * extras Aion uses where they exist and never pretends to where they do not.
 *
 * Pure: `detectHost` reads only the environment it is handed.
 */
export const HOST_IDS = ["codex", "claude-code", "generic"] as const;
export type HostId = typeof HOST_IDS[number];
export const DEFAULT_HOST: HostId = "codex";

export interface AionHost {
  id: HostId;
  /** The name to say when the host must be named ("restart Codex", "powered by Claude Code"). */
  name: string;
  /** The host has a spoken voice of its own that Aion's audio bridge can follow (Codex Voice Sync, macOS). */
  voice: boolean;
  /** The host tells a hook when the user interrupts an answer; without it a stale state only expires. */
  interruptHook: boolean;
}

export const HOSTS: Record<HostId, AionHost> = {
  codex: { id: "codex", name: "Codex", voice: true, interruptHook: true },
  "claude-code": { id: "claude-code", name: "Claude Code", voice: false, interruptHook: false },
  /** An MCP client Aion does not know by name: no assumptions beyond MCP itself. */
  generic: { id: "generic", name: "your assistant", voice: false, interruptHook: false },
};

/** A host id from a setting (case and surrounding space do not matter); null when it is not one. */
export function parseHost(value: unknown): HostId | null {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase().replace(/[\s_]+/g, "-");
  return (HOST_IDS as readonly string[]).includes(id) ? id as HostId : null;
}

/**
 * The host a server runs under: `AION_HOST` when the packaging sets it, otherwise what the host's own plugin runtime
 * gives away (Claude Code exports CLAUDE_PLUGIN_ROOT to a plugin's MCP server and hooks), otherwise Codex — the host
 * every installation before v0.11 had. A value that names no host is the generic one: no assumptions.
 */
export function detectHost(env: Record<string, string | undefined>): AionHost {
  const named = env.AION_HOST?.trim();
  if (named) return HOSTS[parseHost(named) ?? "generic"];
  if (env.CLAUDE_PLUGIN_ROOT) return HOSTS["claude-code"];
  return HOSTS[DEFAULT_HOST];
}
