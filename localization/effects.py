"""Generate Cyrillic outlines for the UK effect renderer. Keep its UV tables."""

from pathlib import Path
import struct
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

# Polygon outlines on a 20×24 grid. A second loop punches out a counter.
GLYPHS = {
    "А": "0,24 6,1 14,0 20,24 14,24 13,19 7,19 6,24/8,14 10,7 12,14",
    "В": "0,24 1,1 14,0 19,5 18,10 15,12 20,15 19,20 14,24/7,5 12,5 14,7 11,10 7,10/7,14 12,14 14,17 11,19 7,19",
    "Г": "1,24 0,1 20,0 19,7 7,6 8,24",
    "Д": "0,20 2,19 4,1 17,0 18,19 20,19 20,26 15,26 15,23 5,23 5,26 0,26/7,18 9,6 12,6 13,18",
    "Е": "1,24 0,1 20,0 19,6 7,6 7,10 16,9 16,15 7,14 7,18 19,18 20,24",
    "И": "1,24 0,1 6,0 6,14 14,1 20,0 19,24 13,24 14,11 6,24",
    "Й": "1,24 0,5 6,5 6,16 14,6 20,4 19,24 13,24 14,13 6,24/4,-2 10,-1 16,-3 15,1 10,3 5,2",
    "К": "0,24 1,0 7,0 7,10 14,0 20,1 12,12 20,23 13,24 7,14 7,24",
    "Л": "0,24 4,1 19,0 20,24 13,24 13,6 9,6 6,24",
    "Н": "0,24 1,0 7,1 7,9 14,9 13,0 20,0 19,24 13,24 14,15 6,15 7,24",
    "О": "0,18 1,6 7,0 15,1 20,6 19,19 14,24 6,24/6,16 7,8 10,5 14,8 13,17 10,19",
    "П": "1,24 0,1 20,0 19,24 13,23 14,6 6,6 7,24",
    "Р": "1,24 0,1 14,0 20,6 19,12 13,17 7,16 8,24/7,6 11,5 14,8 11,11 7,11",
    "С": "0,18 1,6 7,0 15,0 20,6 16,10 11,6 7,9 7,16 11,19 16,14 20,18 14,24 6,23",
    "Т": "6,24 7,6 0,7 0,1 20,0 20,7 13,6 14,24",
    "У": "0,0 7,1 10,10 14,0 20,1 11,24 4,24 7,17",
    "Ц": "1,24 0,1 6,0 6,18 12,18 12,1 18,0 18,18 20,18 20,27 15,27 14,24",
    "Ч": "1,12 0,0 7,1 6,9 8,11 14,10 13,0 20,0 19,24 13,24 14,15 5,16",
    "Ш": "0,0 5,0 5,18 8,18 8,2 12,1 12,18 15,18 15,0 20,0 19,24 1,24",
    "Ы": "1,24 0,0 5,0 5,9 10,9 14,13 14,20 10,24/5,14 8,14 10,16 8,19 5,19/16,24 15,1 20,0 20,24",
    "Ь": "1,24 0,0 7,1 7,8 14,8 20,13 19,19 14,24/7,13 11,13 14,16 11,19 7,19",
    "Б": "1,24 0,1 19,0 19,6 7,6 7,9 14,9 20,13 19,19 14,24/7,14 11,14 14,16 11,19 7,19",
    "!": "5,16 0,0 20,1 15,16/3,23 5,18 15,18 17,24",
}


def letters(w, h, word, y0, y1, margin, gap, stroke, fixed=False):
    # Seven stage-start cells have separate animation tracks.
    widths = [
        0.74 if c == " " else 0.46 if c == "!" else 1.18 if c in "ШЫ" else 1
        for c in word
    ]
    cell = (w - 2 * margin + gap) / sum(widths)
    left = margin
    fill = Image.new("L", (w, h))

    for j, c in enumerate(word):
        step = widths[j] * cell
        cw = step - gap
        if fixed:
            left = j * 128 + 24
            cw = 74
        if c != " ":
            glyph = Image.new("L", (w, h))
            pen = ImageDraw.Draw(glyph)
            skew = [-0.09, 0.07, -0.025, 0.04, -0.07, 0.09][j % 6]
            for part, loop in enumerate(GLYPHS[c].split("/")):
                points = []
                for point in loop.split():
                    a, b = map(int, point.split(","))
                    x = left + cw * (a / 20 + skew * (b / 24 - 0.5))
                    y = (
                        y0
                        + (y1 - y0) * (b / 24 + (a / 20 - 0.5) * (-skew * 0.65))
                        + [1, -2, 2, 0][j % 4]
                    )
                    points.append((round(x), round(y)))
                pen.polygon(points, 255 if part == 0 or c in "Ы!Й" else 0)
            fill.paste(255, mask=glyph)
        left += step
    line = fill.filter(ImageFilter.MaxFilter(2 * stroke + 1))
    return np.asarray(fill) > 0, np.asarray(line) > 0


