"""Static differences between patches 0.5 and 0.6. See README.md for inputs."""
from integrity import *
def load_file(n):return json.loads(Path(__file__).with_name(n+'.json').read_text(encoding='utf8'))
permitted={'ch': [2167, 2173, 2174, 2178, 2184, 2188, 2193, 2195], 'he': [134, 141, 144, 146, 147, 151, 152], 'l1': [31, 38, 39, 40, 41, 42, 43, 44, 61, 62, 63, 173, 174], 'l2': [2430, 12195, 12197, 12198, 12204]}
def check(key):
    path=key+('.gba' if key=='sw' else '.nds')
    x=Path('baseline',path).read_bytes()
    y=Path('out',path).read_bytes()
    require(len(x)==len(y),'image length')
    m=raw(x)!=raw(y)
    report=dict(previous_sha256=sha(x),out_sha256=sha(y),size=len(x),different_bytes=int(m.sum()))
    require(x[:192]==y[:192],'header')
    if key=='sw':
        zones=[(a,b)for a,b,*_ in load_file('sw6-zones')['records']]
        require(sha(y)==load_file('sw6-zones')['target_sha256'],'GBA target')
        require(x[0x3eb0:0x3eb4]==y[0x3eb0:0x3eb4] and x[0xd434e0:0xd434e0+228]==y[0xd434e0:0xd434e0+228],'GBA pointers')
        for p in [u(x,0x3eb0)-0x08000000]+[0xd434d4+j for j in read('57I',x,0xd434e0)]:
            k=6+2*(h(x,p+2) if p==u(x,0x3eb0)-0x08000000 else u(x,p))
            require(x[p:p+k]==y[p:p+k],'Entry pointers')
        report['story_and_menu_indices']=58
    else:
        a,b=DS(x),DS(y)
        require(a.reg==b.reg and a.fat==b.fat and a.section('FAT')==b.section('FAT'),'FAT mismatch')
        report['fat_entries']=len(a.fat)
        ids=[i for i,(l,r) in enumerate(a.fat) if m[l:r].any()]
        report['resource_ids']=ranges(ids)
        if key in permitted:require(permitted[key]==ids,'resource set')
        zones=[a.fat[i]for i in ids]
        if key in ['ch','l1']:
            c=Counter()
            for i in ids:
                src,dst=a[i],b[i]
                if src[:4] in (b'MAIN',b'RAX2'):
                    kind=src[:4].decode()
                    old=archive(src,kind)
                    require(old==archive(dst,kind),'Archive boundaries')
                    c[kind+'_entries']+=len(old)
                    for j,(tag,name,p,q) in enumerate(old):
                        if tag==b'mind':
                            require(src[p:q]==dst[p:q],'mind references')
                            la1_index(src,dst,old,old,j,c)
                elif key=='ch' and i in (2173,2174,2178,2184,2195):
                    require(dpk(src)==dpk(dst),'DPK string positions')
                    dpk_check(src,dst,c)
            report['archives']=dict(c)
        if key=='ch':zones=load_file('ch6-zones')
        if key=='l1':
            zones=load_file('la6-1-zones')
        if key=='l2':
            zones=load_file('la6-2-zones')
            src,dst=a[2430],b[2430]
            require(src[:398]==dst[:398] and (len(src)-398)%256==0,'Message header')
            count=0
            for pos in range(398,len(src),256):
                x0,y0=src[pos:pos+256],dst[pos:pos+256]
                if x0==y0:continue
                sx,tx,px=x0[2:].split(b'\0',2)
                sy,ty,py=y0[2:].split(b'\0',2)
                require(x0[:2]==y0[:2] and sx==sy and not any(px+py),'Message fields')
                require(tx.count(b'$p')==ty.count(b'$p'),'Keep page count')
                for t in (tx,ty):
                    require(all(z in (b'$p',b'$n')for z in re.findall(rb'\$.',t)),'Unexpected text command')
                if (pos-398)//256==10226:
                    require(tx.endswith(b'$p ') and ty.endswith(b'$p '),'Preserve trailing space')
                    ty=ty[:-1]
                require(ty.endswith(b'$p') and all(len(z)<=70 for z in re.split(rb'\$[np]',ty)),'Line limit')
                count+=1
            report.update(records=(len(src)-398)//256,edited=count)
        if key=='he':
            zones=load_file('he6-zones')
            old,new=a[144],b[144]
            require(anad(old)==anad(new),'ANAD tables')
            count=0
            for p,n,_ in anad(old):
                stop=p+12+3*(n+1)
                require(old[p:stop]==new[p:stop],'ANAD addresses')
                count+=n
            report['anad_records']=count
            report['chapter_screens_verified']=chapter_check(a[146],b[146])
        if key=='l3':
            require([i for i in ids if not 2064<=i<2204]==[2,290,1393,1658,1727,1733,1751],'LA3 assets')
            zones=load_file('la6-3-zones')
            report['names_verified']=check_names(a,b)
            tips=[]
            for j in range(18):
                p=j*400
                raw1=a[1393][p:p+400]
                raw2=b[1393][p:p+400]
                if j>=16:require(raw1==raw2,'Unused hints')
                if raw1==raw2:continue
                t1,v=raw1.split(b'\0',1)
                t2,w=raw2.split(b'\0',1)
                require(v==w and not any(w),'Hint padding')
                require([(m.start(),m.group())for m in re.finditer(rb'\$p',t1)]==[(m.start(),m.group())for m in re.finditer(rb'\$p',t2)],'Hint pages')
                lines=[p.split(b'$n')for p in t2.split(b'$p')if p]
                require(all(len(s)<=2 and all(len(l)<=38 and len(l)%2==0 for l in s) for s in lines),'Hint bounds')
                tips.append([j,len(lines),sum(map(len,lines))])
            report['hints']=tips
            c=Counter()
            for i in range(2064,2204):
                t=a[i];s=b[i]
                require(t[:8+4*u(t)]==s[:8+4*u(s)],'Story record index')
                la3_index(t,s,c)
                offsets=read(f'{u(t)+1}I',t,4)
                for p,q in zip(offsets,offsets[1:]):
                    if t[p:q]==s[p:q]:continue
                    c['new_edits']+=1
                    tn,tmsg=t[p:q].split(b'\0',1)
                    sn,smsg=s[p:q].split(b'\0',1)
                    require(tn==sn and [len(z) for z in tmsg.split(b'$p')]==[len(z) for z in smsg.split(b'$p')],'Edited page boundary')
                    require(tmsg.count(b'$e3')==smsg.count(b'$e3'),'Prompt command')
                    for z in smsg[:-1].replace(b'$e3',b'').split(b'$p'):
                        require(all(len(l)<=38 for l in z.split(b'$n')),'Edited line width')
            require(not c['hyphens_to_doublebyte'],'Command drift')
            report['story']=dict(c)
    require(all(x[l:r]!=y[l:r]for l,r in zones),'Empty intervals')
    report['allowed_regions']=len(zones)
    require(bounds(zones,len(x)),'overlapping or invalid regions')
    for l,r in zones:m[l:r]=False
    report['unclassified_bytes']=int(m.sum())
    require(not m.any(),'Unclassified')
    return report
if __name__=='__main__':
    data={}
    for k in ('l1','l2','l3','ch','he','sw'):
        data[k]=check(k)
        print(k,data[k]['different_bytes'],data[k].get('resource_ids'),flush=True)
    Path('delta.json').write_text(json.dumps(data,indent=2)+'\n')
