"""Fixed-size fields from battle resources and character setup."""

from common import *


def replace_parts(old, ru, encode, address):
    # Keep every pause, name, variable, argument and end marker at its own offset.
    raw = bytearray(old)
    orig = [int(n) for n in np.frombuffer(old, "<u2")]
    control = [(i, n) for i, n in enumerate(orig) if n >= 0xFF02]
    parts = re.split(r"\{([0-9a-f]{4})\}", ru.replace("~", "\n"))
    codes = [int(t, 16) for t in parts[1::2]]
    assert codes == [v for i, v in control], (address, codes, control)
    k = 0
    for (end, code), s in zip(control + [(len(orig), None)], parts[::2]):
        new = encode(s)
        size = 2 * (end - k)
        if len(new) > size:
            raise ValueError((address, size // 2, s))
        raw[2 * k : 2 * end] = new.ljust(size, b"\0")
        k = end + 1
    assert len(raw) == len(old)
    assert control == [
        (i, int(n)) for i, n in enumerate(np.frombuffer(raw, "<u2")) if n >= 0xFF02
    ]
    return bytes(raw)


def battle(g, encode):
    f = Path("AVCE/aikyo/Archive.sar.dat")
    off = g.info[str(f.relative_to("AVCE"))][0]
    z = f.read_bytes()
    battle_fonts(g, z, off, encode)
    prev = 0
    for line in Path("magic_battle.txt").read_text().splitlines():
        p, t = line.split(" ", 1)
        p = int(p, 16)
        q = p
        while u16(z, q) != 65535:
            q += 2
        assert p >= prev and q <= 0x3F1E84
        prev = q + 2
        new = replace_parts(z[p:q], t, encode, hex(p))
        g.change("battle/" + hex(p), off + p, off + q, new)
        g.count["battle"] += 1
    raw = Path("AVCE.arm").read_bytes()
    for start, strings in [
        (0x68204, "Мокка|Ласси|Пико|Чай|Сорбет"),
        (
            0x6B248,
            "Светолуч|Луч кристалла|Свет жизни|Щит из призм|Меч звезды|Кубик тьмы|Джекпот|Цена крови|Стрелы света|Шут нуля|Ливень комет|Парад друзей|Боевой мяч",
        ),
        (
            0x6C19C,
            "Удар|Кулак|Хвост|Удар|Таран|Шлёп|Анализ|Удар холода|Открыть|Жим|Имбирь|Магия|Отнять",
        ),
    ]:
        p = start
        for t in strings.split("|"):
            q = p
            while u16(raw, q) != 65535:
                q += 2
            g.arm(p, q, replace_parts(raw[p:q], t, encode, hex(p)))
            g.count["names"] += 1
            p = q + 2


def spans(raw):
    codes = [i[0] for i in struct.iter_unpack("<H", raw)]
    start = 0
    for i in range(len(codes) + 1):
        if i < len(codes) and (codes[i] < 0xFF00 or codes[i] == 0xFF01):
            continue
        if i > start:
            x = start + (start > 0 and codes[start - 1] in (0xFF0C, 0xFF04, 0xFF05))
            if i > x and any(c > 0 and c != 0xFF01 for c in codes[x:i]):
                yield 2 * x, 2 * i
        start = i + 1


def scenarios():
    return dict(
        line.split(" ", 1) for line in Path("magic_story.txt").read_text().splitlines()
    )


def battle_fonts(g, z, off, encode):
    for base, h in [(0x3F2AE0, 8), (0x3F6F00, 10), (0x3FB320, 12)]:
        assert z[base : base + 4] == b"fnt " and u32(z, base + 8) == 17440
        assert z[base + 20 : base + 24] == bytes([h, h, 0, 1])
        for ch in codes:
            num = int.from_bytes(encode(ch), "little")
            a = base + 24 + num * 68
            assert 0 < num < 256
            pix = np.zeros((16, 16), np.uint8)
            pix[h - 7 : h, 1:6] = mask[ch]
            pix[1:, 1:] = np.where(pix[1:, 1:] != 0, 1, 2 * pix[:-1, :-1])
            rows = (
                (pix.astype("<u4") @ (1 << np.arange(0, 32, 2, dtype="<u4")))
                .astype("<u4")
                .tobytes()
            )
            g.change(
                "battle/font" + str(h) + "/" + ch,
                off + a,
                off + a + 68,
                b"\x06" + z[a + 1 : a + 4] + rows,
            )
            g.count["battle_glyphs"] += 1


def extended_names(g, encode):
    # The two-letter field in these overlays uses a compact е-т ligature.
    et = 139
    slot = 0x60C28 + et * 32
    g.arm(slot, slot + 32, bytes(5) + bytes([0xEE, 0xA4, 0xE4, 0x84, 0xE4]) + bytes(22))
    for w in (0x62C28, 0x62D28):
        g.arm(w + et, w + et + 1, bytes([8]))
    for name, p, words in [
        ("@0", 0x62BFC, "Да|Нет|Дн.|Ночь"),
        ("@4", 0x3272A, "Да|Нет|Снять|Снять надетую вещь.|У тебя ничего нет."),
        (
            "@10",
            0xE94C,
            "Да|Нет|Выбери группу.|Новая группа.|В подземелье.|Выбери срок.|Выбери героя.",
        ),
        ("@11", 0xAE4E, "Жар|Лес|Буря|Земля|Вода|Свет|Тьма|Пол:|Муж.|Жен."),
    ]:
        f = Path("AVCE", name)
        base = g.info[name][0]
        d = f.read_bytes()
        for word in words.split("|"):
            q = p
            while u16(d, q) != 65535:
                q += 2
            if word == "Нет" and q - p == 4:
                val = encode("Н") + struct.pack("<H", et)
            else:
                val = replace_parts(d[p:q], word, encode, (name, hex(p)))
            g.change(name + "/" + hex(p), base + p, base + q, val)
            g.count["prompts"] += 1
            p = q + 2
    raw = Path("AVCE.arm").read_bytes()
    for line in Path("magic_names.txt").read_text().splitlines():
        p, t = line.split(" ", 1)
        p = int(p, 16)
        assert u16(raw, p - 2) == 65535
        q = p
        while u16(raw, q) != 65535:
            q += 2
        g.arm(p, q, replace_parts(raw[p:q], t, encode, hex(p)))
        g.count["names"] += 1
