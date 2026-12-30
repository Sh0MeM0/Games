from common import *
from paper import UK, phrases

W = Path("R8PP/files")
dest = Path("out/Wii/files")
clist = [
    186,
    187,
    188,
    189,
    190,
    191,
    192,
    193,
    194,
    196,
    199,
    200,
    201,
    202,
    203,
    204,
    205,
    206,
    207,
    208,
    209,
    210,
    211,
    212,
    214,
    215,
    217,
    218,
    219,
    220,
    223,
    224,
    225,
    226,
    228,
    231,
    232,
    233,
    234,
    235,
    236,
    237,
    238,
    239,
    241,
    242,
    243,
    244,
    246,
    249,
    250,
    251,
    252,
]
wc = dict(zip(codes, clist))
# Unused in the PAL English message banks. Reserve a double glyph only for
# short UI fields, never for a name embedded in ordinary dialogue.
compact = {
    "Луиджи": ("уи", 161),
    "Назад": ("за", 164),
    "Пиксл": ("ик", 251),
    "Держи": ("ер", 252),
}
map_pairs = {"ар": 170, "та": 171}
item_pairs = {"ый": 246, "ий": 249, "ри": 250}
short_items = {
    "Синий шар",
    "Алый шар",
    "Грибной стейк",
    "Тёмный суп",
    "Сытный обед",
    "Тень Луиджи",
    "Тёмный купа",
}


def ui_label(word):
    pair, code = compact[word]
    return we(word).replace(we(pair), bytes([code]))


def double_glyph(pair):
    tile = np.zeros((24, 24), np.uint8)
    for x, ch in zip((1, 12), pair):
        rows, cols = np.nonzero(mask[ch])
        for yy, xx in zip(rows, cols):
            tile[9 + yy * 2 : 11 + yy * 2, x + xx * 2 : x + xx * 2 + 2] = 15
    return tile


def we(s):
    return bytes(wc[c] if c in wc else ord(same.get(c, c)) for c in s)


paths = {
    "Б": "17,1 9,0 1,1 1,18 11,18 16,16 17,12 15,9 11,8 2,8",
    "Г": "1,18 0,1 16,0",
    "Д": "0,21 0,17 18,17 18,21/3,17 6,1 15,0 16,16",
    "Ж": "9,0 9,18/0,0 7,10 11,10 18,0/1,18 7,10/17,18 12,10",
    "З": "1,3 5,0 12,0 16,3 15,7 8,9 15,10 17,13 15,17 10,18 4,18 0,15",
    "И": "1,0 1,18 16,0 17,18",
    "Й": "1,3 1,18 16,3 17,18/5,-2 7,0 11,0 13,-2",
    "Л": "0,18 5,1 14,0 17,18",
    "П": "1,18 1,1 16,0 17,18",
    "У": "1,0 8,11 11,11 17,0/13,8 8,17 4,18 1,17",
    "Ф": "9,0 9,18/9,3 3,4 0,7 0,11 4,14 13,14 17,11 17,7 13,4 9,3",
    "Ц": "1,0 1,17 17,17 17,21/14,0 15,16",
    "Ч": "0,0 1,8 4,10 15,9/16,0 16,18",
    "Ш": "0,0 1,17 17,18 17,0/9,1 9,17",
    "Щ": "0,0 1,17 18,17 18,21/8,0 8,17/16,0 16,17",
    "Ъ": "0,1 5,1 5,18 12,18 17,16 17,12 14,9 6,9",
    "Ы": "1,0 1,18 7,18 11,16 11,12 8,9 1,9/17,0 17,18",
    "Ь": "1,0 1,18 11,18 16,16 16,12 13,9 1,9",
    "Э": "0,3 5,0 12,0 16,4 17,11 15,15 11,18 5,18 0,15/7,9 16,9",
    "Ю": "0,0 0,18/0,9 6,9/12,0 8,2 6,6 6,13 8,17 13,18 17,15 18,7 16,2 12,0",
    "Я": "16,18 16,0 6,0 1,3 0,7 4,10 16,10/8,10 0,18",
    "Т": "0,1 17,1/8,1 8,18",
    "В": "0,0 1,18 12,18 16,15 15,11 9,9 1,9 10,9 15,6 15,3 12,0 0,0",
    "Н": "0,0 1,18/17,0 17,18/1,9 16,9",
    "К": "1,0 1,18/17,0 2,10 10,10 17,18",
    "М": "0,18 2,0 9,10 15,0 18,18",
    "б": "15,0 4,2 1,6 0,14 3,18 12,18 16,15 16,11 13,8 8,7 2,10",
    "ё": "1,10 16,10 16,6 12,1 5,1 1,5 1,14 5,18 12,18 16,16/5,-5 5,-5/12,-5 12,-5",
    "Ё": "16,3 1,3 1,18 17,18/1,10 13,10/6,-2 6,-2/12,-2 12,-2",
}


