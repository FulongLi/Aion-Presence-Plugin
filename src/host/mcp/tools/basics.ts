import { checkChart, planProgress } from "../../../core/chart";
import type { ServerContext } from "@modelcontextprotocol/server";
import { z } from "zod";
import { cleanCode, cleanText, LIMITS, type SymbolName } from "../../../core/presentation";
import { visualForms } from "../../../visual/forms";
import { clockText } from "../../../visual/validate";
import { glyphValue, showArtifactInput, showFormInput, showGlyphInput, showResultInput, showTextInput, svgSource } from "../../schemas";
import type { ToolContext } from "../context";
import { TOOL_DESCRIPTIONS } from "../descriptions";

/** Aion's own forms, the small glyphs, text, results and artifacts — and the way back to the body. */
/** How long a plan stands when nothing says otherwise: the work it describes is usually still going on. */
const PLAN_HOLD_SECONDS = 300;

export function registerBasicTools(t: ToolContext) {
  const { link, now, server, failure, run, present, media, mediaFailure } = t;
  const showForm = (ctx: ServerContext, args: z.infer<typeof showFormInput>) => {
    const match = visualForms.lookup(args.form);
    if (!match) return failure(`form-not-found: "${args.form}" is not one of Aion's visual forms yet. Use another tool (show_image for a picture), or just speak. Available: ${visualForms.ids().join(", ")}.`);
    // An unknown variant falls back to the default, like an image intent (SCF): only a well-formed but unknown name fails.
    const variant = (args.variant === undefined ? undefined : visualForms.variant(match.entry, args.variant)) ?? match.variant;
    const shown = visualForms.label(match.entry.id, variant);
    // v0.31: an experiment is held as long as it takes, and says what it shows.
    return present(ctx, { kind: "form", form: match.entry.id, ...(variant ? { variant } : {}), label: shown }, args.hold_seconds ?? match.entry.hold, { shown },
      { note: match.entry.note?.(variant) });
  };

  server.registerTool("show_form", {
    title: "Show a visual form",
    description: TOOL_DESCRIPTIONS.show_form(),
    inputSchema: showFormInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (args, ctx) => showForm(ctx, args));

  server.registerTool("show_glyph", {
    title: "Show a clock, number, symbol or emoji",
    description: TOOL_DESCRIPTIONS.show_glyph,
    inputSchema: showGlyphInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (args, ctx) => {
    const checked = glyphValue(args.kind, args.value);
    if ("problem" in checked) return failure(checked.problem);
    const value = checked.value;
    switch (args.kind) {
      case "clock": {
        const time = value ?? clockText(now());
        return present(ctx, { kind: "clock", time }, args.hold_seconds, { shown: value ? time : `${time} (local time, ${Intl.DateTimeFormat().resolvedOptions().timeZone})` });
      }
      case "number": return present(ctx, { kind: "number", value: value! }, args.hold_seconds);
      case "symbol": return present(ctx, { kind: "symbol", symbol: value as SymbolName }, args.hold_seconds);
      case "emoji": return present(ctx, { kind: "emoji", emoji: value! }, args.hold_seconds);
    }
  });

  server.registerTool("show_text", {
    title: "Show text",
    description: TOOL_DESCRIPTIONS.show_text,
    inputSchema: showTextInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (args, ctx) => {
    if (args.emphasis && !args.text.includes(args.emphasis)) return failure(`emphasis-not-in-text: "${args.emphasis}" must appear in the text exactly.`);
    return present(ctx, { kind: "text", text: args.text, ...(args.title ? { title: args.title } : {}), ...(args.emphasis ? { emphasis: args.emphasis } : {}) },
      args.hold_seconds, {}, { presentation: args.presentation });
  });

  server.registerTool("show_result", {
    title: "Show a result",
    description: "Present the outcome of a task concisely: a title, a one- or two-line summary, a status (success ✓, failure ✕, partial !, info) and up to 8 short detail lines — e.g. title \"Done\", summary \"48 / 48 tests passed\", details [\"8 files changed\", \"Build successful\"]. Use once when meaningful work finishes (tests, a build, a refactor). Never paste logs: the full detail stays in your reply.",
    inputSchema: showResultInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (args, ctx) => present(ctx, { kind: "result", title: args.title, summary: args.summary, status: args.status ?? "info", details: args.details ?? [], ...(args.tally ? { tally: args.tally } : {}) },
    args.hold_seconds, {}, { presentation: args.presentation }));

  server.registerTool("show_artifact", {
    title: "Show an artifact",
    description: `Show a concise artifact beside Aion: a code excerpt, short text, a list, a file-change summary, an SVG diagram (e.g. an architecture sketch), a local image, a plan (a task's steps and where each stands) or a chart. Use when seeing it helps more than describing it. Keep it short (≤ ${LIMITS.artifact} characters — an excerpt, not a whole file). Required fields by type: text/code/svg → content; list → items; changes → changes; image → source; plan → steps; chart → chart.`,
    inputSchema: showArtifactInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (args, ctx) => {
    const base = { kind: "artifact" as const, type: args.type, title: args.title };
    const routed = { presentation: args.presentation };
    switch (args.type) {
      case "text": {
        const content = cleanText(args.content, LIMITS.artifact);
        return content ? present(ctx, { ...base, content }, args.hold_seconds, {}, routed) : failure("content-required: a text artifact needs content (plain text).");
      }
      case "code": {
        const content = cleanCode(args.content, LIMITS.artifact);
        return content ? present(ctx, { ...base, content, ...(args.language ? { language: args.language.toLowerCase() } : {}) }, args.hold_seconds, {}, routed)
          : failure("content-required: a code artifact needs content.");
      }
      case "plan": {
        if (!args.steps) return failure("steps-required: a plan needs steps ([{ text, status }]).");
        const steps = args.steps.map(step => ({ text: step.text, status: step.status ?? "pending" as const }));
        // A plan stands while the work goes on (five minutes unless told otherwise); showing it again updates it in place.
        return present(ctx, { ...base, steps }, args.hold_seconds ?? PLAN_HOLD_SECONDS, { shown: planProgress(steps) }, routed);
      }
      case "chart": {
        if (!args.chart) return failure("chart-required: a chart needs chart ({ kind, labels, series }).");
        const checked = checkChart(args.chart);
        if (!checked.ok) return failure(`chart-invalid: ${checked.problem}. Fix it and try again; never invent numbers to fill a chart.`);
        return present(ctx, { ...base, chart: checked.chart }, args.hold_seconds, {}, routed);
      }
      case "list":
        return args.items ? present(ctx, { ...base, items: args.items }, args.hold_seconds, {}, routed) : failure("items-required: a list artifact needs items.");
      case "changes":
        return args.changes ? present(ctx, { ...base, changes: args.changes }, args.hold_seconds, {}, routed) : failure("changes-required: a changes artifact needs changes.");
      case "svg": {
        const svg = args.content === undefined ? null : svgSource(args.content);
        if (!svg) return failure("svg-invalid: content must be one <svg>…</svg> document.");
        const ref = await link.run(backend => backend.addMedia(Buffer.from(svg, "utf8"), "image/svg+xml"));
        return present(ctx, { ...base, media: ref }, args.hold_seconds, {}, routed);
      }
      case "image": {
        if (!args.source) return failure("source-required: an image artifact needs source (an absolute local path or a data:image URL).");
        try { return present(ctx, { ...base, media: await media(args.source) }, args.hold_seconds, {}, routed); } catch (error) { return mediaFailure(error); }
      }
    }
  });

  server.registerTool("clear_presentation", {
    title: "Return to the body",
    description: TOOL_DESCRIPTIONS.clear_presentation,
    inputSchema: z.object({}).strict(),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (_args, ctx) => run(ctx, backend => backend.apply({ type: "clear" }), () => "Cleared: back to the persistent body."));
}
