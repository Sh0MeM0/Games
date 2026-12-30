from common import *
from battles import local

names = {
    "Shu": "Шу",
    "Zola": "Зола",
    "Szabo": "Сабо",
    "Marumaro": "Марумаро",
    "Jiro": "Дзиро",
    "Kluke": "Клюк",
    "Fushira": "Фусира",
    "Nene": "Нэнэ",
    "Himiko": "Химико",
    "Sahlia": "Салия",
    "Yasato": "Ясато",
    "Tora": "Тора",
    "Jibral": "Джибрал",
    "King Jibral": "Царь Джибрал",
    "Mira": "Мира",
    "Toripo": "Торипо",
    "Maro": "Маро",
}


def table(en, ru):
    a = en.split("|")
    b = ru.split("|")
    assert len(a) == len(b), (len(a), len(b))
    names.update(zip(a, b))


table(
    "Wait|Separate|will wait a turn.|Begin Battle!|Map Skills|Use map skill|Search|Search was successful!|Search failed!|Found Items|Gold|Free Battle|Travel Journal|Time|Medallions|Battle Record|Treasure box|Monster Record|Quests Done|Menu|Stats|Class 1|Class 2|Skills|Equipment|HP|Atk|Def|Mag Atk|Mag Def|Atk Spd|Mag Spd|Range|Mov Spd|Movement|Status|Confirm Status|Party|Switch party members|Move|Move to a party|Select a unit|Select a skill slot|Action|Select an action|Heal|Attack|Support|Select item|Equip|Select unit|Select equipment|Shadow|Prism|Select Prism|Select Item",
    "Ждать|Отделить|пропустит ход.|Начать бой!|На карте|Навык карты|Поиск|Поиск удался!|Не найдено!|Находки|Злато|Вольный бой|Дневник|Время|Медальоны|Итоги боёв|Сундук|Бестиарий|Задания|Меню|Данные|Класс 1|Класс 2|Умения|Снаряжение|ОЗ|Атк|Защ|Маг. ат|Маг. ЗЩ|Ск. ат.|Ск. маг|Радиус|Скор.|Движение|Статус|Статус бойца|Отряд|Сменить бойцов|Идти|В отряд|Кого выбрать?|Ячейка умения|Приказ|Выбор действия|Лечить|Атака|Помощь|Предмет|Надеть|Выбор цели|Снаряжение|Тень|Призма|Выбор призмы|Предмет",
)
table(
    "None|Medicine|Mega Medicine|Ultra Medicine|Revive|Enhance|Key Items|Mag Heal|Mag Support|Ear|Arm|Neck|Fngr|Machine Hill|Den of Light|Yes|No|Back|Cancel|Save|Load|Continue|New Game|Victory|Defeat|Items|Item|Normal|Fire|Water|Wind|Earth|Light|Dark|Sword|Shield|Magic|Boss|Enemy|Open|Close|Start|Okay|End|Confirm|Target|Battle|Attack!|Help|Change|Skill|Level|Pause|Options|Settings|Resume|Quit|Retry|Escape|Damage|Fireball|Defense|Sword Slash|Dragon|Blue Dragon|Treasure|Monster|Robot|Robots|Map|Leader|Allies|Ally|Enemies",
    "Нет|Зелье|Мегазелье|Суперзелье|Оживить|Усилить|Ключевые|Маг. леч.|Маг. помощь|Ухо|Рука|Шея|Палец|Холм машин|Логово света|Да|Нет|Назад|Отмена|Запись|Чтение|Далее|Новая игра|Победа|Провал|Вещи|Вещь|Норма|Огонь|Вода|Ветер|Земля|Свет|Тьма|Меч|Щит|Магия|Босс|Враг|Откр.|Закр.|Старт|Да|Конец|Принять|Цель|Бой|В атаку!|Совет|Смена|Навык|Уровень|Пауза|Опции|Настройки|Далее|Выход|Снова|Побег|Урон|Огнешар|Защита|Удар меча|Дракон|Синий дракон|Клад|Монстр|Робот|Роботы|Карта|Лидер|Друзья|Друг|Враги",
)


