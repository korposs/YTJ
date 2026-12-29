const nativeClient = typeof desktop !== 'undefined'
const noticeOn = key => localStorage.getItem('notice-'+key) !== 'false'
const systemOn = () => localStorage.getItem('notifications') !== 'false'
let soundContext
function unlockSound() {
  if (!noticeOn('sound')) return
  try {
    soundContext ??= new AudioContext()
    if (soundContext.state==='suspended') soundContext.resume().catch(()=>{})
  } catch {}
}
addEventListener('pointerdown',unlockSound)
addEventListener('keydown',unlockSound)
function chime(tag) {
  if (!noticeOn('sound')) return
  unlockSound()
  const ctx=soundContext
  if (!ctx || ctx.state!=='running') return
  for (const [i,hz] of (tag?[660,990]:[540]).entries()) {
    const t=ctx.currentTime+i*.095, o=ctx.createOscillator(), g=ctx.createGain()
    o.frequency.value=hz
    g.gain.setValueAtTime(0,t)
    g.gain.linearRampToValueAtTime(.065,t+.012)
    g.gain.exponentialRampToValueAtTime(.0001,t+.25)
    o.connect(g).connect(ctx.destination)
    o.start(t); o.stop(t+.26)
  }
}
function bellButton() {
  const muted=!noticeOn('messages')
  const label=muted?'Включить уведомления о сообщениях':'Выключить уведомления о сообщениях'
  return '<button class="icon bell '+(muted?'muted':'')+'" data-do="muteChat" title="'+label+'" aria-label="'+label+'" aria-pressed="'+muted+'"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M18 9a6 6 0 0 0-12 0c0 5-2 6-2 8h16c0-2-2-3-2-8M10 21h4"/>'+(muted?'<path d="M3 3l18 18"/>':'')+'</svg></button>'
}
function noticeSettings() {
  const toggle=(key,title,on)=>'<label class="toggle">'+title+'<input type="checkbox" data-notice="'+key+'" '+(on?'checked':'')+'></label>'
  box('Уведомления',toggle('messages','Обычные сообщения',noticeOn('messages'))+
    toggle('tags','Упоминания меня и @all',noticeOn('tags'))+
    toggle('sound','Звук',noticeOn('sound'))+
    toggle('system',nativeClient?'Уведомления Windows':'Уведомления браузера',systemOn())+
    (!nativeClient && 'Notification' in window && Notification.permission==='default'?act('allowNotice','Разрешить в браузере','monitor'):'')+
    '<p>Колокольчик над чатом отключает обычные сообщения во всех каналах. Упоминания настраиваются отдельно.</p>'+
    act('testNotice','Проверить уведомления','volume-2')+'<small id="noticeResult" role="status"></small>')
}
async function notifySystem(title,body,ch,test=false) {
  const report=t=>{if(test && $('#noticeResult')) $('#noticeResult').textContent=t}
  if(!systemOn()) return report('Системные уведомления отключены.')
  try {
    if(nativeClient) await invoke('notify',{title,body,channel:ch})
    else {
      if(!('Notification' in window)) return report('Браузер не поддерживает уведомления.')
      if(test && Notification.permission==='default') await Notification.requestPermission()
      if(Notification.permission!=='granted') return report('Разреши уведомления в настройках сайта.')
      const n=new Notification(title,{body,icon:'server.png',silent:true})
      n.onclick=()=>{window.focus();if(channel(ch)&&!msg.value&&!image&&!reply)openChat(ch);n.close()}
    }
    report('Отправлено. Если баннера нет, проверь системные разрешения и режим «Не беспокоить».')
  }catch{report('Ошибка отправки. Проверь разрешения на уведомления.')}
}
function newMessage({m,ch}) {
  if((typeof my==='function' && my()?.presence==='dnd') || m.by===me || !channel(ch)) return
  const tag=tagged(m)
  if(typeof roomNotice==='function'&&(roomNotice(ch)==='none'||roomNotice(ch)==='tags'&&!tag))return
  if(!noticeOn(tag?'tags':'messages'))return
  const title=(tag?'Вас упомянули · ':'')+(person(m.by)?.name||'Участник')+' · #'+channel(ch).name
  const body=(m.body||'Изображение').slice(0,170)
  chime(tag)
  if(document.hasFocus() && document.visibilityState==='visible') {
    if(current!==ch || tag || log.scrollHeight-log.scrollTop-log.clientHeight>110) toast(title+' — '+body.slice(0,80))
  } else notifySystem(title,body,ch)
}
document.addEventListener('change',async e=>{
  const key=e.target.dataset.notice
  if(!key)return
  localStorage.setItem(key==='system'?'notifications':'notice-'+key,String(e.target.checked))
  if(key==='system' && e.target.checked && !nativeClient && 'Notification' in window && Notification.permission==='default')
    await Notification.requestPermission()
  if(key==='sound' && e.target.checked) chime(true)
  topbar()
})

