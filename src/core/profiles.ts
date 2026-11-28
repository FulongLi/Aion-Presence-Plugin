/**
 * Profiles (v0.10): one Aion, set up for where it is used. A profile chooses which groups of tools a conversation is
 * given — a child learning to write needs no finite-element solver, an engineer no music lessons, and a developer who
 * only wants a body that reflects the work needs none of either. Fewer tools is less for the host's model to read and
 * choose between, and room for tools a setting needs that others do not.
 *
 * Pure policy: no I/O. The MCP server registers the groups (src/host/mcp/server.ts), src/host/profile.ts remembers the
 * user's choice. A profile never changes what a tool does, and it is not a safety boundary: it decides what is offered.
 */

/** The groups a profile can switch on. What every profile has is `CORE_TOOLS`. */
export const TOOL_GROUPS = ["pictures", "geography", "objects", "music", "animation", "cards", "cad", "simulation"] as const;
export type ToolGroup = typeof TOOL_GROUPS[number];

/** Aion itself: its surface, state, body, expressions, colours, sound, its own forms and glyphs, and the views of work. */
export const CORE_TOOLS = [
  "open_presence", "set_presence_state", "set_body_form", "express", "set_colors", "set_audio_visualizer",
  "show_form", "show_glyph", "show_text", "show_result", "show_artifact", "clear_presentation",
] as const;

export const GROUP_TOOLS: Record<ToolGroup, readonly string[]> = {
  pictures: ["show_image", "show_portrait"],
  geography: ["show_terrain", "show_map", "mark_map", "plan_route"],
  objects: ["show_scene", "set_scene_view", "show_model"],
  music: ["show_music", "play_music", "music_lesson"],
  animation: ["show_stroke_animation", "play_animation", "control_animation"],
  cards: ["show_interactive_card", "control_interactive_card", "inspect_interactive_card"],
  cad: ["cad_model"],
  simulation: ["simulate"],
};

/** What a group is, in the words a person would use (also what Codex says is off). */
export const GROUP_LABELS: Record<ToolGroup, string> = {
  pictures: "pictures and portraits",
  geography: "maps, terrain and routes",
  objects: "3D objects and models",
  music: "music notation, lessons and playback",
  animation: "handwriting and figure animations",
  cards: "interactive cards and generated scenes",
  cad: "CAD in FreeCAD",
  simulation: "engineering simulation",
};

/**
 * A group that cannot work without another: a route is explored in its card, a model's clip is paused by
 * control_animation, the CAD model is shown in the viewer card, a simulation runs on the CAD model.
 */
export const GROUP_REQUIRES: Record<ToolGroup, readonly ToolGroup[]> = {
  pictures: [], geography: ["cards"], objects: ["animation"], music: [], animation: [], cards: [], cad: ["cards"], simulation: ["cad", "cards"],
};

export const PROFILE_IDS = ["full", "focus", "learning", "engineering"] as const;
export type ProfileId = typeof PROFILE_IDS[number];
export const DEFAULT_PROFILE: ProfileId = "full";

export interface AionProfile {
  id: ProfileId;
  label: string;
  /** Who it is for, in one line. */
  description: string;
  groups: readonly ToolGroup[];
  /** The Skill reference that says how to behave in this profile (relative to the skill). */
  guidance?: string;
}

export const PROFILES: Record<ProfileId, AionProfile> = {
  full: {
    id: "full", label: "Full", description: "Everything Aion can do.", groups: TOOL_GROUPS,
  },
  focus: {
    id: "focus", label: "Focus", description: "A quiet body beside the work: it reflects the work in progress and shows results, code and changes.",
    groups: [], guidance: "references/profile-focus.md",
  },
  learning: {
    id: "learning", label: "Learning", description: "For learners and children: writing, music, maps, pictures, stories, models and scenes to explore.",
    groups: ["pictures", "geography", "objects", "music", "animation", "cards"], guidance: "references/profile-learning.md",
  },
  engineering: {
    id: "engineering", label: "Engineering", description: "For design work: CAD in FreeCAD, simulation, 3D models, generated scenes and reference pictures.",
    groups: ["pictures", "objects", "animation", "cards", "cad", "simulation"], guidance: "references/profile-engineering.md",
  },
};

/** A profile id from a setting or an argument (case and surrounding space do not matter); null when it is not one. */
export function parseProfile(value: unknown): ProfileId | null {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase();
  return (PROFILE_IDS as readonly string[]).includes(id) ? id as ProfileId : null;
}

export const profileHas = (profile: AionProfile, group: ToolGroup): boolean => profile.groups.includes(group);

/** Every tool a profile offers, core first. */
export function profileTools(profile: AionProfile): string[] {
  return [...CORE_TOOLS, ...TOOL_GROUPS.filter(group => profileHas(profile, group)).flatMap(group => GROUP_TOOLS[group])];
}

/** What a profile leaves out, in a person's words. */
export function profileOff(profile: AionProfile): string[] {
  return TOOL_GROUPS.filter(group => !profileHas(profile, group)).map(group => GROUP_LABELS[group]);
}

/** A group whose requirement the profile lacks (none for the built-in profiles: the tests hold that). */
export function profileProblems(profile: AionProfile): string[] {
  return profile.groups.flatMap(group => GROUP_REQUIRES[group].filter(needed => !profileHas(profile, needed)).map(needed => `${profile.id}: ${group} needs ${needed}`));
}
