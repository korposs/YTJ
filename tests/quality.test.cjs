const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm')
test('Voice RTT, loss deltas, jitter, TURN, missing statistics',async()=>{
  const text=fs.readFileSync(require('node:path').join(__dirname,'../ui/voice.js'),'utf8')
  const rows=new Map([
    ['t',{type:'transport',selectedCandidatePairId:'pair'}],
    ['pair',{type:'candidate-pair',currentRoundTripTime:.073,localCandidateId:'local'}],
    ['local',{candidateType:'relay'}],
    ['rtp',{id:'rtp',kind:'audio',type:'inbound-rtp',packetsReceived:40,packetsLost:0,jitter:.009}]
  ])
  const peers=new Map([['a:mic',{connectionState:'connected',getStats:async()=>rows}],
    ['b:screen',{connectionState:'connected',getStats:async()=>{throw Error('video ignored')}}]])
  const obj=vm.runInNewContext(text.slice(text.indexOf('  const lossSamples='),text.indexOf('  setInterval(pollQuality'))+';({pollQuality,voiceQuality})',{peers,epoch:1,room:'main',mode:'sfu'})
  await obj.pollQuality()
  assert.equal(obj.voiceQuality(204).text,'73 мс')
  assert.match(obj.voiceQuality(204).title,/Чат · 204 мс/)
  assert.match(obj.voiceQuality(204).title,/SFU через TURN/)
  rows.get('rtp').packetsReceived+=98
  rows.get('rtp').packetsLost+=2
  await obj.pollQuality()
  assert.match(obj.voiceQuality().title,/2\.0%/)
  assert.match(obj.voiceQuality().title,/9 мс/)
  peers.clear()
  await obj.pollQuality()
  assert.equal(obj.voiceQuality(204).text,'—')
})
