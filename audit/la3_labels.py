"""Apply only fixed-length command text in an already Cyrillic Luminous Arc 3 ROM."""
from pathlib import Path
import struct
import sys
# Original text, original bytes and replacement bytes. Pairs encode two glyphs.
commands=[
 ('Move','99b3e859','8afa8a54'), # Идти
 ('Attack','94a8e775e06f','8df48ad18953'), # Атака
 ('Skills','9c4fe2d0e447','8fa889428a75'), # Умения
 ('Item','97e8e151','8e8e8b66'), # Вещи
 ('FD','968e','9456'), # ФД
 ('Unison','9cf2e2d7e572','8eb290ae889f'), # Союз
 ('Wait','9dc5e2d8','92ad896c'), # Жди
 ('End current turn?','9662e07fe079e6a6e152e6ffe789e6a28faf','8d6489cc8f4689e289ca89f48f7b889f889f'), # Завершить ход?
]
tips=[
 ('Move to the target','99b3e85988e8e4efe77ce0cfe775e69be158','8bdb8a6e8ab6896c89ee8a41898e889f889f'), # Перейти к цели
 ('Attack with weapon','94a8e775e06f88ebe2d8e1ffe8a99f94e572','8df48ad1895389718b988a8c89d2889f889f'), # Атака оружием
 ('Use skill','9cf7e0cfe6efe2d0e3bf','8fa889428a8c889f889f'), # Умение
 ('Use item','9cf7e0cfe2d8e151','89608a5e8a4e8a5a'), # Предмет
 ('Use Flash Drive','9cf7e0cf96b09f97e1ff95d6e2dae0cf','89608aa9894289e289ca9456889f889f'), # Применить ФД
 ('Use Unison attack','9cf7e0cf9cf2e2d7e57288d5e7889f87e36f','8eb28b898a528a898acb8c6a896f8999889f'), # Совместная атака
 ('End current turn','9662e07fe079e6a6e152e6ffe789e6a2','8d6489cc8f4689e289ca89f48955889f'), # Завершить ход
]
def label_diff(rom):
 u=lambda pos:struct.unpack_from('<I',rom,pos)[0]
 if u(32)!=16384 or u(40)!=0x2000000 or u(44)!=1187608:raise ValueError('ARM9 layout mismatch')
 for table,p,slots in [(1108904,1097491,commands),(1125512,1121988,tips)]:
  for j,(english,old,hexes) in enumerate(slots):
   src=bytes.fromhex(old);dst=bytes.fromhex(hexes)
   if len(src)!=len(dst) or 0 in dst:raise ValueError(english)
   if u(table+4*j)!=u(40)+p-u(32):raise ValueError('Pointer '+english)
   if rom[p:p+len(src)+1]!=src+b'\0':raise ValueError('Wrong source '+english)
   yield p,src,dst
   p+=len(src)+1
def patch(rom):
 d=bytearray(rom);end=0
 for p,src,dst in label_diff(rom):
  d[p:p+len(src)]=dst
  if d[end:p]!=rom[end:p]:raise ValueError('Unexpected write')
  end=p+len(src)
 if len(rom)!=len(d) or d[end:]!=rom[end:]:raise ValueError('Unexpected write')
 return d
if __name__=='__main__':
 if len(sys.argv)!=3 or Path(sys.argv[1]).resolve()==Path(sys.argv[2]).resolve():raise SystemExit('python find_cmdru.py input.nds output.nds')
 x=Path(sys.argv[1]).read_bytes()
 d=patch(x)
 Path(sys.argv[2]).write_bytes(d)
 print('Verified and localized',len(commands)+len(tips),'fixed-length text slots')
