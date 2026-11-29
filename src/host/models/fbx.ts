/**
 * FBX → GLB (v0.14): the file animators hand over. FBX is where characters, skeletons and their clips usually arrive
 * from (Maya, 3ds Max, Blender, Mixamo, motion capture); Aion's own model format stays glTF, so an .fbx is converted
 * once, at import, into a self-contained GLB — and from there it is checked, stored, sampled and played exactly like a
 * model that was glTF to begin with (docs/MODEL-LIBRARY.md).
 *
 * Reading is three.js's FBXLoader (binary and ASCII FBX 7.x; a patched copy, see src/vendor/three). It expects a browser: for the length of one synchronous
 * parse it is handed a `window` and a `document` that only record which images the file asks for, and a silent
 * console (stdout belongs to the MCP protocol). Writing is done here: nodes, meshes (one primitive per material),
 * skins, morph targets, base colours and textures, and every clip as linear TRS and morph-weight channels.
 *
 * What an FBX carries is data: geometry and key frames. It has no behaviour, and nothing in it is executed.
 *
 * Built as its own runtime file (aion-fbx.mjs) and loaded only when an .fbx is imported, so the MCP server does not
 * carry three.js for conversations that never see one.
 */
import {
  Matrix4, PropertyBinding, Quaternion, Vector3, type AnimationClip, type Bone, type BufferAttribute, type BufferGeometry, type Color, type Material, type Mesh,
  type Object3D, type SkinnedMesh, type Texture,
} from "three";
import { FBXLoader } from "../../vendor/three/FBXLoader.js";
import { writeGlb } from "../../cards/assets/gltf";

export type FbxSibling = (relative: string) => Promise<Uint8Array>;
export interface FbxResult { glb: Uint8Array; warnings: string[] }

export class FbxError extends Error {
  constructor(readonly detail: string) { super("model-invalid"); this.name = "FbxError"; }
}

interface FakeImage { src: string }
type Colored = Material & { color?: Color; opacity: number; transparent: boolean; map?: Texture | null };

const isFbx = (bytes: Uint8Array) => {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  return head.startsWith("Kaydara FBX Binary") || /FBXHeaderExtension|; FBX \d/.test(head);
};

/** One synchronous parse with the browser objects FBXLoader reaches for; they are gone again before this returns. */
function parse(bytes: Uint8Array, blobs: Blob[], notes: string[]): Object3D & { animations: AnimationClip[] } {
  const g = globalThis as Record<string, unknown>;
  const names = ["window", "document"] as const;
  const before = names.map(name => [name, Object.getOwnPropertyDescriptor(g, name)] as const);
  const consoles = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  const note = (...parts: unknown[]) => { if (notes.length < 24) notes.push(parts.map(String).join(" ").replace(/^THREE\.?FBXLoader:\s*/i, "").slice(0, 160)); };
  const image = (): FakeImage & Record<string, unknown> => {
    const listeners: Record<string, ((this: unknown) => void)[]> = {};
    const element: FakeImage & Record<string, unknown> = {
      addEventListener(type: string, fn: (this: unknown) => void) { (listeners[type] ??= []).push(fn); },
      removeEventListener() { /* one load only */ },
      get src() { return String(this._src ?? ""); },
      // "Loaded" at once: the pixels are never needed here, only which file or embedded image the texture names.
      set src(value: string) { this._src = value; for (const fn of listeners.load?.splice(0) ?? []) fn.call(element); },
    };
    return element;
  };
  try {
    Object.defineProperty(g, "window", { configurable: true, writable: true, value: { URL: { createObjectURL: (blob: Blob) => { blobs.push(blob); return `blob:aion/${blobs.length - 1}`; } }, innerWidth: 1, innerHeight: 1 } });
    Object.defineProperty(g, "document", { configurable: true, writable: true, value: { createElementNS: image } });
    console.log = console.info = console.warn = console.error = note;
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return new FBXLoader().parse(buffer, "");
  } finally {
    Object.assign(console, consoles);
    for (const [name, descriptor] of before) { if (descriptor) Object.defineProperty(g, name, descriptor); else delete g[name]; }
  }
}

const sniff = (data: Uint8Array) => data[0] === 0x89 && data[1] === 0x50 ? "image/png" : data[0] === 0xff && data[1] === 0xd8 ? "image/jpeg" : null;

