"""Independent checks on the final images created in the rebuild directory."""

from pathlib import Path
import json, re, struct
import ndspy.lz10 as lz


def same(a, b, label):
    if a != b:
        raise ValueError("Нарушена структура " + label)


def u32(d, p):
    return struct.unpack_from("<I", d, p)[0]


def slots(d):
    return [(m.start(), m.group()) for m in re.finditer(rb"%[ds]", d)]


def controls(d):
    return [(i, x) for i, (x,) in enumerate(struct.iter_unpack("<H", d)) if x >= 0xFF02]


def check_dialogue(font, before, after, key):
    # The visible text on both sides of an inline wait shares one line.
    # Measure after padding and only strip spaces at the right edge.
    def rows(page):
        plain = re.sub(rb"<[^>]*>", b"", page)
        return [s.rstrip() for s in plain.split(b"\n") if s.strip()]

    old = before.split(b"<k>")
    new = after.split(b"<k>")
    same(len(old), len(new), key)
    checked = 0
    untouched = 0
    for a, b in zip(old, new):
        if a == b:
            if re.search(rb"[A-Za-z]", b" ".join(rows(a))):
                untouched += 1
            continue
        lines = rows(b)
        if len(lines) > len(rows(a)):
            raise ValueError("Лишняя строка " + key)
        for line in lines:
            if sum(font.get(c, 18) for c in line) > 350:
                raise ValueError("Широкая строка " + key)
        checked += 1
    return checked, untouched


