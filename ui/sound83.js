let recover83=null,manualLeave83=false,afkBack83='',roomRoster83=null,joining83='',resumeMute83=null
const passwords83=new Map()
function join83(id,transfer=false){
  const c=channel(id)
  if(!c&&id!=='afk')return
  const enter=password=>{
    manualLeave83=false
    joining83=id
    if(password)passwords83.set(id,password)
    send({type:'join',voice:id,password,listenStatus:true,direct:mode==='direct',transfer})
  }
  if(c?.password&&my().role!=='owner'&&c.creator!==me){
    box('Войти · '+c.name,field('Пароль комнаты','pass','','required type=password maxlength=64 autocomplete=off'),d=>enter(d.pass),'Войти')
  }else enter()
}
function lost83(text){
  netLog(text);toast(text)
  let bar=$('#loss83')
  if(!bar){bar=document.createElement('button');bar.id='loss83';bar.className='warn83';bar.onclick=()=>bar.remove();$('#call').before(bar)}
  bar.textContent=text+'   ×'
  if(voice.info.sounds)voice.alert83()
  if(document.hidden&&my()?.presence!=='dnd')notifySystem('Голосовая связь',text,'')
}
function dropped83(e,kind){
  const v=voice.info
  roomRoster83=null
  if(!v.room||manualLeave83)return
  const auth=e.code===4001
  const reason=auth?'Сеанс завершён':navigator.onLine===false?'Нет сети':kind+' · соединение закрыто ('+(e.code||'нет ответа')+')'
  const retry=!auth&&mode==='sfu'&&v.room!=='afk'&&pref83('rejoin','1')==='1'
  recover83=retry?{id:v.room,at:Date.now(),mute:v.mute,deaf:v.deaf}:null
  lost83(reason+(retry?' · пробуем вернуться в голос':' · звонок завершён'))
}
function resumeVoice83(){
  const v=recover83
  recover83=null
  if(!v||my()?.voice||otherVoice||my()?.blocked||manualLeave83||!channel(v.id)||mode!=='sfu'||Date.now()-v.at>90000)return
  joining83=v.id;resumeMute83=v
  send({type:'join',voice:v.id,listenStatus:true,password:passwords83.get(v.id)})
}
function voiceState83(prior){
  const room=my()?.voice||''
  if(room&&room!==prior){
    if(resumeMute83?.id===room)voice.restore83(resumeMute83)
    if(room==='afk')voice.restore83({mute:true,deaf:true})
    if(prior==='afk'&&room!=='afk'){voice.restore83({mute:true,deaf:false});toast('Вы вернулись из AFK. Микрофон выключен.')}
    if(joining83===room){$('#loss83')?.remove();if(resumeMute83)toast('Голосовое подключение восстанавливается…')}
    joining83=''
  }
  if(prior&&!room&&voice.info.room){
    if(!manualLeave83)lost83(my().blocked?'Голос отключён модератором':otherVoice?'Звонок перенесён в другую вкладку':!channel(prior)?'Комната закрыта или доступ отозван':'Отключение от комнаты на сервере')
    manualLeave83=false
  }
  const peers=members.filter(u=>room&&u.voice===room&&u.id!==me).map(u=>u.id)
  if(room&&room===prior&&roomRoster83&&room!=='afk'&&pref83('peers','1')==='1'){
    if(peers.some(id=>!roomRoster83.includes(id)))voice.tone83(true,true)
    if(roomRoster83.some(id=>!peers.includes(id)))voice.tone83(false,true)
  }
  roomRoster83=room?peers:null
}
async function setDevice83(audio){
  if(!audio?.setSinkId)return
  try{await audio.setSinkId(pref83('sink'))}catch{toast('Не удалось выбрать устройство вывода')}
}
function filterControls34(){
  const area=document.createElement('div')
  area.className='filter34'
  const value=voice.info.noise?pref83('filter','native'):'off'
  area.innerHTML=choice83('Шумоподавление','filter',[['native','Системное'],['rn','RNNoise'],['off','Отключено']],value)+
    '<label>Порог активации <output></output><input type="range" min="0" max="60" name="threshold"></label>'
  const slider=area.querySelector('input'),filter=area.querySelector('select')
  slider.value=Number(pref83('threshold',0))
  const show=()=>area.querySelector('output').textContent=slider.value+'%'
  show()
  slider.oninput=()=>{show();save83('threshold',slider.value);voice.threshold34(+slider.value)}
  filter.onchange=()=>{save83('filter',filter.value);voice.configure83()}
  return area
}
function streamChanges34(prior,next,list){
  if(!prior?.voice||prior.voice!==next?.voice)return
  for(const u of list){
    const old=person(u.id)
    if(u.voice===next.voice&&old?.voice===next.voice&&!!old.live!==!!u.live)voice.streamTone(!!u.live,false)
  }
  if(prior.live&&next.live){
    const before=prior.viewers||[],after=next.viewers||[]
    if(after.some(id=>!before.includes(id)))voice.streamTone(true,true)
    if(before.some(id=>!after.includes(id)))voice.streamTone(false,true)
  }
}
document.addEventListener('keydown',e=>{
  if(e.target.matches?.('.watch34')&&['Enter',' '].includes(e.key)){e.preventDefault();e.stopImmediatePropagation();watchDemo34(e.target.dataset.id)}
},true)
document.addEventListener('click',e=>{
  const b=e.target.closest('.watch34')
  if(b){e.preventDefault();e.stopImmediatePropagation();watchDemo34(b.dataset.id)}
},true)
async function soundSettings83(){
  let list=[]
  try{list=(await navigator.mediaDevices.enumerateDevices()).filter(x=>x.kind==='audiooutput'&&x.deviceId&&x.deviceId!=='default')}catch{}
  const toggle=(key,name,on='1')=>'<label class="toggle">'+name+'<input type="checkbox" name="'+key+'" '+(pref83(key,on)==='1'?'checked':'')+'></label>'
  box('Звук и AFK',
    choice83('Вывод звука','sink',[['','Системный по умолчанию'],...list.map((x,i)=>[x.deviceId,x.label||'Выход '+(i+1)])],pref83('sink'))+
    choice83('Мой звук входа и выхода','tone',[['classic','Классика'],['soft','Мягкий'],['high','Хрусталь'],['off','Без звука']],pref83('tone','classic'))+
    toggle('peers','Звуки входа и выхода других участников')+
    toggle('rejoin','Возвращаться в звонок после обрыва до 90 секунд')+
    (nativeClient?choice83('AFK по бездействию в Windows','idle',[[0,'Выключено'],[1,'1 минута'],[5,'5 минут'],[10,'10 минут'],[15,'15 минут'],[30,'30 минут'],[60,'1 час']],pref83('idle',0)):'<small>Автоматический AFK доступен в Windows-клиенте.</small>')+
    '<small>Из AFK ты вернёшься с выключенным микрофоном. Демонстрация экрана не возобновляется.</small>',
    async d=>{
      for(const key of ['tone','threshold','filter','sink','idle'])if(d[key]!==undefined)save83(key,d[key])
      for(const key of ['peers','rejoin'])save83(key,d[key]?'1':'0')
      await voice.configure83()
    })
  $('#form [name=tone]').onchange=e=>voice.tone83(true,false,e.target.value)
}
if(nativeClient){
  let pending=false
  setInterval(async()=>{
    const limit=Number(pref83('idle',0))*60
    const v=voice.info
    if(!connected||!v.room||!limit||v.live||pending||mode!=='sfu')return
    pending=true
    try{
      const idle=await invoke('idle_seconds')
      if(v.room!==voice.info.room||!connected)return
      if(idle>=limit&&v.room!=='afk'){afkBack83=v.room;join83('afk')}
      else if(idle<limit&&v.room==='afk'&&afkBack83){
        const id=afkBack83;afkBack83=''
        if(channel(id))join83(id)
      }
    }catch{netLog('Не удалось получить время бездействия Windows')}
    finally{pending=false}
  },10000)
  window.__TAURI__.event.listen('headset-toggle',()=>{if(voice.info.room)voice.toggle('deaf')})
}
function keys83(){
  box('Глобальные клавиши',field('Микрофон','micro',pref83('micro','Ctrl+Shift+M'),'required')+field('Наушники','head',pref83('head','Ctrl+Shift+D'),'required')+'<small>Нажми сочетание в поле. Поддерживаются Ctrl, Alt, Shift и буква.</small><p id="keysFault"></p>',async d=>{
    try{await invoke('update_keys',d);save83('micro',d.micro);save83('head',d.head)}
    catch(e){$('#keysFault').textContent=String(e);return false}
  })
  for(const el of document.querySelectorAll('#form input'))el.onkeydown=e=>{
    if(e.key==='Tab')return
    e.preventDefault()
    if((e.ctrlKey||e.altKey)&&/^Key[A-Z]$/.test(e.code))el.value=[e.ctrlKey&&'Ctrl',e.altKey&&'Alt',e.shiftKey&&'Shift',e.code.at(-1)].filter(Boolean).join('+')
  }
}
