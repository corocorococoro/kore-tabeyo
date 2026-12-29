const $ = (id) => document.getElementById(id),
  esc = (s) =>
    String(s)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
const icons = {
  down: 'M6 9l6 6 6-6',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M6 18L18 6',
  share:
    'M8 11l8-5m-8 7 8 5M8 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  people:
    'M14 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 3a4 4 0 0 1 0 8m1 3a5 5 0 0 1 5 5v2',
  cloud: 'M6 18a5 5 0 0 1-1-10 7 7 0 0 1 13 1 4.5 4.5 0 0 1 0 9H6Zm3-6 2 2 4-4',
  basket: 'M2 9h20l-2.5 11h-15L2 9Zm4 0 4-6m8 6-4-6m-6 10 .5 3M12 13v3m4-3-.5 3',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18',
  edit: 'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1Zm10-10 4 4',
}
function icon(name, size = 19) {
  return (
    '<svg width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
    icons[name] +
    '"/></svg>'
  )
}
document
  .querySelectorAll('i')
  .forEach(
    (el) =>
      (el.innerHTML = icon(
        el.dataset.i,
        el.dataset.i === 'basket' ? 30 : el.dataset.i === 'down' ? 15 : 19,
      )),
  )
// The Apps SDK can supply additional insets when the host overlays its own controls.
// https://developers.openai.com/apps-sdk/reference/
function setHostInsets(area) {
  const style = document.documentElement.style
  for (const edge of ['top', 'right', 'bottom', 'left']) {
    const value = area?.insets?.[edge]
    const pixels = Number.isFinite(value) && value > 0 ? value : 0
    style.setProperty('--host-' + edge, pixels + 'px')
  }
}
if (window.openai?.safeArea) setHostInsets(window.openai.safeArea)
window.addEventListener('openai:set_globals', (event) => {
  const area = event.detail?.globals?.safeArea
  if (area !== undefined) setHostInsets(area)
})
const standalone = !!(
  window.navigator?.standalone || window.matchMedia?.('(display-mode: standalone)')?.matches
)
let needsLink = false
function roomKey() {
  const valid = (k) => /^[a-f0-9]{48}$/.test(k)
  let key = location.hash.slice(1)
  if (!key)
    try {
      key = localStorage.getItem('meal-key')
    } catch {}
  if (!valid(key) && standalone) {
    needsLink = true
    return ''
  }
  if (!valid(key))
    key = Array.from(crypto.getRandomValues(new Uint8Array(24)), (v) =>
      v.toString(16).padStart(2, '0'),
    ).join('')
  try {
    localStorage.setItem('meal-key', key)
  } catch {}
  if (location.hash !== '#' + key)
    history.replaceState(null, '', location.pathname + location.search + '#' + key)
  return key
}
const key = roomKey()
window.addEventListener('hashchange', () => location.reload())
const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
function monday(day) {
  const d = new Date(day)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}
const home = monday(today),
  params = new URL(location.href).searchParams
const validDay = (d) =>
  /^\d{4}-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().slice(0, 10) === d
const plus = (d, n) => new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10)
const span = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000 + 1
// Reopen the last active range while it is still current.
let recent = null
if (standalone) {
  try {
    const saved = JSON.parse(localStorage.getItem('meal-recent'))
    if (
      saved?.key === key &&
      validDay(saved.start) &&
      validDay(saved.end) &&
      (saved.end >= today || window.navigator?.onLine === false || params.has('start'))
    )
      recent = saved
  } catch {}
}
const initial = params.get('start') || params.get('week') || recent?.start
const start = validDay(initial) ? initial : home
const last = params.get('end') || (recent?.start === start ? recent.end : null)
const end = validDay(last) && last >= start ? last : plus(start, 6)
const days = span(start, end)
const query = '?start=' + start + '&end=' + end
let page = 0
let data = {},
  rev = {},
  loading = false,
  serial = 0,
  ready = false,
  timer
