from common import *


def build():
    g = Game("CD6J")
    f = Path("CD6J/data/evtdat.bin")
    buf = bytearray(f.read_bytes())
    a = 0x1DA50 - 8
    seq = "Забытый миф|На поле звёзд|зреет посев.|Жнут его те,|кого зовут|то богами,|то самой|смертью.|Имя им|драконы.".split(
        "|"
    )
    pairs = {}

    def insert(ru, start, end):
        size = (end - start) // 2
        if len(ru) > 2 * size:
            print("over", ru, size)
            return
        ru = ru.ljust(2 * size)
        chunks = [ru[i : i + 2] for i in range(0, len(ru), 2)]
        if len(set(pairs) | set(chunks)) > 48:
            return
        buf[start:end] = b"".join(
            bytes(
                [0x83, 0x9F + (jj := pairs.setdefault(x, len(pairs))) + 8 * (jj >= 24)]
            )
            if len(pairs) < 49
            else b""
            for x in chunks
        )
        g.count["intro"] += 1

    start = buf.index(b"\x82\xbb\x82\xea\x82\xcd", 0x1DA30)
    end = start
    for text in seq:
        while buf[end] in [129, 130, 131, 132, 133]:
            end += 2
        print(hex(start), end - start, text)
        insert(text, start, end)
        while buf[end] not in [129, 130, 131, 132, 133] or (
            buf[end] in (0x84, 0x85) and buf[end + 1] == 0xFF
        ):
            if buf[end] == 14:
                end += 3
            else:
                end += 1
        start = end
    print("pairs", len(pairs))
    g.resource(f, buf)
    f = Path("CD6J/data/menufont.bin")
    data = bytearray(f.read_bytes())
    for pair, j in pairs.items():
        for o in [0x1C00, 0x5050]:
            w, h = data[o + 2 : o + 4]
            ix = 382 + j
            size = w * h // 4
            tile = np.zeros((h, w), np.uint8)
            for k, ch in enumerate(pair):
                tile[1:10, 6 * k : 6 * k + 5] = glyph(ch, 9) * 3
            if h == 12:
                tile[1:, 1:] = np.maximum(tile[1:, 1:], np.uint8(tile[:-1, :-1] > 0))
            raw = (
                (tile.reshape(-1, 4) * [1, 4, 16, 64]).sum(1).astype("uint8").tobytes()
            )
            a = o + 8 + ix * size
            data[a : a + size] = raw
    g.resource(f, data)
    g.write()


if __name__ == "__main__":
    build()
