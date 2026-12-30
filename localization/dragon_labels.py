"""Small indexed textures used by CD6J. Each region has its own palette."""

from common import *

# Tiny five-row capitals for prompts with a height of five pixels.
TINY = {
    "А": "25755",
    "Б": "74756",
    "В": "65656",
    "Г": "74444",
    "Д": "060a0a1f11",
    "Е": "74647",
    "Ж": "15150e1515",
    "З": "61216",
    "И": "9bd99",
    "Й": "69bd9",
    "К": "9aca9",
    "Л": "35555",
    "М": "111b151111",
    "Н": "55755",
    "О": "25552",
    "П": "75555",
    "Р": "65644",
    "С": "34443",
    "Т": "72222",
    "У": "55224",
    "Ф": "040e150e04",
    "Х": "55255",
    "Ц": "aaa71",
    "Ч": "55711",
    "Ш": "151515151f",
    "Щ": "1515151f01",
    "Ы": "1111191519",
    "Ь": "44656",
    "Э": "61716",
    "Ю": "12151d1512",
    "Я": "79759",
    ".": "00001",
    "!": "11101",
    " ": "00000",
}


def text_bitmap(text, height):
    if height == 4:
        # LF, MN and LV use four rows on the field HUD.
        small = {
            "О": (3, "7557"), "З": (3, "6136"), "М": (4, "9fd9"),
            "У": (3, "5531"), "Р": (3, "7574"), "Х": (3, "5225"),
            "Д": (5, "0e0a1f11"), "Е": (3, "7467"), "Н": (3, "5755"),
            "Ю": (4, "bddb"), "И": (4, "9bd9"), "Ф": (5, "0e150e04"),
            ".": (1, "0001"),
        }
        if text == "МЕНЮ":
            small["М"] = (3, "5755")
        glyphs = []
        for c in text:
            w, code = small[c]
            step = len(code) // 4
            bits = np.array([int(code[i : i + step], 16) for i in range(0, len(code), step)], dtype=np.uint8)
            glyphs.extend((np.unpackbits(bits).reshape(4, 8)[:, -w:], np.zeros((4, 1))))
        return np.hstack(glyphs[:-1])
    if height in (6, 12):
        size = 5 if height == 6 else 7
        word = text_bitmap(text, size)
        pad = (height - size) // 2
        return np.pad(word, ((pad, height - size - pad), (0, 0)))
    if height > 14 or height == 8:
        # The region names, short mottoes and class labels occupy padded
        # tiles of different heights. Keep the original indexed background.
        size = 14 if height >= 24 else 7
        word = text_bitmap(text, size)
        if height == 8 and word.shape[1] > 48:
            word = np.delete(word, np.arange(5, word.shape[1], 6), axis=1)
        pad = (height - size) // 2
        return np.pad(word, ((pad, height - size - pad), (0, 0)))
    cols = []
    for c in text:
        if height == 5:
            bits = TINY[c]
            w = 5 if len(bits) > 5 else 1 if c in " !." else 4 if max(bits) > "7" else 3
            rows = np.array(
                [
                    int(bits[k : k + len(bits) // 5], 16)
                    for k in range(0, len(bits), len(bits) // 5)
                ],
                np.uint8,
            )
            m = np.unpackbits(rows).reshape(5, 8)[:, -w:]
        else:
            m = mask[c]
            if c == " ":
                m = m[:, :2]
            if height == 9:
                m = np.pad(m, ((1, 1), (0, 0)))
            if height == 14:
                m = m.repeat(2, 0).repeat(2, 1)
        cols.extend((m, np.zeros((height, 1), np.uint8)))
    return np.hstack(cols[:-1])


def labels():
    # file, texture offset, x, y, width, height, ink, background, word
    title = "titledata"
    menu = "menudat"
    for x, y, w, text in [
        (17, 0, 59, "НОВАЯ ИГРА"),
        (10, 8, 66, "ЗАГРУЗИТЬ"),
        (33, 16, 43, "ОПЦИИ"),
        (80, 0, 43, "ОПЦИИ"),
        (1, 24, 59, "НОВАЯ ИГРА"),
        (63, 24, 65, "ЗАГРУЗИТЬ"),
    ]:
        yield title, 0x32AB0, x, y, w, 7, 15, 0, text
    for addr in [0x85E0, 0x144F0, 0x2C240, 0x37F40]:
        for spec in [
            (50, 90, 25, 5, 15, 0, "ГИЛЬД."),
            (84, 98, 42, 5, 13, 0, "ВРЕМЯ"),
            (54, 106, 35, 5, 9, 10, "ВЫБЕРИ"),
            (89, 106, 37, 5, 10, 9, "ПУНКТ"),
            (50, 114, 28, 5, 13, 0, "ДЕНЬГИ"),
            (80, 114, 46, 5, 12, 0, "МЕНЮ"),
            (43, 122, 83, 5, 12, 0, "ВЫБОР ГЕРОЯ"),
        ]:
            yield menu, addr, *spec
    for i, t in enumerate(("ДА", "НЕТ", "ДА", "НЕТ")):
        yield (
            menu,
            0xE820,
            128,
            i * 12 + (1 if i == 3 else 2),
            32,
            9,
            1 if i < 2 else 2,
            5 if i < 2 else 7,
            t,
        )
    for i, t in enumerate(("ПОДЗЕМЕЛЬЕ", "ЦВЕТЫ", "ГОРОД", "ПОРТАЛ", "ДОМ")):
        yield menu, 0x1640, 17, 8 * i, 44, 5, 2, 1, t
    yield menu, 0x16D10, 1, 1, 126, 14, 15, 0, "НАВЫК ОТРЯДА"
    for x, w, t in [(0, 20, "ОЗ"), (24, 20, "ОМ")]:
        yield menu, 0x1DBE0, x, 8, w, 5, 12, 0, t
    for addr in (0x1EF10, 0x2ACD0, 0x3B4F0):
        for j, (x, fg, t) in enumerate(
            [(44, 9, "ВЕЩИ"), (39, 11, "ЭКИП."), (41, 10, "НАВЫК")]
        ):
            yield menu, addr, x, 16 + j * 5, 64 - x, 5, fg, 0, t
    for j, (w, t) in enumerate([(44, "ГОТОВО"), (27, "ЦЕНА"), (28, "ДЕНЬГИ")]):
        yield menu, 0x27660, 16, 33 + 8 * j, w, 5, 1, 0, t
    for spec in [
        (32, 1, 39, 5, 2, 1, "МОНСТР"),
        (73, 1, 27, 5, 2, 1, "ОБЛИК"),
        (104, 1, 24, 5, 9, 8, "НАВЫК"),
        (24, 9, 20, 5, 7, 0, "ОЗ"),
        (48, 9, 20, 5, 7, 0, "ОМ"),
        (104, 9, 24, 5, 13, 8, "ПРИЗ"),
        (64, 18, 36, 5, 8, 2, "ПОРЯДОК"),
        (104, 18, 21, 5, 11, 2, "ВЗЯТЬ"),
        (0, 25, 18, 5, 11, 12, "СБЫТ"),
        (0, 33, 18, 5, 11, 12, "КУП."),
    ]:
        yield menu, 0x28870, *spec
    for j, (a, b) in enumerate(
        [
            ("МЕДЛ", "НОРМА"),
            ("ТИХО", "СРЕДНЕ"),
            ("МИН", "РЕТРО"),
            ("БЫСТ", "СРАЗУ"),
            ("МАКС", "ОПЦИИ"),
        ]
    ):
        yield menu, 0x36D30, 0, 8 * j, 23, 5, 5, 0, a
        yield menu, 0x36D30, 23, 8 * j, 35, 5, 7 if j == 4 else 5, 0, b
    yield menu, 0x3ADD0, 40, 0, 40, 5, 2, 0, "НОВАЯ ВЕЩЬ"

    for spec in [
        (0, 0, 15, 5, 13, 0, "АТК"),
        (16, 0, 15, 5, 13, 0, "ЗАЩ"),
        (32, 0, 31, 5, 13, 0, "ОЧКИ"),
        (64, 0, 15, 5, 13, 0, "СКР"),
        (80, 0, 15, 5, 1, 0, "ОП"),
        (96, 0, 23, 5, 1, 0, "ДАЛЕЕ"),
        (0, 8, 39, 5, 8, 0, "УСИЛЕНИЕ"),
        (40, 8, 24, 5, 8, 0, "ШКАЛА"),
        (104, 18, 24, 5, 5, 3, "НАВЫК"),
        (104, 26, 24, 5, 5, 3, "НАЗАД"),
    ]:
        yield menu, 0x1E500, *spec
    for p in (0x1EF10, 0x2ACD0, 0x3B4F0):
        yield menu, p, 0, 19, 30, 5, 6, 5, "УСИЛ."
    for spec in [
        (72, 9, 31, 5, 7, 0, "ПОБЕД"),
        (105, 27, 22, 5, 3, 1, "ДАЛЕЕ"),
        (106, 38, 21, 5, 3, 1, "НАЗАД"),
        (56, 49, 23, 5, 8, 7, "ЦЕНА"),
        (82, 49, 17, 5, 10, 7, "ЕСТЬ"),
        (106, 49, 20, 5, 4, 1, "НОВ.!"),
        (81, 58, 47, 5, 6, 1, "ГОТОВО!"),
    ]:
        yield menu, 0x28870, *spec
    for spec in [
        (73, 34, 18, 5, 8, 1, "МУЗ."),
        (98, 34, 25, 5, 8, 1, "ТЕМП"),
        (73, 42, 33, 5, 8, 1, "ГРОМК."),
    ]:
        yield menu, 0x36D30, *spec
    yield menu, 0x3ADD0, 8, 0, 22, 5, 2, 0, "ЛИШН."

    yield menu, 0x16700, 10, 27, 24, 5, 3, 0, "НАВЫК"
    for j, (w, t) in enumerate([(26, "ОТРЯД"), (27, "ФРОНТ"), (20, "ТЫЛ")]):
        yield menu, 0x2BB20, 0, 8 * j, w, 5, 1 if j == 0 else 2, 0, t
    # These three panels use different heights but share the same abbreviations.
    for y, w, text in [(4, 10, "ОЗ"), (12, 12, "ОМ")]:
        yield menu, 0x24E0, 16, y, w, 4, 7, 0, text
    yield menu, 0x2BF30, 0, 16, 9, 4, 3, 0, "ОЗ"
    yield menu, 0x2BF30, 0, 24, 10, 4, 3, 0, "ОМ"
    yield menu, 0x24E0, 0, 27, 9, 4, 6, 0, "УР"
    for spec in [
        (0, 0, 34, 5, 1, 0, "СТАТУС"),
        (44, 0, 20, 5, 1, 0, "ВЕЩИ"),
        (0, 5, 35, 5, 1, 0, "РАЗВИТИЕ"),
        (39, 5, 25, 5, 1, 0, "ЭКИП."),
        (41, 10, 23, 5, 1, 0, "НАВЫК"),
    ]:
        yield menu, 0xAE10, *spec
    yield menu, 0x22140, 0, 1, 40, 5, 4, 3, "РАЗВИТИЕ"
    yield menu, 0x22140, 0, 10, 34, 5, 1, 0, "ДО УР."
    yield menu, 0x28870, 17, 16, 44, 7, 1, 6, "НЕИЗВ."
    # The large class initial is a separate sprite. Two texture sets
    # carry the rest of each word. The smaller class icons use two palettes.
    from dragon_menu import JOBS
    for j, job in enumerate(JOBS):
        x, y = 24 * (j % 5), 24 * (j // 5)
        yield menu, 0xE820, x, y, 20, 18, 6, 1, job[0]
        x, y = 64 * (j % 2), 48 + 16 * (j // 2)
        yield menu, 0xE820, x, y, 60, 12, 7, 12, job[1:]
        w = (44, 32, 44, 38, 25, 36, 48)[j]
        yield menu, 0x1F520, 0, 8 * j, w, 8, 15, 0, job[1:]
    yield menu, 0x1F520, 0, 56, 48, 8, 15, 0, JOBS[6][1:]
    for j, (bg, ink) in enumerate([(14, 6), (10, 3), (12, 3), (13, 5), (8, 2), (11, 4), (15, 7), (9, 1)]):
        yield menu, 0x1E1F0, j * 8, 1, 8, 6, ink, bg, JOBS[min(j, 6)][0]
    for x, y, w, job in [
        (64, 96, 64, 6), (0, 112, 64, 0), (64, 112, 42, 1),
        (0, 128, 52, 2), (64, 128, 41, 3), (0, 144, 42, 4), (64, 144, 52, 5),
    ]:
        yield menu, 0xE820, x, y, w, 12, 1, 14, JOBS[job]
    # Regional splash screens. Match the native texture rectangles,
    # including both instances of the Capitol and its submerged variant.
    for p in (0x3E350, 0x433B0):
        for x, y, w, h, t in [
            (0, 0, 152, 29, "КАЗАН"),
            (169, 0, 87, 19, "ЗЕМЛЯ ГЕРОЯ"),
            (156, 20, 100, 9, "РЕСПУБЛИКА КАЗАН"),
            (0, 35, 64, 26, "КРАХ"),
            (68, 36, 148, 7, "КАЗАН ПОД ВОДОЙ"),
            (158, 44, 98, 19, "РОДИНА В ЦВЕТАХ"),
        ]:
            yield menu, p, x, y, w, h, 15, 0, t

    for p, items in [
        (
            0x48100,
            [
                (0, 8, 147, 24, "МИРОС"),
                (107, 0, 147, 7, "ФЕДЕРАЦИЯ МИРОС"),
                (172, 11, 71, 20, "ЧУДНЫЙ САД"),
            ],
        ),
        (
            0x4BB50,
            [
                (0, 2, 149, 28, "АЙЗЕН"),
                (169, 2, 83, 18, "СОН ЛЬВА"),
                (154, 22, 98, 7, "КОРОЛЕВСТВО"),
            ],
        ),
        (
            0x4F900,
            [
                (0, 7, 188, 25, "НЕВАНПЛЕСС"),
                (113, 0, 143, 7, "ИМПЕРИЯ НЕВАНПЛЕСС"),
                (188, 13, 68, 19, "КРАЙ ВОЙНЫ"),
            ],
        ),
        (
            0x535F0,
            [
                (0, 8, 187, 24, "МАРЕЙЯ"),
                (136, 0, 120, 8, "ОСТРОВА МАРЕЙИ"),
                (187, 13, 69, 18, "ПЕСНЬ ЮГА"),
            ],
        ),
        (
            0x57610,
            [
                (0, 8, 104, 24, "ПЛЕРОМА"),
                (85, 1, 168, 7, "ОБЩЕСТВО АЛХИМИКОВ ПЛЕРОМЫ"),
                (104, 10, 75, 19, "ЦЕНТР НАУК"),
            ],
        ),
    ]:
        for x, y, w, h, t in items:
            yield menu, p, x, y, w, h, 15, 0, t

    # These four titles have a first letter extending above the baseline
    # rectangle. Its ascender is separated from the neighbouring subtitle.
    for p, w, h in [
        (0x48100, 21, 8),
        (0x4F900, 24, 7),
        (0x535F0, 33, 8),
        (0x57610, 32, 8),
    ]:
        yield menu, p, 0, 0, w, h, 0, 0, " "


def render_labels(g):
    for name in ("menudat", "titledata"):
        f = Path("CD6J/data", name + ".bin")
        data = f.read_bytes()
        base = g.info[str(f.relative_to(g.id))][0]
        regions = {}
        for file, pos, x, y, w, h, ink, bg, text in labels():
            if file != name:
                continue
            kind, power, _, one, colors, n = struct.unpack_from("<BBBBHH", data, pos)
            assert (kind, one, colors) == (1, 1, 256)
            width = 2**power
            begin = pos + 520
            raw = np.frombuffer(data, np.uint8, offset=begin, count=16 * n)
            buf = np.array([raw & 15, raw >> 4]).T.reshape(-1, width)
            area = buf[y : y + h, x : x + w]
            assert area.shape == (h, w) and len(set(area.flatten())) >= 2, (
                hex(pos),
                text,
            )
            bitmap = text_bitmap(text, h)
            assert bitmap.shape[1] <= w, (hex(pos), text, bitmap.shape, w)
            area.fill(bg)
            rows, cols = np.nonzero(bitmap)
            area[rows, cols + (w - bitmap.shape[1]) // 2] = ink
            for j in range(h):
                a = y + j
                for c in range(x, x + w):
                    p = begin + (width * a + c) // 2
                    z = regions.get(p, data[p])
                    shift = 4 * (c & 1)
                    regions[p] = (z & ~(15 << shift)) | (int(buf[a, c]) << shift)
            g.count["extra_labels"] += 1
        # The original menu and class arrays are already registered in full.
        from dragon_menu import MENUS, CLASSES, span

        if name == "menudat":
            for tex in (*MENUS, CLASSES):
                width, height = span(tex)
                for pos in list(regions):
                    if tex + 520 <= pos < tex + 520 + width * height // 2:
                        g.d[base + pos] = regions.pop(pos)
        for group in np.split(
            np.array(sorted(regions)), np.where(np.diff(sorted(regions)) > 1)[0] + 1
        ):
            a, b = int(group[0]), int(group[-1]) + 1
            g.change(
                "labels/" + name,
                base + a,
                base + b,
                bytes(regions[i] for i in range(a, b)),
            )
