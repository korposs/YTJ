document.addEventListener('keydown', event => {
  if (event.key === 'F5' || (event.ctrlKey && ['KeyR', 'KeyP'].includes(event.code))) {
    event.preventDefault()
    event.stopPropagation()
  }
}, true)

document.addEventListener('contextmenu', event => {
  event.preventDefault()
  document.querySelector('#contextActions')?.remove()
  const field = event.target.closest('input:not([type=checkbox]):not([type=file]):not([type=range]), textarea')
  const message = event.target.closest('#chat article')
  const memberButton = event.target.closest('[data-do="member"], [data-do="profile"].selfuser')
  const menu = document.createElement('div')
  menu.id = 'contextActions'
  menu.popover = 'auto'
  const add = (label, action) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.onmousedown = e => e.preventDefault()
    button.onclick = async () => {
      menu.hidePopover()
      try { await action() } catch { toast('Нет доступа к буферу обмена. Используй Ctrl+C или Ctrl+V.') }
    }
    menu.append(button)
  }
  if (memberButton) {
    const id = memberButton.dataset.id || me
    const u = person(id)
    if (!u) return
    const heading = document.createElement('strong')
    heading.textContent = u.name
    menu.append(heading)
    if (id !== me) {
      if (u.avatar) add('Открыть аватар', () => showAvatar(id))
      add('Упомянуть', () => {
        const text = (msg.value && !/\s$/.test(msg.value) ? ' ' : '') + '@' + u.name + ' '
        if (msg.value.length + text.length > msg.maxLength) return toast('Сообщение слишком длинное')
        msg.value += text
        msg.oninput()
        msg.focus()
      })
      menu.append(levelControl('Громкость', voice.info.volume[id] ?? 1, value => voice.level(id,value)))
      add(voice.isMutedHere(id) ? 'Включить звук у меня' : 'Заглушить у меня', () => voice.muteHere(id))
      if (u.live && u.voice && u.voice === my().voice) add('Смотреть эфир', () => {
        voice.wake()
        voice.watch(id)
      })
    } else {
      menu.append(levelControl('Микрофон', voice.gain, voice.adjustMic))
      add('Настроить микрофон', micDialog)
    }
    add('Открыть профиль', () => member(id))
  } else if (field && field.selectionStart !== null) {
    const start = field.selectionStart, end = field.selectionEnd
    const focus = () => {
      field.focus()
      field.setSelectionRange(start, end)
    }
    if (start !== end && field.type !== 'password') {
      add('Копировать', () => navigator.clipboard.writeText(field.value.slice(start, end)))
      if (!field.readOnly) add('Вырезать', () => { focus(); document.execCommand('cut') })
    }
    if (!field.readOnly) add('Вставить', async () => {
      const text = await navigator.clipboard.readText()
      if (!field.isConnected || !text) return
      focus()
      document.execCommand('insertText', false, text)
    })
    add('Выделить всё', () => { field.focus(); field.select() })
  } else {
    const selection = window.getSelection().toString()
    if (selection) add('Копировать', () => navigator.clipboard.writeText(selection))
    if (message) {
      const text = message.querySelector('.content')?.textContent
      if (text) add('Копировать сообщение', () => navigator.clipboard.writeText(text))
      for (const button of message.querySelectorAll('.msgbar button')) {
        add(button.title, () => button.click())
      }
    }
  }
  if (!menu.childElementCount) return
  const parent = event.target.closest('dialog') || document.body
  parent.append(menu)
  menu.addEventListener('toggle', e => { if (e.newState === 'closed') menu.remove() })
  menu.showPopover()
  menu.style.left = Math.max(4, Math.min(event.clientX, innerWidth - menu.offsetWidth - 6)) + 'px'
  menu.style.top = Math.max(4, Math.min(event.clientY, innerHeight - menu.offsetHeight - 6)) + 'px'
})