const savedPins = new Map(), pinCursor = new Map()
let contextPage, requestedPin
const pinList=()=>savedPins.get(current)||[]
function setPins(ch,list){
  savedPins.set(ch,list.sort((a,b)=>b.id-a.id))
}
function syncPin(ch,m){
  const list=(savedPins.get(ch)||[]).filter(x=>x.id!==m.id)
  if(m.pin)list.push(m)
  setPins(ch,list)
  if(contextPage?.ch===ch) {
    const i=contextPage.items.findIndex(x=>x.id===m.id)
    if(i>=0)contextPage.items.splice(i,1,...(m.deleted?[]:[m]))
  }
}
const pinBar=document.createElement('div')
pinBar.id='pinBar'
$('#top').after(pinBar)
function drawPins(){
  const list=pinList(), idx=Math.max(0,list.findIndex(x=>x.id===pinCursor.get(current)))
  const item=list[idx]
  pinBar.innerHTML=(item?'<div class="pinned"><button data-do="cyclePin" data-id="'+item.id+'"><b>Закреплённое сообщение'+(list.length>1?' · '+(idx+1)+' / '+list.length:'')+'</b><span>'+esc(item.body||'Изображение')+'</span></button>'+btn('pins','pin','Все закреплённые сообщения')+'</div>':'')+
    (contextPage?act('endContext','К последним сообщениям','chevron-down','','backLatest'):'')
  pinBar.hidden=!pinBar.innerHTML
}
function revealMessage(id){
  const node=$('#m'+id)
  if(!node)return
  node.scrollIntoView({block:'center'})
  node.animate([{backgroundColor:'#9754ed77'},{backgroundColor:'transparent'}],{duration:1600})
}
function cyclePin(id){
  const list=pinList()
  if(!list.length)return
  const idx=list.findIndex(x=>x.id===id)
  if(typeof holdPin==='function')holdPin()
  pinCursor.set(current,list[(idx+1)%list.length].id)
  query='';pins=false;contextPage=null;requestedPin=null
  topbar()
  if(historyMap[current]?.some(m=>m.id===id)){
    drawChat()
    revealMessage(id)
  } else {
    requestedPin=id
    drawPins()
    send({type:'pinContext',ch:current,id})
  }
}
document.addEventListener('contextmenu',e=>{
  const row=e.target.closest('#nav .chan')
  if(!row||!my())return
  e.preventDefault();e.stopImmediatePropagation()
  const id=row.dataset.id, c=channel(id)
  const menu=document.createElement('div')
  menu.className='channelMenu'
  menu.popover='auto'
  const manage=['rename','remove','access'].some(key=>canManage83(c,key))
  if(!manage&&c.type!=='text')return
  menu.innerHTML='<strong>'+esc(c.name)+'</strong>'+(c.type==='text'?act('notice83','Уведомления','volume-2',id):'')+
    (canManage83(c,'rename')?act('renameRoom','Переименовать','pencil',id):'')+
    (canManage83(c,'access')?act('room83','Доступ и параметры','lock',id):'')+
    (canManage83(c,'remove')?act('removeRoom','Удалить канал','trash',id,'row red'):'')
  document.body.append(menu)
  menu.addEventListener('toggle',event=>{if(event.newState==='closed')menu.remove()})
  menu.showPopover()
  menu.style.left=Math.max(5,Math.min(innerWidth-menu.offsetWidth-5,e.clientX))+'px'
  menu.style.top=Math.max(5,Math.min(innerHeight-menu.offsetHeight-5,e.clientY))+'px'
},true)
function channelAction(action,id) {
  const c=channel(id)
  if(!canManage83(c,action==='renameRoom'?'rename':'remove'))return
  if(action==='renameRoom')box('Название канала',field('Название','name',c.name,'required maxlength="28" autofocus'),({name})=>{
    if(!name.trim())return false
    send({type:'editChannel',id,action:'rename',name:name.trim()})
  })
  else box('Удалить «'+c.name+'»?', '<p>'+(c.type==='text'?'Все сообщения канала будут удалены без возможности восстановления.':'Все участники будут отключены от этого канала.')+'</p>',
    ()=>send({type:'editChannel',id,action:'delete'}),'Удалить канал')
}

