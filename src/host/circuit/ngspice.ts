import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

/**
 * v0.13: ngspice, the circuit solver — found on the user's machine, never bundled (like FreeCAD, Gmsh and Elmer). Aion
 * starts it with fixed arguments on a netlist Aion wrote, in a directory of its own, without the user's or the system's
 * start-up scripts (`-n`), with no shell, and stops it at a time limit. Its licence (BSD) applies to it, not to Aion.
 *
 * Search order: AION_NGSPICE; Homebrew and system paths; PATH. A candidate is proven by running it for its version.
 */
export interface Ngspice { path: string; version: string; source: string }

export const NGSPICE_HELP = "ngspice is not installed (or not found). macOS: `brew install ngspice`; Debian/Ubuntu: `sudo apt install ngspice`; "
  + "Windows: the package from https://ngspice.sourceforge.io (ngspice_con.exe). Or set AION_NGSPICE to the program.";
export const NGSPICE_LIMITS = { seconds: 60, rawBytes: 256 * 1024 * 1024, logBytes: 200_000 } as const;

export function ngspiceCandidates(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): { path: string; source: string }[] {
  const out: { path: string; source: string }[] = [];
  if (env.AION_NGSPICE?.trim()) out.push({ path: env.AION_NGSPICE.trim(), source: "AION_NGSPICE" });
  const names = platform === "win32" ? ["ngspice_con.exe", "ngspice.exe"] : ["ngspice"];
  if (platform === "darwin") out.push({ path: "/opt/homebrew/bin/ngspice", source: "Homebrew" }, { path: "/usr/local/bin/ngspice", source: "Homebrew" });
  else if (platform === "win32") for (const root of [env.ProgramFiles, "C:\\Spice64"].filter(Boolean) as string[]) out.push({ path: join(root, "bin", "ngspice_con.exe"), source: "standard" });
  else out.push({ path: "/usr/bin/ngspice", source: "system" }, { path: "/usr/local/bin/ngspice", source: "system" });
  for (const dir of (env.PATH ?? "").split(delimiter).filter(Boolean)) for (const name of names) out.push({ path: join(dir, name), source: "PATH" });
  return out;
}

const isFile = (path: string) => { try { return statSync(path).isFile(); } catch { return false; } };

function capture(path: string, args: string[], cwd: string | undefined, seconds: number, limit: number): Promise<{ code: number | null; text: string; timedOut: boolean }> {
  return new Promise(resolve => {
    let text = "", timedOut = false;
    // No shell; the environment carries nothing ngspice would read a script from.
    const child = spawn(path, args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH ?? "", HOME: cwd ?? tmpdir(), LANG: "C" } });
    const add = (chunk: Buffer) => { if (text.length < limit) text += chunk.toString("utf8"); };
    child.stdout.on("data", add); child.stderr.on("data", add);
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, seconds * 1000);
    child.on("error", () => { clearTimeout(timer); resolve({ code: null, text, timedOut }); });
    child.on("close", code => { clearTimeout(timer); resolve({ code, text: text.slice(0, limit), timedOut }); });
  });
}

let found: { key: string; value: Ngspice | null } | null = null;
export async function findNgspice(env: NodeJS.ProcessEnv = process.env): Promise<Ngspice | null> {
  const key = `${env.AION_NGSPICE ?? ""}|${env.PATH ?? ""}`;
  if (found?.key === key) return found.value;
  for (const candidate of ngspiceCandidates(env)) {
    if (!isFile(candidate.path)) continue;
    const { text } = await capture(candidate.path, ["--version"], undefined, 10, 4000);
    const version = /ngspice-(\d+(?:\.\d+)*)/i.exec(text)?.[1];
    if (version) { found = { key, value: { ...candidate, version } }; return found.value; }
  }
  found = { key, value: null };
  return null;
}

export type SolveResult = { ok: true; raw: Uint8Array; log: string; seconds: number; warnings: string[] } | { ok: false; code: string; message: string; log: string };

