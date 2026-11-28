import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT, REPO_ROOT, discoverSkills, validatePluginPackage } from "../scripts/lib/pluginPackage";
import { welcomeText } from "../src/core/guidance";
import { DEFAULT_HOST, detectHost, HOST_IDS, HOSTS, parseHost } from "../src/core/host";
import { AION_IDENTITY } from "../src/core/identity";
import { welcomeScript } from "../src/core/welcomeNarration";
import { classifyTool, interpretHook } from "../src/host/hooks/mapping";
import { pickEvent } from "../src/host/hooks/forward";
import { SERVER_INSTRUCTIONS, TOOL_NAMES } from "../src/host/mcp/server";
import { presenceHome } from "../src/host/paths";
import { ALLOWED_HOSTS } from "../src/host/resolver/net";
import { surfaceHost } from "../src/surface/host";
import { connectAion, tempHome } from "./helpers";

type Output = { ok: boolean; message: string };
const output = (value: unknown) => (value as { structuredContent: Output }).structuredContent;
const text = (value: unknown) => (value as { content: { text: string }[] }).content[0].text;
const json = (path: string) => JSON.parse(readFileSync(join(REPO_ROOT, path), "utf8")) as Record<string, unknown>;

test("v0.11 host: Codex unless the packaging or the host's own environment says otherwise; an unknown name assumes nothing", () => {
  assert.equal(DEFAULT_HOST, "codex");
  assert.equal(detectHost({}).id, "codex", "every installation before v0.11");
  assert.equal(detectHost({ PLUGIN_DATA: "/x" }).id, "codex");
  assert.equal(detectHost({ CLAUDE_PLUGIN_ROOT: "/plugins/aion" }).id, "claude-code", "Claude Code exports it to a plugin's MCP server and hooks");
  assert.equal(detectHost({ AION_HOST: "claude-code" }).id, "claude-code");
  assert.equal(detectHost({ AION_HOST: "Claude Code", CLAUDE_PLUGIN_ROOT: "/x" }).name, "Claude Code");
  assert.equal(detectHost({ AION_HOST: "codex", CLAUDE_PLUGIN_ROOT: "/x" }).id, "codex", "the packaging's word comes first");
  assert.equal(detectHost({ AION_HOST: "some-other-agent" }).id, "generic");
  assert.deepEqual([HOSTS.generic.voice, HOSTS.generic.interruptHook], [false, false]);
  for (const id of HOST_IDS) assert.equal(parseHost(id), id);
  for (const value of ["", "gpt", 4, null]) assert.equal(parseHost(value), null);
  assert.equal(HOSTS.codex.voice, true);
  assert.equal(HOSTS["claude-code"].voice, false, "no spoken voice for Aion's bridge to follow");
});

