from pathlib import Path
import numpy as np
from hashlib import sha256
import struct, zlib, json


def var(n):
    assert n >= 0
    buf = bytearray()
    while n >= 128:
        buf.append(n & 127)
        n = (n >> 7) - 1
    buf.append(n | 128)
    return buf


def crc(data):
    return struct.pack("<I", zlib.crc32(data))


def bps(base, out):
    assert len(base) == len(out)
    patch = bytearray(b"BPS1") + var(len(base)) + var(len(out)) + var(0)
    changes = np.flatnonzero(
        np.frombuffer(base, np.uint8) != np.frombuffer(out, np.uint8)
    )
    k = 0
    for part in np.split(changes, np.where(np.diff(changes) > 3)[0] + 1):
        a, b = int(part[0]), int(part[-1]) + 1
        if k < a:
            patch += var((a - k - 1) * 4)
        patch += var((b - a - 1) * 4 + 1) + out[a:b]
        k = b
    if k < len(out):
        patch += var((len(out) - k - 1) * 4)
    patch += crc(base) + crc(out)
    patch += crc(patch)
    return patch


folder = Path("../Games/installer/assets")
idx = []
h = lambda d: sha256(d).hexdigest()
for id, name in [
    ("YVSE", "From the Abyss"),
    ("YYBE", "Blue Dragon Plus"),
    ("ACOE", "Contact"),
    ("AVCE", "Magical Starsign"),
    ("CD6J", "7th Dragon"),
]:
    orig = next(
        f
        for f in Path("games").glob("*.nds")
        if f.open("rb").read(16)[12:16] == id.encode()
    )
    d = orig.read_bytes()
    ru = Path("out/" + id + ".nds").read_bytes()
    bp = bps(d, ru)
    (folder / (id + ".bps")).write_bytes(bp)
    idx.append(dict(ID=id, Name=name, Input=h(d), Output=h(ru), Patch=id + ".bps"))
    print(name, len(bp))
idx.append(
    dict(
        ID="R8PP01",
        Name="Super Paper Mario",
        Input=h(next(Path("games").glob("*.wbfs")).read_bytes()),
        Output=h((folder / "R8PP.xml").read_bytes() + (folder / "ru.bin").read_bytes()),
        Patch="R8PP.xml",
    )
)
(folder / "index.json").write_text(json.dumps(idx, indent=2) + "\n")
