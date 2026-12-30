from detect import *
from contact import messages, cparts

rev = {ch: i for i, ch in ctable.items()}
rev["-"] = 0x53
cc = {c: 16 + i for i, c in enumerate(codes)}


def cencode(t):
    return bytes(cc[c] if c in cc else rev[same.get(c, c)] for c in t)


def cfont(n):
    buf = data(n)
    px = imgtiles(rgc(buf[:-16]))
    for ch, num in cc.items():
        glyph16 = np.zeros((16, 16), np.uint8)
        glyph16[3:12, 1:6] = glyph(ch, 9)
        if n == 3799:
            edge = np.maximum.reduce(
                [
                    np.roll(glyph16, (y, x), (0, 1))
                    for y in range(-1, 2)
                    for x in range(-1, 2)
                ]
            )
            glyph16 = np.where(glyph16, 1, edge * 8)
        else:
            glyph16 *= 5
        x = num % 16 * 16
        y = num // 16 * 16
        px[y : y + 16, x : x + 16] = glyph16
    ar = px.reshape(32, 8, 32, 8).transpose(0, 2, 1, 3).reshape(-1, 2)
    return buf[:48] + np.uint8(ar[:, 0] + ar[:, 1] * 16).tobytes() + buf[-16:]


def lab_heading(g, start):
    block = 3560
    original = data(block)
    assert original[:4] == b"RGCN" and original[28] == 3 and len(original) == 32832
    # The upper row contains the antenna, lab heading and date. Use the same
    # white foreground and single-pixel drop shadow as the original heading.
    sheet = imgtiles(rgc(original[:-16])).copy()
    title = sheet[5:13, 69:133]
    assert set(np.unique(title)) == {0, 1, 15}
    title[:] = 0
    for i, ch in enumerate("ЛАБОРАТОРИЯ"):
        x = i * 6 - int(i > 5)
        title[:7, x:x+5] = glyph(ch, 7) * 15
    title[1:, 1:] = np.maximum(title[1:, 1:], (title[:-1, :-1] == 15).astype(np.uint8))
    # Keep the last column inside the original bounds.
    for y in range(2):
        for x in range(8, 17):
            tile = sheet[y*8:y*8+8, x*8:x*8+8]
            packed = np.uint8(tile[:, ::2] + 16 * tile[:, 1::2]).tobytes()
            offset = start + ptr[block][0] + 48 + (y * 32 + x) * 32
            g.change("lab/%d/%d" % (x, y), offset, offset + 32, packed)
    g.count["lab_heading"] += 1


def terminal_font(g, start):
    # The save terminal stores one 8x8, 4-bit tile per glyph in the second bank.
    block = 3184
    old = data(block)
    assert old[:4] == b"RGCN" and old[28] == 3 and len(old) == 32832
    for ch, num in cc.items():
        off = 48 + (256 + num) * 32
        grid = np.full((8, 8), 2, np.uint8)
        grid[1:, :7] = np.where(glyph(ch, 7)[:, [0, 1, 1, 2, 3, 3, 4]], 1, 2)
        packed = np.uint8(grid[:, ::2] + 16 * grid[:, 1::2]).tobytes()
        slot = start + ptr[block][0] + off
        g.change("terminal/" + str(num), slot, slot + 32, packed)
        g.count["terminal_glyphs"] += 1


dictionary = """New Game|С начала
Yes|Да
No|Нет
Empty|Пусто
Delete?|Стереть?
Really?|Точно?
Erasing data...|Удаление...
Saving... Do not power OFF or remove the Game Card.|Идёт запись. Не выключайте DS и не вынимайте карту.
Weapons|Оружие
Food|Еда
Other|Ещё
Equipped Decal|Наклейка
Techniques|Приёмы
Equip this weapon?|Взять оружие?
Equip the weapon?|Взять оружие?
Discard this decal?|Убрать наклейку?
Stick the decal here?|Приклеить сюда?
Change this decal?|Сменить наклейку?
It worked.|Готово.
It didn't work...|Не вышло...
Eat this?|Съесть?
Buy it?|Купить?
Sell it?|Продать?
Thanks.|Спасибо.
He can't equip it!|Ему это не надеть!
Unable to connect to the Nintendo WFC.|Нет связи с Nintendo WFC.
Press START or the Touch Screen!|Нажми START или коснись экрана!
On a civilized planet abounding in nature...|На цветущую обитаемую планету...
A spaceship crashes unexpectedly.|вдруг падает космический корабль.
What damage will these "cells" cause?|Чем опасны эти "ячейки"?
Ouch!|Ой!
Huh? ...Wait a minute.|А? Погоди-ка...
Hey! Can you hear me? Do that again!|Эй! Ты меня слышишь? Повтори!
Hmmm... I must have imagined it.|Хм... Наверное, показалось.
Aha! There really IS someone out there!|Ага! Там и правда кто-то есть!
Er... hello?|Эй... Привет!
Save?|Запись?
Yes.|Да.
No.|Нет.
Climb into bed?|Лечь спать?
This island is beautiful!|Какой красивый остров!
Get away!|Уходи!
Go away!|Уходи!
Stay away from me!|Не подходи ко мне!
Respect your elders!|Слушайся старших!
Hey, you!|Эй, ты!
I know you can hear me.|Ты меня слышишь.
You're right there!|Ты же рядом!
What?|Что?
Oh!|О!
Now Saving...Don't turn OFF power or remove Game Card.|Запись... Не выключайте DS и не вынимайте карту."""
manual = dict(l.split("|") for l in dictionary.splitlines())


