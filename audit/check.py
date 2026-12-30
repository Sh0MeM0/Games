"""Проверка альфы 0.11. Запускать в Linux x86-64 с Python 3.10+."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile
import xml.etree.ElementTree as ET

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent
ASSETS = PROJECT / "installer" / "assets"
BINARY = PROJECT / "NDS-Wii-RU-linux-x64"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def run(paths, success=True):
    r = subprocess.run([BINARY, *paths], capture_output=True, timeout=180)
    require(r.returncode == (0 if success else 1), r.stderr.decode(errors="replace"))


def compare_nds(src, dst, game, ranges):
    orig, new = src.read_bytes(), dst.read_bytes()
    require(sha(new) == game["Output"], "SHA-256 результата")
    require(len(orig) == len(new) and orig[:512] == new[:512], "размер или заголовок")
    require(new[12:16].decode() == game["ID"], "код игры")
    fnt, nf, fat, na = struct.unpack_from("<4I", orig, 64)
    require(nf and na and na % 8 == 0, "структура таблиц")
    for start, n in [(fnt, nf), (fat, na)]:
        require(start+n <= len(orig) and orig[start:start+n] == new[start:start+n], "FNT / FAT")
    last = changed = 0
    a, b = memoryview(orig), memoryview(new)
    for begin, end in ranges:
        require(last <= begin < end <= len(orig), "порядок диапазонов")
        require(a[last:begin] == b[last:begin], f"изменение между {last} и {begin}")
        changed += sum(x != y for x, y in zip(a[begin:end], b[begin:end]))
        last = end
    require(a[last:] == b[last:] and changed, "изменён хвост или не внесены правки")
    return dict(bytes=len(new), changed_bytes=changed, header_fnt_fat_equal=True,
                fat_entries=na//8, outside_ranges_equal=True, ranges=len(ranges))


def check_wii(path, game, origdir):
    mod = path.parent / "SPM-RU-0.11"
    desc = json.loads((mod / "SPM-RU.json").read_bytes())
    require((mod / desc["base-file"]).resolve() == path, "путь до оригинала")
    patch = desc["riivolution"]["patches"][0]
    require(patch["xml"] == "R8PP.xml" and patch["options"][0]["choice"] == 1, "настройки XML")
    xml = (mod / "R8PP.xml").read_bytes()
    blob = (mod / "ru.bin").read_bytes()
    require(sha(xml + blob) == game["Output"], "SHA-256 Wii")
    tree = ET.fromstring(xml)
    require(tree.find("id").get("game") == "R8PP", "регион Wii")
    data = {x["path"]: x for x in json.loads((HERE / "wii.json").read_bytes())}
    seen = {key: [] for key in data}
    cursor = 0
    for node in tree.findall("patch/file"):
        name = node.get("disc").removeprefix("/")
        a, b, n = [int(node.get(p)) for p in ("offset", "fileoffset", "length")]
        require(node.get("resize") == "false" and node.get("external") == "/ru.bin", name)
        require(n > 0 and a >= 0 and a+n <= data[name]["bytes"] and a % 4 == 0, name)
        require(b == cursor and b+n <= len(blob), "границы ru.bin")
        require(not seen[name] or seen[name][-1][1] <= a, "пересечение правок Wii")
        seen[name].append((a, a+n, blob[b:b+n]))
        cursor += n
    require(cursor == len(blob), "лишние данные ru.bin")
    changed = tags = 0
    for name, edits in seen.items():
        rec = data[name]
        require(len(edits) == rec["chunks"], name)
        if not origdir:
            continue
        old = (origdir / name).read_bytes()
        require(len(old) == rec["bytes"] and sha(old) == rec["before"], name)
        new = bytearray(old)
        for a, end, val in edits:
            new[a:end] = val
        require(len(new) == len(old) and sha(new) == rec["after"], name)
        if name.startswith("msg/"):
            left, right = old.split(b"\0"), new.split(b"\0")
            require(left[::2] == right[::2], "ключи " + name)
            require(list(map(len, left)) == list(map(len, right)), "длины " + name)
            def controls(buf):
                return [(m.start(), m[0]) for m in re.finditer(rb"<[^>\0]*>", buf)]
            expected = old
            if name == "msg/UK/global.txt":
                # Only these two 12-byte prefixes replace English articles.
                # Require the exact colour command, item and padding.
                expected = bytearray(old)
                for key, prefix, tail in (
                    (b"card_get", "486fd461f420e06170e86120", b" card!"),
                    (b"item_get", "42ef20e76fe179ebdce1dc20", b"!"),
                ):
                    field = b"<col c00000ff><ITEM></col>"
                    src = b"\0" + key + b"\0You got <AN>" + field + tail + b"\0"
                    require(old.count(src) == 1, "оригинал " + key.decode())
                    pos = old.index(src) + len(key) + 2
                    end = pos + 12 + len(field) + len(tail)
                    expected[pos:end] = bytes.fromhex(prefix) + field + b" " * len(tail)
                    require(expected[pos:end] == new[pos:end], "награда " + key.decode())
            src_tags = controls(expected)
            require(src_tags == controls(new), "команды " + name)
            tags += len(src_tags)
        changed += sum(x != y for x, y in zip(old, new))
    return dict(bytes=path.stat().st_size, overlay_files=len(data),
                segments=sum(map(len, seen.values())), resize=False,
                changed_resource_bytes=changed if origdir else None,
                tags_at_original_offsets=tags if origdir else None)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("originals", type=Path, help="Папка с 5 NDS и одним WBFS")
    parser.add_argument("--files", type=Path, help="Каталог files раздела DATA Wii")
    args = parser.parse_args()
    idx = json.loads((ASSETS / "index.json").read_bytes())
    ranges = json.loads((HERE / "ranges.json").read_bytes())
    source = {digest(f): f for f in args.originals.iterdir()
              if f.is_file() and f.suffix.lower() in {".nds", ".wbfs"}}
    results = {}
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        for game in idx:
            key = game["ID"]
            require(game["Input"] in source, "нет подходящего оригинала " + key)
            orig = source[game["Input"]]
            before = orig.stat().st_size
            path = tmp / ("Тест игры " + key + orig.suffix.lower())
            shutil.copyfile(orig, path)
            run([path])
            run([path], False)  # отказ при совпадении имени
            if key == "R8PP01":
                rec = check_wii(path, game, args.files)
            else:
                dst = path.with_stem(path.stem + " [RU альфа 0.11]")
                run([dst], False)  # повторный патч уже изменённой копии
                rec = compare_nds(path, dst, game, ranges[key])
            require(path.stat().st_size == before and digest(path) == game["Input"], key)
            results[key] = dict(input_sha256_verified=True, output_sha256_verified=True,
                                duplicate_rejected=True, **rec)
        bad = tmp / "bad.nds"
        bad.write_bytes(bytes(1024))
        run([bad], False)
        require(list(tmp.glob("bad*")) == [bad] and bad.read_bytes() == bytes(1024), "отказ")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
