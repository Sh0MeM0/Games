// Greedy BPS generator. Build: g++ -O3 -std=c++17 mkbps.cpp -lz -o mkbps
#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <stdexcept>
#include <vector>
#include <zlib.h>

using U = uint32_t;
using Bytes = std::vector<uint8_t>;
Bytes readFile(const char* path) {
    std::ifstream in(path, std::ios::binary | std::ios::ate);
    if (!in) throw std::runtime_error(path);
    auto n=in.tellg();
    if (n<0 || n>=0x40000000) throw std::runtime_error("input size must be below 1 GiB");
    Bytes b{ }; b.resize(size_t(n)); in.seekg(0);
    if (n && !in.read((char*)b.data(), n)) throw std::runtime_error(path);
    return b;
}
static U word(const Bytes& b,U p) { U v; std::memcpy(&v,b.data()+p,4); return v; }
static U common(const Bytes& a,U x,const Bytes& b,U y) {
    if (x>=a.size() || y>=b.size()) return 0;
    U lim=std::min(a.size()-x,b.size()-y),n=0;
    while (n+8<=lim && std::memcmp(a.data()+x+n,b.data()+y+n,8)==0) n+=8;
    while (n<lim && a[x+n]==b[y+n]) ++n;
    return n;
}
static void number(Bytes& out,U n) {
    while (n>=128) { out.push_back(n&127); n=(n>>7)-1; }
    out.push_back(n|128);
}
static U encodedLength(U n) {
    U count=1;
    while (n>=128) { ++count; n=(n>>7)-1; }
    return count;
}
static void checksum(Bytes& out,const Bytes& b) {
    U crc=crc32_z(0,b.data(),b.size());
    for (U j=0;j<4;++j) out.push_back(crc>>(8*j));
}
struct Bucket {
    U pos[4]={};
    void add(U p) {
        pos[3]=pos[2];pos[2]=pos[1];pos[1]=pos[0];pos[0]=p+1;
    }
};
static U hash4(U x) {
    x^=x>>16; x*=0x7feb352dU; x^=x>>15;
    x*=0x846ca68bU; x^=x>>16;
    return x&((1u<<22)-1);
}
int main(int argc, char** argv) try {
    if (argc!=4) { std::fprintf(stderr,"usage: mkbps input output patch.bps\n"); return 2; }
    const Bytes s=readFile(argv[1]), t=readFile(argv[2]);
    Bytes patch={'B','P','S','1'}; number(patch,s.size()); number(patch,t.size()); number(patch,0);
    std::vector<Bucket> sh(1<<22),th(1<<22);
    // Dense indexing where the input differs. A sparser index elsewhere
    // also discovers data copied from long, unchanged regions.
    for (U p=0;p+4<=s.size();) {
        U key=word(s,p);
        sh[hash4(key)].add(p);
        p+=(p+4<=t.size() && word(t,p)==key) ? 4 : 1;
    }
    U pos=0,lit=0,relative[2]={},stats[4]={};
    auto flush=[&]() {
        if (pos==lit) return;
        number(patch,((pos-lit-1)<<2)|1);
        patch.insert(patch.end(),t.begin()+lit,t.begin()+pos);
        stats[1]+=pos-lit;
    };
    while (pos<t.size()) {
        U n=common(s,pos,t,pos),op=0,at=pos,delta=0;
        int saved=n ? int(n)-int(encodedLength((n-1)<<2)) : 0;
        if (n<24 && pos+4<=t.size()) {
            U key=word(t,pos),h=hash4(key);
            for (U k=0;k<2;++k) {
                const Bytes& source=k ? t:s;
                const Bucket& bucket=k ? th[h]:sh[h];
                auto candidate=[&](U x) {
                    if (x>=source.size() || source.size()-x<4 || (k&&x>=pos) || word(source,x)!=key) return;
                    U len=common(source,x,t,pos);
                    U d=x<relative[k] ? 2*(relative[k]-x)+1:2*(x-relative[k]);
                    int gain=int(len)-int(encodedLength((len-1)<<2)+encodedLength(d));
                    if (gain>saved) { n=len;op=k+2;at=x;delta=d;saved=gain; }
                };
                candidate(relative[k]);
                for (auto off:bucket.pos) if (off) candidate(off-1);
                if (k && pos>0) candidate(pos-1);
            }
        }
        if (!n || (saved<2 && pos>lit)) {
            if (pos+4<=t.size()) th[hash4(word(t,pos))].add(pos);
            ++pos;continue;
        }
        flush();
        number(patch,((n-1)<<2)|op);
        if (op>=2) { number(patch,delta); relative[op-2]=at+n; }
        stats[op]+=n;
        if (op!=0 || n<=256) {
            for (U j=pos;j<pos+n && j+4<=t.size();++j) th[hash4(word(t,j))].add(j);
        }
        pos+=n; lit=pos;
    }
    flush(); checksum(patch,s); checksum(patch,t); checksum(patch,patch);
    std::ofstream out(argv[3],std::ios::binary);
    out.write((const char*)patch.data(),patch.size()); out.close();
    if(!out) throw std::runtime_error(argv[3]);
    std::printf("%s: %zu bytes (SourceRead=%u TargetRead=%u SourceCopy=%u TargetCopy=%u)\n",argv[3],patch.size(),stats[0],stats[1],stats[2],stats[3]);
    return 0;
} catch(const std::exception& e) {std::fprintf(stderr,"%s\n",e.what());return 1;}