test("v0.11 host: what the model reads addresses it as \"you\"; no tool names a host it may not be running under", async () => {
  assert.equal(SERVER_INSTRUCTIONS, "Aion is your visual presence, not a separate AI. Follow the aion-presence skill.");
  for (const env of [{}, { AION_HOST: "claude-code" }]) {
    const aion = await connectAion({ env });
    try {
      const { tools } = await aion.client.listTools();
      assert.equal(tools.length, TOOL_NAMES.length);
      for (const tool of tools) {
        // Codex Voice Sync is a feature's name (it follows the Codex app's audio): the one place the word belongs.
        const said = JSON.stringify(tool).replace(/Codex Voice Sync|codex also turns|source codex|Covers Codex's voice only|"codex"/g, "");
        assert.doesNotMatch(said, /Codex/, `${tool.name} names the host`);
      }
      assert.equal(aion.client.getInstructions(), SERVER_INSTRUCTIONS);
    } finally { await aion.close(); }
  }
});

test("v0.11 host: Aion's window is told which host opened it, and only when it is not Codex", async () => {
  const codex = await connectAion();
  try {
    await codex.call("open_presence", {});
    assert.equal(codex.opened.length, 1);
    assert.doesNotMatch(codex.opened[0], /[?&]host=/, "Codex: the address every earlier version opened");
  } finally { await codex.close(); }
  const claude = await connectAion({ env: { AION_HOST: "claude-code" } });
  try {
    await claude.call("open_presence", {});
    assert.match(claude.opened[0], /&host=claude-code(?:&|$)/);
    const switched = output(await claude.call("open_presence", { profile: "focus" }));
    assert.match(switched.message, /\(or restart Claude Code\)/, "the user is told to restart the host they are really in");
  } finally { await claude.close(); }
  // The page accepts only a host Aion knows; anything else is Codex, as before.
  assert.equal(surfaceHost("?token=t&host=claude-code").name, "Claude Code");
  assert.equal(surfaceHost("?token=t").id, "codex");
  for (const search of ["?host=<script>", "?host=Evil%20Corp", "?host="]) assert.equal(surfaceHost(search).id, "codex", search);
  assert.match(welcomeScript("en", AION_IDENTITY, surfaceHost("?host=claude-code").name)[1], /^I'm your visual companion, powered by Claude Code\.$/);
  assert.match(welcomeScript("zh", AION_IDENTITY, HOSTS["claude-code"].name)[1], /由 Claude Code 驱动/);
  assert.match(welcomeScript("en")[1], /powered by Codex/);
  assert.equal(welcomeText("en", AION_IDENTITY, "Claude Code").copied, "Copied: paste it into Claude Code.");
  assert.equal(welcomeText("en").copied, "Copied: paste it into Codex.");
});

test("v0.11 host: Codex Voice Sync is refused plainly where the host has no voice; the user's own voice and music still work", async () => {
  const claude = await connectAion({ env: { AION_HOST: "claude-code" } });
  try {
    for (const args of [{ source: "codex" }, { voice_sync: true }]) {
      const refused = await claude.call("set_audio_visualizer", args) as { isError?: boolean };
      assert.equal(refused.isError, true);
      assert.match(text(refused), /^voice-unavailable: Claude Code has no spoken voice for Aion to follow \(Codex Voice Sync works under Codex on macOS\)\. Nothing changed\./);
    }
    assert.equal(output(await claude.call("set_audio_visualizer", { mode: "spectrum" })).ok, true);
    assert.equal(output(await claude.call("set_audio_visualizer", { voice_sync: false })).ok, true, "turning it off is never refused");
  } finally { await claude.close(); }
  const codex = await connectAion();
  try {
    assert.doesNotMatch(text(await codex.call("set_audio_visualizer", { source: "codex" })), /voice-unavailable/);
  } finally { await codex.close(); }
});

test("v0.11 hooks: Claude Code's events and tool names are understood; Aion's own tools are not work under either naming", () => {
  // Claude Code's payload fields (hook_event_name, tool_name, tool_input, last_assistant_message) are the ones Aion reads.
  const pre = pickEvent({ session_id: "s", transcript_path: "/t.jsonl", cwd: "/repo", permission_mode: "default", hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "npm test", description: "Run the tests" }, tool_use_id: "toolu_1" });
  assert.deepEqual(pre, { hook_event_name: "PreToolUse", tool_name: "Bash", session_id: "s", command: "npm test" }, "nothing else of the payload is kept");
  assert.deepEqual(interpretHook(pre!), { type: "activity", state: "testing", label: "npm test" });
  for (const [tool, state] of [["Edit", "editing"], ["Write", "editing"], ["MultiEdit", "editing"], ["NotebookEdit", "editing"], ["Read", "reading"], ["Grep", "reading"], ["Glob", "reading"], ["WebFetch", "working"], ["Task", "working"]] as const) {
    assert.equal(classifyTool(tool)?.state, state, tool);
  }
  const stop = pickEvent({ hook_event_name: "Stop", session_id: "s", last_assistant_message: "All forty-eight tests pass now. I changed two files." });
  assert.ok(stop!.speech_seconds! > 2, "the answer's length in seconds, never its text");
  assert.equal(JSON.stringify(stop).includes("forty-eight"), false);
  assert.deepEqual(interpretHook({ hook_event_name: "UserPromptSubmit" }), { type: "activity", state: "thinking" });
  assert.deepEqual(interpretHook({ hook_event_name: "SessionEnd" }), { type: "activity", state: "idle" });
  for (const event of ["Notification", "SubagentStop", "PreCompact", "PostToolUseFailure"]) assert.deepEqual(interpretHook({ hook_event_name: event }), { type: "none" }, event);
  // Aion's own tools: Claude Code's plugin naming, Codex's, and bare names.
  for (const own of ["mcp__plugin_aion-presence_aion-presence__show_map", "mcp__plugin_aion-presence_aion-presence__open_presence", "mcp__aion_presence__show_map", "aion-presence.show_map", "show_glyph"]) {
    assert.equal(classifyTool(own), null, own);
  }
  for (const other of ["mcp__plugin_github_github__create_issue", "mcp__presence__show_map", "mcp__notion__search"]) assert.equal(classifyTool(other)?.state, "working", other);
});

test("v0.11 paths: Aion keeps its files in the host's plugin data directory, whichever host gives one", () => {
  assert.equal(presenceHome({ PLUGIN_DATA: "/codex/data" }), "/codex/data");
  assert.equal(presenceHome({ CLAUDE_PLUGIN_DATA: "/claude/data" }), "/claude/data");
  assert.equal(presenceHome({ AION_PRESENCE_HOME: "/dev", PLUGIN_DATA: "/codex/data", CLAUDE_PLUGIN_DATA: "/claude/data" }), "/dev");
  assert.match(presenceHome({}), /\.aion-presence$/);
});

test("v0.11 the built hook under Claude Code: its real payload on stdin, the plugin data directory from the environment, silence and exit 0", () => {
  const hook = join(PLUGIN_ROOT, "runtime", "aion-hook.mjs");
  const data = tempHome();
  const run = spawnSync(process.execPath, [hook], {
    input: JSON.stringify({ session_id: "s", transcript_path: "/t.jsonl", cwd: "/repo", hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: "/repo/a.ts", old_string: "a", new_string: "b" } }),
    env: { PATH: process.env.PATH, CLAUDE_PLUGIN_ROOT: REPO_ROOT, CLAUDE_PLUGIN_DATA: data, CLAUDE_PROJECT_DIR: "/repo" }, encoding: "utf8",
  });
  assert.deepEqual([run.status, run.stdout, run.stderr], [0, "", ""], "nothing reaches Claude's context (UserPromptSubmit's stdout would)");
  assert.ok(existsSync(join(data, "hooks-seen")), "the heartbeat is written where Claude Code keeps this plugin's data");
});

