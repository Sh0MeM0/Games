"""Russian counters in the PAL English sheet, RGB5A3, unchanged UV rectangles."""

from pathlib import Path
import numpy as np
import struct
from effects import GLYPHS, letters, rgb5

# Index, source dimensions, label, left, top, width, height. Coordinates
# refer to pixels in the original texture, never to the screen resolution.
COUNTERS = {
    214: (160, 56, "ОЗ", 24, 23, 35, 24),
    220: (216, 56, "СЧЁТ", 8, 21, 50, 17),
    226: (160, 56, "МОНЕТЫ", 20, 25, 54, 18),
    377: (88, 48, "РУБИНЫ", 14, 19, 66, 18),
    408: (64, 24, "ОЧКИ", 0, 1, 63, 22),
    409: (56, 24, "ВРЕМЯ", 0, 1, 55, 22),
    410: (64, 24, "РАУНД", 0, 1, 63, 22),
    411: (80, 24, "ОСТАЛОСЬ", 0, 1, 79, 22),
    430: (120, 56, "ЖЕТОНЫ", 17, 13, 84, 17),
}
EXTRA = {
    "З": "0,3 6,0 16,0 20,5 19,10 16,12 20,15 20,20 14,24 5,24 0,21 3,16 8,19 13,18 13,15 6,14 6,10 13,9 13,6 8,5 3,8",
    "М": "0,24 1,1 7,1 10,10 14,0 20,0 20,24 14,24 14,12 10,21 6,12 6,24",
    "Я": "19,24 19,0 6,1 0,6 0,13 5,16 0,24 7,24 13,16 13,24/7,7 13,6 13,11 7,11",
    "Ж": "0,0 5,0 8,10 8,0 12,0 12,10 16,0 20,1 16,12 20,24 15,24 12,14 12,24 8,24 8,14 5,24 0,24 4,12",
}


def stencil(word, w, h, stroke):
    # Use the same outlines as the chapter and duel titles. Draw in
    # subpixels so thin counters are retained in the smallest numerals.
    scale = 5
    with_dots = "Ё" in word
    pad = stroke * scale + 2
    body, edge = letters(
        w * scale,
        h * scale,
        word.replace("Ё", "Е"),
        pad + 4 + int(with_dots) * 10,
        h * scale - pad - 3,
        pad + 2,
        10,
        stroke * scale,
    )
    if with_dots:
        mid = w * scale * 5 // 8
        body[pad : pad + 8, mid - 16 : mid - 6] = True
        body[pad : pad + 8, mid + 4 : mid + 14] = True
        edge[: pad + 12, mid - 20 : mid + 19] = True

    def down(m):
        return m.reshape(h, scale, w, scale).mean(axis=(1, 3))

    return down(body), down(edge)


def label(p, word, x, y, w, h, plain=False):
    ink, outline = stencil(word, w, h, 0 if plain else 2 if h > 20 else 1)
    target = p[y : y + h, x : x + w]
    if plain:
        target[:] = np.uint16(0xFFF)
        target[ink > 0.36] = 65535
    else:
        yy = np.arange(h)[:, None]
        mix = np.clip((yy - 1.6) / (h - 6), 0, 1)
        green = 32 + 220 * mix
        color = (
            np.stack(np.broadcast_arrays(255.0, green, 12.0 + mix * 20), axis=-1)
            * np.clip(ink[:, :, None] * 1.18, 0, 1)
        ).astype("int32")
        r, g, b = color.transpose(2, 0, 1)
        target[:] = rgb5(0, 0, 0)
        target[outline < 0.23] = 65535
        target[outline >= 0.23] = rgb5(r, g, b)[outline >= 0.23]


def hud():
    GLYPHS.update(EXTRA)
    path = Path("wicon.tpl")
    data = bytearray((Path("R8PP/files") / path).read_bytes())
    for i, (w, h, word, x, y, tw, th) in COUNTERS.items():
        off = struct.unpack_from(">I", data, 12 + i * 8)[0]
        hh, ww, kind, pos = struct.unpack_from(">HHII", data, off)
        assert (w, h, 5) == (ww, hh, kind)
        original = np.frombuffer(data, dtype=">u2", count=w * h, offset=pos)
        p = (
            original.reshape(h // 4, w // 4, 4, 4)
            .transpose(0, 2, 1, 3)
            .reshape(h, w)
            .copy()
        )
        if 408 <= i <= 411:
            p.fill(0xFFF)
        elif i == 430:
            p[13:31, 17:101] = 65535
            p[28:44, 40:110] = 65535
            label(p, "ИЗНАНКИ", 40, 28, 70, 17)
        label(p, word, x, y, tw, th, 408 <= i <= 411)
        original[:] = p.reshape(h // 4, 4, w // 4, 4).transpose(0, 2, 1, 3).ravel()
    (Path("out/Wii/files") / path).write_bytes(data)


if __name__ == "__main__":
    hud()
