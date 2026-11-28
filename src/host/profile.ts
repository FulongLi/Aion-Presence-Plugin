import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_PROFILE, parseProfile, PROFILES, type AionProfile, type ProfileId } from "../core/profiles";
import { SETTINGS_FILE } from "./firstRun";

/**
 * The profile this Aion runs in (v0.10, src/core/profiles.ts): `AION_PROFILE` when the installation sets it (a kiosk, a
 * classroom machine — then it cannot be changed by asking), otherwise the user's choice in settings.json in the plugin
 * data directory (beside `autoOpen`), otherwise Full. A value that is not a profile is never guessed at: Full, with a
 * note saying what was found.
 */
export interface ActiveProfile {
  profile: AionProfile;
  /** environment: fixed by AION_PROFILE. settings: the user's choice. default: nothing was chosen. */
  source: "environment" | "settings" | "default";
  /** A setting that named no profile (what it said), so it can be reported instead of silently ignored. */
  unknown?: string;
}

const readSettings = (home: string): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(readFileSync(join(home, SETTINGS_FILE), "utf8"));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { return {}; }
};

export function activeProfile(home: string, env: NodeJS.ProcessEnv = process.env): ActiveProfile {
  const fixed = env.AION_PROFILE?.trim();
  if (fixed) {
    const id = parseProfile(fixed);
    return id ? { profile: PROFILES[id], source: "environment" } : { profile: PROFILES[DEFAULT_PROFILE], source: "default", unknown: fixed.slice(0, 40) };
  }
  const saved = readSettings(home).profile;
  if (saved === undefined) return { profile: PROFILES[DEFAULT_PROFILE], source: "default" };
  const id = parseProfile(saved);
  return id ? { profile: PROFILES[id], source: "settings" } : { profile: PROFILES[DEFAULT_PROFILE], source: "default", unknown: String(saved).slice(0, 40) };
}

/** The profile the next conversation will run in (what settings.json says now; this one keeps the tools it started with). */
export function savedProfile(home: string): ProfileId | null {
  return parseProfile(readSettings(home).profile);
}

/** Remembers the user's choice, keeping whatever else settings.json holds. */
export function saveProfile(home: string, id: ProfileId) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  writeFileSync(join(home, SETTINGS_FILE), `${JSON.stringify({ ...readSettings(home), profile: id }, null, 2)}\n`, { mode: 0o600 });
}
