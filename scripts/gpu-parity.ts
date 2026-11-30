import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { join } from "node:path";
import { REPO_ROOT } from "./lib/pluginPackage";
import type { ParityCase } from "./lib/gpuParityPage";

/**
 * `npm run gpu:parity`: the eyes' (and their face's) position on the GPU against its CPU reference.
 *
 * The particle body is placed by TSL that the WebGPU compute stage and the material evaluate (render/physics/eyes.ts);
 * the canvas fallback, the tests and the documentation use the CPU reference (core/eyes/layout.ts `eyesPoint`). They
 * are meant to be the identical expression. This runs the TSL as a real WebGPU compute shader in Chrome over real
 * bindings and live parameters (every expression, every head shape, speaking, a face growing) and compares each grain.
 * Nothing is drawn, so it also works where WebGPU cannot present to a canvas — a container with only Chrome's
 * software adapter, where the smoke run's "auto" renderer falls back to the canvas renderer.
 *
 *   npm run gpu:parity                 (CHROME_PATH overrides the browser; AION_SMOKE_GPU its GPU flags)
 */
// World units. Chrome's software adapter computes sin and cos to about 1e-4, which shows wherever a shape is tilted
// (up to 2.1e-4 at the tip of a star half-way through a spin); a formula that differed would be off by hundredths.
const TOLERANCE = { position: 5e-4, tone: 2e-3, grain: 1e-4 };
const chromePath = process.env.CHROME_PATH ?? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
if (!chromePath) { console.error("gpu:parity needs Chrome (set CHROME_PATH)."); process.exit(1); }
const flags = process.env.AION_SMOKE_GPU?.split(" ").filter(Boolean)
  ?? (process.platform === "darwin" ? ["--enable-unsafe-webgpu", "--use-angle=metal"]
    : ["--enable-unsafe-webgpu", "--enable-features=Vulkan", "--use-vulkan=swiftshader", "--use-angle=swiftshader", "--use-webgpu-adapter=swiftshader", "--ignore-gpu-blocklist"]);

const bundle = await build({ entryPoints: [join(REPO_ROOT, "scripts", "lib", "gpuParityPage.ts")], bundle: true, format: "iife", platform: "browser", target: "es2022", write: false, logLevel: "silent" });
const script = bundle.outputFiles[0].text;
const server = createServer((request, response) => {
  if (request.url === "/page.js") { response.setHeader("content-type", "text/javascript"); response.end(script); return; }
  response.setHeader("content-type", "text/html");
  response.end("<!doctype html><meta charset=utf-8><title>gpu parity</title><script src=/page.js></script>");
});
await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
const url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}/`;
const browser = await chromium.launch({ executablePath: chromePath, headless: true, args: flags });
let failed = 0;
try {
  const page = await browser.newPage();
  page.on("pageerror", error => console.error(`page error: ${error.message}`));
  await page.goto(url);
  const result = await page.evaluate("window.aionGpuParity(6000)") as { adapter: string; cases: ParityCase[] };
  console.log(`gpu:parity — the eyes' TSL as a WebGPU compute shader against eyesPoint(), 6,000 grains a case (adapter: ${result.adapter})`);
  for (const c of result.cases) {
    const ok = c.position <= TOLERANCE.position && c.tone <= TOLERANCE.tone && c.grain <= TOLERANCE.grain;
    if (!ok) failed++;
    console.log(`  ${ok ? "✓" : "✗"} ${c.name.padEnd(34)} position ${c.position.toExponential(1)}  tone ${c.tone.toExponential(1)}  grain ${c.grain.toExponential(1)}`);
  }
  const worst = (key: "position" | "tone" | "grain") => Math.max(...result.cases.map(c => c[key]));
  console.log(`${result.cases.length} cases; worst difference: position ${worst("position").toExponential(1)} (world units), tone ${worst("tone").toExponential(1)}, grain ${worst("grain").toExponential(1)}`);
} catch (error) {
  failed++;
  console.error(`gpu:parity could not run: ${error instanceof Error ? error.message : String(error)}`);
} finally { await browser.close(); server.close(); }
if (failed) { console.error(`${failed} case(s) differ between the GPU and the CPU reference.`); process.exit(1); }
