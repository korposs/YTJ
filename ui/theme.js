// Local appearance. Loaded before the body to avoid flashing the wrong theme on startup.
const appearance=(()=>{
  const storageKey='ytj-appearance-v1'
  const system=matchMedia('(prefers-color-scheme: light)')
  const modes=['dark','light','auto']
  const presets=[
    ['Ирис',['#9342ed','#191820','#13121b','#211e2e'],['#8234d3','#faf9ff','#ece9f5','#ffffff']],
    ['Океан',['#3399ff','#101c2c','#091421','#192b40'],['#006acb','#f7fbff','#e1eefb','#ffffff']],
    ['Мята',['#1ac39b','#102321','#0b1919','#1a302c'],['#008566','#f7fcfa','#dff2e9','#ffffff']],
    ['Закат',['#ff824e','#241c20','#1a1419','#33242a'],['#c34b16','#fffbf6','#f9eade','#fffefe']],
    ['Сакура',['#f766a7','#251926','#1b111c','#342135'],['#c72169','#fff9fc','#f8e6f0','#ffffff']],
    ['Графит',['#bbc4d0','#18191d','#111215','#24262b'],['#46546b','#fafafa','#e8ebef','#ffffff']]
  ]
  const fields=['Акцент','Фон чата','Боковые панели','Окна и меню']
  const valid=c=>typeof c==='string' && /^#[0-9a-f]{6}$/i.test(c)
  function read(raw){
    let data
    try{data=JSON.parse(raw)}catch{}
    const safe={mode:modes.includes(data?.mode)?data.mode:'dark'}
    for(const mode of modes.slice(0,2)){
      const custom=data?.[mode]
      safe[mode]=Array.isArray(custom)&&custom.length===4&&custom.every(valid)?custom:[...presets[0][mode==='light'?2:1]]
    }
    return safe
  }
  let prefs=read(null)
  try{prefs=read(localStorage.getItem(storageKey))}catch{}
  const active=()=>prefs.mode==='auto'?(system.matches?'light':'dark'):prefs.mode
  const rgb=color=>color.slice(1).match(/../g).map(s=>parseInt(s,16))
  const mix=(a,b,t)=>'#'+rgb(a).map((v,i)=>Math.round(v+(rgb(b)[i]-v)*t).toString(16).padStart(2,'0')).join('')
  function lum(color){
    return rgb(color).reduce((sum,v,i)=>{
      const x=v/255
      return sum+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
    },0)
  }
  function ink(bg){return lum(bg)>.179?'#000000':'#ffffff'}
  function legible(c,bg,limit=4.5){
    const base=lum(bg)+.05
    for(let i=0;i<=20;i++){
      const candidate=mix(c,ink(bg),i/20), ratio=(lum(candidate)+.05)/base
      if(Math.max(ratio,1/ratio)>=limit)return candidate
    }
    return ink(bg)
  }
  function apply(){
    const root=document.documentElement
    const [accent,chat,side,panel]=prefs[active()]
    // Buttons normally animate hover colors. Repaint the full palette in one frame.
    root.classList.add('applyingTheme')
    requestAnimationFrame(()=>requestAnimationFrame(()=>root.classList.remove('applyingTheme')))
    root.dataset.theme=active()
    const set=(name,c)=>root.style.setProperty('--'+name,c)
    set('accent',accent)
    set('on-accent',ink(accent))
    set('btn','linear-gradient(115deg,'+accent+','+mix(accent,ink(accent)==='#ffffff'?'#000000':'#ffffff',.16)+')')
    for(const [name,bg] of Object.entries({chat,side,panel})){
      const put=(key,c)=>set(name+'-'+key,c)
      set(name,bg)
      put('text',legible(mix(ink(bg),bg,.07),bg,7))
      put('low',legible(mix(ink(bg),bg,.42),bg))
      put('accent',legible(accent,bg,5.5))
      put('control',mix(bg,ink(bg),.066))
      put('highlight',mix(bg,accent,.16))
      put('danger',legible('#ff6581',bg))
      put('ok',legible('#36cb92',bg))
    }
    document.querySelector('meta[name=theme-color]')?.setAttribute('content',side)
    for(const node of document.querySelectorAll('[data-font]'))tintNick(node)
  }
  function tintNick(el){
    const bg=prefs[active()][el.closest('#left,#right')?2:el.closest('dialog')?3:1]
    if(!valid(el.dataset.ink))return
    const color=legible(el.dataset.ink,bg,3.8)
    el.style.color=color
    if(valid(el.dataset.end)){
      const end=legible(el.dataset.end,bg,3.8)
      el.style.setProperty('--nickFill','linear-gradient('+Number(el.dataset.angle)+'deg,'+color+','+end+')')
    }
  }
  function persist(){
    apply()
    try{localStorage.setItem(storageKey,JSON.stringify(prefs))}catch{toast('Не удалось сохранить оформление на устройстве')}
  }
  function refresh(){
    const page=document.querySelector('#themePage')
    if(!page)return
    const colors=prefs[active()]
    const original=prefs.mode
    page.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===original)))
    page.querySelectorAll('[data-preset]').forEach(b=>{
      const choice=presets[Number(b.dataset.preset)][active()==='light'?2:1]
      b.setAttribute('aria-pressed',String(choice.every((c,i)=>c===colors[i])))
      b.style.setProperty('--chip',choice[0])
    })
    page.querySelectorAll('[data-paint]').forEach((el,i)=>{
      if(el.value!==colors[i])el.value=colors[i]
      el.nextElementSibling.textContent=colors[i].toUpperCase()
    })
    page.querySelector('#themeMode').textContent=active()==='light'?'Светлая':'Тёмная'
  }
  function mount(page){
    page.id='themePage'
    page.innerHTML='<div class="scheme">'+modes.map((mode,i)=>'<button type="button" data-mode="'+mode+'"><i aria-hidden="true"></i>'+['Тёмная','Светлая','Как в системе'][i]+'</button>').join('')+'</div>'+
      '<div class="themeHeading"><b>Палитра</b><small id="themeMode"></small></div><div class="palettes">'+presets.map(([label],i)=>'<button type="button" data-preset="'+i+'"><i></i>'+label+'</button>').join('')+'</div>'+
      '<div class="paintGrid">'+fields.map((name,i)=>'<label><input type="color" data-paint="'+i+'" aria-label="'+name+'"><small></small><b>'+name+'</b></label>').join('')+'</div>'+
      '<div class="themeSample"><div> <b># общий</b><span>Лобби</span></div><div><b>хэхл</b><span>Привет! Как тебе цвета?</span></div></div>'+
      '<small>Сохраняется на этом устройстве отдельно для светлой и тёмной темы. Цвет текста подстраивается под фон.</small>'+
      '<div class="themeHeading"><button type="button" class="smallAction" data-theme-action="undo">Отменить изменения</button><button type="button" class="smallAction" data-theme-action="reset">Сбросить палитру</button></div>'
    const before=JSON.stringify(prefs)
    page.onclick=e=>{
      const b=e.target.closest('button')
      if(!b)return
      if(b.dataset.mode)prefs.mode=b.dataset.mode
      if(b.dataset.preset!==undefined)prefs[active()]=[...presets[+b.dataset.preset][active()==='light'?2:1]]
      if(b.dataset.themeAction==='reset')prefs[active()]=[...presets[0][active()==='light'?2:1]]
      if(b.dataset.themeAction==='undo')prefs=read(before)
      persist();refresh()
    }
    page.oninput=e=>{
      const el=e.target
      if(el.dataset.paint!==undefined && valid(el.value)){
        prefs[active()][+el.dataset.paint]=el.value
        persist();refresh()
      }
    }
    refresh()
  }
  system.addEventListener('change',()=>{if(prefs.mode==='auto'){apply();refresh()}})
  window.addEventListener('storage',e=>{if(e.key===storageKey){prefs=read(e.newValue);apply();refresh()}})
  apply()
  return {mount,tintNick,legible,background:i=>prefs[active()][i]}
})()
