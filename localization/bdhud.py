"""Edit 4bpp sprites and 8bpp backgrounds, retaining both FARC and ACG frame offsets."""

from common import *
from avbuild import pack
import ndspy.lz10 as lz


def frames(x):
    assert x[:4] == b"acg "
    n = u32(x, 4)
    for j in range(n):
        pos = 8 + n * 4 + u32(x, 8 + 4 * j)
        wh = u32(x, pos)
        yield j, pos, wh & 1023, (wh >> 10) & 1023, wh >> 24


def decode_frame(d, w, h):
    p = 0
    z = bytearray()
    while p < len(d):
        flag = d[p]
        p += 1
        z += bytes(2 * (flag & 15))
        n = 2 * (flag >> 4)
        z += d[p : p + n]
        p += n
    assert len(z) * 2 == w * h and p == len(d)
    a = np.frombuffer(z, np.uint8)
    return (
        np.array([a & 15, a >> 4])
        .T.reshape(h // 8, w // 8, 8, 8)
        .transpose(0, 2, 1, 3)
        .reshape(h, w)
    )


def encode_frame(z):
    h, w = z.shape
    assert z.max() < 16
    pix = z.reshape(h // 8, 8, w // 8, 8).transpose(0, 2, 1, 3).reshape(-1, 2)
    d = np.uint8(pix[:, 0] + 16 * pix[:, 1]).tobytes()
    k = 0
    result = bytearray()
    while k < len(d):
        start = k
        while k < min(len(d), start + 30) and d[k : k + 2] == b"\0\0":
            k += 2
        zero = (k - start) // 2
        a = k
        while k < min(len(d), a + 30) and d[k : k + 2] != b"\0\0":
            k += 2
        result.append(((k - a) // 2 << 4) | zero)
        result += d[a:k]
    return result


def ink(z, word, center, y, height, fg, stroke=None, scale=1):
    m = np.hstack([np.pad(mask[c], ((0, 0), (0, 1))) for c in word])[:, :-1]
    m = np.repeat(m[np.arange(height) * 7 // height], scale, axis=1)
    py, px = np.nonzero(m)
    px += center - m.shape[1] // 2
    py += y
    assert (
        px.min() >= 0
        and px.max() < z.shape[1]
        and py.min() >= 0
        and py.max() < z.shape[0]
    )
    if stroke is not None:
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                z[
                    (py + i).clip(0, z.shape[0] - 1), (px + j).clip(0, z.shape[1] - 1)
                ] = stroke
    z[py, px] = fg


def draw(part, get):
    if part == 1439:
        for ids, word in [
            ([0, 1], "НОВАЯ ИГРА"),
            ([6, 7], "ЗАГРУЗИТЬ"),
            ([8, 9], "УРОКИ"),
        ]:
            z = np.hstack([get(j) for j in ids])
            z[1:15] = 12
            ink(z, word, z.shape[1] // 2, 3, 10, 7, 3)
            get(ids[0])[:] = z[:, :32]
            get(ids[1])[:] = z[:, 32:]
        z = np.hstack([get(j) for j in range(10, 14)])
        y, x = np.indices(z.shape)
        distance = np.sqrt((y - 39) ** 2 + np.maximum(abs(x - 120) - 85, 0) ** 2)
        z[:] = np.uint8(np.clip((distance - 12) * 0.72 + 1, 1, 15))
        ink(z, "КОСНИТЕСЬ ЭКРАНА", 120, 29, 20, 15, 1, 2)
        for j in range(4):
            get(j + 10)[:] = z[:, 64 * j : 64 * (j + 1)]
        return 4
    if part == 2147:
        for i in (12, 13, 14):
            z = get(i)
            z[:16, :18].fill(0)
            ink(z, "ОЗ", 8, 5, 8, 15, 1)
        z = get(66)
        z[6:17, 7:25] = 1
        ink(z, "ВСЕ", 15, 7, 9, 10)
        return 2
    if part == 2148:
        for j, word in [(0, "ПОБЕДА"), (5, "ПРОВАЛ")]:
            z = np.hstack([get(j), get(j + 1)])
            z[2:15, 10:54] = z[2:15, 8:9]
            ink(z, word, 32, 3, 10, 7, 2)
            get(j)[:] = z[:, :32]
            get(j + 1)[:] = z[:, 32:]
        return 2
    if part == 2150:
        # Separate animation cells for each letter in the two colour variants.
        for group, fg, stroke in [
            ([24, 22, 19, 20, 14, 18, 17, 16, 15], 14, 1),
            ([21, 23, 25, 26, 27, 28, 29, 30, 31], 15, 11),
        ]:
            for j, text, x in zip(group, "ИДЁТ БОЙ!", [6, 4, 5, 5, 4, 4, 4, 9, 9]):
                z = get(j)
                z.fill(0)
                if text == " ":
                    continue
                ink(z, text, x, 2, 7, fg, stroke)
        z = get(32)
        z.fill(0)
        ink(z, "ПАУЗА", 32, 19, 10, 5, 1, 2)
        z = get(94)
        z.fill(0)
        ink(z, "ВРЕМЯ", 16, 4, 8, 15, 1)
        return 3


# 8bpp tiled backgrounds. 2092 is the plain grid without a title.
# A cyan route crosses the right edge of the old text on several maps.
MAP_END = {
    2068: [65] * 7 + [53, 52, 51, 51],
    2072: [57] * 11,
    2073: [65] * 10 + [64],
    2076: [65] * 4 + [64] + [63] * 6,
    2078: [65] + [63] * 3 + [62] * 3 + [63] * 4,
    2079: [65] + [42] * 10,
    2081: [65] * 6 + [64] + [61] * 4,
    2084: [65, 43] + [42] * 9,
    2086: [42] * 8 + [41, 42, 42],
    2094: [42] * 8 + [41, 42, 42],
}
# Foreground indices selected from the palette of each map.
MAP_INK = dict(
    zip(
        [*range(2064, 2092), 2093, 2094, 2095],
        [
            168,
            205,
            247,
            206,
            149,
            233,
            163,
            154,
            145,
            154,
            170,
            167,
            222,
            144,
            113,
            133,
            240,
            239,
            132,
            13,
            133,
            233,
            143,
            250,
            223,
            242,
            204,
            227,
            191,
            143,
            74,
        ],
        strict=True,
    )
)


def map_label(raw, part):
    assert list(frames(raw)) == [(0, 12, 256, 192, 16)]
    assert len(raw) == 49172 and u32(raw, 16) == 49152
    a = (
        np.frombuffer(raw, np.uint8, offset=20)
        .reshape(24, 32, 8, 8)
        .transpose(0, 2, 1, 3)
        .reshape(192, 256)
        .copy()
    )
    fg = MAP_INK[part]
    assert fg in raw[20:] and fg != a[5, 12]
    for y, stop in enumerate(MAP_END.get(part, [65] * 11), 10):
        a[y, 11:stop] = a[5, 12]
    ink(a, "КАРТА", 26, 11, 7, fg)
    a[19, 11:41] = fg
    raw[20:] = a.reshape(24, 8, 32, 8).transpose(0, 2, 1, 3).tobytes()


def sprites(g, f):
    data = f.read_bytes()
    base = g.info[str(f.relative_to(g.id))][0]
    start = 12 + 4 * u32(data, 4)
    for part in (1439, 2147, 2148, 2150, *MAP_INK):
        a, b = struct.unpack_from("<II", data, 12 + part * 4)
        # FARC stores the byte count in the four bytes BEFORE the compressed stream.
        # The next file starts with its own length field at start+b-4.
        n0 = u32(data, start + a - 4)
        assert a + n0 <= b - 4 and b - 4 - a - n0 < 4
        old = data[start + a : start + a + n0]
        raw = bytearray(lz.decompress(old))
        indexed = {j: (p, w, h, t) for j, p, w, h, t in frames(raw)}
        actual = {}

        def get(j):
            if j not in actual:
                p, w, h, t = indexed[j]
                assert t == 129
                actual[j] = decode_frame(raw[p + 8 : p + 8 + u32(raw, p + 4)], w, h)
            return actual[j]

        if part in MAP_INK:
            map_label(raw, part)
            g.count["map_labels"] += 1
            count = 0
        else:
            count = draw(part, get)
        for j, frame in actual.items():
            pos, w, h, t = indexed[j]
            n = u32(raw, pos + 4)
            buf = encode_frame(frame)
            assert len(buf) <= n, (part, j, len(buf), n)
            assert np.array_equal(decode_frame(buf, w, h), frame)
            struct.pack_into("<I", raw, pos + 4, len(buf))
            raw[pos + 8 : pos + 8 + n] = buf.ljust(n, b"\0")
        assert indexed == {j: (p, w, h, t) for j, p, w, h, t in frames(raw)}
        new = pack(bytes(raw))
        assert len(new) <= len(old), (part, len(new), len(old))
        assert lz.decompress(new) == raw
        g.change(
            "blue/UI/" + str(part),
            base + start + a,
            base + start + a + len(old),
            new.ljust(len(old), b"\0"),
        )
        g.count["sprites"] += count