manual.update(
    {
        "Right now I'm drying my laundry.": "Сейчас я сушу бельё.",
        "I'm not sure about the food here, though.": "Вот только еда тут так себе.",
        "I'm training.": "Тренируюсь.",
        "Ingredients": "Ингредиенты",
        "Aegis": "Эгида",
        "Topaz": "Топаз",
        "Hmm...": "Хм...",
        'Tech is available when wearing the "': 'Приём доступен в наряде "',
        "Dragon": "Дракон",
        "Habara": "Хабара",
        "Ft. Eagle": "Форт Игл",
        "Water": "Вода",
        "ahem": "кхм",
        "bread": "хлеб",
        "It's a": "Это",
        "Frank Beale": "Фрэнк Бил",
        "What!?": "Что?!",
        "Earth": "Земля",
        "chicken": "курица",
        "...Hm?": "...Хм?",
        "Hm?": "Хм?",
        "Thank you.": "Спасибо.",
        "dough": "тесто",
        "diamonds": "алмазы",
        "Akumojo Castle": "Замок Акумоджо",
        "Shadow Thief": "Вор теней",
        "Emerald": "Изумруд",
        "Sapphire": "Сапфир",
        "Diamond": "Алмаз",
        "spices": "специи",
        "Lettuce": "Салат",
        "Tomatoes": "Помидоры",
        "...What?": "...Что?",
    }
)


manual.update(
    {
        "Delete? F": "Убрать? F",
        "Really? F": "Точно? F",
        "Could not read data. Power": "Ошибка чтения. Выключи DS",
        "OFF and retry DS Card.": "и вставь карту заново.",
        "Delete file? All data will": "Стереть запись? Данные",
        "be permanently erased.": "исчезнут навсегда.",
        "No, seriously. Like": "Точно стереть?",
        "forever. We mean it.": "Это навсегда.",
        "Saving... Do not power OFF or remove the Game Card.": "Запись... Не выключай DS и не вынимай карту.",
        "Could not save data. Power": "Сбой записи. Выключи DS",
        "OFF and reinsert DS Card.": "и вставь карту заново.",
    }
)