/** A clip's name as an animator reads it: Blender writes "Armature|Walk", which is "Walk" when that stays unique. */
export function clipNames(names: string[]): string[] {
  const short = names.map(name => name.split("|").pop()!.trim() || name);
  return names.map((name, i) => (short.indexOf(short[i]) === short.lastIndexOf(short[i]) ? short[i] : name).slice(0, 80) || `Clip ${i + 1}`);
}

class GlbWriter {
  private readonly chunks: Uint8Array[] = [];
  private length = 0;
  readonly bufferViews: Record<string, unknown>[] = [];
  readonly accessors: Record<string, unknown>[] = [];

  view(data: Uint8Array): number {
    const pad = (4 - this.length % 4) % 4;
    if (pad) { this.chunks.push(new Uint8Array(pad)); this.length += pad; }
    this.bufferViews.push({ buffer: 0, byteOffset: this.length, byteLength: data.byteLength });
    this.chunks.push(data); this.length += data.byteLength;
    return this.bufferViews.length - 1;
  }

  accessor(data: Float32Array | Uint32Array | Uint16Array, type: string, components: number, bounds = false): number {
    const a: Record<string, unknown> = {
      bufferView: this.view(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)),
      componentType: data instanceof Float32Array ? 5126 : data instanceof Uint32Array ? 5125 : 5123, count: data.length / components, type,
    };
    if (bounds) {
      const min = new Array<number>(components).fill(Infinity), max = new Array<number>(components).fill(-Infinity);
      for (let i = 0; i < data.length; i++) { const k = i % components; if (data[i] < min[k]) min[k] = data[i]; if (data[i] > max[k]) max[k] = data[i]; }
      a.min = min; a.max = max;
    }
    this.accessors.push(a);
    return this.accessors.length - 1;
  }

  bin(): Uint8Array {
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const chunk of this.chunks) { out.set(chunk, at); at += chunk.byteLength; }
    return out;
  }
}

const floats = (attribute: BufferAttribute, components: number): Float32Array => {
  const out = new Float32Array(attribute.count * components);
  for (let i = 0; i < attribute.count; i++) for (let k = 0; k < components; k++) out[i * components + k] = k < attribute.itemSize ? attribute.getComponent(i, k) : 1;
  return out;
};
const finite = (data: ArrayLike<number>) => { for (let i = 0; i < data.length; i++) if (!Number.isFinite(data[i])) return false; return true; };

interface FbxAxes { up: number; upSign: number; front: number; frontSign: number; coord: number; coordSign: number }

/**
 * The rotation that takes a file's axis system (its right, up and front axes) to glTF's (+X, +Y, +Z); null when the file
 * already is so. A file whose three axes do not make a right-handed frame is only stood up (its facing is left alone).
 */
export function axisTurn(axes: FbxAxes | undefined): Quaternion | null {
  if (!axes) return null;
  const unit = (axis: number, sign: number) => new Vector3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0).multiplyScalar(Number(sign) < 0 ? -1 : 1);
  const right = unit(Number(axes.coord), axes.coordSign), up = unit(Number(axes.up), axes.upSign), front = unit(Number(axes.front), axes.frontSign);
  const frame = new Matrix4().makeBasis(right, up, front);
  const turn = Math.abs(frame.determinant() - 1) < 1e-6
    ? new Quaternion().setFromRotationMatrix(frame.transpose())           // rows right, up, front: file → glTF
    : new Quaternion().setFromUnitVectors(up, new Vector3(0, 1, 0));
  return Math.abs(turn.w) > 1 - 1e-9 ? null : turn;
}

/**
 * Vertices that are the same in every stream become one (in place: the streams shrink, the indices are rewritten).
 * FBXLoader hands every triangle its own three vertices; welded, a model is a third to a sixth of the size.
 */
