"""Static differences between patches 0.2 and 0.3.1. See README.md for inputs."""
from integrity import *
def load_file(n):return json.loads(Path(__file__).with_name(n+'.json').read_text(encoding='utf8'))
permitted={'ch':[2167,2173,2174,2178,2179,2186,2191,2195,2197],'l1':[38,55,179],
           'l2':[1985,2001,2044,2049,2430,2469,2476,12173],'he':[144,150,151]}
def check(key):
    path=key+('.gba' if key=='sw' else '.nds')
    x=Path('previous',path).read_bytes()
    y=Path('out',path).read_bytes()
    require(len(x)==len(y),'image length')
    m=raw(x)!=raw(y)
    report=dict(previous_sha256=sha(x),out_sha256=sha(y),size=len(x),different_bytes=int(m.sum()))
    require(x[:192]==y[:192],'header')
    if key=='sw':
        zones=[(a,b)for a,b,*_ in load_file('sw-zones')['records']]
        require(sha(y)==load_file('sw-zones')['target_sha256'],'GBA target')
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
        if key=='he':
            zones=load_file('he-zones')
            old,new=a[144],b[144]
            require(anad(old)==anad(new),'ANAD tables')
            count=0
            for p,n,_ in anad(old):
                stop=p+12+3*(n+1)
                require(old[p:stop]==new[p:stop],'ANAD addresses')
                count+=n
            report['anad_records']=count
        if key=='l3':
            zones=load_file('la3-zones')
            start,end=b.fat[290]
            require(end-start==7132*32,'Mini font length')
            touched=set()
            field_set={(l,r)for l,r in zones if start<=l<end}
            for pos,refs,src,dst,en,ru in load_file('la3-strings'):
                code=bytes.fromhex(dst)
                for hi,lo in zip(code[::2],code[1::2]):
                    require(137<=hi<=149 and 64<=lo<=252 and lo!=127,'Character code')
                    glyph=846+(hi-136)*188+lo-159+int(lo<127)
                    p=start+32*glyph
                    require((p,p+32) in field_set and all(z in (0,1,16,17)for z in y[p:p+32]),'8x8 bitmap')
                    touched.add(glyph)
            require(len(touched)==414 and len(field_set)==414,'Unexpected font glyph')
            report['font8x8_tiles_checked']=len(touched)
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
                    for z in smsg[:-1].split(b'$p'):
                        require(all(len(l)<=38 for l in z.split(b'$n')),'Edited line width')
            require(not c['layout_changes']and not c['hyphens_to_doublebyte'],'Command drift')
            report['story']=dict(c)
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
