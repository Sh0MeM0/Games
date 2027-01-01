"""Rebuild private ready-to-play archives from exact prior RU images. Python 3.11+."""
from pathlib import Path
import zlib,struct,hashlib,zipfile,sys,json
P=Path(__file__).resolve().parents[1]/'patches'
def sha(d):return hashlib.sha256(d).hexdigest()
def patch(old,blob):
 assert blob[:4]==b'BPS1'
 a,b,c=struct.unpack('<III',blob[-12:])
 assert zlib.crc32(old)==a and zlib.crc32(blob[:-4])==c
 i=4
 def num():
  nonlocal i
  val=0;m=1
  for _ in range(10):
   t=blob[i];i+=1;val+=(t&127)*m
   if t&128:return val
   m*=128;val+=m
  raise ValueError()
 assert num()==num()==len(old)
 n=num();i+=n;out=bytearray(old);q=0
 while i<len(blob)-12:
  k=num();l=(k>>2)+1
  if k&3==1:out[q:q+l]=blob[i:i+l];i+=l
  else:assert k&3==0
  q+=l
 assert q==len(old)==len(out) and i==len(blob)-12 and zlib.crc32(out)==b
 return out
def store(z,name,d):
 zi=zipfile.ZipInfo(name,(2027,1,1,7,30,0));zi.create_system=3
 z.writestr(zi,d,compress_type=zipfile.ZIP_DEFLATED,compresslevel=2)
def run(single,src):
 index=json.loads((P/'index.json').read_text())
 assert len(index)==14
 archive='Luminous-Arc-RU-0.6.1.zip' if single else 'NDS-6-RU-Ready-0.2.zip'
 readme='Luminous Arc 0.6.1. Исправлен фон настроек и выбор значений с титульного экрана.' if single else 'Шесть RPG для Nintendo DS. Русская тестовая версия 0.2.'
 sums=''
 with zipfile.ZipFile(src) as z,zipfile.ZipFile(archive,'w')as result:
  for row in index[1::2]:
   if (row['ID']=='ANIE')!=single:continue
   stem=row['Patch'].split('-RU-')[0]
   name='Nintendo DS/Luminous Arc [RU 0.6].nds' if single else stem+'-RU-0.1.nds'
   out='Luminous-Arc-RU-0.6.1.nds'if single else stem+'-RU-0.2.nds'
   old=z.read(name)
   assert sha(old)==row['Input']
   d=patch(old,(P/row['Patch']).read_bytes());del old
   assert sha(d)==row['Output'] and d[12:16].decode()==row['ID']
   sums+=row['Output']+'  '+out+'\n'
   store(result,out,d);del d
   print(out,flush=True)
  assert sums.count('\n')==(1 if single else 6)
  store(result,'SHA256SUMS.txt',sums.encode())
  store(result,'README-RU.txt',(readme+'\r\nПеревод частичный. Распакуйте архив и откройте нужный .nds в эмуляторе.\r\nПеред переносом обычного сохранения сделайте его копию. Эмулятор ищет .sav или .dsv по имени игры.\r\nНе загружайте моментальное состояние эмулятора от другой версии.\r\n').encode('utf-8-sig'))
 with open(archive,'rb')as f:print(archive,hashlib.file_digest(f,'sha256').hexdigest(),flush=True)
if __name__=='__main__':
 if not __debug__:raise SystemExit('Run without -O')
 if sys.argv[2]!='-':run(True,sys.argv[2])
 if sys.argv[1]!='-':run(False,sys.argv[1])
