"""Compare the 0.3.1 fixes with 0.3. Run alongside integrity.py."""
from integrity import DS, Path, require, raw, sha, json, anad, bitstream, archive, dpk, u

def inspect(key, resources):
    fn = key + ('.gba' if key == 'sw' else '.nds')
    before, after = [Path(folder, fn).read_bytes() for folder in ('baseline', 'out')]
    require(len(before) == len(after), 'Image size mismatch')
    changed = raw(before) != raw(after)
    row = dict(base=sha(before), output=sha(after), different_bytes=int(changed.sum()))
    areas = []
    if key == 'sw':
        for start in [0xdb201c, 0xdb209c, 0xdb2d9c, 0xe59294, 0xe59314, 0xe5a014]:
            require(changed[start:start+128].any(), 'Missing shop label')
            areas.append((start, start+128))
        row['shop_labels'] = len(areas)
    elif resources:
        a, b = DS(before), DS(after)
        require(a.fat == b.fat and a.section('FAT') == b.section('FAT'), 'FAT')
        require(a.reg == b.reg and a.section('FNT') == b.section('FNT'), 'FNT')
        actual = [i for i,(l,r) in enumerate(a.fat) if changed[l:r].any()]
        require(resources == actual, 'Resource list')
        row['resources'] = actual
        if key == 'he':
            x,y = a[144],b[144]
            require(anad(x)==anad(y), 'ANAD table mismatch')
            nrecords = 0
            edited = {}
            for j,(p,n,_) in enumerate(anad(x)):
                stop = p+12+3*(n+1)
                require(x[p:stop]==y[p:stop], 'ANAD offset changed')
                offsets = [p+int.from_bytes(x[k:k+3], 'little') for k in range(p+12,stop,3)]
                for l,r in zip(offsets,offsets[1:]):
                    nrecords += 1
                    if x[l:r] != y[l:r]:
                        edited[j] = edited.get(j,0)+1
                        areas.append((l+a.fat[144][0],r+a.fat[144][0]))
            require(nrecords==22133 and edited=={12:9,13:11,14:11,16:9,17:32}, 'Unexpected entries')
            row.update(checked=nrecords, edits_by_table=edited)
        if key == 'ch':
            x,y = a[2167],b[2167]
            items = archive(x,'RAX2')
            require(items == archive(y,'RAX2'), 'Changed RAX2 member or name')
            for _,_,l,r in items:
                if x[l:r] != y[l:r]:
                    bitstream(y[l:r],'LZSS')
                    areas.append((l+a.fat[2167][0],r+a.fat[2167][0]))
            require(len(areas)==9 and len(items)==1254, 'Scenario count')
            x,y=a[2195],b[2195]
            require(dpk(x)==dpk(y), 'Menu bounds')
            require((raw(x)==0).tolist() == (raw(y)==0).tolist(),'NUL positions')
            row.update(archive_members=len(items), scenarios=len(areas))
            areas.append(a.fat[2195])
        if key == 'l3':
            for i in actual:
                require(a[i][:6]==b[i][:6] and a[i][:2]==b'Le', 'Sprite size')
                bitstream(b[i],'Le')
                areas.append(a.fat[i])
            row['unpacked_sizes']=[u(b[i],2) for i in actual]
    for l,r in areas:
        changed[l:r] = False
    row['unclassified_bytes'] = int(changed.sum())
    require(not changed.any(), 'Unexpected difference')
    return row

if __name__ == '__main__':
    expected = dict(l1=[], l2=[], l3=[1131,1133], ch=[2167,2195], he=[144], sw=[])
    report = {k:inspect(k,v) for k,v in expected.items()}
    Path('update.json').write_text(json.dumps(report,indent=2)+'\n')
    print({k:v['different_bytes'] for k,v in report.items()})
