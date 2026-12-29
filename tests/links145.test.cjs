'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {parseInvitation,rawInvitation}=require('../desktop/invitations.cjs')
const net=require('../desktop/internet.cjs')

test('Windows launch, second instance and mail links carry the same validated LAN parameters',()=>{
 const link='orbita://join?host=192.168.10.5&code=4ABCDEF12345'
 for(const entry of [link,link.replace('?','/?'),encodeURIComponent(link),link.replace('&','&amp;'),'"'+link+'"']){
   const raw=rawInvitation(['Orbita.exe','--',entry,'--original-process-start-time=1'])
   assert.deepEqual(parseInvitation(raw),{ip:'192.168.10.5',code:'4ABCDEF12345'})
 }
 assert.equal(rawInvitation(['--link='+link,'file:///'+link]),null)
 for(const entry of [link.slice(0,-1),link+'&code=9ABCDEF12345','orbita://join/v2','orbita://join/%','orbita://wrong?name=1']){
   assert.match(parseInvitation(entry).error,/повреждена/)
 }
})
test('New internet links survive fragment stripping and old escaped invitations still validate',()=>{
 const peer={mode:'direct',address:'127.0.0.1',id:'a'.repeat(64),hint:''}
 const ticket='b'.repeat(64)
 const link=net.invitation(peer,ticket)
 assert(!link.includes('#'))
 const old=link.replace('/v2/','/v2#')
 for(const entry of [old,old.replace('#','%23'),link,link+'/',link.replace('orbita://join','ORBITA://JOIN')]){
   const item=parseInvitation(entry)
   assert.equal(item.link,link)
   assert.deepEqual(net.parse(item.link),{peer,ticket})
 }
 assert(net.invitePage(link).includes('href="'+link+'"'))
 assert.throws(()=>net.invitePage(link+'"'))
 assert(parseInvitation(old.slice(0,-1)).error)
})
