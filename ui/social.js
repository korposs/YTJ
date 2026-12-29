function findMentions(body, users) {
  const found = []
  const names = [{id:'all',name:'all'}, ...users].sort((a,b) => b.name.length - a.name.length)
  for (const match of body.matchAll(/(?<![\p{L}\p{N}_@])@/gu)) {
    const start = match.index
    if (start < (found.at(-1)?.end || 0)) continue
    const u = names.find(({name}) => {
      const end = start + 1 + name.length
      return body.slice(start+1,end).toLowerCase() === name.toLowerCase() &&
        !/^[\p{L}\p{N}_]/u.test(body.slice(end))
    })
    if (u) found.push({start,end:start+1+u.name.length,id:u.id})
  }
  return found
}

function tags(m) {
  return m.mentions ?? (m.body?.includes('@') ? findMentions(m.body,members) : [])
}
function tagged(m) {
  return tags(m).some(t => t.id === me || t.id === 'all' || (t.id.startsWith('role:') && t.id.slice(5)===my()?.role))
}
function richText(m) {
  let html = '', last = 0
  for (const {start,end,id} of tags(m)) {
    if(id==='all') {
      html+=rich83(m.body.slice(last,start))+'<span class="tag mine" title="Все участники канала">@all</span>'
      last=end
      continue
    }
    if(id.startsWith('role:')){
      html+=rich83(m.body.slice(last,start))+'<span class="tag '+(id.slice(5)===my()?.role?'mine':'')+'">'+esc(m.body.slice(start,end))+'</span>'
      last=end
      continue
    }
    if (!person(id)) continue
    html += rich83(m.body.slice(last,start)) + act('member',m.body.slice(start,end),'',id,'tag' + (id === me ? ' mine' : ''))
    last = end
  }
  return html + rich83(m.body.slice(last))
}
function showAvatar(id) {
  const user = person(id)
  if (!user?.avatar) return
  const viewer = document.createElement('dialog')
  viewer.className = 'portrait'
  viewer.innerHTML = btn('closePortrait','x','Закрыть') + '<img alt="' + esc(user.name) + '" src="' +
    esc(typeof desktop === 'undefined' ? user.avatar : desktop.image(user.avatar)) + '">'
  document.body.append(viewer)
  viewer.onclick = e => { e.stopPropagation(); viewer.close() }
  viewer.onclose = () => viewer.remove()
  viewer.showModal()
}
const picks = document.createElement('div')
picks.id = 'suggestions'
picks.hidden = true
picks.setAttribute('role','listbox')
$('#write').append(picks)
msg.setAttribute('aria-controls',picks.id)
msg.setAttribute('aria-autocomplete','list')
let selected = 0, choices = [], anchor = 0
function hideChoices() {
  picks.hidden = true
  msg.removeAttribute('aria-activedescendant')
}
function highlightChoice() {
  for (const [i,b] of [...picks.children].entries()) b.setAttribute('aria-selected',String(i===selected))
  msg.setAttribute('aria-activedescendant','mention'+selected)
  picks.children[selected]?.scrollIntoView({block:'nearest'})
}
function suggest() {
  hideChoices()
  if (msg.selectionStart !== msg.selectionEnd || document.activeElement !== msg) return
  const prefix = msg.value.slice(0,msg.selectionStart)
  const match = /(?<![\p{L}\p{N}_@])@([^@\n]{0,64})$/u.exec(prefix)
  if (!match) return
  anchor = match.index
  const q = match[1].toLowerCase()
  choices = members.filter(u=>u.id!==me && u.name.toLowerCase().includes(q))
    .sort((a,b)=>Number(b.name.toLowerCase().startsWith(q))-Number(a.name.toLowerCase().startsWith(q)) || Number(!!b.online)-Number(!!a.online))
  if ('all'.startsWith(q)) choices.push({id:'all',name:'all'})
  if(year8)choices.push(...roles.filter(r=>r.name.toLowerCase().includes(q)).map(r=>({name:r.name,id:'role:'+r.id,isRole:true})))
  if (!choices.length) return
  selected = 0
  picks.innerHTML = choices.map((u,i)=>'<button type="button" role="option" id="mention'+i+'">'+(u.isRole?'@':u.id==='all'?'@':avatar(u,29,true))+'<span>'+esc(u.isRole?u.name+' · Роль':u.id==='all'?'all · Все участники канала':u.name)+'</span></button>').join('')
  picks.hidden = false
  highlightChoice()
}
function chooseUser(index) {
  const suffix = msg.value.slice(msg.selectionStart)
  const value = '@'+choices[index].name+(/^\s/.test(suffix) ? '' : ' ')
  if (anchor + value.length + suffix.length > msg.maxLength) return toast('Сообщение слишком длинное')
  msg.setRangeText(value,anchor,msg.selectionStart,'end')
  msg.focus()
  msg.oninput()
  hideChoices()
}
picks.onmousedown = e => e.preventDefault()
picks.onclick = e => {
  const b = e.target.closest('button')
  if (b) chooseUser([...picks.children].indexOf(b))
}
msg.addEventListener('input',suggest)
msg.addEventListener('click',suggest)
msg.addEventListener('blur',hideChoices)
msg.addEventListener('keydown',e=>{
  if (picks.hidden || e.isComposing || e.shiftKey) return
  if (!['ArrowDown','ArrowUp','Escape','Tab','Enter'].includes(e.key)) return hideChoices()
  e.preventDefault()
  e.stopImmediatePropagation()
  if (e.key==='Escape') return hideChoices()
  if (e.key==='Tab' || e.key==='Enter') return chooseUser(selected)
  selected = (selected + (e.key==='ArrowDown'?1:-1) + choices.length) % choices.length
  highlightChoice()
},true)