test("v0.11 Claude Code package: the manifest, marketplace and hooks point at files that exist, at this version, and declare the hosts Aion may contact", () => {
  const manifest = json(".claude-plugin/plugin.json");
  const pkg = json("package.json");
  assert.equal(manifest.name, "aion-presence");
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.license, pkg.license, "the same license statement: never an open-source identifier");
  const marketplace = json(".claude-plugin/marketplace.json") as { name: string; plugins: { name: string; source: string }[] };
  assert.equal(marketplace.name, "spirit-connect", "the same marketplace name as under Codex");
  assert.deepEqual(marketplace.plugins.map(plugin => [plugin.name, plugin.source]), [["aion-presence", "./"]]);
  // The plugin's root for Claude Code is the repository's (see docs/HOST.md): nothing else may be auto-discovered there.
  for (const stray of ["skills", "commands", "agents", "hooks", ".mcp.json", "output-styles", "bin"]) assert.ok(!existsSync(join(REPO_ROOT, stray)), `${stray} at the repository root would be loaded by Claude Code`);
  assert.equal(manifest.skills, "./plugins/aion-presence/skills");
  assert.ok(discoverSkills().some(skill => skill.name === "aion-presence"));
  assert.equal(manifest.hooks, "./plugins/aion-presence/hooks/claude-code.json");
  const hooks = json("plugins/aion-presence/hooks/claude-code.json").hooks as Record<string, { hooks: { type: string; command: string; args: string[]; timeout: number }[] }[]>;
  assert.deepEqual(Object.keys(hooks), ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop", "SessionEnd"], "Claude Code has no Interrupt event");
  for (const groups of Object.values(hooks)) for (const group of groups) for (const hook of group.hooks) {
    assert.deepEqual([hook.type, hook.command, hook.args], ["command", "node", ["${CLAUDE_PLUGIN_ROOT}/plugins/aion-presence/runtime/aion-hook.mjs"]]);
    assert.ok(hook.timeout <= 5, "Claude Code's default is ten minutes: Aion's hook never waits");
  }
  const server = (manifest.mcpServers as Record<string, { command: string; args: string[]; env: Record<string, string> }>)["aion-presence"];
  assert.deepEqual(server, { command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/plugins/aion-presence/runtime/aion-mcp.mjs"], env: { AION_HOST: "claude-code" } });
  for (const file of ["runtime/aion-mcp.mjs", "runtime/aion-hook.mjs"]) assert.ok(existsSync(join(PLUGIN_ROOT, file)), file);
  // Codex's own files are untouched: its hooks keep its variable and its Interrupt event.
  const codexHooks = readFileSync(join(PLUGIN_ROOT, "hooks", "hooks.json"), "utf8");
  assert.match(codexHooks, /\$\{PLUGIN_ROOT\}\/runtime\/aion-hook\.mjs/);
  assert.match(codexHooks, /"Interrupt"/);
  assert.doesNotMatch(codexHooks, /CLAUDE_PLUGIN_ROOT/);
  // The declared hosts are exactly the server's allowlist (a regular expression for Wikipedia's languages is its wildcard).
  const declared = (manifest.network as { hosts: string[] }).hosts;
  const allowed = ALLOWED_HOSTS.map(rule => typeof rule === "string" ? rule : "*.wikipedia.org");
  assert.deepEqual([...declared].sort(), [...allowed].sort());
  assert.deepEqual(validatePluginPackage().filter(issue => issue.level === "error"), []);
});
