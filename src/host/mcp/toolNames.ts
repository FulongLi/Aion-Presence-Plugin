/**
 * Every tool the agent sees. The visual vocabulary is SCF Presence's (show_image, show_portrait, show_terrain,
 * show_form, show_text, set_body_form, return to the body as clear_presentation, and — since v0.9.3 as the one tool
 * show_glyph — SCF's show_clock, show_number, show_symbol and show_emoji); the plugin adds the host-facing tools
 * (open_presence, set_presence_state, show_result, show_artifact).
 * (No dependencies: the hook interpreter reads this list too.)
 */
export const TOOL_NAMES = [
  "open_presence", "set_presence_state", "set_body_form", "express",
  "show_image", "show_portrait", "show_terrain", "show_map", "mark_map", "plan_route", "set_colors", "show_form", "show_glyph", "show_text", "show_scene", "set_scene_view", "show_model",
  "show_music", "play_music", "music_lesson", "set_audio_visualizer",
  "show_stroke_animation", "play_animation", "control_animation",
  "show_interactive_card", "control_interactive_card", "inspect_interactive_card", "cad_model", "simulate",
  "show_result", "show_artifact", "clear_presentation",
] as const;
export type ToolName = typeof TOOL_NAMES[number];

/** Tools only an embedded MCP Apps view calls. */
export const APP_TOOL_NAMES = ["presence_sync", "presence_media", "presence_card"] as const;