const modal = $('modal')
function date(i) {
  return plus(start, i)
}
function md(i) {
  return date(i).slice(5).split('-').map(Number).join('/')
}
function notify(t) {
  clearTimeout(timer)
  $('notice').textContent = t
  $('notice').hidden = false
  timer = setTimeout(() => ($('notice').hidden = true), 3200)
}
function status(msg = '同期済み') {
  $('syncError').textContent = msg.includes('失敗') ? '同期失敗' : ''
  $('status').innerHTML = icon('cloud', 20) + msg
  $('status').title = msg
}
function offlineMode(active) {
  $('offline').hidden = !active
  if (active)
    $('offline').textContent = ready
      ? 'オフラインです。前回の内容を表示しています。編集には接続が必要です。'
      : '接続できません。この期間のデータは端末にありません。'
  $('quickAdd').inert = active
  $('lists').inert = active
  $('days').inert = active
}
function remember() {
  if (!standalone) return
  try {
    const latest = JSON.stringify({ key, start, end, data })
    if (localStorage.getItem('meal-recent') !== latest) localStorage.setItem('meal-recent', latest)
  } catch {}
}
async function sync(change) {
  if (needsLink) return
  if (loading && !change) return
  const n = ++serial
  loading = true
  if (change) status('保存中')
  try {
    const response = await fetch(
      '/api' + query,
      change
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Plan-Key': key },
            body: JSON.stringify(change),
            signal: AbortSignal.timeout(9000),
          }
        : { headers: { 'X-Plan-Key': key }, signal: AbortSignal.timeout(9000) },
    )
    if (n !== serial) return
    if (response.status === 409) {
      loading = false
      await sync()
      throw Error('相手が先に変更しました。閉じて最新の内容をご確認ください。')
    }
    if (!response.ok) throw Error(response.status === 400 ? '入力内容を確認してください。' : '')
    const rows = await response.json()
    if (n !== serial) return
    const updated = {}
    rev = {}
    for (const r of rows) {
      rev[r.id] = r.revision
      updated[r.id] = r.value
    }
    status()
    ready = true
    offlineMode(false)
    if (JSON.stringify(updated) !== JSON.stringify(data)) {
      data = updated
      render()
    }
    remember()
    return true
  } catch (e) {
    if (n !== serial && !change) return
    if (n === serial) {
      status('同期失敗')
      if (!change && standalone) offlineMode(true)
    }
    if (change) {
      const msg =
        e.name === 'Error' && e.message
          ? e.message
          : '保存できませんでした。接続を確認してください。'
      if (modal.open && $('error')) $('error').textContent = msg
      else notify(msg)
      render()
    }
  } finally {
    if (n === serial) loading = false
  }
}
let saving = false
async function save(id, value, revision = rev[id] || 0) {
  if (!ready || saving) {
    notify('同期が終わってからもう一度お試しください')
    render()
    return
  }
  saving = true
  const ok = await sync({ id, value, revision })
  saving = false
  if (ok && modal.open) modal.close()
  return ok
}
// Older entries stored [name, quantity, unit, category]. Keep their checkmarks.
const itemText = (item) => (Array.isArray(item) ? item[0] : item).trim()
function ingredients() {
  const lines = new Map()
  function add(raw, extraId) {
    const name = itemText(raw)
    if (!name) return
    if (!lines.has(name))
      lines.set(name, { name, id: 'done_line:' + name, extras: [], legacy: new Map() })
    const line = lines.get(name)
    if (extraId) line.extras.push(extraId)
    if (Array.isArray(raw)) {
      const [, qty, unit] = raw
      line.legacy.set(
        unit,
        (line.legacy.get(unit) || 0) + qty * (extraId ? 1 : (data.count || 2) / 2),
      )
    }
  }
  for (const [id, v] of Object.entries(data))
    if (v) {
      if (id.startsWith('meal')) v.items.forEach((item) => add(item))
      if (id.startsWith('extra_')) add(v, id)
    }
  return [...lines.values()].map(({ name, id, extras, legacy }) => {
    const checked =
      data[id] ??
      (legacy.size > 0 &&
        [...legacy].every(([unit, q]) => data['done_' + [name, unit, q].join('|')]))
    return { name, id, extras, checked }
  })
}
const mealTimes = ['朝', '昼', '夜', '']
function timeChoices(selected = '') {
  const options = mealTimes
    .map(
      (time) =>
        '<label><input type="radio" name="mealTime" value="' +
        time +
        '" ' +
        (selected === time ? 'checked' : '') +
        '><span>' +
        (time || '指定なし') +
        '</span></label>',
    )
    .join('')
  return (
    '<fieldset class="times"><legend>時間帯（任意）</legend><div>' + options + '</div></fieldset>'
  )
}
function timeBadge(time) {
  return time
    ? '<span class="timeBadge slot' + mealTimes.indexOf(time) + '">' + esc(time) + '</span>'
    : ''
}
function render() {
  $('date').innerHTML =
    icon('calendar', 18) + md(0) + (days === 1 ? '' : ' 〜 ' + md(days - 1)) + icon('down', 16)
  $('date').title = '期間を変更　' + start + ' 〜 ' + end
  $('pager').hidden = days <= 31
  if (days > 31) {
    $('pager').innerHTML =
      '<button id="back">前へ</button><span>' +
      (page + 1) +
      '〜' +
      Math.min(page + 31, days) +
      '日目 / ' +
      days +
      '日間</span><button id="forward">次へ</button>'
    $('back').disabled = page === 0
    $('forward').disabled = page + 31 >= days
    $('back').onclick = () => {
      page -= 31
      render()
    }
    $('forward').onclick = () => {
      page += 31
      render()
    }
  }
  $('days').innerHTML = Array.from({ length: Math.min(days - page, 31) }, (_, idx) => {
    const i = page + idx
    const weekday = (new Date(date(i)).getUTCDay() + 6) % 7
    const meals = Object.entries(data).filter(([k, v]) => k.startsWith('meal' + i + '_') && v)
    meals.sort(([, a], [, b]) => mealTimes.indexOf(a.time || '') - mealTimes.indexOf(b.time || ''))
    const isToday = date(i) === today
    const heading =
      '<div class="daytop ' +
      (weekday === 6 ? 'red' : weekday === 5 ? 'blue' : '') +
      '"><span class="weekday">' +
      '月火水木金土日'[weekday] +
      '</span>' +
      md(i) +
      '</div>'
    const editButton = ([id, v]) =>
      '<button class="meal" data-id="' +
      id +
      '"><span>' +
      timeBadge(v.time) +
      '<strong>' +
      esc(v.name) +
      '</strong>' +
      (v.side ? '<small>' + esc(v.side) + '</small>' : '') +
      '</span><span class="itemcount">' +
      (v.items.length ? '食材 ' + v.items.length + '品' : '食材を追加') +
      icon('edit', 16) +
      '</span></button>'
    return (
      '<article class="day' +
      (isToday ? ' current' : '') +
      '">' +
      heading +
      '<div class="details">' +
      (meals.length
        ? meals.map(editButton).join('')
        : '<button class="empty" data-day="' + i + '">献立を入力</button>') +
      '</div><button class="addmeal" data-day="' +
      i +
      '" aria-label="' +
      md(i) +
      'に献立を追加">' +
      icon('plus', 20) +
      '</button></article>'
    )
  }).join('')
  renderList()
}
function renderList() {
  const items = ingredients(),
    done = items.filter((x) => x.checked).length
  $('progress').innerHTML =
    '<div class="track"><div style="width:' +
    (100 * done) / (items.length || 1) +
    '%"></div></div><span><b>' +
    done +
    '</b> / ' +
    items.length +
    ' 品</span>'
  if (!items.length) {
    $('lists').innerHTML =
      '<div class="noitems">献立に食材を入力すると、ここにまとめて表示されます。</div>'
    return
  }
  const rows = items
    .filter((x) => !$('filter').checked || !x.checked)
    .map((x, j) => {
      const edit = x.extras
        .map(
          (key) =>
            '<button class="plain" data-extra="' +
            key +
            '" aria-label="追加分を編集">' +
            icon('edit', 16) +
            '</button>',
        )
        .join('')
      return (
        '<div class="row"><input type="checkbox" id="r' +
        j +
        '" data-key="' +
        esc(x.id) +
        '" ' +
        (x.checked ? 'checked' : '') +
        '><label for="r' +
        j +
        '">' +
        esc(x.name) +
        '</label>' +
        edit +
        '</div>'
      )
    })
    .join('')
  $('lists').innerHTML = '<div class="group">' + (rows || '<p>すべて購入済みです</p>') + '</div>'
}
$('filter').onchange = renderList
$('lists').onchange = (e) => save(e.target.dataset.key, e.target.checked)
function go(d, last = plus(d, 6)) {
  if (saving) return
  if (!validDay(d) || !validDay(last) || last < d) {
    notify('日付を確認してください')
    return
  }
  const url = new URL(location.href)
  url.searchParams.delete('week')
  url.searchParams.set('start', d)
  url.searchParams.set('end', last)
  location.assign(url)
}
const options = $('options')
document.addEventListener('click', (e) => {
  if (options.open && !options.contains(e.target)) options.open = false
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && options.open) {
    options.open = false
    options.querySelector('summary').focus()
  }
})
// On iOS the visual viewport changes independently of the layout viewport.
// Move only the dialog's contents, keeping the save bar and the page in place.
const editorSelector = '#modal #form input[type="text"], #modal #form input:not([type])'
function placeEditorField() {
  const input = document.activeElement
  if (!modal.open || !input?.matches(editorSelector)) return
  const box = modal.getBoundingClientRect()
  const field = input.getBoundingClientRect()
  const header = modal.querySelector('h2').getBoundingClientRect()
  const top = Math.max(box.top + header.height, header.bottom)
  const bottom = box.bottom
  const room = Math.max(0, bottom - top - field.height)
  const target = top + room * 0.38
  if (
    field.top < top + Math.min(30, room * 0.3) ||
    field.bottom > bottom - Math.min(125, room * 0.55)
  ) {
    modal.scrollTop += Math.round(field.top - target)
  }
}
let editorFrame, settledTimer
function scheduleEditorField() {
  if (!modal.open || !window.matchMedia?.('(max-width:750px),(pointer:coarse)')?.matches) return
  cancelAnimationFrame(editorFrame)
  clearTimeout(settledTimer)
  editorFrame = requestAnimationFrame(placeEditorField)
  // Safari may pan again after its keyboard and suggestion bar finish opening.
  settledTimer = setTimeout(placeEditorField, 380)
}
function resizeDialog() {
  const viewport = window.visualViewport
  if (!modal.open) return
  if (viewport) {
    modal.style.setProperty('--viewTop', viewport.offsetTop + 'px')
    modal.style.setProperty('--viewHeight', viewport.height + 'px')
  }
  scheduleEditorField()
}
document.addEventListener('focusin', (e) => {
  if (modal.open && e.target.matches(editorSelector)) {
    e.target.form.classList.add('editing')
    resizeDialog()
  }
})
document.addEventListener('focusout', (e) => {
  if (!e.target.matches(editorSelector)) return
  const form = e.target.form
  // Keep the tapped button in place until the tap has completed.
  setTimeout(() => {
    if (form?.isConnected && !document.activeElement?.matches(editorSelector))
      form.classList.remove('editing')
  }, 500)
})
window.visualViewport?.addEventListener('resize', resizeDialog)
window.visualViewport?.addEventListener('scroll', resizeDialog)
window.addEventListener('resize', resizeDialog)
function open(title, body) {
  options.open = false
  const submit = body.startsWith('<form id="form">')
    ? '<button class="primary" id="saveMeal" form="form" type="submit">保存</button>'
    : ''
  modal.innerHTML =
    '<h2>' +
    title +
    submit +
    '<button class="plain" id="x" aria-label="閉じる">' +
    icon('close') +
    '</button></h2>' +
    body +
    '<div role="alert" id="error"></div>'
  $('x').onclick = () => modal.close()
  modal.showModal()
  modal.scrollTop = 0
  resizeDialog()
}
$('date').onclick = () => {
  const monthOf = day => day.slice(0, 7) + '-01'
  const following = month => monthOf(plus(month, 31))
  const thisMonth = monthOf(today)
  const nextMonth = following(thisMonth)
  const shortcuts = [
    ['seven', '今日から7日間', today, plus(today, 6)],
    ['fourteen', '今日から14日間', today, plus(today, 13)],
    ['thisMonth', '今月', thisMonth, plus(nextMonth, -1)],
    ['nextMonth', '来月', nextMonth, plus(following(nextMonth), -1)],
  ]
  const weekdays = '月火水木金土日'
  const calendar = (label, id) => `
    <section class="month-panel">
      <strong id="${label}" aria-live="polite"></strong>
      <div class="week-labels" aria-hidden="true">${[...weekdays].map(d => '<span>' + d + '</span>').join('')}</div>
      <div class="calendar-days" id="${id}" role="group" aria-labelledby="${label}"></div>
    </section>`
  open('献立の期間', `
    <div class="period-picker">
      <div class="range-presets" role="group" aria-label="期間のショートカット">
        ${shortcuts.map(([id, text]) => '<button id="' + id + '">' + text + '</button>').join('')}
      </div>
      <div class="months">
        <button id="monthBack" aria-label="前の月">前月</button>
        ${calendar('monthLabel', 'calendarDays')}
        ${calendar('secondLabel', 'secondDays')}
        <button id="monthNext" aria-label="次の月">翌月</button>
      </div>
    </div>
    <div class="range-footer">
      <div id="chosenDates" role="status"></div>
      <button id="dismiss">キャンセル</button>
      <button class="primary" id="move">適用</button>
    </div>
    <p class="range-note">買い足しと購入チェックは期間ごとに保存されます。</p>
  `)

  let month = monthOf(start)
  let first = start, last = end
  const grids = [$('calendarDays'), $('secondDays')]
  const format = d => (d.slice(0, 4) === month.slice(0, 4) ? '' : d.slice(0, 4) + '/') +
    d.slice(5).split('-').map(Number).join('/')
  const ordered = (a, b) => a <= b ? [a, b] : [b, a]

  function highlight(hover) {
    const [from, to] = ordered(first, last || hover || first)
    for (const grid of grids) {
      for (const cell of grid.children) {
        const d = cell.dataset.day
        if (!d) continue
        cell.ariaPressed = String(d >= from && d <= to)
        cell.classList.toggle('range-start', d === from)
        cell.classList.toggle('range-end', d === to)
      }
    }
    for (const [id, , a, b] of shortcuts) {
      $(id).ariaPressed = String(first === a && last === b)
    }
    $('move').disabled = !last
    $('chosenDates').textContent = last
      ? format(first) + (last === first ? '' : ' 〜 ' + format(last)) + '（' + span(first, last) + '日間）'
      : format(first) + ' 〜 最後の日を選択'
  }

  const narrow = window.matchMedia?.('(max-width: 820px)')
  const monthName = d => d.slice(0, 4) + '年' + Number(d.slice(5, 7)) + '月'
  function drawCalendar(grid, label, from, fillWeeks = false) {
    label.textContent = monthName(from)
    const offset = (new Date(from).getUTCDay() + 6) % 7
    const until = from === '9999-12-01' ? '9999-12-31' : plus(following(from), -1)
    const slots = offset + span(from, until)
    // On phones, fill only the partial weeks at either end of the month.
    const length = fillWeeks && until !== '9999-12-31' ? Math.ceil(slots / 7) * 7 : slots
    grid.innerHTML = Array.from({ length }, (_, i) => {
      if (i < offset && (!fillWeeks || from === '0000-01-01')) return '<span></span>'
      const d = plus(from, i - offset)
      const current = d === today ? ' aria-current="date"' : ''
      const adjacent = d < from || d > until ? ' class="adjacent-date"' : ''
      const day = Number(d.slice(8))
      const name = monthName(d) + day + '日' + weekdays[i % 7] + '曜日'
      const markMonth = (d < from && i === 0) || (d > until && day === 1)
      const text = markMonth ? Number(d.slice(5, 7)) + '/' + day : day
      return `<button data-day="${d}" aria-label="${name}"${current}${adjacent}>${text}</button>`
    }).join('')
  }
  function showMonth(d) {
    month = monthOf(d)
    $('monthBack').disabled = month === '0000-01-01'
    $('monthNext').disabled = month === '9999-12-01'
    const next = $('monthNext').disabled ? null : following(month)
    drawCalendar(grids[0], $('monthLabel'), month, narrow?.matches)
    if (next && !narrow?.matches) drawCalendar(grids[1], $('secondLabel'), next)
    else {
      grids[1].innerHTML = ''
      $('secondLabel').textContent = ''
    }
    highlight()
  }
  if (narrow) {
    const redraw = () => showMonth(month)
    narrow.addEventListener('change', redraw)
    modal.addEventListener('close', () => narrow.removeEventListener('change', redraw), { once: true })
  }
  $('monthBack').onclick = () => showMonth(plus(month, -1))
  $('monthNext').onclick = () => showMonth(following(month))
  for (const [id, , a, b] of shortcuts) {
    $(id).onclick = () => {
      first = a
      last = b
      showMonth(first)
    }
  }

  // The first tap anchors the range, even when the user switches months.
  let drag = null, dragged = false
  for (const grid of grids) {
    grid.onclick = e => {
      const d = e.target.dataset.day
      if (!d || (dragged && e.detail)) return
      if (last) {
        first = d
        last = null
      } else {
        [first, last] = ordered(first, d)
      }
      highlight()
    }
    grid.onpointerdown = e => {
      const anchor = e.target.dataset.day
      if (!anchor || !e.isPrimary || e.button !== 0) return
      dragged = false
      drag = { anchor, first, last, id: e.pointerId }
      e.target.setPointerCapture(e.pointerId)
    }
    grid.onpointerover = e => {
      if (!drag && !last && e.pointerType === 'mouse') highlight(e.target.dataset.day)
    }
    grid.onpointermove = e => {
      if (drag?.id !== e.pointerId) return
      const d = document.elementFromPoint(e.clientX, e.clientY)?.dataset.day
      if (!validDay(d) || d === (drag.hover || drag.anchor)) return
      drag.hover = d
      dragged = true
      ;[first, last] = ordered(drag.anchor, d)
      highlight()
    }
    grid.onpointerleave = () => {
      if (!drag && !last) highlight()
    }
    grid.onpointerup = e => {
      if (drag?.id === e.pointerId) drag = null
    }
    grid.onpointercancel = e => {
      if (drag?.id !== e.pointerId) return
      first = drag.first
      last = drag.last
      drag = null
      highlight()
    }
  }
  $('dismiss').onclick = () => modal.close()
  $('move').onclick = () => {
    if (last) go(first, last)
  }
  showMonth(month)
}
$('share').onclick = () => {
  const link = location.origin + location.pathname + query + '#' + key
  open(
    'ふたりで共有',
    '<p>このリンクを開くと、' +
      start +
      ' 〜 ' +
      end +
      ' の献立と買い物リストを一緒に編集できます。</p><p><b>リンクを知っている人は全ての期間を閲覧・編集できます。</b> 送る相手を確認してください。</p><input readonly id="link" aria-label="共有リンク"><div class="actions shareactions"><button id="copy">リンクをコピー</button><button class="primary" id="line">LINEで送る</button></div>',
  )
  $('link').value = link
  $('line').onclick = () =>
    window.open(
      'https://line.me/R/share?text=' + encodeURIComponent('これ食べよ｜ふたりの献立\n' + link),
      '_blank',
      'noopener,noreferrer',
    )
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(link)
      $('copy').textContent = 'コピーしました'
    } catch {
      $('link').select()
      $('error').textContent = '選択したリンクをコピーしてください'
    }
  }
}
function edit(id, extra = false) {
  if (!ready) {
    notify('接続を確認しています。少し待ってからお試しください。')
    return
  }
  const original = data[id],
    version = rev[id] || 0
  const title = extra ? '食材' : md(Number(id.slice(4, id.indexOf('_')))) + ' の献立'
  open(
    title + (original ? 'を編集' : 'を追加'),
    '<form id="form">' +
      (extra
        ? ''
        : timeChoices(original?.time) +
          '<label>献立<input required id="name" maxlength="40" placeholder="例：親子丼、サラダ"></label><label>メモ（任意）<input id="side" maxlength="60" placeholder="例：小松菜のおひたし"></label>') +
      (extra ? '' : '<b>食材</b>') +
      '<div id="items"></div>' +
      (extra ? '' : '<button type="button" id="more">' + icon('plus', 16) + '食材を追加</button>') +
      '<div class="actions">' +
      (original ? '<button class="danger plain" type="button" id="delete">削除</button>' : '') +
      '<button type="button" id="cancel">キャンセル</button><button class="primary">保存する</button></div></form>',
  )
  function add(raw = '') {
    const row = document.createElement('div')
    row.className = 'fields'
    row.innerHTML =
      '<input aria-label="食材" placeholder="例：鶏もも肉" maxlength="200" ' +
      (extra ? 'required' : 'enterkeyhint="next"') +
      '>' +
      (extra
        ? ''
        : '<button aria-label="食材を削除" type="button" class="plain">' +
          icon('close', 16) +
          '</button>')
    const input = row.firstChild
    input.value = itemText(raw)
    row.original = raw
    if (!extra) {
      row.lastChild.onclick = () => row.remove()
      input.onkeydown = (e) => {
        if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return
        e.preventDefault()
        if (!row.nextElementSibling && input.value.trim()) add()
        row.nextElementSibling?.firstChild.focus()
      }
    }
    $('items').append(row)
    return input
  }
  if (extra) add(original)
  else {
    $('name').value = original?.name || ''
    $('side').value = original?.side || ''
    if (original?.items.length) original.items.forEach(add)
    else add()
    $('more').onclick = () => add().focus()
    if (!window.matchMedia('(pointer: coarse)').matches) $('name').focus()
  }
  $('cancel').onclick = () => modal.close()
  if (original)
    $('delete').onclick = () => {
      if ($('delete').textContent === '削除') $('delete').textContent = '削除を確定'
      else save(id, null, version)
    }
  $('form').onsubmit = (e) => {
    e.preventDefault()
    const items = []
    for (const row of $('items').children) {
      const text = row.firstChild.value.trim()
      if (text) items.push(text === itemText(row.original) ? row.original : text)
    }
    if (extra && !items.length) {
      $('error').textContent = '食材を入力してください'
      return
    }
    if (extra) return save(id, items[0], version)
    const name = $('name').value.trim()
    if (!name) {
      $('error').textContent = '料理名を入力してください'
      return
    }
    save(
      id,
      { name, time: $('form').elements.mealTime.value, side: $('side').value.trim(), items },
      version,
    )
  }
}
$('days').onclick = (e) => {
  const b = e.target.closest('button')
  if (!b) return
  const prefix = 'meal' + b.dataset.day + '_'
  edit(b.dataset.id || prefix + crypto.randomUUID())
}
$('lists').onclick = (e) => {
  const b = e.target.closest('[data-extra]')
  if (b) edit(b.dataset.extra, true)
}
const newItem = $('newItem')
const feedback = $('addFeedback')
function keepInputVisible() {
  const view = window.visualViewport
  if (!view || document.activeElement !== newItem) return
  const rect = newItem.getBoundingClientRect()
  const top = view.offsetTop
  if (rect.bottom > top + view.height - 135 || rect.top < top + 24) {
    window.scrollBy(0, rect.top - top - view.height * 0.3)
  }
}
window.visualViewport?.addEventListener('resize', keepInputVisible)
newItem.onfocus = () => {
  $('shopping').classList.add('typing')
  setTimeout(keepInputVisible, 350)
}
newItem.onblur = () =>
  setTimeout(() => {
    if (document.activeElement !== newItem) $('shopping').classList.remove('typing')
  }, 600)
