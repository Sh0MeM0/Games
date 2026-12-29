import re, struct, json
from pathlib import Path


def clean(t):
    return " ".join(t.replace("\ufff0", " ").replace("’", "'").split())


def abyss():
    for f in sorted(Path("YVSE/text").glob("*.txt")):
        d = f.read_bytes()
        ms = list(re.finditer(rb"(?m)^([\d, \t]+,[^\r\n]*\r\n)([^<>]*?)\x81n", d))
        if not len(ms) == d.count(b"\x81n"):
            print(f, len(ms), d.count(b"\x81n"))
        for j, m in enumerate(ms):
            yield f, j, m, clean(m[2].decode("cp932"))


def bmsgs():
    for f in sorted(Path("YYBE").rglob("*.bmsg")):
        if f.stem in ("debug", "name_font"):
            continue
        d = f.read_bytes()
        n = struct.unpack_from("<I", d, 4)[0]
        start = n * 4 + 8
        offs = [o + start for o in struct.unpack_from("<%dI" % n, d, 8)] + [len(d)]
        assert sorted(offs) == offs
        for i, (a, b) in enumerate(zip(offs, offs[1:])):
            text = d[a:b].decode("utf-16le")
            yield f, i, a, b, text


def parts(t):
    for m in re.finditer(r"[ -~’‘“”é…–—♪\ufff0]+", t):
        s = clean(m[0])
        if re.search("[a-zA-Z]{2}", s):
            yield m, s
