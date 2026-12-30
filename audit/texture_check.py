"""Render affected tile maps and check their pixels against 0.5 outside the translated labels."""
from pathlib import Path
import ndspy.lz10
import json
from struct import unpack_from
import numpy as np
from integrity import DS, u, h, read, require, raw


def tiles(s):
    v=raw(s)
    return np.column_stack((v&15,v>>4)).ravel()


def tile_order(p,width):
    return p.reshape(-1,width//8,8,8).transpose(0,2,1,3).reshape(-1,width)


def layer(x,j):
    off,length=read("II",x,32+j*8)
    return x[off:off+4].decode(),x[off+16:off+length]

def rect(mask,x,y,w,h):
    require(0<=x<x+w<=mask.shape[1] and 0<=y<y+h<=mask.shape[0],"Bad rectangle")
    mask[y:y+h,x:x+w]=True
def inflate(inp):
 assert inp[:2]==b'Le'
 n=unpack_from('<I',inp,2)[0];assert 0<n<65536
 src=iter(inp[6:]);out=[]
 while len(out)<n:
  ctl=next(src)
  for shift in range(0,8,2):
   t=(ctl>>shift)%4
   if t==0:
    val=next(src)+next(src)*256;d=val%4096+5;size=val//4096+3
   elif t==1:
    val=next(src);d=1+val%4;size=val//4+2
   else:d=0;size=(1 if t==2 else 3)
   assert d<=len(out)
   for _ in range(size):out.append(out[-d]if d else next(src))
   if len(out)==n:return bytes(out)
   assert len(out)<n
 raise ValueError('incomplete')

def board(tex,grid,width):
    bank=tiles(tex).reshape(-1,8,8)
    m=np.frombuffer(grid,'<u2').reshape(-1,width)
    q=bank[m & 1023]
    for axis,bit in [(2,1024),(1,2048)]:
        flip=(m&bit)!=0
        q[flip]=np.flip(q[flip],axis)
    return (q+(m>>12)[:,:,None,None]*16).transpose(0,2,1,3).reshape(-1,width*8)


def compare(pair,areas,palette):
    a,b=pair
    require(a.shape==b.shape,'Image size')
    ok=np.zeros_like(a,bool)
    for x,y,w,h,t,*_ in areas:
        rect(ok,x,y,w,h)
        require(t and np.any(a[y:y+h,x:x+w]!=b[y:y+h,x:x+w]),'Empty label')
    p=np.frombuffer(palette,'<u2')
    m=(p[a]!=p[b])|((a%16==0)!=(b%16==0))|(a%16!=b%16)
    require(not np.any(m & ~ok),'Out-of-area change')
    return dict(pixels=int(m.sum()),regions=len(areas),outside=0)


def ui1(before,after,info):
    result={}
    entries={}
    for i,j,seq,bb in info:
        entries.setdefault((i,j),{})[seq]=bb
    for (i,j),maps in entries.items():
        src,dst=before[i],after[i]
        if i==63:
            require(j==18 and list(maps)==[20] and layer(src,19)==layer(dst,19),'Demo label bank')
            _,pl=layer(src,19)
            pair=[]
            for t in (src,dst):
                tag,tex=layer(t,18)
                ty,grid=layer(t,20)
                require(tag=='NCGR' and ty=='NSCR' and u(tex,40)==32768 and u(grid,32)==1536,'Demo map')
                pair.append(board(tex[48:48+32768],grid[36:36+1536],32))
            result['63/18/20']=compare(pair,maps[20],pl[40:40+u(pl,32)])
            continue
        if i in (55,56,60):
            require(len(maps)==1,'Single object')
            k,area=next(iter(maps.items()))
            pos=48+32*k
            left,right=layer(src,j),layer(dst,j)
            require(left[0]==right[0]=='NCGR','Object bank')
            a,b=left[1],right[1]
            require(pos+128<=48+u(a,40) and a[:pos]==b[:pos] and a[pos+128:]==b[pos+128:],'Sprite slot')
            u0,v0=[tile_order(tiles(t[pos:pos+128]),32) for t in (a,b)]
            require(np.array_equal(u0==0,v0==0),'Sprite transparency')
            for rom,window in [(before,u0),(after,v0)]:
                raw33=ndspy.lz10.decompress(layer(rom[33],8)[1])
                z=119 if area[0][-1]=='СОВЕТ' else 133
                ref=tile_order(tiles(raw33[48+z*32:48+(z+4)*32]),32)
                if z==119:
                    ref=np.array([0,5,2,4,255,255,255,1,255,3],np.uint8)[np.roll(ref,-1,axis=0)]
                require(np.array_equal(window,ref),'Sprite duplicate')
            result[f'{i}/{j}/object']=compare([u0,v0],area,np.arange(16,dtype='<u2').tobytes())
            continue
        banks=[]
        for data in (src,dst):
            tag,blk=layer(data,j)
            require(tag=='pNCG' and blk[:1]==b'\x10','Texture type')
            banks.append(ndspy.lz10.decompress(blk))
        n=u(banks[0],40)
        a,b=banks
        require(a[:48]==b[:48] and a[48+n:]==b[48+n:] and len(a)==len(b),'NCGR structure')
        if i==33 and j in [52,55]:
            require(layer(src,53)==layer(dst,53) and layer(src,54)==layer(dst,54),'Direct palette and map')
            pl=layer(src,53)[1]
            pal=pl[40:40+u(pl,32)]
            result[f'{i}/{j}/direct']=compare([tile_order(tiles(t[48:48+n]),256)for t in banks],maps[54],pal)
            sc=layer(src,54)[1]
            pair=[board(t[48:48+n],sc[36:36+u(sc,32)],32)for t in banks]
            result[f'{i}/{j}/view']=compare(pair,[[40,72,184,48,'message']],pal)
            continue
        z=6 if i==31 and j==7 else j+1 if i in (34,35,36) else j-2
        tag,p=layer(src,z)
        require(tag=='NCLR' and layer(dst,z)==(tag,p),'Palette replaced')
        for k in range(j+1,u(src,4)):
            typ,ma=layer(src,k)
            if (i,j,k)==(31,7,13):
                # The next bank is NCLR/NSCR/pNCG, with a separate 256-colour sheet.
                for j0,kind in [(13,'NCLR'),(14,'NSCR'),(15,'pNCG')]:
                    require(layer(src,j0)==layer(dst,j0) and layer(dst,j0)[0]==kind,'Adjacent bank')
                require(u(ndspy.lz10.decompress(layer(src,15)[1]),28)==4,'Adjacent NCGR depth')
                break
            if typ in ('pNCG','NCGR'):break
            if typ!='NSCR':continue
            ty,mb=layer(dst,k)
            q=u(ma,32)
            require(ty==typ and ma[:36]==mb[:36] and ma[36+q:]==mb[36+q:] and len(ma)==len(mb),'Map structure')
            pair=[board(t[48:48+n],g[36:36+q],h(g,24)//8)for t,g in zip(banks,(ma,mb))]
            result[f'{i}/{j}/{k}']=compare(pair,maps.pop(k,[]),p[40:40+u(p,32)])
        require(not maps,'Map missing')
    return result


def ui23(a,b,info):
    result={}
    for i,ls in info:
        require(a[i+1]==b[i+1],'Palette replaced')
        tex=[inflate(t[i]) for t in (a,b)]
        require(len(tex[0])==len(tex[1]),'Bank length')
        if i==1658:
            pair=[]
            for t in tex:
                f=tiles(t).reshape(4,24,8,8)
                require(f.size==6144,'Buttons')
                pair.append(np.vstack([np.hstack([tile_order(part[:8],32),tile_order(part[8:16],32)]) for part in f]))
            require(np.array_equal(tiles(tex[0]).reshape(4,24,8,8)[:,16:],tiles(tex[1]).reshape(4,24,8,8)[:,16:]),'Button edges')
            require(np.array_equal(pair[0]==0,pair[1]==0),'Button transparency')
            result[str(i)]=compare(pair,ls,np.arange(16,dtype='<u2').tobytes())
            continue
        if i in (1091,6279):
            pair=[tile_order(tiles(z),64)for z in tex]
        else:
            tables=[inflate(t[i+2])for t in (a,b)]
            x,y=tables
            w,r,off,pitch=unpack_from('<4I',x)
            stop=off+r*pitch
            require(off==16 and w*2==pitch and x[:off]==y[:off] and x[stop:]==y[stop:] and len(x)==len(y),'Map size')
            pair=[board(t,s[off:stop],w) for t,s in zip(tex,tables)]
        result[str(i)]=compare(pair,ls,a[i+1])
    return result


if __name__=='__main__':
    report={}
    for k in range(1,4):
        game='l'+str(k)
        a,b=[DS(Path(d,game+'.nds').read_bytes())for d in ('baseline','out')]
        spec=json.loads(Path(__file__).with_name(f'battle{k}.json').read_text(encoding='utf8'))
        if k==1:r=ui1(a,b,spec)
        elif k==2:r=ui23(a,b,[(i,v)for i,j,l,v in spec])
        else:r=ui23(a,b,[(int(i),o['labels'])for i,o in spec.items()])
        report[game]=r
        print(game,len(r),sum(t['pixels']for t in r.values()),sum(t['regions']for t in r.values()))
    Path('texture_check.json').write_text(json.dumps(report,indent=2)+'\n')
