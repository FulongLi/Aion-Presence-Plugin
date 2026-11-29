/**
 * What a `scene:eval` step led to, for the engineering and model steps added in v0.23 — judged from what Codex really
 * called (the tools, their arguments and results), what Aion is showing and what is on disk, never from Codex's words.
 * Pure, so the tests can check the judging without starting Codex. A failure is written in capitals, as the other
 * outcomes of the evaluation are.
 */
export const ENGINEERING_EXPECTS = [
  "cad-pattern", "cad-import", "cad-export", "sim-sweep", "sim-curve", "sim-two-way", "sim-from-circuit", "circuit", "model-states", "model-clip",
] as const;
export type EngineeringExpect = typeof ENGINEERING_EXPECTS[number];
export const isEngineeringExpect = (value: string): value is EngineeringExpect => (ENGINEERING_EXPECTS as readonly string[]).includes(value);

export interface JudgedCall { tool: string; ok: boolean; text: string; arguments?: unknown }
export interface JudgeInput {
  calls: JudgedCall[];
  /** The presentation on show after the turn (kind; an artifact's type; a model's animation, playing and state clips). */
  presentation: { kind: string; type?: string; animation?: string; playing?: boolean; states?: Record<string, unknown> } | null;
  /** The file the step names, with its placeholders filled in (and whether it exists). */
  file?: { path: string; exists: boolean };
  clip?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const action = (call: JudgedCall) => isRecord(call.arguments) ? String(call.arguments.action ?? "") : "";
const args = (call: JudgedCall): Record<string, unknown> => isRecord(call.arguments) && isRecord(call.arguments.args) ? call.arguments.args : {};
const tools = (calls: JudgedCall[]) => calls.map(c => `${c.tool}${action(c) ? `:${action(c)}` : ""}${c.ok ? "" : "✗"}`).join(", ") || "none";
const data = (call: JudgedCall): Record<string, unknown> | null => { try { const value: unknown = JSON.parse(call.text.split("\n").slice(1).join("\n")); return isRecord(value) ? value : null; } catch { return null; } };

export function judgeEngineering(expect: EngineeringExpect, input: JudgeInput): string {
  const { calls, presentation } = input;
  const cad = calls.filter(c => c.tool === "cad_model"), sim = calls.filter(c => c.tool === "simulate"), models = calls.filter(c => c.tool === "show_model");
  const solved = sim.filter(c => c.ok && /Run \d+ solved/.test(c.text));
  const plotted = presentation?.kind === "artifact" && presentation.type === "plot";
  switch (expect) {
    case "cad-pattern": {
      const made = cad.find(c => c.ok && (action(c) === "pattern" || (action(c) === "add_holes" && (args(c).bolt_circle !== undefined || args(c).grid !== undefined))));
      if (!made) return `NO PATTERN (tools: ${tools(calls)})`;
      const result = data(made)?.result;
      return `pattern made by ${action(made)}${isRecord(result) && typeof result.solids === "number" ? `: ${result.solids} solids` : ""}`;
    }
    case "cad-import": {
      const made = cad.find(c => c.ok && action(c) === "import_part");
      if (!made) return `NOT IMPORTED (tools: ${tools(calls)})`;
      const result = data(made)?.result, changed = cad.some(c => c.ok && action(c) === "add_holes");
      return `imported${isRecord(result) && typeof result.solids === "number" ? ` ${result.solids} solid${result.solids === 1 ? "" : "s"} (${String(result.format ?? "")})` : ""}${changed ? ", then drilled" : ", NOT CHANGED AFTERWARDS"}`;
    }
    case "cad-export":
      return input.file?.exists && cad.some(c => c.ok && action(c) === "export") ? `exported: ${input.file.path}` : `NOT EXPORTED (${input.file ? input.file.path : "no file named"}; tools: ${tools(calls)})`;
    case "sim-sweep": {
      const sweeps = sim.filter(c => action(c) === "sweep");
      const last = [...sweeps].reverse().find(c => c.ok);
      const done = last && /Sweep of .* done: (\d+) of (\d+) values solved/.exec(last.text);
      if (!done) return sweeps.length ? `SWEEP NOT FINISHED (${sweeps.length} sweep call${sweeps.length === 1 ? "" : "s"}: ${last ? last.text.split(";")[0].slice(0, 160) : "none succeeded"})` : `NO SWEEP (tools: ${tools(calls)})`;
      return `swept in ${sweeps.length} call${sweeps.length === 1 ? "" : "s"}: ${done[1]} of ${done[2]} values solved${plotted ? ", plotted" : ", NOT ON SCREEN AS A PLOT"}`;
    }
    case "sim-curve": {
      const run = [...solved].reverse().find(c => /Transient: after/.test(c.text));
      if (!run) return solved.length ? `SOLVED BUT NOT IN TIME (a steady run; tools: ${tools(calls)})` : `NO TRANSIENT RUN (tools: ${tools(calls)})`;
      return `transient run solved (${/Transient: after [^(]*?(have settled|is still (?:heating|cooling))/.exec(run.text)?.[1] ?? "state reported"})${plotted ? ", its curve on screen" : ", NO CURVE ON SCREEN"}`;
    }
    case "sim-two-way": {
      const set = sim.some(c => c.ok && action(c) === "set_physics" && args(c).coupling === "two-way") || sim.some(c => c.ok && action(c) === "create" && args(c).coupling === "two-way");
      const run = [...solved].reverse().find(c => /Two-way coupling/.test(c.text));
      if (!run) return `NOT SOLVED TWO-WAY (${set ? "two-way was set but no such run was solved" : "coupling was never set to two-way"}; tools: ${tools(calls)})`;
      const thermal = data(run)?.thermal;
      return `solved with two-way coupling${isRecord(thermal) && typeof thermal.max_K === "number" ? `: max ${(thermal.max_K - 273.15).toFixed(1)} °C` : ""}`;
    }
    case "sim-from-circuit": {
      const taken = sim.find(c => c.ok && ["set_source", "set_boundary"].includes(action(c)) && typeof args(c).circuit === "string");
      if (!taken) return `THE CIRCUIT'S NUMBER WAS NOT HANDED OVER (${sim.some(c => ["set_source", "set_boundary"].includes(action(c))) ? "a value was typed in instead" : "no source or boundary was set"}; tools: ${tools(calls)})`;
      return solved.length ? `heated by ${String(args(taken).circuit)} from the circuit, solved` : `TAKEN FROM THE CIRCUIT BUT NOT SOLVED (tools: ${tools(calls)})`;
    }
    case "circuit": {
      const run = sim.find(c => c.ok && action(c) === "circuit");
      return run ? `circuit simulated${plotted ? ", plotted" : presentation?.kind === "result" ? ", its readings shown" : ""}` : `NO CIRCUIT RESULT (tools: ${tools(calls)})`;
    }
    case "model-states": {
      const auto = models.find(c => c.ok && isRecord(c.arguments) && /^auto$/i.test(String(c.arguments.animation ?? "")));
      const states = presentation?.kind === "model" && presentation.states ? Object.keys(presentation.states) : [];
      return auto && states.length ? `the model's clips follow the states: ${states.join(", ")}` : `NO STATE CLIPS (${auto ? "show_model auto succeeded but nothing is on show" : `tools: ${tools(calls)}`})`;
    }
    case "model-clip": {
      const playing = presentation?.kind === "model" && presentation.playing === true ? presentation.animation ?? "" : "";
      const imported = models.some(c => c.ok && isRecord(c.arguments) && c.arguments.action === "import");
      return playing && (!input.clip || playing.toLowerCase() === input.clip.toLowerCase()) ? `${imported ? "imported and " : ""}playing "${playing}"` : `NOT PLAYING ${input.clip ? `"${input.clip}"` : "A CLIP"} (${playing ? `playing "${playing}"` : "nothing playing"}; tools: ${tools(calls)})`;
    }
  }
}
