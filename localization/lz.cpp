#include <stdint.h>
#include <vector>
#include <array>
#include <algorithm>
using namespace std;
extern "C" int pack10(const uint8_t* d,int n,uint8_t* dst){
 vector<int> prev(n,-1),dict(65536,-1);
 for(int i=0;i+2<n;i++){int key=(d[i]*109+d[i+1]*17+d[i+2]*257)&65535;prev[i]=dict[key];dict[key]=i;}
 vector<array<int,8>> cost(n+1);vector<array<uint16_t,8>> match(n);
 for(int i=n-1;i>=0;i--){
 int best=2,offset=0;
 for(int k=prev[i];k>=0&&i-k<=4096;k=prev[k]){
 if(i-k<2)continue;
 int l=0;while(l<18&&l+i<n&&d[k+l]==d[i+l])l++;
 if(l>best){best=l;offset=i-k;if(l==18)break;}
 }
 for(int z=0;z<8;z++){
 int j=(z+1)%8;int c=1+cost[i+1][j];int v=0;
 for(int l=best;l>=3;l--){
 int t=2+cost[i+l][j];
 if(t<c) {v=((l-3)<<12)|(offset-1);c=t;}
 }
 cost[i][z]=c+(z==0);match[i][z]=v;
 }
 }
 int p=4;dst[0]=16;dst[1]=n;dst[2]=n>>8;dst[3]=n>>16;
 for(int i=0;i<n;){
 int f=p++;dst[f]=0;
 for(int z=0;z<8&&i<n;z++){
 int v=match[i][z];if(!v){dst[p++]=d[i++];continue;}
 dst[f]|=128>>z;dst[p++]=v>>8;dst[p++]=v;i+=3+(v>>12);
 }
 }
 return p;
}
