"""Fixed-size town and battle labels in two linear 8-bit DS textures."""

from common import Path, mask, np, u32
from tabs import stamp


def canvas(f, height):
    buf = bytearray(f.read_bytes())
    assert u32(buf, 40) == 256 * height and u32(buf, 28) == 4
    return buf, np.frombuffer(buf, np.uint8, 256 * height, 48).reshape(height, 256)


def lettering(text, width, height):
    bits = np.hstack([np.pad(mask[c], ((0, 0), (0, 1))) for c in text])[:, :-1]
    result = bits[
        (np.arange(height) * 7 // height)[:, None],
        np.arange(width) * bits.shape[1] // width,
    ]
    return np.nonzero(result)


def town_map(g):
    f = Path("YVSE/town/objsCommon_m.NCBR")
    buf, z = canvas(f, 192)
    signs = [
        "ВРАТА БЕЗДНЫ",
        "ПЛОЩАДЬ ПАТОРН",
        "ТРАКТИР ГЕРОЯ",
        "СПРАВОЧНАЯ",
        "ЛАВКА ВЕЛМЕ",
        "ЗАМОК РУБЕНХАУТА",
    ]
    for j, text in enumerate(signs):
        x, y = 120 * (j % 2), 104 + 16 * (j // 2)
        box = z[y : y + 16, x : x + 120]
        # Unlettered wood grain from the middle of the same sign.
        box[:] = z[80:96, 15:135]
        w = min(112, 8 * len(text))
        rows, cols = lettering(text, w, 9)
        rows += 5
        cols += (120 - w) // 2
        box[rows + 1, cols + 1] = 12
        box[rows, cols] = 255
    z[79:89, 179:207] = z[79:89, 176:177]
    stamp(z, 181, 80, "МЕНЮ", 245)
    g.resource(f, buf)
    g.count["town_labels"] += 7


def overlays(g):
    f = Path("YVSE/game/effect.NCBR")
    buf, z = canvas(f, 256)
    # Two 22 x 11 labels share the same atlas as the number tiles.
    for left, text, border, ramp in [
        (0, "ОЗ", 6, [251, 251, 230, 230, 244, 142, 91, 91]),
        (22, "ОН", 84, [216, 200, 230, 230, 174, 190, 153, 153]),
    ]:
        panel = z[19:30, left : left + 22]
        panel.fill(0)
        rows, cols = lettering(text, 17, 8)
        rows += 1
        cols += 2
        for delta, shade in [(1, 15), (0, border)]:
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    panel[rows + dy + delta, cols + dx + delta] = shade
        panel[rows, cols] = np.array(ramp)[rows - 1]
    g.count["hud"] += 2
    for y, w, text in [(45, 49, "ЭТАЖ"), (56, 83, "УРОВЕНЬ!")]:
        panel = z[y : y + 11, :w]
        panel.fill(0)
        rows, cols = lettering(text, w - 6, 8)
        cols += 2
        rows += 1
        for offset, color in [(1, 15), (0, 6)]:
            for yy in (-1, 0, 1):
                for xx in (-1, 0, 1):
                    panel[rows + yy + offset, cols + xx + offset] = color
        panel[rows, cols] = np.array([233, 110, 230, 186, 211, 110, 186, 233])[rows - 1]
    # The second line of the status badge occupies a separate row.
    z[94:103, 189:230] = 1
    z[104:111, 194:225] = 1
    stamp(z, 192, 95, "СТАТУС", 230)
    stamp(z, 195, 104, "ГЕРОЯ", 239)
    z[204:219, 35:145] = z[204:219, 32:33]
    rows, cols = lettering("КОНЕЦ ИГРЫ", 96, 11)
    z[207 + rows, 44 + cols] = 197
    z[206 + rows, 43 + cols] = 230
    victory = z[225:247, 18:175]
    victory.fill(0)
    rows, cols = lettering("ПОЗДРАВЛЯЕМ!", 144, 14)
    rows += 3
    cols += 6
    cols += (10 - rows) // 5
    for radius, color in [(3, 70), (2, 29)]:
        for dy in range(-radius, radius + 1):
            for dx in range(-radius, radius + 1):
                victory[rows + dy, cols + dx] = color
    victory[rows, cols] = np.where(rows < 9, 20, 106)
    g.resource(f, buf)
    g.count["battle_labels"] += 5


BUTTONS = {
    "Inn/objInn_s": {
        0: "Оставить",
        1: "Забрать",
        2: "Запись",
        3: "ОК",
        4: "НАЗАД",
        7: "Вещи",
        8: "Навыки",
    },
    "Shop/objShop_s": {
        0: "Купить",
        1: "Продать",
        2: "КУПИТЬ",
        3: "ПРОД.",
        4: "НАЗАД",
        7: "Оружие",
        8: "Доспехи",
        9: "Украшения",
        10: "Вещи",
        11: "Навыки",
    },
    "AbyssHole/objAbyssHole_s": {
        0: "Один игрок",
        1: "Два игрока",
        2: "Пригласить",
        3: "Вступить",
        4: "Войти в Лабиринт",
        7: "В ПУТЬ",
        8: "РОСПУСК",
        21: "ЭТАЖ",
        26: "БЕЗДНА",
    },
    "Training/objTraining_s": dict(
        enumerate(
            [
                "Передвижение",
                "Как выжить",
                "Предметы",
                "Снаряжение",
                "Навыки",
                "Кража душ",
                "Корзина",
                "Характеристики",
                "Рост уровня",
            ]
        )
    ),
    "OpenSpace/objOpenSpaceMenu_s": dict(
        enumerate(["Тони", "Дейзи", "Гамель", "Финея", "Довел", "Расмеда"], 1)
    ),
}


def town_button(f, j, z, text):
    area = f.parent.name
    if z.shape == (27, 60):
        bg, ink, outline = {
            "Inn": (126, 255, 62),
            "Shop": (126, 252, 63),
            "AbyssHole": (139, 255, 65),
        }[area]
        z[3:15, 9:44] = bg
        n = min(len(text) * 6 - 1, 33)
        box = np.full((11, n + 2), bg, np.uint8)
        rows, cols = lettering(text, n, 7)
        for y in range(1, 4):
            for x in range(3):
                box[rows + y, cols + x] = outline
        box[rows + 2, cols + 1] = ink
        start = 27 - (n + 2) // 2
        z[4:15, start : start + n + 2] = box
        return
    if area == "AbyssHole" and j in (21, 26):
        z[16:32, 40:88] = 250
        stamp(z, 64 - 3 * len(text), 20, text, 255, 19)
        return
    bg, ink, shade = {
        "Inn": (250, 11, 227),
        "Shop": (248, 9, 223),
        "AbyssHole": (250, 15, 230),
        "Training": (25, 112, 29),
        "OpenSpace": (14, 94, 17),
    }[area]
    h, w = z.shape
    x1, x2 = 9, w - 9
    if area == "AbyssHole" and j in (2, 3):
        x1 = 33
    y1, y2 = (0, 16) if h == 16 else (14, 34)
    z[y1:y2, x1:x2] = bg
    tw = min(x2 - x1 - 1, len(text) * 8 - 1)
    rows, cols = lettering(text, tw, 10)
    rows += h // 2 - 5
    cols += (x2 + x1 - tw) // 2
    z[rows + 1, cols + 1] = shade
    z[rows, cols] = ink
