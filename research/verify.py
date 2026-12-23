"""Compare the exported hand landmarks with independent MuJoCo forward kinematics."""
import sys
import subprocess
from collections import Counter
import numpy as np
from extract import mj, myo_sim, FRAME, TIPS, ROOT


def verify(midi):
    model, data = myo_sim.load("myohand_r")
    # MyoHand disables inter-digit contacts in its default collision masks.
    # Give each digit a unique bit and enable contacts with the other four.
    joints = model.body_jntadr[model.geom_bodyid]
    for g in np.flatnonzero((model.geom_contype != 0) & (joints >= 3)):
        digit = (joints[g]-3)//4
        bit = 2 << int(digit)
        model.geom_contype[g] = model.body_contype[model.geom_bodyid[g]] = bit
        model.geom_conaffinity[g] = model.body_conaffinity[model.geom_bodyid[g]] = 62 ^ bit
    data.qpos[:] = np.random.default_rng(42).uniform(*model.jnt_range.T)
    mj.mj_fwdPosition(model, data)
    assert any(c.dist < -1e-5 for c in data.contact), "positive control failed"
    sites = [model.site(s).id for s in TIPS]
    ids = np.array([[j, j+2, j+3] for j in range(3, 23, 4)])
    count, high, peak, contact_frames = 0, 0., 0., 0
    pairs = Counter()
    deepest = {}
    seen = set()
    with subprocess.Popen(["node", "--experimental-strip-types", ROOT/"research/poses.ts", midi],
                          stdout=subprocess.PIPE) as process:
        while block := process.stdout.read(256 * 90 * 8):
            inputs = np.frombuffer(block, dtype=np.float64).reshape(-1, 90)
            expected = inputs[:, 30:].reshape(-1, 5, 4, 3)
            actual = np.empty_like(expected)
            for i, row in enumerate(inputs):
                time, side = row[:2]
                data.qpos[:] = row[6:29]
                mj.mj_fwdPosition(model, data)
                actual[i, :, :3] = data.xanchor[ids] - data.xanchor[1]
                actual[i, :, 3] = data.site_xpos[sites] - data.xanchor[1]
                contacts = [c for c in data.contact if c.dist < -1e-5]
                if contacts:
                    contact_frames += 1
                for c in contacts:
                    peak = max(peak, -1000*c.dist)
                    pair = tuple(model.body(model.geom_bodyid[g]).name for g in c.geom)
                    pairs[pair] += 1
                    deepest[pair] = max(deepest.get(pair, (0.,0.)), (round(-1000*c.dist, 3), round(float(time), 3)))
                if time in (16.55, 56.75):
                    seen.add((float(time), "R" if side > 0 else "L", len(contacts)))
            # Wrist translation, scale, the external arm heading and the
            # left-hand reflection belong to the piano simulation.
            actual = (actual @ FRAME.T) * (1000 * inputs[:, 2, None, None, None])
            theta = inputs[:, 29, None, None]
            x = actual[..., 0].copy()
            z = actual[..., 2].copy()
            actual[..., 0] = (x*np.cos(theta) + z*np.sin(theta)) * inputs[:, 1, None, None]
            actual[..., 2] = z*np.cos(theta) - x*np.sin(theta)
            actual += inputs[:, None, None, 3:6]
            error = np.linalg.norm(actual-expected, axis=3).max()
            if not np.isfinite(error):
                raise SystemExit("Non-finite landmarks")
            high = max(high, error)
            count += len(inputs)
        if process.wait():
            raise SystemExit("Replay export failed")
    print(f"{count:,} hand poses, maximum landmark error {high:.3g} mm")
    print("Native MyoHand self-contact, independent of browser volumes")
    print("Hand frames", contact_frames, "peak penetration (mm)", round(peak, 4))
    print("Frequent pairs", pairs.most_common(8))
    print("Peak mm and time per pair", deepest)
    print("Time, hand, native contacts", sorted(seen))
    if not count or not np.isfinite(high) or high > 1e-8:
        raise SystemExit("Forward kinematics mismatch")
    if contact_frames:
        raise SystemExit("MyoHand self-contact detected")


if __name__ == "__main__":
    verify(sys.argv[1])
