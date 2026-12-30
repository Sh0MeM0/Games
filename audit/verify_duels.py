"""Recount independently loaded duels and check the matching Wii assets.

This validates the recorded observations. It does not launch Dolphin.
"""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
RESOURCES = {
    "text_sha256": "msg/UK/stg6.txt",
    "font_sha256": "font/papermarioset_EU.bfn",
    "round_effect_sha256": "eff/uk/effdata_sub_samurai.tpl",
    "hud_sha256": "wicon.tpl",
}


def check(log, resources):
    by_path = {r["path"]: r["after"] for r in resources}
    for key, path in RESOURCES.items():
        if log[key] != by_path[path]:
            raise ValueError(f"Изменён ресурс {path}")
    if not set(RESOURCES.values()).isdisjoint(log["candidate_changes_before_release"]):
        raise ValueError("Изменены файлы, по которым сверяли дуэли")
    changes = log["series_changes_before_release"]
    if set(changes) != set(log["runs"]) or not set(changes) >= {
        "0.11-first", "0.11-release", "0.11-boundaries"
    }:
        raise ValueError("Не все серии сопоставлены со сборкой")
    if changes["0.11-first"] != log["candidate_changes_before_release"]:
        raise ValueError("Не совпадают данные первой проверки")
    if changes["0.11-release"] or changes["0.11-boundaries"]:
        raise ValueError("Серия итоговой сборки помечена как предварительная")
    played, won, final_wins = set(), set(), set()
    required = set(range(1, 101))
    attempts = 0
    for series, rows in log["runs"].items():
        if not set(changes[series]) <= {"msg/UK/stg1.txt", "msg/UK/stg3.txt"}:
            raise ValueError(f"В серии {series} изменились другие ресурсы")
        rounds, wins = set(), set()
        for row in rows:
            n = row["round"]
            gate = n + 1 if n <= 25 else 1 + (n - 1) % 25
            area = 1 + (n - 1) // 25
            player = row["player_hp_min"]
            enemy = row["enemy_hp_min"]
            if not (
                n in required
                and n not in rounds
                and row["room"] == f"wa{area}_{gate:02d}"
                and row["first_frame"] < row["last_frame"]
                and row["counter_start"] == n - 1
                and row["counter_end"] in (n - 1, n)
                and 0 <= player <= row["player_hp_start"] == 990
                and 0 <= enemy <= row["enemy_hp_start"]
                and row["enemy_hp_start"] > 0
                and (player < 990 or enemy < row["enemy_hp_start"])
            ):
                raise ValueError(f"Проверить запись {series}, раунд {n}")
            victory = enemy == 0 and row["counter_end"] == n
            if row["win"] is not victory:
                raise ValueError(f"Проверить результат {series}, раунд {n}")
            if victory:
                won.add(n)
                wins.add(n)
                if not changes[series]:
                    final_wins.add(n)
            attempts += 1
            rounds.add(n)
            played.add(n)
        if series == "0.11-first" and wins != required:
            raise ValueError("Не подтверждён полный прогон")
        if series == "0.11-boundaries" and wins != {1, 25, 26, 50, 51, 75, 76, 100}:
            raise ValueError("Не подтверждены поединки на границах четырёх зон")
    if len(played) != log["rounds_with_damage"] or len(won) != log["rounds_with_win"]:
        raise ValueError("Итоги расходятся с журналом")
    if final_wins != required:
        raise ValueError(f"Нет победы в итоговой сборке для раундов {sorted(required - final_wins)}")
    if won != required:
        raise ValueError(f"Нет подтверждения победы в раундах {sorted(required - won)}")
    return {
        "attempts": attempts,
        "rounds_won_on_release": len(final_wins),
        "rounds_with_damage": len(played),
        "rounds_with_win": len(won),
    }


if __name__ == "__main__":
    print(
        json.dumps(
            check(
                json.loads((HERE / "duels.json").read_bytes()),
                json.loads((HERE / "wii.json").read_bytes()),
            ),
            indent=2,
        )
    )
