from pathlib import Path
import subprocess as sp
import zipfile
import xml.etree.ElementTree as ET
import os

import argparse
parser=argparse.ArgumentParser(description="Собрать и подписать офлайн-книгу средствами Android SDK.")
parser.add_argument("--sdk", required=True, type=Path, help="Путь к установленному Android SDK")
args=parser.parse_args()
proj=Path(__file__).resolve().parents[1]
src=proj/"app/src/main"
out=proj/"build/offline"
sdk=args.sdk.expanduser().resolve()
bt=sdk/"build-tools/35.0.0"
api=sdk/"platforms/android-35/android.jar"
if not api.is_file() or not (bt/"aapt2").is_file():
    parser.error("Нужны Platform 35 и Build-Tools 35.0.0 для Linux или macOS.")
def run(*items):
    sp.run([str(x) for x in items],check=True)
for path in [out,out/'classes',out/'dex',out/'gen']:
    path.mkdir(parents=True,exist_ok=True)
ET.register_namespace("android","http://schemas.android.com/apk/res/android")
tree=ET.parse(src/'AndroidManifest.xml'); tree.getroot().set('package','ru.byuro.skazki'); tree.write(out/'AndroidManifest.xml',encoding='utf-8',xml_declaration=True)
run(bt/'aapt2','compile','--dir',src/'res','-o',out/'res.zip')
run(bt/'aapt2','link','-o',out/'app-res.apk','-I',api,'--manifest',out/'AndroidManifest.xml','--min-sdk-version','26','--target-sdk-version','35','--version-code','3','--version-name','2.0','-A',src/'assets','--java',out/'gen',out/'res.zip')
run('java','com.sun.tools.javac.Main','-source','8','-target','8','-encoding','UTF-8','-classpath',api,'-d',out/'classes',*src.glob('java/**/*.java'),*(out/'gen').rglob('*.java'))
with zipfile.ZipFile(out/'bytecode.jar','w') as archive:
    for f in (out/'classes').rglob('*.class'):
        archive.write(f,f.relative_to(out/'classes'))
run(bt/'d8','--min-api','26','--lib',api,'--output',out/'dex',out/'bytecode.jar')
with zipfile.ZipFile(out/'app-res.apk','a') as archive:
    archive.write(out/'dex/classes.dex','classes.dex',compress_type=zipfile.ZIP_DEFLATED)
run(bt/'zipalign','-f','-p','4',out/'app-res.apk',out/'aligned.apk')
key=out/'local-signing.p12'; password=out/'signing-password'
if not key.exists():
    import secrets
    password.write_text(secrets.token_urlsafe(34)); password.chmod(0o600)
    run('keytool','-genkeypair','-keystore',key,'-storetype','PKCS12','-storepass:file',password,'-alias','shelf','-keyalg','RSA','-keysize','2048','-validity','9000','-dname','CN=Polunochnaya Polka')
run(bt/'apksigner','sign','--ks',key,'--ks-pass','file:'+str(password),'--ks-key-alias','shelf','--v4-signing-enabled','false','--out',out/'Polunochnaya-polka.apk',out/'aligned.apk')
run(bt/'apksigner','verify','--verbose',out/'Polunochnaya-polka.apk')
