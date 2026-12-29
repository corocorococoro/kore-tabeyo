import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import worker from './dist/server/index.js'
const db = new DatabaseSync(':memory:')
db.exec(fs.readFileSync('drizzle/0000_plans.sql', 'utf8'))
const DB = {
  prepare(sql) {
    return {
      bind(...args) {
        const q = db.prepare(sql)
        return { all: () => ({ results: q.all(...args) }), run: () => ({ meta: q.run(...args) }) }
      },
    }
  },
}
const request = (v, week = '2026-12-28', key = 'a'.repeat(48)) =>
  worker.fetch(
    new Request(
      'https://example.org/api?week=' + week,
      v
        ? {
            method: 'POST',
            headers: { 'X-Plan-Key': key, 'Content-Type': 'application/json' },
            body: JSON.stringify(v),
          }
        : { headers: { 'X-Plan-Key': key } },
    ),
    { DB },
  )
test('concurrent edits, conflicts and weekly state', async () => {
  const a = {
    id: 'meal1_base',
    revision: 0,
    value: { name: '焼き魚', side: '', items: [['鮭', 2, '切れ', 1]], pic: -1 },
  }
  const b = { id: 'done_長ねぎ|本|3', value: true, revision: 0 }
  assert.deepEqual(
    (await Promise.all([request(a), request(b)])).map((x) => x.status),
    [200, 200],
  )
  assert.equal((await request({ ...a, value: null })).status, 409)
  assert.equal((await (await request()).json()).length, 2)
  assert.equal((await request({ ...a, value: null, revision: 1 })).status, 200)
  assert.equal((await request({ ...a, revision: 1 })).status, 409)
  assert.deepEqual(await (await request(null, '2027-01-04')).json(), [])
})
test('separate links cannot see or overwrite each other', async () => {
  assert.equal((await request(null, undefined, '')).status, 403)
  const other = 'b'.repeat(48)
  assert.deepEqual(await (await request(null, undefined, other)).json(), [])
  assert.equal(
    (await request({ id: 'count', value: 4, revision: 0 }, undefined, other)).status,
    200,
  )
  assert.equal(
    (await (await request()).json()).some((r) => r.id === 'count'),
    false,
  )
})
test('weekly screen starts empty, merges identical lines, supports Japanese calendar', async () => {
  const html = await (await worker.fetch(new Request('https://example.org/'), {})).text()
  assert.ok(!html.includes('おせち'))
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
  const nodes = {}
  const doc = {
    querySelectorAll: () => [],
    addEventListener() {},
    getElementById: (id) => (nodes[id] ??= {}),
  }
  const run = new Function(
    'window',
    'document',
    'location',
    'setInterval',
    'fetch',
    script +
      `
 const empty=Object.keys(data).length
 data={meal0_base:{items:[['卵',2,'個',2]]},meal1_base:{items:[['卵',1,'個',2]]}}
 return [empty,monday('2027-01-03'),ingredients().length,home]`,
  )
  const [empty, m, total, home] = run(
    { addEventListener() {} },
    doc,
    { href: 'https://example.org', hash: '#' + 'a'.repeat(48) },
    () => {},
    async () => Response.json([]),
  )
  assert.equal(empty, 0)
  assert.equal(total, 1)
  assert.equal(m, '2026-12-28')
  assert.equal(new Date(home).getUTCDay(), 1)
  assert.equal(nodes.days.innerHTML.match(/献立を入力/g).length, 7)
})
test('custom intervals preserve dated meals across year boundary and isolate list state', async () => {
  const key = 'c'.repeat(48)
  const period = (a, b, change) => request(change, a + '&end=' + b, key)
  const value = { name: 'うどん', side: '', items: [['卵', 1, '個', 2]] }
  const write = (id) => ({ id, value, revision: 0 })
  const start = '2026-12-31',
    end = '2027-01-13'
  await request(write('meal3_base'), '2026-12-28', key)
  for (const i of [1, 10, 13])
    assert.equal((await period(start, end, write('meal' + i + '_base'))).status, 200)
  assert.equal((await period(start, end, write('meal14_base'))).status, 400)
  assert.equal((await period(end, start)).status, 400)
  assert.equal((await period('2027-02-29', '2027-03-01')).status, 400)
  const ids = async (a, b) => (await (await period(a, b)).json()).map((r) => r.id)
  assert.deepEqual(await ids(start, end), [
    'meal0_base',
    'meal1_base',
    'meal10_base',
    'meal13_base',
  ])
  assert.deepEqual(await ids(end, end), ['meal0_base'])
  assert.deepEqual(await ids('2027-01-01', '2027-01-09'), ['meal0_base'])
  assert.equal((await period(end, end, write('meal0_base'))).status, 409)
  await period(start, end, { id: 'count', value: 4, revision: 0 })
  assert.ok((await ids(start, end)).includes('count'))
  assert.ok(!(await ids(start, '2027-01-05')).includes('count'))
})
test('compact range controls, weekday labels and hidden sharing menu', async () => {
  const html = await (await worker.fetch(new Request('https://example.org/'), {})).text()
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
  const nodes = { modal: { showModal() {} } },
    doc = {
      querySelectorAll: () => [],
      addEventListener() {},
      getElementById: (id) => (nodes[id] ??= {}),
    }
  const run = new Function('window', 'document', 'location', 'setInterval', 'fetch', script)
  let target
  const compact = { matches: false, addEventListener(type, fn) { this.redraw = fn } }
  const browser = { addEventListener() {}, matchMedia: q => q === '(max-width: 820px)' ? compact : null }
  nodes.modal.addEventListener = () => {}
  const loc = new URL('https://example.org/?start=2026-12-31&end=2027-01-13#' + 'a'.repeat(48))
  loc.assign = (url) => (target = url)
  run(
    browser,
    doc,
    loc,
    () => {},
    async () => Response.json([]),
  )
  assert.equal(nodes.days.innerHTML.match(/献立を入力/g).length, 14)
  assert.match(nodes.days.innerHTML, /木<\/span>12\/31/)
  assert.doesNotMatch(html, /<header|今週|日間の献立|id="(next|prev|today|heading|period)"/)
  assert.match(html, /<details id="options">[\s\S]*LINEで共有[\s\S]*<\/details>/)
  assert.match(nodes.date.innerHTML, /12\/31 〜 1\/13/)
  nodes.options.open = true
  nodes.share.onclick()
  assert.equal(nodes.options.open, false)
  assert.equal(nodes.link.value, loc.href)
  function fakeGrid() {
    return {
      children: [],
      set innerHTML(markup) {
        this.markup = markup
        this.children = Array.from(markup.matchAll(/data-day="([^"]+)"/g), ([, day]) => ({
          dataset: { day }, classList: { toggle() {} }, setPointerCapture() {},
        }))
      },
    }
  }
  const grid = nodes.calendarDays = fakeGrid()
  const second = nodes.secondDays = fakeGrid()
  const cell = (day, panel = grid) => {
    const button = panel.children.find(b => b.dataset.day === day)
    assert.ok(button, day + ' should be visible')
    return button
  }
  const tap = (day, panel = grid) => panel.onclick({ target: cell(day, panel) })
  const selected = () => [...grid.children, ...second.children]
    .filter(b => b.ariaPressed === 'true').map(b => b.dataset.day)
  nodes.date.onclick()
  assert.doesNotMatch(nodes.modal.innerHTML, /type="date"|lengthDays/)
  assert.equal(nodes.chosenDates.textContent, '12/31 〜 2027/1/13（14日間）')
  assert.equal(selected().length, 14)
  tap('2026-12-29')
  assert.ok(nodes.move.disabled)
  nodes.move.onclick()
  assert.equal(target, undefined)
  assert.deepEqual(selected(), ['2026-12-29'])
  tap('2027-01-04', second)
  assert.equal(selected().length, 7)
  nodes.move.onclick()
  assert.equal(target.search, '?start=2026-12-29&end=2027-01-04')
  assert.equal(target.hash, loc.hash)
  tap('2026-12-31')
  nodes.monthNext.onclick()
  assert.equal(nodes.monthLabel.textContent, '2027年1月')
  tap('2027-01-02')
  nodes.move.onclick()
  assert.equal(target.search, '?start=2026-12-31&end=2027-01-02')
  nodes.monthBack.onclick()
  assert.equal(nodes.monthLabel.textContent, '2026年12月')
  const pointer = { pointerId: 9, button: 0, isPrimary: true }
  // On phones the first row starts on Monday and the last ends on Sunday.
  compact.matches = true
  compact.redraw()
  assert.equal(nodes.monthLabel.textContent, '2026年12月')
  assert.equal(grid.children.length, 35)
  assert.equal(grid.children[0].dataset.day, '2026-11-30')
  assert.equal(grid.children.at(-1).dataset.day, '2027-01-03')
  assert.doesNotMatch(grid.markup, /data-day="2027-01-04"/)
  assert.equal(second.children.length, 0)
  assert.match(grid.markup, /data-day="2027-01-01" aria-label="2027年1月1日金曜日"[^>]*>1\/1</)
  assert.equal(grid.children[31].dataset.day, '2026-12-31')
  assert.equal(grid.children[32].dataset.day, '2027-01-01')
  tap('2026-12-28')
  tap('2027-01-03')
  assert.equal(selected().length, 7)
  nodes.move.onclick()
  assert.equal(target.search, '?start=2026-12-28&end=2027-01-03')
  assert.equal(target.hash, loc.hash)
  grid.onpointerdown({ ...pointer, target: cell('2026-12-28') })
  doc.elementFromPoint = () => cell('2027-01-02')
  grid.onpointermove(pointer)
  grid.onpointerup(pointer)
  assert.equal(selected().length, 6)
  nodes.move.onclick()
  assert.equal(target.search, '?start=2026-12-28&end=2027-01-02')
  tap('2026-12-28')
  nodes.monthNext.onclick()
  // January starts on Friday. Its first four cells complete the same week.
  assert.equal(grid.children.length, 35)
  assert.equal(grid.children.at(-1).dataset.day, '2027-01-31')
  assert.equal(grid.children[0].dataset.day, '2026-12-28')
  assert.match(grid.markup, /data-day="2026-12-28" aria-label="2026年12月28日月曜日"[^>]*>12\/28</)
  tap('2027-01-10')
  nodes.move.onclick()
  assert.equal(target.search, '?start=2026-12-28&end=2027-01-10')
  tap('2026-12-28')
  tap('2027-01-03')
  assert.deepEqual(selected(), grid.children.slice(0, 7).map(b => b.dataset.day))
  nodes.move.onclick()
  assert.equal(target.search, '?start=2026-12-28&end=2027-01-03')
  grid.onpointerdown({ ...pointer, target: cell('2027-01-03') })
  doc.elementFromPoint = () => cell('2026-12-28')
  grid.onpointermove(pointer)
  grid.onpointerup(pointer)
  assert.equal(nodes.chosenDates.textContent, '2026/12/28 〜 1/3（7日間）')
  nodes.monthNext.onclick()
  // February 2027 already runs from Monday to Sunday in four weeks.
  assert.equal(grid.children.length, 28)
  assert.equal(grid.children[0].dataset.day, '2027-02-01')
  nodes.monthBack.onclick()
  nodes.monthBack.onclick()
  tap('2027-01-03')
  compact.matches = false
  compact.redraw()
  assert.ok(nodes.move.disabled)
  tap('2026-12-31')
  assert.equal(selected().length, 4)
  for (let i = 0; i < 14; i++) nodes.monthNext.onclick()
  tap('2028-02-29')
  tap('2028-02-25')
  assert.equal(nodes.chosenDates.textContent, '2/25 〜 2/29（5日間）')
  tap('2028-02-29')
  tap('2028-02-29')
  assert.deepEqual(selected(), ['2028-02-29'])
  grid.onpointerdown({ ...pointer, target: cell('2028-02-27') })
  doc.elementFromPoint = () => cell('2028-03-02', second)
  grid.onpointermove(pointer)
  assert.equal(selected().length, 5)
  grid.onpointercancel(pointer)
  assert.deepEqual(selected(), ['2028-02-29'])
  grid.onpointerdown({ ...pointer, target: cell('2028-02-28') })
  doc.elementFromPoint = () => cell('2028-02-25')
  grid.onpointermove(pointer)
  grid.onpointerup(pointer)
  grid.onclick({ target: cell('2028-02-28'), detail: 1 })
  assert.equal(selected().length, 4)
  nodes.move.onclick()
  assert.equal(target.search, '?start=2028-02-25&end=2028-02-28')
  assert.equal(target.hash, loc.hash)
  tap('2028-02-01')
  const now = new Date(Date.now() + 9 * 3600000)
  const iso = d => d.toISOString().slice(0, 10)
  for (const [id, n] of [['seven', 7], ['fourteen', 14]]) {
    nodes[id].onclick()
    assert.equal(nodes[id].ariaPressed, 'true')
    assert.equal(selected().length, n)
    assert.equal(selected()[0], iso(now))
    assert.equal(nodes.move.disabled, false)
  }
  for (const id of ['thisMonth', 'nextMonth']) {
    now.setUTCDate(1)
    if (id === 'nextMonth') now.setUTCMonth(now.getUTCMonth() + 1)
    nodes[id].onclick()
    assert.equal(selected()[0], iso(now))
    assert.equal(selected().length, grid.children.length)
    assert.equal(nodes[id].ariaPressed, 'true')
  }
})
test('optional meal times, multiple dinners, edits and older meals', async () => {
  const key = 'd'.repeat(48),
    day = '2027-04-05'
  const meal = (id, time, revision = 0) =>
    request(
      {
        id: 'meal0_' + id,
        revision,
        value: { name: id, time, side: '', items: [['卵', 1, '個', 2]] },
      },
      day,
      key,
    )
  for (const [id, time] of [
    ['dinner', '夜'],
    ['old', undefined],
    ['breakfast', '朝'],
    ['dinner2', '夜'],
    ['lunch', '昼'],
  ]) {
    assert.equal((await meal(id, time)).status, 200)
  }
  assert.equal((await meal('bad', 'invalid')).status, 400)
  const rows = await (await request(null, day, key)).json()
  assert.equal(rows.length, 5)
  assert.equal(rows.filter((r) => r.value.time === '夜').length, 2)
  const html = await (await worker.fetch(new Request('https://example.org/'), {})).text()
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
  const nodes = {},
    doc = {
      querySelectorAll: () => [],
      addEventListener() {},
      getElementById: (id) => (nodes[id] ??= {}),
    }
  const run = new Function(
    'window',
    'document',
    'location',
    'setInterval',
    'fetch',
    'rows',
    script +
      `
 data=Object.fromEntries(rows.map(r=>[r.id,r.value]));render()
 return [timeChoices('夜'),timeChoices(),ingredients().length]`,
  )
  const [night, blank, q] = run(
    { addEventListener() {} },
    doc,
    { href: 'https://example.org', hash: '#' + key },
    () => {},
    async () => Response.json(rows),
    rows,
  )
  assert.match(night, /value="夜" checked/)
  assert.match(blank, /value="" checked/)
  assert.match(nodes.days.innerHTML, /朝<.*breakfast.*昼<.*lunch.*夜<.*dinner.*夜<.*dinner2.*old/)
  assert.equal(q, 1)
  assert.equal((await meal('dinner', '', 1)).status, 200)
  assert.equal(
    (await (await request(null, day, key)).json()).find((r) => r.id === 'meal0_dinner').value.time,
    '',
  )
})
test('free text lines, direct shopping additions, legacy checks and shared updates', async () => {
  const key = 'e'.repeat(48)
  const put = (id, value) => request({ id, value, revision: 0 }, undefined, key)
  const text = '牛乳（いつもの） & パン <好みのもの>'
  const meal = {
    name: '朝ご飯',
    time: '朝',
    side: '',
    items: [text, '卵', ['にんじん', 3, '本', 0]],
  }
  assert.equal((await put('meal0_text', meal)).status, 200)
  assert.equal((await put('extra_egg', '卵')).status, 200)
  assert.equal((await put('done_にんじん|本|3', true)).status, 200)
  assert.equal((await put('done_line:' + text, true)).status, 200)
  assert.equal((await put('extra_invalid', 'a\nb')).status, 400)
  const rows = await (await request(null, undefined, key)).json()
  const html = await (await worker.fetch(new Request('https://example.org/'), {})).text()
  assert.doesNotMatch(html, /人分|分量|数量|売り場|単位|<select/)
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
  const nodes = {},
    doc = {
      querySelectorAll: () => [],
      addEventListener() {},
      getElementById: (id) => (nodes[id] ??= {}),
    }
  const run = new Function(
    'window',
    'document',
    'location',
    'setInterval',
    'fetch',
    'rows',
    script +
      `
 data=Object.fromEntries(rows.map(r=>[r.id,r.value]));render()
 return ingredients()`,
  )
  const items = run(
    { addEventListener() {} },
    doc,
    { href: 'https://example.org', hash: '#' + key },
    () => {},
    async () => Response.json(rows),
    rows,
  )
  assert.deepEqual(
    items.map((i) => [i.name, i.checked]),
    [
      [text, true],
      ['卵', false],
      ['にんじん', true],
    ],
  )
  assert.match(nodes.lists.innerHTML, /&lt;好みのもの&gt;/)
  assert.equal(items[1].extras[0], 'extra_egg')
})
test('quick add submits to the worker, reloads, and restores purchased items', async () => {
  const html = await (await worker.fetch(new Request('https://example.org/'), {})).text()
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
  assert.match(
    html,
    /<form id="quickAdd">\s*<input\s+id="newItem"[^>]*>\s*<button id="add"[^>]*type="submit"/,
  )
  const key = '9'.repeat(48)
  const loc = { href: 'https://example.org/?start=2026-12-28&end=2027-01-03', hash: '#' + key }
  const run = new Function(
    'window',
    'document',
    'location',
    'setInterval',
    'fetch',
    script + ';return ()=>ready',
  )
  const launch = async () => {
    const nodes = {},
      doc = {
        querySelectorAll: () => [],
        addEventListener() {},
        getElementById: (id) => (nodes[id] ??= {}),
      }
    const ready = run(
      { addEventListener() {} },
      doc,
      loc,
      () => {},
      (url, opts) => worker.fetch(new Request('https://example.org' + url, opts), { DB }),
    )
    for (let i = 0; i < 100 && !ready(); i++) await new Promise((resolve) => setTimeout(resolve, 1))
    assert.ok(ready())
    return nodes
  }
  const nodes = await launch()
  const add = async (name) => {
    nodes.newItem.value = name
    await nodes.quickAdd.onsubmit({ preventDefault() {} })
  }
  await add('鶏もも肉')
  assert.equal(nodes.newItem.value, '')
  assert.match(nodes.lists.innerHTML, /鶏もも肉/)
  await add('にんじん')
  assert.match((await launch()).lists.innerHTML, /鶏もも肉.*にんじん/)
  await nodes.lists.onchange({ target: { dataset: { key: 'done_line:鶏もも肉' }, checked: true } })
  nodes.filter.checked = true
  await add('鶏もも肉')
  assert.match(nodes.addFeedback.textContent, /未購入/)
  assert.doesNotMatch((await launch()).lists.innerHTML, / checked/)
  const rows = await (await request(null, undefined, key)).json()
  assert.equal(rows.filter((r) => r.id.startsWith('extra_')).length, 2)
})
test('header and dialogs respect browser and host safe areas when switching display modes', async () => {
  const html = await (await worker.fetch(new Request('https://example.org/'), {})).text()
  assert.match(html, /name="viewport"[^>]*viewport-fit=cover/)
  for (const edge of ['top', 'right', 'bottom', 'left']) {
    assert.ok(html.includes(`--safe-${edge}: max(env(safe-area-inset-${edge}, 0px), var(--host-${edge}, 0px))`))
  }
  assert.match(html, /body\s*\{[^}]*padding: var\(--safe-top\) var\(--safe-right\) var\(--safe-bottom\) var\(--safe-left\)/)
  assert.ok(html.includes('inset: calc(var(--viewTop, 0px) + var(--top-gap))'))
  assert.ok(html.includes('max-height: calc(var(--viewHeight, 100dvh) - var(--top-gap) - var(--bottom-gap))'))

  const props = {}, events = {}, nodes = { modal: { showModal() {} } }
  const doc = {
    documentElement: { style: { setProperty: (name, value) => (props[name] = value) } },
    getElementById: (id) => (nodes[id] ??= { children: [] }),
    addEventListener() {},
    querySelectorAll: () => [],
  }
  const host = {
    openai: { safeArea: { insets: { top: 31, bottom: 22, left: 0, right: 0 } } },
    addEventListener(type, fn) { events[type] = fn },
  }
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
  const run = new Function('window', 'document', 'location', 'setInterval', 'fetch', script)
  const loc = new URL('https://example.org/#' + 'b'.repeat(48))
  run(host, doc, loc, () => {}, async () => Response.json([]))
  assert.equal(props['--host-top'], '31px')
  const update = globals => events['openai:set_globals']({ detail: { globals } })
  update({ displayMode: 'fullscreen', safeArea: { insets: { top: 76.5, bottom: 20 } } })
  assert.equal(props['--host-top'], '76.5px')
  nodes.date.onclick()
  assert.match(nodes.modal.innerHTML, /献立の期間/)
  update({ theme: 'dark' })
  assert.equal(props['--host-top'], '76.5px')
  update({ safeArea: { insets: { top: 0, left: 42, right: 42, bottom: -1 } } })
  assert.equal(props['--host-top'], '0px')
  assert.equal(props['--host-left'], '42px')
  assert.equal(props['--host-bottom'], '0px')
  update({ displayMode: 'inline', safeArea: null })
  assert.ok(Object.values(props).every(v => v === '0px'))
})
test('phone editor keeps focused text above the keyboard and below Save', () => {
  const src = fs.readFileSync('app.js', 'utf8')
  const start = src.indexOf('const editorSelector ')
  const code = src.slice(start, src.indexOf('function open(title', start))
  const events = {},
    props = {}
  let position = 276,
    frame,
    delayed
  const viewport = {
    offsetTop: 24,
    height: 340,
    addEventListener: (type, fn) => (events[type] = fn),
  }
  const modal = {
    open: true,
    scrollTop: 0,
    style: { setProperty: (k, v) => (props[k] = v) },
    querySelector: () => ({ getBoundingClientRect: () => ({ bottom: 96, height: 62 }) }),
    getBoundingClientRect: () => ({ top: 34, bottom: viewport.offsetTop + viewport.height - 20 }),
  }
  const field = {
    matches: () => true,
    form: { classList: { add() {} } },
    getBoundingClientRect: () => ({
      top: position - modal.scrollTop,
      bottom: position - modal.scrollTop + 44,
      height: 44,
    }),
  }
  const doc = { activeElement: field, addEventListener: (type, fn) => (events[type] = fn) }
  const setup = new Function(
    'window',
    'document',
    'modal',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'setTimeout',
    'clearTimeout',
    code,
  )
  setup(
    { visualViewport: viewport, matchMedia: () => ({ matches: true }), addEventListener() {} },
    doc,
    modal,
    (fn) => {
      frame = fn
    },
    () => {},
    (fn) => {
      delayed = fn
    },
    () => {},
  )
  events.focusin({ target: field })
  frame()
  assert.equal(props['--viewHeight'], '340px')
  const safe = () => {
    const r = field.getBoundingClientRect()
    assert.ok(r.top >= 120)
    assert.ok(r.bottom <= viewport.offsetTop + viewport.height - 100)
  }
  safe()
  // A second iOS pan after the keyboard opens.
  modal.scrollTop = 0
  delayed()
  safe()
  // Switch to a previously off-screen ingredient, then back to the meal name.
  position = 622
  events.focusin({ target: field })
  frame()
  safe()
  position = 225
  events.focusin({ target: field })
  frame()
  safe()
  viewport.height = 290
  events.resize()
  frame()
  safe()
  const previous = modal.scrollTop
  position = 612
  modal.open = false
  delayed()
  assert.equal(modal.scrollTop, previous)
})
test('PWA launch is private to the requesting browser and icons have the advertised sizes', async () => {
  const get = (path, cookie = '') =>
    worker.fetch(new Request('https://example.org/' + path, { headers: { cookie } }), { DB })
  const key = '9'.repeat(48)
  const m = await get('app.webmanifest', 'other=a; meal_launch=' + key + '; lang=ja')
  assert.match(m.headers.get('content-type'), /manifest\+json/)
  assert.match(m.headers.get('cache-control'), /no-store/)
  const manifest = await m.json()
  assert.equal(manifest.display, 'standalone')
  const html = await (await get('')).text()
  assert.match(
    html,
    /<div class="toolbar">\s*<h1 class="brand">\s*<img src="\/mint-twins-192\.png" width="28" height="28" alt=""\s*\/?\s*>これ食べよ\s*<\/h1>\s*<button id="date"/,
  )
  assert.match(html, /apple-touch-icon" sizes="180x180" href="\/mint-twins-180.png"/)
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'))
  for (const entry of manifest.icons) {
    const response = await get(entry.src.slice(1))
    assert.equal(response.headers.get('content-type'), 'image/png')
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.equal(bytes.readUInt32BE(16), parseInt(entry.sizes))
  }
  assert.equal(manifest.start_url, '/?launch=1#' + key)
  assert.equal((await (await get('app.webmanifest')).json()).start_url, '/?launch=1')
  for (const size of [180, 192, 512]) {
    const icon = await get('icon-' + size + '.png')
    assert.equal(icon.headers.get('content-type'), 'image/png')
    const png = Buffer.from(await icon.arrayBuffer())
    assert.equal(png.readUInt32BE(16), size)
    assert.equal(png.readUInt32BE(20), size)
  }
  const script = await (await get('sw.js')).text()
  const handlers = {}
  new Function('self', script)({
    location: { origin: 'https://example.org' },
    addEventListener: (event, fn) => (handlers[event] = fn),
  })
  for (const path of ['api?start=2026-12-28', 'app.webmanifest']) {
    handlers.fetch({
      request: new Request('https://example.org/' + path),
      respondWith: () => assert.fail('private request intercepted'),
    })
  }
})
test('installed app restores last known list offline and unlocks it after a fresh sync', async () => {
  const html = await (await worker.fetch(new Request('https://example.org/'), {})).text()
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
  const key = '8'.repeat(48)
  const saved = { key, start: '2026-12-28', end: '2027-01-03', data: { extra_1: 'トマト' } }
  const store = new Map([['meal-recent', JSON.stringify(saved)]])
  const nodes = {},
    doc = {
      querySelectorAll: () => [],
      addEventListener() {},
      getElementById: (id) => (nodes[id] ??= {}),
    }
  const code = new Function(
    'window',
    'document',
    'location',
    'setInterval',
    'fetch',
    'localStorage',
    script + ';return sync',
  )
  let online = false
  const sync = code(
    { navigator: { standalone: true, onLine: false }, addEventListener() {} },
    doc,
    { href: 'https://example.org/?launch=1#' + key, hash: '#' + key },
    () => {},
    async () => {
      if (!online) throw new TypeError('Offline')
      return Response.json([{ id: 'extra_1', value: '卵', revision: 2 }])
    },
    { getItem: (name) => store.get(name), setItem: (name, v) => store.set(name, v) },
  )
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.ok(nodes.lists.inert)
  assert.match(nodes.lists.innerHTML, /トマト/)
  assert.equal(nodes.offline.hidden, false)
  online = true
  await sync()
  assert.equal(nodes.lists.inert, false)
  assert.equal(nodes.offline.hidden, true)
  assert.match(nodes.lists.innerHTML, /卵/)
  assert.equal(JSON.parse(store.get('meal-recent')).data.extra_1, '卵')
})
