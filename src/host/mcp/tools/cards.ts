import type { CallToolResult, ServerContext } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { type CardAppManifest, checkCommand, checkConfig, UNIVERSAL_COMMANDS } from "../../../cards/manifest";
import { newInstanceId } from "../../../cards/protocol";
import type { CardSnapshot } from "../../../cards/state";
import { type CardValue, describeSpec } from "../../../cards/values";
import { cardRegistry } from "../../../core/cards";
import { LIMITS, type PresentationContent } from "../../../core/presentation";
import type { SceneDocument } from "../../../scene/ir";
import { applyPatch, type PatchIssue } from "../../../scene/patch";
import { type RouteMode, routeScene, type SceneRoute } from "../../../scene/router";
import { summarizeScene } from "../../../scene/summary";
import { prepareSceneInput, type SceneIssue, validateScene } from "../../../scene/validate";
import type { Scene3D as Scene3DType } from "../../../visual/scene3d/types";
import { AssetError, BUNDLED_MODEL_NAMES, loadModel } from "../../cardAssets";
import type { HubSnapshot } from "../../hub/protocol";
import { controlInteractiveCardInput, inspectInteractiveCardInput, showInteractiveCardInput } from "../../schemas";
import { EMBEDDED_LIVE_MS, type ToolContext } from "../context";
import { TOOL_DESCRIPTIONS } from "../descriptions";

/** What the card tools and their neighbours (routes, CAD, simulation) say about the card on show (v0.4.5). */
export function createCardTools(t: ToolContext) {
  const { link, session, modeFor, summarize, result } = t;
  /** The card as Codex should see it: what it is, where it stands, what it shows, and what it accepts. */
  const cardSummary = (card: CardSnapshot, manifest: CardAppManifest, detail = false) => {
    const state: Record<string, unknown> = { ...card.state };
    if (!detail && Array.isArray(state.components)) {
      const all = state.components as { id: string; name: string; visible: boolean }[];
      state.components = all.slice(0, 40).map(c => ({ id: c.id, name: c.name, ...(c.visible ? {} : { visible: false }) }));
      if (all.length > 40) state.components_more = all.length - 40;
    }
    return {
      app: card.app, name: manifest.name, instance: card.instance, title: card.title, layout: card.layout, lifecycle: card.lifecycle,
      reported: card.reportedAt === null ? "no window has reported this card yet" : `${Math.max(0, Math.round((Date.now() - card.reportedAt) / 1000))} s ago`,
      state, selection: card.selection, ...(card.asset ? { model: { name: card.asset.name, bytes: card.asset.bytes } } : {}),
      ...(card.error ? { error: card.error } : {}),
      ...(detail && card.resources ? { resources: card.resources } : {}),
      ...(card.scene ? {
        scene: summarizeScene(card.scene.document, card.scene.revision, { log: card.scene.log, undo: card.scene.undo, redo: card.scene.redo }),
        rendered: card.scene.rendered ? (card.scene.rendered.ok ? `revision ${card.scene.rendered.revision} is built` : `revision ${card.scene.rendered.revision} could not be built: ${card.scene.rendered.problem ?? "failed"}`) : "not built yet",
      } : {}),
      // v0.6: the route the card draws, in brief (the whole document stays in the hub).
      ...(card.route ? {
        route: {
          revision: card.route.revision, from: card.route.document.origin.name, to: card.route.document.destination.name, mode: card.route.document.travelMode,
          ...(card.route.document.waypoints.length ? { via: card.route.document.waypoints.map(w => w.name) } : {}),
          distance_km: Math.round(card.route.document.distanceMeters / 100) / 10,
          drawn: card.route.rendered ? (card.route.rendered.ok ? `revision ${card.route.rendered.revision} is drawn` : `revision ${card.route.rendered.revision} could not be drawn: ${card.route.rendered.problem ?? "failed"}`) : "not drawn yet",
        },
      } : {}),
      commands: [...UNIVERSAL_COMMANDS, ...Object.entries(manifest.commands).map(([name, spec]) => `${name}${describeSpec(spec.value) ? ` (${describeSpec(spec.value)})` : ""}`),
        ...(manifest.capabilities.includes("scene-documents") ? ["patch (patch, revision)", "undo", "redo", "revert"] : [])],
    };
  };
  const cardText = (message: string, summary: object) => `${message}\n${JSON.stringify(summary)}`;
  const cardResult = (ctx: ServerContext | undefined, snapshot: HubSnapshot, message: string, detail = false): CallToolResult => {
    const card = snapshot.card, manifest = card ? cardRegistry.get(card.app) : undefined;
    const output = summarize(snapshot, modeFor(ctx), message);
    if (!card || !manifest) return result(output);
    const summary = cardSummary(card, manifest, detail);
    const base = result({ ...output, card: summary });
    return { ...base, content: [{ type: "text", text: cardText((base.content[0] as { text: string }).text, summary) }] };
  };
  /** Whether a window is showing Aion right now (a companion window, or an embedded view that synced recently). */
  const watched = (snapshot: HubSnapshot, ctx?: ServerContext) => modeFor(ctx) === "embedded" ? Date.now() - session.embeddedSyncAt < EMBEDDED_LIVE_MS : snapshot.hub.viewers > 0;
  /** Waits (bounded) for the card to change as asked; returns the latest snapshot. */
  const waitForCard = async (until: (card: CardSnapshot) => boolean, ms: number) => {
    const deadline = Date.now() + ms;
    let snapshot = await link.run(backend => backend.state());
    while (snapshot.card && !until(snapshot.card) && Date.now() < deadline) {
      snapshot = await link.run(backend => backend.state(snapshot.revision, snapshot.hub.id, Math.min(2_000, Math.max(50, deadline - Date.now()))));
    }
    return snapshot;
  };

  return { cardSummary, cardText, cardResult, watched, waitForCard };
}
export type CardTools = ReturnType<typeof createCardTools>;

