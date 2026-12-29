const $ = (s) => document.querySelector(s),
  esc = (s) => String(s ?? '').replace(/[<>"'&]/g, (c) => '&#' + c.charCodeAt(0) + ';')
const I = (k, w = 20) =>
  `<svg aria-hidden="true" width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${paths[k] || ''}</svg>`
const btn = (a, k, title, id = '', c = '') =>
  `<button type="button" class="icon ${c}" data-do="${a}" data-id="${id}" title="${esc(title)}" aria-label="${esc(title)}">${I(k)}</button>`
const act = (a, label, k, id = '', c = 'row') =>
  `<button type="button" class="${c}" data-do="${a}" data-id="${id}">${k ? I(k, 18) : ''}${esc(label)}</button>`
const iconSmile = 'face-slightly-smiling-plus',
  logo = 'server.png'
document.querySelectorAll('[data-i]').forEach((x) => (x.outerHTML = I(x.dataset.i)))
let me,
  myLogin = '',
  mode,
  ws,
  members = [],
  channels = [],
  roles = [],
  current = '',
  historyMap = {},
  ping,
  reply,
  image = '',
  query = '',
  pins = false,
  fold = {},
  connected = false,
  retry,
  attempts = 0,
  otherVoice = '',
  previousVoice = '',
  paused = false,
  unread = {},
  full = {},
  timer
const person = (id) => members.find((u) => u.id === id),
  my = () => person(me),
  channel = (id) => channels.find((c) => c.id === id),
  role = (u) => roles.find((r) => r.id === u.role) || {},
  admin = (u = my()) => u.role === 'owner' || role(u).mod
let granular=false
const canDo=key=>my()?.role==='owner'||(my()?.permissions?.[key]??role(my()).permissions?.[key]??!!role(my()).mod)
const modal = $('#modal'),
  msg = $('#msg'),
  log = $('#scroll'),
  emojis = ['💜', '🔥', '👍', '😂', '❤️', '👀', '🎮', '😎']
function toast(t) {
  clearTimeout(timer)
  $('#toast').textContent = t
  $('#toast').hidden = false
  timer = setTimeout(() => ($('#toast').hidden = true), 4100)
}
function box(title, inner, submit, button = 'Сохранить') {
  if($('#micControls'))voice.stopTest()
  modal.innerHTML = `<form id="form"><h2>${esc(title)}${btn('close', 'x', 'Закрыть')}</h2>${inner}${submit ? `<button class="primary" type="submit">${button}</button>` : ''}</form>`
  if (!modal.open) modal.showModal()
  $('#form').onsubmit = async (e) => {
    e.preventDefault()
    if (!submit) return
    try {
      const fields = Object.fromEntries(new FormData(e.target))
      if ((await submit(fields)) !== false && e.target === $('#form')) modal.close()
    } catch (e) {
      toast(e.message)
    }
  }
}
const field = (label, name, value = '', more = '') =>
  `<label>${label}<input name="${name}" value="${esc(value)}" ${more}></label>`
const sel = (label, name, options, selected) =>
  `<label>${label}<select name="${name}">${options.map((o) => `<option value="${esc(o.id)}" ${o.id === selected ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></label>`
const nickField = (name = '') =>
  field(
    'Ник на сервере',
    'nickname',
    name,
    'required maxlength="64" autocomplete="nickname" placeholder="Например, хэхл" aria-describedby="nickHelp"',
  ) + '<small id="nickHelp">Его видят друзья. До 32 символов, можно с пробелами и эмодзи.</small>'
function avatar(u, size = 38, status = false) {
  const color = u.color || '#cfa3ff'
  return `<span class="avatar" data-user="${u.id}" style="width:${size}px;height:${size}px;background:linear-gradient(135deg,${color},#443069);font-size:${size * 0.44}px">${u.avatar ? `<img src="${esc(desktop.image(u.avatar))}" alt="">` : esc([...u.name][0].toUpperCase())}${status ? presenceDot(u) : ''}</span>`
}
const crown = (u) => u.bot ? '<small class=xxlBadge>БОТ</small>' :
  u.role === 'owner' ? `<span class="gold" title="Владелец">${I('crown', 15)}</span>` : ''
const live = u=>u.live?(u.id===me?'<small class="live">ЭФИР</small>':'<span class="watch34" role="button" tabindex="0" data-do="watchDemo" data-id="'+u.id+'">вотч демо</span>'):''
function drawNav() {
  const saved = $('#nav').scrollTop
  $('#nav').innerHTML =
    `${canDo('invite') ? act('invite', 'Пригласить друзей', 'user-round-plus', '', 'invite') : ''}` +
    ['text', 'voice']
      .map((type) => {
        const list = type === 'voice' ? voiceOrder() : channels.filter((c) => c.type === type)
        return (
          `<div class="section"><button data-do="fold" data-id="${type}">${I(fold[type] ? 'chevron-right' : 'chevron-down', 15)}${type === 'text' ? 'Текстовые каналы' : 'Голосовые каналы'}</button>${btn('channel','plus',canDo('create')?'Создать канал':'Создать временный канал',type)}</div>` +
          (fold[type]
            ? ''
            : list
                .map((c) => {
                  const group = members.filter((u) => u.voice === c.id)
                  return (
                    `<button data-do="${type}" data-id="${c.id}" class="chan ${c.id === current ? 'selected' : ''} ${my().voice === c.id ? 'joined' : ''}">${I(type === 'text' ? 'hash' : c.id === 'afk' ? 'moon' : 'volume-2')}<span title="${c.until?'До '+new Date(c.until).toLocaleString('ru'):''}">${c.until?'⏳ ':''}${esc(c.name)}${type==='text'&&roomNotice(c.id)!=='all'?' ◌':''}</span>${c.limit?'<small>'+group.length+'/'+c.limit+'</small>':roomClock(c)}${c.role || c.private || c.password ? I('lock', 14) : ''}${group.length ? `<small>${group.length}</small>` : unread[c.id] ? '<b class="new"></b>' : ''}</button>` +
                    group
                      .map(
                        (u) =>
                          `<button class="speaker" data-do="member" data-id="${u.id}">${avatar(u, 23)}<span ${nickAttributes(u)}>${esc(u.name)}</span>${listenBadge(u)}${live(u)}${u.deaf ? I('headphone-off', 15) : u.mute ? I('mic-off', 15) : ''}</button>`,
                      )
                      .join('')
                  )
                })
                .join(''))
        )
      })
      .join('')
  $('#nav').scrollTop = saved
  if (canDo('reorder')) for (const b of roomNav.querySelectorAll('[data-do="voice"]')) {
    b.classList.add('movable')
    b.title = 'Перетащи, чтобы изменить порядок'
  }
}
function drawMembers() {
  $('#right').innerHTML =
    `<div class="membersTitle">Участники <small>${members.length}</small>${admin() ? btn('invite', 'user-plus', 'Пригласить') : ''}</div><div class="people">` +
    [true, false]
      .map((on) => {
        const group = members.filter((u) => !!u.online === on)
        return !group.length
          ? ''
          : `<div class="group">${on ? 'В сети' : 'Не в сети'} · ${group.length}</div>` +
              group
                .map(
                  (u) =>
                    `<button class="person ${on ? '' : 'offline'}" data-do="member" data-id="${u.id}">${avatar(u, 37, true)}<span><strong ${nickAttributes(u)}>${esc(u.name)}${crown(u)}</strong>${u.status || u.voice ? `<small>${esc(u.status || channel(u.voice)?.name)}</small>` : ''}</span>${listenBadge(u)}${live(u)}</button>`,
                )
                .join('')
      })
      .join('') +
    '</div>'
}
function drawControls() {
  if (!my()) return
  const u = my(),
    { mute, deaf, room, live: sharing, ptt } = voice.info
  $('#self').innerHTML =
    `<button data-do="profile" class="selfuser">${avatar(u, 36, true)}<span><strong ${nickAttributes(u)}>${esc(u.name)}</strong><small>${mode === 'demo' ? 'Демо' : connected ? presenceName(u) : 'Нет связи'}</small></span></button>${btn('mute', mute ? 'mic-off' : 'mic', mute ? 'Включить микрофон' : 'Выключить микрофон', '', mute ? 'red' : '')}${btn('deaf', deaf ? 'headphone-off' : 'headphones', deaf ? 'Включить звук' : 'Выключить звук', '', deaf ? 'red' : '')}${btn('prefs', 'settings', 'Настройки')}`
  $('#call').innerHTML = room
    ? `<div class="line"><strong class="green">${I('signal', 17)} ${esc(channel(room)?.name)}</strong><small id="ping" title="${voice.voiceQuality(ping).title}">${voice.voiceQuality(ping).text}</small>${btn('leave', 'phone-off', 'Выйти', '', 'red')}</div>${ptt ? '<small>Удерживай V для разговора</small>' : ''}${room === 'afk' ? '' : act('share', sharing ? 'Завершить эфир' : 'Показать экран', sharing ? 'monitor-stop' : 'monitor-up', '', 'invite')}`
    : ''
  if (!room && connected && otherVoice) {
    $('#call').innerHTML =
      '<small>Голос в другой вкладке · ' +
      esc(channel(otherVoice)?.name) +
      '</small>' +
      act('voice', 'Перенести сюда', 'headphones', otherVoice, 'invite')
  } else if (!room && connected && channel(previousVoice) && !u.blocked) {
    $('#call').innerHTML =
      '<small>Звонок прервался</small>' +
      act('voice', 'Вернуться в «' + channel(previousVoice).name + '»', 'headphones', previousVoice, 'invite')
  }
  if (room && room !== 'afk' && (mode === 'direct' || mode === 'sfu')) {
    const indicator = document.createElement('small')
    indicator.id = 'directStatus'
    indicator.textContent = voice.status()
    $('#call').firstElementChild.after(indicator)
  }
  if (room && room !== 'afk') {
    const input = voice.input
    const label = input.pending
      ? 'Ожидаем разрешения…'
      : !input.active
        ? 'Настроить микрофон'
        : input.blocked
          ? 'Нет сигнала от устройства'
          : mute
            ? 'Микрофон выключен'
            : input.label || 'Микрофон включён'
    const row = document.createElement('button')
    row.className = 'inputRow' + ((!input.active && !input.pending) || input.blocked ? ' red' : '')
    row.dataset.do = 'input'
    row.title = label
    row.innerHTML = I(mute ? 'mic-off' : 'mic', 15) + '<span>' + esc(label) + '</span>' + I('settings-2', 15)
    $('#call').lastElementChild.before(row)
  }
  if(sharing && studioEnabled){
    const viewers=(u.viewers||[]).map(id=>person(id)?.name).filter(Boolean)
    $('#call').insertAdjacentHTML('beforeend',act('audience','Зрители · '+viewers.length,'',me,'audience'))
  }
  if (!room || room === 'afk') {
    const button = $('#self [data-do=mute]')
    button.title = 'Проверить микрофон'
    button.setAttribute('aria-label', button.title)
  }
  refreshMicDialog()
}
function topbar() {
  const c = channel(current)
  $('#top').innerHTML =
    `${btn('menu', 'menu', 'Каналы', '', 'mobile')}<h1>${I('hash', 24)}${esc(c?.name)}</h1>${mode === 'demo' ? '<button class="badge" data-do="demo">Демо</button>' : ''}<div class="spacer"></div>${year8?btn('gallery8','image','Галерея медиа'):''}${bellButton()}${btn('pins', 'pin', 'Закреплённые', '', pins ? 'active' : '')}${btn('people', 'users', 'Участники')}<button class="find" data-do="search">${I('search', 17)}<span>Поиск</span></button>`
}
function drawChat(force = false) {
  drawPins()
  const end = log.scrollHeight - log.scrollTop - log.clientHeight < 110,
    old = log.scrollTop
  const list = pins ? pinList() : (contextPage?.items || historyMap[current] || []),
    filtered = list.filter(
      (m) => (!pins || m.pin) && (!query || m.body.toLowerCase().includes(query.toLowerCase())),
    )
  let last = ''
  const dayLabel = (t) =>
    new Date(t).toDateString() === new Date().toDateString()
      ? 'Сегодня'
      : new Date(t).toLocaleDateString('ru', { day: 'numeric', month: 'long' })
  const empty = `<div class="empty"><div>${I('hash', 38)}</div><h2>${esc(channel(current)?.name)}</h2><p>Здесь пока тихо. Напиши первым!</p></div>`
  $('#chat').innerHTML =
    `${full[current] && !contextPage && !pins && !query ? act('older', 'Показать предыдущие', 'chevron-up', '', 'older') : ''}${pins || query ? `<div class="filter">${pins ? 'Закреплённые' : 'Поиск «' + esc(query) + '»'} ${btn('reset', 'x', 'Сбросить')}</div>` : ''}` +
    (filtered.length
      ? filtered
          .map((m,i) => {
            const previous=filtered[i-1], compact=m.by!=="system-xxl" && !pins && !query && previous?.by===m.by && m.at-previous.at<300000 && dayLabel(m.at)===dayLabel(previous.at)
            const u = person(m.by) || {id:m.by,name:'Удалённый пользователь',color:'#a9a4bb'},
              day = dayLabel(m.at),
              prev = list.find((x) => x.id === m.reply),
              divider = last === day ? '' : `<div class="date">${day}</div>`
            last = day
            if (!u) return ''
            return (
              divider + (unread83[current]===m.id&&!pins?'<div class="unread83">Непрочитанные</div>':'') +
              `<article id="m${m.id}" class="${compact?'compact':''}"><button data-do="member" data-id="${u.id}">${avatar(u, 42)}</button><div class="body">
 ${m.reply ? `<button class="quote" data-do="jump" data-id="${m.reply}">${I('reply', 14)} <b>${esc(person(prev?.by)?.name)}</b> ${esc(prev?prev.body.slice(0,55)||'Вложение':'К исходному сообщению')}</button>` : ''}
 <div class="line"><button class="name" data-do="member" data-id="${u.id}" ${nickAttributes(u,1)}>${esc(u.name)}</button>${crown(u)}<time>${new Date(m.at).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })}</time>${m.pin ? I('pin', 14) : ''}</div>
 ${m.body ? `<div class="content">${m.by==="system-xxl"?xxlCard(m):richText(m)}</div>` : ''}${details83(m)}${m.edited?'<small class="edited8">'+(m.editedBy!==m.by?'изменено владельцем':'изменено')+'</small>':''}${m.image?attachmentButtons(m):''}
 <div class="reacts">${Object.entries(m.react)
   .filter(([, v]) => v.length)
   .map(
     ([k, v]) =>
       `<button data-do="reaction" data-id="${m.id}" data-key="${k}" class="${v.includes(me) ? 'mine' : ''}">${k} <span>${v.length}</span></button>`,
   )
   .join(
     '',
   )}${Object.values(m.react).some((v) => v.length) ? btn('react', iconSmile, 'Ещё реакция', m.id) : ''}</div>
 </div><div class="msgbar">${year8&&m.by===me?btn('editPost','pencil','Изменить',m.id):''}${btn('react', iconSmile, 'Реакция', m.id)}${btn('reply', 'reply', 'Ответить', m.id)}${!m.pin || canDo('unpin') || m.pinnedBy===me ? btn('pin', 'pin', m.pin?'Открепить':'Закрепить', m.id) : ''}${me === u.id || canDo('deleteMessages') ? btn('delete', 'trash', 'Удалить', m.id) : ''}</div></article>`
            )
          })
          .join('')
      : pins || query
        ? '<p class="center">Ничего не найдено</p>'
        : empty)
  if (force || end) {
    log.scrollTop = log.scrollHeight
    for (const img of document.querySelectorAll('.media img'))
      if (!img.complete) img.onload = () => (log.scrollTop = log.scrollHeight)
  } else log.scrollTop = old
  refreshJump()
  msg.placeholder = 'Написать в #' + (channel(current)?.name || '')
}
function draft(){renderDraft()}
function openChat(id) {
  if(current!==id)delete unread83[id]
  clearComposerState()
  contextPage=null;requestedPin=null
  hideChoices()
  ++pasteEpoch
  current = id
  releasePin()
  unread[id] = 0
  query = ''
  pins = false
  reply = null
  image = ''
  draft()
  msg.value = ''
  topbar()
  drawNav()
  drawChat(true)
  send({ type: 'history', ch: id })
}
function showVideo(stream, id) {
  const stage = $('#stage')
  stage.classList.remove('theater')
  stage.hidden = !stream
  stage.innerHTML = ''
  if (!stream) return
  stage.innerHTML = `<div class="line">${I('monitor', 18)} ${esc(person(id)?.name)}<span class="live">ЭФИР</span><div class="spacer"></div>${btn('full', 'maximize', 'На весь экран')}${btn('hide', 'x', 'Свернуть')}</div><video autoplay playsinline muted></video>`
  $('#stage video').srcObject = stream
  streamTools(id)
}
function receive(d) {
  receiveExtra(d)
  receive83(d)
  if(d.type==='ownerPanel') return renderPanel(d)
  if(d.type==='pinContext'){
    if(d.ch===current && d.id===requestedPin && pinList().some(m=>m.id===d.id)){
      contextPage=d;requestedPin=null;drawChat();revealMessage(d.id)
    }
    return
  }
  if (d.type === 'state') {
    if (me && d.me !== me) {
      location.reload()
      return
    }
    const first = !my(),
      prior = my()?.voice
    granular=!!d.granular
    const changedAuthors=JSON.stringify(my()?.permissions)!==JSON.stringify(d.members.find(m=>m.id===d.me)?.permissions)||JSON.stringify(roles)!==JSON.stringify(d.roles)||d.members.length!==members.length || d.members.some((m,i)=>m.gradient?.end!==members[i]?.gradient?.end || m.gradient?.angle!==members[i]?.gradient?.angle || ['name','color','avatar','role','nickFont'].some(k=>m[k]!==members[i]?.[k]))
    if(!first&&connected&&typeof streamChanges34==='function')streamChanges34(my(),d.members.find(x=>x.id===d.me),d.members)
    ;({ me, members, channels, roles } = d)
    studioState(d)
    sharedOrder = !!d.channelOrder
    for(const id of savedPins.keys()) if(!channel(id)) {savedPins.delete(id);pinCursor.delete(id)}
    otherVoice = d.otherVoice || ''
    if (my()?.voice || otherVoice || my()?.blocked) previousVoice = ''
    $('#gate').hidden = true
    $('#app').hidden = false
    if (!channel(current) && current && modal.open && $('#form .large,#form .playback'))modal.close()
    if (!channel(current)) openChat(channels.find((c) => c.type === 'text').id)
    for (const id of Object.keys(historyMap)) if (!channel(id)) delete historyMap[id]
    if(prior!==my().voice)modal.close()
    voiceState83(prior)
    voice.sync()
    drawNav()
    drawControls()
    drawMembers()
    topbar()
    if (reply && changedAuthors) draft()
    if (!first && changedAuthors) drawChat()
  } else if (d.type === 'history') {
    if(!channel(d.ch))return
    if(!d.before) setPins(d.ch,d.pinned||d.items.filter(m=>m.pin))
    else for(const m of d.items) if(m.pin)syncPin(d.ch,m)
    const old = log.scrollHeight
    full[d.ch] = d.items.length === 80
    historyMap[d.ch] = d.before ? [...d.items, ...historyMap[d.ch]] : d.items
    if (d.ch === current) {
      read83(current)
      drawChat(!d.before)
      unreadBar83()
      if (d.before) log.scrollTop = log.scrollHeight - old
    }
  } else if (d.type === 'message') {
    if(!channel(d.ch))return
    const list = (historyMap[d.ch] ??= []), idx = list.findIndex(m=>m.id===d.m.id)
    const fresh=idx<0 && (d.event==='post'||(!d.event && !d.m.pin && !Object.keys(d.m.react||{}).length))
    syncPin(d.ch,d.m)
    if(fresh){
      list.push(d.m)
      if(d.ch===current){
        last83[current]=d.m.id
        if(d.m.by!==me&&(document.hidden||log.scrollHeight-log.scrollTop-log.clientHeight>110)){unread83[current]??=d.m.id;unreadBar83()}
        else save83('read-'+me+'-'+current,d.m.id)
      }
      newMessage(d)
      if(d.ch===current && d.m.by===me){contextPage=null;requestedPin=null}
    }else if(idx>=0)list[idx]=d.m
    if(d.ch===current)drawChat(fresh && d.m.by===me)
    else if(fresh){
      unread[d.ch] = 1
      drawNav()
    }
  } else if (d.type === 'deleted') {
    syncPin(d.ch,{id:d.id,deleted:true})
    historyMap[d.ch] = (historyMap[d.ch] || []).filter((m) => m.id !== d.id)
    drawChat()
  } else if (d.type === 'invite')
    box(
      'Приглашение',
      `<p>Для одного друга. Ссылка действует 48 часов.</p>${field('Ссылка', 'url', desktop.origin + '/#invite=' + d.code, 'readonly')}${act('copy', 'Скопировать', 'copy', '', 'primary')}`,
    )
  else if (d.type === 'voiceTransfer') toast('Звонок перенесён в другую вкладку')
  else if (d.type === 'error') toast(d.error)
  else if (d.type === 'signal') voice.signal(d).catch((e) => toast(e.message))
  else if (d.type === 'rtc') voice.result(d)
  else if (d.type === 'pong') {
    ping = Date.now() - d.time
    if ($('#ping')) $('#ping').title = voice.voiceQuality(ping).title
  }
}

function send(d) {
  if (mode === 'demo') return demoAction(d)
  if (ws?.readyState === 1) ws.send(JSON.stringify(d))
  else toast('Нет соединения')
}
function pauseSession(reason) {
  paused = true
  clearTimeout(retry)
  modal.close()
  $('#app').hidden = true
  $('#gate').hidden = false
  const elsewhere = reason === 'other login' || reason === 'other tab'
  const text = elsewhere
    ? 'Подключение перешло в другой браузер или на другое устройство. Можно продолжить здесь.'
    : reason === 'logout'
      ? 'Ты вышел из аккаунта.'
      : 'Срок входа истёк. Войди снова со своим логином и паролем.'
  $('#gate').innerHTML =
    '<div class="card inner"><h2>YopsToJmehel</h2><p>' +
    text +
    '</p>' +
    act('resume', elsewhere ? 'Продолжить здесь' : 'Войти', '', '', 'primary') +
    '</div>'
}
function retryConnection() {
  if (paused||viaBrowser) return
  clearTimeout(retry)
  const wait = Math.min(15000, 1000 * 2 ** Math.min(attempts++, 4))
  const text = navigator.onLine ? (usePoll?'Пробуем резервный HTTPS…':'Восстанавливаем соединение…') : 'Нет сети. Ждём подключения…'
  if (!my()) $('#gate').innerHTML = '<div class="card inner"><h2>YopsToJmehel</h2><p>' + text + '</p>'+netButtons()+'</div>'
  else if (attempts === 1) toast(text)
  retry = setTimeout(restore, wait)
}
async function restore() {
  if (viaBrowser || paused || connected || ws?.readyState === 0) return
  clearTimeout(retry)
  try {
    const state = await request('me')
    netReady(state)
    if (viaBrowser || paused || connected || ws?.readyState === 0) return
    if (!state.me) return pauseSession('expired')
    if (me && me !== state.me) {
      location.reload()
      return
    }
    mode = state.mode
    myLogin = state.login || ''
    connect()
  } catch (error) {
    netLog('HTTPS · '+error.message)
    retryConnection()
  }
}
function connect() {
  clearTimeout(retry)
  const socket = canPoll&&usePoll?new PollSocket():new DesktopSocket()
  const started=Date.now(),kind=socket.isPoll?'HTTPS Long Polling':'WebSocket'
  netLog(kind+' · подключение')
  ws = socket
  let awaitingPong = 0
  const heartbeat = setInterval(() => {
    if (socket.isPoll || ws !== socket || !connected) return
    if (awaitingPong && Date.now() - awaitingPong > 45000) {
      socket.close()
      return
    }
    if (!awaitingPong) {
      awaitingPong = Date.now()
      send({ type: 'ping', time: awaitingPong })
    }
  }, 12000)
  const firstState = setTimeout(() => {
    if (ws === socket && !connected) socket.close()
  }, socket.isPoll?20000:24000)
  socket.onmessage = (e) => {
    if (ws !== socket) return
    const data = JSON.parse(e.data)
    if (data.type === 'pong' && data.time === awaitingPong) awaitingPong = 0
    const ready = !connected && data.type === 'state'
    const refresh = ready && !!current
    if (ready) {
      clearTimeout(firstState)
      netLog(kind+' · подключено за '+(Date.now()-started)+' мс')
      if(socket.isPoll)toast('Подключено через резервный HTTPS')
      connected = true
    }
    receive(data)
    if (ready) {
      resumeVoice83()
      if (attempts)
        toast(
          previousVoice ? 'Чат восстановлен. В звонок можно вернуться кнопкой слева.' : 'Связь восстановлена',
        )
      attempts = 0
      send({ type: 'ping', time: Date.now() })
      if (refresh) send({ type: 'history', ch: current })
    }
  }
  socket.onclose = (e) => {
    clearInterval(heartbeat)
    clearTimeout(firstState)
    if (ws !== socket) return
    netLog(kind+' · закрыто · '+(e.code||'нет ответа')+' · '+Math.round((Date.now()-started)/1000)+' с')
    if(e.code!==4001&&canPoll){
      if(socket.isPoll)usePoll=false
      else if(!connected||Date.now()-started<12000){usePoll=!connected||++shortDrops>=2}
      else shortDrops=0
    }
    connected = false
    if (voice.info.room && voice.info.room !== 'afk') previousVoice = voice.info.room
    try{dropped83(e,kind)}catch{netLog('Не удалось показать уведомление об обрыве')}
    try{voice.clear();drawControls()}catch{netLog('Ошибка остановки звонка')}
    document.querySelectorAll('.channelMenu').forEach(el=>el.remove())
    document.querySelectorAll('video:fullscreen').forEach(()=>document.exitFullscreen().catch(()=>{}))
    if (e.code === 4001) return pauseSession(e.reason)
    if(usePoll&&!socket.isPoll){
      if(typeof desktop!=='undefined')desktop.route=Number(localStorage.getItem('route'))===1?1:0
      if(!paused&&!viaBrowser&&navigator.onLine!==false)return connect()
    }
    retryConnection()
  }
}
addEventListener('online', () => {
  if (attempts) restore()
})
const request = desktop.request.bind(desktop)
async function start() {
  try {
    const state = await request('me')
    netReady(state)
    mode = state.mode
    myLogin = state.login || ''
    if (state.me) {
      history.replaceState(null, '', '/')
      return connect()
    }
    const invite = location.hash.match(/^#invite=([a-f0-9-]+)$/)?.[1]
    function login(reg) {
      const setup = state.setup
      $('#gate').innerHTML =
        `<form class="card"><div class="cover"><img src="server.png"></div><div class="inner"><h2>YopsToJmehel</h2><p>${setup ? 'Создай профиль владельца' : reg ? 'Вступить по приглашению' : 'С возвращением!'}</p>
   ${field('Логин для входа', 'login', '', 'autocomplete="username" required maxlength=24')}
   ${field('Пароль', 'password', '', 'type=password required minlength=10 maxlength=128 placeholder="От 10 символов" autocomplete="' + (reg ? 'new-password' : 'current-password') + '"')}
   ${reg ? field('Повтори пароль','confirmation','','type=password minlength=10 maxlength=128 autocomplete=new-password required')+nickField() : act('reset8','Забыл пароль?','','','swap recoveryLink')}
   ${reg && (!setup || !state.local) ? field(setup ? 'Ключ владельца' : 'Код или ссылка приглашения', 'code', invite || '', 'required') : ''}
   <div id="fault"></div><button class="primary">${reg ? 'Создать аккаунт' : 'Войти'}</button>
   ${setup ? (state.local ? '<small>Локальная проверка · только на этом устройстве</small>' : '') : act('swap', reg ? 'Уже есть аккаунт? Войти' : 'У меня есть приглашение', '', '', 'swap')}</div></form>`
      const swap = $('[data-do=swap]')
      if (swap) swap.onclick = () => login(!reg)
      $('.card').onsubmit = async (e) => {
        e.preventDefault()
        const b = $('.card .primary')
        b.disabled = true
        try {
          const fields = Object.fromEntries(new FormData(e.target))
          if(reg && fields.password!==fields.confirmation)throw Error('Пароли не совпадают')
          if (reg && !setup) fields.code = fields.code.trim().split('#invite=').pop()
          await request('auth', { ...fields, register: reg })
          if(reg)try{sessionStorage.setItem('newYTJAccount','1')}catch{}
          history.replaceState(null, '', '/')
          location.reload()
        } catch (err) {
          $('#fault').textContent = err.message
          b.disabled = false
        }
      }
    }
    login(state.setup || !!invite)
  } catch (e) {
    netLog('HTTPS · '+e.message)
    $('#gate').innerHTML =
      '<div class="card"><div class="cover"><img src="server.png" alt=""></div><div class="inner"><h2>Нет связи с сервером</h2><p style="white-space:pre-line;overflow-wrap:anywhere">' +
      esc(e.message) + '</p><p>Повторим через 15 секунд.</p>' +
      act('resume', 'Попробовать снова', '', '', 'primary') + netButtons() +
      act('route', 'Сменить адрес', 'signal', '', 'swap') +
      '</div></div>'
    addEventListener('online', () => location.reload(), { once: true })
    setTimeout(() => {if(!viaBrowser&&!modal.open)location.reload()},15000)
  }
}
async function upload(file,chatMedia=false) {
  if (!file?.size) return ''
  if (file.size > 12582912) throw Error("Максимум 12 МБ")
  if (!(chatMedia && /^(audio\/(mpeg|ogg|wav|webm|mp4)|video\/(mp4|webm))$/.test(file.type)) && !/^image\/(jpeg|png|gif|webp)$/.test(file.type))
    throw Error(chatMedia?'Поддерживаются изображения, MP4, WebM, MP3, M4A, OGG и WAV':'PNG, JPG, WebP или GIF до 12 МБ')
  return mode === 'demo' ? URL.createObjectURL(file) : (await request('upload', file)).url
}
function profile() {
  const u = my()
  box(
    'Мой профиль',
    `<div class="banner">${u.banner ? `<img src="${esc(desktop.image(u.banner))}">` : ''}${avatar(u, 70)}</div>
 <div class="privateLogin">${I('lock', 15)} Логин для входа <b>${esc(mode === 'demo' ? 'yops_demo' : myLogin)}</b></div>
 ${nickField(u.name)}${effect83(u)}
 <div id="nickError" role="alert"></div>
 <details class="profileImages"><summary>Аватар и баннер</summary>
 ${field('Аватар · до 12 МБ', 'avatar', '', 'type="file" accept="image/png,image/jpeg,image/gif,image/webp"')}
 ${field('Баннер · до 12 МБ', 'banner', '', 'type="file" accept="image/png,image/jpeg,image/gif,image/webp"')}
 </details>
 ${field('Цвет никнейма', 'color', u.color, 'type=color')}${field('Текст под ником', 'status', u.status, 'maxlength=50')}
 <label>О себе<textarea name="bio" maxlength="250">${esc(u.bio)}</textarea></label>`,
    async (data) => {
      const error = $('#nickError'),
        save = $('#form .primary')
      if (save.disabled) return false
      error.textContent = ''
      save.disabled = true
      try {
        const nickname = data.nickname.trim().normalize('NFC').replace(/\s+/gu, ' ')
        if (!nickname || [...nickname].length > 32) throw Error('Ник должен содержать от 1 до 32 символов')
        if (members.some((m) => m.id !== u.id && m.name.toLowerCase() === nickname.toLowerCase()))
          throw Error('Этот ник уже занят. Выбери другой.')
        const avatar = (await upload(data.avatar)) || (data.clearAvatar?'':u.avatar),
          banner = (await upload(data.banner)) || (data.clearBanner?'':u.banner)
        const update = { effect:data.effect,nickname, avatar, banner, status:data.status, color:data.color, bio:data.bio, ...(studioEnabled?{nickFont:data.nickFont,gradient:profileGradient(data),styles:profileStyles(data)}:{}) }
        const renamed = nickname !== u.name
        if (mode === 'demo') send({ ...update, type: 'profile', name: nickname })
        else await request('profile', update)
        toast(renamed ? 'Ник изменён. Логин остался прежним.' : 'Профиль сохранён')
      } catch (e) {
        error.textContent = e.message
        error.scrollIntoView({ block: 'nearest' })
        return false
      } finally {
        save.disabled = false
      }
    },
  )
  profilePreview(u)
  profileFX83(u)
  $("#form [name=effect]").onchange=e=>$("#form").dataset.effect=e.target.value
}
function levelControl(title, initial, apply) {
  const label = document.createElement('label')
  label.className = 'levelControl'
  label.innerHTML = '<span></span><output></output><input type="range" min="0" max="200" step="1">'
  label.querySelector('span').textContent = title
  const range = label.querySelector('input')
  const value = label.querySelector('output')
  range.value = Math.round(initial * 100)
  value.textContent = range.value + '%'
  range.oninput = () => {
    apply(Number(range.value) / 100)
    value.textContent = range.value + '%'
  }
  range.ondblclick = () => { range.value = 100; range.oninput() }
  return label
}
function member(id) {
  if(person(id)?.bot)return box('XXL · БОТ',avatar(person(id),72,true)+'<p>В сети · Системный бот YTJ</p><p>Показываю рейтинги по всем каналам и рассказываю об обновлениях. Введи /xxl в чате.</p>')
  if(!person(id))return toast('Аккаунт удалён')
  const u = person(id),
    r = role(u),
    canMod = u.id !== me && u.role !== 'owner' && (!admin(u) || my().role === 'owner')
  box(
    'Профиль',
    `<div class="banner">${u.banner ? `<img src="${esc(desktop.image(u.banner))}">` : ''}${u.avatar ? `<button type="button" class="zoomAvatar" data-do="portrait" data-id="${id}" aria-label="Открыть аватар">${avatar(u, 68, true)}</button>` : avatar(u,68,true)}</div>
 <h3 ${nickAttributes(u,3)}>${esc(u.name)} ${crown(u)}</h3><span style="color:${r.color}">${esc(r.name)}</span><p>${esc(u.status)}</p><p>${esc(u.bio)}</p>${progressCard(u)}
 ${id === me ? act('profile', 'Изменить профиль', 'pencil') : ''}
 ${id !== me ? '<div id="volume"></div>' : ''}
 ${u.live && u.voice === my().voice ? act('watch', 'Смотреть эфир', 'monitor', id) : ''}
 ${canMod && canDo('block') ? act('block', u.blocked ? 'Разрешить голос' : 'Отключить голос на сервере', 'mic-off', id) : ''}
 ${canMod && u.voice && canDo('move') ? sel('Переместить в канал','move',[{id:'-',name:'Выбрать канал'},...channels.filter(c=>c.type==='voice'&&c.id!==u.voice&&!c.password)],'-') : ''}
 ${canMod && u.voice && canDo('disconnect') ? act('voiceDisconnect','Отключить от голоса','mic-off',id) : ''}
 ${canMod && granular && my().role==='owner'?act('userRights','Права участника','shield',id):''}
 ${
   canMod && my().role === 'owner'
     ? sel(
         'Роль',
         'assign',
         roles.filter((r) => r.id !== 'owner'),
         u.role,
       )
     : ''
 }`,
  )
  profileFX83(u)
  if ($('#volume')) $('#volume').append(levelControl('Громкость', voice.info.volume[id] ?? 1, v => voice.level(id, v)))
  for (const type of ['assign', 'move']) {
    const target = $('[name=' + type + ']')
    if (target)
      target.onchange = () => {
        if(type==='move'&&target.value==='-')return
        send({ type, to: id, [type === 'assign' ? 'role' : 'voice']: target.value })
        modal.close()
      }
  }
}
function refreshMicDialog() {
  const form = $('#micControls')
  if (!form || !modal.open) return
  const input = voice.input,
    opts = voice.info
  const inRoom = opts.room && opts.room !== 'afk'
  const busy = input.pending || form.dataset.testing === 'yes'
  const active = input.active || input.testing
  const message = $('#micMessage')
  message.textContent = busy
    ? input.pending && input.active
      ? input.fault || 'Подключаем микрофон к голосовому серверу…'
      : 'Запрашиваем доступ к микрофону…'
    : input.fault ||
      (input.blocked
        ? 'Устройство временно не передаёт звук. Проверь кнопку на гарнитуре или выбери другой микрофон.'
        : active
          ? input.label || 'Микрофон подключён'
          : 'Для проверки выбери устройство и нажми кнопку ниже.')
  message.classList.toggle('micWarning', !!input.fault && !busy)
  $('#monitor34').disabled=busy||(!input.active&&inRoom)
  $('#micAction').disabled = busy
  $('#micAction').textContent = busy
    ? 'Подключаем…'
    : inRoom
      ? input.active
        ? 'Применить устройство'
        : 'Включить микрофон'
      : 'Проверить микрофон'
  $('#micLevel').hidden = !active
  $('#micNote').textContent = !inRoom
    ? 'Это местная проверка. Никто тебя не слышит. При закрытии окна проверка остановится.'
    : !input.active
      ? 'Пока ты можешь слушать. После включения тебя услышат в комнате.'
      : opts.mute
        ? 'Звук выключен. Нажми красный микрофон внизу, чтобы говорить.'
        : opts.ptt
          ? 'Удерживай V для разговора, когда закроешь это окно.'
          : 'Говори в микрофон. Шкала показывает уровень входного сигнала.'
}
async function loadInputs() {
  const list = $('#micDevices')
  if (!list) return
  const preferred = list.value || voice.input.id
  let devices = []
  try {
    devices = (await navigator.mediaDevices.enumerateDevices()).filter(
      (d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default',
    )
  } catch {}
  if (!list.isConnected) return
  list.replaceChildren(new Option('Системный по умолчанию', ''))
  for (const [i, d] of devices.entries()) list.add(new Option(d.label || 'Микрофон ' + (i + 1), d.deviceId))
  if (devices.some((d) => d.deviceId === preferred)) list.value = preferred
  $('#micHint').hidden = devices.length > 0
}
function micDialog() {
  box(
    'Микрофон',
    '<div id="micControls"><p id="micMessage" role="status"></p><label>Устройство ввода<select id="micDevices"><option value="">Системный по умолчанию</option></select></label><small id="micHint" hidden>Браузер может скрывать список до получения разрешения.</small><progress max="100" value="0" id="micLevel" aria-label="Уровень микрофона" hidden></progress><p id="micNote"></p><button type="button" class="primary" id="micAction"></button></div>',
  )
  $('#micLevel').before(levelControl('Громкость микрофона', voice.gain, voice.adjustMic))
  $('#micLevel').after(filterControls34())
  $('#micNote').after(Object.assign(document.createElement('button'),{id:'monitor34',type:'button',className:'row',textContent:'Слышать себя'}))
  $('#monitor34').after(Object.assign(document.createElement('small'),{textContent:'Только в наушниках. Проверка не снимает мут и отключается при закрытии.'}))
  $('#monitor34').onclick=async e=>{
    const button=e.currentTarget
    voice.wake()
    if(!voice.input.active&&!voice.input.testing){
      button.disabled=true
      await voice.testMic($('#micDevices').value)
      if(!button.isConnected||!modal.open)return
      refreshMicDialog()
    }
    button.textContent=voice.toggleMonitor()?'Остановить самопрослушивание':'Слышать себя'
  }
  refreshMicDialog()
  loadInputs()
  $('#micAction').onclick = async () => {
    const form = $('#micControls'),
      id = $('#micDevices').value
    voice.wake()
    if (voice.info.room && voice.info.room !== 'afk') {
      await voice.startMic(id, !voice.input.active)
    } else {
      form.dataset.testing = 'yes'
      refreshMicDialog()
      await voice.testMic(id)
      form.dataset.testing = 'no'
    }
    if (form.isConnected && modal.open) {
      refreshMicDialog()
      loadInputs()
    }
  }
}
modal.addEventListener('close', () => voice.stopTest())
navigator.mediaDevices?.addEventListener?.('devicechange', () => {
  if (modal.open) loadInputs()
})
function prefs() {
  const opts = voice.info
  box(
    'Настройки',
    settingsHead() + act('profile', 'Мой профиль', 'user-round') +
      netButtons()+
      act('voice83','Звук и AFK','headphones')+
      (nativeClient?act('keys83','Горячие клавиши','settings'):'')+act('release83','История обновлений','monitor')+
      act('notices','Уведомления','volume-2') +
      (my().role==='owner'?act('ownerHub','Управление приложением','shield'):'') +
      act('input', 'Микрофон и проверка звука', 'mic') +
      act('updates', 'Обновления · ' + appVersion, 'monitor') +
      act('tray', 'Свернуть в трей', 'monitor') +
      act('route', 'Сменить адрес · ' + (desktop.route ? 'pages.dev' : 'workers.dev'), 'signal') +
      [

        ['sounds', 'Звуки входа и выхода'],
        ['ptt', 'Говорить по клавише V'],
      ]
        .map(
          ([key, title]) =>
            `<label class="toggle">${title}<input type=checkbox data-toggle="${key}" ${opts[key] ? 'checked' : ''}></label>`,
        )
        .join('') +
      `<p>Ctrl+Shift+M переключает микрофон даже в игре. Клавиша V работает в активной вкладке вне полей ввода. </p>${act('logout', 'Выйти из аккаунта', 'log-out', '', 'row red')}`,
  )
  settingsLayout()
}
function rolesMenu() {
  box(
    'Роли сервера',
    roles
      .map(
        (r) =>
          `<div class="line" style="color:${r.color}">${I('shield', 16)} ${esc(r.name)} ${r.mod ? ' · модератор' : ''}${granular&&r.id!=='owner'?btn('roleRights','shield','Права роли '+r.name,r.id):''}</div>`,
      )
      .join('') +
      field('Новая роль', 'name', '', 'required maxlength=24') +
      field('Цвет роли', 'color', '#b47cff', 'type=color') +
      '<label class="toggle">Базовые права и защита модератора<input type=checkbox name=mod></label><p>Назначить роль можно в профиле участника.</p>',
    (d) => send({ ...d, type: 'role' }),
    'Добавить роль',
  )
}
function channelMenu(kind) {
  box(
    'Создать канал',
    sel(
      'Тип',
      'kind',
      [
        { id: 'text', name: 'Текстовый' },
        { id: 'voice', name: 'Голосовой' },
      ],
      kind,
    ) +
      field('Название', 'name', '', 'required maxlength=28') +
      sel('Кто видит канал', 'role', [{ id: '', name: 'Все участники' }, ...roles]) +
      '<p>Владелец и модераторы видят все каналы.</p>',
    (d) => send({ ...d, type: 'channel' }),
    'Создать',
  )
}
function chooseEmoji(id) {
  box(
    id ? 'Реакция' : 'Эмодзи',
    `<div class="emojis">${(id ? emojis : [...emojis, '✨', '😍', '🥲', '😅', '🥰', '🥳', '🤝', '💀', '🤣', '💪', '🤔', '🌚', '🦊', '👌', '🫶', '🙌']).map((k) => `<button type="button" data-do="${id ? 'reaction' : 'insert'}" data-id="${id || ''}" data-key="${k}">${k}</button>`).join('')}</div>`,
  )
}
function drawSearch() {
  topbar()
  drawChat(true)
}
document.addEventListener('change', (e) => {
  if (e.target.dataset.toggle) voice.toggle(e.target.dataset.toggle)
})
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-do]')
  if (!b) return
  const { do: a, id, key } = b.dataset,
    m = (contextPage?.items||historyMap[current])?.find((m) => m.id === +id) || pinList().find(m=>m.id===+id)
  const dismiss = () => document.body.classList.remove('rightOpen', 'leftOpen')
  try {
    if(handle83(a,id,b))return
    switch (a) {
      case 'updates':
        checkUpdates(true)
        break
      case 'tray':
        modal.close()
        await invoke('to_tray')
        break
      case 'route':
        desktop.change()
        break
      case 'network82': return networkDialog()
      case 'chromium82': return chromiumFallback(id)
      case 'resume':
        location.reload()
        break
      case 'server':
        box(
          'YopsToJmehel',
          act('profile', 'Мой профиль', 'user-round') +
            (canDo('invite')?act('invite','Пригласить друзей','user-plus'):'') +
            act('channel',canDo('create')?'Создать канал':'Создать временный канал','plus','text') +
            (my().role === 'owner' ? act('ownerHub','Управление приложением','shield') + act('roles', 'Роли сервера', 'shield') : '') +
            act('prefs', 'Настройки', 'settings'),
        )
        break
      case 'demo':
        box(
          'Деморежим',
          '<p>Это локальный пример с вымышленными участниками. Изменения сбросятся при обновлении. Друзья тебя не слышат.</p>',
        )
        break
      case 'close':
        modal.close()
        break
      case 'prefs':
        prefs()
        break
      case 'input':
        micDialog()
        break
      case 'profile':
        profile()
        break
      case 'roles':
        rolesMenu()
        break
      case 'invite':
        send({ type: 'invite' })
        break
      case 'channel':
        roomEditor(id)
        break
      case 'copy': {
        const input = $('[name=url]')
        input.select()
        await navigator.clipboard.writeText(input.value)
        toast('Ссылка скопирована')
        modal.close()
        break
      }
      case 'portrait':
        showAvatar(id)
        break
      case 'member':
        memberClick(id)
        break
      case 'block':
        send({ type: 'block', to: id })
        modal.close()
        break
      case 'menu':
        dismiss()
        document.body.classList.add('leftOpen')
        break
      case 'dismiss':
        dismiss()
        break
      case 'people':
        if (innerWidth <= 1000) {
          dismiss()
          document.body.classList.add('rightOpen')
        } else document.body.classList.toggle('noPeople')
        break
      case 'text':
        dismiss()
        openChat(id)
        break
      case 'fold':
        fold[id] = !fold[id]
        drawNav()
        break
      case 'voice':
        if (id !== my().voice) {
          const transfer = !!otherVoice
          const enter = () => {
            if(modal.open)$('#form').dataset.joined='yes'
            voice.wake()
            join83(id,transfer)
          }
          if(my().voice) confirmMove(id,enter)
          else if (transfer || (mode === 'direct' && !my().voice)) {
            box(
              transfer ? 'Перенести звонок сюда?' : 'Прямое соединение',
              (transfer
                ? '<p>В другой вкладке отключатся микрофон и показ экрана. Чат останется открытым.</p>'
                : '') +
                (mode === 'direct'
                  ? '<p>Звук и показ экрана идут напрямую между браузерами. Участники одной голосовой комнаты могут узнать IP-адреса друг друга.</p><p>Это касается и тех, кто войдёт позже. Подключайся только к знакомым людям.</p>'
                  : ''),
              enter,
              transfer ? 'Перенести звонок' : 'Подключиться',
            )
          } else enter()
        }
        break
      case 'leave':
        manualLeave83=true;recover83=null;afkBack83=''
        send({ type: 'join', voice: '' })
        break
      case 'mute':
      case 'deaf':
        voice.wake()
        voice.toggle(a)
        break
      case 'share':
        await voice.share()
        break
      case 'watch':
        modal.close()
        voice.wake()
        voice.watch(id)
        break
      case 'hide':
        voice.closeWatch()
        break
      case 'full':
        await $('#stage video').requestFullscreen()
        break
      case 'view':
        if(m)browseFiles(fileList(m),+b.dataset.index||0)
        break
      case 'pins':
        query = ''
        contextPage=null;requestedPin=null
        pins = !pins
        drawSearch()
        break
      case 'reset':
        query = ''
        pins = false
        drawSearch()
        break
      case 'search':
        find83()
        break
      case 'older':
        send({ type: 'history', ch: current, before: historyMap[current][0].id })
        break
      case 'emoji':
        chooseEmoji()
        break
      case 'insert':
        modal.close()
        msg.setRangeText(key, msg.selectionStart, msg.selectionEnd, 'end')
        msg.focus()
        break
      case 'react':
        chooseEmoji(id)
        break
      case 'reaction':
      case 'pin':
        send({ type: a, ch: current, id: +id, emoji: key, pinned:a==="pin"?!m?.pin:undefined })
        modal.close()
        break
      case 'delete':
        box(
          'Удалить сообщение?',
          '<p>Оно исчезнет у всех участников.</p>',
          () => send({ type: 'delete', ch: current, id: +id }),
          'Удалить',
        )
        break
      case 'jump':
        jump83(id)
        break
      case 'reply':
        reply = m
        draft()
        msg.focus()
        break
      case 'attach':
        $('#file').click()
        break
      case 'undraft':
        uploadList=[];uploading=false
        ++pasteEpoch
        reply = null
        image = ''
        draft()
        break
      case 'logout':
        if (mode !== 'demo') await request('logout', {})
        location.reload()
        break
    }
  } catch (err) {
    toast(err.name === 'NotAllowedError' ? 'Нет разрешения или действие отменено' : err.message)
  }
})
msg.oninput = () => {
  msg.style.height = 'auto'
  msg.style.height = msg.scrollHeight + 'px'
}
msg.onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    $('#composer').requestSubmit()
  }
}
$('#composer').onsubmit = async (e) => {
  e.preventDefault()
  if(uploading)return toast('Дождись завершения загрузки')
  if (!connected || (!msg.value.trim() && !image)) return
  if(!await prepare83())return
  typingStop()
  send({ type: 'post', ch: current, body: msg.value.trim(), image, files:uploadList.map(f=>f.url),mediaKind:draftKind, reply: reply?.id })
  clearPhotos83()
  uploadList=[]
  hideChoices()
  msg.value = ''
  msg.style.height = 'auto'
  reply = null
  image = ''
  draft()
  query = ''
  pins = false
  topbar()
  msg.focus()
}
modal.onclick = (e) => {
  if (e.target === modal) modal.close()
}
document.addEventListener('DOMContentLoaded', start, {once:true})

