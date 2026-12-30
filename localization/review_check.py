"""Generate reproducible counts without publishing source dialogue or images."""

import argparse, json, re
from collections import Counter
from pathlib import Path
from hashlib import sha256


def check(path):
    counts = {}
    seen = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        obj = json.loads(line)
        g = obj["game"]
        pos = obj["location"]
        src = obj["source"]
        ru = obj["translation"]
        kind = obj["kind"]
        c = counts.setdefault(g, Counter())
        if not src or not ru.strip() or kind not in ("manual", "mt"):
            raise ValueError((g, pos))
        if obj["key"] != sha256(src.encode()).hexdigest():
            raise ValueError("Ключ " + pos)
        if (g, pos) in seen:
            raise ValueError("Повторный адрес " + pos)
        if re.search(
            r"(?i)\b(?:пизд|ху[ёйеяю]|ёб[ау]|шлюх|сука\b|ублюд|мудак|дерьм|бля[дт])", ru
        ):
            raise ValueError("Проверить лексику " + pos)
        c[kind] += 1
        seen.add((g, pos))
        if any(ord(x) < 32 and x != "\n" for x in ru):
            raise ValueError((g, pos))
        if re.findall("%[ds]", src) != re.findall("%[ds]", ru):
            raise ValueError("Подстановка " + pos)
        if re.findall(r"\d+", src) != re.findall(r"\d+", ru):
            c["numbers_to_review"] += 1
        if re.search(r"\b([А-Яа-яЁё]{2,})\s+\1\b", ru, re.I):
            c["repeated_word"] += 1
        if re.search(r"\b[вксуаои]\s*\n", ru, re.I):
            c["short_word_at_break"] += 1
        if re.search(r"[a-zA-Z][а-яА-ЯёЁ]|[а-яА-ЯёЁ][a-zA-Z]", ru):
            c["mixed_word"] += 1
        if "\n" in ru:
            c["multiline"] += 1
    return {
        "fragments": sum(c[k] for c in counts.values() for k in ("manual", "mt")),
        "unique_locations": len(seen),
        "games": counts,
    }


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("review", type=Path)
    print(json.dumps(check(args.parse_args().review), indent=2, sort_keys=True))
