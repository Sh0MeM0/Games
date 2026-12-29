from common import *

d = Path("ACOE/FILEDATA.BIN").read_bytes()
ptr = [(o * 4, n) for o, n in struct.iter_unpack("<II", d[16 : 16 + 3803 * 8])]


def data(i):
    a, n = ptr[i]
    return d[a : a + n]


ctable = {i + 0x6F: chr(i) for i in list(range(65, 91)) + list(range(97, 123))}
ctable.update(
    {
        15: " ",
        9: ".",
        3: ",",
        4: "!",
        0xE: "?",
        0xCE: "'",
        255: "\n",
        254: "|",
        253: "$",
    }
)


def decode(buf):
    return "".join(ctable.get(x, "{%02x}" % x) for x in buf)


ctable.update({10: "?", 4: ".", 9: "!", 0xCF: '"'})


def messages():
    for i in range(2051, 2082):
        z = data(i)
        if u32(z, 0) > len(z) or u32(z, 0) % 4:
            continue
        ptrs = list(struct.unpack_from("<%dI" % (u32(z, 0) // 4), z)) + [len(z)]
        for j, (a, b) in enumerate(zip(ptrs, ptrs[1:])):
            if not (a < b <= len(z) and z[b - 1] == 253):
                continue
            yield i, j, a, b - 1, decode(z[a : b - 1])


def cparts(t):
    for m in re.finditer(r"[A-Za-z ,!?.'\n\x22]+", t):
        s = clean(m[0])
        if re.search("[a-zA-Z]{2}", s):
            yield m, s
