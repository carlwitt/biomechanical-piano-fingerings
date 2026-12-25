"""Export the ancestor chains of both wrist hinges and a MuJoCo FK cross-check."""
import json
from importlib.metadata import version
from pathlib import Path

import mujoco as mj
import myo_sim
import numpy as np

root = Path(__file__).resolve().parents[1]
m, d = myo_sim.load("myotorso_arms")
mj.mj_forward(m, d)
frame = np.array([[-1., 0, 0], [0, 0, 1], [0, 1, 0]])
origin = d.xanchor[0].copy()


def point(j):
    return (1000 * (frame @ (d.xanchor[j] - origin))).round(8).tolist()


links = {}
for i in range(m.neq):
    if m.eq_type[i] == mj.mjtEq.mjEQ_JOINT and m.eq_obj2id[i] >= 0:
        assert not m.eq_data[i, [0, 2, 3, 4]].any()
        links[int(m.eq_obj1id[i])] = (int(m.eq_obj2id[i]), float(m.eq_data[i, 1]))


def chain(joints, drivers):
    limits = m.jnt_range[drivers].copy()
    hinges = []
    for j in joints:
        parent, gain = links.get(j, (j, 1.))
        k = drivers.index(parent)
        lo, hi = sorted(m.jnt_range[j] / gain)
        limits[k] = [max(lo, limits[k, 0]), min(hi, limits[k, 1])]
        hinges.append([k, gain, *point(j), *(frame @ d.xaxis[j]).round(10).tolist()])
    return dict(names=[m.joint(j).name for j in drivers], limits=limits.tolist(), hinges=hinges)


arms = {}
for side, offset in [('right', 0), ('left', 38)]:
    j = offset + 34
    assert m.joint(j).name == 'deviation_' + side[0]
    arms[side] = dict(**chain(range(j-16, j), [j-6, j-5, j-3, j-2, j-1]), wrist=point(j),
                      humerus=m.body_mass[m.jnt_bodyid[j-3]],
                      forearm=sum(m.body_mass[m.jnt_bodyid[j-2:j]]))
model = dict(version=version('myo-sim'), spine=chain([0, 1, 2, *range(6, 18)], [0, 1, 2]), **arms)
(root / 'src/engine/myo-upper.ts').write_text(
    '// MyoSim myotorso_arms, copyright 2025 Vikash Kumar, Vittorio Caggiano.\n'
    '// Apache-2.0, see research/LICENSE-MyoSim. Reduced by research/extract_upper.py.\n'
    '// Each row holds driver index, coupling, pivot in mm and unit axis.\n'
    'export const upper = ' + json.dumps(model, indent=2) + '\n')

fixtures = []
for spine, arm in [([0]*3, [0]*5), ([-.08, .14, -.18], [1.32, .44, .29, 1.15, 1.35])]:
    d.qpos[:3] = spine
    for offset in [0, 38]:
        d.qpos[np.array([28, 29, 31, 32, 33])+offset] = arm
    for j, (driver, gain) in links.items():
        d.qpos[j] = gain * d.qpos[driver]
    mj.mj_forward(m, d)
    fixtures.append(dict(spine=spine, arm=arm, right=[point(j) for j in [29, 32, 34]],
                         left=[point(j) for j in [67, 70, 72]]))
(root / 'research/upper-reference.json').write_text(json.dumps(fixtures, indent=2) + '\n')
