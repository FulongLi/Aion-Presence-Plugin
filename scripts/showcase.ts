import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { PresenceHub } from "../src/host/hub/hub";
import type { HubCommand } from "../src/host/hub/protocol";
import { VisualResolver } from "../src/host/resolver";
import { SCENE_PRESETS } from "../src/visual/scene3d/presets";
import { speechWav } from "./lib/fakeSpeech";
import { connectAion } from "../tests/helpers";
import { PLUGIN_ROOT, REPO_ROOT } from "./lib/pluginPackage";

/**
 * `npm run showcase`: the v0.4 visual review. Each demo drives the built Presence page in a real Chrome (WebGPU)
 * through the same hub commands the MCP tools send, records a video of the stage and takes screenshots at its key
 * moments. Output: .e2e/showcase/<demo>.webm and <demo>-<moment>.png.
 *
 *   npm run showcase                       every demo
 *   npm run showcase -- heritage eyes      only these
 *   npm run showcase -- --headed           in a visible window (watch it live)
 *   npm run showcase -- --canvas           the Canvas 2D fallback renderer
 *   npm run showcase -- --list             the demo names
 *   npm run showcase -- --console          print the page's console and errors (why a renderer fell back)
 *
 * It needs Chrome (CHROME_PATH overrides) and the network for portraits (cached in .e2e/cache after the first run).
 */
const OUT = join(REPO_ROOT, ".e2e", "showcase");
const CACHE = join(REPO_ROOT, ".e2e", "cache");
const chromePath = process.env.CHROME_PATH ?? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
const pagePath = join(PLUGIN_ROOT, "runtime", "presence.html");
const args = process.argv.slice(2);
const headed = args.includes("--headed"), canvas = args.includes("--canvas");
const VIEWPORT = { width: 960, height: 720 };

export interface DemoContext {
  hub: PresenceHub;
  page: Page;
  /** Sends a hub command (what an MCP tool or hook would send). */
  apply(command: HubCommand): void;
  wait(seconds: number): Promise<void>;
  shot(moment: string): Promise<void>;
  /** A real portrait from the public sources (cached), handed to the hub as media. */
  portrait(person: string): Promise<{ media: ReturnType<PresenceHub["addMedia"]>; alt: string; width?: number; height?: number }>;
  /** Evaluates in the page's view (?debug=1 exposes it as window.aionPresence). */
  view<T>(expression: string): Promise<T>;
  /**
   * Films the stage for `seconds` as fast as the browser can take screenshots: frames/<demo>-<clip>/NNNN.jpg plus
   * timing.json (milliseconds per frame), which scripts/media/gif.py turns into an animated GIF at the real pace.
   */
  film(clip: string, seconds: number, area?: { x: number; y: number; width: number; height: number }): Promise<void>;
  /** Calls an Aion MCP tool by name, exactly as Codex does (the real server, the real resolver, this hub). Returns its text. */
  tool(name: string, args?: Record<string, unknown>): Promise<string>;
  log(text: string): void;
  /** What the stand-in for the macOS audio bridge plays when a capture starts (scripts/lib/fakeBridge.ts). */
  bridgeSignal(signal: string): void;
}

interface Demo { name: string; title: string; seconds: number; speech?: boolean; viewport?: { width: number; height: number }; run(ctx: DemoContext): Promise<void> }

const resolver = new VisualResolver({ env: {} });
async function cachedPortrait(person: string) {
  mkdirSync(CACHE, { recursive: true });
  const key = join(CACHE, `${person.toLowerCase().replace(/[^a-z]+/g, "-")}.json`);
  if (existsSync(key)) {
    const saved = JSON.parse(readFileSync(key, "utf8")) as { data: string; mime: string; label: string; width?: number; height?: number };
    return { ...saved, bytes: Buffer.from(saved.data, "base64") };
  }
  const found = await resolver.portrait(person);
  const bytes = Buffer.from(found.bytes);
  writeFileSync(key, JSON.stringify({ data: bytes.toString("base64"), mime: found.mime, label: found.label, width: found.width, height: found.height }));
  return { bytes, mime: found.mime, label: found.label, width: found.width, height: found.height };
}

