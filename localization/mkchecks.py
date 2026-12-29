from pathlib import Path
import json

out = Path("../Games/audit")
manifest = {}
for f in sorted(Path("out").glob("*.json")):
    if f.stem == "wii":
        continue
    d = json.loads(f.read_text())
    ranges = []
    for a, b, name in d["ranges"]:
        if f.stem == "CD6J" and "evtdat" in name:
            ranges.append([a + 0x1DA30, a + 0x1DC00])
            continue
        if ranges and ranges[-1][1] == a:
            ranges[-1][1] = b
        else:
            ranges.append([a, b])
    manifest[f.stem] = ranges
(out / "ranges.json").write_text(json.dumps(manifest, separators=(",", ":")) + "\n")
