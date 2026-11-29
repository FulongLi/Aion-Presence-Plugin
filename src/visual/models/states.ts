/**
 * Animation logic (v0.20): which of a model's own clips plays while Aion is in which state. A model file (glTF, FBX)
 * carries clips, never behaviour; this is the behaviour, as data — a map from Aion's states to clip names, found by a
 * naming convention ("Idle", "Thinking", "Talk"…) or given by the model's manifest. Deploying an animation is then
 * exporting a clip with the right name. Pure: no I/O; the host converts the mapped clips, the surface plays the one for
 * the state it is shown.
 */
import type { ActivityState } from "../../core/state";

/** The states a clip can be made for. Aion's finer work states (reading, editing, testing, building) all play `working`. */
export const CLIP_STATES = ["idle", "listening", "thinking", "working", "responding", "complete", "error"] as const;
export type ClipState = typeof CLIP_STATES[number];
export type StateClips = Partial<Record<ClipState, string>>;

/** At most this many different clips are converted for one model (each is a particle bundle of its own). */
export const STATE_CLIP_LIMIT = 5;

/** The clip state of an activity. */
export function clipState(activity: ActivityState): ClipState {
  switch (activity) {
    case "reading": case "editing": case "testing": case "building": case "working": return "working";
    case "presenting": case "responding": return "responding";
    case "idle": case "listening": case "thinking": case "complete": case "error": return activity;
  }
}

/** Names an animator may give a clip for a state (compared without case, digits, spaces or punctuation). */
const NAMES: Record<ClipState, readonly string[]> = {
  idle: ["idle", "rest", "resting", "stand", "standing", "breathe", "breathing", "wait", "waiting"],
  listening: ["listen", "listening", "attention", "attentive", "hear", "hearing"],
  thinking: ["think", "thinking", "ponder", "pondering"],
  working: ["work", "working", "busy", "type", "typing"],
  responding: ["respond", "responding", "talk", "talking", "speak", "speaking", "explain", "explaining"],
  complete: ["complete", "completed", "success", "celebrate", "celebrating", "cheer", "cheering", "happy", "victory", "done"],
  error: ["error", "fail", "failed", "failure", "sad", "defeat", "defeated"],
};
const key = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, "");
/** A clip's name as words: "Armature|Idle_01" → ["armature", "idle"], "HappyIdle" → ["happy", "idle"]. */
const words = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter(Boolean);

/**
 * The clip for each state: the manifest's choice where it names a clip the model has, otherwise a clip named for the
 * state — its whole name first ("Idle"), then its last word ("Happy Idle", "Armature|Idle_01"). A state without a clip
 * is left out (`clipFor` falls back). `problems` are overrides that name no clip.
 */
export function stateClips(animations: readonly string[], overrides: Partial<Record<string, string>> = {}): { clips: StateClips; problems: string[] } {
  const clips: StateClips = {}, problems: string[] = [];
  const find = (name: string) => animations.find(a => a === name) ?? animations.find(a => a.toLowerCase() === name.toLowerCase()) ?? animations.find(a => key(a) === key(name));
  for (const state of CLIP_STATES) {
    const chosen = overrides[state];
    if (chosen !== undefined) {
      const clip = find(chosen);
      if (clip) { clips[state] = clip; continue; }
      problems.push(`${state}: the model has no clip "${chosen.slice(0, 60)}"`);
    }
    const whole = animations.find(a => NAMES[state].includes(key(a)));
    const last = whole ?? animations.find(a => { const w = words(a); return w.length > 0 && NAMES[state].includes(w[w.length - 1]); });
    if (last) clips[state] = last;
  }
  // Only so many different clips: the states listed first keep theirs.
  const kept = new Set<string>();
  for (const state of CLIP_STATES) {
    const clip = clips[state];
    if (!clip) continue;
    if (kept.has(clip) || kept.size < STATE_CLIP_LIMIT) kept.add(clip); else delete clips[state];
  }
  return { clips, problems };
}

/** What a state falls back to when the model has no clip for it. */
const FALLBACK: Record<ClipState, readonly ClipState[]> = {
  idle: [], listening: ["idle"], thinking: ["working", "idle"], working: ["thinking", "idle"], responding: ["idle"], complete: ["idle"], error: ["idle"],
};

/** The entry to play for an activity: its own, else its fallbacks', else none (the caller keeps what is showing). */
export function clipFor<T>(clips: Partial<Record<ClipState, T>>, activity: ActivityState): T | undefined {
  const state = clipState(activity);
  for (const candidate of [state, ...FALLBACK[state]]) if (clips[candidate] !== undefined) return clips[candidate];
  return undefined;
}

export const isClipState = (value: unknown): value is ClipState => typeof value === "string" && (CLIP_STATES as readonly string[]).includes(value);
