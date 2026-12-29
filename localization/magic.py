from common import *
import ndspy.lz10 as lz

avtable = dict(enumerate(" ABCDEFGHIJKLMNOPQRSTUVWXYZ"))
avtable.update(dict(enumerate("abcdefghijklmnopqrstuvwxyz", 31)))
avtable.update({76: ".", 77: ",", 80: "'", 217: "!", 216: "?", 0xFF01: "\n"})


def avdecode(buf):
    return "".join(avtable.get(c, "{%x}" % c) for (c,) in struct.iter_unpack("<H", buf))


def blocks():
    f = Path("AVCE/hiraishi/evt_mes.dat")
    d = f.read_bytes()
    n = u32(d, 0)
    offs = list(struct.unpack_from("<%dI" % n, d, 4)) + [len(d)]
    for i in range(0, n, 2):
        a, b = offs[i : i + 2]
        if not a or not b:
            continue
        stop = next(v for v in offs[i + 2 :] if v)
        raw = d[b:stop] if not i else lz.decompress(d[b:stop])
        sz = 4 if i == 0 else 2
        ptrs = [int.from_bytes(d[k : k + sz], "little") for k in range(a, b, sz)]
        ptrs = [o for o in ptrs if o]
        if sorted(ptrs) != ptrs or ptrs[-1] > len(raw):
            print("bad", i)
            continue
        yield i // 2, a, b, stop, raw, ptrs


def avparts(s):
    for m in re.finditer(r"[A-Za-z ,!?.'\n]+", s):
        s = clean(m[0])
        if re.search("[a-zA-Z]{2}", s):
            yield m, s
