"""Supported MyoHand trajectory fitting and quasi-static muscle recruitment."""
import numpy as np
import mujoco as mj
import myo_sim
from scipy import sparse
from scipy.optimize import least_squares, lsq_linear

from extract import FRAME, TIPS, enable_digit_contacts


def vector(value, length):
    if not isinstance(value, list) or len(value) != length or not all(
            type(x) in (int, float) and -1e6 < x < 1e6 for x in value):
        raise ValueError(f"Expected {length} finite numbers")
    return np.array(value, dtype=float)


def validate(request, model):
    if not isinstance(request, dict) or request.get("side") not in ("left", "right"):
        raise ValueError("Expected left or right hand")
    frames = request.get("frames")
    if not isinstance(frames, list) or not 2 <= len(frames) <= 121:
        raise ValueError("Expected 2 to 121 frames")
    bounds = request.get("bounds")
    if not isinstance(bounds, list) or len(bounds) != 2:
        raise ValueError("Expected lower and upper pose bounds")
    lo, hi = (vector(row, 27) for row in bounds)
    lo[3:26] = np.maximum(lo[3:26], model.jnt_range[:, 0])
    hi[3:26] = np.minimum(hi[3:26], model.jnt_range[:, 1])
    if np.any(hi - lo < 1e-6):
        raise ValueError("Empty joint range")
    neutral = vector(request.get("neutral"), 27)
    radii = vector(request.get("radii"), 5)
    if np.any((radii <= 0) | (radii > 20)):
        raise ValueError("Invalid fingertip radii")
    poses, times, contacts = [], [], []
    for frame in frames:
        if not isinstance(frame, dict) or not isinstance(frame.get("keys"), list):
            raise ValueError("Expected keys for each frame")
        poses.append(vector(frame.get("q"), 27))
        times.append(vector([frame.get("time")], 1)[0])
        fingers, pitches = set(), set()
        for key in frame["keys"]:
            if not isinstance(key, dict):
                raise ValueError("Expected a key load")
            finger, pitch = key.get("finger"), key.get("pitch")
            if type(finger) is not int or not 1 <= finger <= 5 or type(pitch) is not int or not 21 <= pitch <= 108:
                raise ValueError("Invalid finger or piano key")
            if finger in fingers or pitch in pitches:
                raise ValueError(f"Conflicting written contacts at {times[-1]:.4f} s")
            fingers.add(finger)
            pitches.add(pitch)
            force = vector([key.get("forceN")], 1)[0]
            if not 0 <= force <= 100:
                raise ValueError("Invalid key reaction")
            contacts.append((len(times) - 1, finger - 1, vector(key.get("target"), 3)))
    dt = np.diff(times)
    if not contacts or times[0] < -.1 or dt.min() < .001 or not np.allclose(dt, dt[0]) or times[-1] - times[0] > 2:
        raise ValueError("Expected uniform samples spanning up to two seconds with at least one contact")
    return np.array(poses), lo, hi, neutral, radii, contacts


