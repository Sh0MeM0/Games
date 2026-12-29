'use strict'
// node desktop/test/icon.cjs <runtime or unpacked setup directory>
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const RE=require('resedit')
const dir=path.resolve(process.argv[2])
const expected=require('../ico.cjs')(fs.readFileSync(path.resolve(__dirname,'../../public/icon.png')))
const ico=fs.readFileSync(path.join(dir,'resources','EcoVodProekt.ico'))
assert.deepEqual(ico,expected)
const pe=RE.NtExecutable.from(fs.readFileSync(path.join(dir,'Orbita.exe')))
const {entries}=RE.NtExecutableResource.from(pe)
const group=RE.Resource.IconGroupEntry.fromEntries(entries)[0]
assert.equal(group.icons.length,ico.readUInt16LE(4))
const sizes=group.icons.map((item,n)=>{
 const ptr=6+16*n
 const start=ico.readUInt32LE(ptr+12),size=ico.readUInt32LE(ptr+8)
 const data=entries.find(e=>e.type===3&&e.id===item.iconID&&e.lang===group.lang)
 assert.equal(item.width,ico[ptr])
 assert.equal(item.height,ico[ptr+1])
 assert.equal(item.bitCount,32)
 assert.equal(item.dataSize,size)
 assert.deepEqual(Buffer.from(data.bin),ico.subarray(start,start+size))
 return item.width||256
})
for(const size of [16,20,24,32,40,48,64,256])assert(sizes.includes(size))
console.log('Verified logo in EXE and ICO:',sizes.join(', '))
