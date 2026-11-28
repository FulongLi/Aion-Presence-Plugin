import { compiledFor, controlAnimation, controlModelClip, sequenceFor, speedRate } from "../../../animation/control";
import { DEMO_SEQUENCES } from "../../../animation/scene/demos";
import { type AnimationSpec, validateSequence } from "../../../animation/scene/sequence";
import { strokeCatalogText } from "../../../animation/stroke/registry";
import type { StrokeSequence } from "../../../animation/stroke/types";
import { phaseAt } from "../../../animation/timeline";
import { LIMITS, type PresentationContent } from "../../../core/presentation";
import type { HubSnapshot } from "../../hub/protocol";
import { controlAnimationInput, playAnimationInput, showStrokeAnimationInput } from "../../schemas";
import { type ChinesePack, chinesePack } from "../../writing/chinesePack";
import { resolveWriting, type WritingFacts } from "../../writing/resolve";
import { routeWords, type ToolContext } from "../context";
import { TOOL_DESCRIPTIONS } from "../descriptions";
import type { PresenceOutput } from "../output";

/** Stroke animation, the figure's action sequences and the control of any animation (v0.4.3). */
export function registerAnimationTools(t: ToolContext) {
  const { link, env, server, modeFor, summarize, result, failure, run } = t;
  const phase = (snapshot: HubSnapshot) => snapshot.animation ? phaseAt(snapshot.animation.playback, Date.now()) : "finished";
  const strokeName = (stroke: StrokeSequence["strokes"][number]) => stroke.name ? `${stroke.name.zh ? `${stroke.name.zh} ` : ""}(${stroke.name.en})` : undefined;
  /** The writing for Codex: per symbol, every stroke in order (where the pen goes) and, for Chinese, the dictionary's facts. */
  const writingOutput = (sequence: StrokeSequence, snapshot: HubSnapshot, facts: WritingFacts[] = [], notes: string[] = [], stroke?: number): NonNullable<PresenceOutput["writing"]> => {
    const at = stroke ? sequence.strokes[stroke - 1] : undefined;
    return {
      text: sequence.symbol, title: sequence.title, system: sequence.writingSystem, convention: sequence.convention,
      ...(sequence.note ? { note: sequence.note } : {}), ...(notes.length ? { notes } : {}),
      symbols: sequence.items.map((item, i) => {
        const strokes = sequence.strokes.slice(item.first, item.first + item.count);
        const fact = facts.find(f => f.symbol === item.symbol) ?? facts[i];
        const names = strokes.map(strokeName);
        return {
          symbol: item.symbol, strokes: strokes.map(s => s.direction), ...(names.some(Boolean) ? { names: names.map(name => name ?? "") } : {}),
          ...(fact?.form ? { form: fact.form } : {}), ...(fact?.pinyin ? { pinyin: fact.pinyin } : {}), ...(fact?.definition ? { definition: fact.definition } : {}),
          ...(fact?.radical ? { radical: fact.radical } : {}), ...(fact?.radicalStrokes ? { radical_strokes: fact.radicalStrokes } : {}),
          ...(fact?.decomposition ? { decomposition: fact.decomposition } : {}), ...(fact?.etymology ? { etymology: fact.etymology } : {}),
          ...(fact?.traditional ? { traditional: fact.traditional } : {}), ...(fact?.simplified ? { simplified: fact.simplified } : {}),
          ...(fact?.convertedFrom ? { converted_from: fact.convertedFrom } : {}),
        };
      }),
      ...(at ? { stroke: { symbol: at.item + 1, n: at.local, direction: at.direction } } : {}),
      playback: phase(snapshot), speed: snapshot.animation?.playback.rate ?? 1,
    };
  };
  const pack = (): ChinesePack | null => chinesePack(env);
  /** Facts for a writing already on show (re-read from the pack; cheap and cached). */
  const factsFor = (sequence: StrokeSequence): WritingFacts[] => {
    if (sequence.writingSystem !== "chinese") return [];
    const again = resolveWriting({ text: sequence.symbol, system: "chinese" }, pack());
    return again.ok ? again.facts : [];
  };
  const animationOutput = (spec: AnimationSpec, snapshot: HubSnapshot): NonNullable<PresenceOutput["animation"]> => ({
    title: spec.title, seconds: Math.round(compiledFor(spec).duration * 10) / 10, actions: spec.actions.map(action => action.do),
    playback: phase(snapshot), speed: snapshot.animation?.playback.rate ?? 1,
  });

  server.registerTool("show_stroke_animation", {
    title: "Show how to write it",
    description: TOOL_DESCRIPTIONS.show_stroke_animation(),
    inputSchema: showStrokeAnimationInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args, ctx) => {
    const text = args.text ?? args.symbol;
    if (!text) return failure("invalid-arguments: give text (the character, word, letter or symbol to write).");
    const found = resolveWriting({ text, system: args.system, form: args.form }, pack());
    if (!found.ok) {
      const how = found.code === "character-not-in-pack" || found.code === "stroke-data-unavailable"
        ? ` Aion never guesses a stroke order. It has ${pack()?.size ?? 0} Chinese characters (simplified and traditional), letters A–Z and a–z, digits and these symbols — ${strokeCatalogText()}.`
        : "";
      return failure(`${found.code}: ${found.problem}.${how} Explain it in words, or offer something Aion can write.`);
    }
    const { source, sequence } = found;
    const highlight = args.highlight === "radical" && sequence.items.some(item => item.radical?.length) ? "radical" as const : undefined;
    const content: PresentationContent = {
      kind: "writing", stroke: sequence.id, label: `${sequence.symbol} · ${sequence.title}`.slice(0, LIMITS.title), source,
      ...(highlight ? { highlight } : {}), ...(args.practice ? { practice: true } : {}),
    };
    const preference = args.practice && (args.presentation === undefined || args.presentation === "auto") ? "card" as const : args.presentation;
    const snapshot = await link.run(backend => backend.apply({ type: "present", content, hold: args.hold_seconds ?? 0, presentation: preference, rate: speedRate(args.speed) }));
    const count = sequence.items.length;
    const notes = [...found.notes, ...(args.highlight === "radical" && !highlight ? ["The data marks no radical strokes for this character."] : [])];
    const message = `Writing ${sequence.symbol} (${count > 1 ? `${count} symbols, ` : ""}${sequence.strokes.length} stroke${sequence.strokes.length > 1 ? "s" : ""}); convention: ${sequence.convention}`
      + `${snapshot.presentation ? ` — ${routeWords(snapshot.presentation)}` : ""}. It forms complete first, then writes each stroke in order${count > 1 ? ", one symbol after another" : ""}. `
      + `${args.practice ? "The reference card is set for tracing: invite the user to write it there. " : ""}Explain one stroke or a small group at a time from writing.symbols, calmly, and let the animation finish; do not narrate this tool call.`;
    return result({ ...summarize(snapshot, modeFor(ctx), message), shown: `${sequence.symbol} (${sequence.title})`, writing: writingOutput(sequence, snapshot, found.facts, notes) });
  });

  server.registerTool("play_animation", {
    title: "Play an animation",
    description: TOOL_DESCRIPTIONS.play_animation,
    inputSchema: playAnimationInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args, ctx) => {
    if ((args.demo === undefined) === (args.sequence === undefined)) return failure("invalid-arguments: give exactly one of demo or sequence.");
    // Plain data, checked again strictly (bounds, references, the compiled length): nothing is ever executed.
    const spec = JSON.parse(JSON.stringify(args.demo ? DEMO_SEQUENCES[args.demo] : args.sequence)) as unknown;
    const check = validateSequence(spec);
    if (!check.ok) return failure(`animation-invalid: ${check.problem}. Fix it and try again, or describe it in words.`);
    const content: PresentationContent = { kind: "animation", sequence: check.spec, label: check.spec.title, ...(args.demo ? { demo: args.demo } : {}) };
    const snapshot = await link.run(backend => backend.apply({ type: "present", content, hold: args.hold_seconds, rate: speedRate(args.speed) }));
    const output = animationOutput(check.spec, snapshot);
    const message = `Playing "${check.spec.title}" (${output.seconds} s, the body becomes the figure for it and returns). Say one short sentence about it `
      + "if anything; do not narrate each movement or this tool call.";
    return result({ ...summarize(snapshot, modeFor(ctx), message), shown: check.spec.title, animation: output });
  });

  server.registerTool("control_animation", {
    title: "Control the animation",
    description: TOOL_DESCRIPTIONS.control_animation,
    inputSchema: controlAnimationInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args, ctx) => {
    const before = await link.run(backend => backend.state());
    const shown = before.presentation;
    // v0.9.1: a model's own clip (show_model animation) takes the same commands.
    if (shown?.kind === "model") {
      if (!shown.animation) return failure("no-animation: this model has no clip playing. show_model with animation plays one of its own clips (the result lists them).");
      const next = controlModelClip({ playing: shown.playing === true, speed: shown.speed ?? 1 }, { action: args.action, ...(args.speed ? { speed: args.speed } : {}) });
      if (!next.ok) return failure(`animation-control: ${next.problem}.`);
      const { id: _id, at: _at, hold: _hold, route: _route, reason: _reason, bodyHold: _bodyHold, cardHold: _cardHold, ...content } = shown;
      const updated: PresentationContent = { ...content, playing: next.playing, speed: next.speed, ...(next.restart ? { restart: (shown.restart ?? 0) + 1 } : {}) };
      return run(ctx, backend => backend.apply({ type: "present", content: updated }),
        () => `${shown.label}: "${shown.animation}" ${next.playing ? `playing at ${next.speed}× speed` : "paused"}. Do not narrate it.`);
    }
    if (!shown || (shown.kind !== "writing" && shown.kind !== "animation") || before.animation?.presentation !== shown.id) {
      return failure("no-animation: nothing is being written or animated now. Use show_stroke_animation or play_animation first.");
    }
    const command = {
      action: args.action, ...(args.stroke !== undefined ? { stroke: args.stroke } : {}), ...(args.character !== undefined ? { character: args.character } : {}),
      ...(args.speed ? { speed: args.speed } : {}),
    };
    // The same pure rules the hub applies, so a command that cannot apply is explained instead of silently ignored.
    const check = args.action === "stop" ? null : controlAnimation(shown, before.animation.playback, command, Date.now());
    if (check && !check.ok) return failure(`animation-control: ${check.problem}.`);
    const snapshot = await link.run(backend => backend.apply({ type: "animation", ...command }));
    if (args.action === "stop") return result(summarize(snapshot, modeFor(ctx), "Stopped: back to the persistent body."));
    const stroke = check?.ok ? check.stroke : undefined;
    if (shown.kind === "writing") {
      const sequence = sequenceFor(shown)!;
      const at = stroke ? sequence.strokes[stroke - 1] : undefined;
      const item = at ? sequence.items[at.item] : undefined;
      const whole = args.action === "repeat" && args.character !== undefined && args.stroke === undefined && sequence.items.length > 1;
      const message = whole && item ? `Writing ${item.symbol} again (symbol ${at!.item + 1} of ${sequence.items.length}, ${item.count} strokes). Let it finish.`
        : at && item ? `Writing stroke ${at.local} of ${item.count}${sequence.items.length > 1 ? ` of ${item.symbol}` : ""}${strokeName(at) ? `, ${strokeName(at)}` : ""}: ${at.direction}. Explain just this stroke, then wait.`
          : `Writing ${sequence.symbol}: ${args.action}${args.speed ? ` (${args.speed})` : ""}. Do not narrate this tool call.`;
      return result({ ...summarize(snapshot, modeFor(ctx), message), writing: writingOutput(sequence, snapshot, factsFor(sequence), [], stroke) });
    }
    return result({ ...summarize(snapshot, modeFor(ctx), `Animation: ${args.action}${args.speed ? ` (${args.speed})` : ""}. Do not narrate this tool call.`), animation: animationOutput(shown.sequence, snapshot) });
  });
}
