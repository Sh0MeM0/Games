"""Сравнение двух локальных копий одной игры после установки 0.8 и 0.9."""
from pathlib import Path
import argparse
import hashlib
import json
import re
import struct
import sys


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def fat(data):
    start, size = struct.unpack_from("<II", data, 72)
    require(start + size <= len(data), "Таблица файлов вне образа")
    return start, list(struct.iter_unpack("<II", data[start:start+size]))


def read_status(blob):
    """Распаковать 85 пар тайлов по таблице A7 без чтения соседних данных."""
    require(blob[:4] == b"A7\0U", "Заголовок A7")
    table = struct.unpack_from(">86I", blob, 4)
    offsets = table[1:] + table[:1]
    require(offsets[0] == 348 and offsets[-1] + 4 < len(blob), "Границы A7")
    require(struct.unpack_from(">H", blob, offsets[-1]+2)[0] == 64, "Размер блока A7")
    dictionary = blob[offsets[-1]+4:]
    text = bytearray()
    for start, end in zip(offsets, offsets[1:]):
        require(start < end <= offsets[-1], "Порядок блоков A7")
        block = blob[start:end]
        i, size = 0, len(text)
        while i < len(block):
            op = block[i]
            i += 1
            if op & 128:
                n = (op & 127) + 1
                text.extend(block[i:i+n])
                i += n
            else:
                require(i < len(block), "Неполная ссылка A7 в конце блока")
                position = (op & 3)*256 + block[i]
                i += 1
                n = (op >> 2) + 3
                require(position + n <= len(dictionary), "Ссылка за пределами словаря A7")
                text.extend(dictionary[position:position+n])
        require(i == len(block) and len(text) == size+64, "Длина блока A7")
    return offsets, text


def check_status(old, new):
    area = slice(0xDEBB90, 0xDECB4F)
    a, left = read_status(old[area])
    b, right = read_status(new[area])
    require(a == b, "Изменились адреса графических блоков")
    labels = [(10, 23), (26, 31), (34, 39), (42, 47), (50, 54),
              (58, 68), (74, 79), (87, 93), (94, 111), (131, 144),
              (145, 150), (153, 158)]
    editable = {i for start, end in labels for i in range(start, end)}
    for tile in range(170):
        if tile not in editable:
            pos = slice(tile*32, tile*32 + 32)
            require(left[pos] == right[pos], f"Изменён защищённый тайл {tile}")


def messages(data):
    """Проверить поток LZ40, границы указателей и завершение UTF-16LE."""
    require(data[0] == 64, "Неверная сигнатура LZ40")
    limit = int.from_bytes(data[1:4], "little")
    i = 4
    raw = bytearray()
    while len(raw) < limit:
        mask = -data[i] & 255
        i += 1
        for bit in reversed(range(8)):
            if len(raw) == limit:
                break
            if not (mask & (1 << bit)):
                raw.append(data[i])
                i += 1
                continue
            word, = struct.unpack_from("<H", data, i)
            i += 2
            n = word & 15
            distance = word >> 4
            if n == 0:
                n = 16 + data[i]
                i += 1
            elif n == 1:
                n = 272 + struct.unpack_from("<H", data, i)[0]
                i += 2
            require(0 < distance <= len(raw) and len(raw)+n <= limit, "Границы LZ40")
            for _ in range(n):
                raw.append(raw[-distance])
    size, = struct.unpack_from("<I", raw)
    require(8 <= size < len(raw) and size % 4 == 0, "Размер таблицы сообщений")
    offsets = list(struct.unpack_from(f"<{size//4}I", raw))
    require(offsets[-1] == 0xFFFFFFFF, "Конец таблицы сообщений")
    offsets[-1] = len(raw)
    records = []
    for a, b in zip(offsets, offsets[1:]):
        require(size <= a < b <= len(raw) and not (a%2 or b%2), "Смещение сообщения")
        require(raw[b-2:b] == b"\0\0", "Пропущен конец сообщения")
        records.append(raw[a:b-2].decode("utf-16le"))
    return records