const DEMOS: Demo[] = [
  {
    name: "heritage", title: "Heritage portraits: Tesla, Einstein, Newton, da Vinci", seconds: 44,
    async run(ctx) {
      await ctx.wait(2);
      for (const person of ["Nikola Tesla", "Albert Einstein", "Isaac Newton", "Leonardo da Vinci"]) {
        const found = await ctx.portrait(person);
        ctx.log(person);
        ctx.apply({ type: "present", content: { kind: "image", media: found.media, fit: "portrait", origin: "lookup", alt: person, style: "heritage", width: found.width, height: found.height }, presentation: "body", hold: 5 });
        await ctx.wait(4.6);
        await ctx.shot(person.split(" ").pop()!.toLowerCase());
        await ctx.wait(4.4);
      }
      ctx.apply({ type: "clear" });
      await ctx.wait(2.5);
      await ctx.shot("returned");
    },
  },
  {
    name: "heritage-hybrid", title: "Heritage Tesla with the photograph card (hybrid)", seconds: 12,
    async run(ctx) {
      await ctx.wait(1.5);
      const found = await ctx.portrait("Nikola Tesla");
      ctx.apply({ type: "present", content: { kind: "image", media: found.media, fit: "portrait", origin: "lookup", alt: "Nikola Tesla", style: "heritage", width: found.width, height: found.height }, presentation: "hybrid" });
      await ctx.wait(5);
      await ctx.shot("hybrid");
      ctx.apply({ type: "clear" });
      await ctx.wait(3);
      await ctx.shot("returned");
    },
  },
  {
    name: "figure-idle", title: "Figure 2.0: clean idle (sphere → figure, natural stance)", seconds: 24,
    async run(ctx) {
      await ctx.wait(1.5);
      await ctx.shot("sphere");
      ctx.apply({ type: "body", body: "figure" });
      await ctx.wait(1.1);
      await ctx.shot("morphing");
      await ctx.wait(3);
      await ctx.shot("figure");
      await ctx.wait(9);
      await ctx.shot("weight-shift");
      await ctx.wait(8);
    },
  },
  {
    name: "eyes", title: "Aion Eyes: expressions (neutral, attentive, thinking, curious, happy, surprised, confused, sleepy, concerned)", seconds: 43,
    async run(ctx) {
      ctx.apply({ type: "body", body: "eyes" });
      await ctx.wait(3.5);
      await ctx.shot("neutral");
      for (const expression of ["attentive", "thinking", "curious", "happy", "surprised", "confused", "sleepy", "concerned"] as const) {
        ctx.log(expression);
        // Sleepy closes gradually: its picture is the soft closed curves, a few seconds in.
        const at = expression === "sleepy" ? 4.2 : 1.6;
        ctx.apply({ type: "express", expression, seconds: at + 1.8 });
        await ctx.wait(at);
        await ctx.shot(expression);
        await ctx.wait(2.2);
      }
      await ctx.wait(2);
    },
  },
  {
    name: "face", title: "v0.25: a face around the eyes — five head shapes, the expressions, speaking", seconds: 60,
    async run(ctx) {
      ctx.apply({ type: "body", body: "eyes", face: "round" });
      await ctx.wait(1.2); await ctx.shot("growing");
      ctx.log(`renderer: ${await ctx.view<string>("v.diagnostics().renderer")}`);
      await ctx.wait(3); await ctx.shot("round");
      for (const expression of ["happy", "surprised", "thinking", "curious", "confused", "concerned", "sleepy"] as const) {
        const at = expression === "sleepy" ? 4.2 : 1.6;
        ctx.apply({ type: "express", expression, seconds: at + 1.2 });
        await ctx.wait(at); await ctx.shot(`round-${expression}`);
        await ctx.wait(1.8);
      }
      for (const face of ["square", "egg", "pill", "diamond"] as const) {
        ctx.apply({ type: "body", body: "eyes", face });
        await ctx.wait(2.4); await ctx.shot(face);
      }
      ctx.apply({ type: "body", body: "eyes", face: "round" });
      ctx.apply({ type: "body", body: "eyes", face: "none" });
      await ctx.wait(2.5); await ctx.shot("eyes-again");
    },
  },
  {
    name: "face-life", title: "v0.26: more of a face — sad, angry, wink, focused, laughing; blob, flower, star; a spin; a touch", seconds: 40,
    async run(ctx) {
      const area = { x: 230, y: 40, width: 500, height: 440 };
      ctx.apply({ type: "body", body: "eyes", face: "round" });
      await ctx.wait(4.2);
      for (const expression of ["sad", "angry", "wink", "focused", "laughing"] as const) {
        ctx.apply({ type: "express", expression, seconds: 2.6 });
        await ctx.wait(1.5); await ctx.shot(expression);
        await ctx.wait(1.5);
      }
      for (const face of ["blob", "flower", "star"] as const) {
        ctx.apply({ type: "body", body: "eyes", face });
        await ctx.wait(2.6); await ctx.shot(face);
      }
      await ctx.view("v.aion.eyes.face.spin(1)");
      await ctx.film("spin", 1.1, area);
      // A touch on the face, three times: pleased, then laughing.
      const centre = await ctx.view<[number, number]>("v.runtime.project([0, 0, 0])");
      await ctx.page.mouse.move(centre[0] + 160, centre[1] - 40); await ctx.wait(0.6); await ctx.shot("looks-at-pointer");
      await ctx.page.mouse.click(centre[0], centre[1]); await ctx.wait(0.5); await ctx.shot("touched");
      await ctx.page.mouse.click(centre[0], centre[1]); await ctx.wait(0.3);
      await ctx.page.mouse.click(centre[0], centre[1]);
      await ctx.film("laughs", 2, area);
      ctx.log(`expression after three touches: ${await ctx.view<string>("v.aion.eyes.expression")}`);
    },
  },
  {
    name: "pets", title: "v0.27: Aion's companions — Pip, Stella, Nimbo and Sprout, alive: idle, thinking, answering, done, an error", seconds: 70,
    async run(ctx) {
      const area = { x: 230, y: 60, width: 500, height: 520 };
      for (const model of ["pip", "stella", "nimbo", "sprout"]) {
        ctx.apply({ type: "activity", state: "idle" });
        await ctx.tool("show_model", { model, animation: "alive" });
        await ctx.wait(4.5); await ctx.shot(`${model}-idle`);
        for (const [state, at] of [["thinking", 2], ["responding", 1.6], ["complete", 0.75], ["error", 2.2]] as const) {
          ctx.apply({ type: "activity", state });
          await ctx.wait(at); await ctx.shot(`${model}-${state}`);
        }
        ctx.apply({ type: "activity", state: "idle" }); await ctx.wait(1.2);
        ctx.apply({ type: "activity", state: "responding" }); await ctx.film(`${model}-1-talks`, 1.4, area);
        ctx.apply({ type: "activity", state: "complete" }); await ctx.wait(0.25); await ctx.film(`${model}-2-happy`, 1.7, area);
      }
    },
  },
  {
    name: "reacts", title: "v0.28: the conversation reaches the face — the user is pleased, an ordinary request, a sorry answer, a yes", seconds: 30,
    async run(ctx) {
      const area = { x: 230, y: 40, width: 500, height: 440 };
      ctx.apply({ type: "body", body: "eyes", face: "round" });
      await ctx.wait(4.5); await ctx.shot("face");
      // What the hooks send (hooks/mood.ts): one word for the tone, never the text.
      ctx.hub.hook({ hook_event_name: "UserPromptSubmit", mood: "happy", move: "jump" });
      await ctx.film("1-user-pleased", 1.6, area);
      await ctx.wait(1.5);
      ctx.hub.hook({ hook_event_name: "Stop", mood: "concerned", move: "shrug", speech_seconds: 0 });
      await ctx.film("2-answer-sorry", 1.8, area);
      await ctx.wait(3);
      ctx.hub.hook({ hook_event_name: "UserPromptSubmit", mood: "attentive", move: "nod" });
      await ctx.film("3-heard", 1.4, area);
      await ctx.wait(1.5);
      ctx.hub.hook({ hook_event_name: "Stop", mood: "happy", move: "nod", speech_seconds: 0 });
      await ctx.film("4-answer-yes", 1.6, area);
      await ctx.wait(3);
      ctx.apply({ type: "body", body: "eyes", face: "star" });
      await ctx.wait(2.6); await ctx.shot("star");
      ctx.apply({ type: "express", expression: "laughing", gesture: "wave", seconds: 2 });
      await ctx.film("5-star-laughs", 1.8, area);
    },
  },
  {
    name: "physics", title: "v0.31: experiments the particles perform — hydrogen's electron cloud, the double slit electron by electron, iron filings round magnets", seconds: 170,
    async run(ctx) {
      const area = { x: 250, y: 100, width: 460, height: 460 };
      const form = (id: string, variant?: string) => ctx.apply({ type: "present", content: { kind: "form", form: id, ...(variant ? { variant } : {}), label: id }, hold: 120 } as never);
      const report = async (what: string) => ctx.log(`${what}: ${JSON.stringify(await ctx.view("v.runtime.experiment()"))}`);
      for (const orbital of ["3dz2", "1s", "2pz", "3pz", "3dxy", "4fz3", "4dz2", "2s"]) {
        form("physics.orbital", orbital);
        if (orbital === "3dz2") await ctx.film("1-orbital-3dz2", 6, area); else await ctx.wait(4.2);
        await ctx.shot(`orbital-${orbital}`);
      }
      await report("orbital");
      form("physics.double-slit");
      await ctx.wait(3.2 + 5); await ctx.shot("slits-early");
      await ctx.wait(7); await ctx.shot("slits-middle");
      await ctx.film("2-slits-building", 5, area);
      await ctx.wait(11); await ctx.shot("slits-two");
      await report("two slits");
      form("physics.double-slit", "watched");
      await ctx.wait(3.2 + 12); await ctx.film("3-slits-watched", 3, area);
      await ctx.wait(14); await ctx.shot("slits-watched");
      await report("watched");
      form("physics.double-slit", "one-slit");
      await ctx.wait(3.2 + 28); await ctx.shot("slits-one");
      for (const layout of ["bar", "attract", "repel", "horseshoe"]) {
        form("physics.iron-filings", layout);
        if (layout === "bar") { await ctx.wait(2.6); await ctx.shot("filings-sprinkled"); await ctx.film("4-filings-tapped", 4.5, area); } else await ctx.wait(7.5);
        await ctx.shot(`filings-${layout}`);
      }
      await report("filings");
      form("physics.chladni", "716-hz");
      await ctx.wait(7); await ctx.shot("chladni-716");
    },
  },
  {
    name: "plate", title: "v0.30: sand on a vibrating plate — Chladni figures of a square plate and a drum head at several frequencies", seconds: 70,
    async run(ctx) {
      const area = { x: 262, y: 122, width: 436, height: 436 };
      const drive = (settings: Record<string, unknown>) => ctx.apply({ type: "audio", settings: { mode: "plate", ...settings } } as never);
      drive({ plate: "square", frequency: 523 });
      await ctx.film("1-forms-523", 5, area);
      await ctx.shot("square-523");
      for (const frequency of [104, 268, 716, 1192, 1987]) { drive({ frequency }); await ctx.wait(4.5); await ctx.shot(`square-${frequency}`); }
      drive({ frequency: 880 });
      await ctx.film("2-to-880", 3.5, area);
      for (const frequency of [302, 405, 554, 1000]) { drive({ plate: "drum", frequency }); await ctx.wait(frequency === 302 ? 7 : 4.5); await ctx.shot(`drum-${frequency}`); }
      ctx.log(`plate tone: ${await ctx.view<number>("v.plateTone")}`);
      ctx.apply({ type: "audio", settings: { mode: "auto" } } as never);
      await ctx.wait(2.5); await ctx.shot("sphere-again");
    },
  },
  {
    name: "face-motion", title: "v0.25: the face in motion — growing out of the eyes, a happy hop, speaking, a change of shape", seconds: 24,
    async run(ctx) {
      const area = { x: 230, y: 40, width: 500, height: 440 };
      ctx.apply({ type: "body", body: "eyes" });
      await ctx.wait(4);
      ctx.apply({ type: "body", body: "eyes", face: "round" });
      await ctx.film("grows", 2.2, area);
      ctx.apply({ type: "express", expression: "happy", seconds: 2 });
      await ctx.film("happy", 2.4, area);
      ctx.apply({ type: "activity", state: "responding" });
      await ctx.wait(0.6);
      await ctx.film("speaks", 3, area);
      ctx.apply({ type: "activity", state: "idle" });
      ctx.apply({ type: "body", body: "eyes", face: "pill" });
      await ctx.film("pill", 2, area);
      ctx.apply({ type: "body", body: "eyes", face: "egg" });
      await ctx.film("egg", 2, area);
    },
  },
  {
    name: "eyes-motion", title: "Aion Eyes in motion: blink, happy hop, surprise pop, confused wobble, thinking glance, falling asleep", seconds: 34,
    async run(ctx) {
      const area = { x: 200, y: 170, width: 560, height: 340 };
      ctx.apply({ type: "body", body: "eyes" });
      await ctx.wait(4);
      ctx.log("blink");
      await ctx.view("v.aion.eyes.blink()");
      await ctx.film("blink", 0.6, area);
      await ctx.wait(1);
      for (const [expression, seconds] of [["happy", 1.4], ["surprised", 1.2], ["confused", 1.4], ["thinking", 1.6], ["curious", 1.3]] as const) {
        ctx.log(expression);
        ctx.apply({ type: "express", expression, seconds: seconds + 0.6 });
        await ctx.film(expression, seconds, area);
        await ctx.wait(1.6);
      }
      ctx.log("sleepy");
      ctx.apply({ type: "express", expression: "sleepy", seconds: 7 });
      await ctx.film("sleepy", 5, area);
      await ctx.wait(3);
      ctx.log("wakes");
      await ctx.film("wake", 1.4, area);
    },
  },
  {
    name: "transitions", title: "Sphere → Eyes → Figure → Sphere", seconds: 20,
    async run(ctx) {
      await ctx.wait(2);
      await ctx.shot("sphere");
      ctx.apply({ type: "body", body: "eyes" });
      await ctx.wait(1.1); await ctx.shot("sphere-to-eyes");
      await ctx.wait(3); await ctx.shot("eyes");
      ctx.apply({ type: "body", body: "figure" });
      await ctx.wait(1.1); await ctx.shot("eyes-to-figure");
      await ctx.wait(3); await ctx.shot("figure");
      ctx.apply({ type: "body", body: "sphere" });
      await ctx.wait(1.1); await ctx.shot("figure-to-sphere");
      await ctx.wait(3); await ctx.shot("sphere-again");
    },
  },
  {
    name: "figure-listening", title: "Figure 2.0: listening to a voice, then responding with gestures", seconds: 30, speech: true,
    async run(ctx) {
      ctx.apply({ type: "body", body: "figure" });
      // The fake microphone plays a speech-like signal from 3 s in (phrases with short pauses).
      for (let i = 0; i < 6; i++) {
        await ctx.wait(2);
        const live = await ctx.view<{ state: string; amp: number }>("({ state: v.aion.currentState, amp: v.presence.signal.userAmplitude })");
        ctx.log(`${live.state} · loudness ${live.amp.toFixed(2)}`);
        if (i === 3 || i === 5) await ctx.shot(`listening-${i}`);
      }
      ctx.apply({ type: "activity", state: "responding" });
      ctx.log("responding");
      for (let i = 0; i < 4; i++) { await ctx.wait(2.6); await ctx.shot(`responding-${i}`); }
      ctx.apply({ type: "activity", state: "complete" });
      await ctx.wait(3);
    },
  },
  {
    name: "figure-explain", title: "Figure 2.0 explains a² + b² = c² (looks, tilts, points at c², explains, relaxes)", seconds: 14,
    async run(ctx) {
      ctx.apply({ type: "body", body: "figure" });
      await ctx.wait(3.5);
      ctx.apply({ type: "present", content: { kind: "text", text: "a² + b² = c²", emphasis: "c²" }, presentation: "card", hold: 14 });
      for (const [at, moment] of [[1.9, "look"], [1.1, "consider"], [1.1, "point"], [1.4, "emphasis"], [1.6, "explain"], [1.8, "relaxed"]] as const) {
        await ctx.wait(at); await ctx.shot(moment);
      }
      await ctx.wait(2);
    },
  },
  {
    name: "figure-gestures", title: "Figure 2.0 gesture library: wave, nod, point, shrug, surprise, jump, step, turn, look around, think", seconds: 42,
    async run(ctx) {
      ctx.apply({ type: "body", body: "figure" });
      await ctx.wait(3.5);
      const moments: Record<string, number> = { wave: 1.0, nod: 0.3, point: 1.4, shrug: 0.5, surprise: 0.35, jump: 0.7, step: 1.3, turn: 1.2, "look-around": 1.0, think: 1.4 };
      for (const gesture of ["wave", "nod", "point", "shrug", "surprise", "jump", "step", "turn", "look-around", "think"] as const) {
        ctx.log(gesture);
        ctx.apply({ type: "express", gesture });
        await ctx.wait(moments[gesture]); await ctx.shot(gesture);
        await ctx.wait(3.6 - moments[gesture]);
      }
    },
  },
  {
    name: "pyramid", title: "3D pyramid: forms from the sphere, turns, dragged by the user, zoomed, returns", seconds: 30,
    async run(ctx) {
      await ctx.wait(1.5);
      ctx.apply({ type: "present", content: { kind: "scene", scene: SCENE_PRESETS.pyramid, label: "Egyptian pyramid", preset: "pyramid" }, hold: 40 });
      await ctx.wait(1); await ctx.shot("forming");
      await ctx.wait(2.5); await ctx.shot("formed");
      await ctx.wait(4); await ctx.shot("turning");
      // The user drags it: a slow sweep to the left and up (a real mouse drag on the stage).
      ctx.log("drag");
      await ctx.page.mouse.move(480, 360); await ctx.page.mouse.down();
      for (let i = 1; i <= 30; i++) { await ctx.page.mouse.move(480 - i * 6, 360 + i * 3); await ctx.wait(0.03); }
      await ctx.page.mouse.up();
      await ctx.wait(0.6); await ctx.shot("dragged");
      ctx.log("zoom");
      for (let i = 0; i < 4; i++) { await ctx.page.mouse.wheel(0, -120); await ctx.wait(0.1); }
      await ctx.wait(1); await ctx.shot("zoomed");
      ctx.log("set_scene_view: from above");
      ctx.apply({ type: "view", reset: true }); await ctx.wait(1.5);
      ctx.apply({ type: "view", rotate: "up", degrees: 35 }); await ctx.wait(1.6); await ctx.shot("from-above");
      ctx.apply({ type: "clear" }); ctx.log("return");
      await ctx.wait(0.7); await ctx.shot("returning");
      await ctx.wait(2.5); await ctx.shot("sphere");
    },
  },
  {
    name: "saturn", title: "3D Saturn: planet and rings, turning", seconds: 16,
    async run(ctx) {
      await ctx.wait(1.5);
      ctx.apply({ type: "present", content: { kind: "scene", scene: SCENE_PRESETS.saturn, label: "Saturn", preset: "saturn" }, hold: 30 });
      await ctx.wait(3.5); await ctx.shot("formed");
      await ctx.wait(5); await ctx.shot("turning");
      ctx.apply({ type: "view", rotate: "up", degrees: 30 }); await ctx.wait(2); await ctx.shot("from-above");
      await ctx.wait(2);
    },
  },
  {
    name: "dna", title: "3D DNA double helix: two strands, base-pair rungs, turning", seconds: 16,
    async run(ctx) {
      await ctx.wait(1.5);
      ctx.apply({ type: "present", content: { kind: "scene", scene: SCENE_PRESETS.dna, label: "DNA double helix", preset: "dna" }, hold: 30 });
      await ctx.wait(3.5); await ctx.shot("formed");
      await ctx.wait(4); await ctx.shot("turning");
      await ctx.wait(4); await ctx.shot("turning-2");
      await ctx.wait(2);
    },
  },
  {
    name: "acceptance", title: "The v0.4 acceptance sequence, one continuous presence", seconds: 80, speech: true,
    async run(ctx) {
      const state = () => ctx.view<string>("v.aion.currentState");
      ctx.log("sphere"); await ctx.wait(2); await ctx.shot("01-sphere");
      ctx.log("→ eyes"); ctx.apply({ type: "body", body: "eyes" }); await ctx.wait(3);
      ctx.log(`eyes, the user speaks: ${await state()}`); await ctx.wait(2.5); await ctx.shot("02-eyes-listening");
      await ctx.wait(4.5);
      ctx.log("→ figure"); ctx.apply({ type: "body", body: "figure" }); await ctx.wait(3.5); await ctx.shot("03-figure");
      ctx.log("figure answers"); ctx.apply({ type: "activity", state: "responding" }); await ctx.wait(3); await ctx.shot("04-figure-responding");
      await ctx.wait(3); ctx.apply({ type: "activity", state: "complete" }); await ctx.wait(1.5);
      ctx.log("figure explains a² + b² = c²");
      ctx.apply({ type: "present", content: { kind: "text", text: "a² + b² = c²", emphasis: "c²" }, presentation: "card", hold: 9 });
      await ctx.wait(4.2); await ctx.shot("05-figure-points"); await ctx.wait(5.5);
      ctx.apply({ type: "clear" }); await ctx.wait(1);
      ctx.log("→ sphere"); ctx.apply({ type: "body", body: "sphere" }); await ctx.wait(3.2); await ctx.shot("06-sphere");
      const tesla = await ctx.portrait("Nikola Tesla");
      ctx.log("heritage Tesla");
      ctx.apply({ type: "present", content: { kind: "image", media: tesla.media, fit: "portrait", origin: "lookup", alt: "Nikola Tesla", style: "heritage", width: tesla.width, height: tesla.height }, presentation: "body", hold: 6 });
      await ctx.wait(4.5); await ctx.shot("07-heritage-tesla"); await ctx.wait(5.5);
      await ctx.shot("08-sphere-again");
      ctx.log("3D pyramid");
      ctx.apply({ type: "present", content: { kind: "scene", scene: SCENE_PRESETS.pyramid, label: "Egyptian pyramid", preset: "pyramid" }, hold: 30 });
      await ctx.wait(5); await ctx.shot("09-pyramid");
      ctx.log("the user turns it");
      await ctx.page.mouse.move(480, 360); await ctx.page.mouse.down();
      for (let i = 1; i <= 30; i++) { await ctx.page.mouse.move(480 + i * 7, 360 - i * 2); await ctx.wait(0.03); }
      await ctx.page.mouse.up(); await ctx.wait(1); await ctx.shot("10-pyramid-turned");
      await ctx.wait(3);
      ctx.log("return to the sphere"); ctx.apply({ type: "clear" }); await ctx.wait(3); await ctx.shot("11-sphere-end");
      const frames = await ctx.view<number>("v.runtime.quality().frames");
      ctx.log(`responsive throughout: ${frames} frames drawn`);
    },
  },
];

