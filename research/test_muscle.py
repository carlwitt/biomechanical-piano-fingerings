import unittest

import numpy as np

from muscle import Hand, validate


class MuscleTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.hand = Hand()

    def test_mirrored_key_load_and_muscle_balance(self):
        hand = self.hand
        q = np.zeros(27)
        q[3:26] = hand.model.jnt_range.mean(axis=1)
        q[26] = .15
        right, _ = hand.geometry(q, 1)
        left, _ = hand.geometry(q, -1)
        np.testing.assert_allclose(left, right * [-1, 1, 1])
        key = dict(finger=2, target=left[1], forceN=.8)
        rest = hand.recruit(q, dict(time=0, keys=[]), -1)
        load = hand.recruit(q, dict(time=0, keys=[key]), -1)
        np.testing.assert_allclose(load["passiveN"], rest["passiveN"])
        self.assertFalse(np.allclose(load["activation"], rest["activation"]))
        self.assertTrue(all(0 <= a <= 1 for a in load["activation"]))
        # Virtual work: a vertical reaction on the index pad should produce
        # the torque predicted by an independent small MCP flexion.
        q[10] += 1e-6
        moved, _ = hand.geometry(q, -1)
        expected = .8 * (moved[1, 1] - left[1, 1]) / 1e-3
        self.assertAlmostEqual(load["keyTorqueNm"][6], expected, places=6)
        self.assertGreater(abs(expected), 1e-4)
        self.assertAlmostEqual(np.linalg.norm(load["residualByJointNm"]), load["residualNm"])

    def test_reject_conflicting_keys_and_nonfinite_poses(self):
        key = dict(pitch=61, finger=2, target=[-50, 10, -70], forceN=.6)
        frames = [dict(time=t, q=[0.] * 27, keys=[key]) for t in (0, .01)]
        request = dict(side="left", frames=frames, bounds=[[-2.] * 27, [2.] * 27],
                       neutral=[0.] * 27, radii=[7.] * 5)
        frames[0]["keys"].append(dict(key, pitch=64))
        with self.assertRaisesRegex(ValueError, "Conflicting"):
            validate(request, self.hand.model)
        frames[0]["keys"].pop()
        frames[1]["q"][4] = np.nan
        with self.assertRaisesRegex(ValueError, "finite"):
            validate(request, self.hand.model)
