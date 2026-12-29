// Chat, account and channel features introduced in 0.8.
let year8=false, serverOffset=0, roomSince={}, uploadList=[], uploading=false, galleryPage=null
const timers=new Map()
const clockNow=()=>Date.now()+serverOffset
function duration(ms){
  const s=Math.floor(Math.max(0,ms)/1000)
  return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':')
}
function timerText(start,total=0){
  return '<time class="elapsed" data-start="'+(start||0)+'" data-total="'+total+'">'+duration(total+(start?clockNow()-start:0))+'</time>'
}
function updateTimers(){
  for(const node of document.querySelectorAll('.elapsed')){
    const t=Number(node.dataset.start)
    node.textContent=duration(+node.dataset.total+(t?clockNow()-t:0))
  }
  if(year8&&connected&&me&&my())checkAwards(my())
  const card=$('#progressProfile'),u=card&&person(card.dataset.member)
  if(u){
    if(card.querySelector('.points34 b'))card.querySelector('.points34 b').textContent=balance34(u)
    const [total,best]=voiceTotals(u)
    card.querySelectorAll('.vStats:nth-child(2) b').forEach((el,i)=>el.textContent=duration(i?best:total))
    const row=card.querySelector('.awardRow')
    if(row){
      const icons=awardIcons(u)
      if(row.dataset.snapshot===undefined)row.dataset.snapshot=row.innerHTML
      if(row.dataset.snapshot!==icons){row.innerHTML=icons;row.dataset.snapshot=icons}
    }else if(card.dataset.detail)card.innerHTML=achievements(u,true)
  }
}
setInterval(updateTimers,1000)
function roomClock(c){
  return roomSince[c.id]?timerText(roomSince[c.id]):''
}
function voiceTotals(u){
  const stats=u.stats||{}, active=stats.since?Math.max(0,clockNow()-stats.since):0
  return [(stats.total||0)+active,Math.max(stats.longest||0,active)]
}
function awards(u){
  const tea=Math.min(10,u.teaCount||0)
  return [
    ['legend','👑','Легенда','Присоединился до релиза 1.0',u.legend],
    ['hour','🎧','Прошаренный','Час в голосе без перерыва',voiceTotals(u)[1]>=3600000],
    ['tea','🍵','Чаймай','Сообщения «чаймай» · '+tea+' / 10',tea===10]
  ]
}
function awardIcons(u){
  return awards(u).filter(a=>a[4]).map(([id,icon,name,note])=>
    '<button type="button" class="awardIcon '+id+'" aria-label="'+name+'. '+note+'"><span aria-hidden="true">'+icon+'</span><span class="awardTip" role="tooltip"><b>'+name+'</b>'+note+'</span></button>').join('')
}
function achievements(u,detail=false){
  const [total,best]=voiceTotals(u)
  return stats83(u)+'<div class="vStats"><span>В голосе за всё время<b>'+duration(total)+'</b></span><span>Самый долгий звонок<b>'+duration(best)+'</b></span></div>'+
    (detail?awards(u).map(([id,icon,name,note,earned])=>
      '<div class="achievement '+(earned?'earned':'')+'"><b>'+icon+' '+name+(earned?' ✓':'')+'</b><small>'+note+'</small></div>').join(''):
      '<div class="awardRow">'+awardIcons(u)+'</div>')
}
function balance34(u){
  const p=u.points||{}
  const intervals=k=>Math.floor(((p[k]||0)+(connected&&p[k+'Since']?Math.max(0,clockNow()-p[k+'Since']):0))/600000)
  return 50*intervals('voice')+100*intervals('stream')
}
function progressCard(u,detail=false){return year8?'<div id="progressProfile" '+(detail?'data-detail="true" ':'')+'data-member="'+u.id+'">'+achievements(u,detail)+(u.id===me&&u.points?'<div class="points34">Баллы <b>'+balance34(u)+'</b></div><small>За 10 минут в голосе +50, за 10 минут эфира ещё +100. В AFK начисление приостанавливается.</small>':'')+'</div>':''}
function progressDialog(){box('Статистика и достижения',progressCard(my(),true)+'<small>Время учитывается с обновления 0.8.0.</small>')}
const awardCache=new Map()
function checkAwards(u){
  const key='ytj-awards-'+u.id
  let seen=awardCache.get(key)
  if(!seen){
    let saved=null
    try{saved=localStorage.getItem(key)}catch{}
    let fresh=false
    try{fresh=sessionStorage.getItem('newYTJAccount')==='1';sessionStorage.removeItem('newYTJAccount')}catch{}
    seen=new Set(fresh?[]:saved?saved.split(','):awards(u).filter(a=>a[4]).map(a=>a[0]))
    awardCache.set(key,seen)
    try{localStorage.setItem(key,[...seen].join(','))}catch{}
  }
  for(const [id,icon,name,note,earned] of awards(u)){
    if(!earned||seen.has(id))continue
    seen.add(id)
    try{localStorage.setItem(key,[...seen].join(','))}catch{}
    const title='Новое достижение!', body=icon+' '+name+' — '+note
    const popup=document.createElement('div')
    popup.className='awardPopup'
    popup.setAttribute('role','status')
    popup.innerHTML='<span>'+icon+'</span><div><small>'+title+'</small><b>'+name+'</b>'+note+'</div>'
    const host=modal.open?modal:document.body
    host.append(popup)
    setTimeout(()=>popup.remove(),6000)
    if(u.presence!=='dnd'){
      chime(true)
      if(!document.hasFocus()||document.hidden)notifySystem(title,body,'')
    }
  }
}
const typingLine=document.createElement('div')
typingLine.id='typingLine'
typingLine.setAttribute('aria-live','polite')
$('#write').prepend(typingLine)
let typingRoom='',lastTyping=0,stopTimer
function typingStop(){
  if(typingRoom && connected)send({type:'typing',ch:typingRoom,active:false})
  typingRoom=''
  clearTimeout(stopTimer)
}
msg.addEventListener('input',()=>{
  if(!connected||!year8||!msg.value.trim())return typingStop()
  if(typingRoom!==current||Date.now()-lastTyping>2250){
    lastTyping=Date.now();typingRoom=current
    send({type:'typing',ch:current,active:true})
  }
  clearTimeout(stopTimer)
  stopTimer=setTimeout(typingStop,3300)
})
msg.addEventListener('blur',typingStop)
function renderTyping(){
  const names=[...timers.keys()].map(id=>person(id)?.name).filter(Boolean)
  typingLine.textContent=names.length?names.slice(0,3).join(', ')+(names.length>3?' и ещё '+(names.length-3):'')+(names.length===1?' печатает…':' печатают…'):''
}
function clearComposerState(){
  typingStop()
  for(const t of timers.values())clearTimeout(t)
  timers.clear();renderTyping()
  clearPhotos83();uploadList=[];uploading=false
}
function receiveExtra(d){
  if(d.type==='state'){
    serverOffset=(d.serverNow||Date.now())-Date.now()
    roomSince=d.roomSince||{}
    year8=d.features>=8
    if(year8){const self=d.members.find(u=>u.id===d.me);if(self)checkAwards(self)}
    if(galleryPage&&!d.channels.some(c=>c.id===galleryPage.ch)){galleryPage=null;modal.close()}
  }
  if(d.type==='typing'||d.type==='message'){
    const id=d.by||d.m?.by
    if(d.ch===current && id!==me && channel(current) && (d.type==='typing'||d.event==='post')){
      clearTimeout(timers.get(id))
      timers.delete(id)
      if(d.active)timers.set(id,setTimeout(()=>{timers.delete(id);renderTyping()},5200))
      renderTyping()
    }
  }
  if(d.type==='gallery' && galleryPage && galleryPage.ch===d.ch && galleryPage.page===d.page && channel(d.ch)){
    galleryPage=d
    showGallery()
  }
  if(d.type==='billing' && $('#billResult')){
    $('#billResult').textContent=d.error||('Cloudflare · '+d.month+' · '+d.bytes.toLocaleString('ru')+' байт ('+(d.bytes/1e9).toFixed(3)+' ГБ)')
  }
}
function editPost(m,ch,manage=false){
  box('Изменить сообщение','<label>Текст<textarea name="text" rows="6" maxlength="2500">'+esc(m.body)+'</textarea></label>',data=>{
    if(!data.text.trim()&&!m.image)throw Error('Сообщение не может быть пустым')
    send({type:'edit',ch,id:m.id,body:data.text,previous:m.body,manage})
    if(manage)openRecords('messages',m.page)
  })
  $('#form textarea').focus()
}
const fileList=m=>m.files?.length?m.files:m.image?[{url:m.image,kind:m.mediaKind||'image'}]:[]
function attachmentButtons(m){
  const items=fileList(m)
  return '<div class="attachments '+(items.length>1?'multi':'')+'">'+items.map((f,i)=>'<button type="button" class="media" data-do="view" data-id="'+m.id+'" data-index="'+i+'">'+mediaPreview(f.url,f.kind)+'</button>').join('')+'</div>'
}
function renderDraft(){
  $('#draft').innerHTML=uploadList.map((f,i)=>'<div class="draft34"><button type="button" class="thumb34" data-do="preview34" data-id="'+i+'">'+mediaPreview(f.url,f.kind)+'</button><span>'+esc(f.file?.name||'Вложение')+'</span><div>'+
    btn('preview34','eye','Посмотреть',i)+(f.file&&f.kind==='image'&&f.file.type!=='image/gif'?btn('edit83','pencil','Рисовать',i):'')+btn('removeFile','trash','Убрать вложение',i,'red')+'</div></div>').join('')+
    (uploading?'<small>Загрузка…</small>':'')+(reply?'Ответ для '+esc(person(reply.by)?.name||'Удалённый пользователь'):'')+
    (uploadList.length||reply||uploading?btn('undraft','x','Сбросить'):'')
  image=uploadList[0]?.url||''
  draftKind=uploadList[0]?.kind||'image'
}
async function addFiles(files){
  if(!connected||!files.length)return
  if(uploading)return toast('Дождись завершения загрузки')
  if(!year8&&files.length+uploadList.length>1)return toast('Для нескольких вложений требуется сервер 0.8.0')
  if(files.length+uploadList.length>8)return toast('До восьми вложений в одном сообщении')
  if(files.some(f=>f.size>12582912))return toast('Не больше 12 МБ на файл')
  const ticket=++pasteEpoch
  uploading=true;draft()
  try{
    for(const file of files){
      const url=URL.createObjectURL(file)
      if(ticket!==pasteEpoch)return
      if(url)uploadList.push({url,file,kind:file.type.split('/')[0]})
      draft()
    }
  }catch(e){toast(e.message)}
  finally{if(ticket===pasteEpoch){uploading=false;draft();msg.focus()}}
}
$('#file').multiple=true
$('#file').onchange=e=>{const files=Array.from(e.target.files);e.target.value='';addFiles(files)}
document.addEventListener('paste',e=>{
  if(modal.open||!connected||!e.clipboardData?.files.length||e.target!==msg&&e.target.closest('input,textarea,[contenteditable]'))return
  e.preventDefault();addFiles(Array.from(e.clipboardData.files))
})
let dragReset
for(const name of ['dragover','drop'])document.addEventListener(name,e=>{
  if(!e.dataTransfer.types.includes('Files'))return
  e.preventDefault()
  if(!connected||modal.open)return
  clearTimeout(dragReset)
  $('main').classList.toggle('fileDrop',name==='dragover')
  dragReset=setTimeout(()=>$('main').classList.remove('fileDrop'),250)
  if(name==='drop')addFiles(Array.from(e.dataTransfer.files))
})
function openGallery(page=0){
  galleryPage={page,ch:current}
  box('Медиа · #'+channel(current).name,'<p>Загружаем…</p>')
  send({type:'gallery',ch:current,page})
}
function galleryItems(){return galleryPage.items.flatMap(m=>fileList(m).map(f=>({...f,by:m.by,at:m.at})))}
function showGallery(){
  const entries=galleryItems()
  let month=''
  box('Медиа · #'+channel(galleryPage.ch).name,'<div class="gallery">'+(entries.map((f,i)=>{
    const date=new Date(f.at).toLocaleDateString('ru',{month:'long',year:'numeric'})
    const header=date===month?'':'<h3>'+esc(date)+'</h3>'
    month=date
    return header+'<button type="button" data-do="openMedia" data-id="'+i+'" title="'+esc(person(f.by)?.name)+'">'+(f.kind==='image'?'<img loading="lazy" src="'+esc(mediaUrl(f.url))+'">':mediaPreview(f.url,f.kind))+'</button>'
  }).join('')||'<p>Здесь пока нет вложений.</p>')+'</div><div class="pager8">'+(galleryPage.page?act('galleryPage','Новее','',String(galleryPage.page-1),'smallAction'):'')+' Страница '+(galleryPage.page+1)+(galleryPage.more?act('galleryPage','Старее','',String(galleryPage.page+1),'smallAction'):'')+'</div>')
}
let viewing=null
async function photoAction34(f,copy){
  try{
    const url=mediaUrl(f.url)
    const r=await fetch(url,{credentials:nativeClient&&desktop.browser?'include':'same-origin'})
    if(!r.ok)throw Error()
    const blob=await r.blob()
    if(!/^image\/(png|jpeg|gif|webp)$/.test(blob.type))throw Error()
    if(copy){
      const bitmap=await createImageBitmap(blob)
      if(bitmap.width*bitmap.height>32000000){bitmap.close();return toast('Изображение слишком большое для буфера')}
      const canvas=document.createElement('canvas')
      canvas.width=bitmap.width;canvas.height=bitmap.height
      canvas.getContext('2d').drawImage(bitmap,0,0);bitmap.close()
      const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
      await navigator.clipboard.write([new ClipboardItem({'image/png':png})])
      toast('Фото скопировано')
    }else if(nativeClient){
      const name=await invoke('save_photo',new Uint8Array(await blob.arrayBuffer()))
      toast('В загрузках · '+name)
    }else{
      const a=document.createElement('a')
      a.href=URL.createObjectURL(blob);a.download='YTJ-'+Date.now()+'.'+blob.type.split('/')[1]
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
    }
  }catch{toast(copy?'Не удалось скопировать. Проверь доступ к буферу обмена.':'Не удалось скачать фото')}
}
function browseFiles(items,index,back=false){
  const f=items[index]
  if(!f)return
  viewing={items,index,back}
  const src=esc(mediaUrl(f.url)),tag=f.kind==='audio'?'audio':'video'
  const view=f.kind==='image'?'<img class="large" src="'+src+'">':'<'+tag+' controls autoplay class="playback" src="'+src+'"></'+tag+'>'
  box('Вложение '+(index+1)+' из '+items.length,view+'<div class="pager8" id="browseFiles">'+(items.length>1?act('flip','← Назад','','-1','smallAction'):'')+(back?act('backGallery','К галерее','','','smallAction'):'')+(items.length>1?act('flip','Далее →','','1','smallAction'):'')+'</div>')
  if(f.kind==='image'){
    zoom83($('#form .large'))
    $('#browseFiles').insertAdjacentHTML('beforebegin','<div class="photoActions34"><button type="button" class="smallAction" id="download34">Скачать</button><button type="button" class="smallAction" id="copy34">Копировать фото</button></div>')
    $('#download34').onclick=()=>photoAction34(f,false)
    $('#copy34').onclick=()=>photoAction34(f,true)
  }
}
function flip(direction){
  const {items,index,back}=viewing
  browseFiles(items,(index+direction+items.length)%items.length,back)
}
document.addEventListener('keydown',e=>{
  if(modal.open && $('#browseFiles') && ['ArrowLeft','ArrowRight'].includes(e.key) && !e.target.matches('video,audio')){
    e.preventDefault();flip(e.key==='ArrowLeft'?-1:1)
  }
})
modal.addEventListener('close',()=>{
  if(modal.open)return
  galleryPage=null;viewing=null
  modal.querySelector('.playback')?.pause()
})

