from pathlib import Path
import re, collections, struct, json

UK = Path("R8PP/files/msg/UK")


def phrases():
    for f in sorted(UK.glob("*.txt")):
        data = f.read_bytes().decode("latin1").split("\0")
        for j in range(1, len(data), 2):
            for m in re.finditer(r"[^<>]+|<[^>]*>", data[j]):
                if m[0].startswith("<"):
                    continue
                en = " ".join(m[0].split())
                if re.search("[a-zA-Z]{2}", en):
                    yield f, j, m, en
