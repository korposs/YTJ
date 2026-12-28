let appVersion='0.8.3.1a',staged83='',staging83=false
const notificationsEnabled = () => systemOn() && (noticeOn('messages') || noticeOn('tags'))

window.__TAURI__.event.listen('notification-open', ({payload}) => {
  if (!connected || !channel(payload) || current === payload) return
  if (msg.value || image || reply || modal.open) return toast('Новое сообщение в #' + channel(payload).name)
  openChat(payload)
})
window.__TAURI__.event.listen('hidden-to-tray', () => {
  if (!notificationsEnabled() || localStorage.getItem('tray-hint')) return
  invoke('notify', {
    title: 'YopsToJmehel свёрнут в трей',
    body: voice.info.room ? 'Звонок продолжается. Для выхода открой меню значка в трее.' : 'Чтобы закрыть приложение, нажми правой кнопкой на значок в трее и выбери «Выйти».',
    channel: '',
  }).then(() => localStorage.setItem('tray-hint','1')).catch(() => {})
})

let updateRequest, installing=false
const upgrade=document.createElement('div')
upgrade.id='upgrade'
upgrade.hidden=true
$('main').prepend(upgrade)
function showUpgrade(available) {
  upgrade.hidden=!available || localStorage.getItem('dismissed-update')===available.version
  if (upgrade.hidden) return
  upgrade.innerHTML='<span>ВЕЛИКИЙ АДМИН ОБНОВИЛ ДО ВЕРСИИ '+esc(version83(available.version))+'! СРОЧНО</span>'+
    '<button type="button" class="installNow">ОБНОВЛЯТЬСЯ</button>'+btn('dismissUpgrade','x','Закрыть')
  upgrade.querySelector('.icon').onclick=()=>{
    localStorage.setItem('dismissed-update',available.version)
    upgrade.hidden=true
  }
  upgrade.querySelector('.installNow').onclick=()=>installVersion(available)
}
async function installVersion(available) {
  if(installing)return
  if(voice.info.room && !confirm('Во время обновления звонок завершится. Продолжить?'))return
  if((msg.value || image || reply) && !confirm('Черновик не сохранится при перезапуске. Обновить?'))return
  installing=true
  box('Версия '+version83(available.version),'<p id="updateStatus">Скачиваем и проверяем обновление…</p><small>Если исходный EXE недоступен, новая копия запустится из %LOCALAPPDATA%\\YopsToJmehel\\Launcher. Пересоздай ярлык в настройках.</small>')
  const cancel=e=>e.preventDefault()
  modal.addEventListener('cancel',cancel)
  modal.inert=true
  try {
    await invoke('install_update',{version:available.version})
  } catch(error) {
    box('Обновление не установлено','<p>'+esc(String(error))+'</p>'+act('updates','Повторить проверку','monitor')+'<button type="button" class="primary" id="manualExe">Скачать EXE с GitHub</button>')
    $('#manualExe').onclick=()=>invoke('download_page').catch(e=>toast(String(e)))
  } finally {
    installing=false
    modal.inert=false
    modal.removeEventListener('cancel',cancel)
  }
}
async function checkUpdates(manual=false){
  if(installing)return
  if(manual)box('Обновления','<p id="updateProgress">Проверяем GitHub…</p>')
  const progress=manual && $('#updateProgress')
  try{
    updateRequest ??= invoke('check_update').finally(()=>{updateRequest=null})
    const {current,available}=await updateRequest
    appVersion=version83(current)
    showUpgrade(available)
    if(available&&!manual&&!staging83&&staged83!==available.version&&pref83('autoUpdate','1')==='1'&&!voice.info.room){
      staging83=true
      invoke('stage_update',{version:available.version}).then(()=>{
        staged83=available.version
        toast('Обновление готово. Новая версия запустится при следующем открытии YTJ.')
      }).catch(()=>netLog('Не удалось подготовить обновление в фоне')).finally(()=>staging83=false)
    }
    if(!manual || !progress.isConnected || !modal.open)return
    if(!available){progress.textContent='Установлена последняя версия · '+appVersion;return}
    const inCall=!!voice.info.room
    box('Версия '+version83(available.version),'<p class="changes">'+esc(available.notes || '')+'</p>'+
      (inCall?'<p>Заверши звонок перед обновлением.</p>':'<button type="button" class="primary" id="updateInstall">Обновить сейчас</button>')+
      act('close','Позже','','','swap'))
    const b=$('#updateInstall')
    if(b)b.onclick=()=>installVersion(available)
  }catch(e){if(progress)progress.textContent=String(e)}
}
setTimeout(()=>checkUpdates(),5000)
setInterval(()=>checkUpdates(),30*60*1000)