def story_replacements():
    items = {}
    data = [
        "Зола, а где Тень?",
        "Она исчезла где-то здесь...",
        "У неё было три головы, да?",
        "Леди Зола!",
        "А? Шу, ты цел?",
        "Ох, Марумаро!",
        "Что?",
        "Шу, отпусти.",
        "Зола, ты слишком уж балуешь Марумаро.",
        "Всё как всегда.",
        "Сабо, ты тоже на стороне Марумаро?",
        "Я на стороне леди Золы, а не Марумаро.",
        "Король Джибрал восстановил меня и дал мне вторую жизнь.",
        "В благодарность я буду защищать его и леди Золу, пока я в строю.",
        "А сейчас нам пора начать расследование. Не мешайте.",
        "Пусти! Отпусти! Я сказал, отпусти!",
        "Сабо.",
        "Да.",
        "Полегче.",
    ]
    for f, i, a, b, t in bmsgs():
        if f.stem == "mes_area_01" and i <= 16:
            for m, s in parts(t):
                if s not in names and data:
                    items[s] = data.pop(0)
    items.update(
        {
            "Hey Shu. Are you okay?": "Шу, ты в порядке?",
            "Shu! Are you okay?!": "Шу! Ты цел?!",
            "Each stage is set with a losing condition.": "У каждого этапа есть условие поражения.",
            "The BGM will change to let the user know when units are in a critical state.": "Когда бойцам грозит смертельная опасность, музыка меняется.",
            "Let's go!": "Вперёд!",
            "I can still fight.": "Я ещё могу драться.",
            "What?": "Что?",
            "What?!": "Что?!",
            "Hey!": "Эй!",
            "Hey, Shu!": "Эй, Шу!",
            "Thank you.": "Спасибо.",
            "Good luck!": "Удачи!",
            "I see.": "Ясно.",
            "I know.": "Знаю.",
            "Sorry.": "Прости.",
            "Yes.": "Да.",
            "Huh?": "А?",
            "Wow...": "Ух ты...",
            "I understand.": "Понимаю.",
            "Let's get going!": "Пора в путь!",
        }
    )
    return items


