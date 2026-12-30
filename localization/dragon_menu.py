"""Linear 4-bit textures in 7th Dragon's menudat.bin. Preserve every palette."""

from common import *

MENUS = (0x85E0, 0x144F0, 0x2C240, 0x37F40)
CLASSES = 0xE820
BUTTONS = ("ВЕЩИ", "УМЕНИЯ", "СТАТУС", "НАДЕТЬ", "РАЗВИТИЕ", "ОТРЯД")
JOBS = ("ВОИН", "ПЛУТ", "САМУРАЙ", "РЫЦАРЬ", "МАГ", "ЛЕКАРЬ", "ПРИНЦЕССА")


def letters(word):
    cols = []
    for c in word:
        m = mask[c]
        if word == "ПРИНЦЕССА":
            m = m[:, [0, 1, 2, 4]]
        cols.extend((m, np.zeros((7, 1), np.uint8)))
    return np.hstack(cols[:-1])


def span(tex):
    if tex == CLASSES:
        return (256, 160)
    assert tex in MENUS
    return (128, 128)


def paint_menu(g):
    path = Path("CD6J/data/menudat.bin")
    src = path.read_bytes()
    base = g.info["data/menudat.bin"][0]
    for tex in (*MENUS, CLASSES):
        w, h = span(tex)
        kind, x, y, one, col, n = struct.unpack_from("<BBBBHH", src, tex)
        assert (kind, 2**x, one, col, n * 16) == (1, w, 1, 256, w * h // 2)
        start = tex + 8 + 512
        raw = np.frombuffer(src, np.uint8, count=n * 16, offset=start)
        grid = np.array([raw & 15, raw >> 4]).T.reshape(h, w)
        if tex == CLASSES:
            for i, job in enumerate(JOBS):
                y = 72 + 8 * i
                area = grid[y : y + 8, 203:248]
                area.fill(0)
                m = letters(job)
                assert m.shape[1] <= area.shape[1] - 1
                rows, cols = np.nonzero(m)
                area[rows + 1, cols + 1] = 15
                area[rows, cols] = 5
        else:
            for i, text in enumerate(BUTTONS):
                area = grid[15 * i + 2 : 15 * i + 14, 80:128]
                area.fill(1)
                m = letters(text)
                rows, cols = np.nonzero(m)
                area[rows + 2, cols + (48 - m.shape[1]) // 2] = 14
        packed = np.uint8(grid[:, ::2] + 16 * grid[:, 1::2]).tobytes()
        assert len(packed) == n * 16
        g.change("menu/" + hex(tex), base + start, base + start + len(packed), packed)
        g.count["graphic_labels"] += len(JOBS if tex == CLASSES else BUTTONS)
