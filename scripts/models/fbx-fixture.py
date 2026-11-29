"""
The FBX fixtures of tests/v014-fbx.test.ts, made by a real exporter (v0.14):

    blender -b --python scripts/models/fbx-fixture.py -- tests/fixtures/fbx

"Waver" is Aion's own: a square column on three bones with a texture, a second plain material, a shape key and two
clips whose keys are few and linear, so Blender's exporter reduces each rotation curve to a different number of keys
(what three.js's FBXLoader misread, see src/vendor/three/FBXLoader.js). Written here:

    waver.fbx            every action as a take, the texture embedded            (Blender's defaults)
    waver-loose.fbx      the same, the texture beside the file (waver_texture.png)
    waver-zup.fbx        the same, Z up (as 3ds Max writes)
    waver-scene.fbx      one take of the scene: the Wave clip together with the shape key's animation
    waver.reference.json where Blender itself puts every vertex at chosen frames (Y up, metres) — the truth the
                         conversion is compared with, independent of any exporter or reader

Made with Blender 4.0.2 (its FBX exporter writes binary FBX 7.4). Nothing here runs in Aion; it needs Blender.
"""
import bpy, json, math, os, sys

out = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24

# The column: 9 rings of 4 corners, 2 m tall.
RINGS, HEIGHT, HALF = 9, 2.0, 0.25
corners = [(-HALF, -HALF), (HALF, -HALF), (HALF, HALF), (-HALF, HALF)]
verts = [(x, y, HEIGHT * r / (RINGS - 1)) for r in range(RINGS) for (x, y) in corners]
faces = [(r * 4 + c, r * 4 + (c + 1) % 4, (r + 1) * 4 + (c + 1) % 4, (r + 1) * 4 + c) for r in range(RINGS - 1) for c in range(4)]
faces += [(3, 2, 1, 0), tuple((RINGS - 1) * 4 + c for c in range(4))]
mesh = bpy.data.meshes.new("Waver")
mesh.from_pydata(verts, [], faces)
uv = mesh.uv_layers.new(name="UVMap")
for poly in mesh.polygons:
    for loop in poly.loop_indices:
        v = mesh.vertices[mesh.loops[loop].vertex_index].co
        side = (math.atan2(v.y, v.x) / (2 * math.pi)) % 1.0
        uv.data[loop].uv = (side, v.z / HEIGHT)
body = bpy.data.objects.new("Waver", mesh)
scene.collection.objects.link(body)

