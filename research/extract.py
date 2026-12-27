"""Generate offline product-of-rotations data and independent MuJoCo FK fixtures."""
from pathlib import Path
import json
from importlib.metadata import version

import mujoco as mj
import myo_sim
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
TIPS = ["THtip_r", "IFtip_r", "MFtip_r", "RFtip_r", "LFtip_r"]


def enable_digit_contacts(model, margin=0.):
    # MyoHand disables inter-digit contacts in its default collision masks.
    joints = model.body_jntadr[model.geom_bodyid]
    digits = (joints - 3) // 4
    for g in np.flatnonzero((model.geom_contype != 0) & (joints >= 3)):
        bit = 2 << int(digits[g])
        model.geom_contype[g] = model.body_contype[model.geom_bodyid[g]] = bit
        model.geom_conaffinity[g] = model.body_conaffinity[model.geom_bodyid[g]] = 62 ^ bit
        model.geom_margin[g] = max(margin, model.geom_margin[g])
    return digits


def rotation(axis, degrees):
    q = np.empty(4)
    mat = np.empty(9)
    mj.mju_axisAngle2Quat(q, np.eye(3)[axis], np.radians(degrees))
    mj.mju_quat2Mat(mat, q)
    return mat.reshape(3, 3)


# Fixed registration of the forearm to the keyboard. Variable pronation,
# deviation and flexion are applied about the model's anatomical axes.
FRAME = rotation(1, -12) @ rotation(0, 3) @ rotation(2, 23) @ np.array(
    [[0., 0, -1], [-1., 0, 0], [0., 1, 0]])


def positions(d):
    # Wrist translation is prescribed independently by the arm trajectory.
    return np.array([[(p - d.xanchor[1]) @ FRAME.T * 1000 for p in
                    [d.xanchor[j], d.xanchor[j+2], d.xanchor[j+3], d.site(site).xpos]]
                    for j, site in zip(range(3, 23, 4), TIPS)])


def main():
    m, d = myo_sim.load("myohand_r")
    assert m.nq == m.njnt == 23 and np.all(m.jnt_type == mj.mjtJoint.mjJNT_HINGE)
    mj.mj_forward(m, d)
    radii, capsules, nails = [], [], []
    for j in range(3, 23, 4):
        row = []
        for k in (j, j+2, j+3):
            geoms = np.flatnonzero((m.geom_bodyid == m.jnt_bodyid[k]) &
                                   (m.geom_type == mj.mjtGeom.mjGEOM_CAPSULE) &
                                   (m.geom_contype != 0))
            assert len(geoms) == 1
            g = geoms[0]
            row.append(m.geom_size[g, 0] * 1000)
            center = d.geom_xpos[g] - d.xanchor[k]
            offset = d.geom_xmat[g].reshape((3, 3))[:, 2] * m.geom_size[g, 1]
            capsules.append((np.array([center-offset, center+offset]) @ FRAME.T * 1000).tolist())
        ellipsoids = np.flatnonzero((m.geom_bodyid == m.jnt_bodyid[j+3]) &
                                    (m.geom_type == mj.mjtGeom.mjGEOM_ELLIPSOID) &
                                    (m.geom_contype != 0))
        assert len(ellipsoids) == 1
        g = ellipsoids[0]
        nails.append(dict(offset=((d.geom_xpos[g]-d.xanchor[j+3]) @ FRAME.T * 1000).tolist(),
                          bound=float(max(m.geom_size[g]) * 1000)))
        radii.append(row)
    data = dict(version=version("myo-sim"), names=[m.joint(i).name for i in range(23)],
                limits=m.jnt_range.tolist(), axes=(d.xaxis @ FRAME.T).tolist(),
                points=positions(d).tolist(), radii=radii, capsules=capsules, nails=nails)
    header = """// MyoSim MyoHand, copyright 2025 Vikash Kumar, Vittorio Caggiano.
// Apache-2.0, see research/LICENSE-MyoSim. Modified by research/extract.py
// into neutral axes, wrist-relative landmarks (mm), limits and contact radii.
"""
    (ROOT/'src/engine/myohand.ts').write_text(header+'export const anatomy = '+json.dumps(data, indent=2)+'\n')
    rng = np.random.default_rng(42)
    checks = []
    for _ in range(12):
        d.qpos[:] = rng.uniform(*m.jnt_range.T)
        mj.mj_forward(m, d)
        checks.append(dict(q=d.qpos.tolist(), points=positions(d).tolist()))
    (ROOT/'research/fk-reference.json').write_text(json.dumps(checks)+'\n')
    print("MyoHand", data['version'], m.nq, "coordinates", m.nu, "actuators", radii)


if __name__ == "__main__":
    main()
