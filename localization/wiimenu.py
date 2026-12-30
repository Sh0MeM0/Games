from tpl import *

paths.update(
    {
        "А": "0,18 7,0 11,0 18,18/4,11 14,11",
        "Е": "17,0 1,1 0,17 17,18/1,9 13,9",
        "О": "6,0 13,1 17,5 18,13 13,18 5,17 0,13 0,5 6,0",
        "Р": "1,18 0,1 10,0 17,2 17,7 12,10 1,10",
        "С": "17,2 11,0 6,0 0,5 0,12 5,17 12,18 17,16",
        "Х": "0,0 17,18/0,18 17,0",
        "1": "5,5 11,0 11,18/5,18 16,18",
        "2": "1,3 5,0 13,0 16,4 14,8 0,18 17,18",
        "3": "1,2 6,0 11,0 16,3 15,7 8,9 15,10 17,14 13,18 4,18 0,16",
        "4": "11,0 0,12 17,12/14,0 14,18",
        "5": "17,0 2,0 1,9 8,7 14,8 17,13 14,17 5,18 1,16",
        "6": "15,0 8,1 2,6 1,13 5,18 13,18 17,14 15,9 11,7 2,9",
        "7": "1,0 17,0 5,18",
        "8": "7,9 1,6 2,2 8,0 15,1 17,5 10,9 3,10 0,14 5,18 13,17 17,14 15,10 7,9",
    }
)


