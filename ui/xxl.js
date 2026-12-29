function xxlCard(m){
  if(m.body==='май')return 'май'
  if(!m.body.endsWith('\nжиэс'))return esc(m.body)
  const [title,...lines]=m.body.slice(0,-5).split('\n')
  const rows=lines.map((line,i)=>{
    const u=person(m.ranks?.[i])
    if(!u)return esc(line)
    return '<button data-do="member" data-id="'+esc(u.id)+'">'+['🥇','🥈','🥉','4','5'][i]+avatar(u,26)+esc(u.name)+'<b>'+esc(line.split(' — ').pop())+'</b></button>'
  })
  const actions=m.release?'<button class="xxlHistory">Подробнее →</button><button id="xxlDownload'+m.id+'">Скачать обновление ↗</button>':''
  return '<div class="xxlCard"><strong>'+esc(title)+'</strong>\n'+rows.join('\n')+actions+'<footer>жиэс</footer></div>'
}
;(()=>{
  const menu=document.createElement('div')
  menu.id='xxlMenu'
  menu.hidden=true
  document.body.append(menu)
  document.addEventListener('click',e=>{
    if(e.target.closest('.xxlHistory'))return releaseHistory83()
    if(e.target.closest('.xxlCard') && e.target.id?.startsWith('xxlDownload')){
      if(typeof desktop!=='undefined')checkUpdates(true)
      else window.open('https://github.com/korposs/YTJ/releases/latest','_blank','noopener')
    }
  })
  msg.addEventListener('input',()=>{
    menu.hidden=true
    const q=msg.value.toLowerCase().trimStart()
    if(!q.startsWith('/')||!person('system-xxl'))return
    menu.replaceChildren()
    for(const cmd of ['/xxl','/xxl топ время','/xxl топ сообщения','/xxl топ баллы','/xxl обновление','/xxl чай']){
      if(!cmd.startsWith(q))continue
      const b=document.createElement('button')
      b.textContent=cmd
      b.onmousedown=e=>e.preventDefault()
      b.onclick=()=>{msg.value=cmd;msg.dispatchEvent(new Event('input'));menu.hidden=true;msg.focus()}
      menu.append(b)
    }
    const rect=msg.getBoundingClientRect()
    menu.style.left=rect.left+'px'
    menu.style.bottom=(innerHeight-rect.top+8)+'px'
    menu.hidden=!menu.childElementCount
  })
  msg.addEventListener('blur',()=>menu.hidden=true)
  msg.addEventListener('keydown',e=>{if(['Escape','Enter'].includes(e.key))menu.hidden=true})
})()

