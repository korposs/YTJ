const { invoke, Channel } = window.__TAURI__.core
const desktop = {
  route: Number(localStorage.getItem('route')) === 1 ? 1 : 0,
  origin: '',
  async request(path, data) {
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
        this.route = result.route
        this.origin = result.origin
        localStorage.setItem('route', String(this.route))
      }
      return result
    } catch (error) {
      throw new Error(String(error))
    }
  },
  image(path) {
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

window.__TAURI__.event.listen('mute-toggle', () => {
  if (voice.info.room && voice.input.active) voice.toggle('mute')
})
window.addEventListener('pagehide', () => {
  if (ws) invoke('disconnect', {id:ws.id}).catch(() => {})
})
