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
  if (field && field.selectionStart !== null) {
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
