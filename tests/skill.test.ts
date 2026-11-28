import assert from "node:assert/strict";
import { CAD_ACTIONS } from "../src/host/cad/commands";
import { SIM_ACTIONS } from "../src/host/sim/commands";
import { test } from "node:test";
import { discoverSkills } from "../scripts/lib/pluginPackage";
import { greetingLine, greetingLineChinese, ONBOARDING_EXAMPLES, onboardingGuidance, onboardingLine } from "../src/core/guidance";
import { AION_IDENTITY } from "../src/core/identity";
import { ACTIVITY_STATES } from "../src/core/state";
import { TOOL_DESCRIPTIONS, TOOL_NAMES } from "../src/host/mcp/server";
import * as schemas from "../src/host/schemas";
import { visualForms } from "../src/visual/forms";

const skill = discoverSkills().find(item => item.name === "aion-presence")!;
/** v0.9.3: the main file and the references it sends the agent to (the detail of each domain lives there). */
const everything = [skill.body, ...skill.references.map(reference => reference.text)].join("\n");

/** The input schema of each tool, as the MCP server registers it. */
const INPUTS: Record<string, { safeParse(value: unknown): { success: boolean } }> = {
  show_music: schemas.showMusicInput, play_music: schemas.playMusicInput, music_lesson: schemas.musicLessonInput, set_audio_visualizer: schemas.setAudioVisualizerInput,
  open_presence: schemas.openPresenceInput, set_presence_state: schemas.setPresenceStateInput, set_body_form: schemas.setBodyFormInput,
  show_image: schemas.showImageInput, show_portrait: schemas.showPortraitInput, show_terrain: schemas.showTerrainInput, show_form: schemas.showFormInput,
  show_glyph: schemas.showGlyphInput, show_text: schemas.showTextInput,
  express: schemas.expressInput, show_scene: schemas.showSceneInput, set_scene_view: schemas.setSceneViewInput, show_model: schemas.showModelInput, show_result: schemas.showResultInput, show_artifact: schemas.showArtifactInput,
  show_map: schemas.showMapInput, mark_map: schemas.markMapInput, set_colors: schemas.setColorsInput, plan_route: schemas.planRouteInput,
  control_interactive_card: schemas.controlInteractiveCardInput, show_interactive_card: schemas.showInteractiveCardInput,
  show_stroke_animation: schemas.showStrokeAnimationInput, play_animation: schemas.playAnimationInput, control_animation: schemas.controlAnimationInput,
  // It takes no arguments (the rows with a note in brackets, such as "(a model on show)", are checked too since v0.9.3).
  clear_presentation: { safeParse: value => ({ success: typeof value === "object" && value !== null && Object.keys(value).length === 0 }) },
};

test("the Aion Presence skill is discoverable with a trigger-oriented description", () => {
  assert.ok(skill, "skills/aion-presence/SKILL.md");
  assert.equal(skill.dir, "aion-presence");
  assert.ok(skill.description.length >= 80 && skill.description.length <= 1024);
  assert.match(skill.description, /open, see or talk to Aion/);
  assert.match(skill.description, /what someone or something looks like, the terrain of a place/, "it triggers on natural visual questions too");
  assert.match(skill.description, /not another AI model/);
});

test("Embodiment Mode: one presence — the host is the intelligence, Aion is how it becomes present", () => {
  assert.match(skill.description, /Aion Embodiment Mode/);
  assert.match(skill.description, /While Aion is open you are present to the user as Aion and speak in the first person/);
  assert.match(skill.body, /Aion is how \*\*you\*\* become visually present\. You do all the reasoning and all the work/);
  assert.match(skill.body, /There is one entity, not two\. Aion is not a second AI, assistant or personality/);
  assert.match(skill.body, /no model calls and needs no API key/);
  assert.match(skill.body, /never start a voice session for it/);
  assert.match(skill.body, /never records, stores, uploads or\s+transcribes anything/);
  assert.match(skill.body, /speak in the first person and simply present/);
  assert.match(skill.body, /Explain the architecture only when the user asks/);
  assert.match(skill.body, /naming what you really are/, "honest when asked");
  assert.match(skill.body, /intelligence underneath is Codex \[or: Claude, in Claude Code — whichever you are\]; Aion is how it becomes present/);
  assert.match(skill.body, /When Aion is not open, this section does not apply/);
});

