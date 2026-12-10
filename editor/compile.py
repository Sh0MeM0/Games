"""Build the bundled offline catalogue from the editable Russian story files."""
from pathlib import Path
import json
import subprocess
import re

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT.parent / "app/src/main/assets"
WORLDS = ["muni", "sea", "tower", "moon", "pop", "clinic"]
GENRES = ["Мистика", "Приключения", "Юмор", "Страшилки"]

def lines(path):
    return [line.strip() for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]

def punctuate(value):
    return value if value.endswith((".", "!", "?", "…")) else value + "."

def compile_book():
    stories, worlds, specials = [], {}, {}
    for wi, world in enumerate(WORLDS):
        base = ROOT / "cases" / world
        cases, beats = lines(base.with_suffix(".txt")), lines(base.with_suffix(".beats"))
        assert len(cases) == len(beats) == 50, world
        scene = lines(base.with_suffix(".world"))
        frames = [line.split("|") for line in scene[:6]]
        assert all(len(row) == 3 for row in frames)
        moves = [line.split("~") for line in scene[6:]]
        assert len(moves) == 15 and all(len(move) == 2 for move in moves)
        worlds[world] = dict(frames=frames, routes=[moves[i:i+3] for i in range(0,15,3)])
        for n, (case, extra) in enumerate(zip(cases, beats)):
            title, hook, problem, cause, *solutions = case.split("|")
            turn, brink = extra.split("|")
            assert len(solutions) == 3, title
            picks = []
            for solution in solutions:
                label, result = solution.split("~")
                match = re.search(r"\{([^{}]+)\}", label)
                assert match, label
                picks.append(dict(label=label.replace("{","").replace("}",""), item=match[1], end=punctuate(result)))
            mood = (n + wi) % 4
            if n == 0:
                mood = [0,1,1,3,0,3][wi]
            stories.append(dict(id=f"{world}-{n+1:02d}", w=world, n=n, title=title, hook=punctuate(hook), problem=punctuate(problem),
                                cause=punctuate(cause), turn=punctuate(turn), brink=punctuate(brink), choices=picks, genre=GENRES[mood]))
        special = base.with_suffix(".special")
        if special.exists():
            pages = []
            for row in lines(special):
                title, body, *edges = row.split("|")
                assert len(edges)==3 and len(body.split(" / "))==3, title
                pages.append(dict(title=title, paragraphs=body.split(" / "), moves=[edge.split("~") for edge in edges]))
            assert len(pages)==6 and all(len(move)==2 for page in pages for move in page["moves"])
            pages[0]["echoes"] = json.loads((ROOT / "cases/special-mementos.json").read_text(encoding="utf-8"))[world]
            specials[world+"-01"] = pages
    assert len({s["title"] for s in stories}) == 300
    js = lambda value: json.dumps(value, ensure_ascii=False, separators=(",",":"))
    (ASSETS / "library.js").write_text("const TALES = "+js(stories)+";\nconst SETTINGS = "+js(worlds)+";\nconst FEATURED = "+js(specials)+";\n", encoding="utf-8")

if __name__ == "__main__":
    compile_book()
    subprocess.run(["node", str(ROOT / "native_catalogue.cjs")], check=True)
