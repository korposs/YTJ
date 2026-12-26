let appVersion = '0.5.1'
const notificationsEnabled = () => localStorage.getItem('notifications') !== 'false'
const recentAlerts = new Map()
function desktopMessage({ch, m}) {
  if (!notificationsEnabled() || m.by === me || !channel(ch)) return
  if (document.hasFocus() && document.visibilityState === 'visible' && current === ch) return
  if (Math.abs(Date.now() - m.at) > 120000 || m.pin || Object.keys(m.react || {}).length) return
  if (!tagged(m) && Date.now() - (recentAlerts.get(ch) || 0) < 3000) return
  recentAlerts.set(ch, Date.now())
  const name = person(m.by)?.name || 'Участник'
  invoke('notify', {
    title: (tagged(m) ? 'Вас упомянули · ' : '') + name + ' · #' + channel(ch).name,
    body: (m.body || 'Изображение').slice(0, 170),
    channel: ch,
  }).catch(() => toast('Проверь разрешение на уведомления в Windows'))
}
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

let updateRequest
let dismissedVersion
async function checkUpdates(manual = false) {
  if (manual) {
    box('Обновления', '<p id="updateProgress">Проверяем GitHub…</p>')
  }
  const progress = manual && $('#updateProgress')
  try {
    updateRequest ??= invoke('check_update').finally(() => { updateRequest = null })
    const { current, available } = await updateRequest
    appVersion = current
    if (manual && (!progress.isConnected || !modal.open)) return
    if (!available) {
      if (manual) progress.textContent = 'Установлена последняя версия · ' + current
      return
    }
    if (!manual && (voice.info.room || modal.open || dismissedVersion === available.version || !document.hasFocus())) return
    const inCall = !!voice.info.room
    const notes = String(available.notes || '').slice(0, 900)
    box('Версия ' + available.version,
      '<p class="changes">' + esc(notes) + '</p>' +
      (inCall ? '<p>Заверши звонок перед обновлением.</p>' : '<p>Приложение перезапустится. Сохрани незаконченные сообщения.</p>') +
      '<div id="updateStatus" role="status"></div>' +
      (inCall ? '' : '<button type="button" class="primary" id="updateInstall">Обновить сейчас</button>') +
      act('close', 'Позже', '', '', 'swap'))
    dismissedVersion = available.version
    const install = $('#updateInstall')
    if (!install) return
    install.onclick = async () => {
      if (voice.info.room) return
      const status = $('#updateStatus')
      const cancel = e => e.preventDefault()
      modal.addEventListener('cancel', cancel)
      modal.inert = true
      install.disabled = true
      status.textContent = 'Скачиваем и проверяем обновление…'
      try {
        await invoke('install_update', {version:available.version})
      } catch (error) {
        status.textContent = String(error)
      } finally {
        modal.inert = false
        modal.removeEventListener('cancel', cancel)
        install.disabled = false
      }
    }
  } catch (error) {
    if (progress) progress.textContent = String(error)
  }
}
setTimeout(() => checkUpdates(), 5000)
setInterval(() => checkUpdates(), 30 * 60 * 1000)

