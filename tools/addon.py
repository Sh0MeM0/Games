"""Reproduce the individual Blue Dragon update archive from the 0.2 ready archive."""
from ready import *
if __name__=='__main__':
 if not __debug__:raise SystemExit('Run without -O')
 dst=P.parent/'extra'
 info=json.loads((dst/'update.json').read_text())
 with zipfile.ZipFile(sys.argv[1])as source:original=source.read('Blue-Dragon-Awakened-Shadow-RU-0.2.nds')
 bps=(dst/'Blue-Dragon-RU-0.2-to-0.2.1.bps').read_bytes()
 assert sha(original)==info['Input'] and sha(bps)==info['Patch']
 revised=patch(original,bps);assert sha(revised)==info['Output']
 arc='Blue-Dragon-RU-0.2.1.zip'
 name='Blue-Dragon-Awakened-Shadow-RU-0.2.1.nds'
 with zipfile.ZipFile(arc,'w')as z:
  store(z,name,revised)
  store(z,'SHA256SUMS.txt',(info['Output']+'  '+name+'\n').encode())
  store(z,'README-RU.txt',('Blue Dragon • Awakened Shadow. Русский перевод 0.2.1.\r\nСодержит все правки 0.2 и дополнительно 10 полей начальных карт, включая реплики у капсул. Перевод частичный.\r\nРаспакуйте и откройте .nds с обычного запуска. Если нужно, перенесите копию обычного сохранения .sav или .dsv под новым именем.\r\n').encode('utf-8-sig'))
 with open(arc,'rb')as f:print(arc,hashlib.file_digest(f,'sha256').hexdigest())