function weld(streams: { data: Float32Array | Uint16Array; components: number }[], count: number, indices: Uint32Array): number {
  const stride = streams.reduce((sum, stream) => sum + stream.components, 0);
  const record = new Float32Array(stride), bits = new Uint16Array(record.buffer);
  const seen = new Map<string, number>(), remap = new Uint32Array(count);
  let kept = 0;
  for (let i = 0; i < count; i++) {
    let at = 0;
    for (const stream of streams) for (let k = 0; k < stream.components; k++) record[at++] = stream.data[i * stream.components + k];
    const key = String.fromCharCode(...bits);
    let to = seen.get(key);
    if (to === undefined) {
      to = kept++;
      seen.set(key, to);
      if (to !== i) for (const stream of streams) for (let k = 0; k < stream.components; k++) stream.data[to * stream.components + k] = stream.data[i * stream.components + k];
    }
    remap[i] = to;
  }
  for (const stream of streams) stream.data = stream.data.slice(0, kept * stream.components);
  for (let i = 0; i < indices.length; i++) indices[i] = remap[indices[i]] ?? 0;
  return kept;
}

/**
 * `bytes` of an .fbx → a GLB. `sibling` reads a file beside the model (a texture the FBX refers to rather than embeds);
 * a texture that cannot be read costs the model its picture, never the import.
 */
