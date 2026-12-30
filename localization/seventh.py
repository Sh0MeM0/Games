"""7th Dragon, CD6J. Preserve the byte width of prologue and battle messages."""

from common import *

START = 0x1DA46
END = 0x1DD8E
LOCAL_FONTS = (0x30510, 0x33A30)
GLOBAL_FONTS = (0x1C00, 0x5050)
# Technical punctuation for which no occurrences were identified in event strings.
TECH = bytes.fromhex(
    "47 4a 4b 4c 4e 4f 50 51 53 57 59 5a 5d 5e 5f 61 62 64 66 6b 6c 6d 6e 6f 70 71 72 73 74 7c 80 84 85 86 87 88 89 8a 8b 8c 8d 8e 8f 90 91 94 98 9c 9d 9e 9f a0 a1 a2 a3 a4 a5 a7 a9 ab ac"
)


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


def build():
    g = Game("CD6J")
    evt = Path("CD6J/data/evtdat.bin")
    menu = Path("CD6J/data/menufont.bin")
    d = bytearray(evt.read_bytes())
    original = bytes(d)
    fonts = bytearray(menu.read_bytes())
    assert all(
        u32(d, 0x1D400 + 4 * j + 4) + 0x1D400 == o for j, o in enumerate(LOCAL_FONTS)
    )
    text = original[START:END]
    spans = [
        (START + m.start(), START + m.end())
        for m in re.finditer(rb"(?:[\x81-\x85].){3,}", text, re.S)
    ]
    words = Path("seventh.txt").read_text().splitlines()
    outside = original[0x1D410:START] + original[END : LOCAL_FONTS[0]]
    spare = sorted(
        {
            original[j : j + 2]
            for a, b in spans
            for j in range(a, b, 2)
            if original[j] >= 0x84 and original[j : j + 2] not in outside
        }
    )
    free = [(bytes([0x83, 0x9F + j + 8 * (j >= 24)]), 382 + j) for j in range(48)]
    free += [(v, int.from_bytes(v, "big") - 0x8400) for v in spare]
    free += [(bytes([0x81, i]), i - 64) for i in TECH]
    table = {"  ": b"\x81\x40"}
    battle = Path("CD6J/data/btlsys2.bin")
    btl = bytearray(battle.read_bytes())
    # Only the two-byte letters change. Substitutions and the line feed stay put.
    messages = [
        (0x261C, 8, " Атака!"),
        (0x2721, 12, " Что делать?"),
        (0x27AB, 2, ", "),
        (0x2793, 20, " ед. урона!"),
        (0x27B1, 20, " ед. урона!"),
        (0x27E0, 20, " ед. урона!"),
        (0x2805, 20, " ед. урона!"),
        (0x281A, 28, " Промах!"),
    ]
    assert len(spans) == len(words) == 34
    fields = []
    for j, ((a, b), word) in enumerate(zip(spans, words)):
        if j in (1, 2, 8, 9, 14, 20, 21, 29, 30, 31, 32, 33):
            word = " " + word
        fields.append((d, a, b, word, "intro"))
    for a, n, word in messages:
        assert all(0x81 <= btl[x] <= 0x86 for x in range(a, a + n, 2))
        fields.append((btl, a, a + n, word, "battle"))
    for target, a, b, word, kind in sorted(fields, key=lambda x: x[4]):
        assert len(word) <= b - a
        word = word.ljust(b - a)
        new = bytearray()
        for i in range(0, len(word), 2):
            pair = word[i : i + 2]
            if pair not in table:
                assert free, (pair, word)
                code, idx = free.pop(0)
                table[pair] = code
                if code[0] >= 132:
                    paint(d, LOCAL_FONTS, idx, pair)
                else:
                    paint(fonts, GLOBAL_FONTS, idx, pair)
            new += table[pair]
        assert len(new) == b - a
        target[a:b] = new
        g.count[kind] += 1
    assert len(set(table.values())) == len(table)
    print("Pairs", len(table), "free", len(free))
    for f, old, new in [
        (evt, original, d),
        (menu, menu.read_bytes(), fonts),
        (battle, battle.read_bytes(), btl),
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