def rgb5(r, g, b):
    return 0x8000 | ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)


def backing(h, w, inset, top, bottom):
    # The effect also draws letter-shaped geometry below the outline.
    # Mask that layer inside the original quad with a bevelled paper strip.
    y, x = np.indices((h, w))
    d = np.minimum(x - inset, w - inset - 1 - x)
    return (
        (d >= 0)
        & (y >= top)
        & (y <= bottom)
        & (d + np.minimum(y - top, bottom - y) >= 9)
    )


def encode(name, i, word, h, w):
    out = np.zeros((h, w), np.uint16)
    if name == "stage_start":
        fill, outer = letters(w, h, word, 24, 95, 0, 0, 5, True)
        out[11:, 11:][outer[:-11, :-11]] = 251
        out[outer] = 255
        out[fill] = 241
    elif name == "stage_clear":
        fill, outer = letters(w, h, word, 21, 99, 16, 6, 4)
        out[backing(h, w, 9, 10, 113) | outer] = 240
        out[fill] = 255
    else:
        heart = name == "pure_heart_get"
        fight = name == "samurai"
        if heart:
            fill, outer = letters(w, h, word, 12, 83, 22 if not i else 61, 6, 4)
            colors = [
                (255, 95, 172),
                (255, 255, 86),
                (96, 235, 153),
                (77, 192, 251),
                (255, 90, 175),
            ]
        elif fight:
            fill, outer = letters(w, h, word, 24, h - 33, 23, 11, 6)
            colors = [(0, 0, 0), (0, 0, 0), (17, 0, 255)]
        else:
            fill, outer = letters(w, h, word, 26, 87, 17, 6, 4)
            colors = [(0, 0, 0), (0, 0, 0), (8, 0, 255)]
        shadow = np.zeros_like(outer)
        dx, dy = (9, 14) if heart else (9, 12)
        shadow[dy:, dx:] = outer[:-dy, :-dx]
        assert outer[-dy:].sum() == 0 and outer[:, -dx:].sum() == 0, (name, i)
        if not fight:
            plate = backing(
                h,
                w,
                (60 if i else 15) if heart else 4,
                3 if heart else 14,
                95 if heart else 99,
            )
            shadow[dy:, dx:] |= plate[:-dy, :-dx]
            outer = outer | plate
        for y in range(h):

            def gradient(palette, a, b):
                u = max(0, min((y - a) / (b - a), 1)) * (len(palette) - 1)
                k = min(int(u), len(palette) - 2)
                return rgb5(
                    *(
                        round(s + (t - s) * (u - k))
                        for s, t in zip(palette[k], palette[k + 1])
                    )
                )

            out[y, shadow[y]] = gradient(colors, 18 if heart else h // 2, h - 7)
            out[y, outer[y]] = 32768
            # Keep the animated vertices from showing through Cyrillic strokes.
            out[y, fill[y]] = (
                gradient(
                    [(255, 62, 18), (255, 160, 20), (255, 255, 50)], h // 2 - 10, h - 31
                )
                if fight
                else gradient(
                    [(255, 248, 112), (99, 242, 179), (77, 196, 255), (190, 150, 255)],
                    12,
                    84,
                )
                if heart
                else gradient([(255, 255, 255), (255, 241, 140)], 24, 87)
            )
    return out


LABELS = {
    "pure_heart_get": {0: "ЧИСТОЕ СЕРДЦЕ", 1: "ВЫ НАШЛИ"},
    "levelup": {0: "УРОВЕНЬ", 2: "ВЫШЕ"},
    "samurai": {0: "РАУНД", 2: "В БОЙ!"},
    "stage_start": {1: "  ГЛАВА"},
    "stage_clear": {0: "ГЛАВЫ", 1: "КОНЕЦ"},
}


def build():
    for name, ids in LABELS.items():
        path = Path("eff/uk", "effdata_sub_" + name + ".tpl")
        source = (Path("R8PP/files") / path).read_bytes()
        data = bytearray(source)
        for i, word in ids.items():
            off, pal = struct.unpack_from(">II", source, 12 + i * 8)
            h, w, k, pos = struct.unpack_from(">HHII", source, off)
            assert not pal and k == (2 if name.startswith("stage") else 5)
            t = 8 if k == 2 else 4
            rows = (h + 3) // 4
            cols = (w + t - 1) // t
            blocks = np.frombuffer(
                data,
                dtype="B" if k == 2 else ">u2",
                count=rows * cols * 4 * t,
                offset=pos,
            ).reshape(rows, cols, 4, t)
            buf = blocks.transpose(0, 2, 1, 3).reshape(rows * 4, cols * t).copy()
            buf[:h, :w] = encode(name, i, word, h, w)
            blocks[:] = buf.reshape(rows, 4, cols, t).transpose(0, 2, 1, 3)
        dest = Path("out/Wii/files") / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)


if __name__ == "__main__":
    build()