/** Interactive cards (v0.4.5) and generated scenes (v0.5). */
export function registerCardTools(t: ToolContext, cards: CardTools) {
  const { options, link, server, modeFor, summarize, result, failure } = t;
  const { cardResult, watched, waitForCard } = cards;
  // ── v0.5: generated scenes (Scene IR → Router 2.0 → body, card or hybrid; patches with history) ────────────────
  const SCENE_ACTIONS = ["patch", "undo", "redo", "revert"] as const;
  let sceneRequests = 0;
  const sceneRequest = () => `q${Date.now().toString(36)}${(++sceneRequests).toString(36)}`;
  /**
   * v0.5.1: bounded recovery. A refused scene or patch lists every problem found (with how to fix it) and counts the
   * attempt; the third consecutive refusal within REPAIR_WINDOW_MS tells Codex to stop and say so, and any further
   * invalid attempt is answered without details. A success, or a quiet window, starts the count again.
   */
  const REPAIR_ATTEMPTS = 3, REPAIR_WINDOW_MS = 5 * 60_000;
  const repairs = new Map<"scene" | "patch", { failures: number; at: number }>();
  const refuseScene = (kind: "scene" | "patch", code: string, issues: (SceneIssue | PatchIssue)[], notes: string[] = []): CallToolResult => {
    const now = Date.now(), previous = repairs.get(kind);
    const failures = previous && now - previous.at < REPAIR_WINDOW_MS ? previous.failures + 1 : 1;
    repairs.set(kind, { failures, at: now });
    if (failures > REPAIR_ATTEMPTS) {
      return failure(`repair-limit: attempt ${failures}; the limit is ${REPAIR_ATTEMPTS}. Nothing was shown or changed. Do not call again for this request: tell the user it could not be built.`);
    }
    const list = issues.map((issue, i) => `${i + 1}. [${issue.code}] ${issue.problem}${issue.hint ? ` → ${issue.hint}` : ""}`).join("\n");
    const next = failures === REPAIR_ATTEMPTS
      ? `Attempt ${failures} of ${REPAIR_ATTEMPTS}: stop retrying. Tell the user plainly that the ${kind === "patch" ? "change" : "scene"} could not be made and why (one sentence from the problems above); offer a simpler version.`
      : `Attempt ${failures} of ${REPAIR_ATTEMPTS}. Fix exactly ${issues.length === 1 ? "this problem" : `these ${issues.length} problems`}, keep everything else, and call again with the ${kind === "patch" ? "corrected patch" : "whole corrected document"}.`;
    return failure(`${code}: ${issues.length === 1 ? "1 problem" : `${issues.length} problems`} in the ${kind}. Nothing was shown or changed.\n${list}${notes.length ? `\n(${notes.join("; ")})` : ""}\n${next}`);
  };
  const repaired = (kind: "scene" | "patch") => { repairs.delete(kind); };
  /** Valid but probably not meant, and what was filled in: said with the result (v0.5.1). */
  const sceneNotes = (warnings: string[] = [], notes: string[] = []) => [...notes, ...warnings].length ? ` Check: ${[...notes, ...warnings].join("; ")}.` : "";
  const currentMode = (snapshot: HubSnapshot): RouteMode | "none" => snapshot.presentation ? snapshot.presentation.route : "none";
  /** The router's explanation, as Codex receives it. */
  const routeOutput = (route: SceneRoute) => ({
    mode: route.mode, reason: route.reason, transition: route.transition.description, capability: route.capability.status,
    signals: route.signals, requested: route.requested,
    available: `modes ${route.available.filter(a => a.startsWith("mode:")).map(a => a.slice(5)).join("/")}; ${route.available.filter(a => a.startsWith("geometry:")).length} geometries, `
      + `${route.available.filter(a => a.startsWith("animation:")).length} animations; compute backends: ${route.available.filter(a => a.startsWith("compute:")).map(a => a.slice(8)).join(", ") || "none"}`,
    ...(route.limitations.length ? { limitations: route.limitations } : {}),
    ...(route.capability.unsupported.length ? { unsupported: route.capability.unsupported } : {}),
    ...(route.capability.approximated.length ? { approximated: route.capability.approximated } : {}),
  });
  const withRoute = (outcome: CallToolResult, route: SceneRoute): CallToolResult => {
    const explained = routeOutput(route);
    return {
      ...outcome,
      content: [{ type: "text", text: `${(outcome.content[0] as { text: string }).text}\nRoute: ${JSON.stringify(explained)}` }],
      ...(outcome.structuredContent ? { structuredContent: { ...outcome.structuredContent, route: explained } } : {}),
    };
  };

  /** show_interactive_card for a generative scene: validate, check capabilities, route, show, and wait until it is built. */
  const showGeneratedScene = async (args: z.infer<typeof showInteractiveCardInput>, ctx: ServerContext, manifest: CardAppManifest): Promise<CallToolResult> => {
    const before = await link.run(backend => backend.state());
    const open = before.card && before.card.app === manifest.id ? before.card : null;
    if (args.scene === undefined) {
      if (!open) return failure("scene-required: generative-scene builds the Scene IR document you pass as scene (the aion-presence skill's scene reference). Nothing was shown.");
      return cardResult(ctx, before, "The generated scene is open. Pass scene to replace it, or control_interactive_card with action patch to change it.");
    }
    if (args.model !== undefined) return failure(`invalid-arguments: ${manifest.name} takes no model.`);
    const prepared = prepareSceneInput(args.scene);
    const checked = validateScene(prepared.input);
    if (!checked.ok) return refuseScene("scene", checked.code, checked.issues, prepared.notes);
    repaired("scene");
    const check = sceneNotes(checked.warnings, prepared.notes);
    let document: SceneDocument = checked.document;
    const route = routeScene({ document, preference: args.presentation, current: currentMode(before) });
    if (route.capability.status === "UNSUPPORTED") {
      const notes = route.capability.unsupported.map(u => u.note).join("; ");
      return withRoute({ ...result({ ...summarize(before, modeFor(ctx), ""), ok: false }), isError: true, content: [{ type: "text", text: `unsupported: ${notes}. Nothing was shown, and nothing was substituted. `
        + "Say so plainly. Only if the user wants it, offer a conceptual version declared as illustrative (intent.fidelity \"illustrative\"), which is labelled as not computed." }] }, route);
    }
    // What the user must know travels with the scene (shown on the card, always).
    if (route.capability.disclosures.length) document = { ...document, disclosure: [...new Set([...(document.disclosure ?? []), ...route.capability.disclosures])].slice(0, 6) };
    const title = (args.title ?? document.title).replace(/\s+/g, " ").trim().slice(0, LIMITS.title) || manifest.name;
    const notes = document.disclosure?.length ? ` Tell the user: ${document.disclosure.join(" ")}` : "";
    if (route.mode === "body") {
      const shown = await link.run(backend => backend.apply({ type: "present", content: { kind: "scene", scene: route.particle.scene!, label: title }, ...(args.hold_seconds !== undefined ? { hold: args.hold_seconds } : {}), presentation: "body" }));
      return withRoute(result(summarize(shown, modeFor(ctx), `Aion's body forms "${title}" (${route.reason}).${notes}${check} Answer in your own voice; do not narrate this tool call.`)), route);
    }
    // A card (or a hybrid): the open generated scene keeps its card and history — the new scene is a new revision.
    const instance = open ? open.instance : newInstanceId();
    const layout = args.layout ?? document.presentation?.layout ?? manifest.display.defaultLayout;
    const config: Record<string, CardValue> = {};
    if (document.presentation?.labels === false) config.labels = false;
    if (document.timeline?.autoplay === false) config.paused = true;
    const hybrid = route.mode === "hybrid" && route.particle.scene !== null;
    const content: PresentationContent = { kind: "interactive", app: manifest.id, instance, title, layout, config, scene: document, ...(hybrid ? { bodyScene: route.particle.scene! } : {}) };
    await link.run(backend => backend.apply({ type: "present", content, hold: args.hold_seconds ?? 0, presentation: hybrid ? "hybrid" : "card" }));
    const shown = await link.run(backend => backend.state());
    const revision = shown.card?.instance === instance ? shown.card.scene?.revision ?? 0 : 0;
    const snapshot = watched(shown, ctx)
      ? await waitForCard(card => card.instance !== instance || card.lifecycle === "error" || (card.scene?.rendered?.revision ?? 0) >= revision, 12_000)
      : shown;
    const card = snapshot.card, rendered = card?.scene?.rendered;
    if (card?.instance === instance && rendered && rendered.revision >= revision && !rendered.ok && revision > 1) {
      // A replacement the card could not build: the previous scene stays (document and picture agree again).
      const undone = await link.run(backend => backend.apply({ type: "scene", action: "undo", request: sceneRequest() }));
      return withRoute({ ...cardResult(ctx, undone, `The card could not build the new scene: ${rendered.problem ?? "failed"}. It was undone; the previous scene stays on show.`), isError: true }, route);
    }
    const status = !card || card.instance !== instance ? "It was replaced before it was built."
      : card.lifecycle === "error" ? `The card stopped with an error: ${card.error?.message ?? "unknown"}.`
        : rendered && rendered.revision >= revision ? (rendered.ok ? `It is built (revision ${revision}) and ${card.state.playing === false || card.lifecycle === "paused" ? "paused" : "running"}.` : `The card could not build it: ${rendered.problem ?? "failed"}.`)
          : watched(snapshot, ctx) ? `Accepted as revision ${revision}; the card has not confirmed it is built yet.` : "Aion is not open, so nothing displays it yet.";
    const failed = !!rendered && rendered.revision >= revision && !rendered.ok;
    const outcome = cardResult(ctx, snapshot, `${open ? "Updated" : "Opened"} the generated scene "${title}" as ${route.mode === "hybrid" ? "a card while the body forms it" : "a card beside the body"}. ${status}${notes}${check} `
      + "The user can turn, zoom and select objects. Answer in your own voice; do not narrate this tool call.");
    return withRoute(failed ? { ...outcome, isError: true } : outcome, route);
  };

  /** control_interactive_card patch / undo / redo / revert: one transaction in the hub, then the card's confirmation. */
  const changeScene = async (ctx: ServerContext, card: CardSnapshot, action: typeof SCENE_ACTIONS[number], patch?: Record<string, unknown>[], revision?: number): Promise<CallToolResult> => {
    if (action === "patch" && !patch) return failure("invalid-arguments: action patch needs patch: [operations].");
    if (action !== "patch" && (patch || revision !== undefined)) return failure(`invalid-arguments: ${action} takes no patch or revision.`);
    if (!card.scene) return failure("no-scene: the card has no scene yet; use show_interactive_card with a scene first.");
    // v0.5.1: checked here first against the scene as reported, so a refusal lists every problem and how to fix it (the
    // hub checks it again against its own, authoritative, revision).
    let warnings: string[] | undefined;
    if (action === "patch") {
      const local = applyPatch(card.scene.document, patch, { selected: card.selection?.objectId ?? null });
      if (!local.ok) return refuseScene("patch", local.code, local.issues);
      warnings = local.warnings;
    }
    const request = sceneRequest();
    const after = await link.run(backend => backend.apply({
      type: "scene", action: action === "revert" ? "reset" : action, request, ...(patch ? { ops: patch } : {}), ...(revision !== undefined ? { base: revision } : {}),
    }));
    const outcome = after.card?.scene?.outcome;
    if (!outcome || outcome.request !== request) return failure("card-changed: the card closed or changed before the change was applied.");
    if (!outcome.ok) return { ...cardResult(ctx, after, `${outcome.code ?? "invalid-patch"}: ${outcome.problem ?? "failed"}. Nothing changed; the scene is still at revision ${outcome.revision}.`), isError: true };
    if (action === "patch") repaired("patch");
    const what = `${outcome.summary ?? action}${outcome.changed?.length ? ` (${outcome.changed.slice(0, 8).join(", ")}${outcome.changed.length > 8 ? "…" : ""})` : ""}`;
    if (!watched(after, ctx)) return cardResult(ctx, after, `Accepted as revision ${outcome.revision}: ${what}. Aion is not open, so it is not displayed yet.`);
    const snapshot = await waitForCard(next => next.instance !== card.instance || next.lifecycle === "error" || (next.scene?.rendered?.revision ?? 0) >= outcome.revision, 8_000);
    const rendered = snapshot.card?.scene?.rendered;
    if (!rendered || rendered.revision < outcome.revision) return cardResult(ctx, snapshot, `Accepted as revision ${outcome.revision}: ${what}. The card has not confirmed it is built yet.`);
    if (!rendered.ok) {
      const undone = await link.run(backend => backend.apply({ type: "scene", action: "undo", request: sceneRequest() }));
      return { ...cardResult(ctx, undone, `The card could not build revision ${outcome.revision}: ${rendered.problem ?? "failed"}. The change was undone (now revision ${undone.card?.scene?.revision ?? "?"}); the previous scene stays on show.`), isError: true };
    }
    return cardResult(ctx, snapshot, `Done and rendered (revision ${outcome.revision}): ${what}.${sceneNotes(warnings)} Answer in your own voice; do not narrate this tool call.`);
  };

  server.registerTool("show_interactive_card", {
    title: "Show an interactive card",
    description: TOOL_DESCRIPTIONS.show_interactive_card,
    inputSchema: showInteractiveCardInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args, ctx) => {
    const manifest = cardRegistry.get(args.app);
    if (!manifest) return failure(`card-app-unknown: only registered applications run (${cardRegistry.ids().join(", ")}).`);
    if (manifest.capabilities.includes("scene-documents")) return showGeneratedScene(args, ctx, manifest);
    if (args.scene !== undefined) return failure(`invalid-arguments: ${manifest.name} takes no scene (use app generative-scene).`);
    if (args.presentation === "body" || args.presentation === "auto") args = { ...args, presentation: args.presentation === "body" ? "hybrid" : undefined };
    if (args.model !== undefined && !manifest.resources.assets.includes("model")) return failure(`invalid-arguments: ${manifest.name} takes no model.`);
    const config = checkConfig(manifest, args.settings);
    if (!config.ok) return failure(`invalid-settings: ${config.problem}.`);
    const layout = args.layout ?? manifest.display.defaultLayout;
    if (!manifest.display.layouts.includes(layout)) return failure(`invalid-arguments: ${manifest.name} has no ${layout} layout.`);
    let asset: Extract<PresentationContent, { kind: "interactive" }>["asset"], modelTitle: string | undefined, modelNote = "";
    if (manifest.resources.assets.includes("model")) {
      try {
        const model = await loadModel(args.model ?? "transformer", options.assetsDir);
        if (model.bytes.byteLength > manifest.resources.maxAssetBytes) return failure("model-too-large: the model is larger than this card allows.");
        const ref = await link.run(backend => backend.addMedia(model.bytes, model.mime));
        asset = { id: ref.id, name: model.name, bytes: model.bytes.byteLength, sha256: model.sha256, mime: model.mime };
        modelTitle = model.title;
        modelNote = ` Model: ${model.name} (${model.info.nodes} nodes, ${model.info.triangles.toLocaleString("en")} triangles).`;
      } catch (error) {
        if (error instanceof AssetError) return failure(`${error.message}: ${error.detail}`);
        return failure(`model-unavailable: the model could not be read. Bundled: ${BUNDLED_MODEL_NAMES.join(", ")}; or an absolute .glb/.gltf path.`);
      }
    }
    const before = await link.run(backend => backend.state());
    // The same application again keeps its card (and its instance): a new model or new settings, no new frame.
    const instance = before.card && before.card.app === manifest.id ? before.card.instance : newInstanceId();
    const hybrid = args.presentation === "hybrid" && manifest.hybrid !== undefined;
    const content: PresentationContent = {
      kind: "interactive", app: manifest.id, instance, title: (args.title ?? modelTitle ?? manifest.name).replace(/\s+/g, " ").trim().slice(0, LIMITS.title) || manifest.name,
      layout, config: config.config, ...(asset ? { asset } : {}), ...(hybrid ? { bodyScene: manifest.hybrid as Scene3DType } : {}),
    };
    await link.run(backend => backend.apply({ type: "present", content, hold: args.hold_seconds ?? 0, ...(hybrid ? { presentation: "hybrid" as const } : {}) }));
    // Honest status: wait briefly for a window to start the card (it reports its lifecycle).
    const shown = await link.run(backend => backend.state());
    const reused = before.card?.instance === instance;
    const snapshot = watched(shown, ctx) ? await waitForCard(card => card.instance === instance && ["active", "paused", "error"].includes(card.lifecycle) && card.reportedAt !== null && (card.lifecycle === "error" || Object.keys(card.state).length > 0) && (!reused || card.reportedAt > Date.now() - 6_000), 9_000) : shown;
    const card = snapshot.card;
    const status = !card || card.instance !== instance ? "It was replaced before it started."
      : card.lifecycle === "error" ? `It stopped with an error: ${card.error?.message ?? "unknown"}.`
        : card.reportedAt === null ? (watched(snapshot, ctx) ? "Aion's window is still starting it." : "Aion is not open, so nothing displays it yet.")
          : `It is ${card.lifecycle === "paused" ? "open and paused" : "open and running"}.`;
    const notHybrid = args.presentation === "hybrid" && !hybrid ? ` ${manifest.name} has no particle form, so it is a card only.` : "";
    return cardResult(ctx, snapshot, `${reused ? "Updated" : "Opened"} the ${manifest.name} card. ${status}${modelNote}${notHybrid} The user can manipulate it directly. `
      + "Answer in your own voice; do not narrate this tool call.");
  });

  server.registerTool("control_interactive_card", {
    title: "Control the interactive card",
    description: TOOL_DESCRIPTIONS.control_interactive_card,
    inputSchema: controlInteractiveCardInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args, ctx) => {
    const before = await link.run(backend => backend.state());
    const card = before.card, manifest = card ? cardRegistry.get(card.app) : undefined;
    if (!card || !manifest) return failure("no-card: no interactive card is open. Use show_interactive_card first.");
    const sceneAction = manifest.capabilities.includes("scene-documents") && (SCENE_ACTIONS as readonly string[]).includes(args.action);
    if (sceneAction) return changeScene(ctx, card, args.action as typeof SCENE_ACTIONS[number], args.patch, args.revision);
    if (args.patch !== undefined || args.revision !== undefined) return failure(`invalid-arguments: patch and revision go with action "patch"${manifest.capabilities.includes("scene-documents") ? "" : " on a generative-scene card"}.`);
    const checked = checkCommand(manifest, args.action, args.value as CardValue | undefined);
    if (!checked.ok) return failure(`invalid-command: ${checked.problem}.`);
    const after = await link.run(backend => backend.apply({ type: "card", command: args.action, ...(checked.value !== undefined && typeof checked.value !== "object" ? { value: checked.value as string | number | boolean } : {}) }));
    if (args.action === "close") return result(summarize(after, modeFor(ctx), after.presentation?.kind === "terrain" && manifest.capabilities.includes("route-documents")
      ? "Removed the route; the terrain it was on stays for a while. Do not narrate it." : `Closed the ${manifest.name} card; Aion is back in its own space. Do not narrate it.`));
    if (["expand", "collapse", "fullscreen"].includes(args.action)) {
      const note = args.action === "fullscreen" ? " It fills Aion's space; true browser fullscreen needs the user's click on the card's fullscreen button." : "";
      return cardResult(ctx, after, `The card is now ${after.card?.layout ?? "unchanged"}.${note} Do not narrate it.`);
    }
    const seq = after.card && after.card.instance === card.instance ? after.card.nextSeq - 1 : 0;
    if (!seq || seq < card.nextSeq) return failure("card-changed: the card closed or changed before the command was queued.");
    if (!watched(after, ctx)) return cardResult(ctx, after, `Queued ${args.action}, but no window is showing the card (Aion is not open), so it has not taken effect.`);
    const snapshot = await waitForCard(next => next.instance !== card.instance || next.acks.some(ack => ack.seq === seq), 6_000);
    const ack = snapshot.card?.acks.find(entry => entry.seq === seq);
    if (!ack) return cardResult(ctx, snapshot, `Sent ${args.action}; the card has not confirmed it yet.`);
    if (!ack.ok) return { ...cardResult(ctx, snapshot, `The card refused ${args.action}: ${ack.problem ?? "failed"}.`), isError: true };
    return cardResult(ctx, snapshot, `Done: ${args.action}${checked.value !== undefined ? ` ${JSON.stringify(checked.value)}` : ""}. Answer in your own voice; do not narrate this tool call.`);
  });

  server.registerTool("inspect_interactive_card", {
    title: "Inspect the interactive card",
    description: TOOL_DESCRIPTIONS.inspect_interactive_card,
    inputSchema: inspectInteractiveCardInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async (args, ctx) => {
    const snapshot = await link.run(backend => backend.state());
    if (!snapshot.card) return result(summarize(snapshot, modeFor(ctx), "No interactive card is open."));
    const selection = snapshot.card.selection;
    const said = selection?.objectId ? `Selected: ${selection.name ?? selection.objectId}${snapshot.card.scene ? ` (id "${selection.objectId}"; "$selected" in a patch)` : ""}. Explain it only from the metadata reported; say when something is not in the model.` : "Nothing is selected.";
    const inspected = cardResult(ctx, snapshot, `The ${cardRegistry.get(snapshot.card.app)?.name ?? snapshot.card.app} card is ${snapshot.card.lifecycle}. ${said}`, true);
    if (!args.full || !snapshot.card.scene) return inspected;
    const text = (inspected.content[0] as { text: string }).text;
    return { ...inspected, content: [{ type: "text", text: `${text}\nScene document (revision ${snapshot.card.scene.revision}):\n${JSON.stringify(snapshot.card.scene.document)}` }] };
  });
}
