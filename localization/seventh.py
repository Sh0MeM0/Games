"""7th Dragon, CD6J. Preserve the byte width of event and battle messages."""

from common import *

START = 0x1DA46
END = 0x1DD8E
LOCAL_FONTS = (0x30510, 0x33A30)
GLOBAL_FONTS = (0x1C00, 0x5050)
# Technical punctuation for which no occurrences were identified in event strings.
TECH = bytes.fromhex(
    "47 4a 4b 4c 4e 4f 50 51 53 57 59 5a 5d 5e 5f 61 62 64 66 6b 6c 6d 6e 6f 70 71 72 73 74 7c 80 84 85 86 87 88 89 8a 8b 8c 8d 8e 8f 90 91 94 98 9c 9d 9e 9f a0 a1 a2 a3 a4 a5 a7 a9 ab ac"
)


for digit, bits in [("2", "0e11010204081f"), ("3", "1e01010e01011e")]:
    mask[digit] = np.unpackbits(np.frombuffer(bytes.fromhex(bits), np.uint8)).reshape(
        7, 8
    )[:, 3:]


def paint(buf, offsets, index, pair):
    for o in offsets:
        count, w, h = struct.unpack_from("<HBB", buf, o)
        assert 0 < index < count and w == 12 and h in (10, 12)
        size = w * h // 4
        tile = np.zeros((h, w), np.uint8)
        for k, ch in enumerate(pair):
            tile[1:10, 6 * k : 6 * k + 5] = glyph(ch, 9) * 3
        if h == 12:
            tile[1:, 1:] = np.maximum(tile[1:, 1:], np.uint8(tile[:-1, :-1] > 0))
        data = (tile.reshape(-1, 4) * [1, 4, 16, 64]).sum(1).astype("uint8").tobytes()
        a = o + 8 + index * size
        assert len(data) == size
        buf[a : a + size] = data


# Extra symbol cells tested on the prologue screen. Both font banks are updated.
EXTRA = [
    (bytes([0x81, i]), first + i - lo)
    for lo, hi, first in [
        (0xB8, 0xBF, 109),
        (0xC8, 0xCE, 118),
        (0xDA, 0xE8, 126),
        (0xF0, 0xF7, 142),
    ]
    for i in range(lo, hi + 1)
    if i not in (0xB9, 0xBB, 0xBC, 0xBD, 0xC8, 0xDF, 0xF4)
]
MESSAGES = [
    (0x24D4, 10, " в бою!"),
    (0x24E2, 12, " в бою!"),
    (0x24EF, 26, " Враги!"),
    (0x250D, 10, " пал!"),
    (0x251B, 12, " пал!"),
    (0x2528, 28, "Победа!"),
    (0x255E, 26, " Вы пали..."),
    (0x259B, 2, ", "),
    (0x259E, 18, " Атака врага!"),
    (0x25B4, 4, ", "),
    (0x25B9, 18, " Атака врага!"),
    (0x25CC, 18, " Враги!"),
    (0x25DF, 18, " На вас напали!"),
    (0x261C, 8, " бьёт!"),
    (0x26C9, 14, " сбегает!"),
    (0x26D8, 34, "Не сбежать!"),
    (0x26FB, 34, "Не сбежать!"),
    (0x2721, 12, ", как быть?"),
    (0x2771, 30, "Мало маны!"),
    (0x2793, 20, " ед. урона!"),
    (0x27AB, 2, ", "),
    (0x27B1, 20, " ед. урона!"),
    (0x27C6, 22, "Крит. удар!"),
    (0x27E0, 20, " ед. урона!"),
    (0x2805, 20, " ед. урона!"),
    (0x281A, 28, "Промах!"),
    (0x2837, 8, "Увы,"),
    (0x2843, 18, " не задет!"),
    (0x2856, 20, "Не сработало!"),
    (0x2961, 12, " пал!"),
    (0x29F9, 18, " отравление!"),
    (0x2A0F, 14, " спит!"),
    (0x2B46, 16, " спит!"),
    (0x2C38, 10, " в бою!"),
    (0x2C53, 12, " в бою!"),
    (0x2C60, 26, " Враги!"),
    (0x2C7B, 20, " Дракон!"),
]
EVENTS = {
    3: "Облако яда!",
    4: " Урон!",
    5: "Ничего нет.",
    6: "Добыто!",
    7: " Сохранить?",
    8: "Заменить запись?",
    10: "Задача выполнена!",
    11: "Задача выполнена",
}
LEADING = {1, 2, 5, 7, 8, 9, 12, 13, 14, 15, 20, 21, 23, 25, 28, 29, 30, 31, 33}


def pairs(word):
    return [(word + " ")[i : i + 2] for i in range(0, len(word), 2)]


def symbols(words):
    return {p for word in words for p in pairs(word) if p != "  "}


def encode(word, size, table):
    assert len(word) <= size and size % 2 == 0, (size, word)
    raw = b"".join(table[p] for p in pairs(word.ljust(size)))
    assert len(raw) == size
    return raw


