"""Read-only validation of the six localized builds. Run here with PYTHONPATH=$PWD/deps:$PWD python integrity.py."""
from pathlib import Path
from collections import Counter
import json, struct, re, hashlib, sys, itertools, os
import numpy as np
import ndspy.fnt

def read(fmt,x,p=0): return struct.unpack_from('<'+fmt,x,p)
def u(x,p=0): return read('I',x,p)[0]
def h(x,p=0): return read('H',x,p)[0]
def raw(x): return np.frombuffer(x,np.uint8)
def sha(x): return hashlib.sha256(x).hexdigest()
def crc16(x):
    crc=65535
    for v in x:
        crc^=v
        for bit in range(8): crc=(crc>>1)^(0xA001 if crc&1 else 0)
    return crc

def ranges(ids):
    chunks=[]
    for _,group in itertools.groupby(enumerate(sorted(set(ids))),lambda item:item[1]-item[0]):
        lst=[k for j,k in group]
        chunks.append(str(lst[0]) if len(lst)==1 else f'{lst[0]}-{lst[-1]}')
    return ','.join(chunks)

def bounds(sections,limit):
    parts=sorted((l,r) for l,r in sections if l<r)
    return all(0<=l<=r<=limit for l,r in sections) and all(y<=p for (x,y),(p,q) in zip(parts,parts[1:]))

def require(test,why):
    if not test: raise ValueError(why)

class DS:
    def __init__(self,src):
        d=self.d=src
        self.used=u(d,128)
        self.capacity=131072<<d[20]
        self.reg={}
        for name,p in [('ARM9',32),('ARM7',48),('FNT',64),('FAT',72),('Overlay9',80),('Overlay7',88)]:
            start=u(d,p)
            length=u(d,p+(12 if p<64 else 4))
            self.reg[name]=(start,start+length)
        banner=u(d,104)
        require(h(d,banner)==1,'Unknown banner version')
        self.reg['banner']=(banner,banner+0x840)
        self.reg['header']=(0,u(d,132))
        self.fat=list(struct.iter_unpack('<II',self.section('FAT')))
        self.overlays=[]
        for key in ['Overlay9','Overlay7']:
            self.overlays.extend(struct.iter_unpack('<8I',self.section(key)))
        self.overlayFiles={e[6] for e in self.overlays}
        def flatten(folder):
            for j in range(len(folder.files)): yield folder.firstID+j
            for name,subdir in folder.folders: yield from flatten(subdir)
        fids=list(flatten(ndspy.fnt.load(self.section('FNT'))))
        self.checks={
            'header_crc16':crc16(d[:350])==h(d,350),
            'logo_crc16':crc16(d[0xc0:0x15c])==h(d,0x15c),
            'banner_crc16':crc16(d[banner+32:banner+0x840])==h(d,banner+2),
            'file_capacity':self.used<=len(d)<=self.capacity,
            'file_bounds':all(0<=l<=r<=self.used for l,r in self.fat),
            'files_aligned':all(l==r or l%4==0 for l,r in self.fat),
            'no_overlap':bounds(list(self.reg.values())+self.fat,self.used),
            'named_ids':len(set(fids))==len(fids) and all(i<len(self.fat) for i in fids),
            'overlays':all(e[6]<len(self.fat) and len(self[e[6]])==((e[7]&0xffffff) if (e[7]>>24)&1 else e[2]) for e in self.overlays)
        }
    def section(self,key):
        l,r=self.reg[key];return self.d[l:r]
    def __getitem__(self,idx):
        l,r=self.fat[idx];return self.d[l:r]

