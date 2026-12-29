from pathlib import Path
import xml.etree.ElementTree as ET
import json, re, hashlib

out = Path("../Games/installer/assets")
out.mkdir(parents=True, exist_ok=True)
root = ET.Element("wiidisc", version="1")
ET.SubElement(root, "id", game="R8PP", developer="01")
section = ET.SubElement(ET.SubElement(root, "options"), "section", name="Language")
option = ET.SubElement(section, "option", name="Russian", id="ru", default="1")
ET.SubElement(ET.SubElement(option, "choice", name="On"), "patch", id="translation")
patch = ET.SubElement(root, "patch", id="translation")
wdata = bytearray()
manifest = []
for f in sorted(Path("out/Wii/files").rglob("*")):
    if not f.is_file():
        continue
    name = f.relative_to("out/Wii/files").as_posix()
    base = Path("R8PP/files", name).read_bytes()
    modified = f.read_bytes()
    assert len(base) == len(modified)
    start = None
    end = 0
    changes = []
    for i, (l, r) in enumerate(zip(base, modified)):
        if l == r:
            continue
        if start is None or i > end + 5:
            if start != None:
                changes.append((start, end))
            start = i & ~3
        end = i + 1
    if start != None:
        changes.append((start, end))
    check = bytearray(base)
    for a, b in changes:
        ET.SubElement(
            patch,
            "file",
            disc="/" + name,
            external="/ru.bin",
            offset=str(a),
            fileoffset=str(len(wdata)),
            length=str(b - a),
            resize="false",
        )
        check[a:b] = modified[a:b]
        wdata.extend(modified[a:b])
    assert bytes(check) == modified
    manifest.append(
        dict(
            path=name,
            bytes=len(base),
            chunks=len(changes),
            before=hashlib.sha256(base).hexdigest(),
            after=hashlib.sha256(modified).hexdigest(),
        )
    )
ET.indent(root)
ET.ElementTree(root).write(out / "R8PP.xml", encoding="utf-8", xml_declaration=True)
(out / "ru.bin").write_bytes(wdata)
Path("../Games/audit/wii.json").write_text(json.dumps(manifest, indent=2))
print("bytes", len(wdata), "ranges", len(patch))
