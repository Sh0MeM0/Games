from fonts import *
from corpus import *
from collections import Counter
import unicodedata, textwrap

alpha = "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ"
abc = alpha + alpha.lower()
same = dict(zip("АВЕКМНОРСТХаеорсух", "ABEKMHOPCTXaeopcyx"))
codes = {c: i + 161 for i, c in enumerate(ch for ch in abc if ch not in same)}
# Each row is a five-bit pixel mask. Hand-drawn Cyrillic for the narrow DS cells.
patterns = """
А 0e11111f111111
Б 1f10101e11111e
В 1e11111e11111e
Г 1f101010101010
Д 060a0a0a0a1f11
Е 1f10101e10101f
Ё 111f101e10101f
Ж 1515150e151515
З 0e11010601110e
И 11111315191111
Й 0a041113151911
К 11121418141211
Л 07090909090911
М 111b1515111111
Н 1111111f111111
О 0e11111111110e
П 1f111111111111
Р 1e11111e101010
С 0e11101010110e
Т 1f040404040404
У 1111110f01010e
Ф 040e1515150e04
Х 11110a040a1111
Ц 12121212121f01
Ч 1111110f010101
Ш 1515151515151f
Щ 15151515151f01
Ъ 1810080e09090e
Ы 1111111d15151d
Ь 1010101e11111e
Э 0e11010701110e
Ю 1215151d151512
Я 0f11110f050911
а 00000e010f110f
б 030c101e11110e
в 00001e111e111e
г 00001f10101010
д 00060a0a0a1f11
е 00000e111f100e
ё 0a000e111f100e
ж 000015150e1515
з 00001e010e011e
и 00001113151911
й 0a041113151911
к 00001214181412
л 00000709090911
м 0000111b151111
н 000011111f1111
о 00000e1111110e
п 00001f11111111
р 00001e111e1010
с 00000e1110100f
т 00001f04040404
у 000011110f010e
ф 04040e15150e04
х 0000110a040a11
ц 00001212121f01
ч 000011110f0101
ш 0000151515151f
щ 00001515151f01
ъ 000018080e090e
ы 000011111d151d
ь 000010101e111e
э 00001e0107011e
ю 000012151d1512
я 00000f110f0911
. 00000000000404
, 00000000000408
! 04040404040004
? 0e110102040004
- 0000000e000000
"""
mask = {
    c: np.unpackbits(np.frombuffer(bytes.fromhex(t), np.uint8)).reshape(7, 8)[:, 3:]
    for c, t in [line.split() for line in patterns.strip().splitlines()]
}
mask[" "] = np.zeros((7, 5), np.uint8)


def glyph(ch, h):
    ar = mask[ch]
    if h == 7:
        return ar
    return ar[[0, 1, 2, 2, 3, 4, 5, 5, 6] if h == 9 else [0, 1, 1, 2, 2, 3, 4, 5, 5, 6]]


def modfont(f):
    font = Font(f)
    yy = font.bpp == 3
    for ch, code in codes.items():
        p, adv = font.get(ord("A"))
        out = np.zeros_like(p)
        if yy:
            base = glyph(ch, 10)
            out[2:12, 1:6] = base * 7
            out[2:12, 2:7] = np.maximum(out[2:12, 2:7], base * 4)
            adv = [0, 7, 7]
        else:
            out[: min(10, font.h), :5] = glyph(ch, min(10, font.h))
            adv = [0, 5, 6]
        font.put(code, out, adv)
    return font.d


def normal(s):
    s = s.replace("…", "...").replace("—", "-").replace("–", "-").replace("ё", "ё")
    s = (
        s.translate(str.maketrans({k: '"' for k in "«»“”„"}))
        .replace("’", "'")
        .replace(" ", " ")
    )
    return re.sub(" +", " ", s).strip()


def enc(s):
    return "".join(same.get(c, chr(codes[c]) if c in codes else c) for c in s)


from hashlib import sha256


class Translations(dict):
    def get(self, en, default=None):
        return super().get(sha256(en.encode("utf-8")).hexdigest(), default)


def readmt(file):
    path = Path(file).with_suffix(".jsonl")
    return Translations(
        json.loads(row) for row in path.read_text(encoding="utf-8").splitlines()
    )