/** Phrasing that splits one presence into two (Aion and Codex as separate parties) in ordinary replies. */
const SPLIT = [/\bAion is (?:now )?(?:showing|displaying|listening|presenting|thinking|answering)\b/i, /\bAion will (?:show|display)\b/i,
  /\bCodex is (?:thinking|checking|working|responding|answering)\b/i, /\bCodex has finished\b/i, /\bAion and Codex\b/i, /\bswitch back to Codex\b/i];

test("embodiment language: split phrasing appears only as what not to say", () => {
  const avoid = [...skill.body.matchAll(/^\| "([^"]+)" \| (?:"[^"]+"|\(nothing[^|]*\)) \|$/gm)];
  assert.ok(avoid.length >= 4, "the skill shows what to say instead");
  for (const row of avoid) assert.ok(SPLIT.some(pattern => pattern.test(row[1])), `"${row[1]}" is an example of split phrasing`);
  const said = [...skill.body.matchAll(/^\| "[^"]+" \| "([^"]+)" \|$/gm)].map(match => match[1]);
  for (const line of said) {
    assert.ok(!SPLIT.some(pattern => pattern.test(line)), line);
    assert.match(line, /^(?:Here's|I'm|Done)\b/, `"${line}" presents directly, in the first person`);
  }
  const rest = skill.body.replace(/^\| "[^"]+" \| (?:"[^"]+"|\(nothing[^|]*\)) \|$/gm, "");
  for (const pattern of SPLIT) assert.doesNotMatch(rest, pattern, `the skill never recommends ${pattern}`);
  for (const text of [greetingLine(), greetingLineChinese(), onboardingLine(), onboardingGuidance(), ...Object.values(TOOL_DESCRIPTIONS).map(value => typeof value === "function" ? value() : value)]) {
    for (const pattern of SPLIT) assert.doesNotMatch(text, pattern, text.slice(0, 60));
  }
  assert.doesNotMatch(greetingLine(), /Codex/, "the greeting is one presence speaking");
  assert.doesNotMatch(greetingLineChinese(), /Codex/);
});

test("the skill states the canonical identity facts exactly", () => {
  for (const fact of [AION_IDENTITY.name, AION_IDENTITY.product, AION_IDENTITY.creatorCompany, AION_IDENTITY.leadCreator]) {
    assert.ok(skill.body.includes(fact), fact);
  }
});

test("the skill only names tools and states that exist, and teaches every tool", () => {
  const toolsNamedIn = (text: string) => new Set([...text.matchAll(/`([a-z]+(?:_[a-z_]+)?)`/g)].map(match => match[1]).filter(name => /^(?:show|set|open|clear|mark|play|plan|music|control|inspect|cad)_|^express$|^simulate$/.test(name)));
  // Every tool is taught in the main file itself (a reference only adds detail); the references name real tools too.
  const named = toolsNamedIn(skill.body);
  for (const name of toolsNamedIn(everything)) assert.ok((TOOL_NAMES as readonly string[]).includes(name) || (CAD_ACTIONS as readonly string[]).includes(name) || (SIM_ACTIONS as readonly string[]).includes(name), `${name} is a real tool, cad_model action or simulate action`);
  // v0.7: cad_model's actions (open_document, set_parameter…) look like tool names; they are real actions. v0.8: so do simulate's (set_material…).
  for (const name of named) assert.ok((TOOL_NAMES as readonly string[]).includes(name) || (CAD_ACTIONS as readonly string[]).includes(name) || (SIM_ACTIONS as readonly string[]).includes(name), `${name} is a real tool, cad_model or simulate action`);
  for (const name of TOOL_NAMES) assert.ok(named.has(name), `${name} is taught`);
  const states = [...skill.body.matchAll(/`(idle|listening|thinking|working|reading|editing|testing|building|responding|presenting|complete|error)`/g)].map(match => match[1]);
  for (const state of states) assert.ok((ACTIVITY_STATES as readonly string[]).includes(state), `${state} is a real state`);
});

