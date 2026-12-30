"""Rebuild the Godot XR hand mesh from hand_r.gltf. See README for the source."""
import base64
import json
from pathlib import Path
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
anatomy = json.loads((ROOT / 'src/engine/myohand.ts').read_text().split('export const anatomy = ')[1])
target = np.array(anatomy['points'])


def godot(path):
    model = json.loads(Path(path).read_text())
    data = base64.b64decode(model['buffers'][0]['uri'].split(',')[1])

    def read(index):
        a = model['accessors'][index]
        view = model['bufferViews'][a['bufferView']]
        dtype = np.dtype({5126: '<f4', 5123: '<u2', 5121: 'u1'}[a['componentType']])
        offset = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.frombuffer(data, dtype, view['byteLength'] // dtype.itemsize, offset).reshape(a['count'], -1)

    mesh = model['meshes'][0]['primitives'][0]
    p, joints, weights = [read(mesh['attributes'][key]) for key in ('POSITION', 'JOINTS_0', 'WEIGHTS_0')]
    faces = read(mesh['indices']).reshape(-1, 3)
    p = p[:, [1, 0, 2]] * [-1000, 1000, 1000]
    # Weld the UV seams. The four metacarpals follow the palm on this rig.
    p, keep, inverse = np.unique(p.round(3), axis=0, return_index=True, return_inverse=True)
    w = np.zeros((len(p), 16))
    for f in range(5):
        for k in range(3):
            w[:, 3*f+k+1] = (weights[keep] * (joints[keep] == 5*f+k+1)).sum(1)
    w[:, 0] = np.maximum(0, 1 - w.sum(1))
    # Section centers in mm, ending at the pad center, inside the surface.
    centers = [[[-23,-10,-14], [-46,-12,-39], [-70,-21,-70], [-82,-26,-90]],
               [[-27,16,-81], [-32,18,-116], [-37,14,-146], [-40,10,-165]],
               [[2,14,-81], [4,16,-125], [5,11,-156], [6,7,-177]],
               [[24,10,-75], [32,12,-112], [38,7,-138], [42,3,-164]],
               [[45,4,-66], [51,1,-95], [58,-4,-112], [61,-9,-127]]]
    return p, inverse.reshape(-1)[faces], w, np.array(centers)


def save(p, faces, w, source):
    # Fit the palm between wrist and knuckles. Taper the cuff into the sleeve.
    base = source[1:, 0]
    scale = target[1:, 0, 2].mean() / base[:, 2].mean()
    palm = p * [.68, .76, scale]
    offset = target[1:, 0] - base * [.68, .76, scale]
    proximity = 1 / (100 + ((p[:, None] - base)**2).sum(2))
    palm += (proximity @ offset / proximity.sum(1, keepdims=True)) * np.clip(-p[:, 2:] / 65, 0, 1)
    cuff = np.clip((p[:, 2:] + 12) / 30, 0, 1)
    palm[:, :2] *= 1 - .72*cuff
    palm[:, 2:] = np.minimum(palm[:, 2:], 7 + p[:, 2:]*.04)
    # Keep the wrist inside the forearm even when the thumb abducts.
    w[:, 1:] *= np.clip(-p[:, 2:] / 32, 0, 1)
    w[:, 0] = 1 - w[:, 1:].sum(1)
    rest = palm*w[:, :1]
    for f in range(5):
        for k in range(3):
            a, b = source[f, k:k+2]
            c, d = target[f, k:k+2]
            u = (b-a) / np.linalg.norm(b-a)
            v = (d-c) / np.linalg.norm(d-c)
            # Shortest rotation between the two bones. Stretch only along the axis.
            x, y, z = np.cross(u, v)
            skew = np.array([[0,-z,y], [z,0,-x], [-y,x,0]])
            rotate = np.eye(3) + skew + skew @ skew / (1 + u@v)
            along = ((p-a) @ u)[:, None]
            mapped = c + along*(d-c)/np.linalg.norm(b-a) + .76*(p-a-along*u) @ rotate.T
            rest += mapped * w[:, [1+3*f+k]]
    # Split the low-poly triangles, preserving shared edges. A light
    # smoothing pass below rounds off the silhouettes of bent joints.
    edges = np.stack((faces, np.roll(faces, -1, axis=1)), axis=-1).reshape(-1, 2)
    edges, mids = np.unique(np.sort(edges, axis=1), axis=0, return_inverse=True)
    a, b, c = faces.T
    ab, bc, ca = mids.reshape(-1, 3).T + len(p)
    faces = np.vstack([np.column_stack(tri) for tri in
                       [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]])
    rest = np.vstack((rest, rest[edges].mean(1)))
    w = np.vstack((w, w[edges].mean(1)))
    # Relax the transition through the webbing after retargeting.
    a, b = faces.flatten(), np.roll(faces, 1, axis=1).flatten()
    degree = np.bincount(a, minlength=len(rest))[:, None]

    for _ in range(3):
        avg = np.zeros_like(rest)
        np.add.at(avg, a, rest[b])
        rest += (avg/degree - rest) * .54

    ids = np.argsort(-w, axis=1)[:, :4]
    weights = np.take_along_axis(w, ids, axis=1)
    weights /= weights.sum(1, keepdims=True)
    def ints(data):
        return data.round().astype(int).flatten().tolist()
    data = dict(points=ints(rest*100), faces=ints(faces), joints=ints(ids), weights=ints(weights*1000))
    (ROOT / 'src/view/skins/godot.json').write_text(json.dumps(data, separators=(',', ':'))+'\n')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('Usage: python3 scripts/prepare_skins.py hand_r.gltf')
    save(*godot(sys.argv[1]))
