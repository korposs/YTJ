// Input on stdin is the private PKCS#8 key, base64-encoded. Keep it outside the repository.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const {version} = require('../package.json')
const file = path.resolve(process.argv[2])
const key = crypto.createPrivateKey({
  key: Buffer.from(fs.readFileSync(0,'utf8').trim(),'base64'),
  format:'der', type:'pkcs8'
})
const publicKey = crypto.createPublicKey(key)
const expected = fs.readFileSync(path.join(__dirname,'../src-tauri/update.pub'),'utf8').trim()
if (publicKey.export({format:'jwk'}).x !== expected) throw Error('Wrong update key')
const payload = Buffer.from(JSON.stringify({
  version, target:'YTJ-windows-x64',
  sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
  notes:process.argv[3] || ''
}))
const signature=crypto.sign(null,payload,key)
if (!crypto.verify(null,payload,publicKey,signature)) throw Error('Signature verification failed')
fs.writeFileSync(path.join(path.dirname(file),'ytj-win64.json'), JSON.stringify({
  payload:payload.toString('base64'),signature:signature.toString('base64')
}))

