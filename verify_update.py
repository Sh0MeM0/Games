"""Сравнение двух локальных копий одной игры после установки 0.7 и 0.8."""
from pathlib import Path
import argparse
import hashlib
import json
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


def check(old, new, info):
    require(len(old) == len(new) == info["size"], "Размер игры изменился")
    require(sha(old) == info["sha256_07"], "Не совпала сумма версии 0.7")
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
    require(sha(new) == info["sha256_08"], "Не совпала сумма версии 0.8")
    return total


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("v07", type=Path)
    parser.add_argument("v08", type=Path)
    args = parser.parse_args()
    table = Path(__file__).resolve().parent / "checks" / "update.json"
    records = json.loads(table.read_text(encoding="utf-8"))["games"]
    old = args.v07.read_bytes()
    new = args.v08.read_bytes()
    digest = sha(old)
    info = next((i for i in records if i["sha256_07"] == digest), None)
    require(info, "Первым файлом должна быть игра с переводом 0.7")
    total = check(old, new, info)
    print(info["id"], "0.7 → 0.8. Изменено байтов", total)
    if "file_ids" in info:
        print("Проверено адресов файлов DS", info["files"])
    print("Суммы совпали. За пределами указанных диапазонов отличий нет.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, IndexError, struct.error) as error:
        print("Проверка не пройдена.", error, file=sys.stderr)
        sys.exit(1)
