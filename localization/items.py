from common import *


def items():
    for kind in ["item", "skill"]:
        for f in sorted(
            Path("YVSE/listdata").glob(kind + "*.dat"),
            key=lambda f: int(f.stem.split("_")[1]),
        ):
            z = f.read_bytes()
            p = 0
            while p < len(z):
                i, n = struct.unpack_from("<HI", z, p)
                a = p + 7
                b = a + z[a - 1] - 1
                c = b + 2
                d = c + z[c - 1] - 1
                assert z[b] == z[d] == 10 and d < p + 6 + n <= len(z)
                if i:
                    yield (
                        kind,
                        i,
                        f,
                        a,
                        b,
                        c,
                        d,
                        z[a:b].decode("cp932"),
                        z[c:d].decode("cp932"),
                    )
                p += 6 + n


if __name__ == "__main__":
    for k, i, f, a, b, c, d, en, descr in items():
        print(str(i), en, descr)


def apply_items(g):
    lines = Path("item_ru.txt").read_text().splitlines()
    assert len(lines) == 190
    # The lower panel ends before the trash button. Leave a margin for the last glyph.
    font = Font(Path("YVSE/font/SH_LC_8.NFTR"))
    font.d = modfont(font.f)
    for name_and_desc in lines:
        name, desc = name_and_desc.split("|")
        width = sum(font.get(ord(ch))[1][2] for ch in enc(desc))
        if width > 212:
            raise ValueError(f"{name} — описание шириной {width} пикселей")
    files = {}
    for k, i, f, a, b, c, d, en, de in items():
        first, second = lines[i - 1 + (140 if k == "skill" else 0)].split("|")
        if f not in files:
            files[f] = bytearray(f.read_bytes())
        for l, r, x in [(a, b, first), (c, d, second)]:
            if len(x) > r - l:
                print("over", k, i, r - l, x)
                continue
            files[f][l:r] = enc(x).encode("latin1").ljust(r - l)
            g.count[k] += 1
    for f, raw in files.items():
        g.resource(f, raw)