def caption(word, w, h):
    chunks = []
    for c in word:
        if c == " ":
            chunks.append(np.zeros((18, 7), dtype=bool))
            continue
        tile = render(c) if c.isalpha() else render(c.upper())
        px = tile[3:21, 2:22] >= 5
        chunks.extend([px, np.zeros((18, 1), dtype=bool)])
    bits = np.hstack(chunks)
    tw = min(w, round(bits.shape[1] * h / 19))
    raster = bits[
        (np.arange(h) * 18 // h)[:, None], np.arange(tw) * bits.shape[1] // tw
    ]
    return raster | np.roll(raster, 1, 1)


def rgb565(v):
    r, g, b = map(int, v)
    return (r >> 3) << 11 | (g >> 2) << 5 | (b >> 3)


def cmpr(tile):
    colors = tile.reshape(16, 3).astype(np.int32)
    values = colors.sum(1)
    c1 = rgb565(colors[values.argmax()])
    c2 = rgb565(colors[values.argmin()])
    c1, c2 = max(c1, c2), min(c1, c2)
    if c1 == c2:
        c1 = min(65535, c2 + 1)
        c2 = c1 - 1
    a, b = decode565(c1), decode565(c2)
    palette = np.array([a, b, (5 * a + 3 * b) // 8, (3 * a + 5 * b) // 8])
    ix = ((colors[:, None] - palette) ** 2).sum(2).argmin(1)
    return struct.pack(">HHI", c1, c2, int((ix << np.arange(30, -1, -2)).sum()))


def menu():
    for name, ids in [
        (
            "filesel",
            dict(
                enumerate(
                    [
                        "СТЕРЕТЬ",
                        "КОПИЯ",
                        "НАЗАД",
                        "ЗВУК",
                        "ВИБРАЦИЯ",
                        "МОНО",
                        "СТЕРЕО",
                        "ОБЪЁМ",
                        "ВКЛ",
                        "ВЫКЛ",
                    ],
                    5,
                )
            ),
        ),
        ("nameent", {0: "ХИРАГАНА", 1: "КАТАКАНА", 2: "НАЗАД", 3: "ГОТОВО"}),
        (
            "pause",
            dict(
                enumerate(
                    [
                        "ГЕРОИ",
                        "ПИКСЛЫ",
                        "ВЕЩИ",
                        "ВАЖНОЕ",
                        "ГЛАВЫ",
                        "КАРТЫ",
                        "РЕЦЕПТЫ",
                        "АТЛАС",
                    ]
                    + ["ГЛАВА " + str(i) for i in range(1, 9)]
                )
            ),
        ),
    ]:
        path = Path("win/uk", name + ".tpl")
        buf = bytearray((W / path).read_bytes())
        sheet = Image.new("RGB", (480, 48 * ((len(ids) + 1) // 2)))
        for j, (i, word) in enumerate(ids.items()):
            if name == "pause" and i == 15:
                raster = caption(word, 95, 16)
                values = np.full((32, 112), 3, np.uint8)
                y, x = np.nonzero(raster)
                x += (112 - raster.shape[1]) // 2
                y += 7
                for a in range(-1, 2):
                    for b in range(-1, 3):
                        values[y + a, x + b] = 0
                values[y, x] = 1
                for x, y, o in tplblocks(buf, i):
                    vals = values[y : y + 4, x : x + 4].astype(np.int64).ravel()
                    bits = int((vals << np.arange(30, -1, -2)).sum())
                    buf[o : o + 8] = struct.pack(">HHI", 0, 0xFFB3, bits)
                continue
            px = decode(buf, i)
            base = px.copy()
            header = struct.unpack_from(">I", buf, 12 + i * 8)[0]
            h, w, t, pos = struct.unpack_from(">2HII", buf, header)
            if name == "filesel":
                x1, x2 = {
                    5: (7, 139),
                    6: (7, 139),
                    7: (7, 139),
                    8: (5, 197),
                    9: (5, 197),
                }.get(i, (4, 129))
                y1, y2 = 5, 33
            elif name == "nameent":
                x1, x2, y1, y2 = 10, 117, 3, 28
            elif i >= 8:
                x1, x2, y1, y2 = 4, 106, 4, 26
            else:
                x1, x2, y1, y2 = 8, w - 10, 10, 29
            pool = px[y1:y2, x1:x2]
            bright = pool.max(2) - pool.min(2) > 40
            bg = Counter(map(tuple, pool[bright].tolist())).most_common(1)[0][0]
            if name == "pause" and i < 8:
                for y in range(5, 34):
                    l = int(max(7, (14 - y) * 2 + 6))
                    r = w - int(max(9, (y - 25) * 2 + 8))
                    px[y, l:r] = bg
            else:
                px[y1:y2, x1:x2] = bg
            symbols = caption(
                word,
                x2 - x1 - 7,
                18 if name == "filesel" else 17 if name == "nameent" else 15,
            )
            yy, xx = np.nonzero(symbols)
            xx += (x1 + x2 - symbols.shape[1]) // 2
            yy += (y1 + y2 - symbols.shape[0]) // 2 - 1
            px[yy + 2, xx + 2] = np.uint8(np.array(bg) * 0.27)
            px[yy, xx] = [255, 247, 165] if name == "pause" and i >= 8 else [255] * 3
            if t == 14:
                for x, y, o in tplblocks(buf, i):
                    tile = px[y : y + 4, x : x + 4]
                    if not np.array_equal(tile, base[y : y + 4, x : x + 4]):
                        buf[o : o + 8] = cmpr(tile)
            else:
                assert t == 5
                buf16 = np.frombuffer(buf, dtype=">u2", offset=pos, count=h * w)
                r, g, b = px[:h, :w].astype(np.uint16).transpose(2, 0, 1)
                pack = np.uint16(0x8000 | (r >> 3) << 10 | (g >> 3) << 5 | (b >> 3))
                diff = (base[:h, :w] != px[:h, :w]).any(2)

                def tiled(a):
                    return (
                        a.reshape(h // 4, 4, w // 4, 4)
                        .transpose(0, 2, 1, 3)
                        .reshape(-1)
                    )

                buf16[tiled(diff)] = tiled(pack)[tiled(diff)]
        (dest / path).parent.mkdir(exist_ok=True, parents=True)
        (dest / path).write_bytes(buf)


def mini():
    from effects import letters, rgb5

    path = Path("win/mini.tpl")
    data = bytearray((W / path).read_bytes())
    # UK, German, French, Spanish and Italian banners each have their own image.
    header = struct.unpack_from(">I", data, 12 + 25 * 8)[0]
    h, w, kind, pos = struct.unpack_from(">HHII", data, header)
    assert (h, w, kind, pos) == (32, 80, 5, 1061824)
    fill, outer = letters(w, h, "НОВОЕ!", 6, 23, 4, 3, 2)
    raw = np.zeros((h, w), np.uint16)
    raw[outer] = rgb5(255, 255, 255)
    raw[fill] = rgb5(209, 0, 9)
    packed = (
        raw.reshape(h // 4, 4, w // 4, 4).transpose(0, 2, 1, 3).astype(">u2").tobytes()
    )
    data[pos : pos + len(packed)] = packed
    (dest / path).write_bytes(data)


if __name__ == "__main__":
    from title_wii import title

    title(caption)
    menu()
    mini()
