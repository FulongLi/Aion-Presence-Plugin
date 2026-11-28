# Installing Aion Presence

## For Codex (an agent installing this plugin)

If the user asks you to install this repository (https://github.com/FulongLi/Aion-Presence-Plugin) as a Codex
plugin, or says "Install Aion Presence":

1. **Check Codex.** Run `codex --version` and `codex plugin marketplace add --help`. If `codex` is not on the
   PATH, look for `/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex` (macOS desktop app) or
   `/Applications/Codex.app/Contents/Resources/codex-cli/bin/codex`. Plugins need a Codex with
   `codex plugin`. Node 22 or newer must be on the PATH (`node --version`): the plugin's runtime runs on it.
2. **Install with the simplest supported path** — two commands, no clone, no npm, no build (the built runtime
   is part of the repository):

   ```bash
   codex plugin marketplace add FulongLi/Aion-Presence-Plugin
   ```

   ```bash
   codex plugin add aion-presence@spirit-connect
   ```

   If the Git install is not possible (no network to GitHub, an older Codex), clone the repository and run
   the one-command fallback inside it, which does the same and verifies it:

   ```bash
   node scripts/install.mjs
   ```

3. **Verify**: `codex plugin list --json` shows `aion-presence@spirit-connect` installed and enabled, and
   `codex mcp list` shows the `aion-presence` server. (`node scripts/install.mjs` checks both itself.)
4. **Do not ask the user to run commands** you can run yourself. Never ask for an API key, a token or a
   login: Aion needs none.
5. **Tell the user only what Codex genuinely requires**, in one or two sentences:
   - "Restart Codex once to load Aion."
   - "When Codex asks, trust Aion's hooks: Aion uses Codex lifecycle hooks only to reflect states such as
     reading, editing, testing and building." (Aion works without them, with fewer automatic states.)
6. **After the restart**, Aion opens by itself once (the first session after installation). From then on the
   user says **"Open Aion"** and you call `open_presence` with `display: "immersive"`, and introduce yourself as
   Aion once, in the first person, if `greeting.due` is true.

Updating later: `codex plugin marketplace upgrade spirit-connect`, then `codex plugin add aion-presence@spirit-connect`.
Removing: `codex plugin remove aion-presence@spirit-connect` and `codex plugin marketplace remove spirit-connect`.

## For people

Ask Codex: **"Install Aion Presence from https://github.com/FulongLi/Aion-Presence-Plugin"**. Codex does the
rest. Then restart Codex once, trust the hooks when asked, and Aion appears. Afterwards just say "Open Aion".

To do it by hand instead, run the two `codex plugin` commands above (or `node scripts/install.mjs` in a clone),
then restart Codex.

| Option | |
| --- | --- |
| `node scripts/install.mjs --github [--ref <ref>]` | Register GitHub instead of the clone (Codex keeps its own snapshot) |
| `node scripts/install.mjs --dry-run` | Check Node, Codex and the source; change nothing |
| `node scripts/install.mjs --json` | Machine-readable result (for agents) |

A v0.1 development install (`aion-presence@aion-presence-dev`) is replaced automatically.

## Claude Code (preview, v0.11)

In Claude Code:

```text
/plugin marketplace add FulongLi/Aion-Presence-Plugin
```

```text
/plugin install aion-presence@spirit-connect
```

or from a shell: `claude plugin marketplace add FulongLi/Aion-Presence-Plugin`, then
`claude plugin install aion-presence@spirit-connect`. Start a new session and say **"Open Aion"**. Node 22+ must be on
the PATH. Under Claude Code Aion has no "follow your own voice" (Claude Code has no spoken voice) and no interrupt signal;
everything else is the same plugin. What was checked and what was not: [docs/HOST.md](docs/HOST.md#v011-hosts-other-than-codex--claude-code-preview).
The install copies the whole repository (about 89 MB).

## What Codex may still ask

- **Restart once**: Codex loads newly installed plugins when it starts.
- **Trust the hooks**: Codex does not run plugin hooks until you trust them (`/hooks`).
- **Approve tool calls**: Codex may ask before the first Aion tool calls. They only change what Aion shows (and,
  for portraits, pictures and terrain, look up public data), so you can allow them for the session, or set
  `default_tools_approval_mode = "approve"` under
  `[plugins."aion-presence@spirit-connect".mcp_servers.aion-presence]` in `~/.codex/config.toml`.
- **The microphone**: Aion's window asks once. Allowing it lets Aion look attentive while you talk; the sound is
  analysed on your device only and never recorded, stored or sent. Refusing is fine.
- **One click for fullscreen**: browsers only enter fullscreen from a user gesture, so the immersive window shows
  a quiet "Enter Presence". That one click is the only extra step; Esc always leaves fullscreen.

## First run and auto-open

The first Codex session after installation opens Aion's window once, and Aion speaks a short welcome (v0.7; with the
system's own voice — if the browser wants a click first, a "Listen to the welcome" button appears; heard once, then
only when you ask "Show me the introduction again"; "?" shows three example requests). "Open Aion" always opens Aion in its own
window (an open one is reused). To change the first-run opening, create
`settings.json` in the plugin's data directory with `{ "autoOpen": "first-run" | "always" | "never" }`, or set
`AION_PRESENCE_AUTO_OPEN`.

## FreeCAD (optional, v0.7)

For parametric CAD ("Create a 120 by 80 by 40 mm enclosure in FreeCAD"), install FreeCAD 1.0 or newer from
<https://www.freecad.org/downloads.php> (macOS: drag FreeCAD.app into Applications). Aion finds it by itself; otherwise
set `AION_FREECAD` to its `freecadcmd` (or the FreeCAD.app bundle). Nothing else is needed — no Python setup, no add-on,
no port. Without FreeCAD, everything else works. [docs/FREECAD.md](docs/FREECAD.md)

## Simulation: Gmsh and Elmer FEM (optional, v0.8)

For finite-element analyses of FreeCAD parts ("Run a DC current-density analysis with 100 A"), Aion needs **Gmsh** and
**Elmer FEM** besides FreeCAD. Gmsh: FreeCAD 1.x already includes it (nothing to do); otherwise <https://gmsh.info>
(macOS: `brew install gmsh`) or set `AION_GMSH`. Elmer: macOS has no binary release — from a clone of this repository,
`sh scripts/sim/build-elmer.sh` builds it into `~/.aion-sim/elmer` without sudo (about 2 GB, 10–20 minutes), or
`brew tap elmercsc/elmerfem && brew install elmer`; Linux: the distribution's package or the ElmerCSC PPA; Windows: the
installer from <https://www.elmerfem.org>. Or set `AION_ELMER` to Elmer's bin directory. Codex can check with
"simulate status". Without them, everything else works. [docs/SIMULATION.md](docs/SIMULATION.md)

## Circuit simulation: ngspice (optional, v0.13)

For circuits ("Simulate this RC filter", "What is the ripple of this buck converter?"), Aion needs **ngspice**: macOS
`brew install ngspice`; Debian/Ubuntu `sudo apt install ngspice`; Windows the package from
<https://ngspice.sourceforge.io>; or set `AION_NGSPICE` to the program. It needs neither FreeCAD nor Elmer. Check with
"simulate status". Without it, everything else works. [docs/CIRCUIT.md](docs/CIRCUIT.md)

## Offline teaching (v0.4.4)

The Chinese Writing Pack (9,574 characters, 7.5 MB, `packs/chinese-writing`) installs with the plugin — nothing is
downloaded when Aion teaches, and no CDN is used. English and music writing and the notation glossary are part of the
runtime. Only portraits, images, terrain and places beyond the bundled world map use the network.

After updating Aion, start a new conversation (or restart Codex): a conversation keeps the tools it started with.