DEMOS.push(
  {
    name: "bodies-motion", title: "v0.4.1: sphere → eyes → figure → sphere, filmed (one particle body re-forming)", seconds: 16,
    async run(ctx) {
      const area = { x: 180, y: 90, width: 600, height: 540 };
      await ctx.wait(1.5);
      ctx.apply({ type: "body", body: "eyes" }); await ctx.film("1-sphere-to-eyes", 3, area);
      ctx.apply({ type: "body", body: "figure" }); await ctx.film("2-eyes-to-figure", 3, area);
      ctx.apply({ type: "body", body: "sphere" }); await ctx.film("3-figure-to-sphere", 3, area);
    },
  },
  {
    name: "portrait-default", title: "v0.4.1 Test A: \"Show me Nikola Tesla\" — a heritage portrait by default; then the classic one on request", seconds: 30,
    async run(ctx) {
      await ctx.wait(1.5);
      await ctx.tool("show_portrait", { person: "Nikola Tesla" });
      await ctx.wait(5.5); await ctx.shot("heritage-default");
      await ctx.tool("show_portrait", { person: "Nikola Tesla", style: "classic" });
      await ctx.wait(7.5); await ctx.shot("classic-on-request");
      await ctx.tool("show_portrait", { person: "Albert Einstein" });
      await ctx.wait(5.5); await ctx.shot("einstein");
      await ctx.tool("show_portrait", { person: "Isaac Newton" });
      await ctx.wait(5.5); await ctx.shot("newton");
    },
  },
  {
    name: "map-usa", title: "v0.4.1 Test C: the United States; mark Los Angeles in red; add New York in yellow; recolour; remove", seconds: 40,
    async run(ctx) {
      await ctx.wait(1.5);
      await ctx.tool("show_map", { region: "United States" });
      await ctx.wait(4); await ctx.shot("usa");
      await ctx.tool("mark_map", { add: [{ place: "Los Angeles", color: "red" }] });
      await ctx.film("los-angeles", 1.6);
      await ctx.wait(0.5); await ctx.shot("los-angeles-red");
      await ctx.tool("mark_map", { add: [{ place: "New York", color: "yellow" }] });
      await ctx.wait(2); await ctx.shot("new-york-yellow");
      await ctx.tool("mark_map", { add: [{ place: "San Francisco", highlight: true }] });
      await ctx.wait(2.5); await ctx.shot("san-francisco");
      await ctx.tool("mark_map", { change: [{ place: "Los Angeles", color: "blue" }] });
      await ctx.wait(2); await ctx.shot("los-angeles-blue");
      await ctx.tool("mark_map", { remove: ["New York"] });
      await ctx.wait(2); await ctx.shot("new-york-removed");
      const markers = await ctx.view<{ label: string; x: number; y: number }[]>("[...v.markerLayer.positions.values()]");
      ctx.log(`markers on screen: ${JSON.stringify(markers)}`);
      await ctx.tool("show_map", { region: "United States", markers: [{ place: "Los Angeles", color: "red" }] }, );
      await ctx.wait(1.5);
      await ctx.tool("show_map", { region: "United States", markers: [{ place: "Los Angeles", color: "red" }] , presentation: "hybrid" });
      await ctx.wait(5); await ctx.shot("hybrid-card");
    },
  },
  {
    name: "terrain-scotland", title: "v0.4.1 Test D: Scotland's terrain, then mark Glasgow in red", seconds: 22,
    async run(ctx) {
      await ctx.wait(1.5);
      await ctx.tool("show_terrain", { region: "Scotland" });
      await ctx.wait(5); await ctx.shot("scotland");
      await ctx.tool("mark_map", { add: [{ place: "Glasgow", color: "red" }] });
      await ctx.wait(2.5); await ctx.shot("glasgow");
      await ctx.tool("mark_map", { add: [{ place: "Edinburgh", color: "yellow" }, { place: "Ben Nevis", color: "white" }] });
      await ctx.wait(2.5); await ctx.shot("edinburgh-ben-nevis");
    },
  },
  {
    name: "geo-coverage", title: "v0.4.1 geography: continents, large and high-latitude countries, the date line, the poles", seconds: 120,
    async run(ctx) {
      for (const [tool, region] of [["show_map", "Africa"], ["show_map", "Europe"], ["show_map", "Japan"], ["show_map", "中国"], ["show_map", "Russia"],
        ["show_map", "Fiji"], ["show_map", "Antarctica"], ["show_map", "World"], ["show_map", "Svalbard"], ["show_map", "California"],
        ["show_terrain", "Africa"], ["show_terrain", "中国"], ["show_terrain", "Japan"], ["show_terrain", "Iceland"]] as const) {
        await ctx.tool(tool, { region });
        await ctx.wait(4.2); await ctx.shot(`${tool === "show_map" ? "map" : "terrain"}-${region.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "") || "china"}`);
        await ctx.wait(0.6);
      }
    },
  },
  {
    name: "colors", title: "v0.4.1 Test E: blue, purple, back to Aion Silver — on the sphere, the eyes, the figure and a map", seconds: 40,
    async run(ctx) {
      await ctx.wait(1.5); await ctx.shot("silver-sphere");
      await ctx.tool("set_colors", { base: "blue" });
      await ctx.film("to-blue", 1.4);
      await ctx.shot("blue-sphere");
      await ctx.tool("set_body_form", { body: "eyes" });
      await ctx.wait(3.5); await ctx.shot("blue-eyes");
      await ctx.tool("set_colors", { base: "紫色" });
      await ctx.wait(1.6); await ctx.shot("purple-eyes");
      await ctx.tool("set_body_form", { body: "figure" });
      await ctx.wait(3.5); await ctx.shot("purple-figure");
      await ctx.tool("set_colors", { base: "warm gold", accent: "#00BFFF" });
      await ctx.tool("show_map", { region: "Scotland", markers: [{ place: "Glasgow" }] });
      await ctx.wait(4.5); await ctx.shot("gold-map-accent");
      await ctx.tool("clear_presentation");
      await ctx.tool("set_colors", { reset: "all" });
      await ctx.film("to-silver", 1.4);
      await ctx.shot("silver-figure");
    },
  },
);

