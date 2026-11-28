import { errorCode } from "../../../visual/errors";
import { fitForIntent, portraitStyleFor } from "../../../visual/types";
import { showImageInput, showPortraitInput } from "../../schemas";
import { resolveFailure, type ToolContext } from "../context";
import { TOOL_DESCRIPTIONS } from "../descriptions";

/** Pictures and portraits: looked up on public sources by the Visual Resolver, or a file on this machine. */
export function registerPictureTools(t: ToolContext) {
  const { resolver, server, failure, present, hand, credit, label, presentLocal } = t;
  server.registerTool("show_image", {
    title: "Show an image",
    description: TOOL_DESCRIPTIONS.show_image,
    inputSchema: showImageInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, async (args, ctx) => {
    if ((args.query === undefined) === (args.source === undefined)) {
      return failure("invalid-arguments: give exactly one of query (something to look up, e.g. \"Eiffel Tower\") or source (an image file on this machine).");
    }
    if (args.source !== undefined) {
      // A local picture is a portrait only when the request says so (intent portrait or celebrity); then it is
      // composed exactly as a looked-up one (heritage unless classic was asked for). Anything else stays an object.
      const fit = fitForIntent(args.intent ?? "general");
      return presentLocal(ctx, args.source, fit, portraitStyleFor(fit, args.style), args.alt, args, { presentation: args.presentation, detail: args.detail });
    }
    try {
      const found = await resolver.image(args.query!, args.intent ?? "general");
      const ref = await hand(found.bytes, found.mime);
      const alt = args.alt ?? label(found.label);
      const by = credit(found.source);
      // A person's picture is a heritage portrait unless classic was asked for; nothing else is ever framed as one.
      const style = portraitStyleFor(found.fit, args.style);
      return present(ctx, {
        kind: "image", media: ref, ...(args.mode ? { mode: args.mode } : {}), fit: found.fit, origin: "lookup", ...(style ? { style } : {}),
        ...(found.width && found.height ? { width: found.width, height: found.height } : {}), ...(alt ? { alt } : {}), ...(by ? { credit: by } : {}),
      }, args.hold_seconds, { shown: found.label, source: found.source }, { presentation: args.presentation, detail: args.detail });
    } catch (error) { return failure(resolveFailure(errorCode(error), args.query!)); }
  });

  server.registerTool("show_portrait", {
    title: "Show a portrait",
    description: TOOL_DESCRIPTIONS.show_portrait,
    inputSchema: showPortraitInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, async (args, ctx) => {
    if (args.person === undefined && args.source === undefined) return failure("invalid-arguments: give person (a name to look up) or source (a portrait photograph on this machine).");
    // A photograph on this machine: no lookup, the same composition as a looked-up portrait.
    if (args.source !== undefined) return presentLocal(ctx, args.source, "portrait", portraitStyleFor("portrait", args.style), args.alt ?? args.person, args, { presentation: args.presentation });
    const person = args.person!;
    try {
      const found = await resolver.portrait(person);
      const ref = await hand(found.bytes, found.mime);
      const by = credit(found.source);
      return present(ctx, {
        kind: "image", media: ref, fit: "portrait", origin: "lookup", alt: label(found.label) ?? person, style: portraitStyleFor("portrait", args.style),
        ...(found.width && found.height ? { width: found.width, height: found.height } : {}), ...(by ? { credit: by } : {}),
      }, args.hold_seconds, { shown: found.label, source: found.source }, { presentation: args.presentation });
    } catch (error) { return failure(resolveFailure(errorCode(error), person)); }
  });
}