def check():
    stats = {}
    for id in ["YVSE", "YYBE", "ACOE", "AVCE", "CD6J"]:
        rom = Path("out", id + ".nds").read_bytes()
        files = json.loads(Path(id + ".json").read_text())

        def pair(name):
            old = Path(id, name).read_bytes()
            a, b, _ = files[name]
            new = rom[a:b]
            same(len(old), len(new), name)
            return old, new

        if id == "YVSE":
            n = fields = 0
            for name in files:
                if not name.startswith("text/") or not name.endswith(".txt"):
                    continue
                x, y = pair(name)

                def ends(d):
                    return [m.start() for m in re.finditer(b"\x81n", d)]

                same(ends(x), ends(y), name)
                n += len(ends(x))
                cursor = 0
                for m in re.finditer(rb"(?m)^[\d, \t]+,[^\r\n]*\r\n([^<>]*?)\x81n", x):
                    a, b = m.span(1)
                    same(x[cursor:a], y[cursor:a], name + " header")
                    if x[a:b].strip():
                        if re.search(rb"[A-Za-z]", x[a:b]):
                            same(x[a:b] != y[a:b], True, name + " untranslated")
                        fields += 1
                    else:
                        same(x[a:b], y[a:b], name + " empty")
                    cursor = b
                same(x[cursor:], y[cursor:], name + " tail")
            same(fields, 1365, "From the Abyss")
            stats["YVSE_script_fields"] = fields
            stats["YVSE_end_markers"] = n
        if id == "YYBE":
            count = 0
            checked_fields = longest = 0
            for name in files:
                if not name.endswith(".bmsg"):
                    continue
                x, y = pair(name)
                if x == y:
                    continue
                n = u32(x, 4)
                start = 8 + 4 * n
                same(x[:start], y[:start], name)
                count += n
                if Path(name).stem.startswith("mes_") or Path(name).stem == "Tutorial":
                    from corpus import parts

                    ends = [start + u32(x, 8 + 4 * k) for k in range(n)] + [len(x)]
                    for a, b in zip(ends, ends[1:]):
                        old, new = (z[a:b].decode("utf-16le") for z in (x, y))
                        cursor = 0
                        for match, source in parts(old):
                            first, last = match.span()
                            same(old[cursor:first], new[cursor:first], name + " tokens")
                            cursor = last
                            if match[0] == new[first:last]:
                                continue
                            lines = new[first:last].split("\ufff0")
                            longest = max(longest, max(map(len, lines)))
                            same(
                                len(lines) <= 3 and longest <= 39,
                                True,
                                name + " padding",
                            )
                            same(
                                max(len(row.rstrip()) for row in lines) <= 31,
                                True,
                                name + " text",
                            )
                            checked_fields += 1
                        same(old[cursor:], new[cursor:], name + " end")
                if Path(name).stem == "SkillMsg":
                    translated = 0
                    for j in range(900):
                        a, b = (start + u32(x, 8 + k * 4) for k in (j, j + 1))
                        if j in (506, 557, 566, 567, 571, 899):
                            same(x[a:b], y[a:b], name + " reserved")
                            continue
                        label = y[a:b].decode("utf-16le")
                        same(label.endswith("\0"), True, name + " termination")
                        same("\0" in label.rstrip("\0"), False, name + " internal zero")
                        same(x[a:b] != y[a:b], True, name + " name")
                        translated += 1
                    same(translated, 894, "SkillMsg")
                    stats["YYBE_skill_names"] = translated
                for pos in range(start, len(x), 2):
                    a, b = (
                        struct.unpack_from("<H", x, pos)[0],
                        struct.unpack_from("<H", y, pos)[0],
                    )
                    if max(a, b) >= 0xFFF1:
                        same(a, b, name)
            same(stats.get("YYBE_skill_names"), 894, "YYBE skill table")
            x, y = pair("data/aikyo/aikyo_files.farc")
            same(x[: 12 + u32(x, 4) * 4], y[: 12 + u32(x, 4) * 4], "FARC")
            stats["YYBE_story_fields"] = checked_fields
            stats["YYBE_story_max_padded_line"] = longest
            stats["YYBE_message_offsets"] = count
            stats["YYBE_farc_entries"] = u32(x, 4)
        if id == "ACOE":
            x, y = pair("FILEDATA.BIN")
            same(x[: 16 + 3803 * 8], y[: 16 + 3803 * 8], "ACOE FILEDATA")
            n = 0
            for i in range(2051, 2082):
                start, size = struct.unpack_from("<II", x, 16 + i * 8)
                a = start * 4
                old, new = x[a : a + size], y[a : a + size]
                if old == new:
                    continue
                top = u32(old, 0)
                same(old[:top], new[:top], str(i))
                n += top // 4

                def commands(d):
                    return [(j, v) for j, v in enumerate(d[top:]) if 0xF0 <= v <= 0xFE]

                same(commands(old), commands(new), str(i))

                if i == 2070:
                    # Explicit offsets relative to the beginning of each staff roll card.
                    titles = [
                        [(0, 8)],
                        [(0, 12), (13, 20)],
                        [(0, 26), (43, 13)],
                        [(0, 15), (34, 17), (52, 10)],
                        [(0, 24)],
                        [(0, 20), (39, 19), (59, 25)],
                        [(0, 16), (17, 16)],
                        [(0, 18), (35, 16)],
                        [(0, 11), (38, 10)],
                        [(0, 5)],
                        [(0, 21)],
                        [(0, 18)],
                        [(0, 8)],
                        [
                            (139, 14),
                            (223, 25),
                            (434, 16),
                            (646, 7),
                            (670, 14),
                            (830, 18),
                            (860, 18),
                            (896, 16),
                            (914, 20),
                            (949, 12),
                            (975, 19),
                            (1012, 19),
                            (1033, 10),
                            (1057, 19),
                            (1090, 8),
                            (1126, 10),
                            (1221, 22),
                        ],
                    ]
                    cursor = u32(old, 21 * 4)
                    for j, card in enumerate(titles, 21):
                        for pos, length in card:
                            a = u32(old, j * 4) + pos
                            b = a + length
                            same(old[cursor:a], new[cursor:a], "ACOE names")
                            same(old[a:b] != new[a:b], True, "ACOE heading")
                            same(255 in new[a:b], False, "ACOE newline")
                            cursor = b
                    stop = u32(old, 35 * 4)
                    same(old[cursor:stop], new[cursor:stop], "ACOE credits end")
                    stats["ACOE_credit_titles"] = sum(map(len, titles))
            same(stats.get("ACOE_credit_titles"), 39, "ACOE credits")
            stats["ACOE_message_offsets"] = n
        if id == "AVCE":
            x, y = pair("hiraishi/evt_mes.dat")
            n = u32(x, 0)
            same(x[: 4 + 4 * n], y[: 4 + 4 * n], "evt_mes")
            offsets = list(struct.unpack_from("<%dI" % n, x, 4)) + [len(x)]
            checked = 0
            for j in range(0, n, 2):
                a, b = offsets[j : j + 2]
                if not a or not b:
                    continue
                c = next(v for v in offsets[j + 2 :] if v)
                same(x[a:b], y[a:b], "evt_mes offsets")
                if x[b:c] == y[b:c]:
                    continue
                raw, new = (lz.decompress(d[b:c]) if j else d[b:c] for d in (x, y))
                same(len(raw), len(new), "evt_mes size")
                same(controls(raw), controls(new), "evt_mes commands")
                checked += 1
            stats["AVCE_verified_blocks"] = checked
            x, y = pair("aikyo/Archive.sar.dat")
            same(
                controls(x[0x3EE7E4:0x3F1E84]),
                controls(y[0x3EE7E4:0x3F1E84]),
                "AVCE battle",
            )
        if id == "CD6J":
            x, y = pair("data/evtdat.bin")
            a, b = 0x1DA46, 0x1DD8E
            slots_checked = 0
            cursor = a
            for m in re.finditer(rb"(?:[\x81-\x85].){3,}", x[a:b], re.S):
                s, e = a + m.start(), a + m.end()
                same(x[cursor:s], y[cursor:s], "CD6J event")
                same(len(x[s:e]), len(y[s:e]), "CD6J size")
                cursor = e
                slots_checked += 1
            same(x[cursor:b], y[cursor:b], "CD6J end")
            same(slots_checked, 34, "CD6J count")
            stats["CD6J_intro_spans"] = slots_checked
            x, y = pair("data/btlsys2.bin")
            battle = [
                (0x261C, 8),
                (0x2721, 12),
                (0x2793, 20),
                (0x27AB, 2),
                (0x27B1, 20),
                (0x27E0, 20),
                (0x2805, 20),
                (0x281A, 28),
            ]
            cursor = 0
            for offset, size in battle:
                same(x[cursor:offset], y[cursor:offset], "CD6J battle commands")
                cursor = offset + size
                same(x[offset:cursor] != y[offset:cursor], True, "CD6J battle text")
                same(set(y[offset:cursor:2]) <= {0x81, 0x83}, True, "CD6J font")
            same(x[cursor:], y[cursor:], "CD6J battle end")
            stats["CD6J_battle_fields"] = len(battle)
    n = 0
    from fonts import bfn

    font = Path("out/Wii/files/font/papermarioset_EU.bfn").read_bytes()
    widths = {c: font[77 + 2 * i] for c, i in bfn(font)[0].items()}
    for p in sorted(Path("out/Wii/files/msg/UK").glob("*.txt")):
        a = Path("R8PP/files/msg/UK", p.name).read_bytes().split(b"\0")
        b = p.read_bytes().split(b"\0")
        same(len(a), len(b), p.name)
        if p.stem in ("stg1", "stg6", "machi"):
            checked = unchanged = 0
            for i in range(1, len(a), 2):
                k = a[i - 1]
                if (
                    not k
                    or p.stem == "machi"
                    and not k.startswith(b"mac_0_")
                    or p.stem == "stg1"
                    and not k.startswith(b"pro_")
                ):
                    continue
                x, y = check_dialogue(widths, a[i], b[i], k.decode("latin1"))
                checked += x
                unchanged += y
            label = (
                "prologue"
                if p.stem == "stg1"
                else "mac_0"
                if p.stem == "machi"
                else "stg6"
            )
            stats[f"R8PP01_{label}_checked_pages"] = checked
            stats[f"R8PP01_{label}_unchanged_text_pages"] = unchanged
        for before, after in zip(a, b):
            same([v for _, v in slots(before)], [v for _, v in slots(after)], p.name)
            n += len(slots(before))
    same(stats["R8PP01_stg6_checked_pages"], 1482, "stg6 windows")
    same(stats["R8PP01_stg6_unchanged_text_pages"], 0, "stg6 English")
    # Compare every byte outside the 9 intended pixel planes, including all
    # palette, offset, animation and numeric glyph data.
    planes = 0
    for name, ids in {
        "levelup": [0, 2],
        "samurai": [0, 2],
        "pure_heart_get": [0, 1],
        "stage_start": [1],
        "stage_clear": [0, 1],
    }.items():
        rel = Path("eff/uk", "effdata_sub_" + name + ".tpl")
        original = (Path("R8PP/files") / rel).read_bytes()
        final = bytearray((Path("out/Wii/files") / rel).read_bytes())
        for i in ids:
            off = struct.unpack_from(">I", original, 12 + 8 * i)[0]
            h, w, k, pos = struct.unpack_from(">HHII", original, off)
            t = 4 if k == 5 else 8
            end = pos + ((h + 3) // 4) * ((w + t - 1) // t) * 32
            same(original[pos:end] != final[pos:end], True, name)
            final[pos:end] = original[pos:end]
            planes += 1
        same(original, bytes(final), name + " TPL")
    stats["R8PP01_effect_planes"] = planes
    stats["R8PP01_placeholders"] = n
    print(json.dumps(stats))
    Path("../Games/audit/structure.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    check()
