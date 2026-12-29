import fs from 'node:fs'
const read = (f) => fs.readFileSync(f, 'utf8')
fs.mkdirSync('dist/server', { recursive: true })
fs.cpSync('drizzle', 'dist/drizzle', { recursive: true })
const html = read('index.html')
  .replace('/*css*/', () => read('style.css'))
  .replace('/*app*/', () => read('app.js'))
fs.writeFileSync('dist/server/index.js', read('worker.js') + '\nconst html=' + JSON.stringify(html))
const icons = Object.fromEntries(
  [180, 192, 512, 'maskable'].map((n) => [
    '/mint-twins-' + n + '.png',
    fs.readFileSync('icon-' + n + '.png').toString('base64'),
  ]),
)
const version = (await import('node:crypto'))
  .createHash('sha256')
  .update(html)
  .update(JSON.stringify(icons))
  .update(read('sw.js'))
  .digest('hex')
  .slice(0, 16)
fs.appendFileSync(
  'dist/server/index.js',
  '\nconst icons=' +
    JSON.stringify(icons) +
    '\nconst sw=' +
    JSON.stringify(read('sw.js').replace('__VERSION__', version)),
)
