import { join } from "node:path";
import { newInstanceId } from "../../../cards/protocol";
import { cardRegistry } from "../../../core/cards";
import { LIMITS, type PresentationContent } from "../../../core/presentation";
import { CHANGES_MODEL, checkCadArguments, COMPONENT_FIELDS, NEEDS_DOCUMENT, WORKER_OP } from "../../cad/commands";
import { openInFreecad } from "../../cad/desktop";
import { type CadDocumentReport, FreecadBackend, type WorkerResponse } from "../../cad/freecad";
import { previewGlb } from "../../cad/preview";
import { AssetError, modelFromBytes } from "../../cardAssets";
import { cadModelInput } from "../../schemas";
import type { ToolContext } from "../context";
import { TOOL_DESCRIPTIONS } from "../descriptions";
import type { CardTools } from "./cards";

/** v0.7: FreeCAD, the parametric CAD backend (FreeCAD owns the model; the CAD viewer shows its preview). */
export function registerCadTools(t: ToolContext, cards: CardTools) {
  const { options, link, env, server, modeFor, summarize, failure } = t;
  const { watched, waitForCard } = cards;
  // Documents and their revisions persist in the plugin data directory (a new MCP server per turn carries on).
  const cad = options.cad ?? (options.cadScript ? new FreecadBackend({ script: options.cadScript, env: { ...env, AION_CAD_WORKSPACE: env.AION_CAD_WORKSPACE ?? join(link.home, "cad"), AION_SIM_WORKSPACE: env.AION_SIM_WORKSPACE ?? join(link.home, "sim") } }) : null);
  /** Which CAD viewer card shows which FreeCAD document (by card instance). */
  const cadCards = new Map<string, string>();
  const cadSummary = (doc: CadDocumentReport | undefined, detail: boolean) => doc && ({
    document: doc.id, name: doc.name, revision: doc.revision, file: doc.path, saved: doc.saved, ...(doc.handed_off ? { open_in_freecad: true } : {}),
    solids: doc.solids,
    ...(doc.components ? { components: detail ? doc.components : doc.components.slice(0, 40).map(c => ({ id: c.id, label: c.label, role: c.role, parameters: c.parameters })) } : {}),
    ...(doc.history ? { history: doc.history.slice(-6) } : {}), ...(doc.undo ? { undo: doc.undo, redo: doc.redo } : {}),
  });
  const cadText = (message: string, extra: object) => ({ type: "text" as const, text: `${message}\n${JSON.stringify(extra)}` });

  server.registerTool("cad_model", {
    title: "Model in FreeCAD",
    description: TOOL_DESCRIPTIONS.cad_model,
    inputSchema: cadModelInput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args, ctx) => {
    if (!cad) return failure("backend-unavailable: the FreeCAD worker is not installed with this build of Aion.");
    const checked = checkCadArguments(args.action, args.args);
    if (!checked.ok) return failure(`invalid-arguments: ${args.action}: ${checked.problem}. Nothing was changed (args are listed in the skill's FreeCAD reference).`);
    const workerArgs: Record<string, unknown> = { ...checked.args };
    const before = await link.run(backend => backend.state());
    const viewer = before.card?.app === "cad-viewer" ? before.card : null;
    // "this part": the component selected in the CAD viewer, by its FreeCAD id.
    for (const field of COMPONENT_FIELDS) {
      if (workerArgs[field] !== "$selected") continue;
      const id = viewer?.selection?.objectId;
      if (!id) return failure("no-selection: nothing is selected in the CAD viewer. Ask the user to click the part, or name it (inspect lists the ids). Nothing was changed.");
      workerArgs[field] = id;
    }
    // The document the viewer shows: as the viewer itself reports it (it survives a restart of this server).
    const shownDoc = viewer ? (typeof viewer.state.document === "string" ? viewer.state.document : cadCards.get(viewer.instance)) : undefined;
    const document = args.document ?? (NEEDS_DOCUMENT.has(args.action) ? shownDoc : undefined);
    if (document) workerArgs.document = document;
    if (args.revision !== undefined) workerArgs.revision = args.revision;
    // A quiet note on the open viewer while FreeCAD recomputes; the previous model stays on show until the new one is ready.
    const busy = CHANGES_MODEL.has(args.action) && viewer && shownDoc && (!document || document === shownDoc) && watched(before, ctx);
    if (busy) await link.run(backend => backend.apply({ type: "card", command: "status", value: "FreeCAD is recomputing…" }));
    const started = Date.now();
    const response: WorkerResponse = await cad.call(WORKER_OP[args.action] ?? args.action, workerArgs, args.action === "inspect" ? { detail: true } : {});
    const clearBusy = async () => { if (busy) await link.run(backend => backend.apply({ type: "card", command: "status", value: "ready" })).catch(() => {}); };
    if (!response.ok) {
      await clearBusy();
      const error = response.error;
      const kept = ["backend-unavailable", "timeout"].includes(error.code) ? "" : " Nothing was changed: the previous valid model is unchanged.";
      return { isError: true, content: [cadText(`${error.code}: ${error.message}${kept} Tell the user plainly; never say it worked.`, { error })] };
    }
    const doc = response.document;
    const timing: Record<string, number> = { freecad_ms: response.timing_ms?.freecad ?? 0, tessellation_ms: response.timing_ms?.tessellation ?? 0 };
    const notes: string[] = [];
    if (args.action === "open_in_freecad") {
      const path = String(response.result.path ?? "");
      const opened = await (options.openFreecad ?? openInFreecad)(path, cad.install?.command ?? null);
      notes.push(opened ? `Opened ${path} in the FreeCAD application. Aion will not change it until the user saves it there and says so (then reload).`
        : `Saved ${path}, but the FreeCAD application could not be opened; the user can open the file themselves. Aion keeps it read-only until reload.`);
    }
    if (args.action === "close") for (const [instance, id] of cadCards) if (id === document) cadCards.delete(instance);
    // A new revision: build the preview, validate it like any model, and show it in the CAD viewer (the same card).
    let snapshot = before, shownRevision: number | null = null;
    const preview = response.preview;
    if (doc && preview && preview.triangles > 0) {
      const built = Date.now();
      const glb = previewGlb(preview, { title: `${doc.name} · rev ${doc.revision}`, documentId: doc.id, revision: doc.revision, backend: `FreeCAD ${cad.version ?? ""}`.trim(), path: doc.path });
      let model;
      try { model = await modelFromBytes(glb, `freecad-${doc.id}.glb`, doc.name); } catch (error) {
        await clearBusy();
        return failure(`preview-invalid: FreeCAD changed the model (revision ${doc.revision}), but its preview could not be shown: ${error instanceof AssetError ? `${error.message}: ${error.detail}` : String(error)}.`);
      }
      timing.preview_build_ms = Date.now() - built;
      const transfer = Date.now();
      const ref = await link.run(backend => backend.addMedia(model.bytes, model.mime));
      timing.asset_transfer_ms = Date.now() - transfer;
      const manifest = cardRegistry.get("cad-viewer")!;
      const reuse = viewer && (!shownDoc || shownDoc === doc.id) ? viewer.instance : null;
      const instance = reuse ?? (viewer ? viewer.instance : newInstanceId());
      cadCards.set(instance, doc.id);
      const content: PresentationContent = {
        kind: "interactive", app: "cad-viewer", instance, title: doc.name.slice(0, LIMITS.title) || "FreeCAD model",
        layout: viewer?.layout ?? manifest.display.defaultLayout, config: {},
        asset: { id: ref.id, name: model.name, bytes: model.bytes.byteLength, sha256: model.sha256, mime: model.mime },
      };
      const render = Date.now();
      await link.run(backend => backend.apply({ type: "present", content, hold: 0 }));
      const shown = await link.run(backend => backend.state());
      snapshot = watched(shown, ctx)
        ? await waitForCard(card => card.instance !== instance || card.lifecycle === "error" || card.state.revision === doc.revision, 12_000)
        : shown;
      timing.card_render_ms = Date.now() - render;
      const card = snapshot.card;
      if (card?.instance === instance && card.state.revision === doc.revision) shownRevision = doc.revision;
      const lost = card?.instance === instance && typeof card.state.lost === "string" ? card.state.lost : null;
      if (lost) notes.push(`The selected component ${lost} no longer exists in this revision, so nothing is selected now.`);
      if (!watched(shown, ctx)) notes.push("Aion is not open, so the model is not on screen (open_presence shows it).");
      else if (shownRevision === null) notes.push(card?.lifecycle === "error" ? `The viewer could not show it: ${card.error?.message ?? "error"}.` : "The viewer has not confirmed the new revision yet.");
    } else if (doc && preview && preview.triangles === 0) notes.push("The document has no visible solid yet, so the viewer is not opened.");
    else await clearBusy();
    timing.total_ms = Date.now() - started;
    const selection = snapshot.card?.app === "cad-viewer" && snapshot.card.selection?.objectId ? { id: snapshot.card.selection.objectId, name: snapshot.card.selection.name } : null;
    const summary = { ...cadSummary(doc, args.action === "inspect"), result: response.result, ...(selection ? { selected: selection } : {}), ...(shownRevision ? { shown_revision: shownRevision } : {}), timing };
    const changed = CHANGES_MODEL.has(args.action) || args.action === "create_document" || args.action === "open_document" || args.action === "reload";
    const head = !doc ? `FreeCAD ${cad.version ?? ""}: ${args.action} done.`
      : changed ? `FreeCAD ${args.action === "undo" ? "undid" : args.action === "redo" ? "redid" : "applied"} it: ${doc.name} is at revision ${doc.revision} (recomputed, valid).`
        : `${doc.name}, revision ${doc.revision}.`;
    const output = summarize(snapshot, modeFor(ctx), `${head}${notes.length ? ` ${notes.join(" ")}` : ""} Report only what this result says.`);
    return { content: [cadText(output.message, summary)], structuredContent: { ...output, cad: summary } };
  });

  return { cad };
}
export type CadTools = ReturnType<typeof registerCadTools>;