DEMOS.push(
  {
    name: "music-staff", title: "v0.4.2 Demo A: lesson 1 (the staff: lines, then spaces), lesson 2 (the treble clef, formed by the body beside the notation)", seconds: 30,
    async run(ctx) {
      await ctx.wait(1.5);
      await ctx.tool("music_lesson", { lesson: 1 });
      await ctx.wait(3); await ctx.shot("lines");
      await ctx.tool("music_lesson", { step: "next" });
      await ctx.wait(2.5); await ctx.shot("spaces");
      await ctx.tool("music_lesson", { lesson: 2 });
      await ctx.film("treble-clef", 6);
      await ctx.shot("treble-clef");
      await ctx.tool("music_lesson", { language: "zh" });
      await ctx.wait(2.5); await ctx.shot("chinese");
      await ctx.tool("clear_presentation");
      await ctx.wait(2.5);
    },
  },
  {
    name: "music-middle-c", title: "v0.4.2 Demo B: middle C on its ledger line, played and lit while it sounds", seconds: 14,
    async run(ctx) {
      await ctx.wait(1.5);
      await ctx.tool("show_music", { title: "Middle C", notes: [{ pitch: "C4", duration: "whole", label: "middle C" }], highlight: [{ note: 0 }] });
      await ctx.wait(2.5); await ctx.shot("shown");
      await ctx.tool("play_music", { tempo: 70 });
      await ctx.film("playing", 4);
      await ctx.wait(2);
    },
  },
  {
    name: "music-scale", title: "v0.4.2 Demo C: the C major scale — each note lights as it is heard; the sphere moves with the music", seconds: 18,
    async run(ctx) {
      await ctx.wait(1.5);
      await ctx.tool("show_music", { scale: { tonic: "C4" } });
      await ctx.wait(2.5); await ctx.shot("shown");
      await ctx.tool("play_music", { tempo: 96 });
      await ctx.film("playing", 6.5);
      await ctx.wait(1.5);
    },
  },
  {
    name: "music-figure", title: "v0.4.2: Figure 2.0 explains a lit note, then points at each note of the scale as it sounds", seconds: 24,
    async run(ctx) {
      await ctx.tool("set_body_form", { body: "figure" });
      await ctx.wait(3);
      await ctx.tool("show_music", { title: "G on line 2", notes: [{ pitch: "G4", duration: "whole", label: "G" }], highlight: [{ note: 0 }, { line: 2 }] });
      await ctx.film("explains", 4);
      await ctx.tool("play_music", { scale: { tonic: "C4" }, tempo: 84 });
      await ctx.film("points", 7);
      await ctx.tool("set_body_form", { body: "sphere" });
      await ctx.wait(3);
    },
  },
  {
    name: "spectrum", title: "v0.4.2 Demo F/H: shared music (stand-in capture) → detected → circular spectrum; bass vs treble; back to the sphere", seconds: 70,
    async run(ctx) {
      await ctx.wait(1.5); await ctx.shot("sphere");
      ctx.bridgeSignal("music");
      await ctx.tool("set_audio_visualizer", { source: "system", app: "Music", mode: "auto" });
      await ctx.wait(4.5);
      await ctx.film("sphere-to-spectrum", 5);
      await ctx.wait(1); await ctx.shot("spectrum");
      await ctx.film("spectrum-music", 5);
      ctx.bridgeSignal("bass");
      await ctx.tool("set_audio_visualizer", { source: "system", app: "Music", mode: "spectrum" });
      await ctx.wait(3); await ctx.film("bass", 3); await ctx.shot("bass");
      ctx.bridgeSignal("treble");
      await ctx.tool("set_audio_visualizer", { source: "system", app: "Music", mode: "spectrum" });
      await ctx.wait(3); await ctx.film("treble", 3); await ctx.shot("treble");
      ctx.bridgeSignal("music");
      await ctx.tool("set_audio_visualizer", { source: "system", app: "Music", mode: "hybrid", intensity: "expressive" });
      await ctx.wait(3); await ctx.film("hybrid", 4); await ctx.shot("hybrid");
      await ctx.tool("set_colors", { base: "blue" });
      await ctx.wait(2); await ctx.shot("blue");
      await ctx.tool("set_colors", { reset: "base" });
      await ctx.tool("set_audio_visualizer", { mode: "sphere", intensity: "balanced" });
      await ctx.film("spectrum-to-sphere", 4);
      await ctx.wait(1); await ctx.shot("back-to-sphere");
      await ctx.tool("set_audio_visualizer", { stop: ["system"], mode: "auto" });
      await ctx.wait(2);
    },
  },
  {
    name: "codex-voice-sim", title: "v0.4.2 Demo E (stand-in capture, not Codex): a speech signal through the bridge path drives the speaking sphere", seconds: 16,
    async run(ctx) {
      await ctx.wait(1.5);
      ctx.bridgeSignal("speech");
      await ctx.tool("set_audio_visualizer", { source: "codex" });
      await ctx.wait(1.5);
      await ctx.film("speaking", 6);
      await ctx.shot("speaking");
      await ctx.tool("set_audio_visualizer", { stop: ["codex"], source: "auto" });
      await ctx.wait(2);
    },
  },
  {
    name: "listening-spectrum", title: "v0.4.2 Demo D (Chrome's fake microphone): the listening sphere follows the voice's loudness and spectrum", seconds: 16, speech: true,
    async run(ctx) {
      await ctx.wait(3);
      await ctx.film("listening", 8);
      await ctx.shot("listening");
    },
  },
);

