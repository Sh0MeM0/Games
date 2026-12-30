"""Проверка двух локальных файлов без записи на диск. Нужен Python 3.9+."""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import sys
import zlib


def check(ok, why):
    if not ok:
        raise ValueError(why)


def pair(buf, pos):
    return struct.unpack_from("<II", buf, pos)


def part(buf, pos):
    start, size = pair(buf, pos)
    check(start + size <= len(buf), "Секция вне файла")
    return buf[start:start+size]


def check_fat(source, result, prefix):
    soma = prefix == "DS" and bytes(source[12:16]) == b"YBSJ"
    label = 0xC1CB0
    for off, name in [(32, "ARM9"), (48, "ARM7")]:
        p, _, _, n = struct.unpack_from("<4I", source, off)
        check(source[off:off+16] == result[off:off+16], name + " изменены адреса")
        check(p + n <= len(source), name + " выходит за границы файла")
        if soma and off == 32:
            # Здесь находится строка формата награды. JQZ — три тайла надписи ОПЫТ.
            check(p <= label < label + 7 <= p+n, "Адрес подписи вне секции")
            check(source[label:label+7] == b"EXP %d\0" and
                  result[label:label+7] == b"JQZ %d\0", "Не совпала строка опыта")
            check(source[p:label] == result[p:label] and
                  source[label+3:p+n] == result[label+3:p+n], "Другая правка в ARM9")
        else:
            check(source[p:p+n] == result[p:p+n], name + " изменён код")
    for pos, name in [(64, "FNT"), (80, "OVT9"), (88, "OVT7")]:
        check(source[pos:pos+8] == result[pos:pos+8] and
              part(source, pos) == part(result, pos), name + " изменена")
    check(source[72:80] == result[72:80], "Изменены границы FAT")
    def table(buf):
        records = list(struct.iter_unpack("<II", part(buf, 72)))
        check(all(a <= b <= len(buf) for a,b in records), "Выход за конец файла")
        occupied = sorted((a,b) for a,b in records if a != b)
        check(all(b <= c for (_,b),(c,_) in zip(occupied, occupied[1:])),
              "Обнаружено пересечение ресурсов")
        return records
    before, after = table(source), table(result)
    check(len(source) == len(result), "Изменилась длина образа DS")
    changed = moved = 0
    fat, _ = pair(source, 72)
    allowed = [(128, 132), (350, 352)]  # Занятый размер образа и CRC заголовка.
    if soma:
        allowed.append((label, label + 3))
    for i, ((a, b), (x, y)) in enumerate(zip(before, after)):
        if source[a:b] == result[x:y]:
            check((a, b) == (x, y), f"Сдвиг неизменённого файла {i}")
            continue
        changed += 1
        moved += a != x
        allowed.extend([(fat + 8*i, fat + 8*i + 8), (x, y)])
    end = 0
    for start, stop in sorted(allowed + [(len(result), len(result))]):
        check(end <= start, "Пересечение данных с метаданными")
        check(source[end:start] == result[end:start],
              f"Изменились байты между ресурсами в области {end}–{start}")
        end = stop
    print("У неизменённых ресурсов сохранены адреса. Между ресурсами посторонних правок нет.")
    fixed_save_text = False
    for pos in (80,88):
        for rec in struct.iter_unpack("<8I", part(source, pos)):
            index = rec[6]
            a,b = before[index]
            x,y = after[index]
            if prefix == "DS" and bytes(source[12:16]) == b"YBSJ" and index == 3:
                check((a,b)==(x,y)==(1195084,1283660), "Сдвиг оверлея 3")
                exact = bytearray(source[a:b])
                # Четыре строки в таблице сообщений о записи сохранения.
                # Для каждой допустима только точная замена в своей исходной области.
                for pos, original, replacement in [
                    (1282692,b"Saving...", "a8bfcfc8d1dc2e2e2e"),
                    (1282736,b"Save failed.", "b0c0cec920c7bfcfc8d1c82e"),
                    (1283463,b"Save complete.", "b0ced5d0bfcdc4cdce2e00000000"),
                    (1283484,b"Save failed.", "b0c0cec920c7bfcfc8d1c82e")]:
                    end = pos+len(original)
                    check(source[pos:end+1] == original + b"\0", "Неизвестный текст")
                    check(len(original)==len(bytes.fromhex(replacement)), "Сдвиг текста")
                    exact[pos-a:end-a] = bytes.fromhex(replacement)
                check(result[x:y] == exact, "Лишние изменения в оверлее 3")
                fixed_save_text = True
            else:
                check(source[a:b] == result[x:y], "Изменён оверлей " + str(index))
    if soma:
        print("DS  В ARM9 отличаются только три байта подписи опыта. ARM7 и имена файлов совпали. Пересечений нет.")
    else:
        print(f"{prefix}  ARM9, ARM7 и имена файлов совпали. Пересечений нет.")
    if fixed_save_text:
        print("В оверлеях заменены только четыре проверенные строки сохранения.")
    else:
        print("Оверлеи совпали.")
    print(f"Ресурсов {len(before)}, изменено {changed}, с новым адресом {moved}.")
    return before, after


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path, help="Исходный .nds или .gba")
    parser.add_argument("patched", type=Path, help="Файл после применения патча")
    args = parser.parse_args()
    base = Path(__file__).resolve().parent / "patches"
    games = json.loads((base / "index.json").read_text(encoding="utf-8"))
    src, dst = (memoryview(path.read_bytes()) for path in (args.original, args.patched))
    sha = hashlib.sha256(src).hexdigest()
    info = next((g for g in games if g["Input"] == sha), None)
    check(info, "Версия исходного файла не распознана")
    print(info["Name"], info["ID"])
    check(hashlib.sha256(dst).hexdigest() == info["Output"],
          "Результат не совпадает с тестовой сборкой")
    patch = (base / info["Patch"]).read_bytes()
    check(patch[:4] == b"BPS1", "Нет заголовка BPS")
    expected = struct.unpack_from("<3I", patch, len(patch) - 12)
    actual = tuple(zlib.crc32(b) for b in (src, dst, patch[:-4]))
    check(expected == actual, "Контрольные суммы CRC32 не совпадают")
    print("Обе суммы SHA-256 и три суммы CRC32 совпали.")
    if bytes(src[12:16]) == info["ID"].encode():
        before, after = check_fat(src, dst, "DS")
        if info["ID"] == "YBSJ":
            a,b = before[8]
            x,y = after[8]
            u,v = check_fat(src[a:b], dst[x:y], "Вложенный образ")
            check(u == v, "Сместилась вложенная FAT")
    else:
        check(src[:192] == dst[:192], "Заголовок GBA изменён")
        print("Заголовок GBA совпал.")
    print("Размеры в байтах", len(src), "и", len(dst))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, IndexError, struct.error) as error:
        print("Проверка не пройдена.", error, file=sys.stderr)
        sys.exit(1)