def render(c):
    im = Image.new("L", (96, 96))
    draw = ImageDraw.Draw(im)
    bottom = 19
    top = 5 if c.isupper() or c == "б" else 9
    for seq in paths.get(c, paths.get(c.upper())).split("/"):
        pts = [
            (round((5 + x * 0.79) * 4), round((top + (bottom - top) * y / 18) * 4))
            for x, y in (map(float, p.split(",")) for p in seq.split())
        ]
        draw.line(pts, 255, 11, joint="curve")
        for x, y in pts:
            draw.ellipse((x - 5, y - 5, x + 5, y + 5), 255)
    return np.uint8(np.array(im.resize((24, 24), Image.Resampling.LANCZOS)) // 16)


def fixfont(f):
    d = bytearray(f.read_bytes())
    ch, pix = bfn(d)
    pairs = dict(compact.values()) | map_pairs | item_pairs
    assert len(set(ch[k] for k in [*wc.values(), *pairs.values()])) == len(wc) + len(
        pairs
    )
    for c, k in {**wc, **pairs}.items():
        i = ch[k]
        x, y = i % 21 * 24, i // 21 * 24
        r = render(c) if len(c) == 1 else double_glyph(c)
        pix[y : y + 24, x : x + 24] = r
        cols = np.where(r > 0)[1]
        d[76 + 2 * i : 78 + 2 * i] = bytes(
            [int(min(cols)), int(min(21, max(cols) - min(cols) + 2))]
        )
    raw = pix.reshape(32, 8, 64, 8).transpose(0, 2, 1, 3).reshape(-1, 2)
    d[0x400:] = np.uint8(raw[:, 0] * 16 + raw[:, 1]).tobytes()
    assert (bfn(d)[1] == pix).all()

    return d


manual = {}


def add(t):
    for l in t.strip().splitlines():
        a, b = l.split("|")
        manual[a] = b


add(
    """File 1|Файл 1
File 2|Файл 2
File 3|Файл 3
File 4|Файл 4
Level|Уров.
Time Played:|В игре:
New Game|С начала
Corrupted|Ошибка
Which save file would you like to start?|С какой записи начать?
Select a file to erase.|Что удалить?
Which save file would you like to copy?|Что скопировать?
Where would you like to copy to?|Куда скопировать?
From the beginning|С самого начала
Flipside|Изнанка
Lineland|Линия
Gloam Valley|Долина теней
The Bitlands|Мир битов
Outer Space|Космос
Land of the Cragnons|Край краньонцев
Sammer's Kingdom|Земли Саммера
The Underwhere|Мир иной
Castle Bleck|Замок Блека
Flipside Tower|Башня Изнанки
Save complete.|Сохранено.
Start this save file?|Начать отсюда?
Select file to erase.|Что удалить?
Copy this file?|Копировать?
Copy it where?|Куда записать?
Start save file %d?|Открыть файл %d?
Erase save file %d?|Удалить файл %d?
Save file %d erased.|Файл %d удалён.
Operation failed.|Сбой операции.
The file in your Wii system memory is corrupted.|Файл в памяти Wii повреждён.
Would you like to erase the corrupted file?|Удалить повреждённый файл?
Unable to erase the file.|Ошибка удаления.
There is no save file in your Wii system memory. Do you want to create one?|В памяти Wii нет сохранений. Создать файл?
Creating a save file... Please do not turn off your Wii console.|Создаю файл сохранения... Не выключайте Wii.
A save file has been created.|Файл создан.
Unable to create a save file.|Ошибка создания файла.
You will need to create a save file in order to save. Continue?|Без файла нельзя сохранить игру. Продолжить?
You can't save, but would you like to continue anyway?|Продолжить без сохранения?
Do you want to save your progress?|Сохранить игру?
Your progress will not be saved. Is this OK?|Прогресс пропадёт. Продолжить?
Unable to save.|Сбой записи.
Saving in progress. Please do not touch the POWER Button or RESET.|Идёт запись. Не нажимайте кнопки POWER и RESET.
Mario was called upon once again to save the world... No small task.|Марио вновь предстояло спасти мир...
Could he prevent Count Bleck from pulling off his sinister plot?|Сможет ли он сорвать коварный план графа Блека?
Would Mario be reunited with Princess Peach?|Найдёт ли Марио принцессу Пич?
A truly interdimensional adventure was about to begin...|Начиналось путешествие сквозь измерения...
I feel the Pure Heart.|Чую Чистое Сердце.
But it's still far from here...|Оно далеко...
Mario|Марио
Luigi|Луиджи
Peach|Пич
Bowser|Боузер
Princess Peach|Принцесса Пич
Count Bleck|Граф Блек
Item|Вещь
Items|Вещи
Menu|Меню
Help|Совет
Attack|Атака
Defence|Защита
Jump|Прыжок
Back|Назад
Return|Назад
Continue|Далее
Cancel|Отмена
Save|Запись
Pause|Пауза
Game Over|Конец
Game over!|Конец игры
Yes|Да
No|Нет
Yes No|Да|Нет""".replace("Yes No|Да|Нет", "Yes No|Да~Нет")
)
add(Path("paperextra.txt").read_text())
prologue = {
    "pro_" + a: b.split("|")
    for a, b in (z.split(" ", 1) for z in Path("prologue.txt").read_text().splitlines())
}


block_keys = {"stg5_1_095_02", "stg5_1_098"}
block_hints = {
    "You make sure to get this all down, brah.": "Запиши всё, браток!",
    "Next time you find three blocks lined up, you hit them like this...": "Бей три блока.~Л - левый, П - правый,~С - средний.",
    "Middle...": "С...",
    "Right...": "П...",
    "Left...": "Л...",
    "Left......": "Л...",
    "Left... Right...": "Л... П...",
    "Middle... Right...": "С... П...",
    "Left... Right... Right...": "Л... П... П...",
    "Middle right right left middle middle left": "С П П Л С С Л",
    "left left right left left left middle middle!": "Л Л П Л Л Л С С!",
    "That it!": "Всё!",
    "You write it down?": "Записал?",
    'You do it right, something "interesting" happen, brah...': "Всё сделаешь верно,~будет интересно!",
    "This been good time, brah.": "Было весело, браток.",
    "Have a nice crag.": "Удачи!",
    "Oh, you write it down wrong? Get your crag right, brah.": "Эх, неверно записал?~Соберись, браток!",
    "Fine. Jasperoid talk again...": "Ладно. Я повторю...",
    "You write it right this time?": "Теперь верно записал?",
    "Do it and something awesome happen, brah. Serious.": "Сделаешь, и сам~обалдеешь, браток!",
}


def check_order(sequence):
    dirs = {"middle": "С", "right": "П", "left": "Л"}
    original = [
        dirs[w]
        for s, t in sequence
        for w in re.findall(r"middle|left|right", s.lower())
    ]
    translated = [c for s, t in sequence for c in t if c in "ЛПС"]
    assert original == translated and len(original) == 25, (original, translated)


def measure(s):
    return sum(width.get(c, 18) for c in we(s))


def fit(s, w, n):
    lines = []
    for par in s.split("~"):
        line = ""
        for word in par.split():
            if measure(word) > w:
                return
            if line and measure(line + " " + word) > w:
                lines.append(line)
                line = ""
            line = (line + " " + word).strip()
        lines.append(line)
    if "~" not in s:
        lines = tidy_lines(lines, w, measure)
    if len(lines) > n:
        return
    return "\n".join(lines)


def reflow_page(old, page, zones):
    # Tags and their positions are immutable. Reuse an existing space at
    # a word boundary, including padding before an inline wait.
    visible = [
        i
        for m in re.finditer(r"[^<>]+|<[^>]*>", page)
        if not m[0].startswith("<")
        for i in range(m.start(), m.end())
    ]
    flat = "".join(page[i] for i in visible)
    if (
        max(
            (
                sum(width.get(ord(c), 18) for c in line.rstrip(" "))
                for line in flat.split("\n")
            ),
            default=0,
        )
        <= 350
    ):
        return page
    budget = sum(bool(s.strip()) for s in re.sub("<[^>]*>", "", old).split("\n"))
    words = list(re.finditer("[^ \n]+", flat))
    if len(words) < 2:
        return page
    editable = set(i for lo, hi in zones for i in range(lo, hi))
    costs = [0]
    for ch in flat:
        costs.append(costs[-1] + width.get(ord(ch), 18))
    gaps = []
    forced = set()
    for j in range(len(words) - 1):
        gap = visible[words[j].end() : words[j + 1].start()]
        fixed = any(page[x] == "\n" and x not in editable for x in gap)
        if fixed:
            forced.add(j)
        slots = [x for x in gap if x in editable]
        gaps.append((gap, slots))
    # Prefer keeping existing paragraph breaks, avoid isolated prepositions,
    # and keep the original limit on lines between confirmation prompts.
    states = {(0, 0): (0, [])}
    for j, w in enumerate(words):
        for line in range(budget):
            if (j, line) not in states:
                continue
            base, breaks = states[j, line]
            for k in range(j, len(words)):
                px = costs[words[k].end()] - costs[w.start()]
                if px > 350:
                    break
                last = k == len(words) - 1
                if not last and k not in forced and not gaps[k][1]:
                    continue
                score = base + 80000 + (350 - px) ** 2 // (3 if last else 1)
                if not last:
                    if words[k][0] in short_words:
                        score += 400000
                    if any(page[x] == "\n" for x in gaps[k][0]):
                        score -= 18000
                    if any(
                        page[x] == "<"
                        for x in range(
                            visible[words[k].end() - 1] + 1,
                            visible[words[k + 1].start()],
                        )
                    ):
                        score -= 8000
                state = k + 1, line + 1
                if state not in states or states[state][0] > score:
                    states[state] = score, breaks + [k]
                if k in forced:
                    break
    routes = [v for (k, _), v in states.items() if k == len(words)]
    if not routes:
        return page
    chosen = min(routes)[1]
    out = list(page)
    for k, (gap, slots) in enumerate(gaps):
        if k in forced:
            continue
        for x in slots:
            out[x] = " "
        if k in chosen:
            out[slots[-1]] = "\n"
    return "".join(out)


short_words = {we(x).decode("latin1") for x in "в у к с а о и В У К С А О И".split()}


def reflow_message(before, after, edited):
    result = []
    pos = 0
    for old, page in zip(before.split("<k>"), after.split("<k>")):
        zones = [(a - pos, b - pos) for a, b in edited if pos <= a < pos + len(page)]
        if zones:
            page = reflow_page(old, page, zones)
        result.append(page)
        pos += len(page) + 3
    return "<k>".join(result)


def build():
    global width
    for name in ["papermarioset_EU.bfn"]:
        f = W / "font" / name
        out = dest / "font" / name
        out.parent.mkdir(parents=True, exist_ok=True)
        d = fixfont(f)
        out.write_bytes(d)
        ch = bfn(d)[0]
        width = {x: d[77 + 2 * i] for x, i in ch.items()}
    mt = readmt("paper.txt")
    count = Counter()
    logs = {}
    duel = dict(
        line.split(" ", 1) for line in Path("duels.txt").read_text().splitlines()
    )
    revisions = dict(
        line.split(" ", 1) for line in Path("paper_review.txt").read_text().splitlines()
    )
    revisions = {k.replace("%20", " "): v for k, v in revisions.items()}
    used = set()
    seen_revisions = set()
    gates = 0
    compact_count = Counter()
    for f in sorted(UK.glob("*.txt")):
        v = f.read_bytes().decode("latin1").split("\0")
        assert all(chr(code) not in part for _, code in compact.values() for part in v)
        assert all(
            chr(code) not in part
            for code in (map_pairs | item_pairs).values()
            for part in v
        )
        orig = v.copy()
        for j in range(1, len(v), 2):
            # <AN> inserts an English article at runtime. Both reward labels
            # replace the complete 12-byte prefix, retaining the colour and
            # item substitution at their exact original byte offsets.
            key = v[j - 1]
            if f.stem == "global" and key in ("card_get", "item_get"):
                card = key == "card_get"
                tail = " card!" if card else "!"
                field = "<col c00000ff><ITEM></col>"
                assert orig[j] == "You got <AN>" + field + tail
                loc = f"global/{key}/0"
                text = revisions[loc]
                # In Russian the noun comes before the name. Keep the two
                # source locations in the review export and compose one label.
                # Names are space-padded, so no punctuation follows <ITEM>.
                label = text
                seen_revisions.add(loc)
                record_text("R8PP01", loc, "You got", text, True)
                if card:
                    end = "global/card_get/38"
                    label += " " + revisions[end]
                    seen_revisions.add(end)
                    record_text("R8PP01", end, "card!", revisions[end], True)
                assert len(we(label)) == 11
                v[j] = we(label).decode("latin1") + " " + field + " " * len(tail)
                assert len(v[j]) == len(orig[j]) and v[j][12:38] == orig[j][12:38]
                count["parts"] += 1 + card
                count["manual"] += 1 + card
                count["entries"] += 1
                continue
            dedicated = list(prologue.get(v[j - 1], [])) if f.stem == "stg1" else []

            puzzle = f.stem == "stg5" and v[j - 1] in block_keys
            order = []

            segments = []
            ranges = []

            def replace(m):
                if m[0].startswith("<"):
                    return m[0]
                nonlocal gates
                t = m[0]
                en = clean(t)
                s = t.strip()
                if not en:
                    return t
                scene = bool(dedicated)
                location = f"{f.stem}/{v[j - 1]}/{m.start()}"
                # This UK bank repeats a key, with a different controller icon.
                if location == "global/msg_window_item_cancel/0" and "PAD_2 " in v[j]:
                    location = "global/msg_window_item_cancel@2/0"
                    assert en == "Select OK with"
                if (
                    not scene
                    and location not in revisions
                    and not re.search(
                        "[a-zA-Z]" if f.stem == "stg6" else "[a-zA-Z]{2}", en
                    )
                ):
                    return t
                count["parts"] += 1
                if ru := editor("R8PP01", en):
                    manual[en] = ru
                tr = manual.get(en, mt.get(en, ""))
                hand = en in manual or scene
                reviewed = location in revisions
                if reviewed:
                    hand = True
                    tr = revisions[location]
                    assert tr and tr == tr.strip() and tr.count("%") == en.count("%")
                is_gate = f.stem == "stg6" and re.search(r"\bgates?\b", en, re.I)
                if is_gate:
                    assert location in duel, (location, en)
                    gates += 1
                if location in duel:
                    hand = True
                    tr = duel[location]
                    assert re.findall(r"\d+", en) == re.findall(r"\d+", tr), (
                        location,
                        en,
                        tr,
                    )
                    assert not re.search("[A-Za-z]", tr)
                if scene:
                    tr = dedicated.pop(0)
                if puzzle and en in block_hints:
                    hand = True
                    tr = block_hints[en]
                if not hand and (
                    not usable(en, tr)
                    or "%" in en
                    or "<select" in v[j]
                    or any(ord(c) > 127 for c in en)
                ):
                    return t
                if re.findall("%[ds]", en) != re.findall("%[ds]", tr):
                    return t
                if not hand and ("<" in tr or ">" in tr or re.search("[a-zA-Z]", tr)):
                    return t
                tr = (
                    tr.replace("Мариус", "Марио")
                    .replace("Пичи", "Пич")
                    .replace("Блекк", "Блек")
                )
                limit = max(110, max(map(measure, s.split("\n"))) + 10)
                if (
                    scene
                    or hand
                    and en
                    in (
                        "Flipside",
                        "Gloam Valley",
                        "Castle Bleck",
                        "I feel the Pure Heart.",
                    )
                ):
                    limit = max(limit, 365)
                if (
                    hand
                    and f.stem == "global"
                    and v[j - 1].startswith(
                        (
                            "place_",
                            "sub_title",
                            "nameent",
                            "msg_savefile",
                            "msg_mcard",
                            "msg_gc_",
                            "wii_remote",
                        )
                    )
                ):
                    limit = max(limit, 410)
                if location in duel:
                    limit = max(limit, 420)
                if reviewed:
                    limit = max(limit, 350)
                short = (
                    tr in compact
                    and len(s) == len(tr) - 1
                    and en in ("Back", "Luigi", "Pixl", "Hold")
                )
                is_map = location.startswith("global/mapshop_name_") and en.startswith(
                    "Map "
                )
                is_title_map = location == "global/msg_window_title_3/0" and en == "Map"
                short_item = reviewed and tr in short_items and len(tr) > len(s)
                if short_item:
                    raw = we(tr)
                    for pair, code in (item_pairs | dict(compact.values())).items():
                        if len(raw) > len(s):
                            raw = raw.replace(we(pair), bytes([code]), 1)
                    assert len(raw) == len(s) and sum(width[x] for x in raw) <= limit, (
                        location
                    )
                    short = True
                    r = tr
                elif short or is_map or is_title_map:
                    short = True
                    if is_map or is_title_map:
                        assert tr == ("Карта" if is_title_map else "Карта " + en[4:])
                        raw = we(tr)
                        for pair, code in map_pairs.items():
                            raw = raw.replace(we(pair), bytes([code]))
                    else:
                        raw = ui_label(tr)
                    assert len(raw) == len(s) and sum(width[x] for x in raw) <= limit
                    compact_count["Карта" if is_map or is_title_map else tr] += 1
                    r = tr
                else:
                    # A terminal ~ reserves one padding byte for a break before an inline tag.
                    # Its line budget is shared with the following text in the same box.
                    end_break = (scene or location in duel) and tr.endswith("~")
                    r = fit(tr, min(350, limit), len(s.split("\n")) + int(end_break))
                    if not r and not scene and location not in duel:
                        r = fit(tr, min(460, limit), len(s.split("\n")))
                if reviewed:
                    if not r or (not short and len(r) > len(s)):
                        print("OVER", location, len(s), len(s.split("\n")), tr)
                    else:
                        seen_revisions.add(location)
                if location in duel:
                    if not r or (not short and len(r) > len(s)):
                        print("MISS", location, len(s), len(s.split("\n")), tr)
                    else:
                        used.add(location)
                if (
                    hand
                    and not short
                    and (not r or len(r) > len(s))
                    and (scene or en in manual)
                ):
                    print("skipped", v[j - 1], en[:34], tr[:40], len(s))
                if not r or (not short and len(r) > len(s)):
                    return t
                if puzzle and re.match(r"^(?:middle|left|right)\b", en, re.I):
                    order.append((en, r))
                a = m.start() + t.index(s)
                b = a + len(s)
                segments.append((location, en, r, hand, a, b))
                if reviewed:
                    ranges.append((a, b))
                count["manual" if hand else "auto"] += 1
                start = t.index(s)
                # Pad the final field inside its original allocation. Keys and tags do not move.
                return (
                    t[:start]
                    + (
                        we(r[:-1]).decode("latin1").ljust(len(s) - 1) + "\n"
                        if r.endswith("\n")
                        else (raw if short else we(r)).decode("latin1").ljust(len(s))
                    )
                    + t[start + len(s) :]
                )

            v[j] = re.sub(r"[^<>]+|<[^>]*>", replace, v[j])
            if ranges:
                v[j] = reflow_message(orig[j], v[j], ranges)
            for loc, en, r, hand, a, b in segments:
                if (
                    loc in revisions
                    and r not in short_items
                    and r not in compact
                    and r != "Карта"
                    and not loc.startswith("global/mapshop_name_")
                ):
                    visible = v[j][a:b].rstrip(" ")
                    rr = list(r.rstrip("\n"))
                    for i, ch in enumerate(visible[: len(rr)]):
                        if ch in " \n":
                            rr[i] = ch
                    r = "".join(rr) + ("\n" if visible.endswith("\n") else "")
                record_text("R8PP01", loc, en, r, hand)
            if puzzle:
                print("order", v[j - 1], len(order))
                check_order(order)
            assert not dedicated, (v[j - 1], dedicated)
            assert len(v[j]) == len(orig[j]) and re.findall(
                "<[^>]*>", v[j]
            ) == re.findall("<[^>]*>", orig[j])
            if orig[j] != v[j]:
                count["entries"] += 1
        out = dest / "msg" / "UK" / f.name
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes("\0".join(v).encode("latin1"))
        assert len(out.read_bytes()) == len(f.read_bytes()) and v[::2] == orig[::2]
        logs[f.name] = sum(a != b for a, b in zip(v, orig))
    assert compact_count == {
        "Луиджи": 2,
        "Назад": 3,
        "Карта": 49,
        "Пиксл": 1,
        "Держи": 1,
    }, compact_count
    assert set(revisions) == seen_revisions, len(set(revisions) - seen_revisions)
    assert len(revisions) >= 4361 and not count["auto"]
    print("Gates", gates, "Duel lines", len(used))
    assert set(duel) == used, set(duel) - used
    print(count, logs)
    Path("out/wii.json").write_text(
        json.dumps(dict(counts=count, changed=logs), indent=2)
    )


if __name__ == "__main__":
    build()