DEMOS.push(
  // ── v0.4.4: the visual deliverables ─────────────────────────────────────────────────────────────────────────────
  {
    name: "compare-yong", title: "v0.4.4 Demo 1: 永 written by the particle body (the same scene runs on v0.4.3 for the comparison)", seconds: 18,
    async run(ctx) {
      await ctx.wait(1.2);
      await ctx.tool("show_stroke_animation", { symbol: "永", presentation: "body" });
      await ctx.film("writing", 14);
      await ctx.shot("written");
    },
  },
  {
    name: "zh-ai", title: "v0.4.4 Demo 2: 爱 — the full writing animation, with the reference card", seconds: 18,
    async run(ctx) {
      await ctx.wait(1.2);
      await ctx.tool("show_stroke_animation", { text: "爱" });
      await ctx.film("writing", 15);
      await ctx.shot("written");
      await ctx.tool("clear_presentation");
      await ctx.wait(1);
    },
  },
  {
    name: "zh-guo", title: "v0.4.4 Demo 3: 国 — an enclosing structure; then the third stroke repeated, in step with the card", seconds: 24,
    async run(ctx) {
      await ctx.wait(1.2);
      await ctx.tool("show_stroke_animation", { text: "国" });
      await ctx.film("writing", 13);
      await ctx.tool("control_animation", { action: "repeat", stroke: 3 });
      await ctx.film("third-stroke", 3);
      await ctx.shot("third-stroke");
      await ctx.tool("clear_presentation");
      await ctx.wait(1);
    },
  },
  {
    name: "zh-complex", title: "v0.4.4 Demo 4: 鬱 — 29 strokes, complex intersections, at the fast speed", seconds: 24,
    async run(ctx) {
      await ctx.wait(1.2);
      await ctx.tool("show_stroke_animation", { text: "鬱", speed: "fast", presentation: "body" });
      await ctx.film("writing", 20);
      await ctx.shot("written");
    },
  },
  {
    name: "zh-traditional", title: "v0.4.4 Demo 5: a traditional character — 国 asked in its traditional form, written as 國", seconds: 18,
    async run(ctx) {
      await ctx.wait(1.2);
      await ctx.tool("show_stroke_animation", { text: "国", form: "traditional" });
      await ctx.film("writing", 15);
      await ctx.shot("written");
      await ctx.tool("show_stroke_animation", { text: "永", highlight: "radical" });
      await ctx.wait(9); await ctx.shot("radical");
      await ctx.tool("clear_presentation");
      await ctx.wait(1);
    },
  },
  {
    name: "en-upper", title: "v0.4.4 Demo 6: uppercase manuscript letters (A B C)", seconds: 16,
    async run(ctx) {
      await ctx.wait(1.2);
      await ctx.tool("show_stroke_animation", { text: "ABC", presentation: "body" });
      await ctx.film("writing", 12.5);
      await ctx.shot("written");
    },
  },
  {
    name: "en-lower", title: "v0.4.4 Demo 7: lowercase manuscript letters (a b g)", seconds: 16,
    async run(ctx) {
      await ctx.wait(1.2);
      await ctx.tool("show_stroke_animation", { text: "abg", presentation: "body" });
      await ctx.film("writing", 12.5);
      await ctx.shot("written");
    },
  },
  {
    name: "en-word", title: "v0.4.4 Demo 8: a word — Hello — letter by letter, with the reference card", seconds: 20,
    async run(ctx) {
      await ctx.wait(1.2);
      await ctx.tool("show_stroke_animation", { text: "Hello" });
      await ctx.film("writing", 16);
      await ctx.shot("written");
      await ctx.tool("clear_presentation");
      await ctx.wait(1);
    },
  },
  {
    name: "clef-writing", title: "v0.4.4 Demo 9: how to draw a treble clef — the handwriting, beside the engraved clef", seconds: 14,
    async run(ctx) {
      await ctx.wait(1.2);
      await ctx.tool("show_stroke_animation", { text: "treble clef" });
      await ctx.film("writing", 10);
      await ctx.shot("written");
      await ctx.tool("clear_presentation");
      await ctx.wait(1);
    },
  },
  {
    name: "notation", title: "v0.4.4 Demo 10: introductory notation — a 4/4 bar of four quarter notes, played; a tie; a G major key signature; dynamics", seconds: 26,
    async run(ctx) {
      await ctx.wait(1.2);
      await ctx.tool("show_music", { title: "A 4/4 measure", time: "4/4", notes: [{ pitch: "C5", label: "1" }, { pitch: "B4", label: "2" }, { pitch: "A4", label: "3" }, { pitch: "G4", label: "4" }], highlight: [{ time: true }], play: true, tempo: 72 });
      await ctx.film("measure", 5);
      await ctx.shot("measure");
      for (const concept of ["tie", "key signature", "dynamics", "repeat sign", "alto clef"]) {
        await ctx.tool("show_music", { concept });
        await ctx.wait(2.6); await ctx.shot(concept.replace(/ /g, "-"));
      }
      await ctx.tool("clear_presentation");
      await ctx.wait(1);
    },
  },
  {
    name: "compare-walk", title: "v0.4.4 Demo 11: walking (the same scene runs on v0.4.3's Figure 2.0 for the comparison)", seconds: 12,
    async run(ctx) {
      await ctx.wait(1);
      await ctx.tool("play_animation", { demo: "walk-and-stop" });
      await ctx.film("walk", 8.2);
      await ctx.wait(2);
    },
  },
  {
    name: "figure-thinking", title: "v0.4.4 Demo 12: thinking — notices a question, pauses, hand to chin, gets it", seconds: 14,
    async run(ctx) {
      await ctx.wait(1);
      await ctx.tool("play_animation", { demo: "thinking" });
      await ctx.film("thinking", 11.5);
      await ctx.wait(2);
    },
  },
  {
    name: "figure-exploring", title: "v0.4.4 Demo 13: exploring — notices a box, approaches, examines it, touches it, watches it react", seconds: 19,
    async run(ctx) {
      await ctx.wait(1);
      await ctx.tool("play_animation", { demo: "exploring" });
      await ctx.film("exploring", 16);
      await ctx.wait(2);
    },
  },
  {
    name: "compare-jump", title: "v0.4.4 Demo 14: jump over a box (the same scene runs on v0.4.3's Figure 2.0 for the comparison)", seconds: 12,
    async run(ctx) {
      await ctx.wait(1);
      await ctx.tool("play_animation", { demo: "jump-over-obstacle" });
      await ctx.film("jump", 8);
      await ctx.wait(2);
    },
  },
  {
    name: "v44-transitions", title: "v0.4.4 Demo 15: transitions — the sphere writes, becomes the figure, and is Aion again", seconds: 30,
    async run(ctx) {
      await ctx.wait(1.5);
      await ctx.tool("show_stroke_animation", { text: "永", presentation: "body", speed: "fast" });
      await ctx.film("writing", 9);
      await ctx.tool("clear_presentation");
      await ctx.film("to-sphere", 2.5);
      await ctx.tool("play_animation", { demo: "explain-diagram" });
      await ctx.film("explaining", 12);
      await ctx.film("back", 3);
      await ctx.shot("sphere-again");
    },
  },
  {
    name: "stroke-yong", title: "v0.4.3 Demo 4: 永 (eternity) written stroke by stroke; repeat the third stroke; slower; complete", seconds: 40,
    async run(ctx) {
      await ctx.wait(1.5);
      await ctx.tool("show_stroke_animation", { symbol: "eternity" });
      await ctx.wait(2.2); await ctx.shot("formed");
      await ctx.wait(1.2);
      await ctx.film("writing", 9.5);
      await ctx.wait(0.8); await ctx.shot("written");
      await ctx.tool("control_animation", { action: "repeat", stroke: 3 });
      await ctx.wait(0.9); await ctx.shot("third-stroke");
      await ctx.wait(2);
      await ctx.tool("control_animation", { action: "replay", speed: "slow" });
      await ctx.wait(3.5); await ctx.shot("slow");
      await ctx.tool("control_animation", { action: "pause" });
      await ctx.wait(1); await ctx.shot("paused");
      await ctx.tool("control_animation", { action: "complete" });
      await ctx.wait(1.5); await ctx.shot("complete");
      await ctx.tool("clear_presentation");
      await ctx.wait(2.5);
    },
  },
  {
    name: "stroke-letters", title: "v0.4.3 Demo 5: handwriting paths for A and g, and the digit 5", seconds: 40,
    async run(ctx) {
      await ctx.wait(1.5);
      await ctx.tool("show_stroke_animation", { symbol: "A", presentation: "body" });
      await ctx.film("A", 9);
      await ctx.shot("A");
      await ctx.tool("show_stroke_animation", { symbol: "g" });
      await ctx.wait(9.5); await ctx.shot("g");
      await ctx.tool("show_stroke_animation", { symbol: "5", speed: "fast" });
      await ctx.wait(6); await ctx.shot("5");
      await ctx.tool("clear_presentation");
      await ctx.wait(2.5);
    },
  },
  {
    name: "stroke-clef", title: "v0.4.3 Demo 6: how to draw a treble clef (one stroke from the G line), then a sharp", seconds: 30,
    async run(ctx) {
      await ctx.wait(1.5);
      await ctx.tool("show_stroke_animation", { symbol: "treble clef" });
      await ctx.film("treble-clef", 9.5);
      await ctx.shot("treble-clef");
      await ctx.tool("show_stroke_animation", { symbol: "sharp" });
      await ctx.wait(9); await ctx.shot("sharp");
      await ctx.tool("clear_presentation");
      await ctx.wait(2.5);
    },
  },
  // ── v0.4.5: Interactive Cards & Spatial Applications ──────────────────────────────────────────────────────────
  ...cardDemos(),
  // ── v0.5: the Generative Visual Engine ────────────────────────────────────────────────────────────────────────
  ...sceneDemos(),
);

