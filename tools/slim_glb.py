"""Strip unused animation clips from KayKit adventurer GLBs.

The adventurer models (Barbarian, Mage, Rogue_Hooded) ship ~76 animation clips each, which
makes every file ~3.5 MB although the game plays only a handful. This keeps the listed clips,
drops the rest, and repacks the binary buffer without the orphaned keyframe data.
Meshes, skins, materials and textures are copied unchanged, so the model looks identical.

Usage:
    python tools/slim_glb.py                 # slim the three adventurer GLBs in place
    python tools/slim_glb.py in.glb out.glb  # slim one file

Only needs the Python standard library. If js/entities.js starts using another clip, add its
name to KEEP and re-run this on the original KayKit files (the clips removed here are gone).
"""
import json
import os
import struct
import sys

# Every clip js/entities.js and js/models.js look up by name.
KEEP = [
    'Idle', 'Walking_A', 'Running_A',   # movement (createModelMixer)
    'Death_A',                          # DEATH_CLIPS
    '1H_Melee_Attack_Chop',             # molten & infantry attack
    '2H_Melee_Attack_Slice',            # knight attack
    '2H_Ranged_Shoot',                  # archer attack
    'Spellcast_Shoot',                  # healer cast
]
DEFAULT_FILES = ['Barbarian.glb', 'Mage.glb', 'Rogue_Hooded.glb']
GLB_MAGIC, CHUNK_JSON, CHUNK_BIN = 0x46546C67, 0x4E4F534A, 0x004E4942


def read_glb(path):
    data = open(path, 'rb').read()
    magic, _version, _length = struct.unpack_from('<III', data, 0)
    assert magic == GLB_MAGIC, f'{path} is not a GLB'
    off, gltf, binary = 12, None, b''
    while off < len(data):
        clen, ctype = struct.unpack_from('<II', data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == CHUNK_JSON:
            gltf = json.loads(chunk)
        elif ctype == CHUNK_BIN:
            binary = chunk
        off += 8 + clen
    return gltf, binary


def write_glb(path, gltf, binary):
    js = json.dumps(gltf, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    binary += b'\0' * (-len(binary) % 4)
    total = 12 + 8 + len(js) + 8 + len(binary)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', GLB_MAGIC, 2, total))
        f.write(struct.pack('<II', len(js), CHUNK_JSON) + js)
        f.write(struct.pack('<II', len(binary), CHUNK_BIN) + binary)


def slim(gltf, binary, keep):
    names = [a['name'] for a in gltf.get('animations', [])]
    missing = [k for k in keep if k not in names]
    if missing:
        print('  warning: clips not in file:', missing)
    gltf['animations'] = [a for a in gltf.get('animations', []) if a['name'] in keep]

    # Accessors still referenced after the cut.
    used_acc = set()
    for mesh in gltf.get('meshes', []):
        for prim in mesh['primitives']:
            used_acc.update(prim['attributes'].values())
            if 'indices' in prim:
                used_acc.add(prim['indices'])
            for target in prim.get('targets', []):
                used_acc.update(target.values())
    for skin in gltf.get('skins', []):
        if 'inverseBindMatrices' in skin:
            used_acc.add(skin['inverseBindMatrices'])
    for anim in gltf['animations']:
        for s in anim['samplers']:
            used_acc.update((s['input'], s['output']))
    for acc in gltf['accessors']:
        assert 'sparse' not in acc, 'sparse accessors are not handled'

    acc_map = {old: new for new, old in enumerate(sorted(used_acc))}
    accessors = [gltf['accessors'][old] for old in sorted(used_acc)]

    used_bv = {a['bufferView'] for a in accessors if 'bufferView' in a}
    used_bv.update(img['bufferView'] for img in gltf.get('images', []) if 'bufferView' in img)

    # Repack the kept buffer views back to back, 4-byte aligned.
    bv_map, views, out = {}, [], bytearray()
    for old in sorted(used_bv):
        bv = dict(gltf['bufferViews'][old])
        assert bv.get('buffer', 0) == 0
        out += b'\0' * (-len(out) % 4)
        start = bv.get('byteOffset', 0)
        chunk = binary[start: start + bv['byteLength']]
        bv['byteOffset'] = len(out)
        out += chunk
        bv_map[old] = len(views)
        views.append(bv)

    for a in accessors:
        if 'bufferView' in a:
            a['bufferView'] = bv_map[a['bufferView']]
    for img in gltf.get('images', []):
        if 'bufferView' in img:
            img['bufferView'] = bv_map[img['bufferView']]
    for mesh in gltf.get('meshes', []):
        for prim in mesh['primitives']:
            prim['attributes'] = {k: acc_map[v] for k, v in prim['attributes'].items()}
            if 'indices' in prim:
                prim['indices'] = acc_map[prim['indices']]
            if 'targets' in prim:
                prim['targets'] = [{k: acc_map[v] for k, v in t.items()} for t in prim['targets']]
    for skin in gltf.get('skins', []):
        if 'inverseBindMatrices' in skin:
            skin['inverseBindMatrices'] = acc_map[skin['inverseBindMatrices']]
    for anim in gltf['animations']:
        for s in anim['samplers']:
            s['input'], s['output'] = acc_map[s['input']], acc_map[s['output']]

    gltf['accessors'] = accessors
    gltf['bufferViews'] = views
    out += b'\0' * (-len(out) % 4)
    gltf['buffers'] = [{'byteLength': len(out)}]
    return gltf, bytes(out)


def run(src, dst):
    gltf, binary = read_glb(src)
    before = os.path.getsize(src)
    gltf, binary = slim(gltf, binary, KEEP)
    write_glb(dst, gltf, binary)
    print(f'{os.path.basename(dst)}: {before / 1024:.0f} KB -> {os.path.getsize(dst) / 1024:.0f} KB,'
          f' clips: {[a["name"] for a in gltf["animations"]]}')


if __name__ == '__main__':
    if len(sys.argv) == 3:
        run(sys.argv[1], sys.argv[2])
    else:
        here = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'kaykit', 'enemies')
        for name in DEFAULT_FILES:
            p = os.path.join(here, name)
            run(p, p)