# Keep personal names, logos, companies, blank lines and control codes intact.
# The same producer heading occurs more than once.
CREDITS = {
    "PRODUCER": "ПРОДЮСЕР",
    "DIRECTOR and": "РЕЖИССУРА И",
    "GAME DESIGN SCENARIO": "ДИЗАЙН, СЦЕНАРИЙ",
    "PLANNING and SCRIPT WRITER": "ЗАМЫСЕЛ И СЦЕНАРИЙ",
    "SCRIPT WRITER": "СЦЕНАРИЙ",
    "MAIN PROGRAMMER": "ГЛ. ПРОГРАММИСТ",
    "OBJECT and BATTLE": "ОБЪЕКТЫ И БОИ",
    "PROGRAMMER": "КОД",
    "SCRIPT SYSTEM PROGRAMMER": "ПРОГРАММИСТ СЦЕНАРИЕВ",
    "INTERFACE PROGRAMMER": "КОД ИНТЕРФЕЙСА",
    "WORLDMAP PROGRAMMER": "КОД КАРТЫ МИРА",
    "WI-FI CONNECTION RESEARCH": "ИССЛЕДОВАНИЕ WI-FI",
    "WI-FI CONNECTION": "СВЯЗЬ ПО WI-FI",
    "MENU PROGRAMMERS": "КОД МЕНЮ",
    "CHARACTER GRAPHICS": "ГРАФИКА ГЕРОЕВ",
    "MONSTER GRAPHICS": "ГРАФИКА МОНСТРОВ",
    "BG GRAPHICS": "ФОНЫ",
    "MAP DESIGN": "КАРТЫ",
    "SOUND": "ЗВУК",
    "MAIN CHARACTER DESIGN": "ДИЗАЙН ГЛАВНОГО ГЕРОЯ",
    "EXECUTIVE PRODUCER": "ИСП. ПРОДЮСЕР",
    "WEBSITE DESIGN": "ДИЗАЙН САЙТА",
    "INSTRUCTION MANUAL DESIGN": "ДИЗАЙН РУКОВОДСТВА",
    "PRODUCTION STAFF": "КОМАНДА ПРОЕКТА",
    "ARTWORK": "РИСУНКИ",
    "SPECIAL THANKS": "БЛАГОДАРИМ",
    "ENGLISH VERSION BY": "АНГЛИЙСКАЯ ВЕРСИЯ",
    "VP of PRODUCTION": "ПРОИЗВОДСТВО",
    "BUSINESS DEVELOPMENT": "РАЗВИТИЕ БИЗНЕСА",
    "PROJECT LEAD": "РУКОВОДИТЕЛЬ",
    "PROJECT COORDINATOR": "КООРДИНАТОР ПРОЕКТА",
    "ASSISTANT MARKETING": "ПОМОЩНИК ПО РЕКЛАМЕ",
    "PR MANAGER": "ПИАР",
    "LOCALIZATION EDITOR": "РЕДАКТОР ПЕРЕВОДА",
    "QA LEADS": "ГЛ. QA",
    "QA TESTERS": "ТЕСТЕРЫ",
    "Presented by Atlus USA": "Atlus USA представляет",
}


def credits(g, start, j, x, raw):
    pos = 0
    for row in raw.split(b"\xff"):
        label = decode(row).replace("{53}", "-").removesuffix("{55}")
        word = CREDITS.get(label)
        if word:
            n = len(label)
            new = cencode(word)
            assert len(new) <= n, (label, word, n)
            assert row[:n] == cencode(label)
            off = start + x + pos
            g.change("credits/%d" % j, off, off + n, new.center(n, b"\x0f"))
            record_text("ACOE", f"2070/{j}/{pos}", label, word, True)
            g.count["manual"] += 1
            g.count["credits"] += 1
        pos += len(row) + 1
    assert pos == len(raw) + 1


# Bonuses in 2076 use separate glyphs for signs, percentages and values.
# Translate only printable runs, keeping even the short minute/second suffixes.
STATS = {
    "HP": "ОЗ",
    "Attack": "Атака",
    "Defense": "Защита",
    "HP restored": "ОЗ восст.",
    "Parry": "Блок",
    "Stun": "Шок",
    "ArmorBreak": "Пробитие",
    "Critical hit": "Крит. удар",
    "damage to undead": "урона нежити",
    "damage to winged": "урона крылатым",
    "damage to humans": "урона людям",
    "damage to animals": "урона зверям",
    "damage to aliens": "урона пришельцам",
    "damage to elemental": "урона элементалям",
    "damage to machines": "урона машинам",
    "Item drop rate": "Шанс добычи",
    "Smash hit": "Сокруш.",
    "Drain": "Отток",
    "Fishing": "Рыбалка",
    "Cooking": "Готовка",
    "Stealing": "Кража",
    "Lockpicking": "Взлом",
    "Cures Stun": "Снять шок",
    "Cures Fear": "Без страха",
    "Cures Sleep": "Пробуждение",
    "Cures Poison": "Снять яд",
    "Cures Burn": "От ожога",
    "Cures Frozen": "Отогреть",
    "Cures Silence": "Вернуть голос",
    "Cures Curses": "От проклятий",
    "Stamina": "Силы",
    "Digestion time": "Переваривание",
    "m": "м",
    "s": "с",
    "He can't eat that.": "Он это не съест.",
    "Offense": "Атака",
    "Average Joes": "Обыватель",
    "Monks": "Монах",
    "Firemen": "Пожарн.",
    "Drivers": "Шофёр",
    "Pilots": "Пилот",
    "Fishermen": "Рыбак",
    "Chefs": "Повар",
    "Thieves": "Вор",
    "only.": "нужен",
}


