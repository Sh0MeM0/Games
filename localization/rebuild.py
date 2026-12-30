"""Reproduce patch assets in a new directory without touching the supplied images."""

from pathlib import Path
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile

SOURCE = Path(__file__).resolve().parent
PROJECT = SOURCE.parent


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def build(images, files, dest, review=False):
    catalog = json.loads((PROJECT / "installer/assets/index.json").read_bytes())
    original = {
        digest(f): f
        for f in images.iterdir()
        if f.is_file() and f.suffix.lower() in {".wbfs", ".nds"}
    }
    with tempfile.TemporaryDirectory() as work:
        scratch = Path(work) / "work"
        target = Path(work) / "Games"
        (scratch / "games").mkdir(parents=True)
        (target / "audit").mkdir(parents=True)
        for record in catalog:
            if record["Input"] not in original:
                raise ValueError("Не найден исходный образ " + record["ID"])
            f = original[record["Input"]]
            shutil.copyfile(f, scratch / "games" / (record["ID"] + f.suffix.lower()))
        for record in json.loads((PROJECT / "audit/wii.json").read_bytes()):
            rel = Path(record["path"])
            if (
                rel.is_absolute()
                or ".." in rel.parts
                or digest(files / rel) != record["before"]
            ):
                raise ValueError("Неверный ресурс Wii " + str(rel))
            to = scratch / "R8PP/files" / rel
            to.parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(files / rel, to)
        for pat in ("*.txt", "*.jsonl"):
            for f in SOURCE.glob(pat):
                shutil.copyfile(f, scratch / f.name)
        env = dict(os.environ, PYTHONUTF8="1", PYTHONDONTWRITEBYTECODE="1")
        env.pop("PYTHONOPTIMIZE", None)
        env.pop("NDS_WII_REVIEW", None)
        if review:
            env["NDS_WII_REVIEW"] = str(scratch / "review.local.jsonl")
        subprocess.run(
            [
                "g++",
                "-std=c++17",
                "-O3",
                "-shared",
                "-fPIC",
                SOURCE / "lz.cpp",
                "-o",
                "lz.so",
            ],
            cwd=scratch,
            check=True,
        )
        for script in (
            "inventory",
            "abyss",
            "blue",
            "contbuild",
            "avbuild",
            "seventh",
            "wiibuild",
            "wiimenu",
            "paper_hud",
            "effects",
            "make_wii",
            "bpsgen",
            "mkchecks",
            "structure",
        ):
            subprocess.run(
                [sys.executable, SOURCE / (script + ".py")],
                cwd=scratch,
                env=env,
                check=True,
            )
        changed = []
        for f in sorted(target.rglob("*")):
            if f.is_file():
                rel = f.relative_to(target)
                if not (PROJECT / rel).is_file() or digest(f) != digest(PROJECT / rel):
                    changed.append(str(rel))
        shutil.copytree(target, dest)
        if review:
            shutil.copyfile(scratch / "review.local.jsonl", dest / "review.local.jsonl")
    if changed:
        print("Отличаются от опубликованной сборки", *changed, sep="\n")
        return 1
    print("Все файлы совпали с опубликованными патчами.")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("images", type=Path)
    parser.add_argument("files", type=Path)
    parser.add_argument("dest", type=Path)
    parser.add_argument(
        "--review",
        action="store_true",
        help="Выгрузить локальную таблицу редактора с исходными строками",
    )
    args = parser.parse_args()
    if args.dest.exists():
        parser.error("Укажите новую папку результата.")
    sys.exit(build(args.images, args.files, args.dest, args.review))
