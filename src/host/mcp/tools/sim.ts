import { createHash } from "node:crypto";
import type { ServerContext } from "@modelcontextprotocol/server";
import { join } from "node:path";
import { newInstanceId } from "../../../cards/protocol";
import { cardRegistry } from "../../../core/cards";
import { LIMITS, type PresentationContent } from "../../../core/presentation";
import { PLOT_LIMITS, PLOT_MIME } from "../../../circuit/measure";
import { formatEng } from "../../../circuit/units";
import { FIELD_MIME } from "../../../sim/field";
import { CircuitService, type CircuitRequest } from "../../circuit/service";
import { simulateInput } from "../../schemas";
import { checkSimArguments } from "../../sim/commands";
import { freecadBridge } from "../../sim/freecadBridge";
import { SimulationService } from "../../sim/service";
import type { ToolContext } from "../context";
import { TOOL_DESCRIPTIONS } from "../descriptions";
import type { CadTools } from "./cad";
import type { CardTools } from "./cards";

/** v0.8: engineering simulation (Gmsh meshes, Elmer solves, on the FreeCAD geometry; the Simulation Card shows it). */
export function registerSimTools(t: ToolContext, cards: CardTools, cadTools: CadTools) {
  const { options, link, env, server, modeFor, summarize, failure } = t;
  const { watched, waitForCard } = cards;
  const { cad } = cadTools;
  const simRoot = env.AION_SIM_WORKSPACE ?? join(link.home, "sim");
  const sim = options.sim ?? new SimulationService({
    root: simRoot, env, runner: options.simRunner,
    cad: cad ? freecadBridge(cad) : null,
  });
  const simText = (message: string, extra: object) => ({ type: "text" as const, text: `${message}\n${JSON.stringify(extra)}` });
  // v0.13: circuits (ngspice). The circuit on the bench persists beside the FEM studies.
  const circuits = options.circuits ?? new CircuitService({ root: join(simRoot, "circuit"), env });
  const simulateCircuit = async (request: Record<string, unknown>, ctx: ServerContext) => {
    const reply = await circuits.handle(request as CircuitRequest);
    if (!reply.ok) return { isError: true, content: [simText(`${reply.message} Tell the user plainly; never say it worked, and never give numbers the solver did not.`, reply.data)] };
    // Show it: the waveforms (or the response) as a plot card; an operating point as its readings.
    let content: PresentationContent;
    if (reply.plot) {
      const bytes = Buffer.from(JSON.stringify(reply.plot), "utf8");
      if (bytes.byteLength > PLOT_LIMITS.bytes) return { isError: true, content: [simText("plot-too-large: the result has more traces and points than a card can show; probe fewer signals. The numbers below are the solver's.", reply.data)] };
      const ref = await link.run(backend => backend.addMedia(bytes, PLOT_MIME));
      content = { kind: "artifact", type: "plot", title: (reply.title ?? "Circuit").slice(0, LIMITS.title), plot: ref };
    } else {
      content = { kind: "result", title: (reply.title ?? "Circuit").slice(0, LIMITS.title), summary: String(reply.data.analysis), status: "info", details: (reply.readings ?? []).slice(0, LIMITS.details).map(line => line.slice(0, LIMITS.detail)) };
    }
    const snapshot = await link.run(backend => backend.apply({ type: "present", content, hold: 300 }));
    const open = modeFor(ctx) === "embedded" || snapshot.hub.viewers > 0;
    const output = summarize(snapshot, modeFor(ctx), `${reply.message}${open ? " The card beside you shows it." : " Aion is not open, so nothing is on screen (open_presence shows it)."}`);
    return { content: [simText(output.message, reply.data)], structuredContent: { ...output, simulation: reply.data } };
  };

  server.registerTool("simulate", {
    title: "Simulate in Elmer",
    description: TOOL_DESCRIPTIONS.simulate,
    inputSchema: simulateInput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args, ctx) => {
    const checked = checkSimArguments(args.action, args.args);
    if (!checked.ok) return failure(`invalid-arguments: ${args.action}: ${checked.problem}. Nothing was changed (args are listed in the skill's ${args.action === "circuit" ? "circuit" : "simulation"} reference).`);
    if (args.action === "circuit") return simulateCircuit(checked.args, ctx);
    const before = await link.run(backend => backend.state());
    const card = before.card?.app === "simulation" ? before.card : null;
    // "this face": the face selected in the Simulation Card (its id is "F<number>").
    const selectedFace = card?.selection?.objectId && /^F\d+$/.test(card.selection.objectId) ? Number(card.selection.objectId.slice(1)) : undefined;
    const viewer = before.card?.app === "cad-viewer" ? before.card : null;
    const document = viewer && typeof viewer.state.document === "string" ? viewer.state.document : undefined;
    const study = args.study ?? (card && typeof card.state.study === "string" ? card.state.study : undefined);
    const live = watched(before, ctx);
    const progress = async (text: string) => { if (card && live) await link.run(backend => backend.apply({ type: "card", command: "status", value: text.slice(0, 80) })).catch(() => {}); };
    // v0.17: a value taken from the last circuit run (what a component dissipates, the current that heats a conductor)
    // becomes the condition's own number here, so the study holds a plain, checked value — and says where it came from.
    let fromCircuit: string | null = null;
    if ((args.action === "set_source" || args.action === "set_boundary") && typeof checked.args.circuit === "string") {
      const want = args.action === "set_boundary" && checked.args.type === "current" ? "current" : "power";
      const reading = circuits.reading(checked.args.circuit, want);
      if (!reading.ok) return failure(`${reading.message} Nothing was changed.`);
      delete checked.args.circuit;
      checked.args[want] = `${reading.value} ${reading.unit}`;
      if (args.action === "set_boundary" && checked.args.name === undefined) checked.args.name = `From circuit: ${reading.probe}`.slice(0, 60);
      fromCircuit = `That is ${reading.words} (${formatEng(reading.value, reading.unit)}): a copy of the circuit's number, so set it again after the circuit changes.`;
    }
    const reply = await sim.handle(args.action, checked.args, { study, selectedFace, document, onProgress: status => { void progress(status.message); } });
    if (fromCircuit && reply.ok) reply.message = `${reply.message} ${fromCircuit}`;
    if (card && live && ["run", "mesh"].includes(args.action)) await progress("ready");
    const notes: string[] = [];
    let snapshot = before;
    // Show it: results always (when Aion is open); the setup when asked for or when the card is already open.
    const showSetup = reply.show?.mode === "setup" && (card !== null || ["create", "open", "inspect", "show", "set_boundary", "sync"].includes(args.action));
    if (reply.show && (reply.show.mode === "results" || showSetup)) {
      const bytes = Buffer.from(reply.show.bytes.buffer, reply.show.bytes.byteOffset, reply.show.bytes.byteLength);
      const ref = await link.run(backend => backend.addMedia(bytes, FIELD_MIME));
      const manifest = cardRegistry.get("simulation")!;
      const instance = card ? card.instance : newInstanceId();
      const key = `${reply.show.mode}:${reply.study?.id ?? ""}:${reply.show.revision}:${reply.show.run ?? 0}`;
      const content: PresentationContent = {
        kind: "interactive", app: "simulation", instance, title: reply.show.title.slice(0, LIMITS.title) || "Simulation",
        layout: card?.layout ?? manifest.display.defaultLayout, config: {},
        asset: { id: ref.id, name: `${key.replace(/[^a-z0-9-]+/gi, "-")}.afr`.slice(0, 120), bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex"), mime: FIELD_MIME },
      };
      await link.run(backend => backend.apply({ type: "present", content, hold: 0 }));
      const shown = await link.run(backend => backend.state());
      if (watched(shown, ctx)) {
        snapshot = await waitForCard(c => c.instance !== instance || c.lifecycle === "error" || c.state.loaded === key, 15_000);
        for (const step of reply.card ?? []) await link.run(backend => backend.apply({ type: "card", command: step.command, value: step.value }));
        const c = snapshot.card;
        if (c?.instance === instance && c.state.loaded === key) notes.push(`The Simulation Card shows the ${reply.show.mode === "results" ? `result of run ${reply.show.run}` : "setup"}.`);
        else notes.push(c?.lifecycle === "error" ? `The Simulation Card could not show it: ${c.error?.message ?? "error"}.` : "The Simulation Card has not confirmed it yet.");
      } else { snapshot = shown; notes.push("Aion is not open, so nothing is on screen (open_presence shows it)."); }
    }
    // v0.16: a sweep is shown as a plot — the dimension on a real axis, a panel per quantity the solver gave.
    if (reply.ok && reply.plot) {
      const bytes = Buffer.from(JSON.stringify(reply.plot), "utf8");
      if (bytes.byteLength <= PLOT_LIMITS.bytes) {
        const ref = await link.run(backend => backend.addMedia(bytes, PLOT_MIME));
        snapshot = await link.run(backend => backend.apply({ type: "present", content: { kind: "artifact", type: "plot", title: (reply.title ?? "Sweep").slice(0, LIMITS.title), plot: ref }, hold: 300 }));
        notes.push(modeFor(ctx) === "embedded" || snapshot.hub.viewers > 0 ? "The card beside you plots it." : "Aion is not open, so nothing is on screen (open_presence shows it).");
      }
    }
    const output = summarize(snapshot, modeFor(ctx), `${reply.message}${notes.length ? ` ${notes.join(" ")}` : ""}`);
    // v0.13: status also says whether circuits can be simulated here.
    const data = { ...reply.data, ...(args.action === "status" ? { circuit: await circuits.status() } : {}), ...(selectedFace ? { selected_face: selectedFace } : {}) };
    if (!reply.ok) return { isError: true, content: [simText(`${reply.message} Tell the user plainly; never say it worked.`, data)] };
    return { content: [simText(output.message, data)], structuredContent: { ...output, simulation: data } };
  });
}