def sections(d):
    for i in range(u32(d, 0)):
        a = u32(d, 4 + 4 * i)
        if a >= len(d) or u32(d, a) != 16:
            continue
        b, c, e = (a + u32(d, a + k) for k in (4, 8, 12))
        assert a + 16 <= b < c < e <= len(d)
        yield i, a, b, c


def find_fields(d, a, b, c):
    # Kanji codes are local to the section. Compare the full raster of every
    # local character, not the numerical code alone or the kana between them.
    n, w, h = struct.unpack_from("<HBB", d, c)
    assert w == h == 12
    tiles = [d[c + 8 + 36 * i : c + 8 + 36 * (i + 1)] for i in range(n)]
    for m in re.finditer(rb"(?:[\x81-\x8a].){2,}", d[a + 16 : b], re.S):
        s = m[0]
        try:
            key = tuple(
                s[i : i + 2]
                if s[i] < 132
                else tiles[int.from_bytes(s[i : i + 2], "big") - 0x8400]
                for i in range(0, len(s), 2)
            )
        except IndexError:
            key = None
        yield key, a + 16 + m.start(), len(s)


def free_cells(d, a, b, spans):
    leftover = bytearray(d[a:b])
    used = set()
    for p, n, _ in spans:
        used.update(d[j : j + 2] for j in range(p, p + n, 2) if d[j] >= 132)
        leftover[p - a : p - a + n] = bytes(n)
    return [
        (v, int.from_bytes(v, "big") - 0x8400)
        for v in sorted(used)
        if v != b"\x84\x00" and v not in leftover
    ]


def plan(original):
    zones = list(sections(original))
    assert len(zones) == 276
    words = Path("seventh.txt").read_text().splitlines()
    intro = [(" " if j in LEADING else "") + w for j, w in enumerate(words)]
    quests = {
        int(k): w
        for k, w in (
            s.split(" ", 1) for s in Path("seventh_quests.txt").read_text().splitlines()
        )
    }
    assert sorted(quests) == list(range(9, 81, 3))
    assert len(intro) == 34
    base = list(find_fields(original, *zones[2][1:]))
    indices = {base[i][0]: i for i in list(EVENTS) + list(quests)}
    assert len(indices) == 32 and None not in indices
    free = [(bytes([0x83, 0x9F + j + 8 * (j >= 24)]), 382 + j) for j in range(48)]
    free += [(bytes([0x81, i]), i - 64) for i in TECH] + EXTRA
    assert len(set(idx for _, idx in free)) == len(free)
    shared = symbols(list(EVENTS.values()) + [s for _, _, s in MESSAGES])
    # Keep event cells stable when revising combat wording. These pairs
    # are either needed by event sections or confined to the battle bank.
    shared.update({"ат", "ел", " Ч", " д"})
    shared.difference_update({"ьё", "к ", "с ", "ва", " Н", "а "})
    # Reserve common digraphs for sections whose local fonts have the fewest
    # free cells. This set satisfies all 276 allocation constraints together.
    reserve = set(
        [
            " К",
            " Н",
            "а ",
            "а.",
            "ад",
            "аз",
            "ам",
            "ва",
            "во",
            "вы",
            "д ",
            "дн",
            "ев",
            "ей",
            "ек",
            "жд",
            "ид",
            "из",
            "ий",
            "ио",
            "их",
            "й ",
            "йн",
            "ки",
            "лу",
            "м ",
            "н ",
            "но",
            "ны",
            "о ",
            "ов",
            "ой",
            "ок",
            "ор",
            "ос",
            "от",
            "оч",
            "по",
            "ре",
            "ри",
            "рь",
            "сп",
            "ст",
            "уп",
            "ут",
            "ф ",
            "цв",
            "ч ",
            "чт",
            "я ",
            "ёт",
        ]
    )
    extra = {}
    for line in Path("seventh_extra.txt").read_text().splitlines():
        p, n, text = line.split(" ", 2)
        assert int(p, 16) not in extra
        extra[int(p, 16)] = (int(n), text)
    expected = len(extra)
    assert reserve.isdisjoint(shared)
    order = sorted(shared) + sorted(reserve)
    assert len(order) <= len(free)
    global_cells = dict(zip(order, free))
    for z, a, b, c in zones:
        common = []
        names = []
        titles = []
        pro = []
        for key, p, n in find_fields(original, a, b, c):
            if p in extra:
                size, word = extra.pop(p)
                assert key is not None and key not in indices and n == size
                names.append((p, n, word))
                continue
            if key not in indices:
                continue
            i = indices[key]
            if i in EVENTS:
                common.append((p, n, EVENTS[i]))
            else:
                titles.append((p, n, quests[i]))
        if z == 3:
            assert (b, c) == LOCAL_FONTS
            spans = list(
                re.finditer(rb"(?:[\x81-\x85].){3,}", original[START:END], re.S)
            )
            assert len(spans) == len(intro)
            pro = [(START + m.start(), len(m[0]), w) for m, w in zip(spans, intro)]
        spans = common + pro + titles + names
        slots = free_cells(original, a, b, spans)
        need = sorted(symbols(w for _, _, w in spans) - global_cells.keys())
        if len(need) > len(slots):
            raise ValueError((z, len(need), len(slots)))
        yield (
            z,
            global_cells,
            dict(zip(need, slots)),
            (b, c),
            {
                "intro": pro,
                "events": common,
                "quests": titles,
                "extra": names,
            },
        )

    assert expected and not extra