class Hand:
    def __init__(self):
        self.model, self.data = myo_sim.load("myohand_r")
        m = self.model
        if (m.nq, m.nv, m.nu, m.na) != (23, 23, 39, 39):
            raise RuntimeError("Unexpected MyoHand model")
        m.opt.gravity[:] = FRAME.T @ [0, -9.81, 0]
        self.digits = enable_digit_contacts(m, .001)
        self.tips = [m.site(s).id for s in TIPS]
        self.moment = np.empty((m.nu, m.nv))
        self.jac = np.empty((3, m.nv))
        self.wrist = np.empty((3, m.nv))
        self.length_scale = np.diff(m.actuator_gainprm[:, :2]).ravel() / np.diff(m.actuator_lengthrange).ravel()

    def moments(self):
        d = self.data
        mj.mju_sparse2dense(self.moment, d.actuator_moment, d.moment_rownnz,
                           d.moment_rowadr, d.moment_colind)
        return self.moment

    def geometry(self, q, sign):
        m, d = self.model, self.data
        d.qpos[:] = q[3:26]
        mj.mj_fwdPosition(m, d)
        c, s = np.cos(q[26]), np.sin(q[26])
        rotation = np.array([[sign*c, 0, sign*s], [0, 1, 0], [-s, 0, c]]) @ FRAME
        relative = (d.site_xpos[self.tips] - d.xanchor[1]) @ rotation.T * 1000
        # The app translates the wrist, not the model's forearm origin.
        mj.mj_jac(m, d, self.wrist, None, d.xanchor[1], m.jnt_bodyid[1])
        jac = np.empty((5, 3, 27))
        jac[:, :, :3] = np.eye(3)
        for i, site in enumerate(self.tips):
            mj.mj_jacSite(m, d, self.jac, None, site)
            jac[i, :, 3:26] = 1000 * rotation @ (self.jac - self.wrist)
        jac[:, :, 26] = sign * np.column_stack((relative[:, 2], np.zeros(5), -relative[:, 0]))
        return relative + q[:3], jac

    def clearance(self, gaps, gradients):
        # Deepest native contact per digit pair, with a 0.5 mm buffer.
        m, d = self.model, self.data
        gaps.fill(0)
        gradients.fill(0)
        for c in d.contact:
            a, b = sorted(self.digits[c.geom])
            if a < 0 or a == b:
                continue
            pair = b * (b - 1) // 2 + a
            distance = 1000 * c.dist - .5
            if distance >= gaps[pair]:
                continue
            gaps[pair] = distance
            first, second = m.geom_bodyid[c.geom]
            mj.mj_jac(m, d, self.jac, None, c.pos, first)
            mj.mj_jac(m, d, self.wrist, None, c.pos, second)
            gradients[pair, 3:26] = 1000 * c.frame[:3] @ (self.wrist - self.jac)

    def fit(self, request):
        coarse, lo, hi, neutral, radii, contacts = validate(request, self.model)
        mj.mj_resetData(self.model, self.data)
        sign = 1 if request["side"] == "right" else -1
        n = len(coarse)
        ids, fingers, targets = zip(*contacts)
        indices = (np.array(ids), np.array(fingers))
        loaded = np.zeros((n, 5), dtype=bool)
        loaded[indices] = True
        rest = np.tile(neutral, (n, 1))
        rest[:, :3] = coarse[:, :3]
        # Optimize the complete path including both endpoints. Normalize
        # translations (mm) and joint excursions (rad) before differencing.
        scale = np.r_[40., 20., 40., (hi[3:] - lo[3:]) / 2]
        delta = sparse.diags([-np.ones(n-1), np.ones(n-1)], [0, 1], shape=(n-1, n))
        dt = request["frames"][1]["time"] - request["frames"][0]["time"]
        smooth = sparse.kron(delta, sparse.diags(.10 / (dt * scale)), format="csr")
        prior = sparse.diags(np.tile(1 / scale, n))
        positions = np.empty((n, 5, 3))
        jac = np.empty((n, 5, 3, 27))
        stretch = np.empty((n, self.model.nu))
        stretch_jac = np.zeros((n, self.model.nu, 27))
        gap = np.empty((n, 5))
        separation = np.empty((n, 10))
        separation_jac = np.empty((n, 10, 27))

        def evaluate(flat):
            for i, q in enumerate(flat.reshape(n, 27)):
                positions[i], jac[i] = self.geometry(q, sign)
                self.clearance(separation[i], separation_jac[i])
                # The passive part of MuJoCo's muscle curve starts at
                # normalized length 1. Penalize extension in units of 5%.
                length = self.data.actuator_length - self.model.actuator_lengthrange[:, 0]
                stretch[i] = np.maximum(0, length * self.length_scale + self.model.actuator_gainprm[:, 0] - 1) / .05
                stretch_jac[i, :, 3:26] = self.moments() * (self.length_scale / .05)[:, None]
            error = positions[indices] - targets
            # Keep idle pads above the black keys, easing down at the lip.
            front = np.clip((-positions[:, :, 2] - 43) / 12, 0, 1)
            gap[:] = positions[:, :, 1] - radii - 12 * front - 1
            gap[loaded] = 0
            return np.concatenate((error.ravel() / .25, np.minimum(gap, 0).ravel(),
                                   separation.ravel() / .25, stretch.ravel(),
                                   prior @ (flat - rest.ravel()), smooth @ flat))

        def derivative(flat):
            evaluate(flat)
            local = jac[indices] / .25
            rows = np.arange(local.size // 27)[:, None]
            columns = np.repeat(indices[0], 3)[:, None] * 27 + np.arange(27)
            touch = sparse.csr_matrix((local.ravel(), (np.repeat(rows, 27), columns.ravel())),
                                      shape=(len(rows), flat.size))
            z = positions[:, :, 2]
            edge = (z < -43) & (z > -55)
            free = (jac[:, :, 1] + edge[:, :, None] * jac[:, :, 2]) * (gap < 0)[:, :, None]
            extension = stretch_jac * (stretch > 0)[:, :, None]
            matrix = sparse.vstack((touch, sparse.block_diag(free), sparse.block_diag(separation_jac / .25),
                                    sparse.block_diag(extension), prior, smooth), format="csr")
            matrix.eliminate_zeros()
            return matrix

        trials, paths = [], []
        for seed in (coarse, rest):
            fit = least_squares(evaluate, np.clip(seed, lo, hi).ravel(), jac=derivative,
                                bounds=(np.tile(lo, n), np.tile(hi, n)), x_scale="jac",
                                ftol=1e-5, max_nfev=80)
            evaluate(fit.x)
            error = np.linalg.norm(positions[indices] - targets, axis=1).max()
            paths.append(fit.x.reshape(n, 27))
            trials.append(dict(errorMm=float(error), cost=float(fit.cost), converged=bool(fit.success),
                               penetrationMm=max(0., float(-separation.min() - .5))))
        selected = min(range(len(trials)), key=lambda i: (
            not trials[i]["converged"], trials[i]["penetrationMm"] > .01,
            trials[i]["errorMm"] > 1, trials[i]["cost"]))
        frames = [self.recruit(q, frame, sign) for q, frame in zip(paths[selected], request["frames"])]
        m = self.model
        issues = []
        trial = trials[selected]
        if not trial["converged"]:
            issues.append("Fit did not converge")
        if trial["errorMm"] > 1:
            issues.append("Key target missed by more than 1 mm")
        if trial["penetrationMm"] > .01:
            issues.append("Inter-digit collision")
        if any(f["residualNm"] > .001 for f in frames):
            issues.append("Unbalanced joint torque exceeds 0.001 Nm")
        return dict(issues=issues, muscles=[m.actuator(i).name for i in range(m.nu)],
                    joints=[m.joint(i).name for i in range(1, m.nv)],
                    frames=frames, starts=trials, selected=selected)

    def recruit(self, q, frame, sign):
        m, d = self.model, self.data
        tips, jac = self.geometry(q, sign)
        torque = np.zeros(m.nv - 1)
        error = 0.
        for key in frame["keys"]:
            i = key["finger"] - 1
            error = max(error, float(np.linalg.norm(tips[i] - key["target"])))
            torque += jac[i, 1, 4:26] * key["forceN"] / 1000
        d.act[:] = 0
        mj.mj_forward(m, d)
        passive = -d.actuator_force.copy()
        target = (d.qfrc_bias - d.qfrc_passive - d.qfrc_actuator)[1:] - torque
        # MuJoCo's muscle force is affine in activation at fixed length and
        # velocity. Measure both endpoints, including passive tendon loading.
        d.act[:] = 1
        mj.mj_fwdActuation(m, d)
        matrix = self.moments()[:, 1:].T * (d.actuator_force + passive)
        solve = lsq_linear(np.vstack((matrix, .001 * np.eye(m.nu))),
                           np.r_[target, np.zeros(m.nu)], bounds=(0, 1), method="bvls")
        if not solve.success:
            raise RuntimeError(solve.message)
        # BVLS can return tiny negative roundoff at the lower bound.
        d.act[:] = np.clip(solve.x, 0, 1)
        mj.mj_fwdActuation(m, d)
        residual = (d.qfrc_bias - d.qfrc_passive - d.qfrc_actuator)[1:] - torque
        return dict(time=frame["time"], q=q.tolist(), errorMm=error, keyTorqueNm=torque.tolist(),
                    residualByJointNm=residual.tolist(),
                    residualNm=float(np.linalg.norm(residual)), activation=d.act.tolist(),
                    passiveN=passive.tolist(), tensionN=(-d.actuator_force).tolist())
