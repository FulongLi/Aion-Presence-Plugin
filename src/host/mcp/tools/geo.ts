import type { CallToolResult, ServerContext } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { newInstanceId } from "../../../cards/protocol";
import { cardRegistry } from "../../../core/cards";
import { accentColor, parseColor } from "../../../core/colors";
import { type GeoMarker, LIMITS, MARKER_LIMITS, markerWords, type PresentationContent } from "../../../core/presentation";
import type { PresentationPreference } from "../../../core/presentationRouter";
import { errorCode, errorDetail } from "../../../visual/errors";
import { decodeMap } from "../../../visual/geo/map";
import { type Frame, project as projectGeo } from "../../../visual/geo/projection";
import { formatDistance, formatDuration, type GeoRoute, routeBox, type RoutePlace, type TravelMode } from "../../../visual/geo/route";
import { decodeHeightField } from "../../../visual/heightfield";
import type { TerrainStyle } from "../../../visual/types";
import { type GeoRegion, inside, regionFrame } from "../../geo/region";
import type { HubSnapshot } from "../../hub/protocol";
import { planRoute } from "../../route/planner";
import { routingProvider } from "../../route/providers";
import { type markerInput, markMapInput, planRouteInput, showMapInput, showTerrainInput } from "../../schemas";
import { resolveFailure, terrainCause, type ToolContext } from "../context";
import { TOOL_DESCRIPTIONS } from "../descriptions";
import type { CardTools } from "./cards";

