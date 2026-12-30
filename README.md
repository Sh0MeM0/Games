# Super Paper Mario • Wii • RU 0.11

Готовый WBFS для Dolphin. Европейская версия PAL, R8PP01. Русификатор 0.11 уже встроен. **Перевод частичный** — во вступлении и других сценах остаются английские реплики и графика.

[Скачать весь комплект одним ZIP](https://github.com/Sh0MeM0/Games/archive/refs/heads/wii-ru-0.11.zip) · [Контрольная сумма образа](Super-Paper-Mario-RU-0.11.sha256) · [Контрольные суммы частей](SHA256SUMS.txt)

## Как запустить

1. Распакуйте ZIP с GitHub. Все десять файлов от `.7z.001` до `.7z.010` должны лежать в одной папке. Сохраните исходные имена.
2. Откройте **Super-Paper-Mario-RU-0.11.7z.001** в 7-Zip и нажмите «Извлечь». Программа сама прочитает остальные части. Получится один файл `Super-Paper-Mario-RU-0.11.wbfs` размером 470 МиБ (492 830 720 байт).
3. В Dolphin выберите в настройках Wii язык **English**. Русский перевод встроен в английские ресурсы. Используйте Wii Remote в горизонтальном положении.
4. Сделайте резервную копию сохранений. Исходная игра и эта сборка используют один идентификатор. Откройте сам WBFS в Dolphin с обычной загрузки. Установщик, JSON и дополнительный патч Riivolution не нужны.

## Скачать частями

Если большой ZIP не загружается, скачайте все части по ссылкам и начните со второго шага.

[001](https://raw.githubusercontent.com/Sh0MeM0/Games/wii-ru-0.11/Super-Paper-Mario-RU-0.11.7z.001) · [002](https://raw.githubusercontent.com/Sh0MeM0/Games/wii-ru-0.11/Super-Paper-Mario-RU-0.11.7z.002) · [003](https://raw.githubusercontent.com/Sh0MeM0/Games/wii-ru-0.11/Super-Paper-Mario-RU-0.11.7z.003) · [004](https://raw.githubusercontent.com/Sh0MeM0/Games/wii-ru-0.11/Super-Paper-Mario-RU-0.11.7z.004) · [005](https://raw.githubusercontent.com/Sh0MeM0/Games/wii-ru-0.11/Super-Paper-Mario-RU-0.11.7z.005) · [006](https://raw.githubusercontent.com/Sh0MeM0/Games/wii-ru-0.11/Super-Paper-Mario-RU-0.11.7z.006) · [007](https://raw.githubusercontent.com/Sh0MeM0/Games/wii-ru-0.11/Super-Paper-Mario-RU-0.11.7z.007) · [008](https://raw.githubusercontent.com/Sh0MeM0/Games/wii-ru-0.11/Super-Paper-Mario-RU-0.11.7z.008) · [009](https://raw.githubusercontent.com/Sh0MeM0/Games/wii-ru-0.11/Super-Paper-Mario-RU-0.11.7z.009) · [010](https://raw.githubusercontent.com/Sh0MeM0/Games/wii-ru-0.11/Super-Paper-Mario-RU-0.11.7z.010)

## Что проверено

В Dolphin 2503 проверены прямой запуск готового WBFS с чистым профилем, создание сохранения, выбор слота, ввод имени и переход к началу новой игры. Полного прохождения этой сборки и проверки на физической Wii не было.

При переупаковке изменились физические адреса файлов. Проверена новая таблица размещения. После повторного извлечения совпали размеры всех 2 707 игровых файлов. Содержимое 2 685 файлов совпало с оригиналом, остальные 22 совпали с [ресурсами перевода 0.11](https://github.com/Sh0MeM0/Games/blob/d5bf8e50a1bbfb464ed7bc481a027f3c77f107a6/audit/wii.json). Исполняемый файл main.dol остался исходным.

Dolphin Tool не обнаружил ошибок блоков данных. Три предупреждения низкой важности относятся к отсутствию раздела обновления Wii, недействительной подписи изменённого раздела DATA и отсутствию сведений о полном размере исходного диска в формате WBFS.
