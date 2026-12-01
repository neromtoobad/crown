# Merge the move clips (each a Higgsfield 3d_rigging result on peasant-m) into web/public/models/moves.glb.
# usage: Blender -b -P tools/merge_moves.py -- web/public/models/moves.glb idle=idle.glb run=run.glb ...
# The clip ids are listed in plan/UPGRADE.md (step 4) and the spend in plan/CREDITS.log.
import bpy, sys
args = sys.argv[sys.argv.index('--')+1:]
out, pairs = args[0], [a.split('=', 1) for a in args[1:]]
bpy.ops.wm.read_factory_settings(use_empty=True)
keep = None
for name, f in pairs:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f)
    new = [o for o in bpy.data.objects if o not in before]
    arm = next(o for o in new if o.type == 'ARMATURE')
    act = arm.animation_data.action
    act.name = name
    act.use_fake_user = True
    if keep is None:
        keep = arm
        for o in new:
            if o is not arm: bpy.data.objects.remove(o)
    else:
        for o in new: bpy.data.objects.remove(o)
# Drop actions that aren't moves (imports can add stray ones).
names = {n for n, _ in pairs}
for a in list(bpy.data.actions):
    if a.name not in names: bpy.data.actions.remove(a)
for t in list(keep.animation_data.nla_tracks): keep.animation_data.nla_tracks.remove(t)
keep.animation_data.action = bpy.data.actions[pairs[0][0]]
for a in bpy.data.actions:
    tr = keep.animation_data.nla_tracks.new(); tr.name = a.name; tr.strips.new(a.name, 0, a)
keep.animation_data.action = None
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animation_mode='NLA_TRACKS', export_skins=True, export_force_sampling=True, export_optimize_animation_size=True)
print('MOVES', [a.name for a in bpy.data.actions])