export async function fbxToGlb(bytes: Uint8Array, name = "model", sibling?: FbxSibling): Promise<FbxResult> {
  if (!isFbx(bytes)) throw new FbxError("The file is not an FBX file.");
  const blobs: Blob[] = [], notes: string[] = [];
  let root: Object3D & { animations: AnimationClip[] };
  try { root = parse(bytes, blobs, notes); } catch (error) {
    throw new FbxError(`The FBX file could not be read (${error instanceof Error ? error.message.slice(0, 120) : "unknown error"}). FBX 7.x, binary or ASCII, is supported; older files can be re-exported from Blender or the FBX converter.`);
  }
  // Aion's models stand Y up and face +Z (glTF); a file with another axis system (Z up: 3ds Max, some CAD exports) is turned here.
  const turn = axisTurn(root.userData.axes as FbxAxes | undefined);
  if (turn) root.quaternion.premultiply(turn);
  root.updateMatrixWorld(true);
  const warnings: string[] = [];
  const warn = (text: string) => { if (!warnings.includes(text) && warnings.length < 8) warnings.push(text); };
  const w = new GlbWriter();

  // Nodes: everything that can carry a transform, a mesh or a bone. Cameras and lights are not Aion's to show.
  const objects: Object3D[] = [], index = new Map<Object3D, number>();
  const visit = (object: Object3D) => {
    const o = object as Object3D & { isCamera?: boolean; isLight?: boolean };
    if (o.isCamera || o.isLight) return;
    index.set(object, objects.length); objects.push(object);
    object.children.forEach(visit);
  };
  visit(root);

  // Materials and their base-colour textures.
  const materials: Colored[] = [], images: { mimeType: string; bufferView: number }[] = [], textures: Record<string, unknown>[] = [], samplers: Record<string, unknown>[] = [];
  const imageOf = new Map<string, number | null>();
  const wrap = (mode: number) => mode === 1001 ? 33071 : mode === 1002 ? 33648 : 10497;
  const loadImage = async (source: string): Promise<number | null> => {
    if (imageOf.has(source)) return imageOf.get(source)!;
    let data: Uint8Array | null = null;
    const blob = /^blob:aion\/(\d+)$/.exec(source);
    if (blob) data = new Uint8Array(await blobs[Number(blob[1])].arrayBuffer());
    else if (sibling && source) {
      const file = source.replace(/\\/g, "/").split("/").pop()!;
      const stem = name.replace(/\.[^.]+$/, "");
      for (const candidate of [file, `${stem}.fbm/${file}`, `textures/${file}`]) {
        data = await sibling(candidate).catch(() => null);
        if (data) break;
      }
    }
    const mimeType = data && sniff(data);
    let at: number | null = null;
    if (data && mimeType) { images.push({ mimeType, bufferView: w.view(data) }); at = images.length - 1; }
    else warn(data ? "A texture is not PNG or JPEG; that material keeps its plain colour." : "A texture the FBX refers to is not embedded or beside it; that material keeps its plain colour.");
    imageOf.set(source, at);
    return at;
  };
  const textureOf = new Map<Texture, number | null>();
  const materialJson: Record<string, unknown>[] = [];
  const material = async (m: Colored): Promise<number> => {
    const known = materials.indexOf(m);
    if (known >= 0) return known;
    materials.push(m);
    let texture: number | null = null;
    if (m.map) {
      if (!textureOf.has(m.map)) {
        const source = (m.map.image as FakeImage | undefined)?.src ?? "";
        const image = source ? await loadImage(source) : null;
        if (image === null) { if (!source) warn("A texture could not be read; that material keeps its plain colour."); textureOf.set(m.map, null); }
        else {
          samplers.push({ wrapS: wrap(m.map.wrapS), wrapT: wrap(m.map.wrapT) });
          textures.push({ source: image, sampler: samplers.length - 1 });
          textureOf.set(m.map, textures.length - 1);
        }
      }
      texture = textureOf.get(m.map) ?? null;
    }
    const opacity = Number.isFinite(m.opacity) ? Math.min(1, Math.max(0, m.opacity)) : 1;
    // With a picture, the picture is the colour (exporters leave a grey diffuse beside it that would only dim it).
    const rgb = texture !== null || !m.color ? [1, 1, 1] : [m.color.r, m.color.g, m.color.b].map(v => Math.min(1, Math.max(0, v)));
    materialJson.push({
      name: (m.name || `material ${materials.length}`).slice(0, 80), doubleSided: true,
      pbrMetallicRoughness: { baseColorFactor: [...rgb, opacity], metallicFactor: 0, roughnessFactor: 0.8, ...(texture !== null ? { baseColorTexture: { index: texture } } : {}) },
      ...(m.transparent && opacity < 1 ? { alphaMode: "BLEND" } : {}),
    });
    return materials.length - 1;
  };

  // Meshes.
  const meshes: Record<string, unknown>[] = [], skins: Record<string, unknown>[] = [];
  const nodeMesh = new Map<Object3D, number>(), nodeSkin = new Map<Object3D, number>(), morphCount = new Map<Object3D, number>();
  for (const object of objects) {
    const mesh = object as Mesh & Partial<SkinnedMesh>;
    if (!(mesh as { isMesh?: boolean }).isMesh) {
      if ((object as { isLine?: boolean; isPoints?: boolean }).isLine || (object as { isPoints?: boolean }).isPoints) warn("Curves and points in the FBX are not shown (triangles only).");
      continue;
    }
    const geometry = mesh.geometry as BufferGeometry;
    const position = geometry.getAttribute("position") as BufferAttribute | undefined;
    if (!position || position.count < 3) continue;
    const positions = floats(position, 3);
    if (!finite(positions)) { warn(`"${object.name}" has broken coordinates and is left out.`); continue; }
    const count = position.count;
    // Everything a vertex has, gathered first: FBX meshes arrive unshared (three vertices a triangle), and are welded below.
    const streams: { key: string; data: Float32Array | Uint16Array; components: number }[] = [{ key: "POSITION", data: positions, components: 3 }];
    const uv = geometry.getAttribute("uv") as BufferAttribute | undefined;
    if (uv && uv.count === count) {
      const uvs = floats(uv, 2);
      for (let i = 1; i < uvs.length; i += 2) uvs[i] = 1 - uvs[i]; // FBX's V runs up, glTF's down
      if (finite(uvs)) streams.push({ key: "TEXCOORD_0", data: uvs, components: 2 });
    }
    const color = geometry.getAttribute("color") as BufferAttribute | undefined;
    if (color && color.count === count) {
      const colors = floats(color, 4);
      if (finite(colors)) streams.push({ key: "COLOR_0", data: colors.map(v => Math.min(1, Math.max(0, v))), components: 4 });
    }
    const skeleton = mesh.isSkinnedMesh ? mesh.skeleton : undefined;
    const skinIndex = geometry.getAttribute("skinIndex") as BufferAttribute | undefined, skinWeight = geometry.getAttribute("skinWeight") as BufferAttribute | undefined;
    const joints = skeleton?.bones.map(bone => index.get(bone as Bone));
    const skinned = Boolean(skeleton && joints && joints.length && joints.every(j => j !== undefined) && skinIndex?.count === count && skinWeight?.count === count);
    if (skinned) {
      const j = new Uint16Array(count * 4), wt = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          const weight = Math.max(0, skinWeight!.getComponent(i, k) || 0), joint = skinIndex!.getComponent(i, k) || 0;
          const ok = weight > 0 && joint >= 0 && joint < joints!.length;
          wt[i * 4 + k] = ok ? weight : 0; j[i * 4 + k] = ok ? joint : 0; sum += ok ? weight : 0;
        }
        if (sum > 0) for (let k = 0; k < 4; k++) wt[i * 4 + k] /= sum; else wt[i * 4] = 1;
      }
      streams.push({ key: "JOINTS_0", data: j, components: 4 }, { key: "WEIGHTS_0", data: wt, components: 4 });
    }
    const morphs = ((geometry.morphAttributes.position ?? []) as BufferAttribute[]).filter(target => target.count === count);
    morphs.forEach((target, t) => {
      const delta = floats(target, 3);
      if (!geometry.morphTargetsRelative) for (let i = 0; i < delta.length; i++) delta[i] -= positions[i];
      streams.push({ key: `target ${t}`, data: finite(delta) ? delta : new Float32Array(delta.length), components: 3 });
    });
    const order = geometry.getIndex();
    const all = order ? Uint32Array.from(order.array as ArrayLike<number>) : Uint32Array.from({ length: count }, (_, i) => i);
    const kept = weld(streams, count, all);
    const attributes: Record<string, number> = {}, targets: { POSITION: number }[] = [];
    for (const stream of streams) {
      const at = w.accessor(stream.data, `VEC${stream.components}`, stream.components, stream.components === 3);
      if (stream.key.startsWith("target ")) targets.push({ POSITION: at }); else attributes[stream.key] = at;
    }
    if (skinned) {
      // three: world = Σ w · boneWorld · boneInverse · bindMatrix · v (an attached mesh's own transform cancels); glTF: Σ w · jointWorld · inverseBind · v.
      const inverse = new Float32Array(joints!.length * 16), m = new Matrix4();
      skeleton!.boneInverses.forEach((boneInverse, k) => { inverse.set(m.multiplyMatrices(boneInverse, mesh.bindMatrix!).elements, k * 16); });
      skins.push({ joints, inverseBindMatrices: w.accessor(inverse, "MAT4", 16) });
      nodeSkin.set(object, skins.length - 1);
    }
    const list = ([] as Material[]).concat(mesh.material as Material | Material[]);
    const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: all.length, materialIndex: 0 }];
    const primitives: Record<string, unknown>[] = [];
    for (const group of groups) {
      const end = Math.min(all.length, group.start + (Number.isFinite(group.count) ? group.count : all.length));
      const slice = all.slice(group.start, end - (end - group.start) % 3);
      if (slice.length < 3) continue;
      const chosen = list[group.materialIndex ?? 0] ?? list[0];
      primitives.push({ attributes, indices: w.accessor(slice, "SCALAR", 1), mode: 4, ...(chosen ? { material: await material(chosen as Colored) } : {}), ...(targets.length ? { targets } : {}) });
    }
    if (!primitives.length || kept < 3) continue;
    const dictionary = mesh.morphTargetDictionary ?? {};
    const targetNames = targets.map((_, i) => Object.keys(dictionary).find(key => dictionary[key] === i) ?? `target ${i + 1}`);
    meshes.push({ name: object.name.slice(0, 80) || undefined, primitives, ...(targets.length ? { weights: targets.map(() => 0), extras: { targetNames } } : {}) });
    nodeMesh.set(object, meshes.length - 1);
    if (targets.length) morphCount.set(object, targets.length);
  }
  if (!meshes.length) throw new FbxError("The FBX file has no triangle meshes (a skeleton or animation alone cannot be shown; export it together with its character).");

  const nodes = objects.map(object => {
    const children = object.children.map(child => index.get(child)).filter((i): i is number => i !== undefined);
    return {
      ...(object.name ? { name: object.name.slice(0, 80) } : {}),
      translation: object.position.toArray(), rotation: object.quaternion.toArray(), scale: object.scale.toArray(),
      ...(children.length ? { children } : {}),
      ...(nodeMesh.has(object) ? { mesh: nodeMesh.get(object) } : {}), ...(nodeSkin.has(object) ? { skin: nodeSkin.get(object) } : {}),
    };
  });

  // Clips: one channel per animated property; a mesh's morph tracks (one per target in FBX) become its one weights channel.
  const names = clipNames(root.animations.map(clip => clip.name || "Animation"));
  const animations: Record<string, unknown>[] = [];
  root.animations.forEach((clip, c) => {
    const samplersOut: Record<string, unknown>[] = [], channels: Record<string, unknown>[] = [], used = new Set<string>();
    const tracks = clip.tracks.filter(track => track.times.length > 0 && finite(track.times) && finite(track.values));
    const start = tracks.reduce((min, track) => Math.min(min, track.times[0]), Infinity);
    const times = (source: ArrayLike<number>) => w.accessor(Float32Array.from(source, t => Math.max(0, t - start)), "SCALAR", 1, true);
    const add = (node: number, path: string, input: number, output: Float32Array, components: number, step: boolean) => {
      if (used.has(`${node}/${path}`)) return;
      used.add(`${node}/${path}`);
      samplersOut.push({ input, output: w.accessor(output, components === 1 ? "SCALAR" : `VEC${components}`, components), interpolation: step ? "STEP" : "LINEAR" });
      channels.push({ sampler: samplersOut.length - 1, target: { node, path } });
    };
    const morphTracks = new Map<Object3D, { target: number; times: ArrayLike<number>; values: ArrayLike<number> }[]>();
    for (const track of tracks) {
      let parsed: { nodeName: string; propertyName: string; propertyIndex?: string };
      try { parsed = PropertyBinding.parseTrackName(track.name); } catch { continue; }
      const target = PropertyBinding.findNode(root, parsed.nodeName) as Object3D | undefined;
      const node = target && index.get(target);
      if (!target || node === undefined) continue;
      const step = track.getInterpolation() === 2300;
      if (parsed.propertyName === "position") add(node, "translation", times(track.times), Float32Array.from(track.values), 3, step);
      else if (parsed.propertyName === "scale") add(node, "scale", times(track.times), Float32Array.from(track.values), 3, step);
      else if (parsed.propertyName === "quaternion") add(node, "rotation", times(track.times), Float32Array.from(track.values), 4, step);
      else if (parsed.propertyName === "morphTargetInfluences" && morphCount.has(target)) {
        const dictionary = (target as Mesh).morphTargetDictionary ?? {};
        const key = parsed.propertyIndex ?? "0";
        const at = /^\d+$/.test(key) ? Number(key) : dictionary[key];
        if (at === undefined || at >= morphCount.get(target)!) continue;
        if (!morphTracks.has(target)) morphTracks.set(target, []);
        morphTracks.get(target)!.push({ target: at, times: track.times, values: track.values });
      }
    }
    for (const [target, list] of morphTracks) {
      const count = morphCount.get(target)!;
      const keys = [...new Set(list.flatMap(track => Array.from(track.times)))].sort((a, b) => a - b);
      const weights = new Float32Array(keys.length * count);
      for (const track of list) {
        keys.forEach((t, k) => {
          let i = 0;
          while (i < track.times.length - 1 && track.times[i + 1] <= t) i++;
          const next = Math.min(track.times.length - 1, i + 1), span = track.times[next] - track.times[i];
          const f = span > 0 ? Math.min(1, Math.max(0, (t - track.times[i]) / span)) : 0;
          weights[k * count + track.target] = track.values[i] + (track.values[next] - track.values[i]) * f;
        });
      }
      add(index.get(target)!, "weights", times(keys), weights, 1, false);
    }
    if (channels.length) animations.push({ name: names[c], samplers: samplersOut, channels });
  });

  for (const line of notes) if (/not supported|unsupported|cannot|could not/i.test(line)) warn(line);
  const bin = w.bin();
  const json = {
    asset: { version: "2.0", generator: "Aion Presence (from FBX)" },
    scene: 0, scenes: [{ nodes: [0] }], nodes, meshes,
    ...(skins.length ? { skins } : {}), ...(materialJson.length ? { materials: materialJson } : {}),
    ...(images.length ? { images, textures, samplers } : {}), ...(animations.length ? { animations } : {}),
    accessors: w.accessors, bufferViews: w.bufferViews, buffers: [{ byteLength: bin.byteLength }],
  };
  return { glb: writeGlb(json, bin), warnings };
}
