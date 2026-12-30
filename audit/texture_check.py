"""Re-read the 0.4 UI sheets of the first two Luminous Arc games.
Run alongside delta.py. Ranges refer to the uncompressed 4-bit pixel streams.
"""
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


def report(a,b,mask,count):
    require(a.shape==b.shape==mask.shape,"Layer size changed")
    m=a!=b
    require(m.any() and not (m & ~mask).any(),"Missing translation or out-of-area pixels")
    return dict(pixels_changed=int(m.sum()),rectangles=count,outside=0)


def ui1(before,after):
    entries=json.loads(Path(__file__).with_name("battle1.json").read_text(encoding="utf-8"))
    results={}
    for i,j,typ,areas in entries:
        t,x=layer(before[i],j)
        t1,y=layer(after[i],j)
        require(t==t1==typ and len(x)==len(y),"Block moved")
        if t=="pNCG":
            x,y=map(ndspy.lz10.decompress,(x,y))
        size=u(x,40)
        require(x[:48]==y[:48] and x[48+size:]==y[48+size:],"Non-graphic bytes")
        pixels=[tiles(v[48:48+size]) for v in (x,y)]
        if t=="NCBR":a,b=[f.reshape(-1,h(x,26)*8) for f in pixels]
        else:a,b=[tile_order(f,256) for f in pixels]
        mask=np.zeros(a.shape,bool)
        for l,r,w,height,name in areas:rect(mask,l,r,w,height)
        results[f"{i}/{j}"]=report(a,b,mask,len(areas))
    return results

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
def indices(mp):
 w,h,off,pitch=unpack_from('<IIII',mp)
 for y in range(h*8):
  for x in range(w*8):
   val=unpack_from('<H',mp,off+(y//8)*pitch+2*(x//8))[0];assert val<4096
   u=x%8;v=y%8
   if val&1024:u=7-u
   if val&2048:v=7-v
   yield x,y,(val&1023)*64+v*8+u
def check(i,x,y):
 if i==12198:
  if 8<=x<24 and y>=168 and y<184:return False
  if 27<=x<29 and y in range(173,180):return False
  if 23<=x<64 and y in (181,182):return False
  return 123<=x<254 and 0<=y<23 or 3<=x<149 and 169<=y<192 or 153<=x<167 and 171<=y<180 or 85<=x<124 and 73<=y<83 or 75<=x<106 and 93<=y<100 or 80<=x<96 and 105<=y<113
 if i==12204:
  if 135<=x<167 and y in (38,39):return False
  if 112<=x<120 and 57<=y<62:return False
  return 135<=x<254 and 28<=y<45 or 9<=x<23 and 27<=y<36 or 128<=x<162 and 11<=y<21 or 106<=x<128 and 33<=y<38 or 106<=x<132 and (57<=y<62 or 65<=y<70) or 8<=x<20 and 89<=y<94
 assert i==12273
 return 49<=x<119 and 13<=y<24 or 56<=x<112 and 27<=y<40


def ui2(before,after):
    entries=json.loads(Path(__file__).with_name("battle2.json").read_text(encoding="utf-8"))
    results={}
    for i,areas in entries:
        a,b=[tiles(inflate(g[i])) for g in (before,after)]
        mask=np.zeros(a.shape,bool)
        if i in (12198,12204,12273):
            require(before[i+1]==after[i+1] and before[i+2]==after[i+2],"Palette or map changed")
            require(np.array_equal(a==0,b==0),"Transparency changed")
            for x,y,k in indices(inflate(before[i+2])):
                if a[k]!=b[k]:
                    require(check(i,x,y),"Unexpected tile reuse")
                    mask[k]=True
        else:
            for index,widths,height,x,y,w,ht,name in areas:
                window=np.zeros((height,sum(widths)),bool)
                rect(window,x,y,w,ht)
                p=index*256
                left=0
                for width in widths:
                    block=window[:,left:left+width]
                    out=block.reshape(-1,8,width//8,8).transpose(0,2,1,3).ravel()
                    mask[p:p+len(out)]|=out
                    p+=len(out)
                    left+=width
        results[str(i)]=report(a,b,mask,len(areas))
    return results


def main():
    if not __debug__:raise ValueError("Run without -O")
    results={}
    for key,fn in [("l1",ui1),("l2",ui2)]:
        results[key]=fn(*(DS(Path(root,key+".nds").read_bytes())for root in ["baseline","out"]))
        print(key,sum(d["rectangles"]for d in results[key].values()))
    Path("texture_check.json").write_text(json.dumps(results,indent=2)+"\n",encoding="utf-8")


if __name__=="__main__":main()
