// Personalisation and room controls shared by the browser and the portable client.
let studioEnabled=false, activeNotice=null, pendingWatch='', clickTimer, clickUser
const states={
  online:['В сети','●','#38d5a4'], away:['Отошёл','☾','#ffc468'],
  dnd:['Не беспокоить','−','#ff627a'], invisible:['Не в сети','○','#a7a5bc']
}
const presenceName=u=>states[u.presence||'online'][0]
function listenBadge(u){
  if(!u.voice || u.deaf)return ''
  const label={loading:'Подключается к звуку · пока не слышит',partial:'Получает звук только от части участников',failed:'Нет входящего звука · восстанавливает связь'}[u.listening]
  if(!label)return ''
  return '<i role="img" class="listenBadge '+u.listening+'" aria-label="'+label+'" title="'+label+'">'+(u.listening==='loading'?'':'!')+'</i>'
}
const styleFor=(u,k)=>u.styles?.[k]||{icon:states[k][1],color:states[k][2]}
function presenceDot(u){
  const k=u.online?(u.presence||'online'):'invisible'
  const {color,icon}=styleFor(u,k)
  return '<b class="dot presence" title="'+states[k][0]+'" style="color:'+esc(color)+'">'+esc(icon)+'</b>'
}
function settingsHead(){
  if(!studioEnabled)return ''
  return '<section class="presencePicker"><b>Мой статус</b>'+Object.entries(states).map(([k,[name]])=>{
    const {color,icon}=styleFor(my(),k)
    return '<button type="button" class="'+((my().presence||'online')===k?'chosen':'')+'" data-status="'+k+'"><i style="color:'+esc(color)+'">'+esc(icon)+'</i>'+name+'</button>'
  }).join('')+'<small>«Не беспокоить» отключает уведомления чата. В голосовом канале тебя всегда видно.</small></section>'
}
function profileStyles(data){
  return Object.fromEntries(Object.keys(states).map(k=>[k,{icon:data['icon_'+k],color:data['color_'+k]}]))
}
const fontNames={default:'Стандартный',russo:'Russo One',lobster:'Lobster',pixel:'Press Start 2P',stieglitz:'Stieglitz SP',luna:'LunaObscura',uniku:'Uniku'}
const fontKey=k=>Object.hasOwn(fontNames,k)?k:'default'
function nickStyle(u,area=3){
  const adjust=c=>appearance.legible(c,appearance.background(area),3.8)
  const first=adjust(/^#[0-9a-f]{6}$/i.test(u.color)?u.color:'#bc95ff')
  const g=u.gradient
  const angle=[90,135,180].includes(g?.angle)?g.angle:90
  return 'color:'+first+(g && /^#[0-9a-f]{6}$/i.test(g.end)?';--nickFill:linear-gradient('+angle+'deg,'+first+','+adjust(g.end)+');-webkit-text-fill-color:transparent':'')
}
function nickAttributes(u,area=2){
  return 'data-font="'+fontKey(u.nickFont)+'" data-ink="'+esc(u.color||'#bc95ff')+'" data-end="'+esc(u.gradient?.end||'')+'" data-angle="'+esc(u.gradient?.angle||90)+'" style="'+nickStyle(u,area)+'"'
}
function profileGradient(d){
  return d.useGradient?{end:d.colorEnd,angle:Number(d.angle)}:null
}
function profilePreview(u){
  const form=$('#form'), banner=form.querySelector('.banner')
  form.classList.add('editor')
  banner.insertAdjacentHTML('afterend','<div class="identity"><b></b><small></small></div>')
  if(studioEnabled){
    form.elements.color.parentElement.insertAdjacentHTML('afterend','<label class="toggle">Градиент ника<input type="checkbox" name="useGradient" '+(u.gradient?'checked':'')+'></label><div class="gradientControls">'+field('Второй цвет','colorEnd',u.gradient?.end||'#ff72d6','type=color')+sel('Направление','angle',[{id:'90',name:'Слева направо'},{id:'135',name:'По диагонали'},{id:'180',name:'Сверху вниз'}],String(u.gradient?.angle||90))+'</div>')
    $('#nickHelp').insertAdjacentHTML('afterend','<details class="fonts"><summary>Шрифт ника · <span id="fontLabel"></span></summary><div class="fontGrid">'+
      Object.entries(fontNames).map(([k,label])=>'<label><input type="radio" name="nickFont" value="'+k+'" '+(fontKey(u.nickFont)===k?'checked':'')+'><small>'+label+'</small><b data-font="'+k+'"></b></label>').join('')+'</div></details>')
  }
  function preview(){
    const name=form.elements.nickname.value.trim()||u.name
    const key=fontKey(form.elements.nickFont?.value)
    $('.identity b').dataset.font=key
    if($('#fontLabel'))$('#fontLabel').textContent=fontNames[key]
    const gradient=profileGradient(Object.fromEntries(new FormData(form)))
    if($('.gradientControls'))$('.gradientControls').hidden=!gradient
    const style=nickStyle({color:form.elements.color.value,gradient})
    form.querySelectorAll('.fontGrid b').forEach(el=>{el.textContent=name;el.style.cssText=style})
    $('.identity b').textContent=name
    $('.identity b').style.cssText=style
    $('.identity small').textContent=form.elements.status.value
  }
  preview()
  form.addEventListener('input',preview)
  for(const key of ['avatar','banner']){
    const file=form.elements[key], clear=key==='avatar'?'clearAvatar':'clearBanner'
    const target=key==='avatar'?banner.querySelector('.avatar'):banner
    file.parentElement.insertAdjacentHTML('afterend','<label class="toggle">Убрать '+(key==='avatar'?'аватар':'баннер')+'<input type="checkbox" name="'+clear+'"></label>')
    const original=target.querySelector(':scope > img')?.src
    let url
    function render(){
      const src=form.elements[clear].checked?'':url||original
      target.querySelector(':scope > img')?.remove()
      if(key==='avatar')target.textContent=src?'':Array.from(form.elements.nickname.value||u.name)[0]
      if(src){
        const img=new Image()
        img.src=src
        target.prepend(img)
      }
    }
    file.onchange=()=>{
      if(url)URL.revokeObjectURL(url)
      url=file.files[0]?URL.createObjectURL(file.files[0]):''
      form.elements[clear].checked=false
      render()
    }
    form.elements[clear].onchange=()=>{
      if(form.elements[clear].checked){file.value='';if(url)URL.revokeObjectURL(url);url=''}
      render()
    }
    modal.addEventListener('close',()=>{if(url)URL.revokeObjectURL(url)},{once:true})
  }
  if(studioEnabled)form.querySelector('.primary').insertAdjacentHTML('beforebegin','<details class="styles"><summary>Значки и цвета статусов</summary>'+
    Object.entries(states).map(([k,[name]])=>{
      const style=styleFor(u,k)
      return '<div class="styleRow"><span>'+name+'</span>'+sel('Значок','icon_'+k,['●','◆','★','☾','♥','✦','−','○'].map(id=>({id,name:id})),style.icon)+field('Цвет','color_'+k,style.color,'type=color')+'</div>'
    }).join('')+'</details>')
}
function settingsLayout(){
  const form=$('#form')
  form.classList.add('preferences')
  const groups=['Основные','Голос','Трансляции','Оформление']
  const nav=document.createElement('div')
  nav.className='hubTabs'
  nav.innerHTML=groups.map((label,i)=>'<button type="button">'+label+'</button>').join('')
  form.querySelector('h2').after(nav)
  const pages=groups.map(()=>document.createElement('section'))
  for(const el of [...form.children]){
    if(el===nav||el.tagName==='H2')continue
    pages[el.matches('[data-do=input],.toggle,p')?1:0].append(el)
  }
  form.append(...pages)
  appearance.mount(pages[3])
  const option=(key,name)=>'<label class="toggle">'+name+'<input type="checkbox" data-flag="'+key+'" '+(voice.flag(key)?'checked':'')+'></label>'
  pages[1].insertAdjacentHTML('beforeend',option('echo','Подавление эха')+option('autoGain','Автоусиление микрофона')+
    option('feedback','Звук переключения микрофона и наушников')+
    '<details class="soundTest"><summary>Прослушать сигналы</summary><div>'+
    [['mute','Микрофон'],['deaf','Наушники']].map(([key,title])=>'<b>'+title+'</b><button type="button" class="smallAction" data-sound="'+key+'-off">Выкл.</button><button type="button" class="smallAction" data-sound="'+key+'-on">Вкл.</button>').join('')+
    '</div></details>'+option('highlight','Подсвечивать все аватары говорящего')+
    '<small>Без общей подсветки рамка останется в голосовом канале и профиле. Обработка звука зависит от устройства.</small>')
  const choices=(label,key,list,fallback,suffix)=>sel(label,key,list.map(v=>({id:String(v),name:v+suffix})),localStorage.getItem(key)||fallback)
  pages[2].innerHTML='<h3>Демонстрация экрана</h3>'+choices('Разрешение до','streamHeight',[480,720,1080],'720','p')+
    choices('Частота до','streamFPS',[30,60],'60',' кадров/с')+option('shareAudio','Запрашивать звук при показе')+
    '<small>Изменения вступят в силу со следующего эфира. При выборе источника разреши передачу звука, если она доступна. Чем выше качество, тем больше расход трафика.</small>'
  function select(index){
    pages.forEach((p,i)=>{p.hidden=i!==index;nav.children[i].classList.toggle('isActive',i===index)})
  }
  Array.from(nav.children).forEach((b,i)=>b.onclick=()=>select(i))
  // Keep the existing microphone shortcut available on the first screen as well.
  pages[0].querySelector('[data-do=profile]')?.insertAdjacentHTML('afterend',act('input','Микрофон и проверка звука','mic'))
  select(0)
  pages[1].querySelectorAll('[data-sound]').forEach(button=>button.onclick=()=>{
    const [device,value]=button.dataset.sound.split('-')
    voice.wake()
    voice.controlTone(device,value==='off')
  })
  form.addEventListener('change',({target:t})=>{
    if(t.dataset.flag){
      localStorage.setItem('voice-'+t.dataset.flag,String(t.checked))
      if(['echo','autoGain'].includes(t.dataset.flag))voice.applyProcessing()
    }
    if(['streamFPS','streamHeight'].includes(t.name))localStorage.setItem(t.name,t.value)
  })
}
function accessDialog(id){
  const c=channel(id)
  if(!c||!admin())return
  if(!studioEnabled)return toast('Обнови сервер для настройки доступа')
  const list=(key,items,ids)=>items.map(x=>'<label class="toggle">'+esc(x.name)+'<input type="checkbox" name="'+key+'" value="'+x.id+'" '+(ids.includes(x.id)?'checked':'')+'></label>').join('')
  box('Доступ к #'+c.name,'<label class="toggle">Закрытый канал<input type="checkbox" name="private" '+(c.private||c.role?'checked':'')+'></label>'+
    '<small>Владелец и модераторы всегда видят канал. Остальным достаточно подходящей роли или личного доступа.</small><section id="acl"><h3>Роли</h3>'+
    list('roles',roles.filter(r=>!r.mod&&r.id!=='owner'),c.private?c.roles:[c.role])+'<h3>Участники</h3>'+list('users',members.filter(m=>!admin(m)),c.users||[])+'</section>',()=>{
      const f=new FormData($('#form'))
      send({type:'editChannel',action:'access',id,private:f.has('private'),users:f.getAll('users'),roles:f.getAll('roles')})
    })
  const toggle=$('#form [name=private]')
  toggle.onchange=()=>$('#acl').hidden=!toggle.checked
  toggle.onchange()
}
function trafficPanel(root,t){
  const used=t.bytes/1e9
  root.insertAdjacentHTML('beforeend','<h3>Голос и эфиры · '+esc(t.month)+' UTC</h3><div class="infoRow"><strong>'+used.toFixed(3)+' из '+t.gb+' ГБ</strong><span>'+Math.round(used/t.gb*100)+'%</span></div><progress max="'+t.gb+'" value="'+used+'"></progress><small>Оценка по принятым аудио и видео с обновлённых клиентов. Без истории до обновления, служебных пакетов и отдельного учёта TURN. Сверяй с Cloudflare.</small><div class="infoRow">'+field('Ориентир в ГБ','limitGB',t.gb,'type="number" min="1" max="100000"')+act('budget','Сохранить','','','smallAction')+'</div>')
}
function extraPanel(root,d){
  if(panelTab==='notice'){
    root.innerHTML='<h3>Объявление для всех</h3><small>Появится над чатом у всех, в том числе у тех, кто подключится позже.</small><textarea id="broadcastText" rows="4" maxlength="400" placeholder="Например, скоро обновление">'+esc(activeNotice?.body||'')+'</textarea>'+
      '<div class="noticePalette">'+field('Цвет текста','ink',activeNotice?.ink||'#ffffff','type=color')+field('Цвет фона','background',activeNotice?.background||'#512789','type=color')+'</div>'+
      '<div id="noticeSample"></div><small id="contrast" role="status"></small><div class="infoRow">'+act('announce','Опубликовать','','','smallAction')+(activeNotice?act('withdraw','Снять объявление','','','red'):'')+'</div>'
    const preview=()=>{
      const {ink,background}=noticeColors()
      const sample=$('#noticeSample')
      sample.style.color=ink
      sample.style.background=background
      sample.textContent=$('#broadcastText').value.trim()||'Так будет выглядеть объявление'
      const luminance=hex=>hex.slice(1).match(/../g).reduce((sum,pair,i)=>{
        const c=parseInt(pair,16)/255
        return sum+[0.2126,0.7152,0.0722][i]*(c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4)
      },0)
      const ratio=(luminance(ink)+0.05)/(luminance(background)+0.05)
      $('#contrast').textContent=Math.max(ratio,1/ratio)<4.5?'Текст может быть трудно прочитать. Попробуй более контрастные цвета.':''
    }
    root.querySelectorAll('textarea,input').forEach(el=>el.oninput=preview)
    preview()
    return
  }
  const {rows,table,page,more}=d.records
  const names={members:'Участники',channels:'Каналы',messages:'Сообщения',media:'Вложения'}
  root.innerHTML='<div class="hubTabs">'+Object.entries(names).map(([k,label])=>act('records',label,'',k,k===table?'isActive':'')).join('')+'</div><small>Только чтение · без паролей и ключей · до 20 записей на страницу</small><div class="db">'+(rows.map(row=>'<dl>'+Object.entries(row).map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(Array.isArray(v)?v.join(', '):v)+'</dd>').join('')+'</dl>').join('')||'Пока пусто')+'</div><div class="infoRow">'+(page?act('page','Назад','',String(page-1),'smallAction'):'')+' Страница '+(page+1)+(more?act('page','Далее','',String(page+1),'smallAction'):'')+'</div>'
}
function noticeColors(){
  return {ink:$('.noticePalette [name=ink]').value,background:$('.noticePalette [name=background]').value}
}
function removeAccount(id){
  const u=person(id)
  if(!u||id===me||my().role!=='owner')return
  box('Удаление аккаунта','<p>Завершатся все сеансы. Профиль и логин будут удалены без возможности восстановления. Сообщения и вложения останутся в истории.</p>'+field('Для подтверждения введи ник «'+esc(u.name)+'»','confirmName','','required autocomplete=off'),d=>{
    if(d.confirmName!==u.name)throw Error('Ник не совпадает')
    requestPanel('remove',{to:id,name:u.name})
  },'Удалить навсегда')
}
function studioState(d){
  studioEnabled=!!d.studio
  activeNotice=d.notice
  let bar=$('#announcement')
  if(!bar){
    bar=document.createElement('div')
    bar.id='announcement'
    bar.setAttribute('role','status')
    $('main').prepend(bar)
  }
  bar.hidden=!d.notice||localStorage.getItem('noticeClosed:'+me)===d.notice.id
  bar.style.color=d.notice?.ink||'#ffffff'
  bar.style.backgroundColor=d.notice?.background||'#512789'
  bar.style.backgroundImage=d.notice?.background?'none':''
  bar.innerHTML=bar.hidden?'':'<b>Объявление</b><span>'+esc(d.notice.body)+'</span>'+btn('dismissAnnouncement','x','Закрыть')
  refreshViewers()
  if(pendingWatch && person(pendingWatch)?.voice===my()?.voice && my()?.voice){
    const who=pendingWatch
    pendingWatch=''
    if(person(who)?.live)setTimeout(()=>{if(person(who)?.live && person(who).voice===my().voice)voice.watch(who)},0)
  }
}
function confirmMove(id,enter){
  box('Перейти в другой канал?','<p>Из «'+esc(channel(my().voice)?.name)+'» в «'+esc(channel(id)?.name)+'».'+(voice.info.live?' Твой эфир завершится.':'')+'</p>',enter,'Перейти')
}
function memberClick(id){
  const u=person(id)
  if(!u)return toast('Аккаунт удалён')
  if(!u.live)return member(id)
  clearTimeout(clickTimer)
  if(clickUser!==id){
    clickUser=id
    clickTimer=setTimeout(()=>{clickUser='';if(person(id))member(id)},400)
    return
  }
  clickUser=''
  voice.wake()
  if(my().voice && u.voice===my().voice)return voice.watch(id)
  const row=Array.from(document.querySelectorAll('.chan[data-do=voice]')).find(el=>el.dataset.id===u.voice)
  if(!row)return toast('Сначала открой список голосовых каналов и войди в комнату стримера')
  pendingWatch=id
  row.click()
  if(modal.open)modal.addEventListener('close',()=>{if(!$('#form')?.dataset.joined)pendingWatch=''},{once:true})
}
function refreshViewers(){
  if($('#watchingNow') && modal.open)$('#watchingNow').innerHTML=viewerList(me)
  const node=$('#viewers')
  if(!node)return
  const names=(person(node.dataset.stream)?.viewers||[]).map(id=>person(id)?.name).filter(Boolean)
  node.textContent='Зрители · '+names.length+(names.length?' — '+names.join(', '):'')
  node.title=node.textContent
}
function streamTools(id){
  const stage=$('#stage'),video=$('#stage video')
  const volume=id===me?act('share','Завершить эфир','monitor-stop','','red'):'<label class="volume">Звук <input type="range" min="0" max="200" value="'+Math.round(voice.streamVolume*100)+'"><output>'+Math.round(voice.streamVolume*100)+'%</output></label>'
  stage.insertAdjacentHTML('beforeend','<div class="streamBar"><small id="viewers" data-stream="'+id+'"></small>'+volume+act('theater','Кино','','','smallAction')+(document.pictureInPictureEnabled?act('pip','В окне','','','smallAction'):'')+'</div>')
  refreshViewers()
  video.ondblclick=()=>document.fullscreenElement?document.exitFullscreen():video.requestFullscreen().catch(()=>toast('Полный экран недоступен'))
  const slider=stage.querySelector('input')
  if(slider)slider.oninput=()=>{voice.setStreamVolume(Number(slider.value)/100);slider.nextElementSibling.textContent=slider.value+'%'}
}
document.addEventListener('click',async e=>{
  const status=e.target.closest('[data-status]')
  if(status){
    send({type:'presence',value:status.dataset.status})
    status.parentNode.querySelectorAll('button').forEach(b=>b.classList.toggle('chosen',b===status))
    return
  }
  const b=e.target.closest('[data-do]')
  if(!b)return
  const {do:action,id}=b.dataset
  if(action==='access'){b.closest('.channelMenu')?.hidePopover();accessDialog(id)}
  if(action==='audience') audience(id)
  if(action==='theater')$('#stage').classList.toggle('theater')
  if(action==='pip')try{await (document.pictureInPictureElement?document.exitPictureInPicture():$('#stage video').requestPictureInPicture())}catch{toast('Режим «картинка в картинке» недоступен')}
  if(action==='dismissAnnouncement' && activeNotice){localStorage.setItem('noticeClosed:'+me,activeNotice.id);$('#announcement').hidden=true}
  if(!panelOpen())return
  if(action==='budget')requestPanel('limit',{gb:Number($('#form [name=limitGB]').value)})
  if(action==='records')requestPanel('',{table:id,page:0})
  if(action==='page')requestPanel('',{table:panelData.records.table,page:Number(id)})
  if(action==='removeAccount')removeAccount(id)
  if(action==='announce'||action==='withdraw'){
    const body=action==='announce'?$('#broadcastText').value.trim():''
    if(action==='announce'&&!body)return toast('Напиши текст объявления')
    requestPanel('notice',{body,...noticeColors()})
  }
})
let pasteEpoch=0
document.addEventListener('paste',async e=>{
  if(!connected || modal.open || (e.target!==msg && e.target.closest('input,textarea,[contenteditable]')))return
  const file=Array.from(e.clipboardData?.files||[]).find(f=>/^(audio|video|image)\//.test(f.type))
  if(!file)return
  e.preventDefault()
  const dest=current, epoch=++pasteEpoch
  try{
    toast('Загружаем вложение…')
    const src=await upload(file,true)
    if(current!==dest||epoch!==pasteEpoch)return
    draftKind=file.type.split('/')[0]
    image=src
    draft()
    msg.focus()
    toast('Вложение добавлено')
  }catch(err){toast(err.message)}
})
let pinHeld=false,frame=0
function holdPin(){pinHeld=true}
function releasePin(){pinHeld=false;updateNearest()}
function updateNearest(){
  if(frame)return
  frame=requestAnimationFrame(()=>{
    frame=0
    const list=pinList()
    if(pinHeld||contextPage||query||pins||!list.length)return
    const top=log.getBoundingClientRect().top
    const first=Array.from(log.querySelectorAll('article')).find(el=>el.getBoundingClientRect().bottom>top)
    if(!first)return
    const id=Number(first.id.slice(1))
    const nearest=log.scrollHeight<=log.clientHeight+1 ? list[0] : (list.find(p=>p.id<=id)||list.at(-1))
    if(nearest.id!==pinCursor.get(current)){pinCursor.set(current,nearest.id);drawPins()}
  })
}
log.addEventListener('scroll',updateNearest)
for(const name of ['wheel','touchstart','pointerdown','keydown'])log.addEventListener(name,releasePin)
new ResizeObserver(updateNearest).observe($('#chat'))
const jumpLatest=document.createElement('button')
jumpLatest.type='button'
jumpLatest.id='jumpLatest'
jumpLatest.hidden=true
jumpLatest.title='К последним сообщениям'
jumpLatest.setAttribute('aria-label',jumpLatest.title)
jumpLatest.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v16m-7-7 7 7 7-7"/></svg>'
$('#write').prepend(jumpLatest)
function refreshJump(){
  jumpLatest.hidden=!contextPage && !requestedPin && log.scrollHeight-log.scrollTop-log.clientHeight<45
}
jumpLatest.onclick=()=>{
  const filtered=contextPage||pins||query||requestedPin
  contextPage=null
  requestedPin=null
  pins=false
  query=''
  if(filtered){topbar();drawChat(true)}
  log.scrollTop=log.scrollHeight
  releasePin()
  refreshJump()
}
log.addEventListener('scroll',refreshJump,{passive:true})
const jumpObserver=new ResizeObserver(refreshJump)
jumpObserver.observe(log)
jumpObserver.observe($('#chat'))
let draftKind='image'
const mediaUrl=path=>nativeClient?desktop.image(path):path
function mediaPreview(path,kind){
  if(kind==='audio'||kind==='video')return '<span class="clip">'+I(kind==='audio'?'volume-2':'monitor')+(kind==='audio'?'Аудио':'Видео')+' · Открыть</span>'
  return '<img src="'+esc(mediaUrl(path))+'" alt="Вложение">'
}
function showAttachment(m){
  if(!m?.image)return
  const src=esc(mediaUrl(m.image))
  const kind=m.mediaKind
  if(kind!=='video' && kind!=='audio')return box('Изображение','<img class="large" src="'+src+'">')
  box(kind==='video'?'Видео':'Аудио','<'+kind+' class="playback" src="'+src+'" controls autoplay playsinline></'+kind+'>')
  const player=$('.playback')
  modal.addEventListener('close',()=>{player.pause();player.removeAttribute('src');player.load()},{once:true})
}
function viewerList(id){
  const watchers=(person(id)?.viewers||[]).map(person).filter(Boolean)
  return watchers.map(u=>'<div class="userRow">'+avatar(u,32,true)+esc(u.name)+'</div>').join('')||'<p>Сейчас никто не смотрит</p>'
}
function audience(id){
  box('Зрители эфира','<div id="watchingNow">'+viewerList(id)+'</div>'+act('watch','Открыть свой эфир','monitor',id))
}