# An 8 × 8 texture: four bands up the column (blue, green, yellow, magenta).
image = bpy.data.images.new("waver_texture", 8, 8)
bands = [(0.1, 0.3, 0.9), (0.1, 0.8, 0.3), (0.95, 0.85, 0.1), (0.9, 0.1, 0.7)]
image.pixels = [channel for y in range(8) for x in range(8) for channel in (*bands[y // 2], 1.0)]
image.filepath_raw = os.path.join(out, "waver_texture.png")
image.file_format = "PNG"
image.save()
skin = bpy.data.materials.new("skin")
skin.use_nodes = True
picture = skin.node_tree.nodes.new("ShaderNodeTexImage")
picture.image = image
skin.node_tree.links.new(skin.node_tree.nodes["Principled BSDF"].inputs["Base Color"], picture.outputs["Color"])
tip = bpy.data.materials.new("tip")
tip.use_nodes = True
tip.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.9, 0.2, 0.1, 1.0)
mesh.materials.append(skin)
mesh.materials.append(tip)
for poly in mesh.polygons:
    poly.material_index = 1 if poly.center.z > 1.6 else 0

# Three bones up the column.
armature = bpy.data.armatures.new("Rig")
rig = bpy.data.objects.new("Rig", armature)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
JOINTS = [0.0, 0.7, 1.4, 2.0]
parent = None
for i, name in enumerate(["Root", "Mid", "Tip"]):
    bone = armature.edit_bones.new(name)
    bone.head, bone.tail = (0, 0, JOINTS[i]), (0, 0, JOINTS[i + 1])
    if parent:
        bone.parent, bone.use_connect = parent, True
    parent = bone
bpy.ops.object.mode_set(mode="OBJECT")
body.parent = rig
body.modifiers.new("Armature", "ARMATURE").object = rig
groups = [body.vertex_groups.new(name=name) for name in ["Root", "Mid", "Tip"]]
for vertex in mesh.vertices:
    z = vertex.co.z
    weights = [max(0.0, 1 - abs(z - centre) / 0.7) for centre in (0.35, 1.05, 1.7)]
    total = sum(weights) or 1.0
    for group, weight in zip(groups, weights):
        if weight > 0:
            group.add([vertex.index], weight / total, "REPLACE")

# A shape key: the middle bulges.
body.shape_key_add(name="Basis")
bulge = body.shape_key_add(name="Bulge")
for i, vertex in enumerate(mesh.vertices):
    if 0.6 < vertex.co.z < 1.4:
        bulge.data[i].co = (vertex.co.x * 1.6, vertex.co.y * 1.6, vertex.co.z)

for pose_bone in rig.pose.bones:
    pose_bone.rotation_mode = "XYZ"
rig.animation_data_create()


def clip(name, rotations, locations=()):
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    rig.animation_data.action = action
    for bone, axis, frame, degrees in rotations:
        pose_bone = rig.pose.bones[bone]
        pose_bone.rotation_euler[axis] = math.radians(degrees)
        pose_bone.keyframe_insert("rotation_euler", index=axis, frame=frame)
    for bone, axis, frame, metres in locations:
        pose_bone = rig.pose.bones[bone]
        pose_bone.location[axis] = metres
        pose_bone.keyframe_insert("location", index=axis, frame=frame)
    for curve in action.fcurves:
        for key in curve.keyframe_points:
            key.interpolation = "LINEAR"
    for pose_bone in rig.pose.bones:
        pose_bone.rotation_euler, pose_bone.location = (0, 0, 0), (0, 0, 0)
    return action


wave = clip("Wave", [
    ("Mid", 0, 1, 0), ("Mid", 0, 7, 100), ("Mid", 0, 19, -100), ("Mid", 0, 25, 0),          # a wide swing about one axis
    ("Tip", 2, 1, 0), ("Tip", 2, 13, 200), ("Tip", 2, 25, 0),                               # more than half a turn between two keys
    ("Tip", 0, 1, 0), ("Tip", 0, 5, 30), ("Tip", 0, 9, 0), ("Tip", 0, 25, 0),               # another axis, other keys
])
nod = clip("Nod", [("Root", 1, 1, 0), ("Root", 1, 9, 40), ("Root", 1, 17, 0)], [("Root", 1, 1, 0.0), ("Root", 1, 9, 0.3), ("Root", 1, 17, 0.0)])
mesh.shape_keys.animation_data_create()
for frame, value in [(1, 0.0), (13, 1.0), (25, 0.0)]:
    bulge.value = value
    bulge.keyframe_insert("value", frame=frame)
for curve in mesh.shape_keys.animation_data.action.fcurves:
    for key in curve.keyframe_points:
        key.interpolation = "LINEAR"
morph_action = mesh.shape_keys.animation_data.action


def vertices(frame):
    scene.frame_set(frame)
    evaluated = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    shape = evaluated.to_mesh()
    world = evaluated.matrix_world
    points = [world @ v.co for v in shape.vertices]
    evaluated.to_mesh_clear()
    return [[round(p.x, 5), round(p.z, 5), round(-p.y, 5)] for p in points]   # Blender is Z up; glTF is Y up


def export(name, **options):
    bpy.ops.export_scene.fbx(filepath=os.path.join(out, name), add_leaf_bones=False, bake_anim=True, **options)


reference = {"fps": 24, "clips": {}}
# Truth first, one action at a time, the shape key still.
mesh.shape_keys.animation_data.action = None
bulge.value = 0.0
for action, frames in [(wave, [1, 4, 7, 10, 13, 16, 22]), (nod, [1, 5, 9, 13])]:
    for pose_bone in rig.pose.bones:   # what a clip does not key stays at rest, not where the last clip left it
        pose_bone.rotation_euler, pose_bone.location = (0, 0, 0), (0, 0, 0)
    rig.animation_data.action = action
    reference["clips"][action.name] = {str(frame): vertices(frame) for frame in frames}
rig.animation_data.action = None
for pose_bone in rig.pose.bones:
    pose_bone.rotation_euler, pose_bone.location = (0, 0, 0), (0, 0, 0)
reference["rest"] = vertices(1)

scene.frame_set(1)
export("waver.fbx", bake_anim_use_all_actions=True, bake_anim_use_nla_strips=False, path_mode="COPY", embed_textures=True)
export("waver-loose.fbx", bake_anim_use_all_actions=True, bake_anim_use_nla_strips=False, path_mode="STRIP", embed_textures=False)
export("waver-zup.fbx", bake_anim_use_all_actions=True, bake_anim_use_nla_strips=False, path_mode="COPY", embed_textures=True, axis_up="Z", axis_forward="-Y")

# The scene's own take: Wave with the shape key moving.
rig.animation_data.action = wave
mesh.shape_keys.animation_data.action = morph_action
scene.frame_start, scene.frame_end = 1, 25
reference["clips"]["Scene"] = {str(frame): vertices(frame) for frame in [1, 7, 13, 19]}
scene.frame_set(1)
export("waver-scene.fbx", bake_anim_use_all_actions=False, bake_anim_use_nla_strips=False, path_mode="COPY", embed_textures=True)

with open(os.path.join(out, "waver.reference.json"), "w") as handle:
    json.dump(reference, handle, separators=(",", ":"))
print("fixtures:", sorted(os.listdir(out)))