def check_messages(old, new, info):
    commands = re.compile(r"[\uf008\uf009\uf00c\uf00e\uf015\uf017\uf01c\uf022\uf024][\s\S]|\uf023[\s\S]{2}|[\uf000-\ufaff]")
    total = 0
    for start, end in info["ranges"]:
        a, b = messages(old[start:end]), messages(new[start:end])
        require(len(a) == len(b), "Не совпало число сообщений Dark Dawn")
        for before, after in zip(a, b):
            if before == after:
                continue
            total += 1
            x, y = commands.findall(before), commands.findall(after)
            if "\uf016" in x or "\uf016" in y:
                require(x == y and before.count("\n") == after.count("\n"), "Команды выбора")
            require([v for v in x if v != "\uf001"] == [v for v in y if v != "\uf001"],
                    "Нарушена последовательность команд Dark Dawn")
    require(total == 73, "Число исправленных сообщений Dark Dawn")


def check(old, new, info):
    require(len(old) == len(new) == info["size"], "Размер игры изменился")
    require(sha(old) == info["sha256_08"], "Не совпала сумма версии 0.8")
    if "file_ids" in info:
        base, before = fat(old)
        other, after = fat(new)
        require(base == other and len(before) == len(after) == info["files"],
                "Изменились адрес или размер таблицы файлов")
        allowed = set(info["file_ids"])
        endings = set(info["end_changed"])
        for i, ((a, b), (x, y)) in enumerate(zip(before, after)):
            require(a == x and x <= y <= len(new), f"Смещено начало или повреждён размер файла {i}")
            require((y != b) == (i in endings), f"Неожиданная длина файла {i}")
            require((old[a:b] != new[x:y]) == (i in allowed), f"Неожиданное содержимое файла {i}")
    if info["id"] == "AFXP":
        check_status(old, new)
    if info["id"] == "BO5E":
        check_messages(old, new, info)
    if info["id"] == "YBSJ":
        for block, text, end in info["soma_blocks"]:
            header = 16 if struct.unpack_from("<I", old, block+4)[0] else 64
            start = block + header
            require(start < text < end and (text - start) % 16 == 0,
                    "Границы блока Soma Bringer")
            for row in range(start, text, 16):
                require(old[row:row+4] == new[row:row+4] and
                        old[row+12:row+16] == new[row+12:row+16],
                        "Изменены служебные поля строки Soma Bringer")
                require(old[row+4:row+12] == new[row+4:row+12], "Сдвиг строки Soma Bringer")
                for pointer in (row+4, row+8):
                    target = block + struct.unpack_from("<I", new, pointer)[0]
                    require(text <= target < end and new.find(b"\0", target, end) >= 0,
                            "Повреждён указатель Soma Bringer")
    cursor = total = 0
    for start, end in info["ranges"]:
        require(cursor <= start < end <= len(new), "Ошибочный диапазон проверки")
        if old[cursor:start] != new[cursor:start]:
            i = next(i for i in range(cursor, start) if new[i] != old[i])
            raise ValueError(f"Изменение вне разрешённых областей по адресу 0x{i:X}")
        total += sum(a != b for a,b in zip(old[start:end], new[start:end]))
        cursor = end
    require(old[cursor:] == new[cursor:], "Изменился конец файла вне разрешённых областей")
    require(total == info["changed_bytes"], "Не совпало число изменённых байтов")
    require(sha(new) == info["sha256_09"], "Не совпала сумма версии 0.9")
    return total


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("v08", type=Path)
    parser.add_argument("v09", type=Path)
    args = parser.parse_args()
    table = Path(__file__).resolve().parent / "checks" / "update.json"
    records = json.loads(table.read_text(encoding="utf-8"))["games"]
    old = args.v08.read_bytes()
    new = args.v09.read_bytes()
    digest = sha(old)
    info = next((i for i in records if i["sha256_08"] == digest), None)
    require(info, "Первым файлом должна быть игра с переводом 0.8")
    total = check(old, new, info)
    print(info["id"], "0.8 → 0.9. Изменено байтов", total)
    if "file_ids" in info:
        print("Проверено адресов файлов DS", info["files"])
    print("Суммы совпали. За пределами указанных диапазонов отличий нет.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, IndexError, struct.error) as error:
        print("Проверка не пройдена.", error, file=sys.stderr)
        sys.exit(1)
