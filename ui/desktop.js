const { invoke, Channel } = window.__TAURI__.core
const desktop = {
  route: Number(localStorage.getItem('route')) === 1 ? 1 : 0,
  origin: '',
  browser:false,
  async chromium(path,data,route=this.route){
    const origin='https://'+['yopstojmehel.yopstojmehel.workers.dev','yopstojmehel.pages.dev'][route]
    const file=data instanceof File
    const hasSession=path==='me'&&await invoke('session_web',{route,action:'write'})
    const r=await fetch(origin+'/api/'+path,{credentials:'include',redirect:'error',method:path==='me'?'GET':'POST',
      headers:path==='me'?{}:{'Content-Type':file?data.type:'application/json'},body:path==='me'?undefined:file?data:JSON.stringify(data),
      signal:AbortSignal.timeout(data?.op==='read'?32000:path==='upload'?90000:14000)})
    const result=await r.json()
    if(!r.ok)throw Error(result.error||'HTTP '+r.status)
    if(path==='me'){
      if(!result.mode)throw Error('Неожиданный ответ')
      if(hasSession&&!result.me)netLog('Сеанс WebView2 не подтверждён. Может потребоваться вход.')
      this.browser=true;this.origin=origin;this.route=route;result.origin=origin
      localStorage.setItem('route',String(route));usePoll=true;netLog('Подключение через WebView2 · HTTPS')
    }
    if(path==='auth')await invoke('session_web',{route,action:'read'})
    if(path==='logout')await invoke('session_web',{route,action:'clear'})
    return result
  },
  async request(path, data) {
    if(this.browser&&path!=='me')return this.chromium(path,data)
    if (data instanceof File) {
      const file = data
      const bytes = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result.split(',')[1])
        reader.onerror = () => reject(new Error('Ошибка чтения файла'))
        reader.readAsDataURL(file)
      })
      data = {bytes, mime: file.type}
    }
    try {
      const result = await invoke('api', {path, data: data ?? null, preferred: this.route})
      if (path === 'me') {
        this.browser=false
        this.route = result.route
        this.origin = result.origin
        localStorage.setItem('route', String(this.route))
      }
      if(path==='logout')await invoke('session_web',{route:this.route,action:'clear'}).catch(()=>{})
      return result
    } catch (error) {
      if(path==='me'&&typeof netLog==='function'&&typeof fetch==='function'){
        netLog('Основной HTTPS · '+String(error))
        for(const route of [this.route,1-this.route]){
          try{return await this.chromium(path,null,route)}
          catch(err){netLog('WebView2 · '+(route?'pages.dev':'workers.dev')+' · '+err.message)}
        }
      }
      throw new Error(String(error))
    }
  },
  image(path) {
    if(this.browser&&path.startsWith('/api/img/'))return this.origin+path
    return path.startsWith('/api/img/') ? 'https://media.localhost' + path : path
  },
  change() {
    if (voice.info.room && !confirm('Сменить адрес и завершить текущий звонок?')) return
    localStorage.setItem('route', String(1 - this.route))
    location.reload()
  },
}

class DesktopSocket {
  id = crypto.getRandomValues(new Uint32Array(1))[0]
  readyState = 0
  constructor() {
    const events = new Channel()
    events.onmessage = event => {
      if (this.readyState === 3) return
      if (event.code) return this.finish(event)
      this.readyState = 1
      this.onmessage?.(event)
    }
    invoke('socket', {id: this.id, events}).then(() => this.finish(), () => this.finish())
  }
  finish(event = {}) {
    if (this.readyState === 3) return
    if (this.readyState === 0) desktop.route = 1 - desktop.route
    this.readyState = 3
    this.onclose?.(event)
  }
  close() {
    invoke('disconnect', {id:this.id}).catch(() => {})
    this.finish()
  }
  send(body) {
    invoke('send_frame',{id:this.id,body}).catch(() => this.close())
  }
}

if(localStorage.getItem('ytj83-micro'))invoke('update_keys',{micro:localStorage.getItem('ytj83-micro'),head:localStorage.getItem('ytj83-head')}).catch(()=>{})
window.__TAURI__.event.listen('mute-toggle', () => {
  if (voice.info.room && voice.input.active) voice.toggle('mute')
})
window.addEventListener('pagehide', () => {
  if (ws) invoke('disconnect', {id:ws.id}).catch(() => {})
})
