// Separate microphone and on-demand screen subscriptions.
const voice = (() => {
  let room = '',
    mic,
    screen,
    mute = false,
    deaf = false,
    ptt = false,
    held = false,
    noise = true,
    sounds = true,
    ctx,
    watch = '',
    streamVolume = 1,
    recent = [],
    epoch = 0
  let inputId = '',
    pendingMic = false,
    fault = '',
    sample = null,
    sampleEpoch = 0
  try {
    inputId = localStorage.getItem('yops-input') || ''
  } catch {}
  const peers = new Map(),
    outputs = new Map(),
    pending = new Map(),
    volume = Object.create(null),
    sources = {}
  const mutedLocally = new Set()
  let inputGain = 1, capture, preview
  const clamp = value => Math.max(0, Math.min(2, Number.isFinite(value) ? value : 1))
  try {
    inputGain = clamp(Number(localStorage.getItem('mic-gain') ?? 1))
    for (const [id,value] of Object.entries(JSON.parse(localStorage.getItem('speaker-levels') || '{}')))
      volume[id] = clamp(value)
    for (const id of JSON.parse(localStorage.getItem('muted-here') || '[]')) mutedLocally.add(id)
  } catch {}
  let loaded83,filter83,monitor34
  function stopMonitor(){
    monitor34?.disconnect()
    monitor34=null
    if(mic&&capture?.listen)mic.getAudioTracks()[0].enabled=!silent()
    const button=document.getElementById('monitor34')
    if(button)button.textContent='Слышать себя'
  }
  function toggleMonitor(){
    if(monitor34){stopMonitor();return false}
    const chain=preview||capture
    if(!chain?.listen)return false
    wake()
    monitor34=chain.listen()
    if(chain===capture&&mic)mic.getAudioTracks()[0].enabled=true
    return true
  }
  function micChain83(stream,value){
    if(!ctx?.createAnalyser||typeof pref83==='undefined')return amplify(stream,value)
    const source=ctx.createMediaStreamSource(stream),meter=ctx.createAnalyser(),gate=ctx.createGain(),gain=ctx.createGain()
    const out=ctx.createMediaStreamDestination()
    gain.gain.value=value;meter.fftSize=1024
    let node=null,dead=false,serial=0
    source.connect(meter);meter.connect(gate);gate.connect(gain);gain.connect(out)
    const data=new Uint8Array(meter.fftSize)
    let heldUntil=0,threshold=Number(pref83('threshold',0))
    const sample=setInterval(()=>{
      meter.getByteTimeDomainData(data)
      const peak=Math.min(100,data.reduce((n,x)=>Math.max(n,Math.abs(128-x)),0)*2)
      if(peak>=threshold)heldUntil=performance.now()+240
      const open=performance.now()<heldUntil||!threshold
      gate.gain.setTargetAtTime(open?1:0,ctx.currentTime,open?.004:.035)
      const bar=document.getElementById('gateMeter')
      if(bar)bar.value=peak
    },35)
    function reset(){
      source.disconnect()
      if(node){node.port.postMessage('destroy');node.disconnect();node=null}
      source.connect(meter)
    }
    async function configure(){
      const tag=++serial
      threshold=Number(pref83('threshold',0))
      reset()
      if(!noise||pref83('filter')!=='rn')return
      try{
        if(ctx.sampleRate!==48000)throw Error('48 kHz')
        loaded83??=Promise.all([ctx.audioWorklet.addModule('rnnoise-worklet.js'),fetch('rnnoise.wasm').then(r=>r.arrayBuffer())])
        const [,wasmBinary]=await loaded83
        if(dead||tag!==serial)return
        node=new AudioWorkletNode(ctx,'@sapphi-red/web-noise-suppressor/rnnoise',{channelCount:1,channelCountMode:'explicit',outputChannelCount:[1],processorOptions:{maxChannels:1,wasmBinary}})
        node.onprocessorerror=()=>{if(!dead&&tag===serial){reset();toast('Ошибка RNNoise. Включён системный фильтр.');stream.getAudioTracks()[0]?.applyConstraints({noiseSuppression:true}).catch(()=>{})}}
        source.disconnect();source.connect(node);node.connect(meter)
      }catch{loaded83=null;if(!dead){toast('RNNoise недоступен. Включён системный фильтр.');stream.getAudioTracks()[0]?.applyConstraints({noiseSuppression:true}).catch(()=>{})}}
    }
    configure()
    return {stream:out.stream,configure,setThreshold(n){threshold=n},listen(){
      const tap=ctx.createGain();tap.gain.value=1
      gain.connect(tap);tap.connect(ctx.destination)
      const local=ctx.createAnalyser();local.fftSize=2048
      const samples=new Uint8Array(local.fftSize);tap.connect(local)
      return {level(){local.getByteTimeDomainData(samples);return Math.min(100,samples.reduce((m,n)=>Math.max(m,Math.abs(n-128)),0)*2)},disconnect(){gain.disconnect(tap);tap.disconnect();local.disconnect()}}
    },set(n){gain.gain.setTargetAtTime(n,ctx.currentTime,.01)},close(){
      dead=true;clearInterval(sample);reset();source.disconnect();meter.disconnect();gate.disconnect();gain.disconnect()
      out.stream.getTracks().forEach(t=>t.stop())
    }}
  }
  function amplify(stream, value) {
    const source = ctx.createMediaStreamSource(stream)
    const gain = ctx.createGain()
    const output = ctx.createMediaStreamDestination()
    gain.gain.value = value
    source.connect(gain).connect(output)
    return {
      stream: output.stream,
      set(value) { gain.gain.setTargetAtTime(value, ctx.currentTime, 0.012) },
      close() {
        source.disconnect()
        gain.disconnect()
        output.stream.getTracks().forEach(track => track.stop())
      }
    }
  }
  const direct = () => mode === 'direct' || mode === 'local'
  const cfg = () =>
    mode === 'sfu' || mode === 'direct' ? { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] } : {}
  let relayRequest, relayUntil = 0, preferRelay = false
  async function configureRelay(pc) {
    const tag = epoch
    if (!relayRequest || Date.now() >= relayUntil) {
      relayUntil = Date.now() + 20000
      relayRequest = rpc({action:'turn'}).then(({iceServers,ttl}) => {
        if (!iceServers?.[0]?.credential || !(ttl > 60)) throw Error('TURN — неполный ответ сервера')
        if (tag === epoch) relayUntil = Date.now() + (ttl - 60) * 1000
        return iceServers
      })
    }
    let received = false
    try {
      const iceServers = await relayRequest
      if (tag !== epoch || pc.signalingState === 'closed') return
      received = true
      pc.setConfiguration({...pc.getConfiguration?.(), iceServers, iceTransportPolicy:'relay'})
      pc.relay = true
      pc.onicecandidateerror = e => { pc.turnCode = Number(e.errorCode) || 0 }
    } catch (e) {
      pc.relayFailure = received ? 'TURN — настройка WebRTC (' + e.name + ')' : 'TURN — ' + e.message.slice(0,85)
      if (!received && tag === epoch) relayUntil = Math.min(relayUntil, Date.now()+2500)
    }
  }
  function status() {
    const others = members.filter((u) => u.voice === room && u.id !== me)
    if (mode === 'sfu') {
      const inputs = others.filter((u) => u.pub?.mic)
      const count = inputs.filter((u) => peers.get(u.id + ':mic')?.connectionState === 'connected').length
      if (mic && peers.get('pub:mic')?.connectionState !== 'connected') return 'SFU · подключаем микрофон…'
      const route = [...peers.values()].some(p => p.relay && p.connectionState === 'connected') ? 'SFU · TURN TLS' : 'SFU'
      return route + (inputs.length ? ' · аудиопотоки ' + count + ' из ' + inputs.length : ' · ждём собеседников')
    }
    if (!others.length) return 'Прямая связь · ждём друзей'
    const connected = others.filter((u) =>
      [u.id + ':mic', u.id + ':out:mic'].some((key) => peers.get(key)?.connectionState === 'connected'),
    )
    return 'Прямая связь · подключено ' + connected.length + ' из ' + others.length
  }
  function updateStatus() {
    const el = document.getElementById('directStatus')
    if (el) el.textContent = status()
  }
  function wake() {
    ctx ??= new AudioContext({sampleRate:48000})
    if(typeof setDevice83==='function'&&ctx.setSinkId&&ctx.sinkId!==pref83('sink'))setDevice83(ctx)
    ctx.resume().catch(() => {})
    for (const { audio } of outputs.values()) audio?.play().catch(() => {})
  }
  function tone(incoming,peer=false,selected) {
    const toneName=selected||(typeof pref83==='function'?pref83('tone','classic'):'classic')
    if(!peer&&toneName==='off')return
    const scale=peer?.62:toneName==='soft'?.78:toneName==='high'?1.5:1
    if (!sounds || !ctx) return
    const o = ctx.createOscillator(),
      g = ctx.createGain(),
      t = ctx.currentTime
    o.frequency.setValueAtTime((incoming ? 500 : 760)*scale, t)
    o.frequency.setValueAtTime((incoming ? 760 : 500)*scale, t + 0.09)
    g.gain.setValueAtTime(0.035, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.29)
    o.connect(g).connect(ctx.destination)
    o.start()
    o.stop(t + 0.3)
  }
  function controlTone(device,off){
    if(!ctx)return
    const headphones=device==='deaf'
    const steps=headphones?[290,385,525]:[615,925]
    if(off)steps.reverse()
    const now=ctx.currentTime
    steps.forEach((hz,i)=>{
      const start=now+i*(headphones ? .075 : .068)
      const end=start+(i===steps.length-1 ? .135 : .078)
      const osc=ctx.createOscillator(),gain=ctx.createGain()
      osc.type=headphones?'triangle':'sine'
      osc.frequency.setValueAtTime(hz,start)
      gain.gain.setValueAtTime(0,start)
      gain.gain.linearRampToValueAtTime(headphones ? .054 : .037,start+.007)
      gain.gain.exponentialRampToValueAtTime(.0001,end)
      osc.connect(gain).connect(ctx.destination)
      osc.start(start)
      osc.stop(end+.005)
    })
  }
  function meter(id, stream, key) {
    if (!stream.getAudioTracks().length || !ctx) return
    const node = ctx.createMediaStreamSource(stream),
      an = ctx.createAnalyser()
    an.fftSize = 2048
    node.connect(an)
    const data = new Uint8Array(an.fftSize)
    let until=0,display=0
    const timer = setInterval(() => {
      an.getByteTimeDomainData(data)
      const peak=Math.min(100,data.reduce((max,n)=>Math.max(max,Math.abs(n-128)),0)*2)
      const muted=id===me&&key!=='sample'&&silent()
      if(!muted&&peak>=6)until=Date.now()+320
      display=muted?0:Math.max(peak,display*.78)
      if (key === 'self' || key === 'sample') {
        const level = document.getElementById('micLevel')
        if (level)
          level.value = Math.round(muted&&monitor34?monitor34.level():display)
      }
      const talk = !muted && Date.now()<until
      document
        .querySelectorAll('[data-user="' + id + '"]')
        .forEach((el) => el.classList.toggle('speaking', talk && (flag('highlight') || !!el.closest?.('.speaker,.banner,.selfuser'))))
    }, 45)
    outputs.set(key, {
      ...outputs.get(key),
      stop: () => {
        clearInterval(timer)
        node.disconnect()
        document.querySelectorAll('[data-user="' + id + '"]').forEach((el) => el.classList.remove('speaking'))
      },
    })
  }
  function drop(key) {
    const pc = peers.get(key)
    if(pc && !key.startsWith('pub:')) sampleTraffic(pc).then(n=>{pendingBytes+=n; if(n && !peers.size)measure([])})
    clearTimeout(pc?.recovery)
    pc?.cancelConnect?.()
    peers.delete(key)
    pc?.close()
    const o = outputs.get(key)
    o?.stop?.()
    o?.gain?.close()
    if (o?.receiver) {
      o.receiver.pause()
      o.receiver.srcObject = null
    }
    if (o?.audio) {
      o.audio.pause()
      o.audio.srcObject = null
    }
    outputs.delete(key)
  }
  function silent() {
    return mute || deaf || room === 'afk' || (ptt && !held) || !mic
  }
  function controls(notify = true) {
    if (mic) mic.getAudioTracks()[0].enabled = !silent()||!!(monitor34&&capture?.listen)
    if (capture) capture.stream.getAudioTracks()[0].enabled = !silent()
    for (const [key, o] of outputs)
      if (o.audio) {
        const id = key.split(':')[0]
        o.audio.muted = deaf || room === 'afk' || mutedLocally.has(id)
        const level = key.endsWith(':screen') ? streamVolume : (volume[id] ?? 1)
        if (o.gain) o.gain.set(level)
        else o.audio.volume = Math.min(1, level)
      }
    if (room && notify) send({ type: 'audio', mute: !!silent(), deaf, live: !!screen })
    drawControls()
  }
  function rpc(data) {
    return new Promise((resolve, reject) => {
      const ticket = crypto.randomUUID()
      const t = setTimeout(() => {
        pending.delete(ticket)
        reject(Error('Нет ответа от медиасервера (' + data.action + ')'))
      }, 18000)
      pending.set(ticket, (r) => {
        clearTimeout(t)
        r.error ? reject(Error(data.action + ' — ' + r.error)) : resolve(r)
      })
      send({ ...data, type: 'rtc', ticket })
    })
  }
  function result(d) {
    pending.get(d.ticket)?.(d)
    pending.delete(d.ticket)
  }
  async function gather(pc) {
    if (pc.iceGatheringState !== 'complete')
      await new Promise((resolve) => {
        const t = setTimeout(resolve, pc.relay ? 8500 : 2400)
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState === 'complete') {
            clearTimeout(t)
            resolve()
          }
        }
      })
    if (pc.relay && pc.signalingState !== 'closed' && !/ typ relay\b/.test(pc.localDescription?.sdp || ''))
      throw Error('TURN TLS 443 не выдал адрес для связи' + (pc.turnCode ? ' (ICE ' + pc.turnCode + ')' : ''))
    return pc.localDescription
  }
  const connect = (pc) =>
    new Promise((resolve, reject) => {
      const t = setTimeout(() => finish('Истекло время подключения к голосовому серверу (ICE)'), 16000)
      function finish(error) {
        clearTimeout(t)
        pc.removeEventListener('connectionstatechange', check)
        delete pc.cancelConnect
        if (error) reject(Error((pc.relay ? 'TURN TLS 443 — ' : pc.relayFailure ? pc.relayFailure + '. ' : '') + error))
        else {
          if (pc.relay) preferRelay = true
          resolve()
        }
      }
      pc.cancelConnect = () => finish('Соединение закрыто')
      function check() {
        if (pc.connectionState === 'connected') finish()
        else if (['failed','closed'].includes(pc.connectionState))
          finish('Не удалось установить голосовое соединение (WebRTC, ICE ' + pc.iceConnectionState + ')')
      }
      pc.addEventListener('connectionstatechange', check)
      check()
    })
  function recoverMedia(key, pc) {
    if (peers.get(key) !== pc || pc.recovery) return
    const [id, kind] = key.split(':')
    const stream = sources[kind]
    const attempt = (pc.attempt || 0) + 1
    if (attempt > 4) {
      toast('Не удалось вернуть поток. Перезайди в голосовую комнату.')
      return
    }
    pc.recovery = setTimeout(async () => {
      if (peers.get(key) !== pc) return
      if (id === 'pub') {
        if (!stream || sources[kind] !== stream) return
        try {
          await publish(kind, stream, attempt, !pc.relay)
        } catch {
          const next = peers.get(key)
          if (next && next.stream === stream && next.attempt === attempt) recoverMedia(key, next)
        }
      } else {
        const u = person(id)
        if (u?.voice !== room || u.pub?.[kind]?.session !== pc.source) return
        if (kind === 'screen' && watch !== id) return
        await subscribe(u, kind, attempt, !pc.relay)
      }
    }, 1500 * 2 ** (attempt - 1))
  }
  function peer(key, config = cfg()) {
    drop(key)
    const pc = new RTCPeerConnection(config)
    peers.set(key, pc)
    pc.onconnectionstatechange = () => {
      if (peers.get(key) !== pc) return
      if(pc.connectionState==='failed' && watch && key===watch+':screen' && typeof studioEnabled!=='undefined' && studioEnabled)send({type:'watch',to:''})
      if (mode === 'sfu') {
        if (pc.established && pc.connectionState === 'connected') {
          clearTimeout(pc.recovery)
          pc.recovery = null
          pc.attempt = 0
        }
        if (pc.established && pc.connectionState === 'failed') recoverMedia(key, pc)
        updateStatus()
        return
      }
      if (pc.connectionState === 'failed' && peers.get(key) === pc) {
        drop(key)
        toast(
          direct()
            ? 'Нет прямой связи с ' +
                (person(key.split(':')[0])?.name || 'участником') +
                '. Попробуйте другую сеть.'
            : 'Связь прервалась. Перезайди в комнату.',
        )
      }
      updateStatus()
    }
    return pc
  }
  function receive(key, id, kind, pc) {
    const stream = new MediaStream()
    pc.ontrack = ({ track }) => {
      if (peers.get(key) !== pc) return
      stream.addTrack(track)
      if (track.kind === 'audio') {
        const audio = new Audio()
        const raw = new MediaStream([track])
        // Chromium needs the remote WebRTC track attached to a media element for playout.
        const receiver = document.createElement('audio')
        receiver.muted = true
        receiver.srcObject = raw
        receiver.play().catch(() => {})
        const gain = ctx ? amplify(raw, volume[id] ?? 1) : null
        audio.srcObject = gain?.stream ?? raw
        outputs.set(key, { audio, gain, receiver, track })
        controls(false)
        if(typeof setDevice83==='function')setDevice83(audio)
        audio.play().catch(() => toast('Нажми на страницу, чтобы включить звук'))
        if (kind === 'mic') meter(id, stream, key)
      }
      if (kind === 'screen' && watch === id && track.kind==='video') {
        showVideo(stream,id)
        const started=()=>{
          if(watch===id && peers.get(key)===pc && typeof studioEnabled!=='undefined' && studioEnabled)send({type:'watch',to:id})
        }
        if(track.muted)track.addEventListener('unmute',started,{once:true})
        else started()
      }
    }
  }
  async function publish(kind, stream, attempt = 0, relay = preferRelay) {
    if (mode === 'demo') return
    sources[kind] = stream
    if (direct()) {
      sync()
      return
    }
    const pc = peer('pub:' + kind, relay ? { iceServers: [] } : cfg())
    pc.stream = stream
    pc.attempt = attempt
    if (relay) await configureRelay(pc)
    if (peers.get('pub:' + kind) !== pc) return
    const tx = stream.getTracks().map((t) => pc.addTransceiver(t, { direction: 'sendonly' }))
    await pc.setLocalDescription(await pc.createOffer())
    const sdp = await gather(pc)
    if (pc.signalingState === 'closed') return
    const r = await rpc({ action: 'publish', sdp, kind, mids: tx.map((t) => t.mid) })
    await pc.setRemoteDescription(r.sdp)
    if(kind==='screen'){
      for(const {sender} of tx) if(sender?.track?.kind==='video'){
        const params=sender.getParameters()
        const h=stream.getVideoTracks()[0]?.getSettings?.().height||720
        if(params.encodings?.length){
          params.encodings[0].maxBitrate=h>720?6000000:h>480?3500000:1500000
          await sender.setParameters(params).catch(()=>{})
        }
      }
    }
    await connect(pc)
    if (sources[kind] !== stream || peers.get('pub:' + kind) !== pc) return
    await rpc({ action: 'ready', kind, session: r.session })
    if (pc.connectionState === 'failed') throw Error('Связь с голосовым сервером прервалась (ICE)')
    pc.established = true
    pc.attempt = 0
  }
  async function subscribe(u, kind, attempt = 0, relay = preferRelay) {
    const key = u.id + ':' + kind,
      source = u.pub[kind].session
    if (!attempt && peers.get(key)?.source === source) return
    const pc = peer(key, relay ? { iceServers: [] } : cfg())
    pc.attempt = attempt
    pc.source = source
    receive(key, u.id, kind, pc)
    try {
      if (relay) await configureRelay(pc)
      if (peers.get(key) !== pc) return
      const r = await rpc({ action: 'watch', kind, to: u.id, source })
      if (peers.get(key) !== pc) return
      await pc.setRemoteDescription(r.sdp)
      await pc.setLocalDescription(await pc.createAnswer())
      const sdp = await gather(pc)
      if (peers.get(key) !== pc) return
      await rpc({ action: 'answer', kind, session: r.session, sdp })
      await connect(pc)
      pc.established = true
      pc.attempt = 0
    } catch (e) {
      if (peers.get(key) === pc) recoverMedia(key, pc)
    }
  }
  function transmit(to, data) {
    if (room && room !== 'afk' && person(to)?.voice === room) send({ type: 'signal', to, room, data })
  }
  // Send the description first. Each candidate belongs to a single negotiation.
  function wire(key, to, kind, side, call) {
    const pc = peer(key)
    pc.call = call
    pc.early = []
    const waiting = []
    let announced = false
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate?.candidate || peers.get(key) !== pc) return
      const data = { kind, call, side, ice: candidate.toJSON() }
      if (announced) transmit(to, data)
      else waiting.push(data)
    }
    pc.announce = async (description) => {
      await pc.setLocalDescription(description)
      if (peers.get(key) !== pc) return
      transmit(to, { kind, call, sdp: description })
      announced = true
      for (const data of waiting) transmit(to, data)
    }
    pc.accept = async (description) => {
      await pc.setRemoteDescription(description)
      for (const ice of pc.early.splice(0)) await pc.addIceCandidate(ice)
    }
    return pc
  }
  async function offer(to, kind) {
    const key = to + ':out:' + kind
    if (peers.has(key) || !sources[kind]) return
    const pc = wire(key, to, kind, 'out', crypto.randomUUID())
    for (const t of sources[kind].getTracks()) pc.addTrack(t, sources[kind])
    await pc.announce(await pc.createOffer())
  }
  async function signal({ from, room: target, data: { kind, sdp, request, ice, side, call } }) {
    if (!direct() || !room || target !== room || person(from)?.voice !== room || room === 'afk') return
    if (request) {
      if (request === 'stop') drop(from + ':out:screen')
      else if (request === 'watch' && screen) await offer(from, 'screen')
      return
    }
    if (!['mic', 'screen'].includes(kind)) return
    if (ice) {
      const pc = peers.get(from + (side === 'in' ? ':out:' : ':') + kind)
      if (!pc || pc.call !== call) return
      if (pc.remoteDescription) await pc.addIceCandidate(ice)
      else if (pc.early.length < 32) pc.early.push(ice)
      return
    }
    if (sdp.type === 'answer') {
      const pc = peers.get(from + ':out:' + kind)
      if (pc && pc.call === call) await pc.accept(sdp)
      return
    }
    if (sdp.type !== 'offer' || (kind === 'screen' && watch !== from)) return
    const key = from + ':' + kind,
      pc = wire(key, from, kind, 'in', call)
    receive(key, from, kind, pc)
    await pc.accept(sdp)
    await pc.announce(await pc.createAnswer())
  }
  let listenTimer,waitSince=0,lastListen='',listenVisit=''
  function reportListening(){
    const self=person(me)
    if(!room || !self?.visit || self.visit!==listenVisit || self.voice!==room || !connected)return
    const group=members.filter(u=>u.voice===room && u.id!==me &&
      (mode==='sfu'?u.pub?.mic:(!u.mute || peers.has(u.id+':mic'))))
    let playing=0
    for(const u of group){
      const key=u.id+':mic',pc=peers.get(key),out=outputs.get(key)
      if(pc?.connectionState==='connected' && out?.track?.readyState==='live' && !out.track.muted &&
        !out.audio.paused && out.audio.readyState>=2 && (!out.gain || ctx?.state==='running')) playing++
    }
    let value='ready'
    if(playing<group.length && !deaf){
      const time=Date.now()
      if(!waitSince)waitSince=time
      // Avoid flashing loading on established listeners when a new speaker joins.
      if(lastListen==='ready' && time-waitSince<1500)return
      value=playing?'partial':time-waitSince>=15000?'failed':'loading'
    }else waitSince=0
    if(value===lastListen)return
    lastListen=value
    send({type:'listening',value,visit:listenVisit})
  }
  function sync() {
    const next = person(me)?.voice || ''
    if (next !== room) {
      const old = room
      const restored=typeof resumeMute83!=='undefined'&&resumeMute83?.id===next?resumeMute83:null
      clear()
      if(restored){mute=restored.mute;deaf=restored.deaf;resumeMute83=null}
      room = next

      if (old || room) tone(!!room)
      if (room && room !== 'afk') startMic()
      if (room === 'afk') {
        deaf = true
        controls()
      }
    }
    if (!room || room === 'afk') return
    const visit=person(me)?.visit
    if(visit && visit!==listenVisit && person(me)?.listening){
      clearInterval(listenTimer)
      listenVisit=visit
      waitSince=0
      lastListen='loading'
      listenTimer=setInterval(reportListening,400)
    }
    const group = members.filter((u) => u.voice === room && u.id !== me)
    if (next === room && recent.join() != group.map((u) => u.id).join()) tone(recent.length < group.length)
    recent = group.map((u) => u.id)
    for (const key of peers.keys()) {
      const [id, kind] = key.split(':')
      if (id === 'pub') continue
      const u = group.find((v) => v.id === id)
      if (!u || (mode === 'sfu' && !u.pub?.[kind]) || (kind === 'screen' && watch !== id)) drop(key)
    }
    if (watch && watch !== me && !group.find((u) => u.id === watch)?.live) closeWatch()
    for (const u of group) {
      if (direct()) offer(u.id, 'mic').catch((e) => toast(e.message))
      if (mode === 'sfu') {
        if (u.pub?.mic) subscribe(u, 'mic')
        if (watch === u.id && u.pub?.screen) subscribe(u, 'screen')
      }
    }
  }
  function micError(e) {
    const reason = {
      NotAllowedError:
        'Доступ не разрешён. Нажми значок слева от адреса сайта, разреши микрофон и обнови страницу. Если ты во встроенном браузере, открой сайт в Chrome или Edge.',
      SecurityError: 'Браузер блокирует микрофон. Открой сайт в отдельном окне Chrome или Edge по HTTPS.',
      NotReadableError:
        'Устройство не отвечает или занято. Закрой приложения, которые используют его, либо выбери другой вход.',
      NotFoundError: 'Браузер не видит микрофон. Проверь подключение устройства и выбери другой вход.',
      OverconstrainedError: 'Выбранный микрофон больше не доступен. Выбери другое устройство.',
      AbortError: 'Запуск микрофона прерван. Переподключи устройство и повтори попытку.',
      InvalidStateError: 'Вернись на активную вкладку и нажми кнопку ещё раз.',
      Unsupported: 'В этом окне нет доступа к микрофону. Открой сайт в обычном Chrome или Edge по HTTPS.',
      Ended: 'Микрофон отключён или доступ отозван. Выбери устройство и подключи его снова.',
    }[e.name]
    return (
      (reason || 'Не удалось получить звук. Попробуй другое устройство.') +
      ' (' +
      (e.name || 'AudioError') +
      ')'
    )
  }
  async function acquire(id) {
    if (!navigator.mediaDevices?.getUserMedia) throw { name: 'Unsupported' }
    const audio = processing()
    if (id) audio.deviceId = { exact: id }
    const stream = await navigator.mediaDevices.getUserMedia({ audio })
    if (!stream.getAudioTracks().some((t) => t.readyState === 'live')) {
      stream.getTracks().forEach((t) => t.stop())
      throw { name: 'NotFoundError' }
    }
    return stream
  }
  function remember(id) {
    inputId = id
    try {
      localStorage.setItem('yops-input', id)
    } catch {}
  }
  function releaseMic() {
    stopMonitor()
    const previous = mic
    capture?.close()
    capture = null
    mic = null
    delete sources.mic
    drop('self')
    for (const key of peers.keys()) if (key.endsWith(':out:mic') || key === 'pub:mic') drop(key)
    previous?.getTracks().forEach((t) => t.stop())
  }
  function stopTest() {
    stopMonitor()
    sampleEpoch++
    drop('sample')
    preview?.close()
    preview = null
    sample?.getTracks().forEach((t) => t.stop())
    sample = null
  }
  async function testMic(id) {
    stopTest()
    const tag = sampleEpoch
    wake()
    try {
      const stream = await acquire(id)
      if (tag !== sampleEpoch || (room && room !== 'afk')) {
        stream.getTracks().forEach((t) => t.stop())
        return false
      }
      sample = stream
      remember(id)
      fault = ''
      preview = micChain83(stream, inputGain)
      meter(me, preview.stream, 'sample')
      return true
    } catch (e) {
      if (tag === sampleEpoch) {
        stopTest()
        fault = micError(e)
      }
      return false
    }
  }
  async function startMic(id = inputId, enable = false) {
    if (!room || room === 'afk' || pendingMic) return false
    pendingMic = true
    fault = ''
    const tag = epoch
    drawControls()
    let stream
    try {
      stream = await acquire(id)
      if (tag !== epoch) {
        stream.getTracks().forEach((t) => t.stop())
        return false
      }
      releaseMic()
      mic = stream
      wake()
      capture = micChain83(stream, inputGain)
      remember(id)
      if (enable) {
        mute = false
        deaf = false
      }
      const track = stream.getAudioTracks()[0]
      track.onended = () => {
        if (mic !== stream) return
        releaseMic()
        fault = micError({ name: 'Ended' })
        controls()
      }
      track.onmute = track.onunmute = () => {
        if (mic === stream) drawControls()
      }
      controls()
      try {
        await publish('mic', capture.stream)
      } catch (error) {
        if (tag !== epoch || mic !== stream) return false
        if (mode !== 'sfu') throw error
        const retryRelay = !peers.get('pub:mic')?.relay
        drop('pub:mic')
        fault = retryRelay ? 'Пробуем TURN через TLS 443…' : 'Пробуем прямое подключение к SFU…'
        drawControls()
        await new Promise(resolve => setTimeout(resolve, 1200))
        if (tag !== epoch || mic !== stream) return false
        await publish('mic', capture.stream, 1, retryRelay)
        if (tag !== epoch || mic !== stream) return false
        fault = ''
      }
      if (mic !== stream) return false
      try {
        meter(me, capture.stream, 'self')
      } catch {}
      return true
    } catch (e) {
      if (epoch === tag) {
        if (stream && stream === mic) releaseMic()
        fault = stream
          ? 'Не удалось передать звук. ' + (e.name === 'Error' ? e.message.slice(0, 150) : 'Ошибка обработки звука (' + e.name + ')')
          : micError(e)
        controls()
        if (!modal.open && !mic) micDialog()
      }
      return false
    } finally {
      if (tag === epoch) {
        pendingMic = false
        drawControls()
        refreshMicDialog()
      }
    }
  }
  function closeWatch() {
    if (watch && watch !== me) {
      if(typeof studioEnabled!=='undefined' && studioEnabled && connected) send({type:'watch',to:''})
      drop(watch + ':screen')
      if (direct()) transmit(watch, { request: 'stop' })
    }
    watch = ''
    showVideo(null)
  }
  function stopScreen(notify = true) {
    if (!screen) return
    screen.getTracks().forEach((t) => t.stop())
    screen = null
    delete sources.screen
    if (watch === me) closeWatch()
    for (const key of peers.keys()) if (key.endsWith(':out:screen') || key === 'pub:screen') drop(key)
    if (mode === 'sfu' && notify) rpc({ action: 'stop', kind: 'screen' }).catch(() => {})
    if (notify) controls()
  }
  function clear() {
    clearInterval(listenTimer)
    listenVisit=''
    epoch++
    for(const cancel of pending.values())cancel({error:'Звонок завершён'})
    pending.clear()
    relayRequest = null
    preferRelay = false
    pendingMic = false
    fault = ''
    const cleanup=fn=>{try{fn()}catch{if(typeof netLog==='function')netLog('Пропущена ошибка при закрытии голосового потока')}}
    cleanup(stopTest)
    room = ''
    recent = []
    deaf = false
    held = false
    cleanup(closeWatch)
    cleanup(()=>stopScreen(false))
    cleanup(releaseMic)
    for (const key of new Set([...peers.keys(), ...outputs.keys()])) cleanup(()=>drop(key))
    peers.clear();outputs.clear()
  }
  async function share() {
    if (screen) return stopScreen()
    const tag = epoch
    const stream = await navigator.mediaDevices.getDisplayMedia(displayOptions())
    if (epoch !== tag) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    screen = stream
    screen.getVideoTracks()[0].onended = () => stopScreen()
    closeWatch()
    watch = me
    showVideo(screen, me)
    controls()
    try {
      try {
        await publish('screen', stream)
      } catch (error) {
        if (tag !== epoch || screen !== stream) return
        if (mode !== 'sfu') throw error
        await publish('screen', stream, 1, !peers.get('pub:screen')?.relay)
      }
    } catch (e) {
      if (screen === stream) stopScreen()
      throw e
    }
  }
  function toggle(name) {
    if (name === 'mute') {
      if (!room || room === 'afk' || !mic || pendingMic) return micDialog()
      mute = !mute
      if (!mute) deaf = false
      if (!mute && ptt) toast('Для разговора удерживай V')
    }
    if (name === 'deaf') deaf = !deaf
    if (name === 'ptt') {
      ptt = !ptt
      held = false
    }
    if (name === 'noise') {
      noise = !noise
      applyProcessing()
    }
    if (name === 'sounds') sounds = !sounds
    if(['noise','sounds','ptt'].includes(name))try{localStorage.setItem('voice-'+name,String({noise,sounds,ptt}[name]))}catch{}
    controls()
    if((name==='mute'||name==='deaf') && flag('feedback'))controlTone(name,name==='mute'?mute:deaf)
  }
  function key(e) {
    if (!ptt || e.code !== 'KeyV' || e.repeat) return
    if (e.type === 'keydown' && e.target.closest('input,textarea,dialog')) return
    held = e.type === 'keydown'
    controls()
  }
  addEventListener('keydown', key)
  addEventListener('keyup', key)
  addEventListener('blur', () => {
    if (held) {
      held = false
      controls()
    }
  })
  addEventListener('pointerdown', () => {
    if (ctx?.state === 'suspended') wake()
  })
  const lossSamples=new WeakMap()
  let measured=null, measuring=false
  function readAudioStats(report,pc){
    const rows=Array.from(report.values())
    const transport=rows.find(v=>v.type==='transport'&&v.selectedCandidatePairId)
    const pair=transport?report.get(transport.selectedCandidatePairId):rows.find(v=>v.type==='candidate-pair'&&v.nominated&&v.state==='succeeded')
    const local=pair&&report.get(pair.localCandidateId)
    const rtt=pair?.currentRoundTripTime
    const relay=local?local.candidateType==='relay':!!pc.relay
    let received=0,lost=0,jitter=null
    const previous=lossSamples.get(pc)||new Map(),next=new Map()
    for(const entry of rows){
      if(entry.type!=='inbound-rtp'||(entry.kind||entry.mediaType)!=='audio')continue
      if(Number.isFinite(entry.jitter))jitter=Math.max(jitter||0,entry.jitter)
      if(!Number.isFinite(entry.packetsReceived)||!Number.isFinite(entry.packetsLost))continue
      const old=previous.get(entry.id)
      if(old&&entry.packetsReceived>=old[0]){
        received+=entry.packetsReceived-old[0]
        lost+=Math.max(0,entry.packetsLost-old[1])
      }
      next.set(entry.id,[entry.packetsReceived,entry.packetsLost])
    }
    lossSamples.set(pc,next)
    return {rtt:Number.isFinite(rtt)?Math.round(1000*rtt):null,relay,jitter,received,lost}
  }
  function voiceQuality(chatPing){
    const data=measured?.epoch===epoch&&measured.room===room&&Date.now()-measured.at<7500?measured:null
    const ms=n=>n==null?'—':n+' мс'
    const text=ms(data?.rtt)
    const title=['Голос (макс.) · '+text,'Чат · '+ms(chatPing||null),'Маршрут · '+(data?.route||'—'),
      'Потери входящего звука · '+(data?.loss??'—'),'Джиттер входящего звука (макс.) · '+ms(data?.jitter)].join('\n')
    return {text,title}
  }
  async function pollQuality(){
    if(measuring||!room||room==='afk')return
    const tag=epoch, startRoom=room
    measuring=true
    try{
      const data=(await Promise.all([...peers].filter(([key,pc])=>key.endsWith(':mic')&&pc.connectionState==='connected')
        .map(async ([key,pc])=>{
          try{const report=await pc.getStats()
            if(peers.get(key)===pc)return readAudioStats(report,pc)
          }catch{}
        }))).filter(Boolean)
      if(tag!==epoch||room!==startRoom)return
      let received=0,lost=0,jitter=null,rtt=null
      for(const row of data){
        received+=row.received;lost+=row.lost
        if(row.jitter!=null)jitter=Math.max(jitter||0,Math.round(row.jitter*1000))
        if(row.rtt!=null)rtt=Math.max(rtt||0,row.rtt)
      }
      const route=mode==='sfu'?'SFU':'P2P'
      measured={epoch:tag,room,at:Date.now(),route:data.length?route+(data.some(x=>x.relay)?' через TURN':''):'—',
        rtt,jitter,loss:received+lost?(lost*100/(received+lost)).toFixed(1)+'%':null}
      const el=globalThis.document?.getElementById?.('ping')
      if(el){const q=voiceQuality(ping);el.textContent=q.text;el.title=q.title}
    }finally{measuring=false}
  }
  setInterval(pollQuality,2500)
  const usage=new WeakMap()
  async function sampleTraffic(pc){
    if(mode!=='sfu'||!pc?.getStats)return 0
    try{
      const report=await pc.getStats()
      let total=0
      report.forEach(r=>{if(r.type==='inbound-rtp')total+=(r.bytesReceived||0)+(r.headerBytesReceived||0)})
      const old=usage.get(pc)||0
      usage.set(pc,Math.max(total,old))
      return Math.max(0,total-old)
    }catch{return 0}
  }
  let pendingBytes=0
  async function measure(list){
    const deltas=await Promise.all(list.map(sampleTraffic))
    pendingBytes+=deltas.reduce((a,b)=>a+b,0)
    if(pendingBytes && typeof studioEnabled!=='undefined' && studioEnabled && connected){
      send({type:'traffic',bytes:pendingBytes})
      pendingBytes=0
    }
  }
  setInterval(()=>{if(peers.size || pendingBytes)measure([...peers.values()])},30000)
  const flag=(key,defaultValue=true)=>{
    try{return (localStorage.getItem('voice-'+key)??String(defaultValue))==='true'}catch{return defaultValue}
  }
  noise=flag('noise')
  sounds=flag('sounds')
  ptt=flag('ptt',false)
  function processing(){
    return {noiseSuppression:noise&&(typeof pref83==='undefined'||pref83('filter','native')==='native'),echoCancellation:flag('echo'),autoGainControl:flag('autoGain')}
  }
  function applyProcessing(){
    capture?.configure?.();preview?.configure?.()
    for(const device of [mic,sample])device?.getAudioTracks?.()[0]?.applyConstraints?.(processing()).catch(()=>toast('Устройство не поддерживает обработку'))
  }
  function displayOptions(){
    const h=Number(localStorage.getItem('streamHeight')),height=[480,720,1080].includes(h)?h:720
    const fps=localStorage.getItem('streamFPS')==='30'?30:60
    return {video:{width:{max:Math.round(height*16/9)},height:{max:height},frameRate:{ideal:fps,max:fps}},audio:flag('shareAudio')}
  }
  return {
    voiceQuality,
    testMic,toggleMonitor,stopMonitor,
    streamTone(on,viewer){
      if(!ctx||!sounds)return
      const t=ctx.currentTime,notes=viewer?[820,1070]:[390,580,780]
      if(!on)notes.reverse()
      notes.forEach((hz,i)=>{
        const at=t+i*.075,o=ctx.createOscillator(),g=ctx.createGain()
        o.type='sine';o.frequency.value=hz
        g.gain.setValueAtTime(.0001,at);g.gain.linearRampToValueAtTime(.036,at+.01)
        g.gain.exponentialRampToValueAtTime(.0001,at+.17)
        o.connect(g).connect(ctx.destination);o.start(at);o.stop(at+.18)
      })
    },
    tone83:tone,
    alert83(){tone(false,true);setTimeout(()=>tone(false,true),230)},
    restore83(v){mute=!!v.mute;deaf=!!v.deaf},
    threshold34(n){capture?.setThreshold?.(n);preview?.setThreshold?.(n)},
    async configure83(){
      noise=pref83('filter',noise?'native':'off')!=='off'
      localStorage.setItem('voice-noise',String(noise))
      applyProcessing()
      if(ctx?.setSinkId)await setDevice83(ctx)
      for(const o of outputs.values())if(o.audio)await setDevice83(o.audio)
    },
    stopTest,
    startMic,
    get input() {
      const track = (mic || sample)?.getAudioTracks()[0]
      return {
        id: inputId,
        pending: pendingMic,
        fault,
        active: !!mic,
        testing: !!sample,
        label: track?.label,
        blocked: track?.muted,
      }
    },
    status,
    wake,
    result,
    signal,
    sync,
    flag,applyProcessing,controlTone,
    setStreamVolume(level){streamVolume=clamp(level);controls(false)},
    get streamVolume(){return streamVolume},
    toggle,
    share,
    clear,
    closeWatch,
    watch(id) {
      closeWatch()
      watch = id
      if (id === me) showVideo(screen, me)
      else if (direct()) transmit(id, { request: 'watch' })
      else sync()
    },
    level(id, v) {
      volume[id] = clamp(v)
      try { localStorage.setItem('speaker-levels', JSON.stringify(volume)) } catch {}
      controls(false)
    },
    isMutedHere(id) { return mutedLocally.has(id) },
    muteHere(id) {
      if (mutedLocally.has(id)) mutedLocally.delete(id)
      else mutedLocally.add(id)
      try { localStorage.setItem('muted-here', JSON.stringify([...mutedLocally])) } catch {}
      controls(false)
    },
    get gain() { return inputGain },
    adjustMic(value) {
      inputGain = clamp(value)
      capture?.set(inputGain)
      preview?.set(inputGain)
      try { localStorage.setItem('mic-gain', String(inputGain)) } catch {}
    },
    get info() {
      return {
        room,
        live: !!screen,
        mute: mute || deaf || (!!room && !mic),
        deaf,
        ptt,
        noise,
        sounds,
        volume,
      }
    },
  }
})()
