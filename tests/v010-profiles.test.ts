import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { discoverSkills } from "../scripts/lib/pluginPackage";
import { CORE_TOOLS, DEFAULT_PROFILE, GROUP_LABELS, GROUP_REQUIRES, GROUP_TOOLS, parseProfile, PROFILE_IDS, profileOff, profileProblems, PROFILES, profileTools, TOOL_GROUPS } from "../src/core/profiles";
import { SETTINGS_FILE, autoOpenSetting } from "../src/host/firstRun";
import { codexExposureReport, CODEX_PLUGIN_TARGET } from "../src/host/mcp/budget";
import { presenceOutput, TOOL_NAMES } from "../src/host/mcp/server";
import { activeProfile, saveProfile, savedProfile } from "../src/host/profile";
import { connectAion, tempHome } from "./helpers";

type Output = { ok: boolean; message: string; profile?: { id: string; label: string; off: string[]; guidance?: string; fixed?: boolean; next?: string; note?: string } };
const output = (value: unknown) => (value as { structuredContent: Output }).structuredContent;
const listed = async (aion: Awaited<ReturnType<typeof connectAion>>) => (await aion.client.listTools()).tools.map(tool => tool.name);

test("v0.10 profiles: every tool belongs to the core or to exactly one group; the built-in profiles are consistent", () => {
  const grouped = TOOL_GROUPS.flatMap(group => GROUP_TOOLS[group]);
  assert.deepEqual([...CORE_TOOLS, ...grouped].sort(), [...TOOL_NAMES].sort(), "the core and the groups are exactly Aion's tools");
  assert.equal(new Set([...CORE_TOOLS, ...grouped]).size, TOOL_NAMES.length, "no tool is in two places");
  for (const group of TOOL_GROUPS) { assert.ok(GROUP_LABELS[group]); assert.ok(GROUP_REQUIRES[group]); }
  assert.equal(DEFAULT_PROFILE, "full");
  for (const id of PROFILE_IDS) {
    const profile = PROFILES[id];
    assert.equal(profile.id, id);
    assert.deepEqual(profileProblems(profile), [], `${id}: every group has what it needs`);
    assert.ok(profile.description.length > 20);
  }
  assert.deepEqual(profileTools(PROFILES.full).sort(), [...TOOL_NAMES].sort());
  assert.deepEqual(profileOff(PROFILES.full), []);
  assert.deepEqual(profileTools(PROFILES.focus), [...CORE_TOOLS]);
  assert.equal(profileOff(PROFILES.focus).length, TOOL_GROUPS.length);
  // A profile that lacks what a group needs is reported (a route is explored in its card).
  assert.deepEqual(profileProblems({ ...PROFILES.focus, groups: ["geography"] }), ["focus: geography needs cards"]);
  assert.equal(parseProfile(" Learning "), "learning");
  for (const value of ["kiosk", "", 3, null, undefined]) assert.equal(parseProfile(value), null);
});

test("v0.10 profiles: a conversation is given exactly its profile's tools; Full is everything, in the order hosts have always been given", async () => {
  const full = await connectAion();
  let order: string[];
  try {
    order = await listed(full);
    assert.deepEqual([...order].sort(), [...TOOL_NAMES].sort());
  } finally { await full.close(); }
  for (const id of PROFILE_IDS) {
    const aion = await connectAion({ env: { AION_PROFILE: id } });
    try {
      const names = await listed(aion);
      assert.deepEqual([...names].sort(), profileTools(PROFILES[id]).sort(), id);
      assert.deepEqual(names, order.filter(name => names.includes(name)), `${id}: the same order as Full, with its groups left out`);
      const { tools } = await aion.client.listTools();
      const codex = codexExposureReport(tools, aion.client.getInstructions() ?? "");
      assert.ok(codex.ok && codex.total <= CODEX_PLUGIN_TARGET.total, `${id}: ${codex.total} B`);
      assert.equal(codex.hidden.length, 0);
      if (id === "focus") assert.ok(codex.total < 21_000, `Focus is about a third of Full (${codex.total} B; v0.12's work views are core tools)`);
    } finally { await aion.close(); }
  }
});