def story_field(rows, field):
    """Padding is parsed too. Length 46 hung the scripted encounter with Szabo."""
    size = len(field)
    # The longest line in these dialogue slots in the original has 39 units.
    # Split very short translations that need padding across multiple lines.
    rows = list(rows)
    if size > 40 * len(rows) - 1:
        import itertools

        text = " ".join(rows)
        separators = [i for i, c in enumerate(text) if c == " "]
        best = None
        for split in itertools.combinations(separators, size // 40):
            positions = (-1, *split, len(text))
            lines = [text[a + 1 : b] for a, b in zip(positions, positions[1:])]
            if max(map(len, lines)) > 31:
                continue
            score = (
                sum(
                    bool(
                        re.search(
                            r"(?i)\b(?:в|с|к|у|и|о|а|не|на|под|от|из|но|для|за|по|до|со|во)$",
                            line,
                        )
                    )
                    for line in lines[:-1]
                ),
                sum(len(line) ** 2 for line in lines),
            )
            if best is None or score < best[0]:
                best = score, lines
        if best is None:
            raise ValueError(("Не хватает строк", rows, size))
        rows = best[1]
    assert len(rows) <= 3
    # Allocate spaces immediately before line breaks, never after the control.
    parts = [enc(row) for row in rows]
    pad = size - sum(map(len, parts)) - len(parts) + 1
    assert pad >= 0
    for limit in (36, 39):
        for i in reversed(range(len(parts))):
            used = min(pad, max(0, limit - len(parts[i])))
            parts[i] += " " * used
            pad -= used
    out = "\ufff0".join(parts)
    assert pad == 0 and len(out) == size and max(map(len, parts)) <= 39
    return rows, out


# The speaker header counts UTF-16 cells, even when a name could fit in pixels.
# These unused NFTR cells draw two short names in strips of seven pixels.
COMPACT_NAMES = {
    "Jiro": ("Дзиро", (209, 210, 211, 212)),
    "Jibral": ("Джибрал", (213, 214, 216, 217, 218, 219)),
}
SPEAKERS = {
    "Marumira": "Марумира",
    "Marutora": "Марутора",
    "King Jibral": "К. Джибрал",
    "Poo_Snake": "Змея Пу",
    "Poo Snake": "Змея Пу",
    "Nene Shadow": "Тень Нэнэ",
    "Silent Ku": "Тихий Ку",
    "Turbulent Mai": "Буйная Май",
    "Raging Kesu": "Ярый Кэсу",
    "Mural": "Панно",
    "Heat-Wave Sai": "Знойный Сай",
    "Servant Robo": "Робот-слуга",
    "Cortex": "Кортекс",
    "Research Robo": "Робот-учёный",
}


def speaker_font(path):
    font = Font(path)
    font.d = modfont(path)
    used = {ord(c) for f, i, a, b, t in bmsgs() for c in t}
    for key, (word, slots) in COMPACT_NAMES.items():
        assert len(key) == len(slots) and not (
            set(slots) & (used | set(codes.values()))
        )
        glyphs = []
        for c in word:
            z = glyph(c, 10)
            if word == "Дзиро" and c == "з":
                z = np.array(
                    [
                        [0, 0, 0],
                        [0, 0, 0],
                        [1, 1, 0],
                        [0, 0, 1],
                        [0, 1, 0],
                        [0, 0, 1],
                        [1, 1, 0],
                    ],
                    np.uint8,
                )[[0, 1, 1, 2, 2, 3, 4, 5, 5, 6]]
            glyphs.extend([z, np.zeros((10, 1), np.uint8)])
        strip = np.hstack(glyphs)
        assert strip.shape == (10, len(slots) * 7)
        for k, code in enumerate(slots):
            img = np.zeros((font.h, font.w), np.uint8)
            img[2:12, :7] = strip[:, 7 * k : 7 * k + 7] * 7
            font.put(code, img, [0, 7, 7])
            assert np.array_equal(font.get(code)[0], img)
    return font.d


def build():
    g = Game("YYBE")
    font = next(Path("YYBE").rglob("*.NFTR"))
    font_data = speaker_font(font)
    g.resource(font, font_data)
    mt = readmt("mt.txt")
    files = {}
    manual = story_replacements()
    manual.update(
        {
            "Give Strength": "Дать силу",
            "Conveys Shadow power to Nene.": "Передаёт силу Тени Нэнэ.",
            "Himiko!": "Химико!",
            "Sonic Boom": "Удар звука",
            "Nene!": "Нэнэ!",
            "Spear Thrust": "Укол копьём",
            "Chimera": "Химера",
            "Shadowus": "Мрак",
            "Flarus": "Пламя",
            "Waterus": "Потоп",
            "Windus": "Вихрь",
            "Groundus": "Разлом",
            "Multislash": "Шквал атак",
            "Double Attack": "Двойной удар",
            "Quick Attack": "Быстрый удар",
            "Power Attack": "Мощный удар",
            "Stab": "Укол",
            "Dragon Maniac Robo": "Робот-дракономан",
            "Sonic Generator": "Генератор звука",
            "Szabo!": "Сабо!",
            "Punch": "Удар",
            "Scissors": "Ножницы",
            "Rolling Crush": "Удар кувырком",
            "Windus Sword": "Меч вихря",
            "Healus": "Исцел.",
            "Regenerus": "Реген.",
            "Moon": "Луна",
            "Kronos": "Кронос",
            "Mecha Robo": "Мехаробот",
            "Made from stone.": "Из камня.",
            "Slightly increases weapon attack power.": "Чуть повышает силу удара оружием.",
            "Increases weapon accuracy.": "Повышает точность оружия.",
            "Decreases the time between attacks.": "Сокращает паузу между атаками.",
            "Maro!": "Маро!",
            "Sahlia?!": "Салия?!",
            "Entire Map": "Вся карта",
            "Straight Front": "Прямо вперёд",
            "Circular": "По кругу",
            "Explosion Front": "Взрыв впереди",
        }
    )
    farc = Path("YYBE/data/aikyo/aikyo_files.farc")
    a, b, _ = g.info[str(farc.relative_to("YYBE"))]
    p = g.d.index(font.read_bytes(), a, b)
    g.change("farc/bdp_us.NFTR", p, p + font.stat().st_size, font_data)

    from bdhud import sprites

    sprites(g, farc)

    # Skill labels have a fixed-size UTF-16 slot. Repeated labels must agree.
    labels = {}
    by_id = dict(
        (int(i), val)
        for i, val in (
            row.split(" ", 1)
            for row in Path("blue_skills.txt").read_text().splitlines()
        )
    )
    for f, i, a, b, t in bmsgs():
        if f.stem == "SkillMsg" and i in by_id:
            key = t.rstrip("\0")
            assert key and key not in labels
            labels[key] = by_id[i]
    assert len(labels) == len(by_id)
    for f, i, a, b, t in bmsgs():
        if f not in files:
            files[f] = bytearray(f.read_bytes())
        story = f.stem.startswith("mes_") or f.stem == "Tutorial"
        if not story and (
            "\x00" in t.rstrip("\0") or any(0xFFF1 <= ord(c) <= 0xFFFF for c in t)
        ):
            continue
        if f.stem == "SkillMsg" and i < 900 and t.rstrip("\0") in labels:
            source = t.rstrip("\0")
            label = labels[source]
            assert 0 < len(label) < len(t) and "\0" not in label, (i, label, len(t))
            assert all(c in abc or 32 <= ord(c) < 127 for c in label)
            files[f][a:b] = enc(label).ljust(len(t), "\0").encode("utf-16le")
            g.count["entries"] += 1
            g.count["skills"] += 1
            g.count["manual"] += 1
            g.count["parts"] += 1
            record_text("YYBE", f"{f}/{i}/0", source, label, True)
            continue
        out = t
        chosen = local(f, i, t)
        for m, s in reversed(list(parts(t))):
            if m.start() and t[m.start() - 1] in "\ufff2\ufff3\ufff4\ufff5\ufff6":
                continue
            speaker = False
            if (
                m.start()
                and t[m.start() - 1] == "\x00"
                and t[m.end() :].startswith("\0")
                and story
            ):
                speaker = True
                if s in COMPACT_NAMES:
                    word, slots = COMPACT_NAMES[s]
                    value = "".join(map(chr, slots))
                    assert len(value) == len(m[0]) and t[m.start() - 2] == chr(
                        len(value)
                    )
                    out = out[: m.start()] + value + out[m.end() :]
                    record_text("YYBE", f"{f}/{i}/{m.start()}", s, word, True)
                    g.count["parts"] += 1
                    g.count["manual"] += 1
                    g.count["compact_names"] += 1
                    continue
                if s not in names and s not in SPEAKERS:
                    continue
            title = not story and len(s) < 23
            g.count["parts"] += 1
            if ru := editor("YYBE", s):
                manual[s] = ru
            tr = chosen.get(s, manual.get(s, names.get(s)))
            if speaker and s in SPEAKERS:
                tr = SPEAKERS[s]
            hand = tr is not None
            if not hand:
                tr = mt.get(s, "")
                if not usable(s, tr):
                    continue
            if tr == "Лечить" and len(s) == 4:
                tr = "Леч."
            for src, dst in [
                ("Шуи", "Шу"),
                ("Сзабо", "Сабо"),
                ("Леди Золя", "Леди Зола"),
                ("Джибралл", "Джибрал"),
                ("Клюке", "Клюк"),
            ]:
                tr = tr.replace(src, dst)
            width = 31 if story else max(11, max(map(len, m[0].split("\ufff0"))))
            if title and "\ufff0" not in m[0]:
                width = max(width, len(s) + 1)
            rows = wrap_ru(tr, width, break_long_words=False, break_on_hyphens=False)
            if chosen and len(rows) > 3:
                print("rows", i, rows)
            if (
                not rows
                or len(rows) > (3 if story else m[0].count("\ufff0") + 1)
                or max(map(len, rows)) > width
            ):
                continue
            replacement = enc("\ufff0".join(rows))
            if story:
                if len(replacement) > len(m[0]):
                    if chosen:
                        print("over", i, s, tr)
                    continue
                rows, replacement = story_field(rows, m[0])
                out = out[: m.start()] + replacement + out[m.end() :]
            else:
                if (
                    len(replacement) > len(t) - 1
                    or m.start() != 0
                    or m[0] != t.rstrip("\0")
                ):
                    continue
                out = replacement.ljust(len(t), "\0")
            record_text("YYBE", f"{f}/{i}/{m.start()}", s, "\n".join(rows), hand)
            g.count["manual" if hand else "auto"] += 1
        if t != out:
            assert len(out) == len(t)
            assert [(j, c) for j, c in enumerate(out) if ord(c) >= 0xFFF1] == [
                (j, c) for j, c in enumerate(t) if ord(c) >= 0xFFF1
            ]
            files[f][a:b] = out.encode("utf-16le")
            g.count["entries"] += 1
    for f, buf in files.items():
        g.resource(f, buf)
    g.write()


if __name__ == "__main__":
    build()
