// Client additions for 0.8.34
const feature83='0.8.34'
const choice83=(label,key,pairs,selected)=>sel(label,key,pairs.map(([id,name])=>({id:String(id),name})),String(selected))
const pref83=(k,d='')=>localStorage.getItem('ytj83-'+k)??d
const save83=(k,v)=>localStorage.setItem('ytj83-'+k,v)
function notifyRoom(id){
  const key='notice-'+me+'-'+id
  box('Уведомления · '+channel(id).name,choice83('Когда уведомлять','mode',[['all','Все сообщения'],['tags','Только упоминания'],['none','Ничего']],pref83(key,'all'))+'<small>Общие выключатели уведомлений имеют приоритет.</small>',({mode})=>{save83(key,mode);drawNav();topbar()})
}
function roomNotice(id){return pref83('notice-'+me+'-'+id,'all')}
const permissionLabels={"invite":"Создавать приглашения","deleteMessages":"Удалять чужие сообщения","unpin":"Снимать чужие закрепы","move":"Перемещать между комнатами","disconnect":"Отключать от звонка","block":"Запрещать и возвращать доступ к голосу","create":"Создавать постоянные каналы","rename":"Переименовывать каналы","reorder":"Менять порядок каналов","access":"Менять доступ, пароль и лимит","view":"Видеть закрытые постоянные каналы","remove":"Удалять каналы с перепиской"}
function permissionsDialog(scope,id){
  const personal=scope==='user'
  const target=personal?person(id):roles.find(r=>r.id===id)
  if(!granular||my().role!=='owner'||!target||id===me||id==='owner')return
  const base=personal?role(target):target
  const titles={invite:'Чат и приглашения',move:'Голос',create:'Постоянные каналы'}
  const fields=Object.entries(permissionLabels).map(([key,title])=>{
    const inherited=personal?(base.permissions?.[key]??!!base.mod):!!base.mod
    return (titles[key]?'<h3>'+titles[key]+'</h3>':'')+choice83(title,key,
      [['inherit',(personal?'По роли':'Базовое')+' · '+(inherited?'да':'нет')],['true','Разрешить'],['false','Запретить']],target.permissions?.[key]??'inherit')
  }).join('')
  const description=personal?'Роль «'+esc(base.name)+'». Личные настройки важнее роли и сохраняются при её смене.':'Изменения затронут всех с этой ролью, кроме действий с личной настройкой. Базовые права соответствуют типу роли.'
  box('Права · '+target.name,'<div id="rightsEditor"><small>'+description+'</small>'+fields+
    '<small>Чужие временные каналы остаются под управлением создателя и владельца. Защита модераторов от отключения сохраняется.</small>'+
    '<button type="button" class="row" id="resetRights">'+(personal?'Вернуть все права по роли':'Вернуть базовые права')+'</button></div>',values=>{
      const permissions={}
      for(const key of Object.keys(permissionLabels))if(values[key]!=='inherit')permissions[key]=values[key]==='true'
      send({type:'permissions',scope,to:id,permissions})
      return false
    },'Сохранить права')
  $('#rightsEditor').dataset.target=scope+':'+id
  $('#resetRights').onclick=()=>document.querySelectorAll('#rightsEditor select').forEach(el=>{el.value='inherit'})
}
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-do=userRights],[data-do=roleRights],[data-do=voiceDisconnect]')
  if(!button)return
  e.stopImmediatePropagation();e.preventDefault()
  const {do:action,id}=button.dataset
  if(action==='voiceDisconnect'){send({type:'move',to:id,voice:''});modal.close()}
  else permissionsDialog(action==='userRights'?'user':'role',id)
},true)
function canManage83(c,key='access'){return c&&c.id!=='afk'&&(my().role==='owner'||(c.until?c.creator===me:canDo(key)))}
function roomEditor(kind,c){
  const checks=(key,items,ids)=>items.map(x=>'<label class="toggle">'+esc(x.name)+'<input type="checkbox" name="'+key+'" value="'+x.id+'" '+(ids.includes(x.id)?'checked':'')+'></label>').join('')
  const hrs=[['1','1 час'],['6','6 часов'],['24','Сутки'],['168','Неделя']]
  if(canDo('create'))hrs.unshift(['0','Постоянный'])
  box(c?'Доступ · '+c.name:kind==='voice'?'Голосовая комната':'Текстовый канал',
    (c?'':field('Название','name','','required maxlength=28')+choice83('Срок жизни','hours',hrs,canDo('create')?0:6))+
    '<small>'+(c?.until?'Истекает '+new Date(c.until).toLocaleString('ru')+'. ':'')+'После истечения срока канал и переписка удалятся. Владелец всегда имеет доступ.</small>'+
    (kind==='voice'?field('Лимит участников · 0 без ограничения','limit',String(c?.limit||0),'type=number min=0 max=100')+field(c?.password?'Новый пароль · оставь пустым, чтобы сохранить':'Пароль · необязательно','password','','type=password minlength=4 maxlength=64 autocomplete=new-password')+(c?.password?'<label class="toggle">Убрать пароль<input type="checkbox" name="clearPass"></label>':''):'')+
    '<label class="toggle">Только выбранные роли и люди<input type="checkbox" name="restrict" '+(c?.private||c?.role?'checked':'')+'></label><div id="allow83"><h3>Роли</h3>'+
    checks('roles',roles.filter(r=>r.id!=='owner'),c?.roles||[c?.role])+'<h3>Участники</h3>'+field('Найти по нику','filter')+'<section>'+checks('users',members.filter(u=>u.role!=='owner'),c?.users||[])+'</section></div>',d=>{
      const f=new FormData($('#form'))
      send({type:'room83',kind,id:c?.id,hours:d.hours,name:d.name,password:d.password,clearPass:!!d.clearPass,limit:d.limit,restrict:!!d.restrict,roles:f.getAll('roles'),users:f.getAll('users')})
    },c?'Сохранить':'Создать')
  const toggle=$('#form [name=restrict]')
  toggle.onchange=()=>$('#allow83').hidden=!toggle.checked
  toggle.onchange()
  $('#form [name=filter]').oninput=e=>{for(const l of document.querySelectorAll('#allow83 section label'))l.hidden=!l.textContent.toLowerCase().includes(e.target.value.toLowerCase())}
}
function rich83(text){
  const rx=/\x60([^\x60\n]+)\x60|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"\x60]+)|\*\*([^*\n]+)\*\*|~~([^~\n]+)~~|\|\|([^|\n]+)\|\||\*([^*\n]+)\*/gi
  let html='',n=0
  for(const a of text.matchAll(rx)){
    html+=esc(text.slice(n,a.index));n=a.index+a[0].length
    if(a[3]||a[4]){
      const raw=a[3]||a[4].replace(/[,.!?;:]+$/,'')
      try{
        const u=new URL(raw)
        if(u.username||u.password||!['https:','http:'].includes(u.protocol))throw Error()
        html+='<a rel="noopener noreferrer" target="_blank" title="'+esc(u.href)+'" href="'+esc(u.href)+'">'+esc(a[2]||raw)+'</a>'+esc(a[4]?.slice(raw.length)||'')
      }catch{html+=esc(a[0])}
    }else{
      const k=a[1]?'code':a[5]?'strong':a[6]?'s':a[7]?'button':'em'
      html+='<'+k+(a[7]?' type="button" class="spoiler83" aria-label="Показать спойлер"':'')+'>'+esc(a[1]||a[5]||a[6]||a[7]||a[8])+'</'+k+'>'
    }
  }
  return html+esc(text.slice(n))
}
function details83(m){
  if(m.gif)return '<a href="'+esc(m.gif)+'" target="_blank" rel="noreferrer"><img loading="lazy" class="gif83" src="'+esc(m.gif)+'" alt="GIF · KLIPY"></a>'
  if(m.poll){
    const votes=Object.values(m.poll.votes)
    return '<div class="poll83">'+m.poll.options.map((o,i)=>{
      const count=votes.filter(n=>n===i).length
      return '<button data-do="vote83" data-id="'+m.id+'" data-index="'+i+'" style="--pct:'+100*count/(votes.length||1)+'%">'+(m.poll.votes[me]===i?'✓ ':'')+esc(o)+'<b>'+count+'</b></button>'
    }).join('')+'<small>Голосов · '+votes.length+' · повторный клик снимает голос</small></div>'
  }
  const link=m.body.match(/https?:\/\/[^\s<>"\x60)]+/i)
  if(!link||link[0].includes('||')||m.body.includes('||'))return ''
  try{
    const url=new URL(link[0])
    if(url.username||url.password)return ''
    let path=url.pathname
    try{path=decodeURIComponent(path)}catch{}
    return '<a class="preview83" href="'+esc(url.href)+'" target="_blank" rel="noreferrer"><b>'+esc(url.hostname)+'</b><small>'+esc(path.slice(0,120))+'</small></a>'
  }catch{return ''}
}
function poll83(){
  box('Новый опрос',field('Вопрос','q','','required maxlength=250')+'<label>Варианты ответа · каждый с новой строки<textarea rows="6" required name="opts" maxlength="910"></textarea></label><small>От 2 до 10 вариантов. Голосование открытое.</small>',({q,opts})=>{
    const options=[...new Set(opts.split('\n').map(x=>x.trim()).filter(Boolean))]
    if(!q.trim()||options.length<2||options.length>10||options.some(x=>x.length>90))throw Error('Нужны вопрос и 2–10 вариантов до 90 символов')
    send({type:'post',ch:current,body:q,options})
  },'Опубликовать')
}
let searching83=0,jumping83=0,unread83={},last83={}
function find83(){
  box('Поиск · #'+channel(current).name,field('Текст или ник','q','','autofocus maxlength=100')+sel('Автор','author',[{id:'',name:'Все участники'},...members],'')+'<div id="matches83"></div><div id="hits83"></div>',d=>{
    $('#hits83').textContent=''
    searchPage83(d)
    return false
  },'Найти')
  const f=$('#form [name=q]')
  f.oninput=()=>$('#matches83').innerHTML=f.value?members.filter(x=>x.name.toLowerCase().includes(f.value.toLowerCase())).map(x=>act('look83',x.name,'users',x.id)).join(''):''
}
function searchPage83(d,before){
  send({type:'search83',ch:current,q:d.q,author:d.author,request:++searching83,before})
}
function jump83(id){
  modal.close();pins=false;query=''
  if($('#m'+id))return revealMessage(id)
  jumping83=Number(id)
  send({type:'jump83',ch:current,id:jumping83})
}
function read83(id){
  if(!me||!id)return
  const key='read-'+me+'-'+id
  const items=historyMap[id]||[]
  const last=Number(pref83(key,'0'))
  if(!unread83[id]&&last)unread83[id]=items.find(m=>m.id>last&&m.by!==me)?.id
  if(items.length&&document.visibilityState==='visible'&&!contextPage&&id===current){
    last83[id]=items.at(-1).id
    if(!last||log.scrollHeight-log.scrollTop-log.clientHeight<110)save83(key,Math.max(last,last83[id]))
  }
}
function receive83(d){
  if(d.type==='permissionsSaved'&&$('#rightsEditor')?.dataset.target===d.scope+':'+d.to){
    modal.close();toast('Права сохранены')
  }
  if(d.type==='trafficWarning'){
    const text=(d.official?'Cloudflare':'Оценка YTJ')+' · расход трафика достиг '+d.threshold+'% от '+d.gb+' ГБ'
    toast(text)
    if(document.hidden)notifySystem('Трафик',text,'')
  }
  if(d.ch===current&&['message','deleted'].includes(d.type)){
    const id=d.m?.id??d.id
    const list=contextPage?.items, i=list?.findIndex(x=>x.id===id)
    if(i>=0){if(d.m)list[i]=d.m;else list.splice(i,1)}
    const root=$('#reactionPeople83')
    if(modal.open&&root&&root.dataset.ch===current&&+root.dataset.id===id){
      if(!d.m)modal.close()
      else root.innerHTML=people83(d.m,root.dataset.key)
    }
  }
  if(d.type==='search83'&&d.request===searching83&&d.ch===current&&$('#hits83')){
    const root=$('#hits83')
    root.querySelector('.more83')?.remove()
    root.insertAdjacentHTML('beforeend',d.items.map(m=>act('jump', (person(m.author)?.name||'Удалён')+' · '+m.text,'search',m.id)).join(''))
    if(d.before){
      root.insertAdjacentHTML('beforeend','<button type="button" class="more83 row">Искать дальше</button>')
      root.querySelector('.more83').onclick=()=>searchPage83(Object.fromEntries(new FormData($('#form'))),d.before)
    }else if(!root.childElementCount)root.textContent='Ничего не найдено'
  }
  if(d.type==='jump83'&&d.id===jumping83&&channel(d.ch)&&d.ch===current){
    contextPage=d;jumping83=0;drawChat();revealMessage(d.id)
  }
  if(d.type==='gifs'&&$('#gifResults'))showGifs83(d)
  if(d.type==='billing'&&d.samples&&$('#billResult'))chart83($('#billResult'),Object.entries(d.samples),true)
}
function showGifs83(d){
  const items=d.items||[]
  const root=$('#gifResults')
  root.innerHTML=(d.offline?'<small>KLIPY не подключён. Можно отправить файл GIF или сохранить его в подборку на этом устройстве.</small>'+act('gifLocal','Добавить GIF','image'):'<small>Powered by KLIPY</small>')+'<section></section>'
  for(const src of d.offline?[...gifCache83]:items){
    const b=document.createElement('button');b.type='button'
    b.innerHTML='<img loading="lazy" src="'+esc(src)+'" alt="GIF">'
    b.onclick=async()=>{
      if(d.offline){const blob=gifFiles83.get(src);modal.close();return addFiles([new File([blob],'gif.gif',{type:'image/gif'})])}
      send({type:'post',ch:current,body:'GIF · KLIPY',gif:src});modal.close()
    }
    root.querySelector('section').append(b)
  }
}
const gifCache83=new Set(),gifFiles83=new Map()
function gifs83(){
  box('GIF',field('Поиск KLIPY','q','','maxlength=80')+'<div id="gifResults">Загрузка…</div>',({q})=>{send({type:'gifs',q});return false},'Найти')
  send({type:'gifs'})
}
function gifLocal83(){
  const f=document.createElement('input');f.type='file';f.accept='image/gif'
  f.onchange=()=>{const file=f.files[0];if(file?.type!=='image/gif'||file.size>12582912)return toast('Выбери GIF до 12 МБ')
    const src=URL.createObjectURL(file);gifFiles83.set(src,file);gifCache83.add(src);showGifs83({offline:true})}
  f.click()
}
function chart83(el,rows,official=false){
  el.parentElement.querySelector(official?'.official83':'.estimate83')?.remove()
  const values=rows.map(([,bytes])=>bytes),max=Math.max(...values,1)
  el.insertAdjacentHTML('afterend','<section class="'+(official?'official83':'estimate83')+'"><small>'+(official?'Cloudflare · накопительный итог по датам запросов':'Оценка · по дням')+'</small><div class="chart83">'+(rows.map(([date,v])=>'<div title="'+date+' · '+(v/1e9).toFixed(4)+' ГБ"><i style="height:'+Math.max(3,68*v/max)+'px"></i>'+date.slice(-2)+'</div>').join('')||'Нет данных')+'</div></section>')
}
function usage83(root,t){
  chart83(root.querySelector('progress'),(t.days||[]).map(d=>[d.date,d.bytes]))
  const pct=t.bytes/1e7/t.gb
  if(pct>=80)root.insertAdjacentHTML('afterbegin','<p class="warn83">Оценка трафика достигла '+Math.round(pct)+'% ориентира '+t.gb+' ГБ. Проверь счёт Cloudflare.</p>')
}

function people83(m,key){
  return Object.entries(m.react||{}).filter(([emoji,people])=>people.length&&(!key||key===emoji))
    .map(([emoji,ids])=>'<h3>'+esc(emoji)+' · '+ids.length+'</h3>'+ids.map(id=>act('look83',person(id)?.name||'Удалённый пользователь','users',id)).join('')).join('')||'<small>Реакций больше нет</small>'
}
document.addEventListener('contextmenu',e=>{
  const row=e.target.closest('#chat article')
  if(!row||e.target.closest('[data-do=member]'))return
  const m=(contextPage?.items||historyMap[current])?.find(x=>x.id===+row.id.slice(1))||pinList().find(x=>x.id===+row.id.slice(1))
  const key=e.target.closest('[data-do=reaction]')?.dataset.key
  const list=Object.entries(m?.react||{}).filter(([emoji,people])=>people.length&&(!key||key===emoji))
  if(!list.length)return
  e.preventDefault();e.stopImmediatePropagation()
  box('Реакции','<div id="reactionPeople83">'+people83(m,key)+'</div>'+(m.body?act('copyBody83','Скопировать текст','copy'):''))
  Object.assign($('#reactionPeople83').dataset,{id:m.id,key:key||'',ch:current})
  const copy=$('[data-do=copyBody83]')
  if(copy)copy.onclick=async()=>{await navigator.clipboard.writeText((contextPage?.items||historyMap[current])?.find(x=>x.id===m.id)?.body??m.body);modal.close()}
},true)
function more83(){
  box('Добавить в сообщение',act('poll83','Опрос','plus')+act('gifs83','GIF · KLIPY','image')+act('link83','Ссылка с текстом','plus')+'<h3>Форматирование</h3><div id="styles83"></div>')
  for(const [name,delim] of [['Жирный','**'],['Курсив','*'],['Зачёркнутый','~~'],['Спойлер','||'],['Код','`']]){
    const b=document.createElement('button');b.type='button';b.className='smallAction';b.textContent=name
    b.onclick=()=>{modal.close();const n=msg.selectionStart
      msg.setRangeText(delim+(msg.value.slice(n,msg.selectionEnd)||'текст')+delim,n,msg.selectionEnd,'select')
      msg.setSelectionRange(n+delim.length,msg.selectionEnd-delim.length);msg.focus();msg.oninput()}
    $('#styles83').append(b)
  }
}
function link83(){
  box('Добавить ссылку',field('Текст','label',msg.value.slice(msg.selectionStart,msg.selectionEnd),'required maxlength=120')+field('Адрес','url','https://','type=url required'),d=>{
    const url=new URL(d.url)
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||d.label.includes(']'))throw Error('Проверь ссылку')
    msg.setRangeText('['+d.label+']('+url.href.replaceAll(')','%29')+')',msg.selectionStart,msg.selectionEnd,'end')
    msg.oninput();setTimeout(()=>msg.focus())
  })
}
function handle83(a,id,b){
  switch(a){
    case 'extras83':more83();break
    case 'link83':link83();break
    case 'poll83':poll83();break
    case 'gifs83':gifs83();break
    case 'edit83':paint83(+id);break
    case 'gifLocal':gifLocal83();break
    case 'vote83':send({type:'vote',id:+id,index:+b.dataset.index,ch:current});break
    case 'look83':member(id);break
    case 'room83':roomEditor(channel(id).type,channel(id));break
    case 'notice83':notifyRoom(id);break
    case 'voice83':soundSettings83();break
    case 'release83':releaseHistory83();break
    case 'keys83':keys83();break
    default:return false
  }
  b.closest('.channelMenu')?.hidePopover()
  return true
}
function unreadBar83(){
  $('#unread83')?.remove()
  const id=unread83[current]
  if(!id||contextPage||pins)return
  $('#top').insertAdjacentHTML('afterend','<button id="unread83" data-do="jump" data-id="'+id+'">Перейти к непрочитанным ↓</button>')
}
log.addEventListener('scroll',()=>{
  if(!me||!current||contextPage||pins||document.hidden)return
  if(log.scrollHeight-log.scrollTop-log.clientHeight<35&&last83[current]){
    save83('read-'+me+'-'+current,last83[current])
    if(unread83[current]&&$('#m'+unread83[current]))$('#unread83')?.remove()
  }
})
document.addEventListener('click',e=>{
  if(e.target.closest('.spoiler83'))e.target.closest('.spoiler83').classList.toggle('revealed')
  const link=e.target.closest('a[href]')
  if(link&&nativeClient){e.preventDefault();invoke('external_link',{url:link.href}).catch(()=>toast('Не удалось открыть ссылку'))}
})
function profileFX83(u){
  const form=$('#form')
  if(!form?.querySelector('.banner'))return
  form.classList.add('wide83')
  form.dataset.effect=u.effect||'none'
}
function effect83(u){
  return choice83('Эффект профиля','effect',[['none','Без эффекта'],['glow','Сияние'],['neon','Неон'],['stars','Звёзды']],u.effect||'none')
}
function stats83(u){
  return '<div class="vStats"><span>Дата регистрации<b>'+(u.registered?new Date(u.registered).toLocaleDateString('ru'):'Не записана')+'</b></span><span>Сообщения<b>'+Number(u.messages||0).toLocaleString('ru')+'</b></span></div>'
}
for(const side of ['left','right']){
  const b=document.createElement('div')
  b.className='resize83 '+side;b.title='Потяни, чтобы изменить ширину. Двойной клик — сброс'
  const apply=n=>{document.documentElement.style.setProperty('--'+side+'83',n?n+'px':'');save83(side,n||'')}
  if(+pref83(side))apply(+pref83(side))
  b.onpointerdown=e=>{if(!e.button)b.setPointerCapture(e.pointerId)}
  b.onpointermove=e=>{if(b.hasPointerCapture(e.pointerId))apply(Math.max(side==='left'?234:190,Math.min(innerWidth*.33,side==='left'?e.clientX:innerWidth-e.clientX)))}
  b.ondblclick=()=>apply(0)
  document.body.append(b)
}