/**
 * v0.5 demos: generated scenes, filmed from the real renderer. Every scene is a Scene IR document from
 * tests/fixtures/scenes (what Codex writes), sent through the real MCP tools; nothing here is a scene-specific application.
 */
function sceneDemos(): Demo[] {
  const WIDE = { width: 1280, height: 800 };
  const scene = (file: string) => JSON.parse(readFileSync(join(REPO_ROOT, "tests", "fixtures", "scenes", file), "utf8")) as Record<string, unknown>;
  const built = async (ctx: DemoContext, ms = 12_000) => {
    for (let waited = 0; waited < ms; waited += 100) { const c = ctx.hub.snapshot().card; if (c?.scene?.rendered && c.scene.rendered.revision >= c.scene.revision) return; await ctx.wait(0.1); }
  };
  const body = async (ctx: DemoContext) => (await ctx.page.locator("#workspace .ws-body").boundingBox())!;
  const patch = (ctx: DemoContext, ops: unknown[]) => ctx.tool("control_interactive_card", { action: "patch", patch: ops });
  return [
    {
      name: "scene-solar", title: "v0.5 Demo A: \"Create a 3D solar system with the Sun and eight planets\" — generated from Scene IR, hybrid, rotated and zoomed", seconds: 26, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(1.5);
        await ctx.tool("show_interactive_card", { app: "generative-scene", scene: scene("solar-system.json") });
        await built(ctx);
        await ctx.film("generated", 5);
        await ctx.shot("generated");
        const b = await body(ctx);
        await ctx.page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.75);
        await ctx.page.mouse.down();
        const moves = (async () => { for (let i = 1; i <= 50; i++) { await ctx.page.mouse.move(b.x + b.width * (0.5 + i * 0.006), b.y + b.height * (0.75 - i * 0.006)); await ctx.wait(0.04); } await ctx.page.mouse.up(); })();
        await ctx.film("rotate", 2.4);
        await moves;
        await ctx.page.mouse.wheel(0, -500);
        await ctx.film("zoom", 2.5);
        await ctx.shot("rotated");
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(1.5);
      },
    },
    {
      name: "scene-edits", title: "v0.5 Demo B: Earth three times larger, Mars stopped, orbits blue, resumed — one scene, patched in place", seconds: 30, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(1.5);
        await ctx.tool("show_interactive_card", { app: "generative-scene", scene: scene("solar-system.json") });
        await built(ctx);
        await ctx.film("1-start", 2);
        await patch(ctx, [{ op: "transform", id: "earth", scaleBy: 3 }]);
        await ctx.film("2-earth-x3", 2.5);
        await patch(ctx, [{ op: "update-animation", id: "orbit-mars", set: { paused: true } }, { op: "update-animation", id: "spin-mars", set: { paused: true } }]);
        await ctx.film("3-mars-stopped", 3);
        await patch(ctx, [{ op: "material", id: "orbit", set: { color: "blue" } }]);
        await ctx.film("4-orbits-blue", 2.5);
        await ctx.shot("edited");
        await patch(ctx, [{ op: "update-animation", id: "orbit-mars", set: { paused: false } }, { op: "update-animation", id: "spin-mars", set: { paused: false } }]);
        await ctx.film("5-resumed", 3);
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(1.5);
      },
    },
    {
      name: "scene-select", title: "v0.5 Demo F + H: click the Sun, \"move this object to the left and make it larger\", then undo and redo", seconds: 26, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(1.5);
        await ctx.tool("show_interactive_card", { app: "generative-scene", scene: scene("solar-system.json") });
        await built(ctx);
        await ctx.tool("control_interactive_card", { action: "pause" });
        await ctx.wait(1.5);
        const b = await body(ctx);
        await ctx.page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
        await ctx.film("1-selected", 2);
        await ctx.shot("selected");
        await ctx.tool("inspect_interactive_card");
        await ctx.tool("control_interactive_card", { action: "resume" });
        await patch(ctx, [{ op: "transform", id: "$selected", translate: [-3, 0, 0], scaleBy: 1.5 }]);
        await ctx.film("2-moved", 3);
        await ctx.shot("moved");
        await ctx.tool("control_interactive_card", { action: "undo" });
        await ctx.film("3-undo", 2.5);
        await ctx.tool("control_interactive_card", { action: "redo" });
        await ctx.film("4-redo", 2.5);
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(1.5);
      },
    },
    {
      name: "scene-time", title: "v0.5 Demo C: \"Visualize the passage of time\" (body) → \"an interactive 3D timeline\" (card) → \"add the major geological periods\"", seconds: 34, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(1.5);
        await ctx.tool("show_interactive_card", { app: "generative-scene", scene: scene("passage-of-time.json") });
        await ctx.wait(2);
        await ctx.film("1-body", 4);
        await ctx.shot("body");
        await ctx.tool("show_interactive_card", { app: "generative-scene", scene: scene("deep-time-timeline.json") });
        await built(ctx);
        await ctx.film("2-timeline", 4);
        await ctx.shot("timeline");
        await ctx.tool("control_interactive_card", { action: "patch", patch: JSON.parse(readFileSync(join(REPO_ROOT, "tests", "fixtures", "scenes", "geological-periods.patch.json"), "utf8")) });
        await ctx.film("3-periods", 4);
        await ctx.tool("control_interactive_card", { action: "select", value: "jurassic" });
        await ctx.film("4-jurassic", 2);
        await ctx.shot("periods");
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(1.5);
      },
    },
    {
      name: "scene-field", title: "v0.5 Demo D: a simple animated three-phase magnetic field (illustrative, says so)", seconds: 18, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(1.5);
        await ctx.tool("show_interactive_card", { app: "generative-scene", scene: scene("three-phase-field.json") });
        await built(ctx);
        await ctx.film("rotating-field", 6);
        await ctx.shot("field");
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(1.5);
      },
    },
    {
      name: "scene-buck", title: "v0.5 Demo E: an animated conceptual buck converter (switching sequence and energy transfer; not a simulation)", seconds: 18, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(1.5);
        await ctx.tool("show_interactive_card", { app: "generative-scene", scene: scene("buck-converter.json") });
        await built(ctx);
        await ctx.film("switching", 6);
        await ctx.shot("buck");
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(1.5);
      },
    },
    {
      name: "scene-gears", title: "v0.5: two meshing gears (one drives the other at 2:1) and a bead following a curve", seconds: 14, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(1.5);
        await ctx.tool("show_interactive_card", { app: "generative-scene", scene: scene("gear-train.json") });
        await built(ctx);
        await ctx.film("gears", 5);
        await ctx.shot("gears");
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(1.5);
      },
    },
  ];
}