test("greeting: once per newly opened Presence, from the canonical facts, in the user's language", () => {
  assert.match(skill.body, /`greeting\.due: true`/);
  assert.match(skill.body, /If\s+`greeting\.due` is false, Aion was already\s+open: do not greet again/);
  assert.match(skill.body, /start in English when\s+the\s+language is unknown/);
  for (const line of [greetingLine(), greetingLineChinese()]) {
    for (const fact of [AION_IDENTITY.name, AION_IDENTITY.creatorCompany]) assert.ok(line.includes(fact), fact);
  }
  assert.match(greetingLine(), /^Hi, I'm Aion, an interactive AI presence created by Spirit Connect\. You can talk to me naturally/);
  assert.match(greetingLine(), /ask me to show you people, places, forms or ideas, or just keep working with me as usual/);
  assert.match(skill.body, /call `open_presence` once with\s+`display: "immersive"`/, "Open Aion is immersive");
  assert.match(skill.body, /`immersive\.needs_gesture: true`: "Click Enter Presence for fullscreen\." \(once\)/);
});

test("onboarding examples are backed by real tools whose arguments pass the real schemas", () => {
  assert.ok(ONBOARDING_EXAMPLES.length >= 4);
  for (const example of ONBOARDING_EXAMPLES) {
    assert.ok((TOOL_NAMES as readonly string[]).includes(example.tool), `${example.tool} exists`);
    assert.equal(INPUTS[example.tool].safeParse(example.args).success, true, `${example.tool} ${JSON.stringify(example.args)}`);
    if (example.tool === "show_form") assert.ok(visualForms.lookup(String(example.args.form)), `${example.args.form} is a form`);
    assert.ok(skill.body.includes(`"${example.ask}" (\`${example.tool}\`)`), `the skill offers "${example.ask}" with ${example.tool}`);
  }
  assert.match(onboardingGuidance(), /Never recite a feature list/);
  assert.ok(onboardingLine().split("Ask me").length - 1 <= 4, "two to four examples, not a list");
  assert.match(skill.body, /"What can you do\?"/);
  assert.match(skill.body, /"怎么玩？", "你能做什么？"/);
});

test("Visual Intent Policy: natural requests map to the right tool, with arguments the tool accepts", () => {
  // The first request of each domain is in the main file; its follow-ups are in the domain's reference.
  const rows = [...everything.matchAll(/^\| "([^"]+)"(?: \([^)]*\))? \| `([a-z_]+)` `(\{[^`]*\})` \|$/gm)].map(match => ({ say: match[1], tool: match[2], args: JSON.parse(match[3]) as Record<string, unknown> }));
  const expected: [string, string][] = [
    ["What did Nikola Tesla look like?", "show_portrait"], ["Show me Nikola Tesla.", "show_portrait"],
    ["What is the terrain of the UK like?", "show_terrain"], ["Show me Scotland's topography.", "show_terrain"],
    ["What does Orion look like?", "show_form"], ["Show me the yin-yang.", "show_form"],
    ["What time is it?", "show_glyph"], ["Show me 42%.", "show_glyph"], ["Take a human form.", "set_body_form"],
    // v0.4.1: the acceptance requests for maps, markers and colours.
    ["Show me the United States.", "show_map"], ["Show me where Los Angeles is in the USA.", "show_map"], ["Mark Los Angeles in red.", "mark_map"],
    ["Add New York in yellow.", "mark_map"], ["Change the Los Angeles marker to blue.", "mark_map"], ["Remove the New York marker.", "mark_map"],
    ["Show me Scotland's terrain and mark Glasgow in red.", "show_terrain"], ["Change your colour to blue.", "set_colors"],
    ["把粒子颜色改成紫色。", "set_colors"], ["Restore your original colour.", "set_colors"], ["展示一下牛顿的肖像。", "show_portrait"],
    // v0.4.2: music and sound, as the brief words them.
    ["I want to learn how to read music.", "music_lesson"], ["Can you play it?", "play_music"], ["Play the C major scale.", "play_music"],
    ["What does middle C look like?", "show_music"], ["React to your own voice.", "set_audio_visualizer"], ["Show me your audio spectrum.", "set_audio_visualizer"],
    ["Make the particles more responsive.", "set_audio_visualizer"], ["Go back to your normal appearance.", "set_audio_visualizer"], ["Stop listening to system audio.", "set_audio_visualizer"],
    // v0.4.3: local portraits, storytelling, stroke order, animations and Codex Voice Sync, as the brief words them.
    ["Show this local photograph as a portrait.", "show_portrait"], ["Show this image without the oval frame.", "show_image"], ["Tell me the story of Nikola Tesla.", "show_portrait"],
    ["Teach me how to write the character for eternity.", "show_stroke_animation"], ["Show me the stroke order of 水.", "show_stroke_animation"],
    ["Show me how to write a treble clef.", "show_stroke_animation"], ["Write it more slowly.", "control_animation"], ["Repeat the third stroke.", "control_animation"],
    ["Show the whole character again.", "control_animation"], ["Show a stick figure jumping over a box.", "play_animation"], ["Make the figure walk toward the box.", "play_animation"],
    ["Replay the animation.", "control_animation"], ["Stop reacting to your voice.", "set_audio_visualizer"],
    // v0.6: routes, as the brief words them.
    ["Plan a cycling route from Glasgow to Edinburgh.", "plan_route"], ["Plan a walking route from Edinburgh Castle to Arthur's Seat.", "plan_route"],
    ["Show me a hiking route from Ambleside to Grasmere.", "plan_route"], ["Reverse the route.", "plan_route"], ["Change to cycling.", "plan_route"],
    ["Show me the highest point.", "control_interactive_card"], ["Show me the full route again.", "control_interactive_card"], ["Remove the route.", "plan_route"],
  ];
  for (const [say, tool] of expected) {
    const row = rows.find(item => item.say === say);
    assert.ok(row, `the policy covers "${say}"`);
    assert.equal(row.tool, tool, say);
  }
  for (const row of rows) {
    assert.ok(INPUTS[row.tool], `${row.tool} ("${row.say}") has an input schema to check against`);
    assert.equal(INPUTS[row.tool].safeParse(row.args).success, true, `${row.tool} ${JSON.stringify(row.args)}`);
    if (row.tool === "show_form") assert.ok(visualForms.lookup(String(row.args.form)), String(row.args.form));
  }
  assert.match(skill.body, /the user does not need to say "show me" or name a tool/);
  assert.match(skill.body, /do not only describe it/);
  // The tool descriptions carry the same intent (SCF's tuned wording), so the mapping works from the tool list alone.
  assert.match(TOOL_DESCRIPTIONS.show_portrait, /What did Nikola Tesla look\s+like\?/);
  assert.match(TOOL_DESCRIPTIONS.show_terrain, /What is the terrain of Scotland like\?/);
  assert.match(TOOL_DESCRIPTIONS.show_form(), /What does Orion look like\?.*Show me the yin-yang/);
  assert.match(TOOL_DESCRIPTIONS.show_glyph, /asks the time/);
  assert.match(TOOL_DESCRIPTIONS.set_body_form, /take a human form/);
  assert.match(TOOL_DESCRIPTIONS.show_form(), /astronomy\.\{orion,/);
});

test("responding: once, immediately before the final answer", () => {
  assert.match(skill.body, /`\{ "state": "responding" \}` \*\*once, immediately before\*\* the final reply/);
  assert.match(skill.body, /Do not call\s+it per sentence/);
});

test("the skill asks for restraint, privacy in lookups and honesty about host capabilities", () => {
  assert.match(skill.body, /Do \*\*not\*\* call `set_presence_state` for those/);
  assert.match(skill.body, /Never claim it is fullscreen, or embedded, unless\s+the result says so/);
  assert.match(skill.body, /Never dump terminal output/);
  assert.match(skill.body, /Do not call Aion tools for internal steps/);
  assert.match(skill.body, /Most replies need no visual/);
  assert.match(skill.body, /never put code, file contents or personal data in a query/);
  assert.match(skill.body, /I use lifecycle hooks only to reflect\s+states such as reading, editing, testing and building/);
});

test("the skill teaches the Presentation Router with restraint", () => {
  assert.match(skill.body, /## Body, card or both/);
  assert.match(skill.body, /Leave `presentation` out \(`auto`\) unless you have\s+a clear reason/);
  assert.match(skill.body, /recognizable portrait forms in particles while the original\s+photograph stands beside it/);
  assert.match(skill.body, /Never double-present by habit: the yin-yang, Orion or 42% are the body alone; a code diff is a card alone/);
  assert.match(skill.body, /Long\s+text never becomes particles, whatever is asked/);
  assert.match(skill.body, /`detail: true`/);
});

// ── v0.9.3: the main file stays small; each domain's detail is a reference read when the domain first comes up ──────

test("v0.9.3 skill: the main file is bounded, links every reference, and keeps each domain's first call and honesty rules", () => {
  // 59,042 B before v0.9.3 (as large as all the tool metadata); 42 KB after. Detail belongs in references/.
  assert.ok(Buffer.byteLength(skill.body) <= 44_000, `SKILL.md body is ${Buffer.byteLength(skill.body)} B (bound 44,000 B): move detail into references/`);
  const domains = ["routes", "music", "sound", "writing", "animations", "storytelling", "cards", "models", "freecad", "simulation", "scene-ir", "scene-examples",
    "profile-focus", "profile-learning", "profile-engineering", "work", "circuit"];
  assert.deepEqual(skill.references.map(reference => reference.file).sort(), domains.map(name => `references/${name}.md`).sort());
  for (const name of domains) assert.ok(skill.body.includes(`(references/${name}.md)`), `the main file sends the agent to references/${name}.md`);
  // A first request works from the main file alone: the table still has one for every domain that moved.
  const first: [string, string][] = [
    ["Plan a cycling route from Glasgow to Edinburgh.", "plan_route"], ["I want to learn how to read music.", "music_lesson"], ["Play the C major scale.", "play_music"],
    ["Show me the C major scale.", "show_music"], ["React to your own voice.", "set_audio_visualizer"], ["Teach me how to write the character for eternity.", "show_stroke_animation"],
    ["Show a stick figure jumping over a box.", "play_animation"], ["Show me the fox.", "show_model"],
  ];
  for (const [say, tool] of first) assert.match(skill.body, new RegExp(`^\\| "${say.replace(/[.?]/g, "\\$&")}" \\| \`${tool}\` `, "m"), say);
  // What must never depend on a reference having been read: the honesty rules.
  for (const rule of [
    /Never invent a route or its coordinates/, /Never say a route is safe/, /Music is always exact/, /Never invent a stroke order/,
    /never invent a part\s+number, rating or dimension/, /Say only what FreeCAD confirmed/, /only `simulate` results are fields/, /\*\*Not supported\*\* \(say so instead of estimating\)/,
    /\*\*ask\*\*; never guess where a terminal or a boundary goes/, /Never substitute\s+an animation for a result/, /Computation is not visualization/,
    /Never claim Aion follows your voice or the music unless the result says so/, /Nothing is recorded, stored, sent or transcribed/,
    /tell the user plainly that Aion does not have that model/, /Aion never downloads models/, /never invent quotations, conversations, motives or events/,
    /You are the storyteller, not the person/, /Never supply joint\s+values or code/,
  ]) assert.match(skill.body, rule);
});

test("v0.9.3 skill: the references hold what moved, word for word", () => {
  const reference = (name: string) => skill.references.find(item => item.file === `references/${name}.md`)!.text;
  assert.match(reference("routes"), /\*\*Follow-ups change the route on show\*\*/);
  assert.match(reference("routes"), /`inspect_interactive_card` first — the\s+user's click is the selection/);
  assert.match(reference("music"), /1 the staff · 2 clefs · 3 note names and pitch/);
  assert.match(reference("sound"), /macOS asks once to allow System\s+Audio Recording for "Aion Audio Bridge"/);
  assert.match(reference("writing"), /about 9,500 characters from the Chinese Writing Pack/);
  assert.match(reference("writing"), /"repeat the\s+third stroke" → `repeat`, `stroke: 3`/);
  assert.match(reference("animations"), /Stage\s+positions run from −1\.25 \(left\) to 1\.25 \(right\)/);
  assert.match(reference("cards"), /offer `compare-no-rotation`/);
  assert.match(reference("models"), /~\/\.aion-presence\/my-models\//);
  assert.match(reference("freecad"), /## Working rules[\s\S]*\*\*"This part"\*\*[\s\S]*\*\*Files\*\*/);
  assert.match(reference("simulation"), /## Working rules[\s\S]*\*\*Workflow\*\*[\s\S]*\*\*Before solving\*\*[\s\S]*A long solve keeps running/);
  assert.match(reference("scene-ir"), /## Working rules[\s\S]*\*\*Change it, never rebuild it\*\*[\s\S]*\*\*Repair, at most three times\*\*/);
});
