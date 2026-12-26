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
    last = Date.now(),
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
    ctx ??= new AudioContext()
    ctx.resume().catch(() => {})
    for (const { audio } of outputs.values()) audio?.play().catch(() => {})
  }
  function tone(incoming) {
    if (!sounds || !ctx) return
    const o = ctx.createOscillator(),
      g = ctx.createGain(),
      t = ctx.currentTime
    o.frequency.setValueAtTime(incoming ? 500 : 760, t)
    o.frequency.setValueAtTime(incoming ? 760 : 500, t + 0.09)
    g.gain.setValueAtTime(0.035, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.29)
    o.connect(g).connect(ctx.destination)
    o.start()
    o.stop(t + 0.3)
  }
  function meter(id, stream, key) {
    if (!stream.getAudioTracks().length || !ctx) return
    const node = ctx.createMediaStreamSource(stream),
      an = ctx.createAnalyser()
    an.fftSize = 512
    node.connect(an)
    const data = new Uint8Array(an.fftSize)
    const timer = setInterval(() => {
      an.getByteTimeDomainData(data)
      if (key === 'self' || key === 'sample') {
        const level = document.getElementById('micLevel')
        if (level)
          level.value = Math.min(100, data.reduce((peak, n) => Math.max(peak, Math.abs(n - 128)), 0) * 2)
      }
      const talk = data.some((n) => Math.abs(n - 128) > 9) && !(id === me && silent())
      document
        .querySelectorAll('[data-user="' + id + '"]')
        .forEach((el) => el.classList.toggle('speaking', talk))
    }, 115)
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
    if (mic) mic.getAudioTracks()[0].enabled = !silent()
    if (capture) capture.stream.getAudioTracks()[0].enabled = !silent()
    for (const [key, o] of outputs)
      if (o.audio) {
        const id = key.split(':')[0]
        o.audio.muted = deaf || room === 'afk' || mutedLocally.has(id)
        const level = volume[id] ?? 1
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
        outputs.set(key, { audio, gain, receiver })
        controls(false)
        audio.play().catch(() => toast('Нажми на страницу, чтобы включить звук'))
        if (kind === 'mic') meter(id, stream, key)
      }
      if (kind === 'screen' && watch === id) showVideo(stream, id)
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
  function sync() {
    const next = person(me)?.voice || ''
    if (next !== room) {
      const old = room
      clear()
      room = next
      last = Date.now()
      if (old || room) tone(!!room)
      if (room && room !== 'afk') startMic()
      if (room === 'afk') {
        deaf = true
        controls()
      }
    }
    if (!room || room === 'afk') return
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
    const audio = { noiseSuppression: noise, echoCancellation: true, autoGainControl: true }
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
      preview = amplify(stream, inputGain)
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
      capture = amplify(stream, inputGain)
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
    epoch++
    relayRequest = null
    preferRelay = false
    pendingMic = false
    fault = ''
    stopTest()
    room = ''
    recent = []
    deaf = false
    held = false
    closeWatch()
    stopScreen(false)
    releaseMic()
    for (const key of [...peers.keys(), ...outputs.keys()]) drop(key)
  }
  async function share() {
    if (screen) return stopScreen()
    const tag = epoch
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { width: { max: 1280 }, height: { max: 720 }, frameRate: { ideal: 60, max: 60 } },
      audio: true,
    })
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
      mic
        ?.getAudioTracks()[0]
        .applyConstraints({ noiseSuppression: noise, echoCancellation: true })
        .catch(() => toast('Браузер не поддерживает настройку'))
    }
    if (name === 'sounds') sounds = !sounds
    controls()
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
  for (const evt of ['pointerdown', 'keydown', 'pointermove'])
    addEventListener(evt, () => (last = Date.now()))
  addEventListener('pointerdown', () => {
    if (ctx?.state === 'suspended') wake()
  })
  setInterval(() => {
    if (room && room !== 'afk' && !screen && Date.now() - last > 30 * 60000)
      send({ type: 'join', voice: 'afk', direct: mode === 'direct' })
  }, 30000)
  return {
    testMic,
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
