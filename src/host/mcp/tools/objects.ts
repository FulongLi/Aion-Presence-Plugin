import { LIMITS, type MediaRef, type ModelStateClips, type PresentationContent } from "../../../core/presentation";
import { PARTICLES_MIME } from "../../../visual/models/bundle";
import { creditLine } from "../../../visual/models/manifest";
import { SCENE_PRESETS, type ScenePreset } from "../../../visual/scene3d/presets";
import { checkScene } from "../../../visual/scene3d/validate";
import type { ClipState } from "../../../visual/models/states";
import { ModelLibrary, type ConvertedModel } from "../../models/library";
import { ModelService } from "../../models/service";
import { setSceneViewInput, showModelInput, showSceneInput } from "../../schemas";
import type { ToolContext } from "../context";
import { TOOL_DESCRIPTIONS } from "../descriptions";

/** Genuine 3D on the body: scenes of primitives, the view onto them, and the model library (v0.9). */
export function registerObjectTools(t: ToolContext) {
  const { options, link, server, modeFor, summarize, result, failure, run, present, hand } = t;
  server.registerTool("show_scene", {
    title: "Show a 3D object",
    description: TOOL_DESCRIPTIONS.show_scene,
    inputSchema: showSceneInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (args, ctx) => {
    if ((args.preset === undefined) === (args.scene === undefined)) return failure("invalid-arguments: give exactly one of preset or scene.");
    const check = checkScene(args.preset ? SCENE_PRESETS[args.preset as ScenePreset] : args.scene);
    if (!check.ok) return failure(`scene-invalid: ${check.problem}. Fix it and try again, or describe it in words.`);
    return present(ctx, { kind: "scene", scene: check.scene, label: check.scene.title, ...(args.preset ? { preset: args.preset } : {}) }, args.hold_seconds,
      { shown: check.scene.title });
  });

  server.registerTool("set_scene_view", {
    title: "Turn the 3D object",
    description: TOOL_DESCRIPTIONS.set_scene_view,
    inputSchema: setSceneViewInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args, ctx) => {
    const before = await link.run(backend => backend.state());
    if (before.presentation?.kind !== "scene" && before.presentation?.kind !== "model") return failure("no-scene: no 3D object is on show. Use show_scene or show_model first.");
    return run(ctx, backend => backend.apply({ type: "view", ...args }), () => "View changed. Do not narrate it.");
  });

  // v0.9: the model library — one tool for every model (see src/host/models).
  const models = options.models ?? new ModelService(new ModelLibrary({ assetsDir: options.assetsDir, home: link.home, shared: options.sharedModels ?? null }));
  // v0.9.2: import what is new in the user's models folder now, so the first show_model does not wait for it.
  if (!options.models && options.sharedModels) setTimeout(() => { models.library.registry().catch(() => { /* reported by find */ }); }, 1500).unref();
  let modelMedia: { key: string; ref: MediaRef } | null = null;
  server.registerTool("show_model", {
    title: "Show a 3D model",
    description: TOOL_DESCRIPTIONS.show_model,
    inputSchema: showModelInput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args, ctx) => {
    const before = await link.run(backend => backend.state());
    const p = before.presentation;
    const current = p?.kind === "model" ? { model: p.model, colors: p.colors, media: p.media, ...(p.animation ? { animation: p.animation } : {}), ...(p.playing ? { playing: true } : {}) } : null;
    const outcome = await models.handle(args, current);
    if (outcome.kind === "error") return failure(outcome.message);
    if (outcome.kind === "text") return result(summarize(before, modeFor(ctx), outcome.message));
    const { converted } = outcome;
    // The same particles again (only colours or playback changed): the same media, so the body changes them in place.
    const ref = modelMedia && modelMedia.key === converted.key && current?.media.id === modelMedia.ref.id ? modelMedia.ref : await hand(converted.bundle, PARTICLES_MIME);
    modelMedia = { key: converted.key, ref };
    const manifest = converted.manifest;
    // v0.20: a clip for each of Aion's states — one bundle a clip (the same clip for two states is handed over once).
    let states: ModelStateClips | undefined;
    if (outcome.states) {
      states = {};
      const handed = new Map<string, MediaRef>([[converted.key, ref]]);
      for (const [state, clip] of Object.entries(outcome.states) as [ClipState, ConvertedModel][]) {
        if (!handed.has(clip.key)) handed.set(clip.key, await hand(clip.bundle, PARTICLES_MIME));
        states[state] = { media: handed.get(clip.key)!, animation: (clip.animation?.name ?? state).slice(0, 60) };
      }
    }
    const content: PresentationContent = {
      kind: "model", media: ref, model: manifest.id, label: manifest.name.slice(0, LIMITS.title), colors: outcome.colors, credit: creditLine(manifest).slice(0, 240),
      ...(outcome.life ? { animation: "alive", life: true } : states ? { animation: "auto" } : converted.animation ? { animation: converted.animation.name.slice(0, 60) } : {}),
      ...(states ? { states } : {}), ...(outcome.playing ? { playing: true } : {}),
    };
    return run(ctx, backend => backend.apply({ type: "present", content }),
      () => `${outcome.message} Answer in your own voice, in the first person (you have become it); do not narrate this tool call.`, { shown: manifest.name });
  });
}