def paired_strings(a,b,widths=False):
    """LA2: recognize NUL-terminated double-byte text and paired glyph advance fields."""
    require(len(a)==len(b),'LA2 region length changed')
    mask=raw(a)!=raw(b)
    result={'delta':int(mask.sum()),'strings':0,'glyph_metrics':0}
    if widths:
        for i in range(48):
            p=0xdf78c+6*i
            require(a[p:p+6]==bytes([10,0,10,0x89,0x40+i,0]),'Glyph signature')
            require(b[p:p+6]==bytes([b[p],0,b[p],0x89,0x40+i,0]) and b[p] in (5,6,10),'Glyph field')
            if mask[p]:result['glyph_metrics']+=1
            mask[p:p+6]=False
    expr=rb'(?:(?:[\x81-\x9f\xe0-\xef][\x40-\xfc])|(?:[\x20-\x7e])){2,}\x00'
    for m in re.finditer(expr,a):
        p,q=m.span()
        if a[p:q]==b[p:q] or not any(c>127 for c in m[0]):continue
        if b[q-1]==0 and re.fullmatch(expr,b[p:q].rstrip(b'\x00')+b'\x00'):
            result['strings']+=1;mask[p:q]=False
    result['unclassified']=int(mask.sum())
    return result

def archive(buf,kind):
    n=u(buf,4); names=[]
    if kind=='RAX2':
        length,volume=read('II',buf,8)
        start=16+16*n;base=start+length
        require(base+volume==len(buf),'RAX2 volume')
        for i in range(n):
            tag,j,off,size=read('4s3I',buf,16+16*i)
            require(j<length,'RAX2 name index')
            name=buf[start+j:buf.index(0,start+j,base)]
            names.append((tag,name,base+off,base+off+size))
    else:
        require(buf[:4]==b'MAIN' and buf[16:20]==b'JTBL','MAIN index')
        base=32+8*n
        for i in range(n):
            pos,size=read('II',buf,32+8*i)
            names.append((buf[pos:pos+4],b'',pos,pos+size))
    require(bounds([(p,q) for tag,key,p,q in names],len(buf)),'Nested archive overlap or overflow')
    require(all(p>=base or p==q for tag,key,p,q in names),'Archive directory overlap')
    return names

