"""Collect the edited manuscripts and rebuild both offline readers."""
from pathlib import Path
import json
import subprocess

ROOT = Path(__file__).resolve().parent
TEXT = ROOT / "edition"
ASSETS = ROOT.parent / "app/src/main/assets"
WORLDS = ("muni", "sea", "tower", "moon", "pop", "clinic")


def lines(name):
    return [s.strip() for s in (TEXT / name).read_text(encoding="utf-8").splitlines() if s.strip()]


def read_scenes():
    scenes = {}
    scene = None
    for line in lines("scenes.txt") + lines("routes.txt"):
        if line.startswith("::"):
            key, genre, titles = line[2:].split("|")
            scene = {"genre": genre, "titles": titles.split("/"), "pages": [], "tactics": []}
            scenes[key] = scene
        else:
            body, *moves = line.split("|")
            assert len(moves) == 3, line
            scene["pages"].append({"body": body, "moves": [m.split("~") for m in moves]})
    for line in lines("places.txt"):
        key, label, landmark, marker, middle = line.split("|")
        scenes[key].update(label=label, landmark=landmark, marker=marker, middle=middle)
    for line in lines("skills.txt"):
        key, *steps = line.split("|")
        assert len(steps) == 3, line
        scenes[key]["tactics"].append([step.split("~") for step in steps])
    for row in lines("equipment.txt"):
        key, prepare, decision, release = row.split("|")
        scenes[key].update(prepare=prepare, decision=decision, release=release)
    for row in lines("memory.txt"):
        key, *memories = row.split("|")
        assert len(memories) == 3, key
        scenes[key]["memory"] = memories
    return scenes


def compile_book():
    tales = []
    scenes = read_scenes()
    used = set()
    goals = {}
    for line in lines("goals.txt"):
        if line.startswith("::"):
            group = goals.setdefault(line[2:], [])
        else:
            group.extend(line.split("|"))
    details = {}
    for line in lines("details.txt"):
        if line.startswith("::"):
            group = details.setdefault(line[2:], [])
        else:
            pulse, after = line.split("|")
            group.append((pulse, after))
    for world in WORLDS:
        manuscripts = lines(world + ".txt")
        notes = lines(world + ".notes")
        assert len(manuscripts) == len(notes) == len(goals[world]) == len(details[world]) == 50, world
        for n, (line, detail) in enumerate(zip(manuscripts, notes)):
            title, hook, turn, *branches = line.split("|")
            clues = detail.split("|")
            assert len(branches) == len(clues) == 3, title
            routes = []
            for row, clue in zip(branches, clues):
                key, place, finish = row.split(":")
                assert len(scenes[key]["tactics"]) == 3, key
                routes.append({"scene": key, "place": place, "clue": clue, "finish": finish})
                used.add(key)
            assert len({r["scene"] for r in routes}) == 3, title
            tales.append(dict(id=f"{world}-{n+1:02d}", w=world, n=n, title=title,
                              hook=hook, goal=goals[world][n], pulse=details[world][n][0], after=details[world][n][1], turn=turn, genre=scenes[routes[0]["scene"]]["genre"], routes=routes))
    features = {}
    for line in lines("featured.txt"):
        if line.startswith("::"):
            feature = features.setdefault(line[2:], {"scenes": {}})
            continue
        parts = line.split("|")
        if "opening" not in feature:
            assert len(parts) == 3, parts
            feature["opening"] = parts
        else:
            assert len(parts) == 7, parts[0]
            feature["scenes"][parts[0]] = dict(zip(("entry","intro","next","middle","crisis","coda"),parts[1:]))
    for tale in tales:
        if tale["id"] in features:
            tale["feature"] = features[tale["id"]]
            assert set(tale["feature"]["scenes"]) == {r["scene"] for r in tale["routes"]}
    assert len({t["title"] for t in tales}) == len(tales) == 300
    def encoded(obj):
        return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    (ASSETS / "library.js").write_text(
        "const TALES = " + encoded(tales) + ";\nconst SCENES = " +
        encoded({k: v for k, v in scenes.items() if k in used}) + ";\n", encoding="utf-8")


if __name__ == "__main__":
    compile_book()
    subprocess.run(["node", str(ROOT / "native_catalogue.cjs")], check=True)
