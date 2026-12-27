"""Export the MyoHand tendon paths and muscle curves for the offline solver."""
from importlib.metadata import version
from pathlib import Path
from xml.etree import ElementTree as ET

import mujoco as mj
import myo_sim
import numpy as np

ROOT = Path(__file__).resolve().parents[1]


def extract():
    spec = myo_sim.FRAGMENT_SPEC_BUILDERS["hand"]()
    spec.compile()
    root = ET.fromstring(spec.to_xml())
    root.find("compiler").attrib = {"angle": "radian"}
    root.remove(root.find("asset"))
    root.remove(root.find("contact"))
    world = root.find("worldbody")
    # The upper arm is fixed and is the most proximal tendon attachment.
    world[:] = [world.find(".//body[@name='humerus_r']")]
    tendons = root.find("tendon")
    used = {value for path in tendons for part in path for value in part.attrib.values()}
    for body in world.iter("body"):
        for el in list(body):
            if el.tag == "camera" or (el.tag in ("geom", "site") and el.get("name") not in used):
                body.remove(el)
    defaults = root.find("default")
    muscle = defaults.find("default[@class='myoarm_forearm_muscle']/general")
    defaults[:] = [defaults.find("geom"), muscle]
    for el in root.iter():
        el.attrib.pop("class", None)
        el.attrib.pop("childclass", None)
    ET.indent(root)
    return ET.tostring(root, encoding="unicode")


def main():
    xml = extract()
    reduced = mj.MjModel.from_xml_string(xml)
    data = mj.MjData(reduced)
    source, original = myo_sim.load("myohand_r")
    assert (reduced.nq, reduced.nu) == (23, 39)
    rng = np.random.default_rng(42)
    for _ in range(12):
        data.qpos[:] = original.qpos[:] = rng.uniform(*source.jnt_range.T)
        for m, d in [(reduced, data), (source, original)]:
            mj.mj_fwdPosition(m, d)
            mj.mj_fwdActuation(m, d)
        np.testing.assert_allclose(data.actuator_length, original.actuator_length, atol=1e-6)
        np.testing.assert_allclose(data.actuator_force, original.actuator_force, atol=.01)
    header = f"""<!-- MyoSim MyoHand {version('myo-sim')}, copyright 2025 Vikash Kumar, Vittorio Caggiano.
     Apache-2.0, see research/LICENSE-MyoSim. Reduced by research/extract_muscles.py
     for prescribed poses and passive tension only. -->
"""
    (ROOT / 'src/engine/myohand-muscles.xml').write_text(header + xml + '\n')
    print(f"Verified {reduced.nu} muscles at 12 poses against the source MyoHand.")


if __name__ == "__main__":
    main()
