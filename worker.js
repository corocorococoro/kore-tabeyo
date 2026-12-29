const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'cache-control': 'no-store' } })
export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    if (url.pathname === '/sw.js')
      return new Response(sw, {
        headers: {
          'content-type': 'text/javascript; charset=utf-8',
          'cache-control': 'no-cache',
          'service-worker-allowed': '/',
        },
      })
    const iconPath = url.pathname.replace(/^\/(?:icon|onigiri|twin-eggs)-/, '/mint-twins-')
    if (Object.hasOwn(icons, iconPath)) {
      const bytes = Uint8Array.from(atob(icons[iconPath]), (c) => c.charCodeAt(0))
      return new Response(bytes, {
        headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' },
      })
    }
    if (url.pathname === '/app.webmanifest') {
      // The short-lived launch cookie is restricted to this manifest path.
      const roomKey = (req.headers.get('cookie') || '').match(
        /(?:^|;\s*)meal_launch=([a-f0-9]{48})(?:;|$)/,
      )?.[1]
      const manifest = {
        id: '/',
        name: 'これ食べよ',
        short_name: 'これ食べよ',
        lang: 'ja',
        description: 'ふたりで使える献立と買い物リスト',
        display: 'standalone',
        scope: '/',
        start_url: '/?launch=1' + (roomKey ? '#' + roomKey : ''),
        theme_color: '#faf9f5',
        background_color: '#faf9f5',
        icons: [
          ...[192, 512].map((n) => ({
            src: '/mint-twins-' + n + '.png',
            sizes: n + 'x' + n,
            type: 'image/png',
            purpose: 'any',
          })),
          {
            src: '/mint-twins-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      }
      return new Response(JSON.stringify(manifest), {
        headers: {
          'content-type': 'application/manifest+json; charset=utf-8',
          'cache-control': 'private, no-store',
          vary: 'Cookie',
          'cross-origin-resource-policy': 'same-origin',
        },
      })
    }
    if (url.pathname !== '/api')
      return new Response(html, {
        headers: {
          'content-type': 'text/html;charset=utf-8',
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'x-robots-tag': 'noindex, nofollow',
        },
      })
    const start = url.searchParams.get('start') || url.searchParams.get('week')
    const validDate = (d) =>
      /^\d{4}-\d\d-\d\d$/.test(d) &&
      Number.isFinite(Date.parse(d)) &&
      new Date(d).toISOString().slice(0, 10) === d
    if (!validDate(start)) return json({}, 400)
    const day = 86400000
    const plus = (d, n) => new Date(Date.parse(d) + n * day).toISOString().slice(0, 10)
    const end = url.searchParams.get('end') ?? plus(start, 6)
    if (!validDate(end) || end < start) return json({}, 400)
    const days = (Date.parse(end) - Date.parse(start)) / day + 1
    const offset = (new Date(start).getUTCDay() + 6) % 7
    const first = plus(start, -offset)
    const key = req.headers.get('X-Plan-Key') || ''
    if (!/^[0-9a-f]{48}$/.test(key)) return json({}, 403)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
    const room =
      Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('') + '/'
    // Preserve weekly records and the revision for each meal across overlapping views.
    const scope = days === 7 && !offset ? room + start : room + 'range/' + start + '/' + end
    const db = env.DB
    if (req.method === 'POST') {
      if (
        req.headers.get('content-type') !== 'application/json' ||
        (req.headers.get('origin') && new URL(req.headers.get('origin')).hostname !== url.hostname)
      )
        return json({}, 403)
      let { id, value, revision } = await req.json()
      if (
        !/^(meal\d{1,7}_[\w-]+|extra_[\w-]+|count|done_.{1,220})$/u.test(id) ||
        typeof id !== 'string' ||
        !Number.isSafeInteger(revision) ||
        JSON.stringify(value).length > 12000
      )
        return json({}, 400)
      const ingredient = (i) =>
        typeof i === 'string'
          ? i.trim().length > 0 && i.length <= 200 && !/[\r\n\u2028\u2029]/.test(i)
          : Array.isArray(i) &&
            i.length === 4 &&
            typeof i[0] === 'string' &&
            i[0].length <= 32 &&
            typeof i[1] === 'number' &&
            i[1] >= 0 &&
            i[1] <= 999999 &&
            typeof i[2] === 'string' &&
            i[2].length <= 12 &&
            [0, 1, 2].includes(i[3])
      const valid =
        id === 'count'
          ? [1, 2, 3, 4, 5, 6, 7, 8].includes(value)
          : id.startsWith('done_')
            ? typeof value === 'boolean'
            : value === null ||
              (id.startsWith('extra_')
                ? ingredient(value)
                : [undefined, '', '朝', '昼', '夜'].includes(value.time) &&
                  typeof value.name === 'string' &&
                  value.name.length <= 40 &&
                  typeof value.side === 'string' &&
                  value.side.length <= 60 &&
                  Array.isArray(value.items) &&
                  value.items.every(ingredient))
      if (!valid) return json({}, 400)
      let week = scope
      if (id.startsWith('meal')) {
        const index = Number(id.slice(4, id.indexOf('_')))
        if (index >= days) return json({}, 400)
        const absolute = offset + index
        week = room + plus(first, absolute - (absolute % 7))
        id = 'meal' + (absolute % 7) + id.slice(id.indexOf('_'))
      }
      let result =
        revision === 0
          ? await db
              .prepare('INSERT OR IGNORE INTO plans(week,id,revision,value) VALUES(?,?,1,?)')
              .bind(week, id, JSON.stringify(value))
              .run()
          : await db
              .prepare(
                'UPDATE plans SET value=?,revision=revision+1 WHERE week=? AND id=? AND revision=?',
              )
              .bind(JSON.stringify(value), week, id, revision)
              .run()
      if (!result.meta.changes) return json({}, 409)
    } else if (req.method !== 'GET') return json({}, 405)
    const { results } = await db
      .prepare(
        "SELECT week,id,revision,value FROM plans WHERE (week BETWEEN ? AND ? AND id GLOB 'meal[0-6]_*') OR (week=? AND id NOT GLOB 'meal*') ORDER BY week,rowid",
      )
      .bind(room + first, room + end, scope)
      .all()
    const rows = []
    for (const row of results) {
      let id = row.id
      if (id.startsWith('meal')) {
        const index =
          (Date.parse(row.week.slice(room.length)) - Date.parse(start)) / day + Number(id[4])
        if (index < 0 || index >= days) continue
        id = 'meal' + index + id.slice(5)
      }
      rows.push({ id, revision: row.revision, value: JSON.parse(row.value) })
    }
    return json(rows)
  },
}
