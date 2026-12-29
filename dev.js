import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
const db = new DatabaseSync('local.sqlite')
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
let app
http
  .createServer(async (req, res) => {
    try {
      if (!app || req.url === '/') {
        execFileSync(process.execPath, ['build.js'])
        app = (await import('./dist/server/index.js?' + Date.now())).default
      }
      let body = ''
      for await (let c of req) body += c
      const response = await app.fetch(
        new Request('http://' + req.headers.host + req.url, {
          method: req.method,
          headers: req.headers,
          body: body || undefined,
        }),
        { DB },
      )
      res.writeHead(response.status, Object.fromEntries(response.headers))
      res.end(Buffer.from(await response.arrayBuffer()))
    } catch (e) {
      console.error(e)
      res.writeHead(500)
      res.end()
    }
  })
  .listen(4173, '127.0.0.1', () => console.log('これ食べよ  http://127.0.0.1:4173'))