/** What ngspice's log says went wrong, in a sentence an engineer can act on. */
export function explainLog(log: string): { code: string; message: string } | null {
  const line = (pattern: RegExp) => log.split("\n").find(l => pattern.test(l))?.trim().slice(0, 200);
  // A singular matrix at a source's or an inductor's own branch: ideal voltage sources (or inductors) closed in a loop.
  const branch = /singular matrix:\s*check node\s+[a-z](\w+)#branch/i.exec(log)?.[1];
  if (branch) return { code: "source-loop", message: `the circuit cannot be solved: ideal voltage sources or inductors form a loop with nothing between them (at ${branch}). Two sources across the same nodes cannot both be right, and an inductor across a source is a short at DC: put a resistance in the loop.` };
  if (/singular matrix/i.test(log)) return { code: "no-dc-path", message: `the circuit cannot be solved (a singular matrix): ${line(/singular matrix|check node/i) ?? ""}. Usually a node has no DC path to ground (two capacitors in series, a floating winding) or two ideal voltage sources are in parallel: add a large resistor to ground, or correct the wiring.` };
  if (/timestep too small/i.test(log)) return { code: "no-convergence", message: `the transient did not converge (${line(/timestep too small/i) ?? "timestep too small"}). Try a smaller step, slower edges on sources (rise, fall), a little resistance in series with ideal switches or inductors, or initial conditions with uic.` };
  if (/no convergence|iteration limit|gmin stepping failed|source stepping failed/i.test(log)) return { code: "no-convergence", message: "the operating point did not converge. Check the polarity of sources and semiconductors, add a path to ground for every node, or start a transient from initial conditions (uic)." };
  const error = line(/^\s*(?:error|fatal)\b/i);
  if (error) return { code: "solver-error", message: `ngspice refused the circuit: ${error}` };
  return null;
}

/** One solve: the netlist in a directory of its own, ngspice in batch mode, its raw output read back, the directory removed. */
export async function solve(ngspice: Ngspice, netlist: string, seconds = NGSPICE_LIMITS.seconds): Promise<SolveResult> {
  const dir = mkdtempSync(join(tmpdir(), "aion-circuit-"));
  const started = Date.now();
  try {
    writeFileSync(join(dir, "circuit.cir"), netlist, { mode: 0o600 });
    const run = await capture(ngspice.path, ["-n", "-b", "-r", "out.raw", "circuit.cir"], dir, seconds, NGSPICE_LIMITS.logBytes);
    if (run.timedOut) return { ok: false, code: "timeout", message: `the solver was stopped after ${seconds} s. Shorten the transient, use a larger step, or simulate fewer switching periods.`, log: run.text };
    const explained = explainLog(run.text);
    let size = 0;
    try { size = statSync(join(dir, "out.raw")).size; } catch { /* no output */ }
    // ngspice sometimes solves on after a singular matrix (it adds a leakage to every node): the result exists, but the
    // level of that node comes from the leakage, not from the circuit — a warning the engineer must see, not a result to trust.
    const node = /singular matrix:\s*check node\s+(\S+)/i.exec(run.text)?.[1];
    const aborted = /simulation\(s\) aborted|could not be simulated successfully/i.test(run.text);
    const recovered = size > 0 && explained?.code === "no-dc-path" && !aborted;
    if (explained && !recovered && (size === 0 || explained.code !== "solver-error")) return { ok: false, ...explained, log: run.text };
    if (size === 0) return { ok: false, code: "no-output", message: `ngspice produced no result${run.code ? ` (exit ${run.code})` : ""}.`, log: run.text };
    if (size > NGSPICE_LIMITS.rawBytes) return { ok: false, code: "too-large", message: "the result is too large to read: use fewer points (a larger step or a shorter stop).", log: run.text };
    const warnings = recovered ? [`The solver found no DC path to ground${node ? ` at node "${node}"` : ""} and went on with its own leakage: that node's DC level is not set by your components (two capacitors in series, a floating winding). Add a resistor to ground or an initial condition; do not trust that level.`] : [];
    return { ok: true, raw: new Uint8Array(readFileSync(join(dir, "out.raw"))), log: run.text, seconds: (Date.now() - started) / 1000, warnings };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
