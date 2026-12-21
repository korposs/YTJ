const {test} = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const source = fs.readFileSync(path.join(__dirname,'../ui/desktop.js'),'utf8')

function client(invoke) {
  const values = new Map()
  const window = {
    __TAURI__: {core:{invoke,Channel:class {}},event:{listen(){}}},
    addEventListener(){}
  }
  return vm.runInNewContext(source + '\n;({desktop,DesktopSocket})', {
    window,crypto,localStorage:{getItem:key=>values.get(key),setItem:(k,v)=>values.set(k,v)}, File
  })
}
test('Selected endpoint is reused, and an auth error is never retried',async()=>{
  const requests=[]
  const {desktop}=client(async (_,payload)=>{
    requests.push(payload)
    if(payload.path==='auth') throw 'Отказ'
    return {origin:'https://example.test',route:1}
  })
  await desktop.request('me')
  await assert.rejects(desktop.request('auth',{}),/Отказ/)
  assert.deepEqual(requests.map(r=>r.preferred),[0,1])
  assert.equal(desktop.image('/api/img/abc'),'https://media.localhost/api/img/abc')
  assert.equal(desktop.image('/server.png'),'/server.png')
})
test('Switch address after failure before the first frame',async()=>{
  const {desktop,DesktopSocket}=client(async()=>{})
  const socket=new DesktopSocket()
  await new Promise(resolve=>{ socket.onclose=resolve })
  assert.equal(desktop.route,1)
  assert.equal(socket.readyState,3)
})
test('Forward socket events and preserve server logout reason exactly once',async()=>{
  let channel,finish
  const {DesktopSocket}=client((_,{events})=>{
    channel=events
    return new Promise(resolve=>{finish=resolve})
  })
  const socket=new DesktopSocket()
  const seen=[]
  socket.onmessage=e=>seen.push(e.data)
  socket.onclose=e=>seen.push(e.reason)
  channel.onmessage({data:'state'})
  channel.onmessage({code:4001,reason:'other login'})
  finish()
  await new Promise(setImmediate)
  assert.deepEqual(seen,['state','other login'])
})

