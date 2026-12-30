"""Combat HUD (linear 4 bpp) and mini-map tabs (tiled 4 bpp) for CD6J."""
from common import Path, np
from dragon_labels import text_bitmap

# File offsets point at the byte with the first pixel of a label.
# Each row in the combat archive has its own pitch, in bytes.
BATTLE = (
    (0x26C8C0, 32, 0, 16, 4, 6, 0, "ИНФ."),
    (0x26C9C0, 32, 0, 16, 4, 6, 0, "МЕНЮ"),
    (0x26CAC8, 32, 0, 16, 4, 5, 1, "ХОД"),
    (0x26CC8C, 16, 1, 9, 4, 3, 0, "ОЗ"),
    (0x26CD0C, 16, 1, 10, 4, 3, 0, "ОМ"),
    (0x26CD95, 16, 1, 25, 5, 4, 1, "ЩИТ"),
)
MAPS = ("МИР", "ОБЗОР", "ГОРОД", "ПОДЗЕМ.")
MAP_BASE = 0x3D0



# Seven 32 by 8 frames share a 128-pixel sheet. The eighth is the EX
# gauge with a separate arrow. Leave it and the neighbouring icons intact.
RING_BASE = 0x26FBEC
RING = ("АТАКА", "БЛОК", "НАВЫК", "ВЕЩИ", "ТЫЛ", "ФРОНТ", "ПОБЕГ")


def ring_frame(text):
    glyph = text_bitmap(text, 5).astype(bool)
    left = (33 - glyph.shape[1]) // 2
    assert left > 0
    mask = np.zeros((8, 32), bool)
    mask[1:6, left : left + glyph.shape[1]] = glyph
    frame = np.zeros_like(mask, np.uint8)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            frame[np.roll(mask, (dy, dx), axis=(0, 1))] = 12
    frame[mask] = 14
    return frame


def vertical(text, height):
    z = np.zeros((height, 5), np.uint8)
    for i, c in enumerate(text):
        letter = text_bitmap(c, 5)
        x = (5 - letter.shape[1]) // 2
        z[6 * i : 6 * i + 5, x : x + letter.shape[1]] = 15 * letter
    return z


def render_hud(game):
    for filename in ("btldata.bvb", "submapobj.bin"):
        data = Path("CD6J/data", filename).read_bytes()
        base = game.info["data/" + filename][0]
        if filename == "btldata.bvb":
            for i, label in enumerate(RING):
                for j, pixels in enumerate(ring_frame(label)):
                    start = RING_BASE + (i * 8 + j) * 64
                    raw = np.frombuffer(data[start : start + 16], np.uint8)
                    assert set(raw & 15) | set(raw >> 4) <= {0, 12, 13, 14}
                    out = (pixels[::2] | (pixels[1::2] << 4)).tobytes()
                    game.change(filename, base + start, base + start + 16, out)
                game.count["ring_labels"] += 1
            for pos, stride, first, w, h, ink, bg, text in BATTLE:
                for y, row in enumerate(text_bitmap(text, h)):
                    x = (w - len(row)) // 2
                    assert x >= 0
                    start = pos + y * stride
                    end = start + (first + w + 1) // 2
                    raw = np.frombuffer(data[start:end], np.uint8)
                    pix = np.column_stack([raw & 15, raw >> 4]).ravel()
                    assert set(pix[first : first + w]) <= {ink, bg}, text
                    pix[first : first + w] = bg
                    pix[first + x : first + x + len(row)] = np.where(row, ink, bg)
                    out = (pix[::2] | (pix[1::2] << 4)).tobytes()
                    game.change(filename, base + start, base + end, out)
                game.count["hud_labels"] += 1
        else:
            for i, label in enumerate(MAPS):
                pos = MAP_BASE + 384 * i
                raw = np.frombuffer(data[pos : pos + 384], np.uint8)
                tiles = np.column_stack([raw & 15, raw >> 4]).reshape(6, 2, 8, 8)
                tab = tiles.transpose(0, 2, 1, 3).reshape(48, 16)
                for x, word in ((2, "КАРТА"), (9, label)):
                    height = 41 if i == 3 and x == 9 else 29
                    area = tab[4 : 4 + height, x : x + 5]
                    assert set(area.ravel()) == {0, 15}
                    area[:] = vertical(word, height)
                    game.count["hud_labels"] += 1
                new = tab.reshape(6, 8, 2, 8).transpose(0, 2, 1, 3).ravel()
                out = (new[::2] | (new[1::2] << 4)).tobytes()
                game.change(filename, base + pos, base + pos + 384, out)