def bonuses(g, base, j, x, old):
    for match in re.finditer(rb"[\xb0-\xc9\xd0-\xe9\x04\x0f\xce]+", old):
        s = decode(match[0]).strip()
        if not s:
            continue
        tr = STATS[s]
        start = match.start() + len(match[0]) - len(match[0].lstrip(b"\x0f"))
        assert old[start : start + len(s)] == cencode(s)
        val = cencode(tr)
        assert len(val) <= len(s), (j, s, tr)
        a = base + x + start
        g.change(f"2076/{j}", a, a + len(s), val.ljust(len(s), b"\x0f"))
        record_text("ACOE", f"2076/{j}/{start}", s, tr, True)
        g.count["manual"] += 1
        g.count["parts"] += 1
        g.count["bonuses"] += 1


def build():
    g = Game("ACOE")
    start = g.info["FILEDATA.BIN"][0]
    mt = readmt("contactmt.txt")
    mt.update(readmt("mt.txt"))
    terminal_font(g, start)
    lab_heading(g, start)
    for k in (3795, 3799):
        a, n = ptr[k]
        g.change("font/%d" % k, start + a, start + a + n, cfont(k))
    for i, j, x, end, t in messages():
        if i == 2076:
            bonuses(g, start + ptr[i][0], j, x, data(i)[x:end])
            continue
        old = data(i)[x:end]
        if i == 2070 and 21 <= j <= 34:
            credits(g, start + ptr[i][0], j, x, old)
            continue
        # These are English in-word hyphens, not engine delimiters.
        if i == 2073 and j in (18, 27):
            for ix in (105, 324) if j == 18 else (360,):
                assert old[ix] == 0x53
                q = start + ptr[i][0] + x + ix
                g.change("2073/hyphen", q, q + 1, b"\x0f")
        # token positions in the encoded record
        # In item descriptions, 0x53 is a printable hyphen joining words.
        # Keep the separate recipe delimiters and the icon prefix in slot 123.
        join = i == 2072 and j < 240 and j != 123
        pattern = (
            rb"[\xb0-\xc9\xd0-\xe9\x03\x04\x09\x0a\x0f\xce\xcf\xff\x53]+"
            if join
            else rb"[\xb0-\xc9\xd0-\xe9\x03\x04\x09\x0a\x0f\xce\xcf\xff]+"
        )
        for m in re.finditer(pattern, old):
            text = decode(m[0]).replace("{53}", "-")
            s = clean(text)
            if not re.search("[a-zA-Z]{2}", s) or not s:
                continue
            g.count["parts"] += 1
            fixes = (
                {
                    (18, 86): "Модуль Единого",
                    (18, 106): "Наноуправления.",
                    (20, 238): "Я сделал",
                    (20, 262): "метку Моти",
                    (20, 326): "Жми на",
                    (20, 335): "метку Моти",
                    (20, 347): "и",
                    (20, 351): "зови",
                    (20, 364): "на помощь",
                    (20, 464): "Вот что",
                    (20, 504): "умеет.",
                    (27, 23): "км на северо-запад",
                    (27, 425): 'Выбери "Кальдоак" на глобусе...',
                }
                if i == 2073
                else {}
            )
            if ru := editor("ACOE", s):
                manual[s] = ru
            tr = manual.get(s, mt.get(s, ""))
            scoped = fixes.get((j, m.start()))
            if scoped:
                tr = scoped
            if not scoped and s not in manual and not usable(s, tr):
                continue
            lead = text[: len(text) - len(text.lstrip())]
            tail = text[len(text.rstrip()) :]
            if i == 2074 and s == "No" and lead == " ":
                lead = ""
            width = max(7, max(map(len, text.split("\n"))))
            rows = wrap_ru(tr, width, break_long_words=False, break_on_hyphens=False)
            if (
                len(rows) > len(text.strip().split("\n"))
                or max(map(len, rows), default=0) > width
            ):
                continue
            try:
                raw = cencode(lead + "\n".join(rows) + tail)
            except KeyError:
                continue
            if len(raw) > len(m[0]):
                continue
            raw = raw.ljust(len(m[0]), b"\x0f")
            a = start + ptr[i][0] + x + m.start()
            g.change("%d/%d" % (i, j), a, a + len(raw), raw)
            record_text(
                "ACOE",
                f"{i}/{j}/{m.start()}",
                s,
                "\n".join(rows),
                bool(scoped) or s in manual,
            )
            g.count["manual" if scoped or s in manual else "auto"] += 1
    g.write()


if __name__ == "__main__":
    build()
