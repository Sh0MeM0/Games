from magic import *
import ctypes as c
import magic_extra

lib = c.CDLL("./lz.so")


def pack(raw):
    buf = c.create_string_buffer(2 * len(raw) + 100)
    sz = lib.pack10(raw, len(raw), buf)
    return buf.raw[:sz]


extra = {ch: i + 91 for i, ch in enumerate(codes)}
avmap = {c: n for n, c in avtable.items()}
avmap.update({":": 78, "-": 73, "?": 215, "/": 82})


def avenc(s):
    return b"".join(
        struct.pack("<H", extra[c] if c in extra else avmap[same.get(c, c)]) for c in s
    )


def make():
    g = Game("AVCE")
    raw = Path("AVCE.arm").read_bytes()
    for ch, n in extra.items():
        g.arm(
            0x60C28 + n * 32,
            0x60C28 + n * 32 + 32,
            bytes(3)
            + (mask[ch] @ [64, 32, 16, 8, 4]).astype(np.uint8).tobytes()
            + bytes(22),
        )
        for w in [0x62C28, 0x62D28]:
            if raw[w + n] in (3, 4, 5):
                g.arm(w + n, w + n + 1, b"\6")
    f = Path("AVCE/@5")
    z = bytearray(f.read_bytes())
    p = 0x81C0
    choices = [
        "Выберите звезду.",
        "Свет",
        "Тьма",
        "Звезда света дарует\nмагам способность\nисцелять раны.",
        "Путь тьмы нелёгок.\nЕё магия отнимает\nздоровье у врагов.",
        "Выберите героя.",
        "Муж.",
        "Жен.",
        "Этот смелый юноша\nобожает приключения.",
        "Загадочная дева\nвладеет магией.",
        "Знак: Свет",
        "Знак: Тьма",
        "Пол: мужской",
        "Пол: женский",
        "Пол: неясен",
        "Имя: ",
        "Введите имя.",
        "Сила магии",
        "Всё верно?",
        "Заново",
        "Вперёд!",
        "Да!",
        "Знак: Жар",
        "Знак: Вода",
        "Знак: Буря",
        "Знак: Земля",
        "Знак: Лес",
        "Сорвиголова. Легко\nвыходит из себя.",
        "Честная и искренняя. Она\nверна своим убеждениям.",
        "Эта чудачка обожает\nвсё неизведанное.",
        "Директор купил этого робота\nв лавке редкостей.",
        "Добрый и робкий. Совсем\nне похож на других саламандр.",
    ]
    for tr in choices:
        q = p
        while u16(z, q) != 65535:
            q += 2
        new = avenc(tr)
        if len(new) > q - p:
            print("over", avdecode(z[p:q]), tr)
        else:
            z[p:q] = new.ljust(q - p, b"\xff")
            g.count["choices"] += 1
        p = q + 2
    g.resource(f, z)
    magic_extra.battle(g, avenc)
    magic_extra.extended_names(g, avenc)
    f = Path("AVCE/hiraishi/evt_mes.dat")
    z = bytearray(f.read_bytes())
    mt = readmt("magicmt.txt")
    known = {
        "Not here...": "Здесь нет...",
        "You nabbed a": "Получено:",
        "Ooh, ooh, baby! Guess what": "Эй, дружок! Угадай-ка",
        "It's trivia ti-yi-yime!": "Время виктори-и-ины!",
        "That's it for trivia ti-yi-yime!": "Викторина окончена!",
        "These caves sure are deep! Still, don't give up yet!": "Глубоки эти пещеры! Но ты не сдавайся!",
        "Not set No face graphic": "Не задано. Нет портрета",
        "Gorgonzola, the Digging King": "Горгонзола, король копателей",
        "And before long the warmth of earth disappeared in the wind.": "И вскоре ветер унёс тепло земли.",
        "Before long, the earth's floor rose from the bottom of the water.": "Вскоре из глубин вод поднялась суша.",
        "Vermicelli will sing the song of the beginning.": "Вермичелли споёт песнь начала.",
        "Vermicelli ran away and hid in a cave, where he sang the song of the beginning softly to himself.": "Вермичелли бежал и укрылся в пещере. Там он тихо напевал песнь начала.",
        "The fire under the earth and the wind in the sky also sang this song.": "Подземный огонь и небесный ветер тоже пели эту песню.",
        "Yup. She's not here.": "Да. Её тут нет.",
        "What's the matter,": "Что случилось,",
        "Shhhhhhhh! I can hear the principal talking": "Тсс! Слышно, как директор говорит",
        "opened the treasure chest.": "сундук открыт.",
        "You got": "Получено",
        "You can't hold any more": "Больше не унести",
        "The chest contained": "В сундуке было",
        "has joined your party!": "теперь в отряде!",
        "That's right.": "Верно.",
        "No way!": "Быть не может!",
        "I see.": "Ясно.",
        "I know.": "Знаю.",
        "Wait!": "Стой!",
        "What?": "Что?",
        "Help!": "Спасите!",
        "Let's go!": "Вперёд!",
        "Sorry.": "Прости.",
        "I don't know.": "Не знаю.",
        "Yes": "Да",
        "No": "Нет",
    }
    fixed = magic_extra.scenarios()
    # Do not let new translations evict existing ones in tightly packed blocks.
    keep = set(Path("magic_keep.txt").read_text().splitlines())
    for i, start, b, stop, raw, ptrs in blocks():
        if not raw or len(raw) % 2:
            continue
        ar = np.frombuffer(raw, "<u2")
        txt = "".join(avtable.get(int(x), "~") for x in ar)
        # Treat hyphenated names and stutters as one unit. 0x49 is a printable
        # hyphen, while "~" can stand for an unknown character or argument.
        txt = "".join("-" if code == 0x49 else char for char, code in zip(txt, ar))
        out = bytearray(raw)
        cnt = Counter()
        edits = []
        selections = {}
        hard = bytearray(raw)
        locked = 0
        for j, (a, e) in enumerate(zip(ptrs, ptrs[1:])):
            key = f"{i}/{j}"
            if key in fixed:
                local = raw[a:e]
                for (u, v), ru in zip(
                    magic_extra.spans(local), fixed.pop(key).split("|"), strict=True
                ):
                    tr = ru.replace("~", "\n")
                    new = avenc(tr)
                    assert len(new) <= v - u, (key, tr)
                    out[a + u : a + v] = hard[a + u : a + v] = new.ljust(v - u, b"\0")
                locked += 1
                continue
            if a % 2 or e % 2 or e - a < 10:
                continue
            for m in re.finditer(r"[A-Za-z ,!?.'\n-]+", txt[a // 2 : e // 2]):
                old = m[0]
                s = clean(old)
                u = a // 2 + m.start()
                v = a // 2 + m.end()
                if (
                    not s
                    or len(s) < 3
                    or not re.search("[a-z]{2}", s)
                    or u > 0
                    and ar[u - 1] >= 0xFF00
                    and ar[u - 1]
                    not in [
                        65535,
                        0xFF09,
                        0xFF00,
                        0xFF01,
                        0xFF02,
                        0xFF03,
                        0xFF42,
                        0xFF43,
                        0xFF44,
                        0xFF45,
                        0xFF46,
                        0xFF47,
                        0xFF48,
                        0xFF49,
                    ]
                ):
                    continue
                if (
                    s.startswith(("It's trivia ti", "That's it for trivia ti"))
                    and s not in known
                ):
                    continue
                if ru := editor("AVCE", s):
                    known[s] = ru
                speaker = u > 0 and ar[u - 1] == 0xFF09
                if s not in known and (
                    speaker or "-" in s or (u > 0 and ar[u - 1] == 0xFF00)
                ):
                    continue
                tr = known.get(s, mt.get(s, ""))
                if s not in known and not usable(s, tr):
                    continue
                lead = old[: len(old) - len(old.lstrip())]
                end = old[len(old.rstrip()) :]
                n = old.strip().count("\n") + 1
                maxw = min(35, max(8, max(map(len, old.split("\n")))))
                rows = []
                for paragraph in tr.split("~"):
                    rows.extend(
                        wrap_ru(
                            paragraph,
                            maxw,
                            break_long_words=False,
                            break_on_hyphens=False,
                        )
                    )
                if speaker and "\n" in old.strip() and "~" not in tr:
                    continue
                if len(rows) > n or max(map(len, rows), default=0) > maxw:
                    continue
                if s.startswith("-meter point"):
                    lead += " "
                new = lead + "\n".join(rows) + end
                if len(new) > len(old):
                    continue
                try:
                    data = avenc(new)
                except KeyError:
                    continue
                kind = "manual" if s in known else "auto"
                replacement = data.ljust(2 * len(old), b"\0")
                out[2 * u : 2 * v] = replacement
                cnt[kind] += 1
                selections[2 * u] = (s, new)
                edits.append(
                    (
                        kind == "manual",
                        len(old) - len(new),
                        2 * u,
                        2 * v,
                        replacement,
                        kind,
                    )
                )
        if i == 0:
            # Yes / No lists in the global event bank, separate from the overlays.
            for u in (812, 4408, 7862):
                assert raw[u : u + 6] == avenc("Yes") and raw[u + 12 : u + 16] == avenc(
                    "No"
                )
                assert not any(
                    start < u + 16 and end > u for _, __, start, end, *_ in edits
                )
                out[u : u + 6] = avenc("Да ")
                out[u + 12 : u + 16] = avenc("Н") + struct.pack("<H", 139)
                g.count["prompts"] += 2
        if not cnt and not locked:
            continue
        packed = pack(bytes(out)) if i else bytes(out)
        if len(packed) > stop - b:

            def priority(edit):
                return f"{i}/{edit[2]}" in keep

            edits.sort(key=lambda edit: (priority(edit), edit), reverse=True)

            def attempt(n):
                part = bytearray(hard)
                stats = Counter()
                for _, __, start, end, repl, kind in edits[:n]:
                    part[start:end] = repl
                    stats[kind] += 1
                return part, stats, pack(bytes(part))

            low = sum(map(priority, edits))
            assert len(attempt(low)[2]) <= stop - b, i
            high = len(edits)
            while high - low > 1:
                trial = (low + high) // 2
                if len(attempt(trial)[2]) <= stop - b:
                    low = trial
                else:
                    high = trial
            # A large entry can fail while a subsequent short one still fits.
            # Only try the remaining edited lines. Do not evict an accepted line.
            kept = edits[:low]
            for candidate in edits[low:]:
                if not candidate[0]:
                    break
                saved = edits
                edits = kept + [candidate]
                if len(attempt(len(edits))[2]) <= stop - b:
                    kept = edits
                edits = saved
            edits = kept
            low = len(kept)
            if not low and not locked:
                continue
            out, cnt, packed = attempt(low)
            edits = edits[:low]
            assert len(packed) <= stop - b, (i, len(packed), stop - b)
        if i:
            assert lz.decompress(packed) == out
        assert [(j, c) for j, c in enumerate(ar) if c >= 0xFF02] == [
            (j, c) for j, c in enumerate(np.frombuffer(out, "<u2")) if c >= 0xFF02
        ]
        z[b : b + len(packed)] = packed
        for hand, _, start, end, repl, kind in sorted(
            edits, key=lambda entry: entry[2]
        ):
            assert out[start:end] == repl
            keep.discard(f"{i}/{start}")
            source, translation = selections[start]
            record_text("AVCE", f"{i}/{start}", source, translation, hand)
        g.count["scenario"] += locked
        g.count.update(cnt)
        g.count["blocks"] += 1
    assert not fixed, fixed.keys()
    assert not keep, sorted(keep)
    g.resource(f, z)
    g.write()


if __name__ == "__main__":
    make()
