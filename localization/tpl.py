from wiibuild import *


def decode565(c):
    return np.array(
        [(c >> 11) * 255 // 31, (c >> 5 & 63) * 255 // 63, (c & 31) * 255 // 31]
    )


def tplblocks(buf, i):
    header = struct.unpack_from(">I", buf, 12 + i * 8)[0]
    h, w, t, pos = struct.unpack_from(">2HII", buf, header)
    if t == 14:
        for y in range(0, h, 8):
            for x in range(0, w, 8):
                for j in range(4):
                    yield x + 4 * (j % 2), y + 4 * (j // 2), pos
                    pos += 8


def decode(buf, i):
    header = struct.unpack_from(">I", buf, 12 + i * 8)[0]
    h, w, t, pos = struct.unpack_from(">2HII", buf, header)
    raw = np.zeros(((h + 7) // 8 * 8, (w + 7) // 8 * 8, 3), np.uint8)
    for x, y, off in tplblocks(buf, i):
        a, b, s = struct.unpack_from(">HHI", buf, off)
        p, q = decode565(a), decode565(b)
        palette = np.array(
            [p, q, (5 * p + 3 * q) // 8, (3 * p + 5 * q) // 8]
            if a > b
            else [p, q, (p + q) // 2, [0] * 3]
        )
        raw[y : y + 4, x : x + 4] = palette[
            ((s >> np.arange(30, -1, -2)) & 3).reshape(4, 4)
        ]
    if t == 5:
        px = (
            np.frombuffer(buf, dtype=">u2", offset=pos, count=h * w)
            .reshape(h // 4, w // 4, 4, 4)
            .transpose(0, 2, 1, 3)
            .reshape(h, w)
            .astype(np.int32)
        )
        raw[:h, :w] = np.where(
            (px > 32767)[:, :, None],
            (px[:, :, None] >> [10, 5, 0] & 31) * 255 // 31,
            (px[:, :, None] >> [8, 4, 0] & 15) * 17,
        )
    return raw
