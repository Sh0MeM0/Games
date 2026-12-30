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
            from abyss import arm, shop, enc

            origin = u32(rom, 32)
            before = Path("YVSE.arm").read_bytes()
            for a, text in (arm | shop).items():
                end = before.index(0, a)
                value = rom[origin + a : origin + end + 1]
                same(
                    value,
                    enc(text).encode("latin1").ljust(end - a + 1, b"\0"),
                    "YVSE ARM field",
                )
                same(
                    re.findall(rb"%[0-9]*[ds]", before[a:end]),
                    re.findall(rb"%[0-9]*[ds]", value),
                    "YVSE substitutions",
                )
            stats["YVSE_arm_fields"] = len(arm | shop)
            from items import items

            fields = Path("item_ru.txt").read_text().splitlines()
            same(len(fields), 190, "YVSE item and skill count")
            originals, restored = {}, {}
            used = set()
            for kind, idx, f, a, b, c, d, _, __ in items():
                key = str(f.relative_to(id))
                if key not in restored:
                    original, modified = pair(key)
                    originals[key] = original
                    restored[key] = bytearray(modified)
                offset = idx - 1 + (140 if kind == "skill" else 0)
                same(offset in used, False, "YVSE duplicate item")
                used.add(offset)
                for (start, end), word in zip(
                    ((a, b), (c, d)), fields[offset].split("|"), strict=True
                ):
                    expected = enc(word).encode("latin1").ljust(end - start, b" ")
                    same(
                        restored[key][start:end], expected, "YVSE listdata field " + key
                    )
                    restored[key][start:end] = originals[key][start:end]
            same(used, set(range(190)), "YVSE missing items or skills")
            for key, raw in restored.items():
                same(
                    bytes(raw),
                    originals[key],
                    "YVSE listdata lengths, ends and metadata",
                )
            stats["YVSE_item_skill_fields"] = 2 * len(used)
        if id == "YYBE":
            count = 0
            checked_fields = longest = 0
            packed_names = 0
            from blue import COMPACT_NAMES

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
                            if (
                                source in COMPACT_NAMES
                                and first >= 2
                                and old[first - 1] == "\x00"
                                and old[last : last + 1] == "\x00"
                            ):
                                same(
                                    len(source),
                                    ord(old[first - 2]),
                                    name + " speaker field length",
                                )
                                same(
                                    tuple(map(ord, new[first:last])),
                                    COMPACT_NAMES[source][1],
                                    name + " name cells",
                                )
                                packed_names += 1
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
            from bdhud import frames, decode_frame

            allowed = {
                1439: [0, 1, *range(6, 14)],
                2147: [12, 13, 14, 66],
                2148: [0, 1, 5, 6],
                2150: [*range(14, 33), 94],
            }
            start = 12 + 4 * u32(x, 4)
            count_frames = 0
            for index, ids in allowed.items():
                begin = start + u32(x, 12 + 4 * index)
                end = begin + u32(x, begin - 4)
                following = start + u32(x, 16 + 4 * index)
                same(0 <= following - 4 - end < 4, True, "FARC alignment")
                same(x[begin - 4 : begin], y[begin - 4 : begin], "FARC size")
                same(x[end:following], y[end:following], "FARC next size")
                orig = lz.decompress(x[begin:end])
                new = bytearray(lz.decompress(y[begin:end]))
                same(list(frames(orig)), list(frames(new)), "ACG table")
                seen = set()
                for j, p, w, h, kind in frames(orig):
                    if j not in ids:
                        continue
                    a, b = u32(orig, p + 4), u32(new, p + 4)
                    same(kind, 129, "ACG encoding")
                    same(0 < b <= a, True, "ACG allocation")
                    # Consuming the full stream must yield exactly w*h pixels.
                    decode_frame(new[p + 8 : p + 8 + b], w, h)
                    same(new[p + 8 + b : p + 8 + a], bytes(a - b), "ACG padding")
                    new[p + 4 : p + 8 + a] = orig[p + 4 : p + 8 + a]
                    seen.add(j)
                same(sorted(seen), ids, "ACG frame indices")
                same(bytes(new), orig, "ACG data outside sprites")
                count_frames += len(seen)
            from bdhud import MAP_INK, MAP_END

            same(set(MAP_INK), set(range(2064, 2096)) - {2092}, "area maps")
            for part in MAP_INK:
                begin = start + u32(x, 12 + 4 * part)
                end = begin + u32(x, begin - 4)
                following = start + u32(x, 16 + 4 * part)
                same(x[begin - 4 : begin], y[begin - 4 : begin], "map size")
                same(x[end:following], y[end:following], "next map")
                original = lz.decompress(x[begin:end])
                altered = bytearray(lz.decompress(y[begin:end]))
                same(list(frames(altered)), [(0, 12, 256, 192, 16)], "map format")
                same(len(altered), 49172, "map size")
                pixels = 0
                for row, right in enumerate(MAP_END.get(part, [65] * 11), 10):
                    for col in range(11, right):
                        offset = (
                            20
                            + 64 * (32 * (row // 8) + col // 8)
                            + 8 * (row % 8)
                            + col % 8
                        )
                        pixels += altered[offset] != original[offset]
                        altered[offset] = original[offset]
                same(pixels > 0, True, "area caption")
                same(bytes(altered), original, "map outside caption")
            stats["YYBE_area_labels"] = len(MAP_INK)
            same(packed_names, 142, "packed speaker names")
            stats["YYBE_compact_names"] = packed_names
            stats["YYBE_ui_frames"] = count_frames
            stats["YYBE_story_fields"] = checked_fields
            stats["YYBE_story_max_padded_line"] = longest
            stats["YYBE_message_offsets"] = count
            stats["YYBE_farc_entries"] = u32(x, 4)
        if id == "ACOE":
            x, y = pair("FILEDATA.BIN")
            same(x[: 16 + 3803 * 8], y[: 16 + 3803 * 8], "ACOE FILEDATA")
            pos, size = struct.unpack_from("<II", x, 16 + 3184 * 8)
            offset = pos * 4
            same(size, 32832, "ACOE terminal")
            start = offset + 48 + (256 + 16) * 32
            end = start + 48 * 32
            same(x[offset:start], y[offset:start], "ACOE terminal header")
            same(x[end : offset + size], y[end : offset + size], "ACOE terminal suffix")
            for slot in range(start, end, 32):
                same(
                    x[slot : slot + 32] != y[slot : slot + 32],
                    True,
                    "ACOE terminal tile",
                )
                same(
                    set(y[slot : slot + 32]) <= {0x11, 0x12, 0x21, 0x22},
                    True,
                    "ACOE terminal palette",
                )
            stats["ACOE_terminal_glyphs"] = 48
            lab, size = struct.unpack_from("<II", x, 16 + 3560 * 8)
            same(size, 32832, "ACOE laboratory")
            base = 4 * lab
            restored = bytearray(y[base : base + size])
            colors = set()
            for v in range(5, 13):
                for u in range(69, 133):
                    a = 48 + (v // 8 * 32 + u // 8) * 32 + v % 8 * 4 + u % 8 // 2
                    shift = 4 * (u % 2)
                    colors.add((restored[a] >> shift) & 15)
                    restored[a] ^= (restored[a] ^ x[base + a]) & (15 << shift)
            same(colors, {0, 1, 15}, "ACOE lab caption palette")
            same(restored != y[base : base + size], True, "ACOE lab caption")
            same(bytes(restored), x[base : base + size], "ACOE other lab pixels")
            stats["ACOE_lab_heading"] = 1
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

                if i == 2076:
                    allowed = bytearray(old)
                    runs = 0
                    for match in re.finditer(
                        rb"[\xb0-\xc9\xd0-\xe9\x04\x0f\xce]+", old[top:]
                    ):
                        content = match[0].strip(b"\x0f")
                        if not content:
                            continue
                        a = top + match.start() + match[0].index(content)
                        b = a + len(content)
                        same(new[a:b] != old[a:b], True, "battle effect text")
                        allowed[a:b] = new[a:b]
                        runs += 1
                    same(bytes(allowed), new, "bonus signs, values and delimiters")
                    same(runs, 75, "bonus label count")
                    stats["ACOE_bonus_fields"] = runs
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
            restored = {
                23: (416, 432),
                42: (924, 984),
                58: (2430, 2476),
                321: (1386, 1398),
                415: (626, 666),
                549: (816, 874),
                557: (2674, 2706),
            }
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
                if j // 2 in restored:
                    lo, hi = restored.pop(j // 2)
                    same(raw[lo:hi] != new[lo:hi], True, "AVCE restored")
                    ptrs = struct.unpack_from("<%dH" % ((b - a) // 2), x, a)
                    start = max(ptr for ptr in ptrs if ptr <= lo)
                    end = min(ptr for ptr in ptrs if ptr >= hi)
                    from avbuild import avenc
                    from magic_extra import scenarios, spans

                    idx = [ptr for ptr in ptrs if ptr].index(start)
                    parts = scenarios()[f"{j // 2}/{idx}"].split("|")
                    for (left, right), text in zip(
                        spans(raw[start:end]), parts, strict=True
                    ):
                        expected = avenc(text.replace("~", "\n")).ljust(
                            right - left, b"\0"
                        )
                        same(
                            new[start + left : start + right], expected, "AVCE dialogue"
                        )
                checked += 1
            same(restored, {}, "AVCE missing")
            from avbuild import avenc

            raw = Path("AVCE.arm").read_bytes()
            offset = u32(rom, 32)
            named = set()
            for row in Path("magic_names.txt").read_text().splitlines():
                p, text = row.split(" ", 1)
                p = int(p, 16)
                same(p in named, False, "AVCE repeated name slot")
                named.add(p)
                q = raw.index(b"\xff\xff", p)
                same((q - p) % 2, 0, "AVCE name alignment")
                expected = b"\xff\xff" + avenc(text).ljust(q - p, b"\x00") + b"\xff\xff"
                same(
                    rom[offset + p - 2 : offset + q + 2],
                    expected,
                    "AVCE name and ends " + hex(p),
                )
            same(len(named), 1343, "AVCE name count")
            stats["AVCE_arm_names"] = len(named)
            stats["AVCE_restored_dialogues"] = 7
            stats["AVCE_verified_blocks"] = checked
            x, y = pair("aikyo/Archive.sar.dat")
            same(
                controls(x[0x3EE7E4:0x3F1E84]),
                controls(y[0x3EE7E4:0x3F1E84]),
                "AVCE battle",
            )
        if id == "CD6J":
            from seventh import plan, MESSAGES, GLOBAL_FONTS
            from collections import Counter

            def check_tiles(old, restored, banks, cells):
                for bank in banks:
                    n, w, h = struct.unpack_from("<HBB", old, bank)
                    same((w, h) in [(12, 10), (12, 12)], True, "CD6J tile geometry")
                    size = w * h // 4
                    for _, idx in cells.values():
                        same(0 < idx < n, True, "CD6J tile offset")
                        a = bank + 8 + idx * size
                        restored[a : a + size] = old[a : a + size]

            def read_text(buf, a, n, alphabet):
                return "".join(alphabet[buf[j : j + 2]] for j in range(a, a + n, 2))

            x, y = pair("data/evtdat.bin")
            unchanged = bytearray(y)
            counts = Counter()
            for zone, shared, local, banks, segments in plan(x):
                if zone == 0:
                    common = {code: chars for chars, (code, _) in shared.items()}
                    common[b"\x81\x40"] = "  "
                    font, mod = pair("data/menufont.bin")
                    restored = bytearray(mod)
                    check_tiles(font, restored, GLOBAL_FONTS, shared)
                    same(font, bytes(restored), "CD6J common font")
                alpha = {
                    **common,
                    **{code: chars for chars, (code, _) in local.items()},
                }
                check_tiles(x, unchanged, banks, local)
                for kind, fields in segments.items():
                    for start, size, word in fields:
                        if kind == "untranslated_titles":
                            same(
                                x[start : start + size],
                                y[start : start + size],
                                "CD6J unchanged titles",
                            )
                        else:
                            same(
                                read_text(y, start, size, alpha),
                                word.ljust(size),
                                "CD6J event text",
                            )
                            unchanged[start : start + size] = x[start : start + size]
                        counts[kind] += 1
            same(x, bytes(unchanged), "CD6J commands, offsets and other text")
            same(counts["intro"], 34, "CD6J intro")
            same(counts["events"], 11257, "CD6J events")
            same(counts["quests"], 4828, "CD6J titles")
            same(counts["untranslated_titles"], 0, "CD6J missing titles")
            same(len(MESSAGES), 37, "CD6J battle count")
            same(counts["extra"], 7299, "CD6J additional fields")
            stats["CD6J_extra"] = counts["extra"]
            stats["CD6J_intro_spans"] = counts["intro"]
            stats["CD6J_event_fields"] = counts["events"]
            stats["CD6J_quest_titles"] = counts["quests"]
            stats["CD6J_known_quest_titles_kept"] = counts["untranslated_titles"]
            x, y = pair("data/btlsys2.bin")
            from seventh import battle_plan, FOES, BATTLE_BANK

            enemy, mod = pair("data/btlsys1.bin")
            fields, battle_cells = battle_plan(
                x, enemy, {v: k for k, v in common.items()}
            )
            same(len(fields), 149, "CD6J battle messages")
            restored = bytearray(mod)
            check_tiles(enemy, restored, (BATTLE_BANK,), battle_cells)
            common.update({c: w for w, (c, _) in battle_cells.items()})
            enemy_slots = {
                0xA7CC + m.start(): len(m[0])
                for m in re.finditer(rb"(?:[\x81-\x86].)+", enemy[0xA7CC:0xB4F0], re.S)
            }
            same(len(set(a for a, _, _ in FOES)), len(FOES), "CD6J duplicate name")
            for a, n, t in FOES:
                same(enemy_slots.get(a), n, "CD6J original name field")
                same(mod[a - 1], 0, "CD6J name start")
                same(mod[a + n], 0, "CD6J name end")
                same(read_text(mod, a, n, common), t.ljust(n), "CD6J enemy name")
                restored[a : a + n] = enemy[a : a + n]
            same(bytes(restored), enemy, "CD6J other enemy and skill data")
            stats["CD6J_enemy_names"] = len(FOES)
            cursor = 0
            # Reconstruct the original boundaries independently of the patch table.
            original_fields = {
                0x2438 + m.start(): len(m[0])
                for m in re.finditer(rb"(?:[\x81-\x86].)+", x[0x2438:0x3F20], re.S)
            }
            for offset, size, word in fields:
                same(cursor <= offset, True, "CD6J overlapping battle text")
                same(original_fields.get(offset), size, "CD6J original battle field")
                same(x[cursor:offset], y[cursor:offset], "CD6J battle commands")
                cursor = offset + size
                same(
                    read_text(y, offset, size, common),
                    word.ljust(size),
                    "CD6J battle text",
                )
            same(x[cursor:], y[cursor:], "CD6J battle end")
            stats["CD6J_battle_fields"] = len(fields)
            # Check every pixel outside the 24 menu labels and 7 class names.
            x, y = pair("data/menudat.bin")
            restored = bytearray(y)
            labels = 0
            for tex in (0x85E0, 0x144F0, 0x2C240, 0x37F40, 0xE820):
                jobs = tex == 0xE820
                width = 256 if jobs else 128
                first = 203 if jobs else 80
                last = 248 if jobs else 128
                for i in range(7 if jobs else 6):
                    row = 72 + i * 8 if jobs else 2 + i * 15
                    changed = False
                    colors = set()
                    for j in range(8 if jobs else 12):
                        a = tex + 520 + (width * (row + j) + first) // 2
                        b = tex + 520 + (width * (row + j) + last) // 2
                        if first % 2:
                            same(x[a] & 15, y[a] & 15, "CD6J left edge")
                        if not jobs:
                            colors.update(c & 15 for c in y[a:b])
                            colors.update(c >> 4 for c in y[a:b])
                        changed |= x[a:b] != y[a:b]
                        restored[a:b] = x[a:b]
                    if not jobs:
                        # Color 15 is the frame. It vanishes on unselected entries.
                        same(colors, {1, 14}, "CD6J menu text in both palettes")
                    same(changed, True, "CD6J menu label")
                    labels += 1
            from dragon_labels import labels as texture_labels, text_bitmap

            def check_labels(file, original, mod):
                count = 0
                for name, pos, x0, y0, w, h, ink, bg, text in texture_labels():
                    if name != file:
                        continue
                    width = 1 << original[pos + 1]
                    bitmap = text_bitmap(text, h)
                    start = (w - bitmap.shape[1]) // 2
                    for y1 in range(h):
                        for x1 in range(w):
                            pixel = (y0 + y1) * width + x0 + x1
                            off = pos + 520 + pixel // 2
                            shift = (pixel % 2) * 4
                            is_letter = (
                                0 <= x1 - start < bitmap.shape[1]
                                and bitmap[y1, x1 - start]
                            )
                            same(
                                (mod[off] >> shift) & 15, ink if is_letter else bg, text
                            )
                            selected = 15 << shift
                            mod[off] = (mod[off] & ~selected) | (
                                original[off] & selected
                            )
                    count += 1
                same(
                    original, bytes(mod), "CD6J " + file + " other pixels and metadata"
                )
                return count

            # These full title textures contain only text on a clear background.
            # Check all pixels, including gaps outside the label rectangles.
            regions = (0x3E350, 0x433B0, 0x48100, 0x4BB50, 0x4F900, 0x535F0, 0x57610)
            for pos in regions:
                start = pos + 520
                size = int.from_bytes(x[pos + 6 : pos + 8], "little") * 16
                pixels = y[start : start + size]
                colors = {c & 15 for c in pixels} | {c >> 4 for c in pixels}
                same(colors, {0, 15}, f"CD6J regional title {pos:x}")
            stats["CD6J_region_textures"] = len(regions)
            stats["CD6J_extra_menu"] = check_labels("menudat", x, restored)
            x, y = pair("data/titledata.bin")
            stats["CD6J_title"] = check_labels("titledata", x, bytearray(y))
            stats["CD6J_menu_labels"] = labels
            from dragon_hud import BATTLE, MAP_BASE, MAPS, RING_BASE, RING
            x, y = pair("data/btldata.bvb")
            hud = bytearray(y)

            def pixel_at(off, shift, color):
                same((hud[off] >> shift) & 15, color, "CD6J HUD pixel")
                mask = 15 << shift
                hud[off] = (hud[off] & ~mask) | (x[off] & mask)

            for i, text in enumerate(RING):
                glyph = text_bitmap(text, 5)
                left = (33 - glyph.shape[1]) // 2
                dots = {(r + 1, col + left) for r, col in zip(*glyph.nonzero())}
                border = {(y + dy, x0 + dx) for y, x0 in dots
                          for dx in (-1, 0, 1) for dy in (-1, 0, 1)}
                for r in range(8):
                    start = RING_BASE + (i * 8 + r) * 64
                    for col in range(32):
                        value = 14 if (r, col) in dots else 12 if (r, col) in border else 0
                        pixel_at(start + col // 2, 4 * (col % 2), value)
            stats["CD6J_battle_ring"] = len(RING)
            for start, pitch, first, w, h, ink, bg, text in BATTLE:
                glyphs = text_bitmap(text, h)
                dx = (w - glyphs.shape[1]) // 2
                for row in range(h):
                    for col in range(w):
                        idx = first + col
                        lit = 0 <= col - dx < glyphs.shape[1] and glyphs[row, col - dx]
                        pixel_at(start + pitch * row + idx // 2, 4 * (idx & 1), ink if lit else bg)
            same(bytes(hud), x, "CD6J battle archive outside labels")
            stats["CD6J_battle_hud"] = len(BATTLE)
            x, y = pair("data/submapobj.bin")
            hud = bytearray(y)
            for i, word in enumerate(MAPS):
                for left, label in ((2, "КАРТА"), (9, word)):
                    for row in range(41 if i == 3 and left == 9 else 29):
                        letter, ry = divmod(row, 6)
                        shape = text_bitmap(label[letter] if letter < len(label) else " ", 5)
                        dx = (5 - shape.shape[1]) // 2
                        for col in range(5):
                            lit = ry < 5 and 0 <= col - dx < shape.shape[1] and shape[ry, col - dx]
                            px, py = left + col, row + 4
                            tile = 2 * (py // 8) + px // 8
                            off = MAP_BASE + i * 384 + 32 * tile + 4 * (py % 8) + (px % 8) // 2
                            pixel_at(off, 4 * (px & 1), 15 if lit else 0)
            same(bytes(hud), x, "CD6J map outside labels")
            stats["CD6J_map_labels"] = len(MAPS) * 2
    n = 0
    from fonts import bfn

    font = Path("out/Wii/files/font/papermarioset_EU.bfn").read_bytes()
    widths = {c: font[77 + 2 * i] for c, i in bfn(font)[0].items()}
    all_changed_pages = 0
    reviewed_pages = 0
    underchomp = 0
    menus = options = 0
    positions = {}
    for line in Path("paper_review.txt").read_text().splitlines():
        key, pos = line.split(" ", 1)[0].rsplit("/", 1)
        positions.setdefault(key.replace("%20", " "), set()).add(int(pos))
    for p in sorted(Path("out/Wii/files/msg/UK").glob("*.txt")):
        a = Path("R8PP/files/msg/UK", p.name).read_bytes().split(b"\0")
        b = p.read_bytes().split(b"\0")
        same(len(a), len(b), p.name)
        for i in range(1, len(a), 2):
            prefix = p.stem + "/" + a[i - 1].decode("latin1")
            if prefix == "global/msg_window_item_cancel" and b"PAD_2 " in a[i]:
                prefix += "@2"
            if re.search(rb"<(?:adv_)?select ", a[i]):
                def choices(msg):
                    plain = re.sub(rb"<[^>]*>", b"", msg)
                    return [line for line in plain.splitlines() if line.strip()]

                old_choices, new_choices = choices(a[i]), choices(b[i])
                same(len(new_choices), len(old_choices), prefix + " option count")
                for old_choice, new_choice in zip(old_choices, new_choices):
                    same(re.findall(rb"%[ds]|[0-9]+", old_choice),
                         re.findall(rb"%[ds]|[0-9]+", new_choice), prefix + " option values")
                    if re.search(rb"[A-Za-z]{2}", old_choice):
                        same(new_choice != old_choice, True, prefix + " English choice")
                menus += 1
                options += len(new_choices)
            if a[i] != b[i]:
                same(len(a[i]), len(b[i]), prefix + " budget")
                expected = a[i]
                if prefix in ("global/card_get", "global/item_get"):
                    from wiibuild import we
                    is_card = prefix == "global/card_get"
                    tail = b" card!" if is_card else b"!"
                    field = b"<col c00000ff><ITEM></col>"
                    same(a[i], b"You got <AN>" + field + tail, prefix + " source")
                    translated = we("Новая карта " if is_card else "Вы получили ")
                    same(len(translated), 12, prefix + " prefix")
                    expected = translated + field + b" " * len(tail)
                    same(b[i], expected, prefix + " substitution")
                    stats["R8PP01_english_articles_replaced"] = stats.get("R8PP01_english_articles_replaced", 0) + 1
                same(
                    [(m.start(), m[0]) for m in re.finditer(rb"<[^>]*>", expected)],
                    [(m.start(), m[0]) for m in re.finditer(rb"<[^>]*>", b[i])],
                    prefix + " tags",
                )
                all_changed_pages += check_dialogue(widths, a[i], b[i], prefix)[0]
            if prefix.startswith("stg7/stg7_2_133_2_"):
                for m in re.finditer(rb"[^<>]+|<[^>]*>", a[i]):
                    if m[0].startswith(b"<") or not re.search(rb"[A-Za-z]", m[0]):
                        continue
                    part = b[i][m.start() : m.end()]
                    same(part != m[0], True, prefix + " untranslated")
                    same(
                        [t for _, t in slots(m[0])],
                        [t for _, t in slots(part)],
                        prefix + " placeholder order",
                    )
                    underchomp += 1
            if prefix not in positions:
                continue
            base = 0
            for old, new in zip(a[i].split(b"<k>"), b[i].split(b"<k>"), strict=True):
                if old != new and any(
                    base <= pos < base + len(old) for pos in positions[prefix]
                ):
                    same(len(old), len(new), "Wii page boundary")
                    same(
                        check_dialogue(widths, old, new, prefix)[0],
                        1,
                        "Wii reviewed page",
                    )
                    reviewed_pages += 1
                base += len(old) + 3
        labels = []
        if p.stem in ("stg1", "stg3", "stg4", "stg6"):
            labels.append((p.stem, b""))
        if p.stem == "stg1":
            labels.append(("prologue", b"pro_"))
        if p.stem == "machi":
            labels.append(("mac_0", b"mac_0_"))
        for label, scope in labels:
            checked = unchanged = 0
            for i in range(1, len(a), 2):
                k = a[i - 1]
                if not k or not k.startswith(scope):
                    continue
                x, y = check_dialogue(widths, a[i], b[i], k.decode("latin1"))
                checked += x
                unchanged += y
            stats[f"R8PP01_{label}_checked_pages"] = checked
            stats[f"R8PP01_{label}_unchanged_text_pages"] = unchanged
        for before, after in zip(a, b):
            same([v for _, v in slots(before)], [v for _, v in slots(after)], p.name)
            n += len(slots(before))
    stats["R8PP01_all_changed_pages"] = all_changed_pages
    same(underchomp, 175, "Underchomp battle")
    stats["R8PP01_underchomp_fields"] = underchomp
    same(reviewed_pages >= 3822, True, "Wii review pages")
    stats["R8PP01_review_pages"] = reviewed_pages
    stats["R8PP01_menus"] = menus
    stats["R8PP01_options"] = options
    same(stats["R8PP01_stg1_unchanged_text_pages"], 0, "stg1 English")
    same(stats["R8PP01_stg3_unchanged_text_pages"], 0, "stg3 English")
    same(stats["R8PP01_stg4_unchanged_text_pages"], 0, "stg4 English")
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
    from paper_hud import COUNTERS

    for part, offsets in [
        ("wicon.tpl", list(COUNTERS)),
        ("win/mini.tpl", [25]),
        ("win/uk/nameent.tpl", [0, 1, 2, 3]),
    ]:
        src = Path("R8PP/files", part).read_bytes()
        new = bytearray(Path("out/Wii/files", part).read_bytes())
        for i in offsets:
            header = struct.unpack_from(">I", src, 12 + i * 8)[0]
            h, w, fmt, pos = struct.unpack_from(">HHII", src, header)
            size = w * h * 2 if fmt == 5 else w * h // 2
            same(new[pos : pos + size] != src[pos : pos + size], True, part)
            new[pos : pos + size] = src[pos : pos + size]
        same(src, bytes(new), part + " unrelated pixels")
    stats["R8PP01_hud_planes"] = len(COUNTERS)
    stats["R8PP01_mini_and_name_planes"] = 5
    stats["R8PP01_effect_planes"] = planes
    stats["R8PP01_placeholders"] = n
    print(json.dumps(stats))
    Path("../Games/audit/structure.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    check()
