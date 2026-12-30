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
            (44, 122, 82, 5, 12, 0, "ВЫБОР ГЕРОЯ"),
        ]:
            yield menu, addr, *spec
    for i, t in enumerate(("ДА", "НЕТ", "ДА", "НЕТ")):
        yield (
            menu,
            0xE820,
            128,
            i * 12 + 2,
            32,
            7,
            1 if i < 2 else 2,
            5 if i < 2 else 7,
            t,
        )
    for i, t in enumerate(("ПОДЗЕМЕЛЬЕ", "ЦВЕТЫ", "ГОРОД", "ПОРТАЛ", "ДОМ")):
        yield menu, 0x1640, 17, 1 + 8 * i, 44, 5, 2, 1, t
    yield menu, 0x16D10, 1, 1, 126, 14, 15, 0, "НАВЫК ОТРЯДА"
    for x, w, t in [(0, 20, "ОЗ"), (24, 20, "ОМ")]:
        yield menu, 0x1DBE0, x, 9, w, 5, 12, 0, t
    for addr in (0x1EF10, 0x2ACD0, 0x3B4F0):
        for j, (x, fg, t) in enumerate(
            [(44, 9, "ВЕЩИ"), (39, 11, "ЭКИП."), (41, 10, "НАВЫК")]
        ):
            yield menu, addr, x, 16 + j * 5, 64 - x, 5, fg, 0, t
    for j, (w, t) in enumerate([(44, "ГОТОВО"), (27, "ЦЕНА"), (26, "ДЕНЬГИ")]):
        yield menu, 0x27660, 16, 33 + 8 * j, w, 5, 1, 0, t
    for spec in [
        (32, 1, 39, 5, 2, 1, "МОНСТР"),
        (73, 1, 27, 5, 2, 1, "ОБЛИК"),
        (104, 1, 24, 5, 9, 8, "НАВЫК"),
        (24, 9, 20, 5, 7, 0, "ОЗ"),
        (48, 9, 20, 5, 7, 0, "ОМ"),
        (104, 9, 24, 5, 13, 8, "ПРИЗ"),
        (64, 17, 36, 5, 8, 2, "ПОРЯДОК"),
        (104, 17, 21, 5, 11, 2, "ВЗЯТЬ"),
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
        yield menu, 0x36D30, 0, 1 + 8 * j, 22, 5, 5, 0, a
        yield menu, 0x36D30, 24, 1 + 8 * j, 34, 5, 7 if j == 4 else 5, 0, b
    yield menu, 0x3ADD0, 40, 1, 40, 5, 2, 0, "НОВАЯ ВЕЩЬ"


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
