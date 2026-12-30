"""Read back both fonts, matching embedded glyphs against the reviewed Cyrillic set."""
from integrity import *
from hashlib import sha256
def digest(b):return sha256(b.tobytes()).hexdigest()
def glyphsets(ds):
    def unfold(b):
        x=raw(b)
        return np.column_stack((x&15,x>>4))
    return (unfold(ds[287]).reshape(-1,2,2,8,8).transpose(0,1,3,2,4).reshape(-1,16,16),
            unfold(ds[290]).reshape(-1,8,8))
def names(ds):
    table=json.loads(Path(__file__).with_name('namecheck.json').read_text(encoding='utf-8'))
    large,mini=glyphsets(ds)
    require(len(table['names'])==400,'Entries')
    for n,name in enumerate(table['names']):
        p=u(ds.d,2280520+4*n)-35487424+ds.fat[2][0]
        q=ds.d.index(0,p,p+15)
        buf=ds.d[p:q]
        require(0<len(name)<=len(buf) and len(buf)%2==0,'Name length')
        symbols=[]
        for h,l in zip(buf[::2],buf[1::2]):
            a=623+(h-136)*192+l-159-16*int(h>=152)
            b=846+(h-136)*188+l-159+int(l<127)
            require(137<=h<=159 and 64<=l<=252 and l not in (92,127) and 0<=b<len(mini) and 0<=a<len(large),'Code range')
            symbols.append((a,b))
        def valid(t):
            for (a,b),i in zip(symbols,range(0,len(t),2),strict=True):
                glyph=t[i:i+2]
                if digest(mini[b])!=table['small'].get(glyph):return False
                for c,k in zip(glyph,(0,5)):
                    if digest(large[a,:,k:k+5])!=table['large'].get(c):return False
            return True
        choices=[' '*i+name+' '*(len(buf)-i-len(name))for i in range(len(buf)-len(name)+1)]
        matches=[s for s in choices if valid(s)]
        require(len(matches)==1,'Small/large glyph mismatch at '+str(n))
        yield n,name,matches[0],symbols
if __name__=='__main__':
    a,b=[DS(Path(d,'l3.nds').read_bytes())for d in ('baseline','out')]
    check_names(a,b)
    pairs=set();changed=set();slots=0;rows=list(names(b))
    require(a[287]==b[287],'Base font changed')
    for _,_,_,syms in rows:
        slots+=len(syms)
        for ia,ib in syms:
            pairs.add(ib)
    for i in range(len(a[290])//32):
        if a[290][i*32:i*32+32]!=b[290][i*32:i*32+32]:changed.add(i)
    require(changed<=pairs,'Unrelated small font change')
    report=dict(sha256=sha(b.d),entries=len(rows),pair_occurrences=slots,unique_pairs=len(pairs),mini_tiles_changed=len(changed),large_font_unchanged=True,large_and_small_mismatches=0)
    print(report)
    Path('names.json').write_text(json.dumps(report,indent=2)+'\n')
