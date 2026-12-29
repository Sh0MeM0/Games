from contact import *


def rgc(d):
    buf = d[48:]
    if len(buf) % 32:
        return None
    ar = np.frombuffer(buf, np.uint8)
    if d[28] == 3:
        pix = ((ar[:, None] >> np.array([0, 4])) & 15).reshape(-1, 8, 8)
    elif d[28] == 4 and len(buf) % 64 == 0:
        pix = ar.reshape(-1, 8, 8)
    else:
        return None
    return pix.astype(np.uint8)


def imgtiles(pix, w=32):
    if len(pix) % w:
        pix = np.pad(pix, ((0, w - len(pix) % w), (0, 0), (0, 0)))
    return pix.reshape(-1, w, 8, 8).transpose(0, 2, 1, 3).reshape(-1, w * 8)