test("v0.10 profiles: what is off is really off, and what is on still works", async () => {
  const focus = await connectAion({ env: { AION_PROFILE: "focus" } });
  try {
    const names = await listed(focus);
    for (const off of ["show_map", "show_portrait", "show_model", "music_lesson", "show_stroke_animation", "show_interactive_card", "cad_model", "simulate"]) assert.ok(!names.includes(off), off);
    await assert.rejects(focus.call("show_map", { region: "Scotland" }), /Tool show_map not found/, "a tool outside the profile cannot be called");
    assert.equal(output(await focus.call("show_glyph", { kind: "number", value: "48" })).ok, true);
    assert.equal(output(await focus.call("show_result", { title: "Tests", summary: "48 / 48 passed", status: "success" })).ok, true);
    assert.equal(output(await focus.call("set_audio_visualizer", { mode: "sphere" })).ok, true, "sound is Aion's own: in every profile");
  } finally { await focus.close(); }
  const engineering = await connectAion({ env: { AION_PROFILE: "engineering" } });
  try {
    const names = await listed(engineering);
    for (const on of ["cad_model", "simulate", "show_interactive_card", "show_scene", "show_model", "control_animation", "show_image"]) assert.ok(names.includes(on), on);
    for (const off of ["show_map", "plan_route", "music_lesson", "play_music"]) assert.ok(!names.includes(off), off);
  } finally { await engineering.close(); }
  const learning = await connectAion({ env: { AION_PROFILE: "learning" } });
  try {
    const names = await listed(learning);
    for (const on of ["show_stroke_animation", "music_lesson", "show_map", "plan_route", "show_portrait", "show_model", "show_interactive_card"]) assert.ok(names.includes(on), on);
    for (const off of ["cad_model", "simulate"]) assert.ok(!names.includes(off), off);
  } finally { await learning.close(); }
});

test("v0.10 open_presence: it reports the profile; a switch is remembered and applies to the next conversation, never to this one", async () => {
  const home = tempHome();
  const first = await connectAion({ home });
  try {
    const opened = output(await first.call("open_presence", {}));
    assert.equal(presenceOutput.safeParse(opened).success, true);
    assert.deepEqual(opened.profile, { id: "full", label: "Full", off: [] });
    assert.doesNotMatch(opened.message, /Profile:/, "Full says nothing about profiles");
    const before = first.opened.length;
    const switched = output(await first.call("open_presence", { profile: "learning" }));
    assert.equal(switched.ok, true);
    assert.match(switched.message, /^Profile set to Learning .*It applies from the next conversation.*this one stays in Full.*do not claim it has changed here/s);
    assert.deepEqual(switched.profile, { id: "full", label: "Full", off: [], next: "learning" });
    assert.equal(first.opened.length, before, "a profile switch opens no window");
    assert.ok((await listed(first)).includes("cad_model"), "this conversation keeps its tools");
    assert.equal(savedProfile(home), "learning");
  } finally { await first.close(); }
  const second = await connectAion({ home });
  try {
    assert.ok(!(await listed(second)).includes("cad_model"), "the next conversation runs in the chosen profile");
    const opened = output(await second.call("open_presence", {}));
    assert.deepEqual(opened.profile, { id: "learning", label: "Learning", off: ["CAD in FreeCAD", "engineering simulation"], guidance: "references/profile-learning.md" });
    assert.match(opened.message, /Profile: Learning — not in this conversation: CAD in FreeCAD; engineering simulation\. If the user asks for one of these, say it is off in this profile\./);
    assert.match(output(await second.call("open_presence", { profile: "learning" })).message, /this conversation already runs in it/);
    const back = output(await second.call("open_presence", { profile: "full" }));
    assert.equal(back.profile?.next, "full");
  } finally { await second.close(); }
  assert.equal(activeProfile(home, {}).profile.id, "full");
});

