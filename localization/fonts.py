from pathlib import Path
import numpy as np, struct
from PIL import Image, ImageDraw

u16 = lambda d, p: struct.unpack_from("<H", d, p)[0]
u32 = lambda d, p: struct.unpack_from("<I", d, p)[0]


class Font:
    def __init__(self, f):
        self.f = f
        d = self.d = bytearray(f.read_bytes())
        x = u32(d, 32)
        self.x = x + 8
        self.w, self.h, self.sz, _, _, self.bpp, _ = struct.unpack_from(
            "<BBHBBBB", d, x
        )
        self.widths = u32(d, 36) + 8
        self.ch = {}
        p = u32(d, 40)
        while p:
            a, b, m, n = struct.unpack_from("<HHII", d, p)
            if m == 0:
                self.ch.update({k: u16(d, p + 12) + k - a for k in range(a, b + 1)})
            if m == 1:
                self.ch.update(
                    {
                        k: u16(d, p + 12 + (k - a) * 2)
                        for k in range(a, b + 1)
                        if u16(d, p + 12 + (k - a) * 2) != 65535
                    }
                )
            if m == 2:
                self.ch.update(
                    dict(
                        struct.iter_unpack(
                            "<HH", d[p + 14 : p + 14 + 4 * u16(d, p + 12)]
                        )
                    )
                )
            p = n

    def get(self, c):
        a = self.x + self.sz * self.ch[c]
        pix = np.unpackbits(np.frombuffer(self.d[a : a + self.sz], np.uint8))[
            : self.w * self.h * self.bpp
        ].reshape(self.h, self.w, self.bpp)
        k = self.widths + 3 * self.ch[c]
        return (pix * (1 << np.arange(self.bpp)[::-1])).sum(-1), list(self.d[k : k + 3])

    def put(self, c, pix, w):
        k = self.widths + 3 * self.ch[c]
        self.d[k : k + 3] = bytes(w)
        a = self.x + self.sz * self.ch[c]
        bits = np.unpackbits(np.uint8(pix)[:, :, None], axis=-1)[:, :, -self.bpp :]
        buf = np.packbits(bits).tobytes()
        assert len(buf) == self.sz
        self.d[a : a + self.sz] = buf


def bfn(d):
    ch = {}
    for p in (0x1A0, 0x1C0, 0x1E0, 0x200, 0x240, 0x2A0, 0x340):
        m, a, b, n = struct.unpack_from(">4H", d, p + 8)
        if m == 2:
            ch.update(
                dict(zip(range(a, b + 1), struct.unpack_from(">%dH" % n, d, p + 16)))
            )
        if m == 3:
            ch.update(dict(struct.iter_unpack(">2H", d[p + 16 : p + 16 + n * 4])))
    pix = np.unpackbits(np.frombuffer(d[0x400:], np.uint8)).reshape(32, 64, 8, 8, 4)
    pix = (pix * [8, 4, 2, 1]).sum(-1).transpose(0, 2, 1, 3).reshape(256, 512)
    return ch, pix