def usable(en, ru):
    if re.search(r"(?i)\b(?:пизд|ху[ёйеяю]|ёб[ау]|шлюх|сука\b|ублюд|мудак|дерьм|бля[дт])", ru):
        return False
    if not re.search("[А-Яа-яЁё]", ru) or re.search(
        r"(.)\1{4,}|([А-Яа-яЁё]{2,})\1{2,}|[A-Za-z]{2}", ru
    ):
        return False
    if re.findall(r"\d+", en) != re.findall(r"\d+", ru):
        return False
    if len(ru) < 0.42 * len(en) or any(
        c not in abc and not 32 <= ord(c) < 127 for c in ru
    ):
        return False
    if len(en) < 34 and en[-1] not in ".!?" and ru.endswith("."):
        return False
    return True


class Game:
    def __init__(self, id):
        self.id = id
        self.orig = next(
            f
            for f in Path("games").glob("*.nds")
            if f.open("rb").read(16)[12:16] == id.encode()
        )
        self.d = bytearray(self.orig.read_bytes())
        self.info = json.loads(Path(id + ".json").read_text())
        self.changes = []
        self.count = Counter()

    def change(self, what, a, b, data):
        assert len(data) == b - a and a >= 0 and b <= len(self.d), (
            what,
            b - a,
            len(data),
        )
        if data == self.d[a:b]:
            return
        self.d[a:b] = data
        self.changes.append((a, b, what))

    def resource(self, f, data):
        nm = str(f.relative_to(self.id))
        a, b, _ = self.info[nm]
        self.change(nm, a, b, data)

    def arm(self, a, b, data):
        start = u32(self.d, 32)
        assert b <= u32(self.d, 44)
        self.change("arm9/%x" % a, start + a, start + b, data)

    def write(self):
        self.changes.sort()
        assert all(a[1] <= b[0] for a, b in zip(self.changes, self.changes[1:]))
        Path("out").mkdir(exist_ok=True)
        Path("out/" + self.id + ".nds").write_bytes(self.d)
        Path("out/" + self.id + ".json").write_text(
            json.dumps(dict(counts=self.count, ranges=self.changes), indent=2)
        )
        print(self.id, self.count, len(self.changes))


def record_text(game, address, text, ru, manual):
    """Write the selected text with the line breaks actually used by the patch."""
    import os

    target = os.environ.get("NDS_WII_REVIEW")
    if target:
        entry = dict(
            game=game,
            location=address,
            kind="manual" if manual else "mt",
            key=sha256(text.encode("utf-8")).hexdigest(),
            source=text,
            translation=ru,
        )
        with open(target, "a", encoding="utf-8") as review:
            print(json.dumps(entry, ensure_ascii=False), file=review)


def editor(game, source):
    return editor_lines(game).get(source)


from functools import lru_cache


@lru_cache(maxsize=None)
def editor_lines(game):
    f = Path(game + "-editor.jsonl")
    return readmt(f) if f.is_file() else Translations()


# Reflow only within an existing paragraph. Keep its exact number of lines,
# byte count, token order and maximum line width.
def tidy_lines(rows, max_width, measure=len):
    if len(rows) < 2 or any(not row or row != " ".join(row.split()) for row in rows):
        return rows
    keep = {
        "в",
        "к",
        "на",
        "из",
        "о",
        "об",
        "от",
        "по",
        "за",
        "над",
        "со",
        "под",
        "с",
        "у",
        "и",
        "а",
        "но",
        "или",
        "не",
        "ни",
        "для",
        "до",
        "во",
        "без",
        "из-за",
    }
    out = rows.copy()
    for i in range(len(out) - 1, 0, -1):
        a, b = out[i - 1], out[i]
        while " " in a:
            head, tail = a.rsplit(" ", 1)
            nextline = tail + " " + b
            if tail.lower() not in keep and (
                measure(b) * 3 >= measure(a) or measure(head) < measure(nextline)
            ):
                break
            if measure(nextline) > max_width or measure(head) * 3 < measure(nextline):
                break
            a, b = head, nextline
        out[i - 1], out[i] = a, b
    assert " ".join(out) == " ".join(rows) and len(rows) == len(out)
    return out


def wrap_ru(text, width, **options):
    rows = textwrap.wrap(text, width, **options)
    return tidy_lines(rows, width)
