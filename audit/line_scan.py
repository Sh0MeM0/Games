"""Measure dialogue pages in LA2 and LA3 after applying BPS patches."""
from integrity import DS, Path, Counter, read, require, u, re, json, sha


def pages(game):
    source=DS(Path('out',game+'.nds').read_bytes())
    summary=Counter()
    problems=[]
    if game=='l2':
        arm=source.section('ARM9')
        advance={}
        for start,code,n in [(914374,0x889f,95),(915340,0x8940,48)]:
            for j in range(n):
                advance[(code+j).to_bytes(2,'big')]=arm[start+6*j]
        print(Counter(advance.values()))
        advance={k:v for k,v in advance.items() if 0<v<32}
        require(len(advance)>110,'Font metrics')
        table=source[2430]
        require((len(table)-398)%256==0,'Message slots')
        records=[([2430,j],table[p+2:p+256].split(b'\0',2)[1]) for j,p in enumerate(range(398,len(table),256))]
    else:
        records=[]
        for i in range(2064,2204):
            t=source[i]
            offsets=read(f'{u(t)+1}I',t,4)
            for j,(p,q) in enumerate(zip(offsets,offsets[1:])):
                b=t[p:q].split(b'\0',1)
                require(len(b)==2 and b[1].endswith(b'\0'),'Record delimiter')
                records.append(([i,j],b[1][:-1]))
    for key,text in records:
        summary['records']+=1
        if not text:
            summary['empty']+=1
            continue
        chunks=text.split(b'$p')
        for idx,page in enumerate(chunks):
            if not page:continue
            summary['pages']+=1
            if game=='l3' and b'$e3' in page:
                require(all(s.endswith(b'$e3') for s in page.split(b'$n') if b'$e3' in s),'Prompt position')
                summary['prompt_pages']+=1
                summary['prompt_commands']+=page.count(b'$e3')
                page=page.replace(b'$e3',b'')
            if game=='l2' and page==b' ':
                summary['padding_after_page']+=1
                continue
            if game=='l2' and page in (bytes.fromhex('88fd'),bytes.fromhex('81698260819582618ba492ca816a')):
                # These unchanged fields use full-width Japanese symbols, outside the Latin advance table.
                require(len(page)//2*16<=180,'Special page bound')
                summary['legacy_pages_bounded_at_16px']+=1
                summary['lines']+=1
                continue
            lines=page.split(b'$n')
            if any(len(x)%2 or any(c<128 for c in x[::2])for x in lines):
                summary['special_pages']+=1
                continue
            if game=='l2' and any(x[p:p+2] not in advance for x in lines for p in range(0,len(x),2)):
                summary['special_pages']+=1
                continue
            summary['measured_pages']+=1
            summary['lines']+=len(lines)
            width=max(map(len,lines))
            issues=[]
            if game=='l2':
                pixels=max(sum(advance[x[p:p+2]] for p in range(0,len(x),2)) for x in lines)
                if pixels>180:issues.append('over_180_pixels')
                if width>70:issues.append('over_35_glyphs')
            elif width>38:issues.append('over_38_bytes')
            if len(lines)>2:issues.append('over_two_lines')
            if issues:
                problems.append([*key,idx,issues])
                summary.update(issues)
    summary['flagged_pages']=len(problems)
    return dict(output=sha(source.d),summary=dict(summary),candidates=problems)


if __name__=='__main__':
    data={k:pages(k)for k in ('l2','l3')}
    for k in data:print(k,data[k]['summary'])
    Path('line_scan.json').write_text(json.dumps(data,indent=2)+'\n')
