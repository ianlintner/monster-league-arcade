"""Runs inside Blender: builds a monster from its settings file and samples every pose.

  blender -b --factory-startup -P render_blender.py -- --settings settings/skeleton-qb.json \\
      --out OUT [--moves run,stance] [--dirs N,E] [--sizes 1,0.88] [--zoom 8]

Nothing here picks colours. It writes, per final pixel, which material and part is there, which way
it faces and how much light reaches it. ``make.py`` turns that into sprites.
"""

import argparse
import json
import os
import sys
import tempfile
import time
from pathlib import Path

import bpy
import numpy as np
import OpenImageIO as oiio
from mathutils import Matrix

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from monsterkit import choose, facts, moves, resolve, view  # noqa: E402
from monsterkit.body import build, scaled_look, seed_of  # noqa: E402
from monsterkit.rig import Rig  # noqa: E402
from monsterkit.shapes import grain  # noqa: E402


CHANNELS = ("label", "grain")  # what each face carries besides its shape


def label_material():
    """Flat white surface that also writes each face's label number and its grain to channels of their own."""
    m = bpy.data.materials.new("label")
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    for name in CHANNELS:
        attr = t.nodes.new("ShaderNodeAttribute")
        attr.attribute_name = name
        aov = t.nodes.new("ShaderNodeOutputAOV")
        aov.aov_name = name
        t.links.new(attr.outputs["Fac"], aov.inputs["Value"])
    white = t.nodes.new("ShaderNodeBsdfDiffuse")
    white.inputs[0].default_value = (1, 1, 1, 1)
    end = t.nodes.new("ShaderNodeOutputMaterial")
    t.links.new(white.outputs[0], end.inputs[0])
    return m


def add_parts(parts, material, size):
    """One object per mesh. Meshes with the same part name count as one lump when lines are drawn."""
    objs, names = [], ["none"]
    for joint, name, mesh in parts:
        if name not in names:
            names.append(name)
        me = bpy.data.meshes.new(name)
        me.from_pydata(mesh.v.tolist(), [], mesh.f.tolist())
        me.polygons.foreach_set("use_smooth", np.full(len(mesh.f), mesh.smooth))
        ids = np.array([resolve.INDEX[x] for x in mesh.label], np.float32)
        rough = grain(mesh.centres(), seed_of(name), size).astype(np.float32)
        for channel, values in zip(CHANNELS, (ids, rough)):
            me.attributes.new(channel, "FLOAT", "FACE").data.foreach_set("value", values)
        me.materials.append(material)
        ob = bpy.data.objects.new(name, me)
        ob.pass_index = len(objs) + 1
        ob["joint"], ob["part"] = joint, name
        bpy.context.scene.collection.objects.link(ob)
        objs.append(ob)
    return objs, names, np.array([0] + [names.index(o["part"]) for o in objs])


def set_up_scene(cell, zoom, cpu_threads):
    sc = bpy.context.scene
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    bpy.ops.preferences.addon_enable(module="cycles")
    sc.render.engine = "CYCLES"
    c = sc.cycles
    c.device = "CPU"
    c.samples = 1
    c.use_adaptive_sampling = c.use_denoising = False
    c.pixel_filter_type, c.filter_width = "BOX", 0.01
    c.max_bounces = 0
    r = sc.render
    r.use_persistent_data = True
    r.film_transparent = True
    r.resolution_x, r.resolution_y, r.resolution_percentage = cell["size"][0] * zoom, cell["size"][1] * zoom, 100
    if cpu_threads:
        r.threads_mode, r.threads = "FIXED", cpu_threads
    r.image_settings.media_type = "MULTI_LAYER_IMAGE"
    r.image_settings.file_format = "OPEN_EXR_MULTILAYER"
    r.image_settings.color_depth = "32"
    r.image_settings.exr_codec = "NONE"
    vl = sc.view_layers[0]
    for p in ("normal", "z", "object_index", "ambient_occlusion", "diffuse_direct"):
        setattr(vl, "use_pass_" + p, True)
    for name in CHANNELS:
        if name not in vl.aovs:
            a = vl.aovs.add()
            a.name, a.type = name, "VALUE"
    w = bpy.data.worlds.new("w")
    w.light_settings.distance = 9.0
    sc.world = w
    cam = bpy.data.cameras.new("cam")
    cam.type, cam.clip_end = "ORTHO", 1000
    cam.ortho_scale = max(cell["size"]) / cell["px"]
    co = bpy.data.objects.new("cam", cam)
    sun = bpy.data.lights.new("sun", "SUN")
    sun.angle, sun.energy = 0.0, np.pi
    so = bpy.data.objects.new("sun", sun)
    for o in (co, so):
        sc.collection.objects.link(o)
    sc.camera = co
    return sc, co, so