/** Geography: maps, terrain, the places marked on them, and routes (v0.6). */
export function registerGeoTools(t: ToolContext, cards: CardTools) {
  const { options, link, env, resolver, server, modeFor, summarize, result, failure, run, present, hand, credit, label, appearance, colorFailure } = t;
  const { cardSummary, watched, waitForCard } = cards;
  /** The last geographic presentation this server showed: "Add New York" brings it back if it has gone. */
  let lastGeo: { kind: "map" | "terrain"; region: string; style: TerrainStyle; markers: GeoMarker[] } | null = null;
  type MarkerArg = z.infer<typeof markerInput>;
  const slug = (text: string) => text.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || `p${Math.random().toString(36).slice(2, 8)}`;
  const sameMarker = (marker: GeoMarker, name: string) => {
    const key = name.trim().toLowerCase();
    return marker.label.toLowerCase() === key || marker.id === slug(name);
  };
  /** Finds each place near the region and gives it its colour (the accent unless asked). Throws a failure result. */
  const placeMarkers = async (list: readonly MarkerArg[], near: { region?: GeoRegion; frame?: Frame }): Promise<GeoMarker[] | CallToolResult> => {
    const accent = (await appearance()).accent.hex;
    const out: GeoMarker[] = [];
    for (const item of list) {
      let color = accentColor(accent);
      if (item.color) { const parsed = parseColor(item.color); if (!parsed) return colorFailure(item.color); color = accentColor(parsed.hex); }
      try {
        const found = await resolver.place(item.place, near);
        const label = (item.label ?? item.place).slice(0, MARKER_LIMITS.label);
        out.push({ id: slug(label), label, lat: Math.round(found.lat * 1e5) / 1e5, lon: Math.round(found.lon * 1e5) / 1e5, color, ...(item.highlight ? { highlight: true } : {}) });
      } catch (error) { return failure(resolveFailure(errorCode(error), item.place)); }
    }
    return out;
  };
  const coordinate = (marker: GeoMarker) => `${Math.abs(marker.lat).toFixed(2)}° ${marker.lat >= 0 ? "N" : "S"}, ${Math.abs(marker.lon).toFixed(2)}° ${marker.lon >= 0 ? "E" : "W"}`;
  const markerOutput = (markers: readonly GeoMarker[]) => markers.map(({ label, lat, lon, color }) => ({ label, lat, lon, color }));
  const markerShown = (markers: readonly GeoMarker[]) => markers.map(marker => `${marker.label} (${coordinate(marker)})`).join("; ");
  const merge = (existing: GeoMarker[], added: GeoMarker[]) => {
    const out = [...existing];
    for (const marker of added) {
      const at = out.findIndex(other => other.id === marker.id);
      if (at >= 0) out[at] = marker; else out.push(marker);
    }
    return out.slice(-MARKER_LIMITS.markers);
  };

  const presentMap = async (ctx: ServerContext, region: string, markers: GeoMarker[], hold?: number, preference?: PresentationPreference) => {
    const found = await resolver.map(region, markers.map(marker => [marker.lon, marker.lat]));
    // A place that is a point (a city, a mountain) marks itself when nothing else is marked.
    if (!markers.length && found.region.point) {
      const [lon, lat] = found.region.point;
      markers = [{ id: slug(found.region.label), label: found.region.label.slice(0, MARKER_LIMITS.label), lat, lon, color: accentColor((await appearance()).accent.hex), highlight: true }];
    }
    const ref = await hand(found.bytes, found.mime);
    lastGeo = { kind: "map", region, style: "terrain", markers };
    // Natural Earth names are clean English; a place found on OpenStreetMap is called what the user called it.
    const name = (found.region.provider === "natural-earth" ? label(found.region.label) : label(region)) ?? region;
    return present(ctx, { kind: "map", media: ref, label: name, region, markers, credit: found.source.provider }, hold,
      { shown: `${name}${markers.length ? ` — ${markerShown(markers)}` : ""}`, source: found.source, markers: markerOutput(markers) }, { presentation: preference });
  };

  const presentTerrain = async (ctx: ServerContext, region: string, style: TerrainStyle, markers: GeoMarker[], hold?: number, preference?: PresentationPreference) => {
    const found = await resolver.terrain(region, style, undefined, markers.map(marker => [marker.lon, marker.lat]));
    const ref = await hand(found.bytes, found.mime);
    const { elevation } = found.field;
    const by = credit(found.source);
    lastGeo = { kind: "terrain", region, style, markers };
    return present(ctx, {
      kind: "terrain", media: ref, style, label: (found.source.provider.includes("natural-earth") ? label(found.label) : label(region)) ?? region, region,
      ...(markers.length ? { markers } : {}), ...(elevation ? { elevation: { min: elevation.min, max: elevation.max } } : {}), ...(by ? { credit: by } : {}),
    }, hold, {
      shown: `${found.label}${elevation ? ` (elevation ${elevation.min}–${elevation.max} m)` : ""}${markers.length ? ` — ${markerShown(markers)}` : ""}`,
      source: found.source, ...(markers.length ? { markers: markerOutput(markers) } : {}),
    }, { presentation: preference });
  };

  server.registerTool("show_terrain", {
    title: "Show terrain",
    description: TOOL_DESCRIPTIONS.show_terrain,
    inputSchema: showTerrainInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, async (args, ctx) => {
    try {
      let markers: GeoMarker[] = [];
      if (args.markers?.length) {
        const region = await resolver.region(args.region);
        const placed = await placeMarkers(args.markers, { region, frame: regionFrame(region) });
        if (!Array.isArray(placed)) return placed;
        markers = placed;
      }
      return await presentTerrain(ctx, args.region, args.style ?? "terrain", markers, args.hold_seconds, args.presentation);
    } catch (error) { return failure(resolveFailure(errorCode(error), args.region, errorDetail(error))); }
  });

  server.registerTool("show_map", {
    title: "Show a map",
    description: TOOL_DESCRIPTIONS.show_map,
    inputSchema: showMapInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, async (args, ctx) => {
    try {
      let markers: GeoMarker[] = [];
      if (args.markers?.length) {
        const region = await resolver.region(args.region);
        const placed = await placeMarkers(args.markers, { region, frame: regionFrame(region) });
        if (!Array.isArray(placed)) return placed;
        markers = placed;
      }
      return await presentMap(ctx, args.region, markers, args.hold_seconds, args.presentation);
    } catch (error) { return failure(resolveFailure(errorCode(error), args.region)); }
  });

  /** The map or terrain on show, with its frame (read back from its own media, whichever process showed it). */
  const currentGeo = async () => {
    const snapshot = await link.run(backend => backend.state());
    const presentation = snapshot.presentation;
    // v0.6: a route's terrain counts as the terrain on show (markers go on it, the route stays).
    if (presentation?.kind === "interactive" && presentation.terrain) {
      const terrain = presentation.terrain;
      const item = await link.run(backend => backend.media(terrain.media.id));
      if (!item) return null;
      try {
        return { presentation: { kind: "terrain" as const }, routed: true, frame: decodeHeightField(new Uint8Array(item.data)).geo, region: terrain.region ?? terrain.label, markers: terrain.markers ?? [], style: terrain.style };
      } catch { return null; }
    }
    if (presentation?.kind !== "map" && presentation?.kind !== "terrain") return null;
    const item = await link.run(backend => backend.media(presentation.media.id));
    if (!item) return null;
    try {
      const bytes = new Uint8Array(item.data);
      const frame = presentation.kind === "map" ? decodeMap(bytes).frame : decodeHeightField(bytes).geo;
      const region = presentation.kind === "map" ? presentation.region : presentation.region ?? presentation.label;
      return { presentation, routed: false, frame, region, markers: presentation.markers ?? [], style: presentation.kind === "terrain" ? presentation.style : "terrain" as TerrainStyle };
    } catch { return null; }
  };

  server.registerTool("mark_map", {
    title: "Mark places on the map",
    description: TOOL_DESCRIPTIONS.mark_map,
    inputSchema: markMapInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, async (args, ctx) => {
    if (!args.add && !args.change && !args.remove && !args.clear) return failure("invalid-arguments: give add, change, remove or clear.");
    const current = await currentGeo();
    const base = current ?? (lastGeo ? { presentation: null, frame: undefined, region: lastGeo.region, markers: lastGeo.markers, style: lastGeo.style } : null);
    if (!base) return failure("no-map: no map or terrain is on show. Use show_map (or show_terrain) with the region, and markers.");
    const kind = current?.presentation.kind ?? lastGeo!.kind;
    try {
      const region = await resolver.region(base.region);
      let markers = args.clear ? [] : [...base.markers];
      const missing: string[] = [];
      for (const name of args.remove ?? []) {
        const before = markers.length;
        markers = markers.filter(marker => !sameMarker(marker, name));
        if (markers.length === before) missing.push(name);
      }
      for (const change of args.change ?? []) {
        const at = markers.findIndex(marker => sameMarker(marker, change.place));
        if (at < 0) { missing.push(change.place); continue; }
        let color = markers[at].color;
        if (change.color) { const parsed = parseColor(change.color); if (!parsed) return colorFailure(change.color); color = accentColor(parsed.hex); }
        markers[at] = { ...markers[at], color, ...(change.label ? { label: change.label } : {}), ...(change.highlight !== undefined ? { highlight: change.highlight } : {}) };
      }
      if (args.add?.length) {
        const placed = await placeMarkers(args.add, { region, frame: base.frame ?? regionFrame(region) });
        if (!Array.isArray(placed)) return placed;
        markers = merge(markers, placed);
      }
      const note = missing.length ? ` No marker called ${missing.map(name => `"${name}"`).join(", ")} was on the map.` : "";
      // Everything fits the view on show: only the markers change. Otherwise the map comes (back) with them in view.
      // v0.6: on a route's terrain the markers always change in place (a place beyond it is simply not in view).
      const outside = current?.frame ? markers.filter(marker => !inside(current.frame!, [marker.lon, marker.lat])) : [];
      if (current?.routed && current.frame) {
        lastGeo = { kind: "terrain", region: base.region, style: base.style, markers };
        return run(ctx, backend => backend.apply({ type: "markers", markers }),
          () => `Markers: ${markers.length ? markerShown(markers) : "none"}.${note}${outside.length ? ` ${outside.map(m => m.label).join(", ")} is beyond the terrain on show.` : ""} The route stays. Answer in your own voice; do not narrate this tool call.`,
          { markers: markerOutput(markers), ...(markers.length ? { shown: markerWords(markers) } : {}) });
      }
      if (current?.frame && !outside.length) {
        lastGeo = { kind, region: base.region, style: base.style, markers };
        return run(ctx, backend => backend.apply({ type: "markers", markers }),
          () => `Markers: ${markers.length ? markerShown(markers) : "none"}.${note} Answer in your own voice; do not narrate this tool call.`,
          { markers: markerOutput(markers), ...(markers.length ? { shown: markerWords(markers) } : {}) });
      }
      const shown = kind === "map" ? await presentMap(ctx, base.region, markers) : await presentTerrain(ctx, base.region, base.style, markers);
      if (note && !shown.isError) (shown.content[0] as { text: string }).text += note;
      return shown;
    } catch (error) { return failure(resolveFailure(errorCode(error), base.region, errorDetail(error))); }
  });

  // ── v0.6: routes (plan_route → the Route Planner → one GeoRoute → the particle terrain and the Route Explorer card) ──

  const routing = options.routing ? { provider: options.routing } : routingProvider(env);
  /** The route this server last planned: "Reverse it" still works after its card was closed. */
  let lastRoute: { route: GeoRoute; region?: string } | null = null;
  const MODE_WORDS: Record<TravelMode, string> = { walking: "on foot", cycling: "by bicycle", hiking: "hiking" };
  const routeFailure = (code: string, detail: string | undefined, request: { from: string; to: string; mode: TravelMode }) => {
    const pair = `${request.from} and ${request.to}`, by = MODE_WORDS[request.mode], keep = " Nothing was drawn; what Aion shows is unchanged.";
    switch (code) {
      case "route-not-found": return failure(`route-not-found: ${routing.provider.label} found no route ${by} between ${pair} on OpenStreetMap's paths.${keep} Say so; another mode or nearby places may work.`);
      case "route-point-unroutable": return failure(`route-point-unroutable: ${detail ?? "a place"} is too far from any path usable ${by}, or outside the routing data.${keep} Say so plainly.`);
      case "route-too-long": return failure(`route-too-long: ${routing.provider.label} plans routes ${by} of at most ${Math.round(routing.provider.maxMeters[request.mode] / 1000)} km${detail ? ` (the places are ${detail} apart in a straight line)` : ""}.${keep} Offer a shorter leg or another mode.`);
      case "route-same-place": return failure(`route-same-place: the start and the destination are the same place.${keep}`);
      case "route-rate-limited": return failure(`route-rate-limited: the routing service asked Aion to slow down.${keep} Try again in a minute.`);
      case "route-invalid": return failure(`route-invalid: the routing service's answer was not a usable route${detail ? ` (${detail})` : ""}.${keep} Never describe a route anyway.`);
      case "place-not-found": return failure(`place-not-found: no place called "${detail}" was found. Ask which one is meant (add the town or country).`);
      case "place-unavailable": return failure(`place-unavailable: the place finder could not be reached to find "${detail}".${keep}`);
      default: return failure(`route-unavailable: the routing service could not be reached${detail ? ` (${terrainCause(detail) ?? detail})` : ""}.${keep} Describe the way in words only if you know it, and say it is not a planned route.`);
    }
  };
  /** The geography on show that a route can be drawn on: a terrain, a route's terrain, or (for finding places) a map. */
  const routeGeography = (snapshot: HubSnapshot) => {
    const p = snapshot.presentation;
    if (p?.kind === "terrain") return { terrain: { media: p.media, style: p.style, label: p.label, ...(p.region ? { region: p.region } : {}), ...(p.elevation ? { elevation: p.elevation } : {}), ...(p.credit ? { credit: p.credit } : {}), ...(p.markers?.length ? { markers: p.markers } : {}) }, region: p.region ?? p.label };
    if (p?.kind === "interactive" && p.terrain) return { terrain: p.terrain, region: p.terrain.region };
    if (p?.kind === "map") return { terrain: undefined, region: p.region };
    return { terrain: undefined, region: undefined };
  };
  /** Whether a route sits well inside a terrain's frame: all of it in view, and big enough there to be seen. */
  const routeFits = (frame: Frame, route: GeoRoute) => {
    if (!route.coordinates.every(c => inside(frame, c, 0.02))) return false;
    const xy = route.coordinates.map(([lon, lat]) => projectGeo(lon, lat, frame.projection)).filter((p): p is [number, number] => !!p);
    const xs = xy.map(p => p[0]), ys = xy.map(p => p[1]);
    const share = Math.max((Math.max(...xs) - Math.min(...xs)) / (frame.x1 - frame.x0), (Math.max(...ys) - Math.min(...ys)) / (frame.y1 - frame.y0));
    return share >= 0.06;
  };
  /** A box around the route with room around it (degrees), so its surroundings form as terrain. */
  const routeArea = (route: GeoRoute): [number, number, number, number] => {
    const [west, south, east, north] = routeBox(route.coordinates);
    const k = Math.cos((south + north) / 2 * Math.PI / 180);
    let w = (east - west) * k, h = north - south;
    const side = Math.max(w, h, 0.03) * 1.5;
    w = Math.max(w * 1.5, side * 0.7); h = Math.max(h * 1.5, side * 0.7);
    const cx = (west + east) / 2, cy = (south + north) / 2;
    return [cx - w / k / 2, Math.max(-85, cy - h / 2), cx + w / k / 2, Math.min(85, cy + h / 2)];
  };
  const journey = (route: GeoRoute, revision: number) => ({
    from: route.origin.name, to: route.destination.name, ...(route.waypoints.length ? { via: route.waypoints.map(w => w.name) } : {}), mode: route.travelMode,
    distance_km: Math.round(route.distanceMeters / 100) / 10, duration: formatDuration(route.estimatedDurationSeconds), duration_min: Math.round(route.estimatedDurationSeconds / 60),
    ...(route.totalAscentMeters !== null ? { ascent_m: route.totalAscentMeters, descent_m: route.totalDescentMeters, lowest_m: route.minimumElevationMeters, highest_m: route.maximumElevationMeters } : { elevation: "unavailable" }),
    ...(route.highest ? { highest: { m: route.highest.elevationMeters, km: Math.round(route.highest.distanceMeters / 100) / 10, lat: route.highest.lat, lon: route.highest.lon } } : {}),
    places: [route.origin, ...route.waypoints, route.destination].map(p => ({ name: p.name, lat: p.lat, lon: p.lon })),
    source: `${route.source.routing}; elevation ${route.source.elevation}`, revision,
    ...(route.warnings.length ? { warnings: route.warnings } : {}),
  });
  const routeWordsFor = (route: GeoRoute) => `${route.origin.name} → ${route.destination.name}${route.waypoints.length ? ` via ${route.waypoints.map(w => w.name).join(", ")}` : ""} ${MODE_WORDS[route.travelMode]}: `
    + `${formatDistance(route.distanceMeters)}, about ${formatDuration(route.estimatedDurationSeconds)}`
    + (route.totalAscentMeters !== null ? `, ↑${route.totalAscentMeters} m ↓${route.totalDescentMeters} m, highest ${route.maximumElevationMeters} m${route.highest ? ` at km ${(route.highest.distanceMeters / 1000).toFixed(1)}` : ""}` : ", no elevation");

  server.registerTool("plan_route", {
    title: "Plan a route",
    description: TOOL_DESCRIPTIONS.plan_route,
    inputSchema: planRouteInput,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  }, async (args, ctx) => {
    const before = await link.run(backend => backend.state());
    const openCard = before.card && cardRegistry.get(before.card.app)?.capabilities.includes("route-documents") ? before.card : null;
    if (args.clear) {
      if (!openCard) return failure("no-route: no route is on show.");
      const after = await link.run(backend => backend.apply({ type: "clear", keep: "terrain" }));
      return result(summarize(after, modeFor(ctx), `Removed the route${after.presentation?.kind === "terrain" ? "; the terrain stays" : ""}. Say it briefly if at all.`));
    }
    const base = openCard?.route?.document ?? lastRoute?.route ?? null;
    // What the user left out stays as it is on the route on show; a new route needs both ends.
    let from: string | RoutePlace | undefined = args.from ?? base?.origin, to: string | RoutePlace | undefined = args.to ?? base?.destination;
    let via: (string | RoutePlace)[] = args.via ?? base?.waypoints ?? [];
    if (args.from !== undefined && args.to !== undefined && args.via === undefined) via = [];
    if (args.reverse) { [from, to] = [to, from]; via = [...via].reverse(); }
    const mode: TravelMode = args.mode ?? base?.travelMode ?? "walking";
    if (!from || !to) return failure(`route-needs-places: ${!from && !to ? "give from and to" : !from ? "give from (the start)" : "give to (the destination)"}. If the user did not say, ask them only that.`);
    const named = (place: string | RoutePlace) => typeof place === "string" ? place : place.name;
    const words = { from: named(from), to: named(to), mode };
    const geography = routeGeography(before);
    const regionName = geography.region ?? lastRoute?.region;
    let near: { region?: GeoRegion; frame?: Frame } | undefined;
    if (regionName) { try { const region = await resolver.region(regionName); near = { region, frame: regionFrame(region) }; } catch { near = undefined; } }
    let planned: Awaited<ReturnType<typeof planRoute>>;
    try {
      planned = await planRoute({ from, to, via, mode }, { provider: routing.provider, signal: AbortSignal.timeout(45_000), locate: name => resolver.place(name, { ...near, gazetteerFirst: true }) });
    } catch (error) { return routeFailure(errorCode(error), errorDetail(error), words); }
    const route = planned.route;
    // The terrain to draw it on: the one on show when the route sits well inside it, else the route's own surroundings.
    let terrain = geography.terrain, terrainNote = "";
    if (terrain) {
      const item = await link.run(backend => backend.media(terrain!.media.id));
      let frame: Frame | undefined;
      try { frame = item ? decodeHeightField(new Uint8Array(item.data)).geo : undefined; } catch { frame = undefined; }
      if (!frame || !routeFits(frame, route)) terrain = undefined;
    }
    if (!terrain) {
      try {
        const label = `${route.origin.name} – ${route.destination.name}`.slice(0, 80);
        const style = geography.terrain?.style ?? "terrain";
        const found = await resolver.terrainArea(label, routeArea(route), style);
        const ref = await hand(found.bytes, found.mime);
        const { elevation } = found.field;
        terrain = { media: ref, style, label, ...(elevation ? { elevation: { min: elevation.min, max: elevation.max } } : {}), credit: "AWS Terrain Tiles" };
      } catch (error) {
        terrainNote = ` The terrain around it could not be formed (${terrainCause(errorDetail(error)) ?? errorCode(error)}), so the route is shown in the card only.`;
      }
    }
    const instance = openCard ? openCard.instance : newInstanceId();
    const content: PresentationContent = {
      kind: "interactive", app: "route-explorer", instance, title: `${route.origin.name} → ${route.destination.name}`.slice(0, LIMITS.title),
      layout: openCard?.layout ?? "compact", config: {}, geoRoute: route, ...(terrain ? { terrain } : {}),
    };
    await link.run(backend => backend.apply({ type: "present", content, hold: 0 }));
    lastRoute = { route, ...(terrain?.region ?? regionName ? { region: terrain?.region ?? regionName } : {}) };
    const shown = await link.run(backend => backend.state());
    const revision = shown.card?.instance === instance ? shown.card.route?.revision ?? 0 : 0;
    const snapshot = watched(shown, ctx)
      ? await waitForCard(card => card.instance !== instance || card.lifecycle === "error" || (card.route?.rendered?.revision ?? 0) >= revision, 9_000)
      : shown;
    const card = snapshot.card, rendered = card?.instance === instance ? card.route?.rendered : null;
    const status = !card || card.instance !== instance ? " It was replaced before it was drawn."
      : card.lifecycle === "error" ? ` The card stopped with an error: ${card.error?.message ?? "unknown"}.`
        : rendered && rendered.revision >= revision ? (rendered.ok ? "" : ` The card could not draw it: ${rendered.problem ?? "failed"}.`)
          : watched(snapshot, ctx) ? " The card has not confirmed it yet." : " Aion is not open, so nothing displays it yet (open_presence shows it).";
    const changed = base && (args.reverse || args.mode || args.via) ? `${args.reverse ? "Reversed" : "Changed"} the route` : "Planned";
    const warned = route.warnings.length ? ` Mention if relevant: ${route.warnings.join(" ")}` : "";
    const output = summarize(snapshot, modeFor(ctx), `${changed}: ${routeWordsFor(route)} (${route.source.routing}; elevation ${route.source.elevation}). `
      + `${terrain ? "It is drawn on the particle terrain, with the exact map and elevation profile in the Route Explorer card." : "It is in the Route Explorer card."}${status}${terrainNote}${warned} `
      + "Answer in your own voice with the key figures; do not narrate this tool call or recite every number.");
    return result({ ...output, journey: journey(route, revision), ...(card && cardRegistry.get(card.app) ? { card: cardSummary(card, cardRegistry.get(card.app)!) } : {}) });
  });
}
