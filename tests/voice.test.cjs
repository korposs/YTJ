const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

for (const scenario of ['retry','leave','failed','permission']) {
  test('SFU microphone ' + scenario, async () => {
    let voice, calls = 0, ready = 0, retry
    const peers = []
    const track = { readyState:'live', stop(){ this.readyState='ended' } }
    const stream = {getTracks:()=>[track],getAudioTracks:()=>[track]}
    class Peer extends EventTarget {
      constructor(config) {
        super()
        this.config = config
        this.iceGatheringState = 'complete'
        peers.push(this)
      }
      addTransceiver(){ return {mid:'0'} }
      setConfiguration(config){this.config=config}
      async createOffer(){ return {sdp:this.config.iceTransportPolicy==='relay'?'a=candidate:1 1 udp 12 192.0.2.1 9238 typ relay':''} }
      async setLocalDescription(sdp){ this.localDescription=sdp }
      async setRemoteDescription(){
        this.connectionState = peers.length === 1 || scenario === 'failed' ? 'failed' : 'connected'
        this.iceConnectionState = this.connectionState
        this.onconnectionstatechange()
      }
      close(){ this.connectionState='closed' }
    }
    const context = {
      crypto,mode:'sfu',me:'me', members:[], person:()=>({voice:'lobby'}),
      addEventListener(){},setInterval(){},clearInterval(){},drawControls(){},refreshMicDialog(){},showVideo(){},
      modal:{open:true}, document:{getElementById(){}},
      setTimeout(fn,ms){ if(ms===1200) retry=fn }, clearTimeout(){},
      navigator:{mediaDevices:{async getUserMedia(){
        calls++
        if(scenario==='permission') throw {name:'NotAllowedError'}
        return stream
      }}},
      RTCPeerConnection:Peer,
      AudioContext:class {
        async resume(){}
        createMediaStreamSource(){return {connect:node=>node,disconnect(){}}}
        createGain(){return {gain:{},connect(){},disconnect(){}}}
        createMediaStreamDestination(){return {stream:{...stream,getTracks:()=>[]}}}
      },
      send(data){
        if(data.type!=='rtc') return
        if(data.action==='turn') return voice.result({ticket:data.ticket,ttl:3600,iceServers:[{urls:['turns:turn.cloudflare.com:443?transport=tcp'],username:'test',credential:'test'}]})
        if(data.action==='ready') ready++
        voice.result({ticket:data.ticket,session:'session',sdp:{}})
      }
    }
    const file = process.env.YTJ_VOICE_TEST_FILE || path.join(__dirname,'../ui/voice.js')
    voice = vm.runInNewContext(fs.readFileSync(file,'utf8')+';voice',context)
    voice.sync()
    await new Promise(setImmediate)
    if(scenario==='permission'){
      assert.equal(peers.length,0)
      assert.equal(retry,undefined)
      assert.match(voice.input.fault,/NotAllowedError/)
      return
    }
    assert.equal(peers[0].connectionState,'closed')
    if(scenario==='leave') voice.clear()
    retry()
    await new Promise(setImmediate)
    assert.equal(calls,1)
    assert.equal(peers.length,scenario==='leave'?1:2)
    if (scenario!=='leave') assert.equal(peers[1].config.iceTransportPolicy,'relay')
    if (scenario==='retry') assert.match(voice.status(),/TURN TLS/)
    assert.equal(ready,scenario==='retry'?1:0)
    assert.equal(voice.input.pending,false)
    assert.equal(voice.input.active,scenario==='retry')
    if(scenario==='failed') assert.match(voice.input.fault,/ICE/)
    if(scenario!=='retry') assert.equal(track.readyState,'ended')
  })
}