class Camera:
    """Poses the parts, takes one picture, hands back the raw samples."""

    def __init__(self, st, size, zoom, threads):
        self.st, self.zoom = st, zoom
        self.cell = view.cell(st, size)
        self.sc, self.cam, self.sun = set_up_scene(self.cell, zoom, threads)
        self.objs, self.names, self.part_of = add_parts(build(scaled_look(st, size)), label_material(), size)
        self.tmp = os.path.join(tempfile.mkdtemp(prefix="mla-"), "s.exr")
        self.count = 0

    def shoot(self, joints, direction, shot):
        basis = view.basis(direction, self.st["camera"])
        joints = view.placed(joints, basis, self.cell, self.st)
        for o in self.objs:
            o.hide_render = not moves.shows(o["part"], shot)
            if not o.hide_render:
                o.matrix_world = Matrix(joints[o["joint"]].tolist())
        self.cam.matrix_world = Matrix(view.camera_matrix(basis, self.cell).tolist())
        self.sun.matrix_world = Matrix(view.sun_matrix(basis, self.st["camera"]["light"]).tolist())
        self.sc.render.filepath = self.tmp
        bpy.ops.render.render(write_still=True)
        self.count += 1
        return self.read(basis)

    def read(self, basis):
        f = oiio.ImageInput.open(self.tmp)
        ch, i = {}, 0
        while f.seek_subimage(i, 0):
            sp = f.spec()
            a = f.read_image(i, 0, 0, len(sp.channelnames), oiio.FLOAT)
            for j, n in enumerate(sp.channelnames):
                ch[n.split("ViewLayer.")[-1]] = a[..., j]
            i += 1
        f.close()
        solid = ch["Combined.A"] > 0.5
        owner = np.where(solid, np.round(ch["Object Index.X"]), 0).astype(np.int32)
        return {
            "label": np.where(solid, np.round(ch["label.X"]), 0).astype(np.int32),
            "part": self.part_of[owner],
            "grain": np.where(solid, ch["grain.X"], 0),
            "normal": np.stack([ch["Normal.X"], ch["Normal.Y"], ch["Normal.Z"]], -1) @ basis.T,
            "light": ch["Diffuse Direct.R"],
            "sky": ch["Ambient Occlusion.R"],
            "depth": np.where(solid, ch["Depth.Z"], 0),
        }


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--settings", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--moves", default="all")
    p.add_argument("--dirs", default="all")
    p.add_argument("--sizes", default="1")
    p.add_argument("--zoom", type=int, default=facts.ZOOM)
    p.add_argument("--threads", type=int, default=0)
    a = p.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    st = json.loads(Path(a.settings).read_text())
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    dirs = choose.some(a.dirs, view.HEADINGS, "directions")
    names = choose.some(a.moves, moves.names(st), "moves")
    sizes = [float(s) for s in choose.some(a.sizes, view.SIZES, "sizes")]
    rig, t0, total = Rig(st["body"]), time.time(), 0
    for size in sizes:
        cam, voice = Camera(st, size, a.zoom, a.threads), resolve.weights(st.get("voice"), size)
        for move in names:
            clip = moves.clip(move, st)
            frames = []
            for shot in clip:
                row = []
                for d in dirs:
                    side = view.turned(d, shot["pose"])
                    joints = rig.solve(moves.seen_from(shot["pose"], view.HEADINGS[side]))
                    row.append(resolve.resolve(cam.shoot(joints, side, shot), a.zoom, voice))
                frames.append(row)
            meta = {
                "move": move,
                "size": size,
                "zoom": a.zoom,
                "dirs": dirs,
                "parts": cam.names,
                "cell": cam.cell,
                "recipe": facts.recipe(st, move, size),
            }
            resolve.save(out / f"{move}@{size:g}.npz", frames, json.dumps(meta))
            took = f"{time.time() - t0:.1f}s"
            print(f"DONE {st['id']} {move} @{size:g}: {len(clip)} frames x {len(dirs)} directions, {took}", flush=True)
        total += cam.count
    print(f"TOTAL {total} pictures in {time.time() - t0:.1f}s", flush=True)


main()
