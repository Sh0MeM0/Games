"""Re-encode only the region surrounding the title prompt in a Wii layout."""

from common import *
from avbuild import pack
import ndspy.lz10 as lz


def boundaries(d):
    r = 0
    p = 4
    while r < int.from_bytes(d[1:4], "little"):
        yield r, p
        flag = d[p]
        p += 1
        for i in range(8):
            if flag & (128 >> i):
                r += 3 + (d[p] >> 4)
                p += 2
            else:
                r += 1
                p += 1


def exact(raw, size):
    # Reserve a suffix for literal runs so that the following LZ10 groups stay put.
    d = pack(raw)
    steps = list(boundaries(d))
    for n, p in steps:
        left = size - (p - 4)
        nr = len(raw) - n
        if left > nr * 9 // 8 or left < 21:
            continue
        # G groups of 8, k references and 8*G-k literals use 9*G+k bytes.
        groups, k = divmod(left, 9)
        if nr - 8 * groups < k * 2 or nr - 8 * groups > 17 * k or k > groups * 8:
            continue
        extra = nr - 8 * groups
        suffix = bytearray()
        pos = n
        for i in range(groups):
            a = len(suffix)
            suffix.append(0)
            for j in range(8):
                if k:
                    low = max(3, 1 + extra - 17 * (k - 1))
                    high = min(18, 1 + extra - 2 * (k - 1))
                    for width in range(high, low - 1, -1):
                        loc = raw.rfind(raw[pos : pos + width], max(0, pos - 4096), pos)
                        if loc >= 0:
                            suffix[a] |= 128 >> j
                            suffix += struct.pack(
                                ">H", ((width - 3) << 12) | (pos - loc - 1)
                            )
                            extra -= width - 1
                            pos += width
                            k -= 1
                            break
                    else:
                        suffix.append(raw[pos])
                        pos += 1
                else:
                    suffix.append(raw[pos])
                    pos += 1
        if not k and not extra and pos == len(raw):
            out = d[4:p] + suffix
            assert len(out) == size
            return out
    raise ValueError("No exact LZ10 fit")


def title(caption):
    path = Path("lyt/title.bin.uk")
    src = Path("R8PP/files", path).read_bytes()
    d = bytearray(lz.decompress(src))
    assert d[:4] == bytes.fromhex("55aa382d")
    r = struct.unpack_from(">I", d, 4)[0]
    n = struct.unpack_from(">I", d, r + 8)[0]
    for j in range(n):
        k, a, size = struct.unpack_from(">III", d, r + j * 12)
        if d[r + n * 12 + (k & 0xFFFFFF) :].split(b"\0")[0] == b"pushu_botan_e.tpl":
            break
    else:
        raise ValueError("Missing title prompt")
    assert size == 6976 and struct.unpack_from(">2HII", d, a + 20) == (48, 144, 2, 64)
    start = a + 64
    end = a + size
    z = np.zeros((48, 144), np.uint8)
    pix = caption("НАЖМИ", 132, 25)
    y, x = np.nonzero(pix)
    x += (144 - pix.shape[1]) // 2
    y += 11
    for i in range(-3, 4):
        for j in range(-3, 4):
            if i * i + j * j <= 11:
                z[y + i, x + j] = 240
    z[y, x] = 255
    d[start:end] = z.reshape(12, 4, 18, 8).transpose(0, 2, 1, 3).tobytes()
    groups = list(boundaries(src))
    a, p = max(t for t in groups if t[0] <= start)
    for b, q in [t for t in groups if t[0] >= end + 4096][:80]:
        try:
            encoded = exact(bytes(d[a:b]), q - p)
        except ValueError:
            continue
        dst = src[:p] + encoded + src[q:]
        assert len(src) == len(dst) and lz.decompress(dst) == d
        print("Wii title", p, q, len(encoded))
        out = Path("out/Wii/files", path)
        out.parent.mkdir(exist_ok=True, parents=True)
        out.write_bytes(dst)
        return
    raise ValueError("Cannot preserve offsets of title archive")