let sharedOrder = false
function voiceOrder() {
  const list = channels.filter(c=>c.type==='voice')
  if (sharedOrder) return list
  try {
    const ids = JSON.parse(localStorage.getItem('voice-order-'+me) || '[]')
    const rank = c => ids.includes(c.id) ? ids.indexOf(c.id) : ids.length
    return list.sort((a,b)=>rank(a)-rank(b))
  } catch { return list }
}
function moveVoice(id,target,after) {
  if (!canDo("reorder") || !connected || id===target) return
  const kind=channel(id)?.type
  if(kind==='text')return send({type:'reorderText',id,target,after})
  const ids = voiceOrder().map(c=>c.id)
  if (!ids.includes(id) || !ids.includes(target)) return
  const next = ids.filter(x=>x!==id)
  next.splice(next.indexOf(target)+Number(after),0,id)
  if (next.join()===ids.join()) return
  if (sharedOrder) return send({type:'reorderVoice',id,target,after})
  localStorage.setItem('voice-order-'+me,JSON.stringify(next))
  drawNav()
  toast('Порядок сохранён только на этом устройстве')
}
const roomNav = $('#nav')
let dragRoom, suppressClick = false
function resetDrag() {
  roomNav.querySelectorAll('.beforeRoom,.afterRoom,.movingRoom').forEach(b=>b.classList.remove('beforeRoom','afterRoom','movingRoom'))
  dragRoom = null
}
roomNav.addEventListener('pointerdown', e=>{
  const b = e.target.closest('.chan[data-do="voice"],.chan[data-do="text"]')
  suppressClick = false
  if (!b || !canDo("reorder") || e.button!==0 || !e.isPrimary || e.pointerType==='touch') return
  dragRoom = {kind:b.dataset.do,id:b.dataset.id,x:e.clientX,y:e.clientY,pointer:e.pointerId}
})
document.addEventListener('pointermove',e=>{
  const d = dragRoom
  if (!d || e.pointerId!==d.pointer) return
  if (!d.active) {
    if (Math.hypot(e.clientX-d.x,e.clientY-d.y)<6) return
    d.active = true
    roomNav.setPointerCapture(e.pointerId)
  }
  const rect = roomNav.getBoundingClientRect()
  if (e.clientY<rect.top+28) roomNav.scrollTop-=12
  if (e.clientY>rect.bottom-28) roomNav.scrollTop+=12
  const rows = [...roomNav.querySelectorAll('.chan[data-do="'+d.kind+'"]:not([data-id="afk"])')]
  d.target = null
  for (const row of rows) {
    row.classList.toggle('movingRoom',row.dataset.id===d.id)
    row.classList.remove('beforeRoom','afterRoom')
  }
  if (!rows.length || e.clientX<rect.left || e.clientX>rect.right || e.clientY<Math.max(rect.top,rows[0].getBoundingClientRect().top-6) || e.clientY>rect.bottom) return
  const below = rows.find(row=>{const box=row.getBoundingClientRect();return e.clientY<box.top+box.height/2})
  const target = below || rows.at(-1)
  d.target = target.dataset.id
  d.after = !below
  target.classList.add(below?'beforeRoom':'afterRoom')
})
document.addEventListener('pointerup',e=>{
  const d = dragRoom
  if (!d || e.pointerId!==d.pointer) return
  resetDrag()
  if (!d.active) return
  suppressClick = true
  if (d.target && roomNav.contains(document.elementFromPoint(e.clientX,e.clientY))) moveVoice(d.id,d.target,d.after)
})
roomNav.addEventListener('click',e=>{
  if (suppressClick && e.detail) { e.preventDefault(); e.stopImmediatePropagation() }
  suppressClick = false
},true)
document.addEventListener('pointercancel',resetDrag)
window.addEventListener('blur',resetDrag)
document.addEventListener('keydown',e=>{ if(e.key==='Escape') resetDrag() })

