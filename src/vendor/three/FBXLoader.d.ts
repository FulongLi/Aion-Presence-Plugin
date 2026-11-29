import type { AnimationClip, Group, LoadingManager } from "three";

export class FBXLoader {
  constructor(manager?: LoadingManager);
  /** Binary or ASCII FBX 7.x → a group whose `animations` are the file's takes. */
  parse(buffer: ArrayBuffer | string, path: string): Group & { animations: AnimationClip[] };
}
