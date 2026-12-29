'use strict'
const crypto=require('node:crypto')
const fs=require('node:fs')
const path=require('node:path')
function identity(dir) {
  const location=path.join(dir,'identity.json')
  if (fs.existsSync(location)) return JSON.parse(fs.readFileSync(location,'utf8'))
  // Only the first server setup needs a certificate generator.
  const forge=require('node-forge')
  const pair=crypto.generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}})
  const cert=forge.pki.createCertificate()
  cert.publicKey=forge.pki.publicKeyFromPem(pair.publicKey)
  cert.serialNumber='01'+crypto.randomBytes(15).toString('hex')
  cert.validity.notBefore=new Date(Date.now()-86400000)
  cert.validity.notAfter=new Date(Date.now()+3650*86400000)
  const attrs=[{name:'commonName',value:'Orbita LAN'}]
  cert.setSubject(attrs);cert.setIssuer(attrs)
  cert.setExtensions([{name:'basicConstraints',cA:false},{name:'keyUsage',digitalSignature:true,keyEncipherment:true},{name:'extKeyUsage',serverAuth:true}])
  cert.sign(forge.pki.privateKeyFromPem(pair.privateKey),forge.md.sha256.create())
  const data={cert:forge.pki.certificateToPem(cert),key:pair.privateKey}
  fs.writeFileSync(location,JSON.stringify(data),{mode:0o600,flag:'wx'})
  return data
}
module.exports=identity