BATTLE_BANK = 0x22E40
# Battle names are terminated by one zero byte. Keep the table, all original
# name widths and the separator after every field intact.
ENEMY_NAMES = {
    0xA7FF: ("ラビ", "Раби"),
    0xA811: ("ブルーグラス", "Синяя трава"),
    0xA81E: ("ジャンパー", " Скакун"),
    0xA829: ("スライム", "Слизняк"),
    0xA832: ("ギロ", "Гиро"),
    0xA848: ("ドードー", " Додо"),
    0xA851: ("マッシュ", " Грибок"),
    0xA863: ("ホーネット", "Оса"),
    0xA889: ("ケイブオウル", " Сова"),
    0xA896: ("シャドウ", "Призрак"),
    0xA89F: ("マッドレオ", " Злой лев"),
    0xA8CD: ("ブルーウルフ", " Синий волк"),
    0xAB03: ("クロラビ", " Ч. Раби"),
    0xB33A: ("ニアラ", "Ниара"),
}
FOES = [(p, len(jp.encode("cp932")), ru) for p, (jp, ru) in ENEMY_NAMES.items()]


def battle_plan(btl, font, shared):
    more = []
    for line in Path("seventh_battle.txt").read_text().splitlines():
        p, n, t = line.split(" ", 2)
        more.append((int(p, 16), int(n), t))
    fields = sorted(MESSAGES + more)
    # The 680-cell bank is shared by names, skills and battle text. Reserve
    # every code seen in other tables, even when it could be a numeric field.
    candidates = free_cells(btl, 0x2438, 0x3F20, fields)
    safe = [
        (c, i)
        for c, i in candidates
        if c not in font[:BATTLE_BANK] and c not in btl[:0x2438] + btl[0x81C0:]
    ]
    needed = sorted(symbols(w for _, _, w in fields + FOES) - shared.keys())
    assert len(needed) <= len(safe)
    assert all(0 < i < 680 for _, i in safe)
    return fields, dict(zip(needed, safe))


def build():
    g = Game("CD6J")
    from dragon_menu import paint_menu

    from dragon_labels import render_labels

    paint_menu(g)
    render_labels(g)
    from dragon_hud import render_hud

    render_hud(g)
    evt = Path("CD6J/data/evtdat.bin")
    menu = Path("CD6J/data/menufont.bin")
    battle = Path("CD6J/data/btlsys2.bin")
    original = evt.read_bytes()
    d = bytearray(original)
    fonts = bytearray(menu.read_bytes())
    btl = bytearray(battle.read_bytes())
    creatures = Path("CD6J/data/btlsys1.bin")
    foe = bytearray(creatures.read_bytes())
    for z, global_cells, local, banks, groups in plan(original):
        if z == 0:
            table = {"  ": b"\x81\x40"}
            for pair, (code, idx) in global_cells.items():
                paint(fonts, GLOBAL_FONTS, idx, pair)
                table[pair] = code
            fields, extra_cells = battle_plan(bytes(btl), bytes(foe), global_cells)
            battle_table = table.copy()
            for word, (code, idx) in extra_cells.items():
                paint(foe, (BATTLE_BANK,), idx, word)
                battle_table[word] = code
            for p, n, w in FOES:
                expected = ENEMY_NAMES[p][0].encode("cp932")
                assert foe[p - 1 : p + n + 1] == b"\0" + expected + b"\0"
                foe[p : p + n] = encode(w, n, battle_table)
                g.count["enemy_names"] += 1
            for p, n, w in fields:
                assert all(0x81 <= btl[j] <= 0x86 for j in range(p, p + n, 2))
                btl[p : p + n] = encode(w, n, battle_table)
                g.count["battle"] += 1
        zone_table = table.copy()
        for pair, (code, idx) in local.items():
            paint(d, banks, idx, pair)
            zone_table[pair] = code
        assert len(set(zone_table.values())) == len(zone_table)
        for kind, fields in groups.items():
            if kind == "untranslated_titles":
                continue
            for p, n, w in fields:
                assert d[p : p + n] == original[p : p + n]
                d[p : p + n] = encode(w, n, zone_table)
                g.count[kind] += 1
    for f, old, new in [
        (evt, original, d),
        (menu, menu.read_bytes(), fonts),
        (battle, battle.read_bytes(), btl),
        (creatures, creatures.read_bytes(), foe),
    ]:
        assert len(old) == len(new)
        base = g.info[str(f.relative_to(g.id))][0]
        changes = np.flatnonzero(
            np.frombuffer(old, dtype=np.uint8) != np.frombuffer(new, dtype=np.uint8)
        )
        for group in np.split(changes, np.where(np.diff(changes) > 1)[0] + 1):
            a, b = int(group[0]), int(group[-1]) + 1
            g.change(f.name, base + a, base + b, new[a:b])
    g.write()


if __name__ == "__main__":
    build()
