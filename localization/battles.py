from common import *


def readrows(path):
    return {
        int(a): b.split("|")
        for a, b in (row.split(" ", 1) for row in Path(path).read_text().splitlines())
    }


scripts = {"mes_area_01": readrows("battle.txt"), "Tutorial": readrows("tutorial.txt")}


def local(f, i, t):
    if f.stem not in scripts:
        return {}
    pieces = list(parts(t))
    m = {}
    texts = scripts[f.stem].get(i, [])
    for j, (r, s) in enumerate(pieces):
        if r.start() and t[r.start() - 1] == "\x00" and t[r.end() :].startswith("\0"):
            m[s] = {
                "King Jibral": "К. Джибрал",
                "Shu": "Шу",
                "Zola": "Зола",
                "Szabo": "Сабо",
                "Marumaro": "Марумаро",
            }[s]
        else:
            n = len(m) - (len(pieces) - len(texts))
            m[s] = texts[n]
    assert len(pieces) == len(m)
    return m
