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
            n = 0
            for name in files:
                if not name.startswith("text/") or not name.endswith(".txt"):
                    continue
                x, y = pair(name)

                def ends(d):
                    return [m.start() for m in re.finditer(b"\x81n", d)]

                same(ends(x), ends(y), name)
                n += len(ends(x))
            stats["YVSE_end_markers"] = n
        if id == "YYBE":
            count = 0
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
                for pos in range(start, len(x), 2):
                    a, b = (
                        struct.unpack_from("<H", x, pos)[0],
                        struct.unpack_from("<H", y, pos)[0],
                    )
                    if max(a, b) >= 0xFFF1:
                        same(a, b, name)
            x, y = pair("data/aikyo/aikyo_files.farc")
            same(x[: 12 + u32(x, 4) * 4], y[: 12 + u32(x, 4) * 4], "FARC")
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
    n = 0
    for p in Path("out/Wii/files/msg/UK").glob("*.txt"):
        a = Path("R8PP/files/msg/UK", p.name).read_bytes().split(b"\0")
        b = p.read_bytes().split(b"\0")
        same(len(a), len(b), p.name)
        for before, after in zip(a, b):
            same([v for _, v in slots(before)], [v for _, v in slots(after)], p.name)
            n += len(slots(before))
    stats["R8PP01_placeholders"] = n
    print(json.dumps(stats))
    Path("../Games/audit/structure.json").write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    check()