def bitstream(z,kind):
    """Check all reads and backward distances, counting output bytes without materializing the stream."""
    if kind=='LZSS':
        limit=u(z,12);bits=''.join(format(t,'08b') for t in z[16:]);i=out=0
        while out<limit:
            if bits[i]=='1':out+=1;i+=9
            else:
                size=int(bits[i+1:i+9],2)+3;dist=int(bits[i+9:i+22],2)+1
                require(dist<=out,'LZSS backreference')
                out+=size;i+=22
        require(out==limit and (i+7)//8==len(z)-16,'LZSS stream length')
        return
    if kind=='Le':
        limit=u(z,2);p=6
    else:
        limit=u(z)>>8;p=4
    require(0<limit<=64*1024*1024,'Bad compressed size')
    out=0
    while out<limit:
        flags=z[p];p+=1
        for bit in range(4 if kind=='Le' else 8):
            if kind=='Le':
                mode=flags&3;flags>>=2
                if mode>=2:
                    size=3 if mode==3 else 1;p+=size;dist=0
                elif mode==1:
                    a=z[p];p+=1;size=(a>>2)+2;dist=(a&3)+1
                else:
                    a=h(z,p);p+=2;size=(a>>12)+3;dist=(a&4095)+5
            elif (flags>>(7-bit))&1:
                size=(z[p]>>4)+3;dist=((z[p]&15)<<8)+z[p+1]+1;p+=2
            else:
                size=1;p+=1;dist=0
            require(dist<=out and p<=len(z),'Truncated or invalid compression')
            out+=size
            if out>=limit:break
    require(out==limit,'Bad expanded size')

def anad(buf):
    ids=[m.start()+0x2c01000 for m in re.finditer(b'ANAD',buf[0x2c01000:0x2d20000])]
    result=[]
    for j,p in enumerate(ids):
        n=u(buf,p+8)
        require(n<100000,'ANAD count')
        offsets=[int.from_bytes(buf[p+12+3*i:p+15+3*i],'little') for i in range(n+1)]
        limit=ids[j+1] if j+1<len(ids) else len(buf)
        require(offsets[0]>=12+3*(n+1) and offsets==sorted(offsets) and p+offsets[-1]<=limit,'ANAD bounds')
        result.append((p,n,[a<b for a,b in zip(offsets,offsets[1:])]))
    return result

def dpk(data):
    n=u(data);start=4*n+8
    require(0<n<1024,'DPK number of tables')
    offsets=read(f'{n+1}I',data,4)
    require(offsets[0]==0 and tuple(sorted(offsets))==offsets and start+offsets[-1]<=len(data),'DPK bounds')
    end=start+offsets[-1]
    strings=[0]+[idx+1 for idx,val in enumerate(data[end:]) if val==0]
    return offsets,start,end,strings

def dpk_check(x,y,results):
    old,l,p,src=dpk(x);new,m,q,dst=dpk(y)
    require(old==new and len(src)==len(dst),'DPK index and string count')
    require(p==q and l==m,'DPK metadata')
    change=raw(x[:p])!=raw(y[:q])
    # Some tables use packed, unaligned 32-bit offsets. Match changed fields by string ordinal.
    lookup=dict(zip(src,dst))
    refs=0
    for pos in range(l,p-3):
        value=u(x,pos);translated=u(y,pos)
        if value!=translated and lookup.get(value)==translated:
            change[pos:pos+4]=False
            refs+=1
    require(not change.any(),'Unclassified DPK metadata')
    results['DPK']+=1
    results['DPK_changed_refs']+=refs
    results['DPK_terminators']+=len(src)-1

def la1_index(x,y,old,new,j,results):
    def records(data,index):
        p,q=index[j][2:]
        candidates=[index[k] for k in (j-1,j-2) if k>=0 and index[k][0]==b'mdat']
        require(len(candidates)==1,'MAIN data association')
        start,end=candidates[0][2:]
        payload=data[p+16:q]
        n=u(payload,8)
        require(16+8*n<=len(payload),'mind index length')
        keys=[]
        for k in range(n):
            key,length,ptr=read('HHI',payload,16+8*k)
            require(ptr+length<=end-start-16,'mind text pointer')
            keys.append(key)
        return keys
    keys=records(x,old)
    require(keys==records(y,new),'mind key order')
    results['mind_tables']+=1
    results['mind_records']+=len(keys)

def la3_index(x,y,results):
    def offsets(d):
        count=u(d)
        require(count<65536,'LA3 string count')
        grid=read(f'{count+1}I',d,4)
        require(grid[0]==4*count+8 and tuple(sorted(grid))==grid and grid[-1]<=len(d),'LA3 string offsets')
        return grid
    a,b=offsets(x),offsets(y)
    require(len(a)==len(b),'LA3 entry count')
    def controls(field):
        pos=0;single=bytearray()
        while pos<len(field):
            if field[pos]<128:single.append(field[pos]);pos+=1
            else:pos+=2
        require(pos==len(field) and single.endswith(b'\x00'),'LA3 truncated entry')
        return bytes(single)
    for (p,q),(l,r) in zip(zip(a,a[1:]),zip(b,b[1:])):
        orig,edited=controls(x[p:q]),controls(y[l:r])
        if orig!=edited:
            if re.sub(rb'\$[np]',b'',orig)==re.sub(rb'\$[np]',b'',edited):
                results['layout_changes']+=1
            elif orig==b'\x00-\x00' and edited==b'\x00\x00':
                results['hyphens_to_doublebyte']+=1
            else:raise ValueError('LA3 control mismatch')
        results['LA3_strings']+=1
    results['LA3_tables']+=1

def chapter_check(x,y):
    # The entries are LZ10 streams with a shared fixed directory.
    import ndspy.lz10
    require(len(x)==len(y) and x[:108]==y[:108] and u(x)==108,'Chapter directory')
    offsets=read('27I',x)+(len(x),)
    pg=0
    for p,q in zip(offsets,offsets[1:]):
        require(p<q and x[p]==16 and x[p:p+4]==y[p:p+4],'Title offset')
        a,b=x[p:q],y[p:q]
        bitstream(b,'LZ10')
        orig,new=map(ndspy.lz10.decompress,(a,b))
        require(len(orig)==len(new)==u(a)>>8 and len(orig)>=0xb200 and orig!=new,'Chapter size')
        for s,e in ((0,0x600),(0x4600,0x8a00),(0x9200,len(orig))):
            require(orig[s:e]==new[s:e],'Chapter unrelated layer')
        ma,mb=(np.frombuffer(v[0x8a00:0x9200],'<u2')for v in (orig,new))
        require(np.array_equal(ma&0xfc00,mb&0xfc00),'Chapter tile flags')
        ta,tb=(raw(v[0x600:0x4600]).reshape(512,32)for v in (orig,new))
        used=set(ma&1023)
        shared=set(np.frombuffer(orig[0x9200:0xb200],'<u2')&1023)
        changed=set(np.where(np.any(ta!=tb,axis=1))[0])
        require(changed and changed<=used-shared and set(mb&1023)<=used and max(used)<512,'Shared or out-of-range tile')
        pg+=1
    require(pg==27,'Number of chapter screens')
    return pg

def archive_scan(game,a,b,ids):
    results=Counter();errors=[]
    for i in ids:
        x=a[i];y=b[i]
        try:
            if x[:4] in (b'MAIN',b'RAX2'):
                kind=x[:4].decode()
                require(y[:4]==x[:4],'Archive type mismatch')
                old=archive(x,kind);new=archive(y,kind)
                require(len(old)==len(new),'Member count')
                results[kind]+=1
                results['members']+=len(old)
                for k,((tag,name,p,q),(typ,title,m,n)) in enumerate(zip(old,new)):
                    require((tag,name)==(typ,title),f'Member identity {k}')
                    if kind=='MAIN' and tag==b'mind':la1_index(x,y,old,new,k,results)
                    if x[p:q]==y[m:n]:continue
                    results['modified_members']+=1
                    if y[m:m+4]==b'LZSS':
                        bitstream(y[m:n],'LZSS');results['LZSS']+=1
            elif game=='ch' and i in (2173,2174,2178,2184,2185,2186,2191,2195):
                dpk_check(x,y,results)
            elif game=='l3' and 2064<=i<=2203:
                la3_index(x,y,results)
            elif game=='he' and i==146:
                results['chapter_screens_verified']=chapter_check(x,y)
            elif game=='he' and i==144:
                require(x[:4]==y[:4]==b'ANAG','ANAG container')
                rows=anad(y)
                base_rows=anad(x)
                require([w[1:] for w in rows]==[w[1:] for w in base_rows],'ANAD counts or empty rows')
                results['ANAD_tables_shifted_vs_orig']=sum(s[0]!=t[0] for s,t in zip(rows,base_rows))
                results['ANAD_tables']+=len(rows)
                results['ANAD_rows']+=sum(n for _,n,_ in rows)
            elif game=='he' and x[:1]==b'\x10':
                require(x[:4]==y[:4],'LZ10 size')
                bitstream(y,'LZ10');results['LZ10']+=1
            elif x[:2]==b'Le':
                require(y[:2]==x[:2],'Le magic')
                bitstream(y,'Le');results['Le']+=1
            elif game=='l2' and (195<=i<=211 or 1497<=i<=1692):
                p=0;cnt=0
                require(len(x)==len(y),'Event length')
                while p<len(x):
                    require(x[p:p+6]==y[p:p+6],'Command header')
                    p+=6+u(x,p+2);cnt+=1
                require(p==len(x),'Command bounds')
                results['command_files']+=1;results['commands']+=cnt
        except (ValueError,IndexError,struct.error) as e:
            errors.append(f'{i} {str(e)[:50]}')
    return dict(results),errors

def compare(game,a,b,reference=None):
    require(len(a.fat)==len(b.fat),'FAT count')
    require(a.reg==b.reg,'Core sections moved')
    changed=[i for i in range(len(a.fat)) if a[i]!=b[i]]
    moved=[i for i,(before,after) in enumerate(zip(a.fat,b.fat)) if before[0]!=after[0]]
    altered=[i for i,(before,after) in enumerate(zip(a.fat,b.fat)) if before!=after]
    mask=np.ones(max(len(a.d),len(b.d)),bool)
    lim=min(len(a.d),len(b.d))
    mask[:lim]=raw(a.d)[:lim]!=raw(b.d)[:lim]
    changes=int(mask[:lim].sum())
    reserved=0;restored=0
    for i,(l,r) in enumerate(b.fat):
        if i not in altered:continue
        oldl,oldr=a.fat[i]
        for p,q in ((l,min(oldl,r)),(max(oldr,l),r)):
            if p<q and p<len(a.d):
                x=raw(a.d)[p:q]
                nonfill=int(np.count_nonzero((x!=0)&(x!=255)))
                if reference is not None and reference.fat[i]==b.fat[i] and a.d[p:q]==reference.d[p:q]:
                    restored+=nonfill
                else:reserved+=nonfill
    for l,r in b.fat:mask[l:r]=False
    p,q=b.reg['FAT'];mask[p:q]=False
    # Alignment added after the last resource may be zero or 0xff only.
    if len(b.d)>lim:
        x=raw(b.d)[lim:]
        mask[lim:]&=(x!=0)&(x!=255)
    header=[int(t)for t in np.flatnonzero(mask[:512])]
    arm9=b.reg['ARM9']
    result={
      'changed_bytes_in_common_length':changes,'length_delta':len(b.d)-len(a.d),
      'files_changed':len(changed),'file_ids':ranges(changed),'fat_entries_changed':len(altered),
      'moved_ids':ranges(moved),'nonpadding_consumed':reserved,'restored_original_slot_nonpadding':restored,
      'header_offsets':header,
      'arm9_changed_bytes':int(mask[slice(*arm9)].sum()),
      'arm7_identical':a.section('ARM7')==b.section('ARM7'),
      'fnt_identical':a.section('FNT')==b.section('FNT'),
      'ovt_identical':all(a.section(k)==b.section(k) for k in ('Overlay9','Overlay7')),
      'overlay_ids_changed':sorted(set(changed)&b.overlayFiles),
      'banner_identical':a.section('banner')==b.section('banner'),
      'outside_target_files_and_fat':int(mask.sum())
    }
    mask[128:132]=False;mask[350:352]=False
    if game=='l3':
        from la3_labels import label_diff
        labels=list(label_diff(a.d))
        for pos,source,repl in labels:
            require(b.d[pos:pos+len(source)+1]==repl+b'\0','Unrecognized battle label')
            mask[pos:pos+len(repl)]=False
        fields=json.loads((Path(__file__).parent/'la3-strings.json').read_text())
        confirmed=[]
        for pos,refs,x,y,en,ru in fields:
            orig=bytes.fromhex(x);update=bytes.fromhex(y);end=pos+len(orig)
            require(len(orig)==len(update) and len(orig)%2==0 and 1095751<=pos and end<1162500,'ARM9 field length')
            require(a.d[pos-1:end+1]==b'\0'+orig+b'\0' and b.d[pos-1:end+1]==b'\0'+update+b'\0','ARM9 text bounds')
            require(refs and all(u(a.d,r)==u(b.d,r)==pos+u(a.d,40)-u(a.d,32) for r in refs),'ARM9 pointer')
            confirmed.append((pos,end))
            mask[pos:end]=False
        require(bounds(confirmed,len(a.d)) and not mask[slice(*arm9)].any(),'Unexpected ARM9 difference')
        result['additional_fields_checked']=len(confirmed)
        result['battle_label_fields_checked']=len(labels)
        result['battle_label_storage_bytes']=sum(len(s)for _,s,_ in labels)
    if game=='l2':
        for key,x,y in [('ARM9',a.section('ARM9'),b.section('ARM9')),('overlay3',a[3],b[3])]:
            if x!=y:result[key+'_text_scan']=paired_strings(x,y,key=='ARM9')
        if result.get('ARM9_text_scan',{}).get('unclassified')==0:mask[slice(*arm9)]=False
    tail=0
    if reference is not None:
        for i,(l,r) in enumerate(b.fat):
            for m,n in (reference.fat[i],a.fat[i]):
                if l!=m or r>=n or not mask[r:n].any():continue
                if b.d[r:n]==reference.d[r:n]:
                    tail+=int(mask[r:n].sum())
                    mask[r:n]=False
    result['unreferenced_tail_matching_other_input']=tail
    result['unclassified_outside']=int(mask.sum())
    if mask.any():result['first_unclassified']=hex(int(np.argmax(mask)))
    return result,changed

def check_names(a,b):
    # A pointer table inside an uncompressed module. Only the name payloads may change.
    require(a.fat[2]==b.fat[2]==(2069852,2282140),'Name table position')
    require(a.overlays[2]==b.overlays[2]==(2,35487424,212288,160,35685904,35685908,2,0),'Name module')
    require(sha(a[2])=='71e64f4d71995e563ec63986ce503eb92e0f93a6e2ae3f15095d8596446c4da8','Name module input')
    require(sha(b[2])=='daa87d714c969aec4ab50240e0b95002d575251c53162c133695382e82dfea4c','Name module result')
    lo,hi=b.fat[2]
    base=35487424-lo
    prev=2274787
    check=bytearray(a[2])
    for ptr in range(2280520,2282120,4):
        p=u(a.d,ptr)-base
        require(u(b.d,ptr)==u(a.d,ptr) and prev+1==p,'Name pointer')
        q=a.d.index(0,p,p+15)
        require(q==b.d.index(0,p,p+15) and p<q<2280520 and (q-p)%2==0,'Name length')
        require(a.d[p-1]==b.d[p-1]==0 and all(137<=v<=159 for v in b.d[p:q:2]),'Name encoding')
        check[p-lo:q-lo]=b.d[p:q]
        prev=q
    require(check==b[2] and prev==2277549,'Unapproved name module bytes')
    return 400

def scan_ds(game,images):
    a,c,b=map(DS,images)
    res={'title_id':b.d[12:16].decode(),'image_bytes':len(b.d),'used_bytes':b.used,'capacity_bytes':b.capacity,
         'files':len(b.fat),'overlays':len(b.overlays),'checks':b.checks,
         'input_exceptions':{k:[s for s,v in x.checks.items() if not v] for k,x in [('roms',a),('beta',c)]}}
    failures=[]
    ids=set()
    for name,obj in [('roms',a),('beta',c)]:
        row,changed=compare(game,obj,b,c if name=='roms' else a)
        ids.update(changed)
        res['vs_'+name]=row
        if row['nonpadding_consumed'] or row['unclassified_outside'] or not all(row[k] for k in ('arm7_identical','fnt_identical','ovt_identical','banner_identical')):failures.append(name+' unexpected bytes')
        names_ok=game=='l3' and row['overlay_ids_changed']==[2] and check_names(obj,b)==400
        if names_ok:row['verified_names']=400
        if name=='beta' and ((row['overlay_ids_changed'] and not names_ok) or (row['arm9_changed_bytes'] and row.get('battle_label_fields_checked')!=15)):failures.append('New executable differences')
        if row['overlay_ids_changed'] and not names_ok and not (game=='l2' and row['overlay_ids_changed']==[3] and row.get('overlay3_text_scan',{}).get('unclassified')==0):failures.append('Overlay modifications')
    res['nested'],err=archive_scan(game,a,b,sorted(ids))
    failures.extend(err);failures.extend(k for k,v in b.checks.items() if not v)
    res['exceptions']=failures
    return res

# Compare GBA revisions by explicit typed regions. GBA has neither NitroFS nor overlays.
def gba_entries(x):
    base=u(x,0x3eb0)-0x08000000
    count=h(x,base+2)
    require(0<base<len(x) and count==4372,'Story header')
    offsets=read(f'{count+1}H',x,base+4)
    require(offsets[0]==4+2*(count+1),'Story index length')
    cursor=base+offsets[0]
    rows=[]
    for a,b in zip(offsets,offsets[1:]):
        p=cursor;cursor+=(b-a)&65535
        require(cursor<=len(x),'Story range')
        rows.append(x[p:cursor])
    return rows,cursor

def gba_cmd(row):
    head=row[:3] if row[:1] in (b'\x8b',b'\x99') else b''
    p=len(head);ops=[]
    while p<len(row):
        op=row[p]
        if op in (128,130,131,132,141,142):
            if op!=128:ops.append(op)
            p+=1
        else:
            require(p+1<len(row),'Half a glyph')
            val=(op<<8)|row[p+1];p+=2
            if val>=32768 or val==0x1000 or 0x4ac<=val<=0x4af:ops.append(val)
    return head,ops

def gba_menu(x):
    base=u(x,0x65d8)-0x08000000
    require(base==0xd434d4 and u(x,base+8)==57,'Menu header')
    rows=[];ranges_=[]
    for i in range(57):
        p=base+u(x,base+12+4*i)
        n=u(x,p);require(n<4096,'Menu count')
        offsets=read(f'{n+1}H',x,p+4)
        require(4+2*(n+1)<=offsets[0] and list(offsets)==sorted(offsets) and p+offsets[-1]<=len(x),'Menu bounds')
        rows.append(n)
        if p>=0x1000000:ranges_.append((p,p+offsets[-1]))
    require(bounds(ranges_,len(x)),'Expanded menu overlap')
    return rows,ranges_

def scan_gba(images):
    a,c,b=images
    scripts=[gba_entries(x)for x in images]
    menus=[gba_menu(x)for x in images]
    require(menus[0][0]==menus[1][0]==menus[2][0],'Menu shape')
    script_end=scripts[2][1]
    require(script_end<=min(l for l,r in menus[2][1]),'Story and menu overlap')
    control_errors=sum(gba_cmd(s)!=gba_cmd(t) for s,t in zip(scripts[0][0],scripts[2][0],strict=True))
    require(len(a)==0x1000000 and len(c)==len(b)==0x2000000,'GBA sizes')
    res={'title_id':b[172:176].decode(),'image_bytes':len(b),'used_story_end':script_end,
         'header_identical':a[:192]==b[:192]==c[:192],
         'header_complement':(-sum(b[160:189])-25)&255==b[189],
         'story_entries':len(scripts[2][0]),'command_mismatches':control_errors,
         'story_entries_changed_vs_beta':sum(s!=t for s,t in zip(scripts[1][0],scripts[2][0],strict=True)),
         'menu_tables':len(menus[2][0]),'menu_entries':sum(menus[2][0])}
    # Explicit extent and permitted block sizes, independent of the output payload.
    icons=[(0xd87bd0,96),(0xd87c30,96),(0xd87e50,96),(0xd87eb0,64),(0xd87ef0,64)]
    icons.extend((p,128)for p in [
      0xdad61c,0xdad99c,0xdada9c,0xdadb1c,0xdaec1c,0xdb339c,0xdb341c,0xdb481c,0xdb489c,
      0xdb491c,0xdb499c,0xdb4a1c,0xdb4a9c,0xdb4b1c,0xdb51dc,0xe54894,0xe54c14,0xe54d14,
      0xe54d94,0xe55e94,0xe5a614,0xe5a694,0xe5c514,0xe5c594,0xe5c614,0xe5c694,0xe5c714,
      0xe5c794,0xe5c814,0xe5ced4,0xe5d214,0xe5d294,0xe5d314,0xe5d394,0xe5d414,0xe5d494,
      0xe5d514,0xe5d594,0xe5d614,0xe5d694,0xe5d714,0xe5d794,0xe5d814,0xe5d894,0xe5dc94,
      0xe5dd14,0xe5dd94,0xe5df94,0xe5e014,0xe5e414,0xe5e714])
    require(bounds([(p,p+n)for p,n in icons],len(a)),'Overlapping GBA graphics')
    res['graphics_blocks_changed_vs_beta']=sum(b[p:p+n]!=c[p:p+n] for p,n in icons)
    issues=[]
    if not res['header_identical'] or not res['header_complement'] or control_errors:issues.append('GBA header or script mismatch')
    for key,source in [('roms',a),('beta',c)]:
        changes=raw(b)!=raw(source.ljust(len(b),b'\xff'))
        count=int(changes[:len(source)].sum())
        regions=[('graphics',p,p+n)for p,n in icons]
        regions.append(('story',0x1000004,max(script_end,scripts[1][1])))
        if key=='roms':
            regions.extend([('story_pointer',0x3eb0,0x3eb4),('story_header',0x1000000,0x1000004),
                         ('menu_index',0xd434e0,0xd434e0+57*4),('font',0xd5ea64,0xd5f33f),
                         ('advances',0xd65e64,0xd65ea9),('system',0xe7ad1c,0xe7bb62),
                         ('name_entry_and_preexisting_art',0xe7bb62,0xec4672)])
            regions.extend(('menus',l,r)for l,r in menus[2][1])
        newer=json.loads((Path(__file__).parent/'sw-zones.json').read_text())
        require(newer['target_sha256']==sha(b),'GBA output hash')
        for l,r,k,i in newer['records']:
            require(0<l<r<=len(b),'GBA extent')
            regions.append(('v03_'+k,l,r))
        classified=Counter()
        for label,l,r in regions:
            classified[label]+=int(changes[l:r].sum())
            changes[l:r]=False
        res['vs_'+key]={'changed_bytes_in_common_length':count,'length_delta':len(b)-len(source),
                        'regions_vs_ff_padding':dict(classified),'unclassified_bytes':int(changes.sum())}
        if changes.any():issues.append(f'{key} unclassified at {int(np.argmax(changes)):#x}')
    res['exceptions']=issues
    return res

def main():
    report={'scope':'Static comparison of user input, prior patch, and output. Counts cover parsed structures only. Executable text scans are pattern checks. This report does not certify gameplay, translation completeness or all graphics.',
            'images':{}}
    for key in ('ch','he','l1','l2','l3','sw'):
        path=key+('.gba' if key=='sw' else '.nds')
        files=[Path(parent,path) for parent in ('roms','beta','out')]
        stamps=[p.stat().st_mtime_ns for p in files]
        images=[p.read_bytes() for p in files]
        try:
            info=scan_gba(images) if key=='sw' else scan_ds(key,images)
            require(stamps==[p.stat().st_mtime_ns for p in files],'Input changed during scan')
        except (ValueError,struct.error,IndexError) as e:
            info={'exceptions':[str(e)]}
        info['sha256']={s:sha(x) for s,x in zip(('roms','beta','out'),images)}
        report['images'][path]=info
        print(path,info['exceptions'][:6],flush=True)
        del images
    result=Path('integrity.json')
    tmp=result.with_suffix(f'.json.{os.getpid()}.tmp')
    tmp.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    tmp.replace(result)
    return int(any(x['exceptions'] for x in report['images'].values()))

if __name__=='__main__':sys.exit(main())