let panelTab='overview', panelData
const panelOpen=()=>modal.open && !!$('#ownerHub') && my()?.role==='owner'
function requestPanel(action,params={}) {
  if(my()?.role!=='owner')return
  send({type:'ownerPanel',action,table:panelData?.records?.table,page:panelData?.records?.page,...params})
}
function openPanel(){
  panelData=null
  panelTab='overview'
  box('Управление приложением','<div id="ownerHub">Получаем данные…</div>')
  requestPanel()
}
function renderPanel(data=panelData) {
  if(!panelOpen() || !data)return
  panelData=data
  const root=$('#ownerHub')
  const tabs=[['overview','Сводка'],['users','Пользователи'],['invites','Приглашения'],...(data.records?[['records','Данные'],['notice','Объявление']]:[])]
  const metric=(label,value)=>'<div><strong>'+esc(value)+'</strong><small>'+label+'</small></div>'
  const row=(label,value)=>'<div class="infoRow"><span>'+label+'</span><b>'+value+'</b></div>'
  root.innerHTML='<div class="hubTabs">'+tabs.map(([k,label])=>act('hubTab',label,'',k,panelTab===k?'isActive':'')).join('')+btn('hubRefresh','rotate-cw','Обновить данные')+'</div><div class="hubBody"></div>'
  const body=root.lastElementChild
  const online=members.filter(u=>u.online).length
  if(panelTab==='overview'){
    body.innerHTML='<div class="metrics">'+metric('В сети',online+' / '+members.length)+metric('В голосовых',members.filter(u=>u.voice).length)+metric('Сообщений за 24 ч',data.stats.today)+metric('Всего сообщений',data.stats.total)+'</div>'+
    '<h3>Состояние сервиса</h3>'+row('Соединение с приложением',connected?'Подключено':'Нет связи')+
    row('Открытых соединений',data.connections)+row('Голосовой сервер SFU',data.sfu?'Настроен':'Не настроен')+
    row('Резервный маршрут TURN',data.turn?'Настроен':'Не настроен')+row('Каналы',channels.filter(c=>c.type==='text').length+' текст. · '+channels.filter(c=>c.type==='voice').length+' голос.')+
    '<small>Снимок на '+new Date().toLocaleTimeString('ru')+'. Статус SFU и TURN показывает наличие настроек.</small>'
    if(data.traffic) trafficPanel(body,data.traffic)
  }else if(panelTab==='records'||panelTab==='notice'){ extraPanel(body,data)
  }else if(panelTab==='users'){
    body.innerHTML='<input id="hubSearch" type="search" placeholder="Найти по нику" aria-label="Поиск пользователей"><div id="hubUsers"></div>'
    const filter=()=>{
      const q=$('#hubSearch').value.toLowerCase()
      $('#hubUsers').innerHTML=members.filter(u=>u.name.toLowerCase().includes(q)).sort((a,b)=>Number(b.online)-Number(a.online)).map(u=>{
        const count=data.sessions.find(s=>s.who===u.id)?.n||0
        return '<div class="userRow">'+avatar(u,34,true)+'<div><b>'+esc(u.name)+'</b><small>'+esc(role(u).name)+' · сеансов '+count+(u.voice?' · '+esc(channel(u.voice)?.name):'')+'</small></div>'+
          (granular&&u.id!==me?btn('userRights','shield','Права участника',u.id):'')+(count&&u.id!==me?act('endSessions','Завершить сеансы','',u.id,'danger'):'')+(data.records && u.id!==me?btn('removeAccount','trash','Удалить аккаунт',u.id,'red'):'')+'</div>'
      }).join('')||'<p>Никого не нашли</p>'
      localPager($('#hubUsers'),'.userRow')
    }
    $('#hubSearch').oninput=filter
    filter()
  } else {
    body.innerHTML='<div class="infoRow"><b>Активных ссылок · '+data.invites.length+'</b>'+act('hubCreate','Создать ссылку','plus','','smallAction')+'</div>'+
    data.invites.map(({code,expires})=>'<div class="userRow"><div><b>…'+esc(code.slice(-8))+'</b><small>До '+new Date(expires).toLocaleString('ru')+'</small></div>'+act('hubCopy','Копировать','',code,'smallAction')+act('hubRevoke','Отозвать','',code,'danger')+'</div>').join('')+
    '<p>Каждая ссылка действует 48 часов и подходит для одной регистрации.</p>'
  }
  if(panelTab==='invites')localPager(body,'.userRow')
  $('#ownerHub [data-do="hubRefresh"]').textContent='↻'
}
modal.addEventListener('close',()=>{if(!panelOpen())panelData=null})
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-do]')
  if(!b)return
  const {do:action,id}=b.dataset
  if(action==='muteChat'){
    const muted=noticeOn('messages')
    localStorage.setItem('notice-messages',String(!muted))
    topbar()
    toast(muted?(noticeOn('tags')?'Только упоминания':'Все уведомления отключены'):'Уведомления о сообщениях включены')
  }
  if(action==='notices')noticeSettings()
  if(action==='allowNotice'){
    const granted=await Notification.requestPermission()==='granted'
    localStorage.setItem('notifications',String(granted))
    if(modal.open && $('#noticeResult'))noticeSettings()
  }
  if(action==='testNotice'){chime(true);await notifySystem('YopsToJmehel','Проверка уведомлений',current,true)}
  if(action==='cyclePin')cyclePin(+id)
  if(action==='endContext'){contextPage=null;requestedPin=null;drawChat(true)}
  if(['renameRoom','removeRoom'].includes(action)){b.closest('.channelMenu')?.hidePopover();channelAction(action,id)}
  if(action==='ownerHub' && my()?.role==='owner')openPanel()
  if(!panelOpen())return
  if(action==='hubTab'){panelTab=id;renderPanel()}
  if(action==='hubRefresh')requestPanel()
  if(action==='hubCreate')requestPanel('create')
  if(action==='hubCopy'){
    try{
      await navigator.clipboard.writeText((nativeClient?desktop.origin:location.origin)+'/#invite='+id)
      b.textContent='Скопировано'
    }catch{b.textContent='Нет доступа'}
  }
  if(action==='endSessions' && confirm('Завершить все сеансы пользователя «'+person(id)?.name+'»? Ему потребуется войти заново.'))requestPanel('logout',{to:id})
  if(action==='hubRevoke' && confirm('Отозвать приглашение?'))requestPanel('revoke',{code:id})
})