$('add').onpointerdown = (e) => {
  if (document.activeElement === newItem) e.preventDefault()
}
newItem.oninput = () => {
  feedback.textContent = ''
}
$('quickAdd').onsubmit = async (e) => {
  e.preventDefault()
  const name = newItem.value.trim()
  if (!name) {
    feedback.textContent = '食材を入力してください。'
    return
  }
  if (saving || !ready) {
    feedback.textContent = '同期中です。少し待ってから追加してください。'
    return
  }
  const existing = ingredients().find((item) => item.name === name)
  if (existing && !existing.checked) {
    feedback.textContent = '「' + name + '」はリストにあります。'
    newItem.select()
    return
  }
  $('add').disabled = true
  feedback.textContent = '追加中…'
  const ok = existing
    ? await save(existing.id, false)
    : await save('extra_' + crypto.randomUUID(), name)
  $('add').disabled = false
  if (!ok) {
    feedback.textContent = '追加できませんでした。もう一度お試しください。'
    return
  }
  if (newItem.value.trim() === name) newItem.value = ''
  feedback.textContent =
    '「' + name + '」を' + (existing ? '未購入に戻しました。' : '追加しました。')
}
let promptInstall
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  promptInstall = e
})
window.addEventListener('appinstalled', () => {
  promptInstall = null
  $('install').hidden = true
})
$('install').onclick = async () => {
  options.open = false
  if (promptInstall) {
    const p = promptInstall
    promptInstall = null
    await p.prompt()
    return
  }
  open(
    'ホーム画面に追加',
    '<p><b>iPhone・iPad</b></p><p>このリンクをSafariで開き、共有ボタンから「ホーム画面に追加」を選びます。「Webアプリとして開く」があればオンにしてください。</p><p><b>Android</b></p><p>Chromeのメニューから「ホーム画面に追加」または「アプリをインストール」を選びます。</p><p>ふたりで使う場合は、それぞれ同じ共有リンクから追加してください。</p><button class="primary" id="getLink">共有リンクをコピー</button>',
  )
  $('getLink').onclick = async () => {
    try {
      await navigator.clipboard.writeText(location.origin + '/' + query + '#' + key)
      $('getLink').textContent = 'コピーしました'
    } catch {
      modal.close()
      $('share').click()
    }
  }
}
function restoreLink() {
  open(
    '共有リンクを開く',
    '<p>LINEなどに届いた「これ食べよ」のリンクを貼り付けてください。</p><form id="join"><input aria-label="共有リンク" type="url" id="roomLink" required autocomplete="off" placeholder="https://…"><div class="actions"><button class="primary">献立を開く</button></div></form>',
  )
  $('join').onsubmit = (e) => {
    e.preventDefault()
    try {
      const url = new URL($('roomLink').value.trim())
      if (url.origin === location.origin && /^#[a-f0-9]{48}$/.test(url.hash)) {
        location.replace('/' + url.search + url.hash)
        return
      }
    } catch {}
    $('error').textContent = '共有リンクを末尾までコピーしてください。'
  }
}
$('restore').hidden = !standalone
$('restore').onclick = restoreLink
$('install').hidden = standalone
if (window.navigator?.serviceWorker) {
  window.navigator.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .catch(() => {})
}
window.addEventListener('online', () => sync())
window.addEventListener('offline', () => {
  if (standalone) offlineMode(true)
})
if (needsLink) {
  $('days').hidden = true
  $('shopping').hidden = true
  $('date').hidden = true
  $('share').hidden = true
  restoreLink()
} else {
  if (recent && recent.start === start && recent.end === end && recent.data) {
    data = recent.data
    offlineMode(true)
    $('offline').textContent = '前回の内容を表示しています。接続を確認中です。'
    ready = true
  }
  render()
  status('同期中')
  sync()
}
setInterval(() => {
  if (!document.hidden) sync()
}, 3000)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) sync()
})