function pagination8(page,pages,type){
  if(pages<2)return ''
  const buttons=[0,page-1,page,page+1,pages-1].filter(n=>n>=0&&n<pages)
  let previous=-1
  const range=[...new Set(buttons)].map(i=>{
    const gap=i>previous+1?' … ':''
    previous=i
    return gap+act(type,String(i+1),'',String(i),i===page?'smallAction picked':'smallAction')
  }).join('')
  return '<div class="pager8">'+(page?act(type,'←','',String(page-1),'smallAction'):'')+range+(page<pages-1?act(type,'→','',String(page+1),'smallAction'):'')+'</div>'
}
function localPager(root,selector){
  const list=Array.from(root.querySelectorAll(selector))
  const pages=Math.ceil(list.length/8)
  const pager=document.createElement('div')
  root.append(pager)
  function show(page){
    list.forEach((el,i)=>el.hidden=Math.floor(i/8)!==page)
    pager.innerHTML=pagination8(page,pages,'localPage')
    pager.querySelectorAll('button').forEach(b=>b.onclick=()=>{show(+b.dataset.id);root.scrollIntoView({block:'nearest'})})
  }
  show(0)
}
function openRecords(table,page){
  box('Управление приложением','<div id="ownerHub">Получаем данные…</div>')
  panelTab='records'
  requestPanel('',{table,page})
}
function drawRecords(root,data){
  const {rows,table,page,pages,total}=data.records
  const names={members:'Участники',channels:'Каналы',messages:'Сообщения',media:'Вложения'}
  const labels={id:'ID',ch:'Канал',author:'Автор',text:'Текст',name:'Имя',role:'Роль',blocked:'Запрет голоса',type:'Тип',private:'Закрытый',users:'Участники',roles:'Роли',mime:'Формат',bytes:'Байты'}
  const action=(a,label,i)=>act(a,label,'',String(i),'smallAction')
  root.innerHTML='<div class="hubTabs">'+Object.entries(names).map(([k,label])=>act('records',label,'',k,k===table?'isActive':'')).join('')+'</div><small>Записей · '+total+'　Страница '+(page+1)+' из '+pages+'</small><div class="db">'+
    (rows.map((r,i)=>{
      const tools=table==='members'?action('dbProfile','Профиль и роль',i)+(r.id!==me?action('dbRemove','Удалить',i):''):
        table==='channels'?action('dbRename','Переименовать',i)+action('dbDrop','Удалить',i):
        table==='messages'?action('dbEdit','Править',i)+action('dbDelete','Удалить',i):action('dbView','Просмотр',i)+action('dbDelete','Удалить',i)
      return '<dl>'+Object.entries(r).map(([key,v])=>'<dt>'+esc(labels[key]||key)+'</dt><dd>'+esc(key==='author'?person(v)?.name||v:key==='ch'?channel(v)?.name||v:Array.isArray(v)?v.join(', '):typeof v==='boolean'?(v?'Да':'Нет'):v)+'</dd>').join('')+'<div class="dbTools">'+tools+'</div></dl>'
    }).join('')||'Пока пусто')+'</div>'+pagination8(page,pages,'page')
}
function manageRecord(a,i){
  const {rows,table,page}=panelData.records,r=rows[i]
  if(!r)return
  if(a==='dbProfile')member(r.id)
  if(a==='dbRemove')removeAccount(r.id)
  if(a==='dbRename'||a==='dbDrop')channelAction(a==='dbRename'?'renameRoom':'removeRoom',r.id)
  if(a==='dbEdit')editPost({body:r.text,id:r.id,image:r.image,page},r.ch,true)
  if(a==='dbView')browseFiles([{url:'/api/img/'+r.id,kind:r.mime.split('/')[0]}],0)
  if(a==='dbDelete')box('Подтвердить удаление', '<p>'+(table==='media'?'Файл исчезнет из всех сообщений.':'Сообщение исчезнет из чата.')+' Отменить удаление нельзя.</p><small>'+esc(r.id)+'</small>',()=>{
    if(table==='media')requestPanel('removeMedia',{id:r.id,table,page})
    else send({type:'delete',ch:r.ch,id:r.id})
    openRecords(table,page)
  },'Удалить')
}
function recoveryDialog(){
  box('Резервный код','<p>Сохрани код в надёжном месте. Новый код заменит предыдущий. Он позволит задать новый пароль без почты.</p>'+field('Текущий пароль','password','','type=password required autocomplete=current-password'),async data=>{
    const {code}=await request('recovery',data)
    box('Сохрани резервный код','<p>Код показывается один раз. Никому не передавай его.</p>'+field('Одноразовый код','code',code,'readonly')+act('copyCode','Скопировать',''))
    return false
  },'Создать код')
}
function resetDialog(){
  box('Восстановление входа',field('Логин','login','','required autocomplete=username')+field('Резервный код','recovery','','required autocomplete=off')+
    field('Новый пароль','password','','type=password autocomplete=new-password minlength=10 maxlength=128 required')+field('Повтори пароль','confirmation','','type=password minlength=10 maxlength=128 required')+
    '<small>Старые сеансы будут завершены. Использованный код станет недействительным.</small><p id="recoveryFault"></p>',async d=>{
      try{
        if(d.password!==d.confirmation)throw Error('Пароли не совпадают')
        await request('auth',d)
        location.reload()
      }catch(err){$('#recoveryFault').textContent=err.message;return false}
    },'Сменить пароль и войти')
}
function windowsSettings(page){
  if(!nativeClient)return
  page.insertAdjacentHTML('beforeend','<label class="toggle">Запускать при входе в Windows<input type="checkbox" disabled id="winStart"></label>'+act('shortcut','Создать ярлык на рабочем столе','monitor')+'<small id="winResult"></small>')
  const option=$('#winStart'),note=$('#winResult')
  async function apply(action){
    option.disabled=true
    try{
      const status=await invoke('windows_integration',{action})
      if(action==='desktop')note.textContent='Ярлык создан'
      else option.checked=!!status
    }catch(e){if(action!=='status')note.textContent=String(e);if(action==='enable'||action==='disable')option.checked=action==='disable'}
    finally{option.disabled=false}
  }
  option.onchange=()=>apply(option.checked?'enable':'disable')
  page.querySelector('[data-do=shortcut]').onclick=()=>apply('desktop')
  apply('status')
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-do]')
  if(!b)return
  const {do:a,id}=b.dataset
  if(a==='editPost'){
    const m=(contextPage?.items||historyMap[current])?.find(x=>x.id===+id)||pinList().find(x=>x.id===+id)
    if(m?.by===me)editPost(m,current)
  }
  if(a==='preview34')browseFiles(uploadList,+id)
  if(a==='removeFile'&&!uploading){if(uploadList[+id]?.file)URL.revokeObjectURL(uploadList[+id].url);uploadList.splice(+id,1);draft()}
  if(a==='gallery8')openGallery()
  if(a==='galleryPage')openGallery(+id)
  if(a==='openMedia')browseFiles(galleryItems(),+id,true)
  if(a==='backGallery')showGallery()
  if(a==='flip')flip(+id)
  if(a==='progress8')progressDialog()
  if(a==='recovery8')recoveryDialog()
  if(a==='reset8')resetDialog()
  if(a==='copyCode'){
    try{await navigator.clipboard.writeText($('#form [name=code]').value);b.textContent='Скопировано'}catch{$('#form [name=code]').select()}
  }
  if(a.startsWith('db')&&panelOpen())manageRecord(a,+id)
  if(a==='billing' && panelOpen()){ $('#billResult').textContent='Запрашиваем Cloudflare…';send({type:'billing'}) }
})

