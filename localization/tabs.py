from common import *


def tabfiles():
    for f in sorted(Path("YVSE/abyss").glob("down_bg_*np.NCGR")):
        d = f.read_bytes()
        assert u32(d, 40) == 256 * 192 and d[28] == 4
        ar = (
            np.frombuffer(d, np.uint8, 256 * 192, 48)
            .reshape(24, 32, 8, 8)
            .transpose(0, 2, 1, 3)
            .reshape(192, 256)
            .copy()
        )
        yield f, d, ar


palette = np.frombuffer(
    Path("YVSE/abyss/down_bg_all.NCLR").read_bytes(), "<u2", 256, 40
)
colors = np.uint8((palette[:, None] >> [0, 5, 10] & 31) * 8)


def stamp(z, x, y, text, fg, outline=None, shadow=None):
    bits = np.concatenate([np.pad(mask[c], ((0, 0), (0, 1))) for c in text], axis=1)[
        :, :-1
    ]
    ky, kx = np.nonzero(bits)
    kx += x
    ky += y
    if shadow is not None:
        z[ky + 2, kx + 1] = shadow
    if outline is not None:
        for i in [-1, 0, 1]:
            for j in [-1, 0, 1]:
                z[ky + j, kx + i] = outline
    z[ky, kx] = fg


def apply_tabs(g):
    for f, d, z in tabfiles():
        rng = np.random.default_rng(16)
        active = f.stem.split("_")[2]
        for name, center, rad, word in [
            ("item", 29, 15, "Вещи"),
            ("skill", 90, 17, "Навыки"),
            ("map", 150, 16, "Карта"),
            ("status", 215, 20, "Статус"),
        ]:
            bright = name == active
            z[7:19, center - rad : center + rad + 1] = rng.choice(
                [188, 201] if bright else [140, 205, 164], (12, 2 * rad + 1)
            )
            stamp(
                z,
                center - len(word) * 3,
                8,
                word,
                253 if bright else 60,
                36 if bright else 182,
                101 if bright else 117,
            )
        if active == "map":
            for x, y, sz, word in [
                (36, 133, 36, "БЕЗДНА"),
                (36, 148, 36, "ЭТАЖ"),
                (142, 155, 44, "НАЗАД"),
                (205, 155, 30, "ДАЛЕЕ"),
                (142, 169, 44, "ИГРОК"),
            ]:
                z[y - 1 : y + 11, x - 1 : x + sz + 1] = z[
                    y - 3 : y - 2, x - 1 : x + sz + 1
                ]
                stamp(
                    z,
                    x + 1,
                    y + 1,
                    word,
                    111,
                    153 if x == 36 else 183,
                    26 if x == 36 else 57,
                )
        if active in ["skill", "item"]:
            x = 205 if active == "item" else 193
            z[30:38, x : x + 32] = 237 if active == "item" else 135
            stamp(z, x + 2, 30, "ЭКИП." if active == "item" else "НАВЫК", 65)
        if active == "status":
            for x, y, w, h, word, bg, fg in [
                (162, 31, 44, 11, "ОЧКИ", 207, 202),
                (162, 42, 38, 10, "РОСТА", 207, 202),
                (65, 57, 45, 11, "УРОВЕНЬ", 119, 65),
                (14, 80, 16, 10, "ОЗ", 119, 235),
                (14, 93, 16, 10, "ОН", 119, 65),
                (10, 111, 38, 10, "СТ.АТК", 119, 171),
                (10, 132, 38, 10, "СТ.ЗАЩ", 119, 171),
                (14, 145, 27, 10, "ОПЫТ", 119, 171),
                (14, 158, 37, 10, "ДАЛЕЕ", 119, 65),
                (14, 171, 38, 10, "ЛЮФИЯ", 119, 202),
            ]:
                z[y : y + h, x : x + w] = bg
                stamp(z, x + 1, y + 1, word, fg, 0)
            for j, word in enumerate(["АТК", "ЗАЩ", "ИНТ", "ДУХ", "ЛОВ", "УДЧ"]):
                y = 61 + j * 17
                z[y : y + 11, 138:169] = 207
                stamp(z, 140, y + 1, word, 111, 0)
            for x, w, word, bg in [(141, 40, "ГОТОВО", 86), (200, 40, "СБРОС", 32)]:
                z[168:178, x : x + w] = bg
                stamp(z, x + w // 2 - len(word) * 3, 170, word, 5)
        raw = z.reshape(24, 8, 32, 8).transpose(0, 2, 1, 3).tobytes()
        g.resource(f, d[:48] + raw + d[48 + len(raw) :])
        g.count["textures"] += 1
