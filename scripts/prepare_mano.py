"""Pack the local MANO v1.2 mean hands for browser playback. Requires NumPy."""
import pickle
from pathlib import Path

import numpy as np
from numpy.lib import NumpyVersion

if NumpyVersion(np.__version__) >= '2.0.0':
    from numpy._core.multiarray import _reconstruct
else:
    from numpy.core.multiarray import _reconstruct


class Unused:
    """Placeholder for the sparse regressor and Chumpy shape expressions."""


class ModelReader(pickle.Unpickler):
    # The v1.2 files use Python 2 names. Only the dense arrays are needed.
    def find_class(self, module, name):
        return {
            ('numpy.core.multiarray', '_reconstruct'): _reconstruct,
            ('numpy', 'ndarray'): np.ndarray,
            ('numpy', 'dtype'): np.dtype,
            ('__builtin__', 'set'): set,
            ('scipy.sparse.csc', 'csc_matrix'): Unused,
            ('chumpy.reordering', 'Select'): Unused,
            ('chumpy.ch', 'Ch'): Unused,
        }[module, name]


def hand(path):
    with path.open('rb') as source:
        data = ModelReader(source, encoding='latin1').load()
    parents = data['kintree_table'][0, 1:]
    if list(parents) != [0, 1, 2, 0, 4, 5, 0, 7, 8, 0, 10, 11, 0, 13, 14]:
        raise ValueError(f'Unexpected joint order in {path}')
    wrist = data['J'][0]
    arrays = [
        ((data['J'] - wrist) * 1000, (16, 3)),
        ((data['v_template'] - wrist) * 1000, (778, 3)),
        (data['weights'], (778, 16)),
        (data['posedirs'] * 1000, (778, 3, 135)),
        (data['f'], (1538, 3)),
    ]
    if any(a.shape != shape or not np.isfinite(a).all() for a, shape in arrays):
        raise ValueError(f'Unexpected MANO data in {path}')
    return b''.join(a.astype('<u2' if a is data['f'] else '<f4').tobytes() for a, _ in arrays)


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[1]
    models = root / 'mano_v1_2' / 'models'
    packed = b'MANO1.2\0' + hand(models / 'MANO_LEFT.pkl') + hand(models / 'MANO_RIGHT.pkl')
    target = root / 'output' / 'hands.mano'
    target.parent.mkdir(exist_ok=True)
    target.write_bytes(packed)
    print(f'Prepared {target} for local use only.')
