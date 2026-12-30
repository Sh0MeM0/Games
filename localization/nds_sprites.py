from common import *


def cells(f):
    c = f.with_suffix(".NCER").read_bytes()
    n, m = struct.unpack_from("<HH", c, 24)
    start = 24 + u32(c, 28)
    inc = 16 if m & 1 else 8
    pt = start + n * inc
    scale = 1 << u32(c, 32)
    for j in range(n):
        off = start + inc * j
        count = u16(c, off)
        objs = []
        for k in range(count):
            l = pt + u32(c, off + 4) + k * 6
            a, b, h = struct.unpack_from("<3H", c, l)
            y = a & 255
            x = b & 511
            y -= 256 * (y >= 128)
            x -= 512 * (x >= 256)
            w, t = (
                [(8, 8), (16, 16), (32, 32), (64, 64)],
                [(16, 8), (32, 8), (32, 16), (64, 32)],
                [(8, 16), (8, 32), (16, 32), (32, 64)],
            )[a >> 14][b >> 14]
            idx = scale * (h & 1023) // (1 + ((a >> 13) & 1))
            objs.append((x, y, w, t, idx))
        yield j, objs


def compose(f, d):
    tiles = np.frombuffer(d, np.uint8, count=u32(d, 40), offset=48).reshape(-1, 8, 8)
    for j, objs in cells(f):
        if not objs:
            continue
        x0 = min(x for x, y, w, h, t in objs)
        y0 = min(y for x, y, w, h, t in objs)
        ww = max(x + w for x, y, w, h, t in objs) - x0
        hh = max(y + h for x, y, w, h, t in objs) - y0
        z = np.zeros((hh, ww), np.uint8)
        out = []
        for x, y, w, h, t in objs:
            x -= x0
            y -= y0
            z[y : y + h, x : x + w] = (
                tiles[t : t + w * h // 64]
                .reshape(h // 8, w // 8, 8, 8)
                .transpose(0, 2, 1, 3)
                .reshape(h, w)
            )
            out.append((x, y, w, h, t))
        yield j, z, out


from tabs import stamp
from abyss_labels import BUTTONS, town_button


def equipment_panel(z):
    # The glyphs are sprites drawn on top of the equipment window.
    # Erase only the old strokes, restoring the two-colour background.
    assert z.shape == (40, 256)
    for x, y, w, word in [
        (13, 8, 20, "АТК"), (13, 17, 20, "ЗАЩ"), (13, 26, 20, "ИНТ"),
        (62, 8, 21, "ДУХ"), (62, 17, 21, "ЛОВ"), (62, 26, 21, "УДЧ"),
        (114, 8, 36, "СТ.АТК"), (186, 8, 36, "СТ.ЗАЩ"),
    ]:
        zone = z[y - 1 : y + 6, x : x + w]
        assert set(np.unique(zone)) <= {1, 18, 20, 24, 26, 98, 99, 100, 143, 153, 154}
        zone[:] = z[y - 1 : y + 6, x - 4 : x - 2][:, np.arange(w) % 2]
        stamp(z, x, y - 1, word, 154 if x < 90 else 98)


def buttons(g):
    for name, targets in [
        (
            "title/objTitle_s",
            {
                0: "ОК",
                1: "СТЕРЕТЬ",
                2: "НАЗАД",
                3: "НОВАЯ ИГРА",
                4: "НОВАЯ ИГРА",
                9: "НАЧАТЬ",
            },
        ),
        (
            "town/objCommon_s",
            {1: "НАЗАД", 2: "ДАЛЕЕ", 3: "ДА", 4: "НЕТ", 5: "ОК", 6: "НАЗАД"},
        ),
        ("game/down_obj_item", {28: "СРАВНЕНИЕ", 59: "ВЫБОР"}),
        ("game/down_obj_status", {j: "ГОТОВО" if j < 40 else "СБРОС" for j in range(36, 44)}),
        ("game/down_obj_map", {38: "БЕЗДНА", 39: "ЭТАЖ"}),
        *(("town/" + name, labels) for name, labels in BUTTONS.items()),
    ]:
        f = Path("YVSE/" + name + ".NCGR")
        d = bytearray(f.read_bytes())
        assert u32(d, 28) == 4
        tiles = np.frombuffer(d, np.uint8, count=u32(d, 40), offset=48).reshape(
            -1, 8, 8
        )
        originals = list(compose(f, d))
        expected = {}
        for j, z, objects in originals:
            expected[j] = z
            if j not in targets:
                continue
            old = z.copy()
            title = name.startswith("title")
            label = targets[j]
            if name.removeprefix("town/") in BUTTONS:
                town_button(f, j, z, label)
            elif label == "НОВАЯ ИГРА":
                z.fill(0)
                stamp(z, 6, 4, label, 255 if j == 3 else 237, 90, 90)
                z[8:11] = np.where(
                    z[8:11] == (255 if j == 3 else 237), 240 if j == 3 else 204, z[8:11]
                )
            elif label == "ДАЛЕЕ":
                z[15:32, 15:58] = 251
                stamp(z, 21, 20, label, 27, None, 245)
            elif name == "game/down_obj_item":
                if j == 28:
                    equipment_panel(z)
                else:
                    # Keep the original icon to the left of the word SELECT.
                    assert z.shape == (8, 40)
                    z[:, 6:38] = 130
                    stamp(z, 8, 0, label, 197)
            elif name == "game/down_obj_status":
                assert z.shape == (16, 48)
                z[3:10, 3:38] = 82 if j < 40 else 76
                stamp(z, 21 - 3 * len(label), 3, label, 255)
            elif name.startswith("game"):
                z.fill(0)
                stamp(z, 19 - 3 * len(label), 1, label, 244, 52, 52)
            else:
                center = 48 if j == 9 else 28
                right = 70 if j == 9 else 47 if j == 1 and title else 44
                left = 24 if j == 9 else 9
                # Match the blue panel using only original palette indices.
                rng = np.random.default_rng(140)
                z[4:15, left:right] = rng.choice(
                    [125, 125, 125, 103] if title else [124, 124, 124, 120],
                    (11, right - left),
                )
                stamp(
                    z,
                    center - len(label) * 3,
                    6,
                    label,
                    255 if title else 254,
                    63 if title else 64,
                )
            for x, y, w, h, t in objects:
                change = z[y : y + h, x : x + w] != old[y : y + h, x : x + w]
                part = z[y : y + h, x : x + w]

                def split(block):
                    return (
                        block.reshape(h // 8, 8, w // 8, 8)
                        .transpose(0, 2, 1, 3)
                        .reshape(-1, 8, 8)
                    )

                np.copyto(tiles[t : t + w * h // 64], split(part), where=split(change))
            g.count["sprites"] += 1
        assert set(targets) <= set(expected)
        for j, z, _ in compose(f, d):
            assert np.array_equal(expected[j], z), (name, j)
        g.resource(f, d)


def decode(f, s, d):
    ar = np.frombuffer(d, np.uint8, u32(d, 40), 48).reshape(-1, 8, 8)
    mp = np.frombuffer(s, "<u2", u32(s, 32) // 2, 36)
    z = ar[np.where(mp == 1023, 0, mp & 1023)]
    z[mp & 1024 != 0] = z[mp & 1024 != 0, :, ::-1]
    z[mp & 2048 != 0] = z[mp & 2048 != 0, ::-1, :]
    return z.reshape(-1, 32, 8, 8).transpose(0, 2, 1, 3).reshape(-1, 256)


def town_gear(g):
    # Shop and inn use separate copies of the same panel and different palettes.
    for stem, bg, ink, outline, gold_bg, gold_ink in (
        ("Inn/bgInnProcedure_s", 41, 254, 11, 1, 255),
        ("Shop/bgShop_s", 18, 65, 122, 12, 77),
    ):
        f = Path("YVSE/town", stem + ".NCGR")
        d = f.read_bytes()
        s = f.with_suffix(".NSCR").read_bytes()
        assert np.array_equal(np.arange(768), np.frombuffer(s, "<u2", offset=36))
        z = decode(f, s, d)
        for x, words in ((11, ("АТК", "ЗАЩ", "ИНТ")), (90, ("ДУХ", "ЛОВ", "УДЧ"))):
            for i, t in enumerate(words):
                y = 123 + i * 13
                z[y : y + 9, x : x + 23] = bg
                stamp(z, x + 1, y + 1, t, ink, outline)
        for y, t in ((123, "АТК"), (142, "ЗАЩ")):
            z[y : y + 15, 171:188] = bg
            stamp(z, 171, y, "СТ.", ink)
            stamp(z, 171, y + 8, t, ink)
        z[165:173, 14:47] = gold_bg
        stamp(z, 15, 165, "ЛЮФИЯ", gold_ink)
        raw = z.reshape(24, 8, 32, 8).transpose(0, 2, 1, 3).tobytes()
        g.resource(f, d[:48] + raw + d[48 + len(raw) :])
        g.count["town_gear"] += 9


def backgrounds(g):
    town_gear(g)
    for path, labels in [
        ("charMake/bgCharMakeCharSel_s", [(56, 11, 200, 26, "ВЫБОР ГЕРОЯ", 2, 254)]),
        ("charMake/bgCharMakeColorSel_s", [(56, 11, 200, 26, "ВЫБОР ЦВЕТА", 2, 253)]),
        (
            "town/AbyssHole/bgAbyssHoleQuest_s",
            [(97, 9, 160, 20, "ЗАДАНИЕ", 1, 7), (114, 115, 142, 126, "ПРИЗ", 1, 7)],
        ),
    ]:
        f = Path("YVSE", path + ".NCGR")
        d = bytearray(f.read_bytes())
        s = f.with_suffix(".NSCR").read_bytes()
        assert np.array_equal(np.arange(768), np.frombuffer(s, "<u2", offset=36))
        z = decode(f, s, d)
        for a, b, c, e, t, m, fg in labels:
            z[b:e, a:c] = z[b:e, a - 3 : a - 2]
            zz = np.zeros((7, len(t) * 6), np.uint8)
            stamp(zz, 0, 0, t, 1)
            pix = np.repeat(np.repeat(zz, m, axis=1), m, axis=0)
            yy, xx = np.nonzero(pix)
            yy += (b + e - pix.shape[0]) // 2
            xx += (a + c - pix.shape[1]) // 2
            z[yy, xx] = fg
            g.count["headings"] += 1
        d[48 : 48 + z.size] = z.reshape(24, 8, 32, 8).transpose(0, 2, 1, 3).tobytes()
        assert np.array_equal(z, decode(f, s, d))
        g.resource(f, d)
    for name, lines in [
        (
            "crash_err",
            ["Данные игры повреждены", "и будут удалены.", "Выключите консоль."],
        ),
        ("other_err", ["Произошла ошибка.", "Выключите консоль."]),
        ("pulledout", ["Игровая карта извлечена.", "Выключите консоль."]),
        (
            "read_err",
            [
                "Ошибка чтения данных.",
                "Выключите консоль и заново",
                "вставьте игровую карту.",
            ],
        ),
        (
            "write_err",
            [
                "Ошибка записи данных.",
                "Выключите консоль и заново",
                "вставьте игровую карту.",
            ],
        ),
        ("connect_err", ["Ошибка беспроводной связи.", "Выключите консоль."]),
    ]:
        f = Path("YVSE/info/info_" + name + ".NCGR")
        d = bytearray(f.read_bytes())
        s = bytearray(f.with_suffix(".NSCR").read_bytes())
        z = decode(f, s, d)
        bg = int(np.bincount(z[72:120, 40:242].ravel()).argmax())
        pal = np.frombuffer(f.with_suffix(".NCLR").read_bytes(), "<u2", 256, 40)
        fg = int((pal[:, None] >> [0, 5, 10] & 31).sum(1).argmax())
        z[72:120, 39:243] = bg
        for i, t in enumerate(lines):
            assert len(t) <= 32
            stamp(z, 42, 96 - 8 * len(lines) + 4 + 16 * i, t, fg)
        # Reuse unchanged cells and allocate only character tiles inside the box.
        mp = np.frombuffer(s, "<u2", offset=36).reshape(-1, 32)
        tiles = np.frombuffer(d, np.uint8, u32(d, 40), 48).reshape(-1, 8, 8)
        region = np.zeros_like(mp, dtype=bool)
        region[9:15, 4:31] = True
        free = iter(sorted(set(range(len(tiles))) - set(mp[~region] & 1023)))
        memo = {}
        for y, x in zip(*np.where(region)):
            tile = z[y * 8 : y * 8 + 8, x * 8 : x * 8 + 8]
            k = tile.tobytes()
            if k not in memo:
                memo[k] = next(free)
                tiles[memo[k]] = tile
            mp[y, x] = memo[k]
        assert np.array_equal(z, decode(f, s, d))
        g.resource(f, d)
        g.resource(f.with_suffix(".NSCR"), s)
        g.count["alerts"] += 1