/** v0.4.5 demos: the interactive cards, filmed from the real renderer (the card's sandboxed frame included). */
function cardDemos(): Demo[] {
  const WIDE = { width: 1280, height: 800 };
  const body = async (ctx: DemoContext) => (await ctx.page.locator("#workspace .ws-body").boundingBox())!;
  const ready = async (ctx: DemoContext, ms = 10_000) => {
    for (let waited = 0; waited < ms; waited += 100) { const c = ctx.hub.snapshot().card; if (c && (c.lifecycle === "active" || c.lifecycle === "paused") && Object.keys(c.state).length) return; await ctx.wait(0.1); }
  };
  const drag = async (ctx: DemoContext, from: [number, number], to: [number, number], steps = 40, button: "left" | "right" = "left") => {
    const b = await body(ctx);
    await ctx.page.mouse.move(b.x + b.width * from[0], b.y + b.height * from[1]);
    await ctx.page.mouse.down({ button });
    for (let i = 1; i <= steps; i++) { await ctx.page.mouse.move(b.x + b.width * (from[0] + (to[0] - from[0]) * i / steps), b.y + b.height * (from[1] + (to[1] - from[1]) * i / steps)); await ctx.wait(0.03); }
    await ctx.page.mouse.up({ button });
  };
  const click = async (ctx: DemoContext, x = 0.5, y = 0.5) => { const b = await body(ctx); await ctx.page.mouse.click(b.x + b.width * x, b.y + b.height * y); };
  return [
    {
      name: "card-earth-compact", title: "v0.4.5 Deliverable 1: the Earth–Moon card, compact, beside Aion", seconds: 14, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(2);
        await ctx.tool("show_interactive_card", { app: "earth-moon", layout: "compact" });
        await ready(ctx);
        await ctx.film("compact", 5);
        await ctx.shot("compact");
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(2);
      },
    },
    {
      name: "card-earth-expanded", title: "v0.4.5 Deliverable 2: the Earth–Moon expanded workspace (Aion in its strip beside it)", seconds: 14, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(2);
        await ctx.tool("show_interactive_card", { app: "earth-moon", settings: { teaching: true } });
        await ready(ctx);
        await ctx.film("expanded", 5);
        await ctx.shot("expanded");
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(2);
      },
    },
    {
      name: "card-earth-fullscreen", title: "v0.4.5 Deliverable 3: fullscreen — the card fills Aion's space; the card's own button enters browser fullscreen; Esc leaves", seconds: 18, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(2);
        await ctx.tool("show_interactive_card", { app: "earth-moon", layout: "expanded" });
        await ready(ctx);
        await ctx.wait(1);
        await ctx.page.locator("#workspace .ws-fullscreen").click();
        await ctx.film("fullscreen", 4);
        await ctx.shot("fullscreen");
        await ctx.page.keyboard.press("Escape");
        await ctx.wait(0.4);
        await ctx.page.locator("#workspace .ws-bar").click({ position: { x: 40, y: 12 } });
        await ctx.page.keyboard.press("Escape");
        await ctx.film("leave", 2.5);
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(2);
      },
    },
    {
      name: "card-earth-rotate", title: "v0.4.5 Deliverable 4: turning the camera around the Earth–Moon system with the mouse", seconds: 16, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(2);
        await ctx.tool("show_interactive_card", { app: "earth-moon", settings: { speed: 0.5 } });
        await ready(ctx);
        await ctx.wait(1);
        const filming = ctx.film("rotate", 6);
        await drag(ctx, [0.35, 0.55], [0.7, 0.42], 60);
        await drag(ctx, [0.6, 0.4], [0.45, 0.62], 50);
        await filming;
        await ctx.shot("rotated");
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(2);
      },
    },
    {
      name: "card-earth-orbit", title: "v0.4.5 Deliverable 5: the orbit — the Moon turns once per orbit, so its marked near side keeps facing Earth; then a Moon that does not rotate", seconds: 30, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(2);
        await ctx.tool("show_interactive_card", { app: "earth-moon", settings: { teaching: true, speed: 5, view: "top" } });
        await ready(ctx);
        await ctx.film("synchronous", 6);
        await ctx.shot("synchronous");
        await ctx.tool("control_interactive_card", { action: "compare-no-rotation", value: true });
        await ctx.film("no-rotation", 6);
        await ctx.shot("no-rotation");
        await ctx.tool("control_interactive_card", { action: "compare-no-rotation", value: false });
        await ctx.tool("control_interactive_card", { action: "pause" });
        await ctx.wait(1); await ctx.shot("paused");
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(2);
      },
    },
    {
      name: "card-earth-select", title: "v0.4.5 Deliverable 6: clicking Earth selects it (its properties appear, Aion can inspect it); focus on the Moon and select it", seconds: 22, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(2);
        await ctx.tool("show_interactive_card", { app: "earth-moon", settings: { speed: 0.3 } });
        await ready(ctx);
        const filming = ctx.film("select", 9);
        await ctx.wait(1.5);
        await click(ctx);
        await ctx.wait(2.5);
        await ctx.tool("control_interactive_card", { action: "focus", value: "moon" });
        await ctx.wait(2.5);
        await click(ctx);
        await filming;
        await ctx.shot("moon-selected");
        ctx.log((await ctx.tool("inspect_interactive_card")).slice(0, 160));
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(2);
      },
    },
    {
      name: "card-cad-load", title: "v0.4.5 Deliverable 7: \"Show me the transformer model\" — the CAD viewer loads the bundled GLB", seconds: 12, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(2);
        const filming = ctx.film("load", 5);
        await ctx.tool("show_interactive_card", { app: "cad-viewer", model: "transformer" });
        await filming;
        await ctx.shot("loaded");
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(2);
      },
    },
    {
      name: "card-cad-navigate", title: "v0.4.5 Deliverable 8: rotate, zoom and pan the transformer", seconds: 16, viewport: WIDE,
      async run(ctx) {
        await ctx.tool("show_interactive_card", { app: "cad-viewer", model: "transformer" });
        await ready(ctx);
        await ctx.wait(1);
        const filming = ctx.film("navigate", 8);
        await drag(ctx, [0.55, 0.55], [0.75, 0.45], 50);
        const b = await body(ctx);
        await ctx.page.mouse.move(b.x + b.width * 0.62, b.y + b.height * 0.5);
        for (let i = 0; i < 12; i++) { await ctx.page.mouse.wheel(0, -120); await ctx.wait(0.08); }
        await drag(ctx, [0.62, 0.5], [0.55, 0.56], 30, "right");
        await ctx.wait(1);
        for (let i = 0; i < 12; i++) { await ctx.page.mouse.wheel(0, 120); await ctx.wait(0.08); }
        await filming;
        await ctx.shot("navigated");
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(2);
      },
    },
    {
      name: "card-cad-select", title: "v0.4.5 Deliverable 9: clicking the magnetic core — highlighted, named, its metadata shown, and inspectable by Codex", seconds: 16, viewport: WIDE,
      async run(ctx) {
        await ctx.tool("show_interactive_card", { app: "cad-viewer", model: "transformer" });
        await ready(ctx);
        await ctx.tool("control_interactive_card", { action: "set-view", value: "left" });
        await ctx.wait(1.4);
        const filming = ctx.film("select", 6);
        await ctx.wait(0.8);
        await click(ctx);
        await ctx.wait(1.2);
        await ctx.tool("control_interactive_card", { action: "set-view", value: "iso" });
        await filming;
        await ctx.shot("core-selected");
        ctx.log((await ctx.tool("inspect_interactive_card")).slice(0, 200));
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(2);
      },
    },
    {
      name: "card-cad-visibility", title: "v0.4.5 Deliverable 10: \"Hide the winding\", isolate the core, show everything again", seconds: 20, viewport: WIDE,
      async run(ctx) {
        await ctx.tool("show_interactive_card", { app: "cad-viewer", model: "transformer" });
        await ready(ctx);
        const filming = ctx.film("visibility", 9);
        await ctx.wait(1);
        await ctx.tool("control_interactive_card", { action: "hide", value: "assembly/windings" });
        await ctx.wait(2);
        await ctx.tool("control_interactive_card", { action: "isolate", value: "assembly/core" });
        await ctx.wait(2);
        await ctx.tool("control_interactive_card", { action: "show-all" });
        await filming;
        await ctx.shot("restored");
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(2);
      },
    },
    {
      name: "card-figure", title: "v0.4.5 Deliverable 11: Aion's figure beside an interactive card — it steps aside and points to the card, then to the selected Earth", seconds: 22, viewport: WIDE,
      async run(ctx) {
        await ctx.tool("set_body_form", { body: "figure" });
        await ctx.wait(3);
        const filming = ctx.film("figure", 11);
        await ctx.tool("show_interactive_card", { app: "earth-moon", settings: { speed: 0.3 } });
        await ready(ctx);
        await ctx.wait(3);
        await click(ctx);
        await ctx.wait(3);
        await filming;
        await ctx.shot("figure-beside");
        await ctx.tool("control_interactive_card", { action: "close" });
        await ctx.wait(3);
      },
    },
    {
      name: "card-transitions", title: "v0.4.5 Deliverable 12: opening and closing — Aion steps aside, the card opens, closes, Aion returns; then the CAD viewer", seconds: 26, viewport: WIDE,
      async run(ctx) {
        await ctx.wait(2);
        const filming = ctx.film("transitions", 16);
        await ctx.wait(1);
        await ctx.tool("show_interactive_card", { app: "earth-moon", layout: "compact" });
        await ctx.wait(3.5);
        await ctx.tool("control_interactive_card", { action: "expand" });
        await ctx.wait(2.5);
        await ctx.page.locator("#workspace .ws-close").click();
        await ctx.wait(3);
        await ctx.tool("show_interactive_card", { app: "cad-viewer", model: "transformer" });
        await ctx.wait(3);
        await ctx.tool("control_interactive_card", { action: "close" });
        await filming;
        await ctx.wait(2);
      },
    },
  ];
}