test("v0.10 profiles: an installation can fix the profile; a setting that names none is reported, never guessed", async () => {
  const home = tempHome();
  const kiosk = await connectAion({ home, env: { AION_PROFILE: "focus" } });
  try {
    const refused = output(await kiosk.call("open_presence", { profile: "full" }));
    assert.equal(refused.ok, false);
    assert.match(refused.message, /^profile-fixed: this installation sets the Focus profile \(AION_PROFILE\); it cannot be changed by asking/);
    assert.equal(refused.profile?.fixed, true);
    assert.equal(savedProfile(home), null, "nothing was saved");
    assert.equal(output(await kiosk.call("open_presence", {})).profile?.guidance, "references/profile-focus.md");
  } finally { await kiosk.close(); }
  assert.deepEqual(activeProfile(home, { AION_PROFILE: "focus" }).source, "environment");
  const unknown = activeProfile(home, { AION_PROFILE: "kiosk" });
  assert.deepEqual([unknown.profile.id, unknown.source, unknown.unknown], ["full", "default", "kiosk"]);
  const odd = await connectAion({ home, env: { AION_PROFILE: "kiosk" } });
  try {
    const opened = output(await odd.call("open_presence", {}));
    assert.match(opened.profile!.note!, /The profile setting "kiosk" is not a profile \(full, focus, learning, engineering\): Aion runs in Full\./);
    assert.ok(opened.message.includes(opened.profile!.note!));
  } finally { await odd.close(); }
  // settings.json keeps what else it holds (autoOpen), and a damaged file is the default.
  writeFileSync(join(home, SETTINGS_FILE), JSON.stringify({ autoOpen: "never" }));
  saveProfile(home, "engineering");
  assert.deepEqual(JSON.parse(readFileSync(join(home, SETTINGS_FILE), "utf8")), { autoOpen: "never", profile: "engineering" });
  assert.equal(autoOpenSetting(home, {}), "never");
  assert.equal(activeProfile(home, {}).source, "settings");
  writeFileSync(join(home, SETTINGS_FILE), "{ not json");
  assert.equal(activeProfile(home, {}).profile.id, "full");
  writeFileSync(join(home, SETTINGS_FILE), JSON.stringify({ profile: "everything" }));
  assert.equal(activeProfile(home, {}).unknown, "everything");
});

test("v0.10 skill: profiles are taught in the main file, each with its guidance; switching is honest about when it applies", () => {
  const skill = discoverSkills().find(item => item.name === "aion-presence")!;
  assert.match(skill.body, /## Profiles/);
  for (const id of PROFILE_IDS) assert.match(skill.body, new RegExp(`\\*\\*${id}\\*\\*`), id);
  for (const id of PROFILE_IDS) {
    const guidance = PROFILES[id].guidance;
    if (!guidance) continue;
    assert.ok(skill.body.includes(`(${guidance})`), `${guidance} is linked`);
    const text = skill.references.find(reference => reference.file === guidance)?.text;
    assert.ok(text, guidance);
    assert.match(text, /\*\*off\*\*/, `${guidance} says what is off and how to switch`);
    assert.match(text, /switch to the full profile/);
  }
  assert.match(skill.body, /It applies from the \*\*next\s+conversation\*\*.*never claim it changed here/s);
  assert.match(skill.body, /say in one sentence that it is\s+off in this profile/);
  const learning = skill.references.find(reference => reference.file === "references/profile-learning.md")!.text;
  assert.match(learning, /Never ask a child for their full name, address, school, photographs or passwords/);
  assert.match(learning, /Aion has no content filter of its own/, "the guidance does not claim a filter Aion does not have");
  const engineering = skill.references.find(reference => reference.file === "references/profile-engineering.md")!.text;
  assert.match(engineering, /A field comes only from `simulate`/);
});
