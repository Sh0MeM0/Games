from pathlib import Path
import struct, ndspy.fnt, ndspy.codeCompression, json
from hashlib import sha256

for f in sorted(Path("games").glob("*.nds")):
    d = f.read_bytes()
    code = d[12:16].decode()
    print(code, d[:20], d[30])
    off, _, _, size = struct.unpack_from("<4I", d, 32)
    Path(code + ".arm").write_bytes(
        ndspy.codeCompression.decompress(d[off : off + size])
    )
    fnt, fs, fat, sz = struct.unpack_from("<4I", d, 64)
    ft = ndspy.fnt.load(d[fnt : fnt + fs])
    items = {}
    for i, (a, b) in enumerate(struct.iter_unpack("<II", d[fat : fat + sz])):
        n = ft.filenameOf(i) or "@%d" % i
        items[n] = [a, b, d[a : min(a + 8, b)].hex()]
        assert b <= len(d) and b >= a and ".." not in n and not n.startswith("/")
        path = Path(code, n)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(d[a:b])
    Path(code + ".json").write_text(json.dumps(items, ensure_ascii=False, indent=1))