DEMOS.push(
  {
    name: "figure-jump", title: "v0.4.3 Demo 7: \"Show a stick figure jumping over a box\" — a short particle action sequence", seconds: 16,
    async run(ctx) {
      await ctx.wait(1.5); await ctx.shot("sphere");
      await ctx.tool("play_animation", { demo: "jump-over-obstacle" });
      await ctx.film("jump", 8.5);
      await ctx.wait(3.5); await ctx.shot("back");
    },
  },
  {
    name: "figure-demos", title: "v0.4.3: the five action sequences (walk and stop, jump, pick up, explain a diagram, surprised reaction)", seconds: 70,
    async run(ctx) {
      await ctx.wait(1.5);
      for (const demo of ["walk-and-stop", "pick-up-object", "explain-diagram", "surprised-reaction"]) {
        await ctx.tool("play_animation", { demo });
        await ctx.film(demo, demo === "explain-diagram" ? 12.5 : 9.5);
        await ctx.wait(3);
      }
    },
  },
  {
    name: "figure-transition", title: "v0.4.3 Demo 8: sphere → figure performs → sphere; figure body → performs → back to its place; replay at half speed", seconds: 50,
    async run(ctx) {
      await ctx.wait(1.5);
      await ctx.tool("play_animation", { sequence: { title: "Wave and jump", start: { x: 0.4 }, actions: [{ do: "gesture", name: "wave" }, { do: "jump" }] } });
      await ctx.film("from-sphere", 9.5);
      await ctx.wait(2.5);
      await ctx.tool("set_body_form", { body: "figure" });
      await ctx.wait(3);
      await ctx.tool("play_animation", { demo: "walk-and-stop" });
      await ctx.film("from-figure", 11);
      await ctx.tool("play_animation", { demo: "jump-over-obstacle", speed: "slow" });
      await ctx.wait(5); await ctx.shot("slow");
      await ctx.tool("control_animation", { action: "pause" });
      await ctx.wait(1); await ctx.shot("paused");
      await ctx.tool("control_animation", { action: "resume" });
      await ctx.wait(9);
      await ctx.tool("set_body_form", { body: "sphere" });
      await ctx.wait(3);
    },
  },
  {
    name: "local-portrait", title: "v0.4.3 Demo 2: a photograph on this machine as a heritage portrait; classic on request; a local landscape stays a picture", seconds: 40,
    async run(ctx) {
      const found = await cachedPortrait("Nikola Tesla");
      const dir = mkdtempSync(join(tmpdir(), "aion-local-"));
      const photo = join(dir, `tesla.${found.mime === "image/png" ? "png" : found.mime === "image/webp" ? "webp" : "jpg"}`);
      writeFileSync(photo, found.bytes);
      await ctx.wait(1.5);
      await ctx.tool("show_portrait", { source: photo, person: "Nikola Tesla" });
      await ctx.wait(4); await ctx.shot("heritage");
      await ctx.tool("show_image", { source: photo, intent: "portrait", style: "classic", alt: "Nikola Tesla" });
      await ctx.wait(4.5); await ctx.shot("classic");
      // The same file without portrait intent is shown as it is: a card, never an oval.
      await ctx.tool("show_image", { source: photo, alt: "a photograph (no portrait intent)" });
      await ctx.wait(4); await ctx.shot("no-intent");
      await ctx.tool("clear_presentation");
      await ctx.wait(2.5);
      rmSync(dir, { recursive: true, force: true });
    },
  },
  {
    name: "storyteller", title: "v0.4.3 Demo 3: storytelling visuals — Tesla's heritage portrait, where he was born and where he arrived, a year", seconds: 40,
    async run(ctx) {
      await ctx.wait(1.5);
      await ctx.tool("show_portrait", { person: "Nikola Tesla" });
      await ctx.wait(5); await ctx.shot("portrait");
      await ctx.tool("show_map", { region: "Europe", markers: [{ place: "Smiljan", label: "Smiljan · 1856" }, { place: "Graz" }, { place: "Prague" }, { place: "Budapest" }, { place: "Paris" }] });
      await ctx.wait(5); await ctx.shot("europe");
      await ctx.tool("show_map", { region: "United States", markers: [{ place: "New York", label: "New York · 1884", highlight: true }, { place: "Colorado Springs" }] });
      await ctx.wait(5); await ctx.shot("new-york");
      await ctx.tool("show_text", { title: "1884", text: "Tesla arrives in New York and goes to work at Edison's Machine Works." });
      await ctx.wait(4); await ctx.shot("year");
      await ctx.tool("clear_presentation");
      await ctx.wait(2.5);
    },
  },
);

/** Demos register here as they are built (later phases append to DEMOS). */
export const demos = DEMOS;

async function runDemo(browser: Browser, demo: Demo) {
  const home = mkdtempSync(join(tmpdir(), "aion-showcase-"));
  let signal = "music";
  // Sound demos use a stand-in for the macOS bridge app (real socket, real analysis, generated sound).
  const hub = new PresenceHub({
    home, port: 0, page: () => readFileSync(pagePath, "utf8"),
    bridge: { locate: () => "stand-in", isMac: true, macosVersion: 15, launch: (_app, args) => spawn(process.execPath, ["--import", "tsx", join(REPO_ROOT, "scripts", "lib", "fakeBridge.ts"), ...args], { stdio: "ignore", env: { ...process.env, AION_FAKE_SIGNAL: signal } }) },
  });
  await hub.start();
  hub.apply({ type: "open", greet: false });
  const videoDir = mkdtempSync(join(tmpdir(), "aion-video-"));
  const viewport = demo.viewport ?? VIEWPORT;
  const context: BrowserContext = await browser.newContext({ viewport, recordVideo: { dir: videoDir, size: viewport } });
  await context.grantPermissions(["microphone"]);
  const page = await context.newPage();
  const started = Date.now();
  // The real MCP server, connected to this showcase's hub through its runtime directory (as a second Codex session would).
  const aion = await connectAion({ home, resolver });
  const log = (text: string) => console.log(`    ${((Date.now() - started) / 1000).toFixed(1).padStart(5)} s  ${text}`);
  if (args.includes("--console")) {
    page.on("console", message => log(`console ${message.type()}: ${message.text().slice(0, 600)}`));
    page.on("pageerror", error => log(`page error: ${error.message.slice(0, 400)}`));
    // Why a WebGPU device was lost, and the errors nothing caught.
    await page.addInitScript(`(() => { if (typeof GPUAdapter === "undefined") return; const request = GPUAdapter.prototype.requestDevice;
      GPUAdapter.prototype.requestDevice = async function (...a) { const d = await request.apply(this, a);
        d.lost.then(i => console.warn("WebGPU device lost: " + i.reason + " — " + i.message));
        d.addEventListener("uncapturederror", e => console.warn("WebGPU error: " + e.error.message)); return d; }; })()`);
  }
  await page.goto(`${hub.surfaceUrl}&debug=1${demo.speech ? "" : "&mic=0"}${canvas ? "&renderer=canvas" : ""}`);
  await page.addStyleTag({ content: "#debug { display: none !important; }" });
  const ctx: DemoContext = {
    hub, page, log, bridgeSignal: next => { signal = next; },
    apply: command => { hub.apply(command); },
    wait: seconds => new Promise(resolve => setTimeout(resolve, seconds * 1000)),
    shot: async moment => { await page.screenshot({ path: join(OUT, `${demo.name}${canvas ? "-canvas" : ""}-${moment}.png`) }); log(`📷 ${moment}`); },
    portrait: async person => {
      const found = await cachedPortrait(person);
      return { media: hub.addMedia(found.bytes, found.mime), alt: found.label, width: found.width, height: found.height };
    },
    view: expression => page.evaluate(`(() => { const v = window.aionPresence; return ${expression}; })()`),
    tool: async (name, args = {}) => {
      const result = await aion.call(name, args) as { isError?: boolean; content: { text: string }[] };
      const text = result.content.map(item => item.text).join(" ");
      log(`${result.isError ? "✗" : "→"} ${name} ${JSON.stringify(args)}: ${text.slice(0, 150)}`);
      return text;
    },
    film: async (clip, seconds, area) => {
      const dir = join(OUT, "frames", `${demo.name}${canvas ? "-canvas" : ""}-${clip}`);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      const times: number[] = [];
      const start = Date.now();
      while (Date.now() - start < seconds * 1000) {
        times.push(Date.now() - start);
        await page.screenshot({ path: join(dir, `${String(times.length).padStart(4, "0")}.jpg`), type: "jpeg", quality: 88, ...(area ? { clip: area } : {}) });
      }
      const durations = times.map((at, k) => (times[k + 1] ?? Date.now() - start) - at);
      writeFileSync(join(dir, "timing.json"), JSON.stringify(durations));
      log(`🎞  ${clip}: ${times.length} frames in ${seconds} s`);
    },
  };
  console.log(`  ${demo.name}: ${demo.title}`);
  try { await demo.run(ctx); } finally {
    await aion.close();
    const video = page.video();
    await context.close();
    const path = await video?.path();
    if (path && existsSync(path)) renameSync(path, join(OUT, `${demo.name}${canvas ? "-canvas" : ""}.webm`));
    rmSync(videoDir, { recursive: true, force: true });
    await hub.stop();
  }
}

if (process.argv[1]?.endsWith("showcase.ts")) {
  if (args.includes("--list")) { for (const demo of DEMOS) console.log(`${demo.name.padEnd(18)} ${demo.title}`); process.exit(0); }
  if (!chromePath) { console.log("showcase: no Chrome found (set CHROME_PATH)"); process.exit(1); }
  if (!existsSync(pagePath)) { console.error("showcase: run npm run build first"); process.exit(1); }
  mkdirSync(OUT, { recursive: true });
  const chosen = args.filter(arg => !arg.startsWith("--"));
  const selected = chosen.length ? DEMOS.filter(demo => chosen.includes(demo.name)) : DEMOS;
  if (!selected.length) { console.error(`showcase: no demo named ${chosen.join(", ")} (see --list)`); process.exit(1); }
  const speech = join(mkdtempSync(join(tmpdir(), "aion-speech-")), "speech.wav");
  speechWav(speech, { lead: 3, phrases: 6, tail: 4 });
  // (Off a Mac: Chrome's software WebGPU adapter, as in scripts/smoke.ts.)
  const gpu = process.platform === "darwin" ? ["--enable-unsafe-webgpu", "--use-angle=metal"]
    : ["--enable-unsafe-webgpu", "--enable-features=Vulkan", "--use-vulkan=swiftshader", "--use-angle=swiftshader", "--use-webgpu-adapter=swiftshader", "--ignore-gpu-blocklist"];
  const flags = [...gpu, "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${speech}`, "--autoplay-policy=no-user-gesture-required"];
  const browser = await chromium.launch({ executablePath: chromePath, headless: !headed, args: flags });
  for (const demo of selected) await runDemo(browser, demo);
  await browser.close();
  console.log(`\nshowcase: ${selected.length} demo(s) in ${OUT}`);
}
